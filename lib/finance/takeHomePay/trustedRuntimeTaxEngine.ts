import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode, type TaxComponentResult, type TaxEngine2026Input } from "@/lib/finance/taxEngine2026/contracts";
import { evaluateAnnualStateIncomeTaxFromPacket } from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import { evaluateStateWageIncomeTax } from "@/lib/finance/taxEngine2026/stateIncomeTaxEvaluator";
import { estimateStandardW2StateIncomeTax2026 } from "@/lib/finance/taxEngine2026/standardW2EstimationProfile2026";
import { resolvePendingFlatRateStateIncomeTax2026 } from "@/lib/finance/taxEngine2026/flatRateStateIncomeTax2026";
import { PENDING_EMPLOYER_PAID_EXCLUSIONS, PENDING_LOCAL_INCOME_TAX_DEFINITIONS, PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS, resolvePendingEmployerPaidExclusion, resolvePendingLocalNoIncomeTaxCoverage, resolvePendingStateNoIncomeTaxRule, type PendingJurisdictionRuleAuthorization } from "@/lib/finance/taxEngine2026/pendingJurisdictionRules";
import type { TakeHomePayInput, TakeHomeTaxRuleset } from "./types";

export type TrustedTaxAuthorizationProvider = Readonly<{ authorizationFor: (jurisdiction: TaxEngine2026Input["geography"]["residenceStateCode"], component: PendingJurisdictionRuleAuthorization["component"]) => PendingJurisdictionRuleAuthorization | null }>;
export const NO_TRUSTED_TAX_AUTHORIZATION: TrustedTaxAuthorizationProvider = { authorizationFor: () => null };
export type TrustedRuntimeTaxComponents = Readonly<{ stateIncomeTax: TaxComponentResult | null; stateEmployeePayrollTax: TaxComponentResult | null; localIncomeTax: TaxComponentResult | null }>;
export type TrustedRuntimeEvaluationContext = Readonly<{
  ruleset?: TakeHomeTaxRuleset;
  ordinaryFederalIncomeTaxCents?: MoneyCents;
  federalAgiCents?: MoneyCents;
  federalTaxableIncomeCents?: MoneyCents;
  earnerWagesCents?: readonly MoneyCents[];
}>;

function resolveStateCode(value: string): StateOrDistrictCode | null {
  const normalized = value.trim().toUpperCase();
  return (US_STATE_AND_DC_CODES as readonly string[]).includes(normalized)
    ? (normalized as StateOrDistrictCode)
    : null;
}

export function evaluateTrustedRuntimeTaxComponents(
  input: TakeHomePayInput,
  engineInput: TaxEngine2026Input | null,
  provider: TrustedTaxAuthorizationProvider,
  context?: TrustedRuntimeEvaluationContext,
): TrustedRuntimeTaxComponents {
  const stateCode = engineInput?.geography.residenceStateCode ?? resolveStateCode(input.stateCode);
  if (!stateCode) {
    return { stateIncomeTax: null, stateEmployeePayrollTax: null, localIncomeTax: null };
  }

  const stateAuthorization = provider.authorizationFor(stateCode, "stateIndividualIncomeTax");
  let stateIncomeTax: TaxComponentResult | null = null;

  const v2Packet = context?.ruleset?.stateIncomeTaxRulesets?.find(
    (candidate) => candidate.stateCode === stateCode,
  );

  if (v2Packet) {
    // Double fail-closed authorization gate for CanonicalTaxRuleset V2:
    // 1. Server-owned TrustedTaxAuthorizationProvider must attest & authorize this jurisdiction.
    // 2. The annual V2 parameter packet itself must match taxYear, declare runtimeAuthorization === "AUTHORIZED",
    //    reviewerAttested === true, and carry an evidencePacketSha256 matching the provider's attestation.
    const isDoubleAuthorized =
      stateAuthorization !== null &&
      stateAuthorization.reviewerAttested === true &&
      v2Packet.taxYear === input.taxYear &&
      v2Packet.runtimeAuthorization === "AUTHORIZED" &&
      v2Packet.reviewerAttested === true &&
      v2Packet.evidencePacketSha256 !== null &&
      v2Packet.evidencePacketSha256 === stateAuthorization.evidencePacketSha256;

    if (isDoubleAuthorized) {
      const hasConfirmedFederalAgi =
        context?.federalAgiCents !== undefined ||
        engineInput?.federalIncome?.adjustedGrossIncomeCents !== undefined;
      const householdAgi =
        context?.federalAgiCents ??
        engineInput?.federalIncome?.adjustedGrossIncomeCents ??
        input.earner1AnnualW2IncomeCents;
      const evaluated = evaluateAnnualStateIncomeTaxFromPacket(v2Packet, {
        taxYear: input.taxYear,
        filingStatus: input.filingStatus,
        federalAgiCents: householdAgi,
        federalTaxableIncomeCents:
          context?.federalTaxableIncomeCents ??
          engineInput?.federalIncome?.taxableIncomeCents ??
          (0 as MoneyCents),
        w2GrossWagesCents: householdAgi,
        qualifyingDependentCount:
          (input.qualifyingChildrenUnder17 ?? 0) + (input.otherQualifyingDependents ?? 0),
        qualifyingChildCount: input.qualifyingChildrenUnder17 ?? 0,
        fullYearResidentConfirmed: Boolean(input.fullYearResidentConfirmed),
        earnerWagesCents: context?.earnerWagesCents,
        federalStandardDeductionCents: context?.ruleset?.standardDeductionByStatus[input.filingStatus],
        ordinaryFederalIncomeTaxCents: context?.ordinaryFederalIncomeTaxCents,
        stateSpecificInputs: input.stateSpecificInputs,
        federalEitcCompletedPhaseoutByStatusCents:
          context?.ruleset?.federalEitcCompletedPhaseoutByStatusCents,
        federalIncomeBasisComplete: hasConfirmedFederalAgi,
      });
      const source = {
        authority: v2Packet.sourceReference.authority,
        title: v2Packet.sourceReference.title,
        citation: v2Packet.sourceReference.citation,
        url: v2Packet.sourceReference.url,
        publishedDate: v2Packet.sourceReference.publishedDate,
        accessedDate: null,
        version: String(v2Packet.taxYear),
      };
      if (!evaluated.calculable || evaluated.estimatedTaxAfterCreditsCents === null) {
        stateIncomeTax = {
          id: "stateIncomeTax",
          availability: "UNAVAILABLE",
          annualCents: null,
          requiredForCompleteTotals: true,
          missingReason:
            evaluated.unsupportedReason ??
            `Annual state tax evaluation could not calculate ${stateCode} for ${input.taxYear}.`,
          source,
          coverageEvidence: {
            ruleAppliesToTaxYear: true,
            requiredFactsAvailable: false,
            previouslyVerifiedRetentionPolicy: null,
          },
        };
      } else if (
        v2Packet.authorityStatus === "NO_STATE_INCOME_TAX" ||
        v2Packet.rateModel.kind === "none"
      ) {
        stateIncomeTax = {
          id: "stateIncomeTax",
          availability: "NOT_APPLICABLE",
          annualCents: 0 as MoneyCents,
          requiredForCompleteTotals: true,
          missingReason: null,
          source,
          coverageEvidence: {
            ruleAppliesToTaxYear: true,
            requiredFactsAvailable: true,
            previouslyVerifiedRetentionPolicy: null,
          },
        };
      } else {
        stateIncomeTax = {
          id: "stateIncomeTax",
          availability: "VERIFIED",
          annualCents: evaluated.estimatedTaxAfterCreditsCents,
          requiredForCompleteTotals: true,
          missingReason: null,
          source,
          coverageEvidence: {
            ruleAppliesToTaxYear: true,
            requiredFactsAvailable: true,
            previouslyVerifiedRetentionPolicy: null,
          },
        };
      }
    }
  } else if (engineInput) {
    const flatRule = resolvePendingFlatRateStateIncomeTax2026(stateCode, stateAuthorization);
    if (flatRule) {
      const rawDependentFiler =
        input.stateSpecificInputs?.household?.taxpayerCanBeClaimedAsDependent;
      const profile = estimateStandardW2StateIncomeTax2026(stateCode, engineInput, {
        qualifyingDependentCount:
          (input.qualifyingChildrenUnder17 ?? 0) + (input.otherQualifyingDependents ?? 0),
        qualifyingChildCount: input.qualifyingChildrenUnder17 ?? 0,
        noUnsupportedPreTaxAdjustmentsConfirmed: true,
        taxpayerCanBeClaimedAsDependent:
          typeof rawDependentFiler === "boolean" ? rawDependentFiler : undefined,
        federalRuleset: context?.ruleset,
      });
      stateIncomeTax =
        !profile.finalEstimatedAnnualLiabilityCalculable ||
        profile.annualEstimatedStateIncomeTaxCents === null ||
        profile.taxableIncomeCents === null
          ? {
              id: "stateIncomeTax",
              availability: "UNAVAILABLE",
              annualCents: null,
              requiredForCompleteTotals: true,
              missingReason:
                profile.unsupportedReason ?? "The Standard W-2 profile could not calculate this scenario.",
              source: flatRule.source,
              coverageEvidence: {
                ruleAppliesToTaxYear: true,
                requiredFactsAvailable: false,
                previouslyVerifiedRetentionPolicy: null,
              },
            }
          : {
              id: "stateIncomeTax",
              availability: flatRule.availability,
              annualCents: profile.annualEstimatedStateIncomeTaxCents,
              requiredForCompleteTotals: true,
              missingReason: null,
              source: flatRule.source,
              coverageEvidence: {
                ruleAppliesToTaxYear: true,
                requiredFactsAvailable: true,
                previouslyVerifiedRetentionPolicy: null,
              },
            };
    } else {
      const definition = PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS.find(
        (candidate) => candidate.stateCode === stateCode,
      );
      const noIncomeRule = definition
        ? resolvePendingStateNoIncomeTaxRule(definition, stateAuthorization)
        : null;
      if (noIncomeRule) stateIncomeTax = evaluateStateWageIncomeTax(noIncomeRule, engineInput);
    }
  }

  const payrollDefinition = engineInput
    ? PENDING_EMPLOYER_PAID_EXCLUSIONS.find((candidate) => candidate.stateCode === stateCode)
    : undefined;
  const stateEmployeePayrollTax = payrollDefinition
    ? resolvePendingEmployerPaidExclusion(
        payrollDefinition,
        provider.authorizationFor(stateCode, "employerPaidExclusions"),
      )
    : null;
  const localDefinition = engineInput
    ? PENDING_LOCAL_INCOME_TAX_DEFINITIONS.find((candidate) => candidate.stateCode === stateCode)
    : undefined;
  const localCoverage = localDefinition
    ? resolvePendingLocalNoIncomeTaxCoverage(
        localDefinition,
        provider.authorizationFor(stateCode, "localIndividualIncomeTax"),
      )
    : null;
  const localIncomeTax = localCoverage
    ? {
        id: "localIncomeTax" as const,
        availability: localCoverage.availability,
        annualCents: null as MoneyCents | null,
        requiredForCompleteTotals: true,
        missingReason: localCoverage.unavailableReason,
        source: localCoverage.source,
        coverageEvidence: null,
      }
    : null;
  return { stateIncomeTax, stateEmployeePayrollTax, localIncomeTax };
}