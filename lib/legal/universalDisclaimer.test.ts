import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  it("pins exact canonical SHA-256 for Founder-approved V1.1 text", async () => {
    const computed = await computeUniversalDisclaimerSha256(UNIVERSAL_DISCLAIMER_DOCUMENT);
    assert.equal(UNIVERSAL_DISCLAIMER_VERSION, "V1.1");
    assert.equal(computed, UNIVERSAL_DISCLAIMER_CANONICAL_SHA256);
    assert.match(computed, /^[0-9a-f]{64}$/);
  });

  it("preserves exact approved Immigration, Finance, Life, and Limitation of Liability wording", () => {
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
  });

  it("requires fresh acknowledgement on V1.0 -> V1.1 upgrade, new session, version bump, or content hash mismatch", () => {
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

    // Previously accepted V1.0 session must freshly acknowledge V1.1
    const v10UpgradeGate = resolveUniversalDisclaimerGateState({
      clerkSessionId: "sess_1",
      acceptance: legacyV10Record,
    });
    assert.equal(v10UpgradeGate.status, "REQUIRED");
    assert.equal(v10UpgradeGate.reason, "VERSION_OUTDATED");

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
      requiredVersion: "V1.2",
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

  it("enforces bold red Limitation of Liability and exactly two action buttons with no checkbox or close button", () => {
    assert.match(cssSource, /\.liabilityHeading[\s\S]*font-weight:\s*700;[\s\S]*color:\s*#b91c1c;/);
    assert.match(cssSource, /\.liabilityBody[\s\S]*font-weight:\s*700;[\s\S]*color:\s*#b91c1c;/);
    assert.match(screenSource, /Acknowledge (&|&amp;) Continue/);
    assert.match(screenSource, /Decline & Logout/);
    assert.equal(screenSource.includes('type="checkbox"'), false);
    assert.equal(screenSource.includes("window.confirm"), false);
  });

  it("revokes Clerk session server-side with zero Supabase calls, invalidates caches, clears cookies via signOut callback, broadcasts after logout, and performs hard navigation on Decline & Logout (IMMIFIN-LEGAL-001C / 001H)", () => {
    const declineRouteSource = readFileSync(
      join(root, "app", "api", "legal", "disclaimer", "decline", "route.ts"),
      "utf8",
    );
    assert.match(declineRouteSource, /const \{ userId, sessionId \} = await auth\(\);/);
    assert.match(declineRouteSource, /client\.sessions\.revokeSession\(sessionId\)/);
    assert.match(declineRouteSource, /invalidateCachedUniversalDisclaimerAcceptance\(userId, sessionId\)/);
    assert.match(declineRouteSource, /invalidateCachedActiveProfileId\(userId\)/);
    assert.match(declineRouteSource, /response\.cookies\.set\("__session", ""/);
    assert.equal(declineRouteSource.includes("requireLightweightSession"), false, "decline route must not depend on Supabase profile lookups");
    assert.equal(declineRouteSource.includes("getSupabaseAdminClient"), false);
    assert.equal(declineRouteSource.includes("recordUniversalDisclaimerSessionAcceptance"), false);
    assert.match(declineRouteSource, /"Cache-Control": "no-store"/);

    // Ensure strict ordering in UniversalDisclaimerScreen.tsx:
    // server revoke -> signOut(finishClientLogout) -> clearContactStatusCache() -> broadcastTabSync(DECLINED) -> window.location.replace("/")
    const revokeIdx = screenSource.indexOf("UNIVERSAL_DISCLAIMER_DECLINE_API_PATH");
    const finishIdx = screenSource.indexOf("const finishClientLogout = () =>");
    const clearCacheIdx = screenSource.indexOf("clearContactStatusCache()", finishIdx);
    const broadcastDeclinedIdx = screenSource.indexOf('type: "DECLINED"', finishIdx);
    const hardRedirectIdx = screenSource.indexOf('window.location.replace("/")', broadcastDeclinedIdx);
    const signOutCallIdx = screenSource.indexOf("await signOut(finishClientLogout)");

    assert.ok(revokeIdx > 0, "Decline handler must call server-side session revocation endpoint");
    assert.ok(finishIdx > revokeIdx, "finishClientLogout must be defined after server-side revocation check");
    assert.ok(clearCacheIdx > finishIdx, "local caches must be cleared in finishClientLogout");
    assert.ok(broadcastDeclinedIdx > clearCacheIdx, "cross-tab DECLINED broadcast must fire after cache clear");
    assert.ok(hardRedirectIdx > broadcastDeclinedIdx, "hard navigation window.location.replace('/') must run last");
    assert.ok(signOutCallIdx > hardRedirectIdx, "signOut(finishClientLogout) must invoke finishClientLogout upon client sign-out completion");
    assert.equal(screenSource.includes('signOut({ redirectUrl: "/" })'), false, "must not rely on soft Next.js 15 router redirect inside signOut");
  });

  it("retains Acknowledge & Continue label without Saving..., guards against duplicate submits, and aborts stalled requests cleanly (IMMIFIN-LEGAL-001D)", () => {
    const disclaimerRouteSource = readFileSync(
      join(root, "app", "api", "legal", "disclaimer", "route.ts"),
      "utf8",
    );
    assert.equal(screenSource.includes("Saving..."), false, "must not display customer-facing Saving... wording");
    assert.match(screenSource, /Acknowledge &amp; Continue/);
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
