/**
 * Control Center summary + controlled bulk orchestration for Monthly Immigration Updates.
 */

import {
  renderMonthlyImmigrationReportEmail,
} from "@/emails/templates/monthly-immigration-report-email";
import {
  prepareMonthlyImmigrationUpdateForUser,
} from "@/lib/notifications/build-monthly-immigration-report-dashboard-source";
import { mapMonthlyImmigrationReportEmailProps } from "@/lib/notifications/mappers/map-monthly-immigration-report-email";
import {
  buildMonthlyUpdateExclusionBreakdown,
  resolveMonthlyUpdateAudience,
  type MonthlyUpdateExclusionBreakdown,
} from "@/lib/notifications/monthly-update-audience";
import {
  completeMonthlyUpdateCampaign,
  createSendingMonthlyUpdateCampaign,
  getCompletedMonthlyUpdateCampaign,
  getLatestCompletedMonthlyUpdateCampaignExcludingMonth,
  getLatestMonthlyUpdateCampaign,
  getSendingMonthlyUpdateCampaign,
  markMonthlyUpdateCampaignFailed,
  type NotificationCampaignRecord,
  type NotificationCampaignStatus,
} from "@/lib/notifications/monthly-update-campaigns";
import { createNotificationService } from "@/lib/notifications/core/notification-factory";
import {
  finalizeNotificationDeliveryAttempt,
  claimOriginalNotificationDeliveryAttempt,
} from "@/lib/notifications/notification-delivery-attempts";
import { persistOriginalMonthlyUpdateAudience } from "@/lib/notifications/notification-campaign-recipients";
import { sendOriginalMonthlyUpdateRecipient } from "@/lib/notifications/monthly-update-original-send";
import { getProfileWithRelationsById } from "@/lib/supabase/profiles";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  formatVisaBulletinMonthLong,
  getLatestVisaBulletinMonth,
} from "@/lib/visaBulletinHistory";

/** Conservative Worker-safe batching for July 16 MVP (small Pro/Power audience). */
export const MONTHLY_UPDATE_BATCH_SIZE = 5;
export const MONTHLY_UPDATE_BATCH_DELAY_MS = 250;
/** Above this sendable count, refuse sync bulk send — use Queues before production scale. */
export const MONTHLY_UPDATE_MAX_SYNC_RECIPIENTS = 75;

export type MonthlyUpdateControlStatus =
  | "Ready to Send"
  | "Sending"
  | "Completed"
  | "Completed with Failures"
  | "Already Sent"
  | "Not Ready";

export type MonthlyUpdateAudienceSummary = {
  bulletinMonthKey: string | null;
  bulletinMonthLabel: string | null;
  bulletinRefreshedAt: string | null;
  /** Active profiles considered (eligible + excluded). */
  activeUserCount: number;
  proCount: number;
  powerCount: number;
  internalTestCount: number;
  totalRecipients: number;
  skippedCount: number;
  skippedByReason: Partial<
    Record<
      import("@/lib/notifications/monthly-update-audience").MonthlyUpdateSkipReason,
      number
    >
  >;
  exclusionBreakdown: MonthlyUpdateExclusionBreakdown;
  lastSentAt: string | null;
  lastSentBulletinMonth: string | null;
  /** Completed_at for the current bulletin month only. Null if that month has not been sent. */
  currentCampaignSentAt: string | null;
  /** YYYY-MM of the latest completed campaign that is not the current bulletin month. */
  previousCampaignBulletinMonth: string | null;
  previousCampaignSentAt: string | null;
  /** Current bulletin-month campaign available for read-only delivery visibility. */
  campaignId: string | null;
  controlStatus: MonthlyUpdateControlStatus;
  campaignStatus: NotificationCampaignStatus | null;
  canSend: boolean;
  sendBlockedReason: string | null;
  provider: string;
};

/** Current-month campaigns take priority; otherwise expose the latest completed campaign for read-only delivery details. */
export function selectMonthlyUpdateDeliveryDetailsCampaignId(input: {
  currentCampaign: NotificationCampaignRecord | null;
  latestCampaign: NotificationCampaignRecord | null;
}): string | null {
  if (input.currentCampaign) {
    return input.currentCampaign.id;
  }

  return input.latestCampaign?.status !== "sending"
    ? input.latestCampaign?.id ?? null
    : null;
}

export type MonthlyUpdateBulkSendResult = {
  controlStatus: MonthlyUpdateControlStatus;
  bulletinMonthKey: string;
  bulletinMonthLabel: string;
  totalRecipients: number;
  successCount: number;
  failureCount: number;
  skippedCount: number;
  proCount: number;
  powerCount: number;
  internalTestCount: number;
  completedAt: string | null;
  provider: string;
  campaignId: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toControlStatus(
  campaign: NotificationCampaignRecord | null,
  options: {
    bulletinMonthKey: string | null;
    totalRecipients: number;
  }
): MonthlyUpdateControlStatus {
  if (!options.bulletinMonthKey) {
    return "Not Ready";
  }

  if (campaign?.status === "sending") {
    return "Sending";
  }

  if (campaign?.status === "completed") {
    return "Already Sent";
  }

  if (campaign?.status === "completed_with_failures") {
    return "Completed with Failures";
  }

  if (options.totalRecipients <= 0) {
    return "Not Ready";
  }

  return "Ready to Send";
}

async function getLastVisaBulletinRefreshAt(): Promise<string | null> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("admin_audit_log")
    .select("created_at")
    .eq("action", "force_sync_visa_bulletin")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[monthly-update] Failed to load bulletin refresh audit:", error);
    return null;
  }

  return data?.created_at ?? null;
}

/** Summary: one bulletin-month lookup + cheap local audience. No per-user email assembly. */
export async function buildMonthlyUpdateAudienceSummary(): Promise<MonthlyUpdateAudienceSummary> {
  const bulletinMonthKey = await getLatestVisaBulletinMonth();
  const bulletinMonthLabel = bulletinMonthKey
    ? formatVisaBulletinMonthLong(bulletinMonthKey)
    : null;
  const bulletinRefreshedAt = await getLastVisaBulletinRefreshAt();

  const emptyBreakdown = buildMonthlyUpdateExclusionBreakdown({});
  const audience = bulletinMonthKey
    ? await resolveMonthlyUpdateAudience()
    : {
        sendable: [],
        activeUserCount: 0,
        proCount: 0,
        powerCount: 0,
        internalTestCount: 0,
        totalRecipients: 0,
        skippedCount: 0,
        skippedByReason: {},
        exclusionBreakdown: emptyBreakdown,
      };

  const completedForMonth = bulletinMonthKey
    ? await getCompletedMonthlyUpdateCampaign(bulletinMonthKey)
    : null;
  const sendingForMonth = bulletinMonthKey
    ? await getSendingMonthlyUpdateCampaign(bulletinMonthKey)
    : null;
  const latestCampaign = await getLatestMonthlyUpdateCampaign();
  const previousCampaign = bulletinMonthKey
    ? await getLatestCompletedMonthlyUpdateCampaignExcludingMonth(bulletinMonthKey)
    : null;

  const blockingCampaign = sendingForMonth ?? completedForMonth;
  const deliveryDetailsCampaignId = selectMonthlyUpdateDeliveryDetailsCampaignId({
    currentCampaign: blockingCampaign,
    latestCampaign,
  });
  const controlStatus = toControlStatus(blockingCampaign, {
    bulletinMonthKey,
    totalRecipients: audience.totalRecipients,
  });

  let sendBlockedReason: string | null = null;
  let canSend = false;

  if (!bulletinMonthKey) {
    sendBlockedReason = "Visa Bulletin month is unavailable.";
  } else if (sendingForMonth) {
    sendBlockedReason = "A send is already in progress for this bulletin month.";
  } else if (completedForMonth) {
    sendBlockedReason =
      completedForMonth.status === "completed_with_failures"
        ? "This bulletin month already completed with failures. Duplicate send is blocked."
        : "This bulletin month was already sent successfully. Duplicate send is blocked.";
  } else if (audience.totalRecipients <= 0) {
    sendBlockedReason = "No eligible Pro/Power recipients for this update.";
  } else if (audience.totalRecipients > MONTHLY_UPDATE_MAX_SYNC_RECIPIENTS) {
    sendBlockedReason = `Audience (${audience.totalRecipients}) exceeds the safe synchronous limit (${MONTHLY_UPDATE_MAX_SYNC_RECIPIENTS}). Cloudflare Queues are required before production bulk sending.`;
  } else {
    canSend = true;
  }

  return {
    bulletinMonthKey,
    bulletinMonthLabel,
    bulletinRefreshedAt,
    activeUserCount: audience.activeUserCount,
    proCount: audience.proCount,
    powerCount: audience.powerCount,
    internalTestCount: audience.internalTestCount,
    totalRecipients: audience.totalRecipients,
    skippedCount: audience.skippedCount,
    skippedByReason: audience.skippedByReason,
    exclusionBreakdown: audience.exclusionBreakdown,
    lastSentAt:
      completedForMonth?.completed_at ??
      (latestCampaign?.status !== "sending" ? latestCampaign?.completed_at ?? null : null),
    lastSentBulletinMonth:
      completedForMonth?.bulletin_month ??
      (latestCampaign && latestCampaign.status !== "sending"
        ? latestCampaign.bulletin_month
        : null),
    currentCampaignSentAt: completedForMonth?.completed_at ?? null,
    previousCampaignBulletinMonth: previousCampaign?.bulletin_month ?? null,
    previousCampaignSentAt: previousCampaign?.completed_at ?? null,
    campaignId: deliveryDetailsCampaignId,
    controlStatus,
    campaignStatus: blockingCampaign?.status ?? null,
    canSend,
    sendBlockedReason,
    provider: "Resend",
  };
}

export async function sendMonthlyImmigrationUpdatesBulk(input: {
  actorProfileId: string;
  actorClerkUserId: string;
  actorEmail: string;
}): Promise<MonthlyUpdateBulkSendResult> {
  const summary = await buildMonthlyUpdateAudienceSummary();

  if (!summary.canSend || !summary.bulletinMonthKey || !summary.bulletinMonthLabel) {
    throw new Error(
      summary.sendBlockedReason ?? "Monthly Immigration Updates cannot be sent right now."
    );
  }

  const audience = await resolveMonthlyUpdateAudience();
  if (audience.totalRecipients <= 0) {
    throw new Error("No eligible Pro/Power recipients for this update.");
  }
  if (audience.totalRecipients > MONTHLY_UPDATE_MAX_SYNC_RECIPIENTS) {
    throw new Error(
      `Audience (${audience.totalRecipients}) exceeds the safe synchronous limit (${MONTHLY_UPDATE_MAX_SYNC_RECIPIENTS}). Cloudflare Queues are required before production bulk sending.`
    );
  }

  const campaign = await createSendingMonthlyUpdateCampaign({
    bulletinMonth: summary.bulletinMonthKey,
    proCount: audience.proCount,
    powerCount: audience.powerCount,
    totalRecipients: audience.totalRecipients,
    skippedCount: audience.skippedCount,
    actorProfileId: input.actorProfileId,
    actorClerkUserId: input.actorClerkUserId,
    actorEmail: input.actorEmail,
    provider: "resend",
  });

  let successCount = 0;
  let failureCount = 0;
  // Original audience exclusions are persisted separately and are intentionally
  // not mixed into compatibility counters for tracked campaigns.
  let skippedCount = 0;

  try {
    const recipients = await persistOriginalMonthlyUpdateAudience({
      campaignId: campaign.id,
      audience,
    });
    const recipientByProfileId = new Map(
      recipients.map((recipient) => [recipient.profile_id, recipient]),
    );
    const notificationService = createNotificationService();

    for (let index = 0; index < audience.sendable.length; index += 1) {
      const candidate = audience.sendable[index];
      const recipient = recipientByProfileId.get(
        candidate.profileWithRelations.profile.id,
      );
      if (!recipient) {
        throw new Error("Tracked monthly campaign audience persistence is incomplete.");
      }

      const outcome = await sendOriginalMonthlyUpdateRecipient({
        campaignRecipient: recipient,
        candidate,
        dependencies: {
          loadProfileWithRelations: getProfileWithRelationsById,
          claimAttempt: claimOriginalNotificationDeliveryAttempt,
          finalizeAttempt: finalizeNotificationDeliveryAttempt,
          prepare: prepareMonthlyImmigrationUpdateForUser,
          render: async (prepared) => {
            const emailProps = mapMonthlyImmigrationReportEmailProps(prepared.source);
            return renderMonthlyImmigrationReportEmail(emailProps);
          },
          send: ({ to, subject, html, text, idempotencyKey }) =>
            notificationService.sendEmail({
              to,
              subject,
              html,
              text,
              idempotencyKey,
              tags: [
                { name: "template", value: "monthly-immigration-report" },
                { name: "send_mode", value: "bulk_monthly_update" },
                { name: "campaign_id", value: campaign.id },
              ],
            }),
        },
      });

      if (outcome === "provider_accepted") {
        successCount += 1;
      } else if (
        outcome === "failed_before_provider" ||
        outcome === "failed_provider" ||
        outcome === "submission_unknown"
      ) {
        failureCount += 1;
      } else if (outcome === "skipped_ineligible") {
        skippedCount += 1;
      }

      const isBatchBoundary =
        (index + 1) % MONTHLY_UPDATE_BATCH_SIZE === 0 &&
        index + 1 < audience.sendable.length;
      if (isBatchBoundary) {
        await sleep(MONTHLY_UPDATE_BATCH_DELAY_MS);
      }
    }

    const completed = await completeMonthlyUpdateCampaign({
      campaignId: campaign.id,
      successCount,
      failureCount,
      skippedCount,
      proCount: audience.proCount,
      powerCount: audience.powerCount,
      totalRecipients: audience.totalRecipients,
    });

    return {
      controlStatus:
        failureCount > 0 ? "Completed with Failures" : "Completed",
      bulletinMonthKey: summary.bulletinMonthKey,
      bulletinMonthLabel: summary.bulletinMonthLabel,
      totalRecipients: audience.totalRecipients,
      successCount,
      failureCount,
      skippedCount,
      proCount: audience.proCount,
      powerCount: audience.powerCount,
      internalTestCount: audience.internalTestCount,
      completedAt: completed.completed_at,
      provider: "Resend",
      campaignId: campaign.id,
    };
  } catch (error: unknown) {
    await markMonthlyUpdateCampaignFailed({
      campaignId: campaign.id,
      successCount,
      failureCount: failureCount + 1,
      skippedCount,
    });
    throw error;
  }
}
