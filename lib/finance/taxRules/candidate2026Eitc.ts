import { createHash } from "node:crypto";
import { FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import {
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
  createCanonicalTaxRulesetV2,
} from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import { hashCanonicalTaxRuleset } from "./canonical";
import { reviewed2026TaxRulesetImport } from "./reviewed2026Seed";
import {
  TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  TAX_RULESET_SCHEMA_VERSION_V2,
  type CanonicalTaxRulesetV1,
  type CanonicalTaxRulesetV2,
} from "./types";
import { validateCanonicalTaxRuleset } from "./validate";

/**
 * Uniquely identified INACTIVE 2026.3 candidate ruleset metadata prepared under the
 * existing CanonicalTaxRuleset V2 annual ruleset lifecycle (FIN-01-TAX-015C.4).
 *
 * Governance boundary:
 * - Pure in-memory candidate preparation only; never imports, verifies, publishes,
 *   or activates a database ruleset or runtime state income tax.
 * - Preserves `2026.1` (`us-federal-w2-2026-v1`) and `2026.2`
 *   (`us-federal-w2-2026-v2-dependent-credits`) strictly immutable.
 * - Keeps all 51 provisional state packets `NOT_AUTHORIZED` and `reviewerAttested: false`.
 */
export const INACTIVE_2026_EITC_CANDIDATE_IDENTITY = Object.freeze({
  rulesetKey: TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  id: "us-federal-w2-2026-v3-eitc-candidate",
  taxYear: 2026,
  version: "2026.3",
  schemaVersion: TAX_RULESET_SCHEMA_VERSION_V2,
  lifecycleStatus: "INACTIVE_CANDIDATE" as const,
});

export type PreparedInactive2026EitcCandidate = Readonly<{
  ruleset: CanonicalTaxRulesetV2;
  canonicalSha256: string;
  sourceSha256: string;
  serializedJson: string;
  lifecycleStatus: "INACTIVE_CANDIDATE";
}>;

/**
 * Builds and structurally validates the inactive 2026.3 CanonicalTaxRuleset V2 candidate
 * carrying authoritative IRS Rev. Proc. 2025-32 § 4.06(1) federal EITC completed-phaseout
 * thresholds alongside the 51 provisional NOT_AUTHORIZED state packets.
 */
export function prepareInactive2026V3EitcCandidateRuleset(): PreparedInactive2026EitcCandidate {
  const seed = reviewed2026TaxRulesetImport();
  if (seed.ruleset.schemaVersion !== 1) {
    throw new Error("Expected bundled 2026.1 seed ruleset to be schemaVersion 1.");
  }
  const baseV1: CanonicalTaxRulesetV1 = {
    ...seed.ruleset,
    id: INACTIVE_2026_EITC_CANDIDATE_IDENTITY.id,
    version: INACTIVE_2026_EITC_CANDIDATE_IDENTITY.version,
    sources: [
      ...seed.ruleset.sources,
      {
        authority: "Internal Revenue Service",
        title: "Revenue Procedure 2025-32 — 2026 Earned Income Credit Completed Phaseout Amounts",
        citation:
          "IRS Rev. Proc. 2025-32, Section 4.06(1) (pp. 14–15); IRC § 32(b), § 32(d) (3+ qualifying children: $70,244 MFJ; $62,974 all other filing statuses).",
        url: null,
        publishedDate: "2025-10-09",
        notes:
          "Retained official IRS PDF (irs-rp-25-32.pdf, SHA-256 e9ada115fb43a4af5ea326ca91edd40ab0bf29b9be01d2c13d7b8fa96214635b). Inactive candidate pending Admin import, official-source verification, and publication.",
      },
    ],
  };

  const candidate = createCanonicalTaxRulesetV2(
    baseV1,
    PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
    {
      federalEitcCompletedPhaseoutByStatusCents:
        FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
    },
  );

  const validation = validateCanonicalTaxRuleset(candidate);
  if (!validation.ok || validation.value.schemaVersion !== TAX_RULESET_SCHEMA_VERSION_V2) {
    const detail = validation.ok
      ? "Expected schemaVersion 2 candidate."
      : validation.errors.map((error) => `${error.path}: ${error.message}`).join(" ");
    throw new Error(`Inactive 2026.3 EITC candidate failed structural validation: ${detail}`);
  }

  const serializedJson = `${JSON.stringify(validation.value, null, 2)}\n`;
  return {
    ruleset: validation.value,
    canonicalSha256: hashCanonicalTaxRuleset(validation.value),
    sourceSha256: createHash("sha256").update(serializedJson, "utf8").digest("hex"),
    serializedJson,
    lifecycleStatus: "INACTIVE_CANDIDATE",
  };
}
