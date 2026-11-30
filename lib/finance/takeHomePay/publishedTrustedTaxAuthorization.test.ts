import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTrustedPublishedTaxAuthorizationProvider, publishedTrustedTaxAuthorizationProvider } from "./publishedTrustedTaxAuthorization";

const TEXAS_PACKET_SHA = "5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b";
const TEXAS_ACCEPTANCE_SHA = "54456857b7615bc75a1af56d3843a2a8138e09ede10c17ef4f43460db22eac83";
const ALASKA_PACKET_SHA = "25bda5d0b977c1b672e697cfefe18872816f4ba5a2e48d154c50216402abb13e";

describe("published trusted tax authorization provider", () => {
  it("does not activate the retained pending-review register in normal runtime", () => {
    assert.equal(publishedTrustedTaxAuthorizationProvider.authorizationFor("TX", "stateIndividualIncomeTax"), null);
    assert.equal(publishedTrustedTaxAuthorizationProvider.authorizationFor("AK", "stateIndividualIncomeTax"), null);
    assert.equal(publishedTrustedTaxAuthorizationProvider.authorizationFor("GA", "stateIndividualIncomeTax"), null);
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