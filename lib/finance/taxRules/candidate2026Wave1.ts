import { createHash } from "node:crypto";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { hashCanonicalTaxRuleset } from "./canonical";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import {
  TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  TAX_RULESET_SCHEMA_VERSION_V2,
  type CanonicalTaxRulesetV2,
} from "./types";
import { validateCanonicalTaxRuleset } from "./validate";

/**
 * FIN-01-TAX-018B.3E.1 — Approved Wave 1 no-wage-income-tax jurisdictions.
 */
export const WAVE1_NO_INCOME_TAX_JURISDICTIONS: readonly StateOrDistrictCode[] = Object.freeze([
  "AK",
  "FL",
  "NH",
  "NV",
  "SD",
  "TN",
  "TX",
  "WA",
  "WY",
]);

const WAVE1_SET = new Set<string>(WAVE1_NO_INCOME_TAX_JURISDICTIONS);

/**
 * Uniquely identified INACTIVE `2026.4` candidate ruleset identity for Wave 1
 * (`FIN-01-TAX-018B.3E.1`).
 *
 * Governance boundaries:
 * - Preserves `2026.1`, `2026.2`, and inactive `2026.3` strictly unchanged.
 * - Requests `runtimeAuthorization: "AUTHORIZED"` with
 *   `authorizationMode: "TECHNICAL_FOUNDER_VERIFIED"` and truthful
 *   `reviewerAttested: false` ONLY for the 9 verified Wave 1 jurisdictions.
 * - Keeps all remaining 42 jurisdictions `NOT_AUTHORIZED` and `reviewerAttested: false`.
 * - Pure in-memory preparation only: never imports, approves, or publishes to DEV/PROD.
 */
export const INACTIVE_2026_WAVE1_CANDIDATE_IDENTITY = Object.freeze({
  rulesetKey: TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  id: "us-federal-w2-2026-v4-wave1-candidate",
  taxYear: 2026,
  version: "2026.4",
  schemaVersion: TAX_RULESET_SCHEMA_VERSION_V2,
  lifecycleStatus: "INACTIVE_CANDIDATE" as const,
});

export type PreparedInactive2026Wave1Candidate = Readonly<{
  ruleset: CanonicalTaxRulesetV2;
  canonicalSha256: string;
  sourceSha256: string;
  serializedJson: string;
  lifecycleStatus: "INACTIVE_CANDIDATE";
}>;

export function prepareInactive2026V4Wave1CandidateRuleset(): PreparedInactive2026Wave1Candidate {
  const baseV3 = prepareInactive2026V3EitcCandidateRuleset().ruleset;

  const candidate: CanonicalTaxRulesetV2 = {
    ...baseV3,
    id: INACTIVE_2026_WAVE1_CANDIDATE_IDENTITY.id,
    version: INACTIVE_2026_WAVE1_CANDIDATE_IDENTITY.version,
    stateIncomeTaxRulesets: baseV3.stateIncomeTaxRulesets.map((packet) => {
      if (!WAVE1_SET.has(packet.stateCode)) {
        return packet;
      }
      return {
        ...packet,
        runtimeAuthorization: "AUTHORIZED",
        authorizationMode: "TECHNICAL_FOUNDER_VERIFIED",
        // Truthful provenance: Technical Founder verification is NOT independent professional attestation.
        reviewerAttested: false,
      };
    }),
  };

  const validation = validateCanonicalTaxRuleset(candidate);
  if (!validation.ok || validation.value.schemaVersion !== TAX_RULESET_SCHEMA_VERSION_V2) {
    const detail = validation.ok
      ? "Expected schemaVersion 2 candidate."
      : validation.errors.map((error) => `${error.path}: ${error.message}`).join(" ");
    throw new Error(`Inactive 2026.4 Wave 1 candidate failed structural validation: ${detail}`);
  }

  const canonicalSha256 = hashCanonicalTaxRuleset(validation.value);
  const serializedJson = `${JSON.stringify(validation.value, null, 2)}\n`;
  const sourceSha256 = createHash("sha256").update(serializedJson, "utf8").digest("hex");

  return {
    ruleset: validation.value,
    canonicalSha256,
    sourceSha256,
    serializedJson,
    lifecycleStatus: "INACTIVE_CANDIDATE",
  };
}
