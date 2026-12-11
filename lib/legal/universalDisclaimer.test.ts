import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { LegalDisclaimerRequiredError, isLegalDisclaimerRequiredError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { isMutatingSupabaseRpc } from "@/lib/platform/writeFreeze";
import {
  UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
  UNIVERSAL_DISCLAIMER_DOCUMENT,
  UNIVERSAL_DISCLAIMER_PATH,
  UNIVERSAL_DISCLAIMER_VERSION,
  buildDisclaimerRedirectHref,
  computeUniversalDisclaimerSha256,
  isUniversalDisclaimerAcceptanceCurrent,
  resolveUniversalDisclaimerGateState,
  sanitizeDisclaimerNextPath,
  type UniversalDisclaimerAcceptanceRecord,
} from "./universalDisclaimer";

const root = process.cwd();

describe("IMMIFIN-LEGAL-001 — Universal Disclaimer Domain Contract", () => {
  it("pins exact canonical SHA-256 for Founder-approved V1.2 text including Terms of Use acknowledgement", async () => {
    const computed = await computeUniversalDisclaimerSha256(UNIVERSAL_DISCLAIMER_DOCUMENT);
    assert.equal(UNIVERSAL_DISCLAIMER_VERSION, "V1.2");
    assert.equal(computed, UNIVERSAL_DISCLAIMER_CANONICAL_SHA256);
    assert.equal(computed, "333e6ccd14b43e14cbb364e5e1e60a83647dff865f816e34b6bee263dda89509");
    assert.match(computed, /^[0-9a-f]{64}$/);
  });

  it("preserves exact approved Immigration, Finance, Life, Limitation of Liability, and Terms of Use wording", () => {
    assert.equal(UNIVERSAL_DISCLAIMER_DOCUMENT.sections.length, 3);
    assert.equal(UNIVERSAL_DISCLAIMER_DOCUMENT.sections[0]?.heading, "Immigration Disclaimer");
    assert.equal(
      UNIVERSAL_DISCLAIMER_DOCUMENT.sections[0]?.body,
      "IMMIFIN provides immigration-related information, priority dates, eligibility dates, processing times, visa probabilities and projections for informational and educational purposes only. Information may be inaccurate, incomplete, outdated or subject to change. IMMIFIN does not provide legal or immigration advice. Users must independently verify all information before taking any action.",
    );
    assert.equal(UNIVERSAL_DISCLAIMER_DOCUMENT.sections[1]?.heading, "Finance Disclaimer");
    assert.equal(
      UNIVERSAL_DISCLAIMER_DOCUMENT.sections[1]?.body,
      "IMMIFIN provides financial calculations, tax estimates, take-home pay, savings projections and other financial information for informational and educational purposes only. Results may contain inaccuracies, omissions or outdated information and do not constitute financial, tax or investment advice. Users must independently verify all calculations before making financial decisions.",
    );
    assert.equal(UNIVERSAL_DISCLAIMER_DOCUMENT.sections[2]?.heading, "Life Disclaimer");
    assert.equal(
      UNIVERSAL_DISCLAIMER_DOCUMENT.sections[2]?.body,
      "IMMIFIN may provide life-related information, lifestyle insights, personal development guidance, astrological interpretations, predictions and projections for informational, educational and entertainment purposes only. Such information is interpretive in nature, may be inaccurate or incomplete, and does not guarantee any future event or outcome. IMMIFIN does not provide medical, psychological or other professional advice. Users must exercise independent judgment and seek qualified professional guidance before making significant personal, health or lifestyle decisions.",
    );
    assert.equal(
      UNIVERSAL_DISCLAIMER_DOCUMENT.limitationOfLiability.heading,
      "Limitation of Liability",
    );
    assert.equal(
      UNIVERSAL_DISCLAIMER_DOCUMENT.limitationOfLiability.body,
      "Users are solely responsible for any decisions or actions taken based on information provided by IMMIFIN. To the maximum extent permitted by applicable law, IMMIFIN and its owners, operators, affiliates and service providers shall not be liable for any financial loss, damages, expenses, adverse immigration, personal, health or lifestyle consequences, or other losses arising from reliance upon or use of the platform's information, estimates, calculations or projections.",
    );
    assert.equal(
      UNIVERSAL_DISCLAIMER_DOCUMENT.termsAcknowledgement.text,
      "By clicking Accept & Continue, you acknowledge that you have read and understood this disclaimer and agree to the IMMIFIN Terms of Use.",
    );
    assert.equal(UNIVERSAL_DISCLAIMER_DOCUMENT.termsAcknowledgement.termsPath, "/terms");
    assert.equal(UNIVERSAL_DISCLAIMER_DOCUMENT.termsAcknowledgement.termsLastUpdated, "2025-06-22");
  });

  it("requires fresh acknowledgement on V1.0/V1.1 -> V1.2 upgrade, new session, version bump, or content hash mismatch", () => {
    const legacyV10Record: UniversalDisclaimerAcceptanceRecord = {
      id: "00000000-0000-0000-0000-000000000010",
      profileId: "22222222-2222-2222-2222-222222222222",
      clerkUserId: "user_abc",
      clerkSessionId: "sess_1",
      version: "V1.0",
      contentSha256: "d71238b6f575ebd75f2c850e6d8e90340c46c9127722474e2e9d55cd9e3f210c",
      acceptanceStatus: "ACCEPTED",
      acceptedAtIso: "2026-12-08T17:00:00.000Z",
    };

    const legacyV11Record: UniversalDisclaimerAcceptanceRecord = {
      id: "00000000-0000-0000-0000-000000000011",
      profileId: "22222222-2222-2222-2222-222222222222",
      clerkUserId: "user_abc",
      clerkSessionId: "sess_1",
      version: "V1.1",
      contentSha256: "f69d2a215dbbbb23b62d6f22152cbffebca243c959fca6cd5900a8df6b6a9f3c",
      acceptanceStatus: "ACCEPTED",
      acceptedAtIso: "2026-12-08T19:30:00.000Z",
    };

    // Previously accepted V1.0 and V1.1 sessions must freshly acknowledge V1.2
    const v10UpgradeGate = resolveUniversalDisclaimerGateState({
      clerkSessionId: "sess_1",
      acceptance: legacyV10Record,
    });
    assert.equal(v10UpgradeGate.status, "REQUIRED");
    assert.equal(v10UpgradeGate.reason, "VERSION_OUTDATED");

    const v11UpgradeGate = resolveUniversalDisclaimerGateState({
      clerkSessionId: "sess_1",
      acceptance: legacyV11Record,
    });
    assert.equal(v11UpgradeGate.status, "REQUIRED");
    assert.equal(v11UpgradeGate.reason, "VERSION_OUTDATED");

    const baseRecord: UniversalDisclaimerAcceptanceRecord = {
      id: "11111111-1111-1111-1111-111111111111",
      profileId: "22222222-2222-2222-2222-222222222222",
      clerkUserId: "user_abc",
      clerkSessionId: "sess_1",
      version: UNIVERSAL_DISCLAIMER_VERSION,
      contentSha256: UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
      acceptanceStatus: "ACCEPTED",
      acceptedAtIso: "2026-12-08T17:00:00.000Z",
    };

    // Same session + version + hash -> ACCEPTED
    assert.equal(isUniversalDisclaimerAcceptanceCurrent(baseRecord, "sess_1"), true);
    assert.equal(
      resolveUniversalDisclaimerGateState({ clerkSessionId: "sess_1", acceptance: baseRecord })
        .status,
      "ACCEPTED",
    );

    // New login session -> REQUIRED (SESSION_MISMATCH)
    const newSessionGate = resolveUniversalDisclaimerGateState({
      clerkSessionId: "sess_2",
      acceptance: baseRecord,
    });
    assert.equal(newSessionGate.status, "REQUIRED");
    assert.equal(newSessionGate.reason, "SESSION_MISMATCH");

    // Version change -> REQUIRED (VERSION_OUTDATED)
    const versionBumpGate = resolveUniversalDisclaimerGateState({
      clerkSessionId: "sess_1",
      acceptance: baseRecord,
      requiredVersion: "V1.3",
    });
    assert.equal(versionBumpGate.status, "REQUIRED");
    assert.equal(versionBumpGate.reason, "VERSION_OUTDATED");

    // Content hash mismatch -> REQUIRED (CONTENT_HASH_MISMATCH)
    const hashMismatchGate = resolveUniversalDisclaimerGateState({
      clerkSessionId: "sess_1",
      acceptance: baseRecord,
      requiredContentSha256: "a".repeat(64),
    });
    assert.equal(hashMismatchGate.status, "REQUIRED");
    assert.equal(hashMismatchGate.reason, "CONTENT_HASH_MISMATCH");

    // Write-freeze active -> REQUIRED with persistence blocked
    const frozenGate = resolveUniversalDisclaimerGateState({
      clerkSessionId: "sess_1",
      acceptance: null,
      writeFreezeActive: true,
    });
    assert.equal(frozenGate.status, "REQUIRED");
    assert.equal(frozenGate.writeFreezeBlocked, true);
    assert.equal(frozenGate.canPersistAcceptance, false);
  });

  it("sanitizes redirect targets to prevent open redirects and loops", () => {
    assert.equal(sanitizeDisclaimerNextPath("/dashboard"), "/dashboard");
    assert.equal(sanitizeDisclaimerNextPath("/finance/take-home-pay-savings?x=1"), "/finance/take-home-pay-savings?x=1");
    assert.equal(sanitizeDisclaimerNextPath("https://evil.example"), "/auth/start");
    assert.equal(sanitizeDisclaimerNextPath("//evil.example"), "/auth/start");
    assert.equal(sanitizeDisclaimerNextPath("/disclaimer"), "/auth/start");
    assert.equal(sanitizeDisclaimerNextPath("/login"), "/auth/start");
    assert.equal(sanitizeDisclaimerNextPath("/signup"), "/auth/start");
    assert.equal(buildDisclaimerRedirectHref("/admin"), `${UNIVERSAL_DISCLAIMER_PATH}?next=%2Fadmin`);
    assert.equal(buildDisclaimerRedirectHref("/disclaimer"), UNIVERSAL_DISCLAIMER_PATH);
  });

  it("maps LegalDisclaimerRequiredError to structured HTTP 403 JSON in authErrorResponse", async () => {
    const err = new LegalDisclaimerRequiredError();
    assert.equal(isLegalDisclaimerRequiredError(err), true);
    const res = authErrorResponse(err);
    assert.equal(res.status, 403);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.code, "LEGAL_DISCLAIMER_REQUIRED");
    assert.equal(body.disclaimerVersion, UNIVERSAL_DISCLAIMER_VERSION);
    assert.equal(body.redirectTo, UNIVERSAL_DISCLAIMER_PATH);
  });
});

describe("IMMIFIN-LEGAL-001 — Security, Migration 034, Write-Freeze & UI Contracts", () => {
  const migration034 = readFileSync(
    join(root, "supabase", "migrations", "20261208120000_034_universal_legal_session_acceptances.sql"),
    "utf8",
  );
  const middlewareSource = readFileSync(join(root, "middleware.ts"), "utf8");
  const screenSource = readFileSync(
    join(root, "components", "legal", "UniversalDisclaimerScreen.tsx"),
    "utf8",
  );
  const cssSource = readFileSync(
    join(root, "components", "legal", "UniversalDisclaimerScreen.module.css"),
    "utf8",
  );

  it("defines append-only RLS-protected migration 034 and registers RPC in write-freeze", () => {
    assert.match(migration034, /create table public\.legal_session_acceptances/);
    assert.match(
      migration034,
      /unique \(profile_id, clerk_session_id, disclaimer_version, content_sha256\)/,
    );
    assert.match(migration034, /before update or delete or truncate on public\.legal_session_acceptances/);
    assert.match(migration034, /LEGAL_SESSION_ACCEPTANCE_IMMUTABLE/);
    assert.match(migration034, /alter table public\.legal_session_acceptances enable row level security;/);
    assert.match(
      migration034,
      /revoke all on table public\.legal_session_acceptances from public, anon, authenticated, service_role;/,
    );
    assert.match(
      migration034,
      /grant execute on function public\.record_universal_legal_session_acceptance\(uuid, text, text, text, text\) to service_role;/,
    );
    assert.equal(isMutatingSupabaseRpc("record_universal_legal_session_acceptance"), true);
  });

  it("keeps middleware.ts lightweight and Clerk-auth-only (no Supabase lookup)", () => {
    assert.equal(middlewareSource.includes("legal_session_acceptances"), false);
    assert.equal(middlewareSource.includes("supabase"), false);
  });

  it("enforces bold red Limitation of Liability, in-page read-only Terms of Use modal, and exactly two action buttons with no checkbox or close button", () => {
    const termsModalSource = readFileSync(
      join(root, "components", "legal", "TermsOfUseModal.tsx"),
      "utf8",
    );
    const termsModalCss = readFileSync(
      join(root, "components", "legal", "TermsOfUseModal.module.css"),
      "utf8",
    );
    const termsContentSource = readFileSync(
      join(root, "components", "legal", "TermsOfServiceContent.tsx"),
      "utf8",
    );
    const termsPageSource = readFileSync(
      join(root, "app", "terms", "page.tsx"),
      "utf8",
    );
    const termsDocSource = readFileSync(
      join(root, "lib", "legal", "termsOfService.ts"),
      "utf8",
    );

    assert.match(cssSource, /\.liabilityHeading[\s\S]*font-weight:\s*700;[\s\S]*color:\s*#b91c1c;/);
    assert.match(cssSource, /\.liabilityBody[\s\S]*font-weight:\s*700;[\s\S]*color:\s*#b91c1c;/);
    assert.match(screenSource, /Accept (&|&amp;) Continue/);
    assert.match(screenSource, /Decline & Logout/);
    assert.match(screenSource, /UNIVERSAL_DISCLAIMER_DOCUMENT\.termsAcknowledgement/);
    assert.match(screenSource, /<TermsOfUseModal/);
    assert.match(screenSource, /aria-haspopup="dialog"/);
    assert.equal(screenSource.includes('target="_blank"'), false, "Terms of Use inside Universal Disclaimer must open an in-page modal, not a new tab");
    assert.equal(screenSource.includes('type="checkbox"'), false);
    assert.equal(screenSource.includes("window.confirm"), false);

    // Single canonical Terms of Service source shared by /terms and TermsOfUseModal
    assert.match(termsDocSource, /Last updated: June 22, 2025/);
    assert.match(termsDocSource, /Acceptance of Terms/);
    assert.match(termsDocSource, /IMMIFIN Intelligence/);
    assert.match(termsContentSource, /TERMS_OF_SERVICE_DOCUMENT/);
    assert.match(termsPageSource, /<TermsOfServiceContent \/>/);
    assert.match(termsModalSource, /<TermsOfServiceContent/);

    // Read-only modal accessibility, layout, scroll lock, focus trap, Escape, and zero acceptance mutations
    assert.match(termsModalSource, /role="dialog"/);
    assert.match(termsModalSource, /aria-modal="true"/);
    assert.match(termsModalSource, /event\.key === "Escape"/);
    assert.match(termsModalSource, /event\.key !== "Tab"/);
    assert.match(termsModalSource, /document\.body\.style\.overflow = "hidden"/);
    assert.match(termsModalSource, /returnFocusRef/);
    assert.equal(termsModalSource.includes("fetch("), false, "TermsOfUseModal must be strictly read-only and never record acceptance");
    assert.equal(termsModalSource.includes("UNIVERSAL_DISCLAIMER_API_PATH"), false);
    assert.match(termsModalCss, /max-width:\s*850px;/);
    assert.match(termsModalCss, /max-height:\s*85vh;/);
    assert.match(termsModalCss, /overflow-y:\s*auto;/);

    // Desktop landscape optimization (IMMIFIN-LEGAL-002C)
    assert.match(cssSource, /\.card[\s\S]*max-width:\s*1280px;/);
    assert.match(cssSource, /\.sectionsGrid[\s\S]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
    assert.match(cssSource, /@media\s*\(max-width:\s*960px\)[\s\S]*grid-template-columns:\s*1fr;/);
  });

  it("reuses standard Clerk signOut({ redirectUrl: '/' }) with hydration/duplicate-click guards and post-logout cross-tab sync, without redundant custom decline route (IMMIFIN-LEGAL-001J)", () => {
    const declineRoutePath = join(root, "app", "api", "legal", "disclaimer", "decline", "route.ts");
    assert.equal(existsSync(declineRoutePath), false, "redundant custom decline API route must be removed");

    const clerkLoadedIdx = screenSource.indexOf("if (!clerkLoaded)");
    const signOutIdx = screenSource.indexOf('await signOut({ redirectUrl: "/" })');
    const clearCacheIdx = screenSource.indexOf("clearContactStatusCache()", signOutIdx);
    const broadcastDeclinedIdx = screenSource.indexOf('type: "DECLINED"', signOutIdx);

    assert.ok(clerkLoadedIdx > 0, "Decline handler must guard on Clerk hydration readiness");
    assert.ok(signOutIdx > clerkLoadedIdx, "standard Clerk signOut({ redirectUrl: '/' }) must run after hydration check");
    assert.ok(clearCacheIdx > signOutIdx, "local caches must be cleared after signOut resolves");
    assert.ok(broadcastDeclinedIdx > signOutIdx, "cross-tab DECLINED broadcast must fire only after signOut resolves");
    assert.equal(screenSource.includes("/api/legal/disclaimer/decline"), false, "must not call removed custom decline endpoint");
  });

  it("retains Accept & Continue label without Saving..., guards against duplicate submits, and aborts stalled requests cleanly (IMMIFIN-LEGAL-001D / LEGAL-002)", () => {
    const disclaimerRouteSource = readFileSync(
      join(root, "app", "api", "legal", "disclaimer", "route.ts"),
      "utf8",
    );
    assert.equal(screenSource.includes("Saving..."), false, "must not display customer-facing Saving... wording");
    assert.match(screenSource, /Accept &amp; Continue/);
    assert.match(screenSource, /submittingRef\.current/);
    assert.match(screenSource, /new AbortController\(\)/);
    assert.match(screenSource, /aria-busy=\{busyAction === "acknowledge"\}/);
    assert.match(disclaimerRouteSource, /requireLightweightSession\(\)/);
  });

  it("isolates /disclaimer in SiteShell from background protected API providers and anchors cache on globalThis (IMMIFIN-LEGAL-001G)", () => {
    const siteShellSource = readFileSync(join(root, "components", "SiteShell.tsx"), "utf8");
    const cacheSource = readFileSync(
      join(root, "lib", "legal", "universalDisclaimerCache.ts"),
      "utf8",
    );
    const serviceSource = readFileSync(
      join(root, "lib", "legal", "universalDisclaimerService.ts"),
      "utf8",
    );
    assert.match(siteShellSource, /if \(pathname === "\/disclaimer" \|\| pathname\.startsWith\("\/disclaimer\/"\)\)/);
    assert.match(cacheSource, /__immifinUniversalDisclaimerCaches/);
    assert.match(serviceSource, /runRpcWithTransientRetry/);
  });
});
