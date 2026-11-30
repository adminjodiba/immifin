import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import type { CanonicalTaxRuleset } from "./types";

export function toTakeHomePayTaxRuleset(ruleset: CanonicalTaxRuleset): TakeHomeTaxRuleset {
  return {
    year: ruleset.taxYear,
    id: ruleset.id,
    version: ruleset.version,
    provenance: {
      rulesetId: ruleset.id,
      version: ruleset.version,
      source: ruleset.sources.map((source) => source.citation).join("; "),
    },
    federalBracketsByStatus: ruleset.federalIncomeTax.bracketsByStatus,
    standardDeductionByStatus: ruleset.federalIncomeTax.standardDeductionByStatus,
    socialSecurityRateBasisPoints: ruleset.payrollTax.socialSecurityRateBasisPoints,
    socialSecurityWageBaseCents: ruleset.payrollTax.socialSecurityWageBaseCents,
    medicareRateBasisPoints: ruleset.payrollTax.medicareRateBasisPoints,
    additionalMedicareRateBasisPoints: ruleset.payrollTax.additionalMedicareRateBasisPoints,
    additionalMedicareThresholdByStatus: ruleset.payrollTax.additionalMedicareThresholdByStatus,
  };
}