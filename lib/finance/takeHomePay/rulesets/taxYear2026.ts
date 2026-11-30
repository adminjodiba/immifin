import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { FilingStatus, TakeHomeTaxRuleset } from "../types";

const dollars = (amount: number): MoneyCents => (amount * 100) as MoneyCents;

const brackets = (amounts: readonly [number, number][]) =>
  amounts.map(([upToDollars, rateBasisPoints]) => ({
    upToCents: upToDollars === Number.POSITIVE_INFINITY ? null : dollars(upToDollars),
    rateBasisPoints,
  }));

const federalBrackets: Record<FilingStatus, TakeHomeTaxRuleset["federalBracketsByStatus"][FilingStatus]> = {
  single: brackets([[12_400, 1000], [50_400, 1200], [105_700, 2200], [201_775, 2400], [256_225, 3200], [640_600, 3500], [Number.POSITIVE_INFINITY, 3700]]),
  marriedFilingJointly: brackets([[24_800, 1000], [100_800, 1200], [211_400, 2200], [403_550, 2400], [512_450, 3200], [768_700, 3500], [Number.POSITIVE_INFINITY, 3700]]),
  marriedFilingSeparately: brackets([[12_400, 1000], [50_400, 1200], [105_700, 2200], [201_775, 2400], [256_225, 3200], [384_350, 3500], [Number.POSITIVE_INFINITY, 3700]]),
  headOfHousehold: brackets([[17_700, 1000], [67_450, 1200], [105_700, 2200], [201_750, 2400], [256_200, 3200], [640_600, 3500], [Number.POSITIVE_INFINITY, 3700]]),
};

export const TAX_YEAR_2026_RULESET: TakeHomeTaxRuleset = {
  year: 2026,
  id: "us-federal-w2-2026-v1",
  version: "2026.1",
  provenance: {
    rulesetId: "us-federal-w2-2026-v1",
    version: "2026.1",
    source: "IRS Rev. Proc. 2025-32 / IRB 2025-45 §4.01 and §4.14; SSA 2026 Contribution and Benefit Base; IRS Topic No. 560",
  },
  federalBracketsByStatus: federalBrackets,
  standardDeductionByStatus: {
    single: dollars(16_100),
    marriedFilingJointly: dollars(32_200),
    marriedFilingSeparately: dollars(16_100),
    headOfHousehold: dollars(24_150),
  },
  socialSecurityRateBasisPoints: 620,
  socialSecurityWageBaseCents: dollars(184_500),
  medicareRateBasisPoints: 145,
  additionalMedicareRateBasisPoints: 90,
  additionalMedicareThresholdByStatus: {
    single: dollars(200_000),
    marriedFilingJointly: dollars(250_000),
    marriedFilingSeparately: dollars(125_000),
    headOfHousehold: dollars(200_000),
  },
};

/** Additive 2026 credit extension; v1 remains immutable for canonical packet compatibility. */
export const TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET: TakeHomeTaxRuleset = {
  ...TAX_YEAR_2026_RULESET,
  id: "us-federal-w2-2026-v2-dependent-credits",
  version: "2026.2",
  provenance: {
    rulesetId: "us-federal-w2-2026-v2-dependent-credits",
    version: "2026.2",
    source: "IRS Rev. Proc. 2025-32 / IRB 2025-45 §4.01 and §4.05; 2026 Schedule 8812; SSA 2026 Contribution and Benefit Base; IRS Topic No. 560",
  },
  childTaxCreditPerQualifyingChildCents: dollars(2_200),
  creditForOtherDependentPerDependentCents: dollars(500),
  dependentCreditPhaseoutThresholdByStatus: { single: dollars(200_000), marriedFilingJointly: dollars(400_000), marriedFilingSeparately: dollars(200_000), headOfHousehold: dollars(200_000) },
  dependentCreditPhaseoutReductionPerThousandCents: dollars(50),
};