import assert from "node:assert/strict";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { createTrustedPublishedTaxAuthorizationProvider } from "./publishedTrustedTaxAuthorization";
import type { TakeHomeTaxRuleset } from "./types";

/** Isolated test records only. The application never imports this module. */
export function createSyntheticV2StateAuthorizationProvider(
  ruleset: TakeHomeTaxRuleset,
  states: readonly StateOrDistrictCode[],
) {
  assert.ok(ruleset.canonicalSha256);
  const publication = {
    taxYear: ruleset.year,
    rulesetId: ruleset.id,
    rulesetVersion: ruleset.version,
    rulesetSha256: ruleset.canonicalSha256,
  };
  const rules = states.map((jurisdiction) => {
    const packet = ruleset.stateIncomeTaxRulesets?.find((candidate) => candidate.stateCode === jurisdiction);
    assert.ok(packet?.evidencePacketSha256);
    return {
      jurisdiction,
      evidenceArtifact: {
        id: `synthetic-${jurisdiction}`,
        path: `fixtures/${jurisdiction}.json`,
        sha256: packet.evidencePacketSha256,
      },
    };
  });
  return createTrustedPublishedTaxAuthorizationProvider({
    taxYear: ruleset.year,
    decisions: [],
    stateIncomeTaxDecisions: rules.map((rule) => ({
      ...rule,
      publication,
      recommendation: "APPROVED_FOR_PRODUCTION",
      reviewerAttestation: {
        required: true,
        attested: true,
        reviewerId: "synthetic-test-reviewer",
        reviewedAt: "2026-12-05T12:00:00Z",
      },
      productionUseAuthorized: true,
    })),
  }, {
    taxYear: ruleset.year,
    stateIncomeTaxEvidence: rules,
    records: rules.map(({ jurisdiction, evidenceArtifact }) => ({
      jurisdiction,
      effectiveTaxYear: ruleset.year,
      evidencePacket: { id: evidenceArtifact.id, sha256: evidenceArtifact.sha256 },
    })),
  });
}
