import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
  UNIVERSAL_DISCLAIMER_VERSION,
  type UniversalDisclaimerAcceptanceRecord,
} from "./universalDisclaimer";
import {
  clearUniversalDisclaimerCachesForTests,
  getCachedActiveProfileId,
  getCachedUniversalDisclaimerAcceptance,
  invalidateCachedUniversalDisclaimerAcceptance,
  setCachedActiveProfileId,
  setCachedUniversalDisclaimerAcceptance,
} from "./universalDisclaimerCache";

describe("IMMIFIN-LEGAL-001E — Bounded Immutable Session Acceptance Cache", () => {
  beforeEach(() => {
    clearUniversalDisclaimerCachesForTests();
  });

  const baseRecord: UniversalDisclaimerAcceptanceRecord = {
    id: "11111111-1111-1111-1111-111111111111",
    profileId: "22222222-2222-2222-2222-222222222222",
    clerkUserId: "user_perf_1",
    clerkSessionId: "sess_perf_1",
    version: UNIVERSAL_DISCLAIMER_VERSION,
    contentSha256: UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
    acceptanceStatus: "ACCEPTED",
    acceptedAtIso: "2026-12-08T22:50:00.000Z",
  };

  it("hits cache for identical session, version, and hash, and misses on new session, version bump, hash mismatch, or expiration", () => {
    const t0 = 1_000_000;
    setCachedUniversalDisclaimerAcceptance(baseRecord, t0);

    // Same session + version + hash -> hit
    const hit = getCachedUniversalDisclaimerAcceptance(
      { clerkUserId: "user_perf_1", clerkSessionId: "sess_perf_1" },
      t0 + 1_000,
    );
    assert.equal(hit?.id, baseRecord.id);

    // New login session -> guaranteed miss
    assert.equal(
      getCachedUniversalDisclaimerAcceptance(
        { clerkUserId: "user_perf_1", clerkSessionId: "sess_perf_2" },
        t0 + 1_000,
      ),
      null,
    );

    // Version change -> guaranteed miss (V1.3 vs V1.2, and cached V1.0/V1.1 vs V1.2)
    assert.equal(
      getCachedUniversalDisclaimerAcceptance(
        { clerkUserId: "user_perf_1", clerkSessionId: "sess_perf_1", version: "V1.3" },
        t0 + 1_000,
      ),
      null,
    );
    clearUniversalDisclaimerCachesForTests();
    setCachedUniversalDisclaimerAcceptance(
      {
        ...baseRecord,
        version: "V1.1",
        contentSha256: "f69d2a215dbbbb23b62d6f22152cbffebca243c959fca6cd5900a8df6b6a9f3c",
      },
      t0,
    );
    assert.equal(
      getCachedUniversalDisclaimerAcceptance(
        { clerkUserId: "user_perf_1", clerkSessionId: "sess_perf_1" },
        t0 + 1_000,
      ),
      null,
    );
    setCachedUniversalDisclaimerAcceptance(baseRecord, t0);

    // Content hash change -> guaranteed miss
    assert.equal(
      getCachedUniversalDisclaimerAcceptance(
        {
          clerkUserId: "user_perf_1",
          clerkSessionId: "sess_perf_1",
          contentSha256: "b".repeat(64),
        },
        t0 + 1_000,
      ),
      null,
    );

    // Expired TTL (> 5 minutes) -> miss
    assert.equal(
      getCachedUniversalDisclaimerAcceptance(
        { clerkUserId: "user_perf_1", clerkSessionId: "sess_perf_1" },
        t0 + 6 * 60 * 1000,
      ),
      null,
    );
  });

  it("invalidates cached session acceptance immediately on Decline & Logout", () => {
    const t0 = 2_000_000;
    setCachedUniversalDisclaimerAcceptance(baseRecord, t0);
    invalidateCachedUniversalDisclaimerAcceptance("user_perf_1", "sess_perf_1");
    assert.equal(
      getCachedUniversalDisclaimerAcceptance(
        { clerkUserId: "user_perf_1", clerkSessionId: "sess_perf_1" },
        t0 + 50,
      ),
      null,
    );
  });

  it("caches active profile IDs with a short 60s TTL", () => {
    const t0 = 3_000_000;
    setCachedActiveProfileId("user_perf_1", "prof_1", t0);
    assert.equal(getCachedActiveProfileId("user_perf_1", t0 + 30_000), "prof_1");
    assert.equal(getCachedActiveProfileId("user_perf_1", t0 + 61_000), null);
  });
});
