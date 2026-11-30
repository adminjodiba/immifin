import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { TaxComponentResult, TaxEngine2026Input } from "@/lib/finance/taxEngine2026/contracts";
import { evaluateStateWageIncomeTax } from "@/lib/finance/taxEngine2026/stateIncomeTaxEvaluator";
import { estimateStandardW2StateIncomeTax2026 } from "@/lib/finance/taxEngine2026/standardW2EstimationProfile2026";
import { resolvePendingFlatRateStateIncomeTax2026 } from "@/lib/finance/taxEngine2026/flatRateStateIncomeTax2026";
import { PENDING_EMPLOYER_PAID_EXCLUSIONS, PENDING_LOCAL_INCOME_TAX_DEFINITIONS, PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS, resolvePendingEmployerPaidExclusion, resolvePendingLocalNoIncomeTaxCoverage, resolvePendingStateNoIncomeTaxRule, type PendingJurisdictionRuleAuthorization } from "@/lib/finance/taxEngine2026/pendingJurisdictionRules";
import type { TakeHomePayInput } from "./types";

export type TrustedTaxAuthorizationProvider = Readonly<{ authorizationFor: (jurisdiction: TaxEngine2026Input["geography"]["residenceStateCode"], component: PendingJurisdictionRuleAuthorization["component"]) => PendingJurisdictionRuleAuthorization | null }>;
export const NO_TRUSTED_TAX_AUTHORIZATION: TrustedTaxAuthorizationProvider = { authorizationFor: () => null };
export type TrustedRuntimeTaxComponents = Readonly<{ stateIncomeTax: TaxComponentResult | null; stateEmployeePayrollTax: TaxComponentResult | null; localIncomeTax: TaxComponentResult | null }>;

export function evaluateTrustedRuntimeTaxComponents(input: TakeHomePayInput, engineInput: TaxEngine2026Input, provider: TrustedTaxAuthorizationProvider): TrustedRuntimeTaxComponents {
  const stateCode = engineInput.geography.residenceStateCode;
  const stateAuthorization = provider.authorizationFor(stateCode, "stateIndividualIncomeTax");
  const flatRule = resolvePendingFlatRateStateIncomeTax2026(stateCode, stateAuthorization);
  let stateIncomeTax: TaxComponentResult | null = null;
  if (flatRule) {
    const profile = estimateStandardW2StateIncomeTax2026(stateCode, engineInput, { qualifyingDependentCount: (input.qualifyingChildrenUnder17 ?? 0) + (input.otherQualifyingDependents ?? 0), qualifyingChildCount: input.qualifyingChildrenUnder17 ?? 0, noUnsupportedPreTaxAdjustmentsConfirmed: true, taxpayerCanBeClaimedAsDependent: false });
    stateIncomeTax = !profile.finalEstimatedAnnualLiabilityCalculable || profile.annualEstimatedStateIncomeTaxCents === null || profile.taxableIncomeCents === null
      ? { id: "stateIncomeTax", availability: "UNAVAILABLE", annualCents: null, requiredForCompleteTotals: true, missingReason: profile.unsupportedReason ?? "The Standard W-2 profile could not calculate this scenario.", source: flatRule.source, coverageEvidence: { ruleAppliesToTaxYear: true, requiredFactsAvailable: false, previouslyVerifiedRetentionPolicy: null } }
      : {
          id: "stateIncomeTax",
          availability: flatRule.availability,
          annualCents: profile.annualEstimatedStateIncomeTaxCents,
          requiredForCompleteTotals: true,
          missingReason: null,
          source: flatRule.source,
          coverageEvidence: { ruleAppliesToTaxYear: true, requiredFactsAvailable: true, previouslyVerifiedRetentionPolicy: null },
        };
  } else {
    const definition = PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS.find((candidate) => candidate.stateCode === stateCode);
    const noIncomeRule = definition ? resolvePendingStateNoIncomeTaxRule(definition, stateAuthorization) : null;
    if (noIncomeRule) stateIncomeTax = evaluateStateWageIncomeTax(noIncomeRule, engineInput);
  }
  const payrollDefinition = PENDING_EMPLOYER_PAID_EXCLUSIONS.find((candidate) => candidate.stateCode === stateCode);
  const stateEmployeePayrollTax = payrollDefinition ? resolvePendingEmployerPaidExclusion(payrollDefinition, provider.authorizationFor(stateCode, "employerPaidExclusions")) : null;
  const localDefinition = PENDING_LOCAL_INCOME_TAX_DEFINITIONS.find((candidate) => candidate.stateCode === stateCode);
  const localCoverage = localDefinition ? resolvePendingLocalNoIncomeTaxCoverage(localDefinition, provider.authorizationFor(stateCode, "localIndividualIncomeTax")) : null;
  const localIncomeTax = localCoverage ? { id: "localIncomeTax" as const, availability: localCoverage.availability, annualCents: null as MoneyCents | null, requiredForCompleteTotals: true, missingReason: localCoverage.unavailableReason, source: localCoverage.source, coverageEvidence: null } : null;
  return { stateIncomeTax, stateEmployeePayrollTax, localIncomeTax };
}