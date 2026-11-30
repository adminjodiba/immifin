import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AdminTaxRulesSourceVerificationError,
  deriveOfficialSourceVerificationStatus,
  hashOfficialSourceEvidenceReport,
  mapSourceVerificationRpcError,
  validateOfficialSourceEvidenceReport,
  recordAdminTaxRulesetSourceVerification,
} from "./adminTaxRulesSourceVerification";

const passedEvidence = {
  summary: "Official sources match the immutable candidate.",
  methodology: "Compared each packet value to the cited agency publication.",
  reviewedSources: [{
    authority: "IRS",
    title: "Revenue Procedure",
    citation: "Rev. Proc. 2025-32",
    url: "https://www.irs.gov/irb/2025-45_IRB",
    publishedDate: "2025-11-10",
  }],
  findings: [],
};

describe("Admin tax-rules official-source verification", () => {
  it("enforces the exact migration-027 evidence structure", () => {
    const evidence = validateOfficialSourceEvidenceReport(passedEvidence);
    assert.equal(evidence.reviewedSources.length, 1);
    assert.throws(
      () => validateOfficialSourceEvidenceReport({ ...passedEvidence, reviewerDecision: "passed" }),
      (error: unknown) => error instanceof AdminTaxRulesSourceVerificationError && error.code === "INVALID_EVIDENCE",
    );
    assert.throws(
      () => validateOfficialSourceEvidenceReport({ ...passedEvidence, reviewedSources: [{ ...passedEvidence.reviewedSources[0], retrievedAt: "today" }] }),
      (error: unknown) => error instanceof AdminTaxRulesSourceVerificationError && error.code === "INVALID_EVIDENCE",
    );
  });

  it("derives pass/fail exclusively from findings", () => {
    assert.equal(deriveOfficialSourceVerificationStatus(validateOfficialSourceEvidenceReport(passedEvidence)), "passed");
    assert.equal(deriveOfficialSourceVerificationStatus(validateOfficialSourceEvidenceReport({
      ...passedEvidence,
      findings: [{ code: "STATE_SOURCE_PENDING", severity: "blocking", summary: "State authority was not independently verified." }],
    })), "failed");
  });

  it("requires reviewer attestation without adding it to the immutable evidence report", async () => {
    await assert.rejects(
      () => recordAdminTaxRulesetSourceVerification({ rulesetId: "00000000-0000-4000-8000-000000000000", evidenceReport: passedEvidence, reviewerAttested: false, verifiedByClerkUserId: "user_1" }),
      (error: unknown) => error instanceof AdminTaxRulesSourceVerificationError && error.code === "INVALID_VERIFICATION_REQUEST",
    );
    assert.equal("reviewerAttested" in passedEvidence, false);
  });

  it("hashes normalized evidence deterministically for the migration-027 RPC", () => {
    const evidence = validateOfficialSourceEvidenceReport(passedEvidence);
    assert.match(hashOfficialSourceEvidenceReport(evidence), /^[a-f0-9]{64}$/);
    assert.equal(hashOfficialSourceEvidenceReport(evidence), hashOfficialSourceEvidenceReport(evidence));
  });

  it("maps duplicate, hash-binding, and missing RPC failures safely", () => {
    assert.throws(
      () => mapSourceVerificationRpcError({ code: "22000", message: "FINANCE_TAX_RULESET_SOURCE_VERIFICATION_RULESET_HASH_MISMATCH" }),
      (error: unknown) => error instanceof AdminTaxRulesSourceVerificationError && error.code === "RULESET_HASH_MISMATCH" && error.status === 409,
    );
    assert.throws(
      () => mapSourceVerificationRpcError({ code: "23505", message: "duplicate key" }),
      (error: unknown) => error instanceof AdminTaxRulesSourceVerificationError && error.code === "VERIFICATION_DUPLICATE" && error.status === 409,
    );
    assert.throws(
      () => mapSourceVerificationRpcError({ code: "PGRST202", message: "Could not find the function" }),
      (error: unknown) => error instanceof AdminTaxRulesSourceVerificationError && error.code === "VERIFICATION_RPC_NOT_DEPLOYED" && error.status === 503,
    );
  });
});