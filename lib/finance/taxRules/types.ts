import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";

export const TAX_RULESET_SCHEMA_VERSION = 1;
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

export type CanonicalTaxRuleset = TaxRulesetIdentity & {
  readonly schemaVersion: typeof TAX_RULESET_SCHEMA_VERSION;
  readonly sources: readonly OfficialSourceReference[];
  readonly federalIncomeTax: FederalIncomeTaxParameters;
  readonly payrollTax: PayrollTaxParameters;
  readonly supportedStateWageTaxTreatments: readonly SupportedStateWageTaxTreatment[];
};

export type TaxRulesetValidationIssue = {
  readonly path: string;
  readonly message: string;
};

export type TaxRulesetValidationResult =
  | { readonly ok: true; readonly value: CanonicalTaxRuleset }
  | { readonly ok: false; readonly errors: readonly TaxRulesetValidationIssue[] };