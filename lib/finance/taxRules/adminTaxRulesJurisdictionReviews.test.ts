import assert from "node:assert/strict";
import { test } from "node:test";
import { createAdminTaxRulesJurisdictionReviewService } from "./adminTaxRulesJurisdictionReviews";
import type { AdminTaxRulesetDetail } from "./adminTaxRulesTypes";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import { hashCanonicalTaxRuleset } from "./canonical";

const id = "10000000-0000-4000-8000-000000000001";
const head = "10000000-0000-4000-8000-000000000002";
const canonical = {
  ...prepareInactive2026V3EitcCandidateRuleset().ruleset,
  id: "synthetic-jurisdiction-review", version: "2099.1",
};
const digest = hashCanonicalTaxRuleset(canonical);
const pending = { jurisdiction: "GA", decision: "PENDING", canonicalSha256: digest, supersedesId: null, reason: "Review requested" };
const payload = (value: unknown) => async () => value;
const ruleset: AdminTaxRulesetDetail = {
  id, rulesetKey: canonical.rulesetKey, canonicalRulesetId: canonical.id, taxYear: canonical.taxYear,
  version: canonical.version, schemaVersion: 2, status: "imported", canonicalPayload: canonical,
  canonicalSha256: digest, sourceReferences: canonical.sources, sourceFilename: "synthetic.json",
  sourceSha256: "c".repeat(64), validationReport: {}, importedAt: "2026-12-05T00:00:00Z",
  importedByClerkUserId: "fixture-admin", publishedAt: null, publishedByClerkUserId: null,
  archivedAt: null, archivedByClerkUserId: null, supersededByRulesetId: null,
};
type Dependencies = Parameters<typeof createAdminTaxRulesJurisdictionReviewService>[0];

function fixture(overrides: Partial<Dependencies> = {}) {
  const appended: Parameters<Dependencies["append"]>[0][] = [];
  const listed: Parameters<Dependencies["list"]>[0][] = [];
  return {
    appended,
    listed,
    service: createAdminTaxRulesJurisdictionReviewService({
      authorize: async () => "authenticated-admin",
      getRuleset: async () => ruleset,
      append: async (parameters) => {
        appended.push(parameters);
        return { data: { id: head }, error: null };
      },
      list: async (parameters) => {
        listed.push(parameters);
        return { data: [{ id: head }], error: null };
      },
      ...overrides,
    }),
  };
}

test("denies both intake and retrieval before touching request bodies or database dependencies", async () => {
  const denied = new Error("Admin authorization denied");
  const { service } = fixture({
    authorize: async () => { throw denied; },
    getRuleset: async () => assert.fail("Unexpected ruleset lookup"),
    list: async () => assert.fail("Unexpected history lookup"),
  });
  await assert.rejects(service.append(id, async () => assert.fail("Unexpected body read")), denied);
  await assert.rejects(service.list(id, new URLSearchParams("jurisdiction=GA")), denied);
});

test("derives lineage and recorder from trusted sources and forwards the explicit chain head", async () => {
  const { service, appended, listed } = fixture();
  await service.append(id, payload(pending));
  await service.append(id, payload({ ...pending, decision: "REJECTED", supersedesId: head }));
  assert.deepEqual(appended.map((event) => [event.p_decision, event.p_supersedes_id]), [
    ["PENDING", null], ["REJECTED", head],
  ]);
  assert.equal(appended[0].p_tax_ruleset_id, id);
  assert.equal(appended[0].p_jurisdiction, "GA");
  assert.equal(appended[0].p_canonical_sha256, digest);
  assert.equal(appended[0].p_evidence_sha256, canonical.stateIncomeTaxRulesets.find((packet) => packet.stateCode === "GA")?.evidencePacketSha256);
  assert.match(appended[0].p_evidence_artifact_path!, /flat-rate-state-income-tax-evidence-2026\.json$/);
  assert.equal(appended[0].p_recorded_by_clerk_user_id, "authenticated-admin");
  await service.list(id, new URLSearchParams("jurisdiction=GA&before=3"));
  assert.deepEqual(listed, [{ p_tax_ruleset_id: id, p_jurisdiction: "GA", p_before: 3 }]);
});

test("rejects unverifiable approvals, client-supplied actors, and malformed cursors", async () => {
  const { service, appended, listed } = fixture();
  await assert.rejects(service.append(id, payload({
    ...pending, decision: "APPROVED", reviewerAttested: true, independentReviewerId: "claimed-reviewer",
  })), { code: "REVIEW_VERIFIER_UNAVAILABLE" });
  await assert.rejects(service.append(id, payload({ ...pending, recordedByClerkUserId: "spoof" })), { code: "INVALID_REQUEST" });
  await assert.rejects(service.list(id, new URLSearchParams("jurisdiction=GA&before=0")), { code: "INVALID_REQUEST" });
  assert.equal(appended.length, 0);
  assert.equal(listed.length, 0);
});

test("rejects stale ruleset digests, tampered canonical packets and valid packets with conflicting evidence", async () => {
  const wrongEvidence = {
    ...canonical,
    stateIncomeTaxRulesets: canonical.stateIncomeTaxRulesets.map((packet) =>
      packet.stateCode === "GA" ? { ...packet, evidencePacketSha256: "f".repeat(64) } : packet),
  };
  const wrongDigest = hashCanonicalTaxRuleset(wrongEvidence);
  const { service, appended } = fixture();
  await assert.rejects(service.append(id, payload({ ...pending, canonicalSha256: "f".repeat(64) })), { code: "REVIEW_LINEAGE_MISMATCH" });
  for (const canonicalSha256 of [digest, wrongDigest]) {
    const other = fixture({
      getRuleset: async () => ({ ...ruleset, canonicalPayload: wrongEvidence, canonicalSha256 }),
      append: async () => assert.fail("Mismatched evidence reached the RPC"),
    });
    await assert.rejects(other.service.append(id, payload({ ...pending, canonicalSha256 })), { code: "REVIEW_LINEAGE_MISMATCH" });
  }
  assert.equal(appended.length, 0);
});

test("reports stale heads and invalid transitions, and preserves the historical revocation path", async () => {
  for (const [message, code] of [
    ["JURISDICTION_REVIEW_STALE_HEAD", "REVIEW_STALE_HEAD"],
    ["JURISDICTION_REVIEW_INVALID_TRANSITION", "REVIEW_INVALID_TRANSITION"],
  ]) {
    const { service } = fixture({ append: async () => ({ data: null, error: { message } }) });
    await assert.rejects(service.append(id, payload(pending)), { code });
  }
  const { service, appended } = fixture({ getRuleset: async () => ({ ...ruleset, status: "archived" }) });
  await service.append(id, payload({ ...pending, decision: "REVOKED", supersedesId: head }));
  assert.equal(appended[0].p_evidence_sha256, null, "database derives the revoked approval's stored lineage");
  assert.equal(appended[0].p_supersedes_id, head);
});
