import { createHash } from "node:crypto";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { applyWave2aGeorgiaAndIllinoisSafeguards } from "@/lib/finance/taxEngine2026/wave2aSafeguardedPackets2026";
import { hashCanonicalTaxRuleset } from "./canonical";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import {
  TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  TAX_RULESET_SCHEMA_VERSION_V2,
  type CanonicalTaxRulesetV2,
} from "./types";
import { validateCanonicalTaxRuleset } from "./validate";

/**
 * FIN-01-RELEASE-001 — Consolidated 2026.5 release candidate jurisdictions.
 *
 * Includes all 45 jurisdictions with verified on-disk canonical SHA-256 evidence
 * lineage and 2026 V2 calculation packets (including GA < $20k low-income credit
 * and IL EITC / Expanded EIC V2 fail-closed safeguards):
 * - 9 Wave 1 no-wage-income-tax jurisdictions (AK, FL, NH, NV, SD, TN, TX, WA, WY)
 * - 36 taxing jurisdictions backed by retained on-disk evidence bundles
 *   (batch5-24-jurisdictions, flat-rate-017B-v9, ca-ks-batch4).
 */
export const RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS: readonly StateOrDistrictCode[] = Object.freeze([
  "AK",
  "AL",
  "AR",
  "AZ",
  "CA",
  "CT",
  "DC",
  "DE",
  "FL",
  "GA",
  "HI",
  "IA",
  "ID",
  "IL",
  "KS",
  "LA",
  "MA",
  "MD",
  "ME",
  "MN",
  "MO",
  "MS",
  "MT",
  "NC",
  "ND",
  "NE",
  "NH",
  "NJ",
  "NM",
  "NV",
  "NY",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "VA",
  "VT",
  "WA",
  "WV",
  "WY",
]);

/**
 * FIN-01-RELEASE-001 — Isolated jurisdictions kept strictly NOT_AUTHORIZED
 * (fail-closed UNAVAILABLE, never coerced to $0):
 * - CO, IN, KY, MI, UT: retained registry record points to superseded 007A hash.
 * - WI: no retained evidence packet in registry.
 */
export const RELEASE_2026_V5_ISOLATED_JURISDICTIONS: readonly StateOrDistrictCode[] = Object.freeze([
  "CO",
  "IN",
  "KY",
  "MI",
  "UT",
  "WI",
]);

const AUTHORIZED_SET = new Set<string>(RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS);

/**
 * Uniquely identified INACTIVE `2026.5` consolidated release candidate identity
 * (`FIN-01-RELEASE-001`).
 *
 * Governance boundaries:
 * - Preserves `2026.1`, `2026.2`, `2026.3`, and published DEV `2026.4` strictly unchanged.
 * - Requests `runtimeAuthorization: "AUTHORIZED"` with
 *   `authorizationMode: "TECHNICAL_FOUNDER_VERIFIED"` and truthful
 *   `reviewerAttested: false` ONLY for the 45 verified jurisdictions.
 * - Keeps the 6 isolated jurisdictions (`CO, IN, KY, MI, UT, WI`) strictly
 *   `NOT_AUTHORIZED` and `reviewerAttested: false`.
 * - Pure in-memory preparation only: never imports, approves, or publishes to DEV/PROD.
 */
export const INACTIVE_2026_V5_RELEASE_CANDIDATE_IDENTITY = Object.freeze({
  rulesetKey: TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  id: "us-federal-w2-2026-v5-release-candidate",
  taxYear: 2026,
  version: "2026.5",
  schemaVersion: TAX_RULESET_SCHEMA_VERSION_V2,
  lifecycleStatus: "INACTIVE_CANDIDATE" as const,
});

export type PreparedInactive2026V5ReleaseCandidate = Readonly<{
  ruleset: CanonicalTaxRulesetV2;
  canonicalSha256: string;
  sourceSha256: string;
  serializedJson: string;
  lifecycleStatus: "INACTIVE_CANDIDATE";
}>;

export function prepareInactive2026V5ReleaseCandidateRuleset(): PreparedInactive2026V5ReleaseCandidate {
  const baseV3 = prepareInactive2026V3EitcCandidateRuleset().ruleset;
  const safeguardedPackets = applyWave2aGeorgiaAndIllinoisSafeguards(
    baseV3.stateIncomeTaxRulesets,
  );

  const candidate: CanonicalTaxRulesetV2 = {
    ...baseV3,
    id: INACTIVE_2026_V5_RELEASE_CANDIDATE_IDENTITY.id,
    version: INACTIVE_2026_V5_RELEASE_CANDIDATE_IDENTITY.version,
    stateIncomeTaxRulesets: safeguardedPackets.map((packet) => {
      if (!AUTHORIZED_SET.has(packet.stateCode)) {
        return {
          ...packet,
          runtimeAuthorization: "NOT_AUTHORIZED",
          reviewerAttested: false,
        };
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
    throw new Error(`Inactive 2026.5 release candidate failed structural validation: ${detail}`);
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
