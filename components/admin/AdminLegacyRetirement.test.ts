import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminNotifyUserGroup } from "@/components/admin/AdminNotifyUserGroup";
import type { MonthlyUpdateAudienceSummary } from "@/components/admin/admin-notifications-ui";
import {
  buildStartPageAccessContext,
  getAvailableStartPageDestinations,
} from "@/lib/account/startPage";
import { ADMIN_DASHBOARD_OVERVIEW_PATH } from "@/lib/admin/admin-dashboard-nav";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

function sampleSummary(): MonthlyUpdateAudienceSummary {
  return {
    bulletinMonthKey: "2026-12",
    bulletinMonthLabel: "December 2026",
    bulletinRefreshedAt: "2026-12-14T18:00:00.000Z",
    activeUserCount: 10,
    proCount: 2,
    powerCount: 1,
    internalTestCount: 1,
    totalRecipients: 4,
    skippedCount: 6,
    exclusionBreakdown: {
      freePlan: 2,
      missingImmigrationProfile: 1,
      missingRequiredData: 1,
      notificationOptOut: 1,
      invalidEmail: 1,
      unsupportedProfile: 1,
    },
    lastSentAt: "2026-10-16T00:00:00.000Z",
    lastSentBulletinMonth: "2026-10",
    currentCampaignSentAt: null,
    previousCampaignBulletinMonth: "2026-10",
    previousCampaignSentAt: "2026-10-16T00:00:00.000Z",
    campaignId: null,
    controlStatus: "Ready to Send",
    campaignStatus: null,
    canSend: true,
    sendBlockedReason: null,
    provider: "Resend",
  };
}

describe("IMM-ADMIN-001 — Legacy Admin retirement & DS2 parity", () => {
  it("renders collapsible 6-category Excluded Recipients Breakdown in DS2 AdminNotifyUserGroup", () => {
    const html = renderToStaticMarkup(
      createElement(AdminNotifyUserGroup, { initialSummary: sampleSummary() }),
    );

    assert.match(html, /Excluded recipients breakdown \(6\)/);
    assert.match(html, />Actual Pro</);
    assert.match(html, />Actual Power</);
    assert.match(html, />Internal Test</);
    assert.match(html, />Total Eligible</);
    assert.match(html, /Free Plan/);
    assert.match(html, /Missing Immigration Profile/);
    assert.match(html, /Missing Required Data/);
    assert.match(html, /Notification Opt-Out/);
    assert.match(html, /Invalid Email/);
    assert.match(html, /Unsupported Profile/);
    assert.match(html, /<details/);
  });

  it("redirects /admin to /admin/overview behind requireAdminPage with disclaimer continuation", () => {
    const adminPageSrc = readFileSync("app/(my-immifin-workspace)/admin/page.tsx", "utf8");
    const requireAdminPageSrc = readFileSync("lib/admin/requireAdminPage.ts", "utf8");

    assert.match(adminPageSrc, /requireAdminPage\(ADMIN_DASHBOARD_OVERVIEW_PATH\)/);
    assert.match(adminPageSrc, /redirect\(ADMIN_DASHBOARD_OVERVIEW_PATH\)/);
    assert.doesNotMatch(adminPageSrc, /AdminMonthlyUpdateControlCenter/);
    assert.doesNotMatch(adminPageSrc, /AdminSendMonthlyImmigrationUpdateForm/);
    assert.match(requireAdminPageSrc, /buildDisclaimerRedirectHref/);
    assert.match(requireAdminPageSrc, /requireAdmin\(\)/);
  });

  it("removes obsolete /admin link from AdminDashboardOverviewMock", () => {
    const overviewSrc = readFileSync("components/admin/AdminDashboardOverviewMock.tsx", "utf8");
    assert.doesNotMatch(overviewSrc, /Go to current admin tools/);
    assert.doesNotMatch(overviewSrc, /href="\/admin"/);
  });

  it("resolves saved admin-dashboard start-page preference directly to /admin/overview for admins only", () => {
    const adminCtx = buildStartPageAccessContext({ tier: "power", role: "admin" });
    const userCtx = buildStartPageAccessContext({ tier: "power", role: "user" });

    const adminDest = getAvailableStartPageDestinations(adminCtx).find(
      (d) => d.id === "admin-dashboard",
    );
    assert.ok(adminDest);
    assert.equal(adminDest.href, ADMIN_DASHBOARD_OVERVIEW_PATH);
    assert.equal(adminDest.href, "/admin/overview");

    const userDest = getAvailableStartPageDestinations(userCtx).find(
      (d) => d.id === "admin-dashboard",
    );
    assert.equal(userDest, undefined);
  });

  it("retains legacy component source files temporarily per scope", () => {
    for (const filePath of [
      "components/admin/AdminMonthlyUpdateControlCenter.tsx",
      "components/admin/AdminSendMonthlyImmigrationUpdateForm.tsx",
      "components/admin/AdminNotificationTestForm.tsx",
      "components/admin/AdminMonthlyImmigrationReportPreview.tsx",
    ]) {
      assert.equal(existsSync(filePath), true, `Expected retained legacy file: ${filePath}`);
    }
  });
});
