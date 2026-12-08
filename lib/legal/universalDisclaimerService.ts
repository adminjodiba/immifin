import "server-only";

import {
  UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
  UNIVERSAL_DISCLAIMER_VERSION,
  type UniversalDisclaimerAcceptanceRecord,
} from "@/lib/legal/universalDisclaimer";
import { isWriteFreezeEnabled, WriteFrozenError } from "@/lib/platform/writeFreeze";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

type LegalSessionAcceptanceRow = {
  id: string;
  profile_id: string;
  clerk_user_id: string;
  clerk_session_id: string;
  disclaimer_version: string;
  content_sha256: string;
  acceptance_status: "ACCEPTED";
  accepted_at: string;
};

export type UniversalDisclaimerLookupResult = Readonly<{
  acceptance: UniversalDisclaimerAcceptanceRecord | null;
  migrationPending: boolean;
}>;

export class UniversalDisclaimerMigrationPendingError extends Error {
  readonly code = "UNIVERSAL_DISCLAIMER_MIGRATION_PENDING" as const;
  readonly status = 503;

  constructor(
    message = "Universal disclaimer session acceptance migration (034) is pending authorization and deployment.",
  ) {
    super(message);
    this.name = "UniversalDisclaimerMigrationPendingError";
  }
}

export function isMissingUniversalLegalSchemaError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? `${String((error as { code?: unknown }).code ?? "")} ${String((error as { message?: unknown }).message ?? "")}`
        : String(error ?? "");
  return /42P01|42883|PGRST202|PGRST205|does not exist|Could not find the (table|function)/i.test(
    message,
  );
}

function toRecord(row: LegalSessionAcceptanceRow): UniversalDisclaimerAcceptanceRecord {
  return {
    id: row.id,
    profileId: row.profile_id,
    clerkUserId: row.clerk_user_id,
    clerkSessionId: row.clerk_session_id,
    version: row.disclaimer_version,
    contentSha256: row.content_sha256,
    acceptanceStatus: row.acceptance_status,
    acceptedAtIso: row.accepted_at,
  };
}

export async function getUniversalDisclaimerSessionAcceptance(input: Readonly<{
  profileId: string;
  clerkSessionId: string;
  version?: string;
  contentSha256?: string;
}>): Promise<UniversalDisclaimerLookupResult> {
  const version = input.version ?? UNIVERSAL_DISCLAIMER_VERSION;
  const contentSha256 = input.contentSha256 ?? UNIVERSAL_DISCLAIMER_CANONICAL_SHA256;

  const { data, error } = await getSupabaseAdminClient().rpc(
    "get_universal_legal_session_acceptance",
    {
      p_profile_id: input.profileId,
      p_clerk_session_id: input.clerkSessionId,
      p_disclaimer_version: version,
      p_content_sha256: contentSha256,
    },
  );

  if (error) {
    if (isMissingUniversalLegalSchemaError(error)) {
      return { acceptance: null, migrationPending: true };
    }
    throw new Error(`Unable to read Universal disclaimer acceptance status: ${error.message}`);
  }

  const rows = Array.isArray(data) ? (data as LegalSessionAcceptanceRow[]) : data ? [data as LegalSessionAcceptanceRow] : [];
  const row = rows[0] ?? null;

  return {
    acceptance: row ? toRecord(row) : null,
    migrationPending: false,
  };
}

export async function recordUniversalDisclaimerSessionAcceptance(input: Readonly<{
  profileId: string;
  clerkUserId: string;
  clerkSessionId: string;
  version?: string;
  contentSha256?: string;
}>): Promise<UniversalDisclaimerAcceptanceRecord> {
  if (isWriteFreezeEnabled()) {
    throw new WriteFrozenError();
  }

  const version = input.version ?? UNIVERSAL_DISCLAIMER_VERSION;
  const contentSha256 = input.contentSha256 ?? UNIVERSAL_DISCLAIMER_CANONICAL_SHA256;

  const { data, error } = await getSupabaseAdminClient()
    .rpc("record_universal_legal_session_acceptance", {
      p_profile_id: input.profileId,
      p_clerk_user_id: input.clerkUserId,
      p_clerk_session_id: input.clerkSessionId,
      p_disclaimer_version: version,
      p_content_sha256: contentSha256,
    })
    .single();

  if (error) {
    if (isMissingUniversalLegalSchemaError(error)) {
      throw new UniversalDisclaimerMigrationPendingError();
    }
    throw new Error(`Unable to record Universal disclaimer acceptance: ${error.message}`);
  }

  return toRecord(data as LegalSessionAcceptanceRow);
}
