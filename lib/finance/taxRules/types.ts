import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import type { StateSpecificInputDeclaration } from "@/lib/finance/taxInputs/types";

export type { StateSpecificInputDeclaration };

export const TAX_RULESET_SCHEMA_VERSION = 1 as const;
export const TAX_RULESET_SCHEMA_VERSION_V2 = 2 as const;
export const SUPPORTED_TAX_RULESET_SCHEMA_VERSIONS = [
  TAX_RULESET_SCHEMA_VERSION,
  TAX_RULESET_SCHEMA_VERSION_V2,
] as const;
export const TAX_RULESET_KEY_US_W2_INCOME_PAYROLL = "us-w2-income-payroll";

export type TaxRulesetIdentity = {
  readonly rulesetKey: typeof TAX_RULESET_KEY_US_W2_INCOME_PAYROLL;
  readonly id: string;
  readonly taxYear: number;
  readonly version: string;
  readonly effectiveStart: string;
  readonly effectiveEnd: string;
};

export type OfficialSourceReference = {
  readonly authority: string;
  readonly title: string;
  readonly citation: string;
  readonly url: string | null;
  readonly publishedDate: string | null;
  readonly notes: string | null;
};

export type TaxRateBracket = {
  readonly upToCents: MoneyCents | null;
  readonly rateBasisPoints: number;
};

export type FederalIncomeTaxParameters = {
  readonly standardDeductionByStatus: Record<FilingStatus, MoneyCents>;
  readonly bracketsByStatus: Record<FilingStatus, readonly TaxRateBracket[]>;
  /**
   * Authoritative IRS completed-phaseout thresholds (3+ qualifying children upper bound,
   * exact cents, by filing status) at or above which federal IRC § 32 EITC is conclusively $0.
   * Optional on V1 historical packets for backward compatibility; resolved from the bound
   * immutable annual federal ruleset and never duplicated inside individual state packets.
   */
  readonly federalEitcCompletedPhaseoutByStatusCents?: Record<FilingStatus, MoneyCents>;
  /**
   * Authoritative federal nonrefundable Child Tax Credit / Credit for Other Dependents
   * parameters (IRC § 24 / Schedule 8812). Optional on historical packets (2026.1–2026.5)
   * for immutable hash preservation; when any field is supplied, all four must be present.
   */
  readonly childTaxCreditPerQualifyingChildCents?: MoneyCents;
  readonly creditForOtherDependentPerDependentCents?: MoneyCents;
  readonly dependentCreditPhaseoutThresholdByStatus?: Record<FilingStatus, MoneyCents>;
  readonly dependentCreditPhaseoutReductionPerThousandCents?: MoneyCents;
};

export const SUPPORTED_FEDERAL_CREDIT_DEPENDENCY_KINDS = ["FEDERAL_EITC"] as const;
export type FederalCreditDependencyKind = (typeof SUPPORTED_FEDERAL_CREDIT_DEPENDENCY_KINDS)[number];

/**
 * Validated metadata declaring that a state's liability completeness depends on a
 * federal tax credit whose authoritative thresholds live in the bound annual federal ruleset.
 */
export type StateFederalCreditDependencyDeclaration = {
  readonly credit: FederalCreditDependencyKind;
  readonly stateCreditName: string;
  readonly missingFactKey: string;
  readonly failClosedReason: string;
};

export type PayrollTaxParameters = {
  readonly socialSecurityRateBasisPoints: number;
  readonly socialSecurityWageBaseCents: MoneyCents;
  readonly medicareRateBasisPoints: number;
  readonly additionalMedicareRateBasisPoints: number;
  readonly additionalMedicareThresholdByStatus: Record<FilingStatus, MoneyCents>;
};

export type SupportedStateWageTaxTreatment = {
  readonly stateCode: string;
  readonly individualWageIncomeTax: "none";
  readonly sourceReference: OfficialSourceReference;
};

export type PublishedStateTaxBracketRow = {
  readonly lowerCents: MoneyCents;
  readonly baseTaxCents: MoneyCents;
  readonly ratePpm: number;
};

export type AnnualStateIncomeTaxRateModel =
  | { readonly kind: "none" }
  | { readonly kind: "flat"; readonly ratePpm: number }
  | {
      readonly kind: "marginal";
      readonly schedulesByStatus: Record<FilingStatus, readonly PublishedStateTaxBracketRow[]>;
    };

export type AnnualStateIncomeTaxSurtaxRule = {
  readonly id: string;
  readonly thresholdByStatusCents: Record<FilingStatus, MoneyCents>;
  readonly ratePpm: number;
};

export type AnnualStateIncomeTaxAuthorityStatus =
  | "NO_STATE_INCOME_TAX"
  | "BOUNDED_FULL_LIABILITY"
  | "BOUNDED_TAX_BEFORE_CREDITS";

export type AnnualStateIncomeTaxBase =
  | "NONE"
  | "FEDERAL_AGI"
  | "FEDERAL_TAXABLE_INCOME"
  | "W2_GROSS_WAGES"
  | "STATE_MODIFIED_WAGES";

export type AnnualStateIncomeTaxParameterPacket = {
  readonly stateCode: string;
  readonly taxYear: number;
  readonly authorityStatus: AnnualStateIncomeTaxAuthorityStatus;
  readonly runtimeAuthorization: "NOT_AUTHORIZED" | "AUTHORIZED";
  readonly authorizationMode?: "TECHNICAL_FOUNDER_VERIFIED" | "INDEPENDENT_PROFESSIONAL_ATTESTED";
  readonly reviewerAttested: boolean;
  readonly evidencePacketSha256: string | null;
  readonly taxBase: AnnualStateIncomeTaxBase;
  readonly rateModel: AnnualStateIncomeTaxRateModel;
  readonly standardDeductionByStatus: Record<FilingStatus, MoneyCents> | null;
  readonly personalExemptionByStatus: Record<FilingStatus, MoneyCents> | null;
  readonly dependentExemptionCents: MoneyCents | null;
  readonly surtaxes: readonly AnnualStateIncomeTaxSurtaxRule[];
  readonly stateSpecificParameters: Readonly<Record<string, number | string | boolean>>;
  readonly requiredInputs?: readonly StateSpecificInputDeclaration[];
  readonly federalCreditDependencies?: readonly StateFederalCreditDependencyDeclaration[];
  readonly sourceReference: OfficialSourceReference;
};

export type CanonicalTaxRulesetV1 = TaxRulesetIdentity & {
  readonly schemaVersion: typeof TAX_RULESET_SCHEMA_VERSION;
  readonly sources: readonly OfficialSourceReference[];
  readonly federalIncomeTax: FederalIncomeTaxParameters;
  readonly payrollTax: PayrollTaxParameters;
  readonly supportedStateWageTaxTreatments: readonly SupportedStateWageTaxTreatment[];
};

export type CanonicalTaxRulesetV2 = TaxRulesetIdentity & {
  readonly schemaVersion: typeof TAX_RULESET_SCHEMA_VERSION_V2;
  readonly sources: readonly OfficialSourceReference[];
  readonly federalIncomeTax: FederalIncomeTaxParameters;
  readonly payrollTax: PayrollTaxParameters;
  readonly supportedStateWageTaxTreatments: readonly SupportedStateWageTaxTreatment[];
  readonly stateIncomeTaxRulesets: readonly AnnualStateIncomeTaxParameterPacket[];
};

export type CanonicalTaxRuleset = CanonicalTaxRulesetV1 | CanonicalTaxRulesetV2;

export type TaxRulesetValidationIssue = {
  readonly path: string;
  readonly message: string;
};

export type TaxRulesetValidationResult =
  | { readonly ok: true; readonly value: CanonicalTaxRuleset }
  | { readonly ok: false; readonly errors: readonly TaxRulesetValidationIssue[] };
