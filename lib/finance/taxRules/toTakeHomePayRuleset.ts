import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import { hashCanonicalTaxRuleset } from "./canonical";
import { TAX_RULESET_SCHEMA_VERSION_V2, type CanonicalTaxRuleset } from "./types";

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
    ...(ruleset.federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents
      ? {
          federalEitcCompletedPhaseoutByStatusCents:
            ruleset.federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents,
        }
      : {}),
    ...(ruleset.federalIncomeTax.childTaxCreditPerQualifyingChildCents !== undefined
      ? {
          childTaxCreditPerQualifyingChildCents:
            ruleset.federalIncomeTax.childTaxCreditPerQualifyingChildCents,
        }
      : {}),
    ...(ruleset.federalIncomeTax.creditForOtherDependentPerDependentCents !== undefined
      ? {
          creditForOtherDependentPerDependentCents:
            ruleset.federalIncomeTax.creditForOtherDependentPerDependentCents,
        }
      : {}),
    ...(ruleset.federalIncomeTax.dependentCreditPhaseoutThresholdByStatus !== undefined
      ? {
          dependentCreditPhaseoutThresholdByStatus:
            ruleset.federalIncomeTax.dependentCreditPhaseoutThresholdByStatus,
        }
      : {}),
    ...(ruleset.federalIncomeTax.dependentCreditPhaseoutReductionPerThousandCents !== undefined
      ? {
          dependentCreditPhaseoutReductionPerThousandCents:
            ruleset.federalIncomeTax.dependentCreditPhaseoutReductionPerThousandCents,
        }
      : {}),
    ...(ruleset.schemaVersion === TAX_RULESET_SCHEMA_VERSION_V2
      ? { stateIncomeTaxRulesets: ruleset.stateIncomeTaxRulesets, canonicalSha256: hashCanonicalTaxRuleset(ruleset) }
      : {}),
  };
}
