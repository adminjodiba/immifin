import assert from "node:assert/strict";
import { describe, it } from "node:test";
import register from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json";
import { US_STATE_AND_DC_CODES } from "@/lib/finance/taxEngine2026/contracts";
import { createTrustedPublishedTaxAuthorizationProvider, publishedTrustedTaxAuthorizationProvider } from "./publishedTrustedTaxAuthorization";

const TEXAS_PACKET_SHA = "5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b";
const TEXAS_ACCEPTANCE_SHA = "54456857b7615bc75a1af56d3843a2a8138e09ede10c17ef4f43460db22eac83";
const ALASKA_PACKET_SHA = "25bda5d0b977c1b672e697cfefe18872816f4ba5a2e48d154c50216402abb13e";

describe("published trusted tax authorization provider", () => {
  it("does not activate the retained pending-review register in normal runtime", () => {
    assert.equal(register.stateIncomeTaxDecisions.length, 18);
    for (const state of US_STATE_AND_DC_CODES) {
      assert.equal(publishedTrustedTaxAuthorizationProvider.authorizationFor(state, "stateIndividualIncomeTax"), null, state);
      assert.equal(publishedTrustedTaxAuthorizationProvider.authorizationFor(state, "stateIndividualIncomeTax", publication), null, state);
    }
  });

  it("creates authorization only from a complete immutable publication record", () => {
    const provider = createTrustedPublishedTaxAuthorizationProvider({ taxYear: 2026, decisions: [{
      jurisdiction: "TX", component: "stateIndividualIncomeTax", evidencePacket: { sha256: TEXAS_PACKET_SHA }, acceptanceRecord: { sha256: TEXAS_ACCEPTANCE_SHA },
      reviewerAttestation: { required: true, attested: true, reviewerId: "reviewer-42", reviewedAt: "2026-11-26T12:00:00.000Z" }, productionUseAuthorized: true,
    }] });
    assert.deepEqual(provider.authorizationFor("TX", "stateIndividualIncomeTax"), { reviewerAttested: true, reviewerId: "reviewer-42", jurisdiction: "TX", component: "stateIndividualIncomeTax", evidencePacketSha256: TEXAS_PACKET_SHA, acceptanceRecordSha256: TEXAS_ACCEPTANCE_SHA });
  });

  it("rejects incomplete publication metadata before rule evaluation", () => {
    const provider = createTrustedPublishedTaxAuthorizationProvider({ taxYear: 2026, decisions: [{
      jurisdiction: "TX", component: "stateIndividualIncomeTax", evidencePacket: { sha256: TEXAS_PACKET_SHA }, acceptanceRecord: { sha256: TEXAS_ACCEPTANCE_SHA },
      reviewerAttestation: { required: true, attested: true, reviewerId: "reviewer-42", reviewedAt: "not-a-date" }, productionUseAuthorized: true,
    }] });
    assert.equal(provider.authorizationFor("TX", "stateIndividualIncomeTax"), null);
  });

  it("can authorize only the exact future-approved Alaska state-income component", () => {
    const provider = createTrustedPublishedTaxAuthorizationProvider({ taxYear: 2026, decisions: [{
      jurisdiction: "AK", component: "stateIndividualIncomeTax", evidencePacket: { sha256: ALASKA_PACKET_SHA }, acceptanceRecord: null,
      reviewerAttestation: { required: true, attested: true, reviewerId: "designated-reviewer", reviewedAt: "2026-11-26T12:00:00.000Z" }, productionUseAuthorized: true,
    }] });
    assert.deepEqual(provider.authorizationFor("AK", "stateIndividualIncomeTax"), { reviewerAttested: true, reviewerId: "designated-reviewer", jurisdiction: "AK", component: "stateIndividualIncomeTax", evidencePacketSha256: ALASKA_PACKET_SHA, acceptanceRecordSha256: null });
    assert.equal(provider.authorizationFor("AK", "employerPaidExclusions"), null);
  });
});

const publication = { taxYear: 2026, rulesetId: "synthetic-v2", rulesetVersion: "1", rulesetSha256: "a".repeat(64) };
const evidenceArtifact = { id: "synthetic-evidence", path: "fixtures/ga.json", sha256: "b".repeat(64) };
const approval = {
  jurisdiction: "GA",
  recommendation: "APPROVED_FOR_PRODUCTION",
  publication,
  evidenceArtifact,
  reviewerAttestation: { required: true, attested: true, reviewerId: "isolated-reviewer", reviewedAt: "2026-12-05T12:00:00Z" },
  productionUseAuthorized: true,
} as const;
const source = { taxYear: 2026, decisions: [], stateIncomeTaxDecisions: [approval] };
const lineage = {
  taxYear: 2026,
  records: [{ jurisdiction: "GA", effectiveTaxYear: 2026, evidencePacket: evidenceArtifact }],
  stateIncomeTaxEvidence: [{ jurisdiction: "GA", evidenceArtifact }],
};

describe("scoped V2 state income tax publication", () => {
  it("authorizes only the exact jurisdiction, component and immutable ruleset", () => {
    const provider = createTrustedPublishedTaxAuthorizationProvider(source, lineage);
    assert.deepEqual(provider.authorizationFor("GA", "stateIndividualIncomeTax", publication), {
      jurisdiction: "GA", component: "stateIndividualIncomeTax",
      reviewerAttested: true, reviewerId: "isolated-reviewer",
      evidencePacketSha256: evidenceArtifact.sha256, acceptanceRecordSha256: null, publication,
    });
    assert.equal(provider.authorizationFor("GA", "stateIndividualIncomeTax"), null);
    assert.equal(provider.authorizationFor("NC", "stateIndividualIncomeTax", publication), null);
    assert.equal(provider.authorizationFor("GA", "localIndividualIncomeTax", publication), null);
    assert.equal(provider.authorizationFor("GA", "employerPaidExclusions", publication), null);
    for (const selected of [
      { ...publication, taxYear: 2027 },
      { ...publication, rulesetId: "historical" },
      { ...publication, rulesetVersion: "0" },
      { ...publication, rulesetSha256: "c".repeat(64) },
    ]) {
      assert.equal(provider.authorizationFor("GA", "stateIndividualIncomeTax", selected), null);
    }
  });

  it("fails closed on missing, pending, rejected, malformed or conflicting decisions", () => {
    for (const candidate of [
      { ...approval, recommendation: "PENDING_REVIEW_ONLY" },
      { ...approval, recommendation: "REJECTED" },
      { ...approval, productionUseAuthorized: false },
      { ...approval, reviewerAttestation: { ...approval.reviewerAttestation, attested: false } },
      { ...approval, reviewerAttestation: { ...approval.reviewerAttestation, reviewerId: " " } },
      { ...approval, reviewerAttestation: { ...approval.reviewerAttestation, reviewedAt: "invalid" } },
      { ...approval, evidenceArtifact: { ...evidenceArtifact, sha256: "invalid" } },
      { ...approval, publication: undefined },
    ]) {
      const provider = createTrustedPublishedTaxAuthorizationProvider({ ...source, stateIncomeTaxDecisions: [candidate] }, lineage);
      assert.equal(provider.authorizationFor("GA", "stateIndividualIncomeTax", publication), null);
    }
    const legacyConflict = { ...approval, component: "stateIndividualIncomeTax", evidencePacket: evidenceArtifact } as const;
    for (const register of [
      { ...source, stateIncomeTaxDecisions: [] },
      { ...source, stateIncomeTaxDecisions: [approval, approval] },
      { ...source, decisions: [legacyConflict] },
      { ...source, taxYear: 2027 },
    ]) {
      assert.equal(createTrustedPublishedTaxAuthorizationProvider(register, lineage).authorizationFor("GA", "stateIndividualIncomeTax", publication), null);
    }
  });

  it("requires one matching registry record and evidence rule", () => {
    for (const registry of [
      undefined,
      { ...lineage, taxYear: 2027 },
      { ...lineage, records: [] },
      { ...lineage, records: [...lineage.records, ...lineage.records] },
      { ...lineage, records: [{ ...lineage.records[0], effectiveTaxYear: 2027 }] },
      { ...lineage, records: [{ ...lineage.records[0], evidencePacket: { ...evidenceArtifact, sha256: "c".repeat(64) } }] },
      { ...lineage, stateIncomeTaxEvidence: [] },
      { ...lineage, stateIncomeTaxEvidence: [...lineage.stateIncomeTaxEvidence, ...lineage.stateIncomeTaxEvidence] },
      { ...lineage, stateIncomeTaxEvidence: [{ jurisdiction: "GA", evidenceArtifact: { ...evidenceArtifact, id: "other" } }] },
      { ...lineage, stateIncomeTaxEvidence: [{ jurisdiction: "GA", evidenceArtifact: { ...evidenceArtifact, path: "other.json" } }] },
    ]) {
      assert.equal(createTrustedPublishedTaxAuthorizationProvider(source, registry).authorizationFor("GA", "stateIndividualIncomeTax", publication), null);
    }
  });
});
