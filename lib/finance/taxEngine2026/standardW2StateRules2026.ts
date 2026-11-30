import { addCents, scaleCents, subtractCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import type { StateOrDistrictCode, TaxEngine2026Input } from "./contracts";
import type { StandardW2EstimatedStateIncomeTax2026, StandardW2ProfileInput } from "./standardW2EstimationProfile2026";

type FederalIncomePair = Readonly<{ agi: MoneyCents; taxable: MoneyCents }>;
type MarginalRow = readonly [lowerDollars: number, baseTaxCents: number, rateDecimal: string];

const PROFILE_ID = "standard-w2-estimation-profile-v2.0" as const;
const ZERO = 0 as MoneyCents;
const cents = (value: number): MoneyCents => value as MoneyCents;
const dollars = (value: number): MoneyCents => cents(Math.round(value * 100));

const valueOrThrow = (
  value: ReturnType<typeof addCents> | ReturnType<typeof subtractCents> | ReturnType<typeof scaleCents>,
): MoneyCents => {
  if (value.status !== "ok") throw new Error("Standard W-2 estimation exceeded the supported money range.");
  return value.value;
};

const sum = (values: readonly MoneyCents[]): MoneyCents =>
  values.reduce((total, value) => valueOrThrow(addCents(total, value)), ZERO);

const floor = (value: number): MoneyCents => cents(Math.max(0, Math.round(value)));

const scaleDecimal = (base: MoneyCents, decimalRate: string, label = "standard-w2-state-tax"): MoneyCents =>
  valueOrThrow(scaleCents(base, decimalRate, label));

const ratioReduceCents = (base: MoneyCents, excess: number, span: number): MoneyCents => {
  if (excess <= 0) return ZERO;
  if (excess >= span) return base;
  const num = BigInt(base) * BigInt(excess);
  const den = BigInt(span);
  return cents(Number((num * BigInt(2) + den) / (den * BigInt(2))));
};

const byStatus = <T>(status: FilingStatus, values: Record<FilingStatus, T>): T => values[status];

const unavailable = (
  stateCode: StateOrDistrictCode,
  reason: string,
  missingFactKeys: readonly string[] = [],
): StandardW2EstimatedStateIncomeTax2026 => ({
  profileId: PROFILE_ID,
  stateCode,
  finalEstimatedAnnualLiabilityCalculable: false,
  annualEstimatedStateIncomeTaxCents: null,
  taxBeforeCreditsCents: null,
  taxableIncomeCents: null,
  creditsCents: null,
  federalAdjustedGrossIncomeCents: null,
  federalTaxableIncomeCents: null,
  missingFactKeys,
  unsupportedReason: reason,
});

const beforeCredit = (
  stateCode: StateOrDistrictCode,
  federal: FederalIncomePair,
  taxable: MoneyCents,
  gross: MoneyCents,
  reason: string,
  missingFactKeys: readonly string[],
): StandardW2EstimatedStateIncomeTax2026 => ({
  profileId: PROFILE_ID,
  stateCode,
  finalEstimatedAnnualLiabilityCalculable: false,
  annualEstimatedStateIncomeTaxCents: null,
  taxBeforeCreditsCents: gross,
  taxableIncomeCents: taxable,
  creditsCents: null,
  federalAdjustedGrossIncomeCents: federal.agi,
  federalTaxableIncomeCents: federal.taxable,
  missingFactKeys,
  unsupportedReason: reason,
});

const evalMarginal = (taxable: MoneyCents, rows: readonly MarginalRow[]): MoneyCents => {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const [lowerDollars, baseTaxCents, rateDecimal] = rows[i];
    const lowerCents = dollars(lowerDollars);
    if (taxable >= lowerCents) {
      const excess = cents(taxable - lowerCents);
      return valueOrThrow(addCents(cents(baseTaxCents), scaleDecimal(excess, rateDecimal)));
    }
  }
  return ZERO;
};

const evalProgressive = (
  taxable: MoneyCents,
  brackets: readonly (readonly [upperDollars: number | null, rateDecimal: string])[],
): MoneyCents => {
  let lowerCents = 0;
  let total = ZERO;
  for (const [upperDollars, rateDecimal] of brackets) {
    if (taxable <= lowerCents) break;
    const upperCents = upperDollars === null ? taxable : Math.min(taxable, dollars(upperDollars));
    const span = cents(Math.max(0, upperCents - lowerCents));
    total = valueOrThrow(addCents(total, scaleDecimal(span, rateDecimal)));
    if (upperDollars === null) break;
    lowerCents = dollars(upperDollars);
  }
  return total;
};

const taxpayerSpouseDependentCount = (status: FilingStatus, profile: StandardW2ProfileInput): number =>
  (profile.taxpayerCanBeClaimedAsDependent ? 0 : 1) +
  (status === "marriedFilingJointly" ? 1 : 0) +
  profile.qualifyingDependentCount;

const MN_SCHEDULES: Record<FilingStatus, readonly MarginalRow[]> = {
  single: [
    [0, 0, "0.0535"],
    [33_310, 178_209, "0.0680"],
    [109_430, 695_825, "0.0785"],
    [203_150, 1_431_527, "0.0985"],
  ],
  marriedFilingJointly: [
    [0, 0, "0.0535"],
    [48_700, 260_545, "0.0680"],
    [193_480, 1_245_049, "0.0785"],
    [337_930, 2_378_982, "0.0985"],
  ],
  marriedFilingSeparately: [
    [0, 0, "0.0535"],
    [24_350, 130_273, "0.0680"],
    [96_740, 622_525, "0.0785"],
    [168_965, 1_189_491, "0.0985"],
  ],
  headOfHousehold: [
    [0, 0, "0.0535"],
    [41_010, 219_404, "0.0680"],
    [164_800, 1_061_176, "0.0785"],
    [270_060, 1_887_467, "0.0985"],
  ],
};

const RI_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0375"],
  [82_050, 307_688, "0.0475"],
  [186_450, 803_588, "0.0599"],
];

const ND_SCHEDULES: Record<FilingStatus, readonly MarginalRow[]> = {
  single: [
    [0, 0, "0.0000"],
    [49_575, 0, "0.0195"],
    [250_400, 391_609, "0.0250"],
  ],
  marriedFilingJointly: [
    [0, 0, "0.0000"],
    [82_800, 0, "0.0195"],
    [304_850, 432_998, "0.0250"],
  ],
  headOfHousehold: [
    [0, 0, "0.0000"],
    [66_400, 0, "0.0195"],
    [277_600, 411_840, "0.0250"],
  ],
  marriedFilingSeparately: [
    [0, 0, "0.0000"],
    [41_400, 0, "0.0195"],
    [152_425, 216_499, "0.0250"],
  ],
};

const ME_SCHEDULES: Record<FilingStatus, readonly MarginalRow[]> = {
  single: [
    [0, 0, "0.0580"],
    [27_400, 158_900, "0.0675"],
    [64_850, 411_700, "0.0715"],
  ],
  marriedFilingSeparately: [
    [0, 0, "0.0580"],
    [27_400, 158_900, "0.0675"],
    [64_850, 411_700, "0.0715"],
  ],
  headOfHousehold: [
    [0, 0, "0.0580"],
    [41_100, 238_400, "0.0675"],
    [97_300, 617_800, "0.0715"],
  ],
  marriedFilingJointly: [
    [0, 0, "0.0580"],
    [54_850, 318_100, "0.0675"],
    [129_750, 823_700, "0.0715"],
  ],
};

const NE_SCHEDULES: Record<FilingStatus, readonly MarginalRow[]> = {
  single: [
    [0, 0, "0.0246"],
    [4_130, 10_160, "0.0351"],
    [24_760, 82_571, "0.0455"],
  ],
  marriedFilingSeparately: [
    [0, 0, "0.0246"],
    [4_130, 10_160, "0.0351"],
    [24_760, 82_571, "0.0455"],
  ],
  marriedFilingJointly: [
    [0, 0, "0.0246"],
    [8_250, 20_295, "0.0351"],
    [49_530, 165_188, "0.0455"],
  ],
  headOfHousehold: [
    [0, 0, "0.0246"],
    [7_700, 18_942, "0.0351"],
    [39_620, 130_981, "0.0455"],
  ],
};

const OK_SINGLE_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0000"],
  [3_750, 0, "0.0250"],
  [4_900, 2_875, "0.0350"],
  [7_200, 10_925, "0.0450"],
];

const OK_JOINT_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0000"],
  [7_500, 0, "0.0250"],
  [9_800, 5_750, "0.0350"],
  [14_400, 21_850, "0.0450"],
];

const WI_SINGLE_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0350"],
  [15_110, 52_885, "0.0440"],
  [51_950, 214_981, "0.0530"],
  [332_720, 1_703_062, "0.0765"],
];

const WI_MFJ_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0350"],
  [20_150, 70_525, "0.0440"],
  [69_260, 286_609, "0.0530"],
  [443_630, 2_270_770, "0.0765"],
];

const WI_MFS_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0350"],
  [10_080, 35_280, "0.0440"],
  [34_630, 143_300, "0.0530"],
  [221_820, 1_135_407, "0.0765"],
];

const VA_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0200"],
  [3_000, 6_000, "0.0300"],
  [5_000, 12_000, "0.0500"],
  [17_000, 72_000, "0.0575"],
];

const SC_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0199"],
  [30_000, 59_700, "0.0521"],
];

const WV_STANDARD_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0211"],
  [10_000, 21_100, "0.0281"],
  [25_000, 63_250, "0.0316"],
  [40_000, 110_650, "0.0422"],
  [60_000, 195_050, "0.0458"],
];

const WV_MFS_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0211"],
  [5_000, 10_550, "0.0281"],
  [12_500, 31_625, "0.0316"],
  [20_000, 55_325, "0.0422"],
  [30_000, 97_525, "0.0458"],
];

const MT_SCHEDULES: Record<FilingStatus, readonly MarginalRow[]> = {
  single: [
    [0, 0, "0.0470"],
    [47_500, 223_250, "0.0565"],
  ],
  marriedFilingSeparately: [
    [0, 0, "0.0470"],
    [47_500, 223_250, "0.0565"],
  ],
  headOfHousehold: [
    [0, 0, "0.0470"],
    [71_250, 334_875, "0.0565"],
  ],
  marriedFilingJointly: [
    [0, 0, "0.0470"],
    [95_000, 446_500, "0.0565"],
  ],
};

const DE_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0000"],
  [2_000, 0, "0.0220"],
  [5_000, 6_600, "0.0390"],
  [10_000, 26_100, "0.0480"],
  [20_000, 74_100, "0.0520"],
  [25_000, 100_100, "0.0555"],
  [60_000, 294_350, "0.0660"],
];

const DC_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0400"],
  [10_000, 40_000, "0.0600"],
  [40_000, 220_000, "0.0650"],
  [60_000, 350_000, "0.0850"],
  [250_000, 1_965_000, "0.0925"],
  [500_000, 4_277_500, "0.0975"],
  [1_000_000, 9_152_500, "0.1075"],
];

const NJ_SCHEDULE_A: readonly MarginalRow[] = [
  [0, 0, "0.0140"],
  [20_000, 28_000, "0.0175"],
  [35_000, 54_250, "0.0350"],
  [40_000, 71_750, "0.05525"],
  [75_000, 265_125, "0.0637"],
  [500_000, 2_972_375, "0.0897"],
  [1_000_000, 7_457_375, "0.1075"],
];

const NJ_SCHEDULE_B: readonly MarginalRow[] = [
  [0, 0, "0.0140"],
  [20_000, 28_000, "0.0175"],
  [50_000, 80_500, "0.0245"],
  [70_000, 129_500, "0.0350"],
  [80_000, 164_500, "0.05525"],
  [150_000, 551_250, "0.0637"],
  [500_000, 2_780_750, "0.0897"],
  [1_000_000, 7_265_750, "0.1075"],
];

const NM_SINGLE_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0150"],
  [5_500, 8_250, "0.0320"],
  [16_500, 43_450, "0.0430"],
  [33_500, 116_550, "0.0470"],
  [66_500, 271_650, "0.0490"],
  [210_000, 974_800, "0.0590"],
];

const NM_JOINT_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0150"],
  [8_000, 12_000, "0.0320"],
  [25_000, 66_400, "0.0430"],
  [50_000, 173_900, "0.0470"],
  [100_000, 408_900, "0.0490"],
  [315_000, 1_462_400, "0.0590"],
];

const NM_MFS_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0150"],
  [4_000, 6_000, "0.0320"],
  [12_500, 33_200, "0.0430"],
  [25_000, 86_950, "0.0470"],
  [50_000, 204_450, "0.0490"],
  [157_500, 731_200, "0.0590"],
];

const VT_SCHEDULES: Record<FilingStatus, readonly MarginalRow[]> = {
  single: [
    [0, 0, "0.0335"],
    [50_750, 170_000, "0.0660"],
    [122_850, 645_900, "0.0760"],
    [256_300, 1_660_100, "0.0875"],
  ],
  marriedFilingJointly: [
    [0, 0, "0.0335"],
    [84_700, 283_700, "0.0660"],
    [204_750, 1_076_100, "0.0760"],
    [312_050, 1_891_600, "0.0875"],
  ],
  headOfHousehold: [
    [0, 0, "0.0335"],
    [68_000, 227_800, "0.0660"],
    [175_500, 937_300, "0.0760"],
    [284_150, 1_763_000, "0.0875"],
  ],
  marriedFilingSeparately: [
    [0, 0, "0.0335"],
    [42_350, 141_900, "0.0660"],
    [102_375, 538_000, "0.0760"],
    [156_025, 945_800, "0.0875"],
  ],
};

const HI_SINGLE_BRACKETS: readonly (readonly [number | null, string])[] = [
  [9_600, "0.0140"],
  [14_400, "0.0320"],
  [19_200, "0.0550"],
  [24_000, "0.0640"],
  [36_000, "0.0680"],
  [48_000, "0.0720"],
  [125_000, "0.0760"],
  [175_000, "0.0790"],
  [225_000, "0.0825"],
  [275_000, "0.0900"],
  [325_000, "0.1000"],
  [null, "0.1100"],
];

const HI_HOH_BRACKETS: readonly (readonly [number | null, string])[] = [
  [14_400, "0.0140"],
  [21_600, "0.0320"],
  [28_800, "0.0550"],
  [36_000, "0.0640"],
  [54_000, "0.0680"],
  [72_000, "0.0720"],
  [187_500, "0.0760"],
  [262_500, "0.0790"],
  [337_500, "0.0825"],
  [412_500, "0.0900"],
  [487_500, "0.1000"],
  [null, "0.1100"],
];

const HI_MFJ_BRACKETS: readonly (readonly [number | null, string])[] = [
  [19_200, "0.0140"],
  [28_800, "0.0320"],
  [38_400, "0.0550"],
  [48_000, "0.0640"],
  [72_000, "0.0680"],
  [96_000, "0.0720"],
  [250_000, "0.0760"],
  [350_000, "0.0790"],
  [450_000, "0.0825"],
  [550_000, "0.0900"],
  [650_000, "0.1000"],
  [null, "0.1100"],
];

const AR_LOW_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0000"],
  [5_600, 0, "0.0200"],
  [11_200, 11_200, "0.0300"],
  [16_000, 25_600, "0.0340"],
  [26_400, 60_960, "0.0370"],
];

const AL_SINGLE_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0200"],
  [500, 1_000, "0.0400"],
  [3_000, 11_000, "0.0500"],
];

const AL_MFJ_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0200"],
  [1_000, 2_000, "0.0400"],
  [6_000, 22_000, "0.0500"],
];

const CT_TABLE_B: Record<FilingStatus, readonly MarginalRow[]> = {
  single: [
    [0, 0, "0.0200"],
    [10_000, 20_000, "0.0450"],
    [50_000, 200_000, "0.0550"],
    [100_000, 475_000, "0.0600"],
    [200_000, 1_075_000, "0.0650"],
    [250_000, 1_400_000, "0.0690"],
    [500_000, 3_125_000, "0.0699"],
  ],
  marriedFilingSeparately: [
    [0, 0, "0.0200"],
    [10_000, 20_000, "0.0450"],
    [50_000, 200_000, "0.0550"],
    [100_000, 475_000, "0.0600"],
    [200_000, 1_075_000, "0.0650"],
    [250_000, 1_400_000, "0.0690"],
    [500_000, 3_125_000, "0.0699"],
  ],
  marriedFilingJointly: [
    [0, 0, "0.0200"],
    [20_000, 40_000, "0.0450"],
    [100_000, 400_000, "0.0550"],
    [200_000, 950_000, "0.0600"],
    [400_000, 2_150_000, "0.0650"],
    [500_000, 2_800_000, "0.0690"],
    [1_000_000, 6_250_000, "0.0699"],
  ],
  headOfHousehold: [
    [0, 0, "0.0200"],
    [16_000, 32_000, "0.0450"],
    [80_000, 320_000, "0.0550"],
    [160_000, 760_000, "0.0600"],
    [320_000, 1_720_000, "0.0650"],
    [400_000, 2_240_000, "0.0690"],
    [800_000, 5_000_000, "0.0699"],
  ],
};

// CT-1040ES (Rev. 01/26) Page 8 — Table E Personal Tax Credits: [upperDollarsInclusive, decimalString]
const CT_TABLE_E: Record<FilingStatus, readonly (readonly [number, string])[]> = {
  single: [
    [18_800, "0.75"], [19_300, "0.70"], [19_800, "0.65"], [20_300, "0.60"], [20_800, "0.55"],
    [21_300, "0.50"], [21_800, "0.45"], [22_300, "0.40"], [25_000, "0.35"], [25_500, "0.30"],
    [26_000, "0.25"], [26_500, "0.20"], [31_300, "0.15"], [31_800, "0.14"], [32_300, "0.13"],
    [32_800, "0.12"], [33_300, "0.11"], [60_000, "0.10"], [60_500, "0.09"], [61_000, "0.08"],
    [61_500, "0.07"], [62_000, "0.06"], [62_500, "0.05"], [63_000, "0.04"], [63_500, "0.03"],
    [64_000, "0.02"], [64_500, "0.01"],
  ],
  marriedFilingJointly: [
    [30_000, "0.75"], [30_500, "0.70"], [31_000, "0.65"], [31_500, "0.60"], [32_000, "0.55"],
    [32_500, "0.50"], [33_000, "0.45"], [33_500, "0.40"], [40_000, "0.35"], [40_500, "0.30"],
    [41_000, "0.25"], [41_500, "0.20"], [50_000, "0.15"], [50_500, "0.14"], [51_000, "0.13"],
    [51_500, "0.12"], [52_000, "0.11"], [96_000, "0.10"], [96_500, "0.09"], [97_000, "0.08"],
    [97_500, "0.07"], [98_000, "0.06"], [98_500, "0.05"], [99_000, "0.04"], [99_500, "0.03"],
    [100_000, "0.02"], [100_500, "0.01"],
  ],
  marriedFilingSeparately: [
    [15_000, "0.75"], [15_500, "0.70"], [16_000, "0.65"], [16_500, "0.60"], [17_000, "0.55"],
    [17_500, "0.50"], [18_000, "0.45"], [18_500, "0.40"], [20_000, "0.35"], [20_500, "0.30"],
    [21_000, "0.25"], [21_500, "0.20"], [25_000, "0.15"], [25_500, "0.14"], [26_000, "0.13"],
    [26_500, "0.12"], [27_000, "0.11"], [48_000, "0.10"], [48_500, "0.09"], [49_000, "0.08"],
    [49_500, "0.07"], [50_000, "0.06"], [50_500, "0.05"], [51_000, "0.04"], [51_500, "0.03"],
    [52_000, "0.02"], [52_500, "0.01"],
  ],
  headOfHousehold: [
    [24_000, "0.75"], [24_500, "0.70"], [25_000, "0.65"], [25_500, "0.60"], [26_000, "0.55"],
    [26_500, "0.50"], [27_000, "0.45"], [27_500, "0.40"], [34_000, "0.35"], [34_500, "0.30"],
    [35_000, "0.25"], [35_500, "0.20"], [44_000, "0.15"], [44_500, "0.14"], [45_000, "0.13"],
    [45_500, "0.12"], [46_000, "0.11"], [74_000, "0.10"], [74_500, "0.09"], [75_000, "0.08"],
    [75_500, "0.07"], [76_000, "0.06"], [76_500, "0.05"], [77_000, "0.04"], [77_500, "0.03"],
    [78_000, "0.02"], [78_500, "0.01"],
  ],
};

const MD_SCHEDULE_I: readonly MarginalRow[] = [
  [0, 0, "0.0200"],
  [1_000, 2_000, "0.0300"],
  [2_000, 5_000, "0.0400"],
  [3_000, 9_000, "0.0475"],
  [100_000, 469_750, "0.0500"],
  [125_000, 594_750, "0.0525"],
  [150_000, 726_000, "0.0550"],
  [250_000, 1_276_000, "0.0575"],
  [500_000, 2_713_500, "0.0625"],
  [1_000_000, 5_838_500, "0.0650"],
];

const MD_SCHEDULE_II: readonly MarginalRow[] = [
  [0, 0, "0.0200"],
  [1_000, 2_000, "0.0300"],
  [2_000, 5_000, "0.0400"],
  [3_000, 9_000, "0.0475"],
  [150_000, 707_250, "0.0500"],
  [175_000, 832_250, "0.0525"],
  [225_000, 1_094_750, "0.0550"],
  [300_000, 1_507_250, "0.0575"],
  [600_000, 3_232_250, "0.0625"],
  [1_200_000, 6_982_250, "0.0650"],
];

const MO_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0000"],
  [1_348, 0, "0.0200"],
  [2_696, 2_696, "0.0250"],
  [4_044, 6_066, "0.0300"],
  [5_392, 10_110, "0.0350"],
  [6_740, 14_828, "0.0400"],
  [8_088, 20_220, "0.0450"],
  [9_436, 26_286, "0.0470"],
];

const OR_SINGLE_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0475"],
  [4_550, 21_613, "0.0675"],
  [11_400, 67_850, "0.0875"],
  [125_000, 1_061_850, "0.0990"],
];

const OR_JOINT_SCHEDULE: readonly MarginalRow[] = [
  [0, 0, "0.0475"],
  [9_100, 43_225, "0.0675"],
  [22_800, 135_700, "0.0875"],
  [250_000, 2_123_700, "0.0990"],
];

const NY_BRACKETS: Record<FilingStatus, readonly (readonly [number | null, string])[]> = {
  single: [
    [8_500, "0.0390"], [11_700, "0.0440"], [13_900, "0.0515"], [80_650, "0.0540"],
    [215_400, "0.0590"], [1_077_550, "0.0685"], [5_000_000, "0.0965"], [25_000_000, "0.1030"], [null, "0.1090"],
  ],
  marriedFilingSeparately: [
    [8_500, "0.0390"], [11_700, "0.0440"], [13_900, "0.0515"], [80_650, "0.0540"],
    [215_400, "0.0590"], [1_077_550, "0.0685"], [5_000_000, "0.0965"], [25_000_000, "0.1030"], [null, "0.1090"],
  ],
  marriedFilingJointly: [
    [17_150, "0.0390"], [23_600, "0.0440"], [27_900, "0.0515"], [161_550, "0.0540"],
    [323_200, "0.0590"], [2_155_350, "0.0685"], [5_000_000, "0.0965"], [25_000_000, "0.1030"], [null, "0.1090"],
  ],
  headOfHousehold: [
    [12_800, "0.0390"], [17_650, "0.0440"], [20_900, "0.0515"], [107_650, "0.0540"],
    [269_300, "0.0590"], [1_616_450, "0.0685"], [5_000_000, "0.0965"], [25_000_000, "0.1030"], [null, "0.1090"],
  ],
};

function estimateOrdinaryFederalIncomeTax2026Cents(
  input: TaxEngine2026Input,
  federal: FederalIncomePair,
  profile: StandardW2ProfileInput,
): MoneyCents {
  const ruleset = getTakeHomePayRuleset(input.taxYear);
  if (!ruleset) throw new Error(`No federal W-2 ruleset exists for ${input.taxYear}.`);
  const brackets = ruleset.federalBracketsByStatus[input.filingStatus];
  let remaining = federal.taxable;
  let lower = 0;
  let beforeCredits = ZERO;
  for (const bracket of brackets) {
    if (remaining <= 0) break;
    const span = bracket.upToCents === null ? remaining : cents(Math.max(0, bracket.upToCents - lower));
    const taxed = cents(Math.min(remaining, span));
    beforeCredits = valueOrThrow(addCents(beforeCredits, scaleDecimal(taxed, (bracket.rateBasisPoints / 10_000).toFixed(4), "federal-income-tax")));
    remaining = valueOrThrow(subtractCents(remaining, taxed));
    if (bracket.upToCents !== null) lower = bracket.upToCents;
  }
  const children = profile.qualifyingChildCount;
  const otherDeps = Math.max(0, profile.qualifyingDependentCount - children);
  if (children === 0 && otherDeps === 0) return beforeCredits;
  const potential = dollars(children * 2_200 + otherDeps * 500);
  const threshold = input.filingStatus === "marriedFilingJointly" ? dollars(400_000) : dollars(200_000);
  const phaseoutSteps = Math.max(0, Math.ceil((federal.agi - threshold) / dollars(1_000)));
  const credit = cents(Math.min(beforeCredits, Math.max(0, potential - dollars(phaseoutSteps * 50))));
  return valueOrThrow(subtractCents(beforeCredits, credit));
}

function alabamaStandardDeductionCents(status: FilingStatus, agi: MoneyCents): MoneyCents {
  if (status === "marriedFilingSeparately") {
    if (agi < dollars(13_000)) return dollars(4_250);
    if (agi >= dollars(17_750)) return dollars(2_500);
    const step = Math.floor((agi - dollars(13_000)) / dollars(250)) + 1;
    return dollars(Math.max(2_500, 4_250 - Math.round(step * 87.5)));
  }
  const config = byStatus(status, {
    single: { max: 3_000, min: 2_500, dec: 25 },
    marriedFilingJointly: { max: 8_500, min: 5_000, dec: 175 },
    headOfHousehold: { max: 5_200, min: 2_500, dec: 135 },
    marriedFilingSeparately: { max: 4_250, min: 2_500, dec: 88 },
  });
  if (agi < dollars(26_000)) return dollars(config.max);
  if (agi >= dollars(35_500)) return dollars(config.min);
  const step = Math.floor((agi - dollars(26_000)) / dollars(500)) + 1;
  return dollars(Math.max(config.min, config.max - step * config.dec));
}

function connecticutTaxCalculationSchedule2026(status: FilingStatus, agi: MoneyCents): Readonly<{ taxable: MoneyCents; tax: MoneyCents }> {
  // Table A — Personal Exemptions (CT-1040ES Rev. 01/26, Page 5)
  const tableA = byStatus(status, {
    single: { max: 15_000, start: 30_000 },
    marriedFilingJointly: { max: 24_000, start: 48_000 },
    marriedFilingSeparately: { max: 12_000, start: 24_000 },
    headOfHousehold: { max: 19_000, start: 38_000 },
  });
  const exSteps = agi <= dollars(tableA.start) ? 0 : Math.ceil((agi - dollars(tableA.start)) / dollars(1_000));
  const exemption = dollars(Math.max(0, tableA.max - exSteps * 1_000));
  const taxable = floor(agi - exemption);

  // Table B — Initial Tax Calculation (Page 6)
  const initialTax = evalMarginal(taxable, CT_TABLE_B[status]);

  // Table C — 2% Phase-Out Add-Back (Page 6)
  const tableC = byStatus(status, {
    single: { start: 56_500, step: 5_000, add: 25, max: 250 },
    marriedFilingJointly: { start: 100_500, step: 5_000, add: 50, max: 500 },
    marriedFilingSeparately: { start: 50_250, step: 2_500, add: 25, max: 250 },
    headOfHousehold: { start: 78_500, step: 4_000, add: 40, max: 400 },
  });
  const phaseSteps = agi <= dollars(tableC.start) ? 0 : Math.ceil((agi - dollars(tableC.start)) / dollars(tableC.step));
  const phaseOutAddBack = dollars(Math.min(tableC.max, phaseSteps * tableC.add));

  // Table D — Tax Recapture (Page 7)
  const d =
    status === "marriedFilingJointly"
      ? { s1: 210_000, e1: 300_000, step: 10_000, a1: 50, p1: 500, s2: 400_000, e2: 690_000, a2: 180, p2: 5_900, s3: 1_000_000, e3: 1_080_000, a3: 100, max: 6_800 }
      : status === "headOfHousehold"
        ? { s1: 168_000, e1: 240_000, step: 8_000, a1: 40, p1: 400, s2: 320_000, e2: 552_000, a2: 140, p2: 4_600, s3: 800_000, e3: 864_000, a3: 80, max: 5_320 }
        : { s1: 105_000, e1: 150_000, step: 5_000, a1: 25, p1: 250, s2: 200_000, e2: 345_000, a2: 90, p2: 2_950, s3: 500_000, e3: 540_000, a3: 50, max: 3_400 };
  let recaptureDollars = 0;
  if (agi > dollars(d.e3)) recaptureDollars = d.max;
  else if (agi > dollars(d.s3)) recaptureDollars = d.p2 + Math.ceil((agi - dollars(d.s3)) / dollars(d.step)) * d.a3;
  else if (agi > dollars(d.e2)) recaptureDollars = d.p2;
  else if (agi > dollars(d.s2)) recaptureDollars = d.p1 + Math.ceil((agi - dollars(d.s2)) / dollars(d.step)) * d.a2;
  else if (agi > dollars(d.e1)) recaptureDollars = d.p1;
  else if (agi > dollars(d.s1)) recaptureDollars = Math.ceil((agi - dollars(d.s1)) / dollars(d.step)) * d.a1;
  const recapture = dollars(recaptureDollars);

  const line7 = sum([initialTax, phaseOutAddBack, recapture]);

  // Table E — Personal Tax Credits (Page 8; Line 10 = Line 7 - Line 7 * TableE)
  const tableEMinAgi = dollars(tableA.max);
  let tableERate = "0.00";
  if (agi > tableEMinAgi) {
    const match = CT_TABLE_E[status].find(([upper]) => agi <= dollars(upper));
    if (match) tableERate = match[1];
  }
  const personalCredit = tableERate === "0.00" ? ZERO : scaleDecimal(line7, tableERate);
  return { taxable, tax: floor(line7 - personalCredit) };
}

function newYorkSupplementalRecaptureCents(status: FilingStatus, agi: MoneyCents, taxable: MoneyCents): MoneyCents {
  if (taxable <= ZERO) return ZERO;
  const brackets = NY_BRACKETS[status];
  const baseTax = evalProgressive(taxable, brackets);
  if (agi <= dollars(107_650)) return baseTax;

  // NY Tax Law §601(d) recapture tiers: [agiThresholdDollars, targetBracketIndex (rate being phased in)]
  // Each recapture tier claws back the cumulative lower-bracket tax table benefit up to its rate over a $50,000 NYAGI window.
  const tiers: readonly (readonly [number, number])[] =
    status === "marriedFilingJointly"
      ? [
          [107_650, 3],    // 5.40%
          [161_550, 4],    // 5.90%
          [323_200, 5],    // 6.85%
          [2_155_350, 6],  // 9.65%
          [5_000_000, 7],  // 10.30%
          [25_000_000, 8], // 10.90%
        ]
      : status === "headOfHousehold"
        ? [
            [107_650, 4],    // 5.90%
            [269_300, 5],    // 6.85%
            [1_616_450, 6],  // 9.65%
            [5_000_000, 7],  // 10.30%
            [25_000_000, 8], // 10.90%
          ]
        : [
            [107_650, 4],    // 5.90%
            [215_400, 5],    // 6.85%
            [1_077_550, 6],  // 9.65%
            [5_000_000, 7],  // 10.30%
            [25_000_000, 8], // 10.90%
          ];

  const benefitUpTo = (bracketIdx: number): MoneyCents => {
    const rate = brackets[bracketIdx][1];
    const cutoffDollars = brackets[bracketIdx - 1][0]!;
    const cutoffCents = dollars(cutoffDollars);
    const flatAtCutoff = scaleDecimal(cutoffCents, rate);
    const progAtCutoff = evalProgressive(cutoffCents, brackets);
    return floor(flatAtCutoff - progAtCutoff);
  };

  let totalRecapture = ZERO;
  let prevFullBenefit = ZERO;
  for (const [thresholdDollars, bracketIdx] of tiers) {
    const fullBenefit = benefitUpTo(bracketIdx);
    const incrementalBenefit = floor(fullBenefit - prevFullBenefit);
    prevFullBenefit = fullBenefit;
    if (agi > dollars(thresholdDollars)) {
      const excess = agi - dollars(thresholdDollars);
      totalRecapture = valueOrThrow(addCents(totalRecapture, ratioReduceCents(incrementalBenefit, excess, dollars(50_000))));
    }
  }
  return valueOrThrow(addCents(baseTax, totalRecapture));
}

function oregonFederalTaxSubtractionCapCents(status: FilingStatus, agi: MoneyCents): MoneyCents {
  if (status === "marriedFilingSeparately") {
    if (agi < dollars(125_000)) return dollars(4_375);
    if (agi < dollars(130_000)) return dollars(3_500);
    if (agi < dollars(135_000)) return dollars(2_625);
    if (agi < dollars(140_000)) return dollars(1_750);
    if (agi < dollars(145_000)) return dollars(875);
    return ZERO;
  }
  if (status === "single") {
    if (agi < dollars(125_000)) return dollars(8_750);
    if (agi < dollars(130_000)) return dollars(7_000);
    if (agi < dollars(135_000)) return dollars(5_250);
    if (agi < dollars(140_000)) return dollars(3_500);
    if (agi < dollars(145_000)) return dollars(1_750);
    return ZERO;
  }
  // ORS 316.695(3)(e): MFJ and Head of Household share the $250,000-$290,000 schedule.
  if (agi < dollars(250_000)) return dollars(8_750);
  if (agi < dollars(260_000)) return dollars(7_000);
  if (agi < dollars(270_000)) return dollars(5_250);
  if (agi < dollars(280_000)) return dollars(3_500);
  if (agi < dollars(290_000)) return dollars(1_750);
  return ZERO;
}

function wisconsinStandardDeductionCents(status: FilingStatus, agi: MoneyCents): MoneyCents {
  const singleDeduction = (): MoneyCents => {
    if (agi <= dollars(20_119)) return dollars(13_960);
    if (agi > dollars(136_453)) return ZERO;
    return floor(dollars(13_960) - scaleDecimal(cents(agi - dollars(20_119)), "0.1200"));
  };
  if (status === "single") return singleDeduction();
  if (status === "headOfHousehold") {
    if (agi <= dollars(20_119)) return dollars(18_030);
    if (agi <= dollars(58_827)) {
      return floor(dollars(18_030) - scaleDecimal(cents(agi - dollars(20_119)), "0.22515"));
    }
    return singleDeduction();
  }
  if (status === "marriedFilingJointly") {
    if (agi <= dollars(29_039)) return dollars(25_840);
    if (agi > dollars(159_690)) return ZERO;
    return floor(dollars(25_840) - scaleDecimal(cents(agi - dollars(29_039)), "0.19778"));
  }
  if (agi <= dollars(13_779)) return dollars(12_280);
  if (agi > dollars(75_869)) return ZERO;
  return floor(dollars(12_280) - scaleDecimal(cents(agi - dollars(13_779)), "0.19778"));
}

/**
 * FIN-01-TAX-012 provisional Standard W-2 Estimation Profile V2.0 rules for
 * jurisdictions established by effective 2026 law and official guidance.
 * Non-authorizing: does not bind evidence, attest review, or activate runtime.
 */
export function estimateExtendedStandardW2StateIncomeTax2026(
  stateCode: StateOrDistrictCode,
  input: TaxEngine2026Input,
  profile: StandardW2ProfileInput,
  federal: FederalIncomePair,
): StandardW2EstimatedStateIncomeTax2026 | null {
  const status = input.filingStatus;

  switch (stateCode) {
    case "MN": {
      const wages = sum(input.earners.map((earner) => earner.annualW2WagesCents));
      const fullStd = dollars(byStatus(status, { single: 15_300, marriedFilingJointly: 30_600, marriedFilingSeparately: 15_300, headOfHousehold: 23_000 }));
      // Minn. Stat. §290.0123 Subd. 3 (2026 M1 Line 4 dependent worksheet): greater of $1,300 or earned income + $350, capped at basic standard deduction.
      const baseStd = profile.taxpayerCanBeClaimedAsDependent
        ? cents(Math.min(fullStd, Math.max(dollars(1_300), valueOrThrow(addCents(wages, dollars(350))))))
        : fullStd;
      const stdT1 = status === "marriedFilingSeparately" ? dollars(122_200) : dollars(244_400);
      const stdT2 = status === "marriedFilingSeparately" ? dollars(168_900) : dollars(337_800);
      let stdReduction = ZERO;
      if (federal.agi > stdT1) {
        const tier1 = scaleDecimal(cents(Math.min(federal.agi, stdT2) - stdT1), "0.0300");
        const tier2 = federal.agi > stdT2 ? scaleDecimal(cents(federal.agi - stdT2), "0.1000") : ZERO;
        const maxReduction = scaleDecimal(baseStd, "0.8000");
        stdReduction = cents(Math.min(maxReduction, valueOrThrow(addCents(tier1, tier2))));
      }
      const stdDed = floor(baseStd - stdReduction);

      const baseDep = profile.taxpayerCanBeClaimedAsDependent ? ZERO : dollars(5_300 * profile.qualifyingDependentCount);
      const depStart = dollars(byStatus(status, { single: 244_500, marriedFilingJointly: 366_700, marriedFilingSeparately: 183_350, headOfHousehold: 305_600 }));
      const depStep = status === "marriedFilingSeparately" ? dollars(1_250) : dollars(2_500);
      const depMaxExcess = status === "marriedFilingSeparately" ? dollars(61_250) : dollars(122_500);
      let depExemption = baseDep;
      if (baseDep > 0 && federal.agi > depStart) {
        const excess = federal.agi - depStart;
        if (excess > depMaxExcess) {
          depExemption = ZERO;
        } else {
          const steps = Math.ceil(excess / depStep);
          const retainPct = Math.max(0, 100 - steps * 2);
          depExemption = scaleDecimal(baseDep, (retainPct / 100).toFixed(2));
        }
      }
      const taxable = floor(federal.agi - stdDed - depExemption);
      const gross = evalMarginal(taxable, MN_SCHEDULES[status]);
      return beforeCredit(
        "MN",
        federal,
        taxable,
        gross,
        "Minnesota's 2026 Form M1 standard deduction, high-income deduction limitation, dependent exemption phaseout, and published marginal schedules are supported under the ordinary no-modification W-2 boundary. Minnesota Child and Working Family Credit and other credits require separate eligibility facts, so statewide tax before credits is shown.",
        ["MN-2026-childWorkingFamilyAndOtherCredits"],
      );
    }

    case "RI": {
      const baseStd = dollars(byStatus(status, { single: 11_200, marriedFilingJointly: 22_400, marriedFilingSeparately: 11_200, headOfHousehold: 16_800 }));
      const baseEx = dollars(5_250 * taxpayerSpouseDependentCount(status, profile));
      const baseCombined = valueOrThrow(addCents(baseStd, baseEx));
      let combined = baseCombined;
      if (federal.agi > dollars(261_000)) {
        const steps = Math.ceil((federal.agi - dollars(261_000)) / dollars(7_450));
        const retainPct = Math.max(0, 100 - steps * 20);
        combined = scaleDecimal(baseCombined, (retainPct / 100).toFixed(2));
      }
      const taxable = floor(federal.agi - combined);
      const gross = evalMarginal(taxable, RI_SCHEDULE);
      return beforeCredit(
        "RI",
        federal,
        taxable,
        gross,
        "Rhode Island's 2026 RI-1040 standard deduction, $5,250 personal/dependent exemptions, $261,000-$290,800 phaseout, and Tax Computation Worksheet schedules are supported under the ordinary no-Schedule-M W-2 boundary. Rhode Island credits, health-insurance mandate shared responsibility, and separate TDI payroll contributions remain outside this calculation.",
        ["RI-2026-creditsAndHealthMandate"],
      );
    }

    case "UT": {
      const federalRuleset = getTakeHomePayRuleset(input.taxYear);
      if (!federalRuleset) throw new Error(`No federal W-2 ruleset exists for ${input.taxYear}.`);
      const fedStd = federalRuleset.standardDeductionByStatus[status];
      const utahExemptThreshold = valueOrThrow(addCents(fedStd, dollars(2_167 * profile.qualifyingDependentCount)));
      const taxable = federal.agi;
      const gross = taxable <= utahExemptThreshold ? ZERO : scaleDecimal(taxable, "0.0445");
      return beforeCredit(
        "UT",
        federal,
        taxable,
        gross,
        "Utah's 2026 4.45% statutory flat rate (Utah Code §59-10-104, SB 60) and §59-10-104.1 low-income exemption threshold are supported under the ordinary no-TC-40A-modification boundary. Utah's §59-10-1018 Taxpayer Tax Credit (pending final 2026 CPI-indexed phaseout confirmation) and other TC-40A credits are not deducted, so statewide tax before credits is shown.",
        ["UT-2026-taxpayerTaxCreditAndOtherCredits"],
      );
    }

    case "ND": {
      const taxable = federal.taxable;
      const gross = evalMarginal(taxable, ND_SCHEDULES[status]);
      return beforeCredit(
        "ND",
        federal,
        taxable,
        gross,
        "North Dakota Form ND-1 begins with federal taxable income (incorporating 2026 federal standard deductions) and applies the published 2026 0%/1.95%/2.50% rate schedules. North Dakota credits remain outside this profile, so statewide tax before credits is shown.",
        ["ND-2026-creditEligibilityAndAmount"],
      );
    }

    case "MA": {
      const maAgi = sum(input.earners.map((earner) => earner.annualW2WagesCents));
      const ficaDeduction = sum(
        input.earners.map((earner) => {
          const ss = scaleDecimal(cents(Math.min(earner.annualW2WagesCents, dollars(184_500))), "0.0620");
          const medicare = scaleDecimal(earner.annualW2WagesCents, "0.0145");
          return cents(Math.min(dollars(2_000), valueOrThrow(addCents(ss, medicare))));
        }),
      );
      const personalEx = dollars(byStatus(status, { single: 4_400, marriedFilingJointly: 8_800, marriedFilingSeparately: 4_400, headOfHousehold: 6_800 }));
      const depEx = dollars(1_000 * profile.qualifyingDependentCount);
      const taxable = floor(maAgi - ficaDeduction - personalEx - depEx);
      const ntsEligible =
        status !== "marriedFilingSeparately" &&
        maAgi <=
          dollars(
            status === "single"
              ? 8_000
              : status === "headOfHousehold"
                ? 14_400 + 1_000 * profile.qualifyingDependentCount
                : 16_400 + 1_000 * profile.qualifyingDependentCount,
          );
      const regularTax = ntsEligible ? ZERO : scaleDecimal(taxable, "0.0500");
      const surtax = !ntsEligible && taxable > dollars(1_107_750) ? scaleDecimal(cents(taxable - dollars(1_107_750)), "0.0400") : ZERO;
      const gross = valueOrThrow(addCents(regularTax, surtax));
      return beforeCredit(
        "MA",
        federal,
        taxable,
        gross,
        "Massachusetts Form 1 per-earner FICA/Medicare deduction (capped at $2,000 per earner), personal/dependent exemptions, No Tax Status thresholds, 5% regular rate, and 4% Fair Share Surtax above $1,107,750 are supported for ordinary W-2 wages. Limited Income Credit, Child and Family Tax Credit, MA EITC, rent deduction, and separate MA PFML payroll contributions remain outside this calculation.",
        ["MA-2026-limitedIncomeChildFamilyAndOtherCredits"],
      );
    }

    case "ME": {
      const wages = sum(input.earners.map((earner) => earner.annualW2WagesCents));
      const fullStd = dollars(byStatus(status, { single: 15_700, marriedFilingJointly: 31_400, marriedFilingSeparately: 15_700, headOfHousehold: 23_550 }));
      // Maine conforms to 2026 IRC §63(c)(5) (Rev. Proc. 2025-32) dependent standard deduction: greater of $1,350 or earned income + $450, capped at basic standard deduction.
      const baseStd = profile.taxpayerCanBeClaimedAsDependent
        ? cents(Math.min(fullStd, Math.max(dollars(1_350), valueOrThrow(addCents(wages, dollars(450))))))
        : fullStd;
      const stdStart = dollars(byStatus(status, { single: 102_250, marriedFilingJointly: 204_550, marriedFilingSeparately: 102_250, headOfHousehold: 153_400 }));
      const stdSpan = dollars(byStatus(status, { single: 75_000, marriedFilingJointly: 150_000, marriedFilingSeparately: 75_000, headOfHousehold: 112_500 }));
      const stdDed = floor(baseStd - ratioReduceCents(baseStd, federal.agi - stdStart, stdSpan));

      const exCount = (profile.taxpayerCanBeClaimedAsDependent ? 0 : 1) + (status === "marriedFilingJointly" ? 1 : 0);
      const baseEx = dollars(5_300 * exCount);
      const exStart = dollars(byStatus(status, { single: 341_000, marriedFilingJointly: 409_150, marriedFilingSeparately: 204_575, headOfHousehold: 375_050 }));
      const exSpan = status === "marriedFilingSeparately" ? dollars(62_500) : dollars(125_000);
      const personalEx = floor(baseEx - ratioReduceCents(baseEx, federal.agi - exStart, exSpan));

      const taxable = floor(federal.agi - stdDed - personalEx);
      const baseScheduleTax = evalMarginal(taxable, ME_SCHEDULES[status]);
      // Maine 2026 Individual Income Tax Rates Note (1) (Rev. May 20, 2026): 2% surcharge on taxable income over
      // $1,000,000 Single, $750,000 MFS, or $1,500,000 MFJ/HOH for tax years beginning on or after Jan 1, 2026.
      const surchargeThreshold = dollars(
        byStatus(status, {
          single: 1_000_000,
          marriedFilingSeparately: 750_000,
          marriedFilingJointly: 1_500_000,
          headOfHousehold: 1_500_000,
        }),
      );
      const surcharge = taxable > surchargeThreshold ? scaleDecimal(cents(taxable - surchargeThreshold), "0.0200") : ZERO;
      const gross = valueOrThrow(addCents(baseScheduleTax, surcharge));
      return beforeCredit(
        "ME",
        federal,
        taxable,
        gross,
        "Maine's 2026 Form 1040ME standard deduction, $5,300 personal exemptions, statutory phaseouts (36 M.R.S. §5126-A(2)), 5.80%/6.75%/7.15% rate schedules, and 2026 2% high-income surcharge ($1,000,000 Single / $750,000 MFS / $1,500,000 MFJ & HOH) are supported under the ordinary no-modification boundary. Maine's Dependent Exemption Tax Credit and other household credits remain separate, so statewide tax before credits is shown.",
        ["ME-2026-dependentExemptionAndHouseholdCredits"],
      );
    }

    case "NE": {
      const stdDed = dollars(byStatus(status, { single: 8_850, marriedFilingJointly: 17_700, marriedFilingSeparately: 8_850, headOfHousehold: 12_950 }));
      const taxable = floor(federal.agi - stdDed);
      const gross = evalMarginal(taxable, NE_SCHEDULES[status]);
      return beforeCredit(
        "NE",
        federal,
        taxable,
        gross,
        "Nebraska's 2026 Form 1040N standard deductions and published 2.46%/3.51%/4.55% Tax Calculation Schedules are supported under the ordinary no-Schedule-I boundary. Nebraska's $176 personal exemption credit and other state credits remain separate, so statewide tax before credits is shown.",
        ["NE-2026-personalExemptionAndOtherCredits"],
      );
    }

    case "OK": {
      const stdDed = dollars(byStatus(status, { single: 6_350, marriedFilingJointly: 12_700, marriedFilingSeparately: 6_350, headOfHousehold: 9_350 }));
      const exemptions = dollars(1_000 * taxpayerSpouseDependentCount(status, profile));
      const taxable = floor(federal.agi - stdDed - exemptions);
      const schedule = status === "marriedFilingJointly" || status === "headOfHousehold" ? OK_JOINT_SCHEDULE : OK_SINGLE_SCHEDULE;
      const gross = evalMarginal(taxable, schedule);
      return beforeCredit(
        "OK",
        federal,
        taxable,
        gross,
        "Oklahoma's 2026 Form 511 standard deductions, $1,000 personal/dependent exemptions, and HB 2764 rate schedules (0%/2.5%/3.5%/4.5%) are supported under the ordinary no-modification boundary. Oklahoma state credits remain outside this profile, so statewide tax before credits is shown.",
        ["OK-2026-creditEligibilityAndAmount"],
      );
    }

    case "WI": {
      const wages = sum(input.earners.map((earner) => earner.annualW2WagesCents));
      const fullStd = wisconsinStandardDeductionCents(status, federal.agi);
      // Wisconsin Form 1 Standard Deduction Worksheet for Dependents (IRC §63(c)(5) / Rev. Proc. 2025-32): lesser of sliding-scale standard deduction or greater of $1,350 / earned income + $450.
      const stdDed = profile.taxpayerCanBeClaimedAsDependent
        ? cents(Math.min(fullStd, Math.max(dollars(1_350), valueOrThrow(addCents(wages, dollars(450))))))
        : fullStd;
      const exemptions = dollars(700 * taxpayerSpouseDependentCount(status, profile));
      const taxable = floor(federal.agi - stdDed - exemptions);
      const schedule =
        status === "marriedFilingJointly"
          ? WI_MFJ_SCHEDULE
          : status === "marriedFilingSeparately"
            ? WI_MFS_SCHEDULE
            : WI_SINGLE_SCHEDULE;
      const gross = evalMarginal(taxable, schedule);
      return beforeCredit(
        "WI",
        federal,
        taxable,
        gross,
        "Wisconsin's 2026 Form 1 sliding-scale standard deduction formulas, $700 personal/dependent exemptions, and 3.50%/4.40%/5.30%/7.65% schedules are supported under the ordinary no-modification boundary. Wisconsin Married Couple Credit, EITC, school property tax credit, and other credits remain separate, so statewide tax before credits is shown.",
        ["WI-2026-marriedCoupleEitcAndOtherCredits"],
      );
    }

    case "VA": {
      const stdDed = status === "marriedFilingJointly" ? dollars(17_500) : dollars(8_750);
      const exemptions = dollars(930 * (1 + (status === "marriedFilingJointly" ? 1 : 0) + profile.qualifyingDependentCount));
      const taxable = floor(federal.agi - stdDed - exemptions);
      const gross = evalMarginal(taxable, VA_SCHEDULE);
      return beforeCredit(
        "VA",
        federal,
        taxable,
        gross,
        "Virginia's 2026 Form 760 standard deductions ($8,750/$17,500), $930 personal/dependent exemptions, and statutory 2%/3%/5%/5.75% brackets (Va. Code §58.1-320) are supported under the ordinary no-Schedule-ADJ boundary. Virginia Spouse Tax Adjustment, low-income/EITC credits, and Schedule CR credits remain separate, so statewide tax before credits is shown.",
        ["VA-2026-spouseTaxAdjustmentLowIncomeAndOtherCredits"],
      );
    }

    case "SC": {
      if (profile.qualifyingDependentCount > 0) {
        return unavailable(
          "SC",
          "South Carolina Act 110 preserved statutory dependent and under-age-6 dependent exemptions (S.C. Code §§12-6-1140(13), 12-6-1160). SCDOR publishes the annual C-CPI-U dependent exemption on December 15, and an under-age-6 dependent count is also required, so dependent-household tax cannot be safely estimated without substituting withholding or fabricating an unpublished exemption.",
          ["SC-2026-publishedDependentExemption", "SC-2026-dependentUnderSixCount"],
        );
      }
      const baseSciad = dollars(byStatus(status, { single: 15_000, marriedFilingJointly: 30_000, marriedFilingSeparately: 15_000, headOfHousehold: 22_500 }));
      const scStart = dollars(byStatus(status, { single: 40_000, marriedFilingJointly: 80_000, marriedFilingSeparately: 40_000, headOfHousehold: 60_000 }));
      const scSpan = dollars(byStatus(status, { single: 55_000, marriedFilingJointly: 110_000, marriedFilingSeparately: 55_000, headOfHousehold: 82_500 }));
      const sciad = floor(baseSciad - ratioReduceCents(baseSciad, federal.agi - scStart, scSpan));
      const taxable = floor(federal.agi - sciad);
      const gross = evalMarginal(taxable, SC_SCHEDULE);
      return beforeCredit(
        "SC",
        federal,
        taxable,
        gross,
        "South Carolina Act 110 (H. 4216) 2026 SCIAD phaseout and 1.99%/5.21% brackets are supported for ordinary no-dependent W-2 households. South Carolina credits (including the capped state EITC) remain separate, so statewide tax before credits is shown.",
        ["SC-2026-creditEligibilityAndAmount"],
      );
    }

    case "OH": {
      const count = taxpayerSpouseDependentCount(status, profile);
      const perEx =
        federal.agi <= dollars(40_000)
          ? 2_400
          : federal.agi <= dollars(80_000)
            ? 2_150
            : federal.agi < dollars(750_000)
              ? 1_900
              : 0;
      const taxable = floor(federal.agi - dollars(perEx * count));
      const gross =
        taxable <= dollars(26_050)
          ? ZERO
          : valueOrThrow(addCents(dollars(332), scaleDecimal(cents(taxable - dollars(26_050)), "0.0275")));
      return beforeCredit(
        "OH",
        federal,
        taxable,
        gross,
        "Ohio's 2026 IT-1040 MAGI-tiered personal/dependent exemptions and controlling HB 96 rate schedule (0% through $26,050; $332.00 + 2.75% above) are supported under the ordinary no-Schedule-of-Adjustments boundary. Ohio's $20 personal exemption credit, Joint Filing Credit, other credits, and municipal/school-district taxes remain separate.",
        ["OH-2026-jointFilingExemptionAndOtherCredits"],
      );
    }

    case "WV": {
      const exemptions = profile.taxpayerCanBeClaimedAsDependent
        ? dollars(500)
        : dollars(2_000 * (1 + (status === "marriedFilingJointly" ? 1 : 0) + profile.qualifyingDependentCount));
      const taxable = floor(federal.agi - exemptions);
      const schedule = status === "marriedFilingSeparately" ? WV_MFS_SCHEDULE : WV_STANDARD_SCHEDULE;
      const gross = evalMarginal(taxable, schedule);
      return beforeCredit(
        "WV",
        federal,
        taxable,
        gross,
        "West Virginia's 2026 IT-140 $2,000 personal/dependent exemptions ($500 for dependent filers) and SB 392 5%-reduced rate schedules (2.11%-4.58%) are supported under the ordinary no-Schedule-M boundary. West Virginia's Family Tax Credit and other credits remain separate, so statewide tax before credits is shown.",
        ["WV-2026-familyTaxCreditAndOtherCredits"],
      );
    }

    case "MT": {
      const taxable = federal.taxable;
      const gross = evalMarginal(taxable, MT_SCHEDULES[status]);
      return beforeCredit(
        "MT",
        federal,
        taxable,
        gross,
        "Montana's 2026 HB 337 federal-taxable-income base and 4.70%/5.65% brackets are supported under the ordinary no-modification W-2 boundary. Montana's 20% EITC and other state credits remain separate, so statewide tax before credits is shown.",
        ["MT-2026-eitcAndOtherCredits"],
      );
    }

    case "DE": {
      const stdDed = status === "marriedFilingJointly" ? dollars(6_500) : dollars(3_250);
      const taxable = floor(federal.agi - stdDed);
      const gross = evalMarginal(taxable, DE_SCHEDULE);
      return beforeCredit(
        "DE",
        federal,
        taxable,
        gross,
        "Delaware's PIT-RES statutory standard deductions ($3,250/$6,500) and 0%-6.60% brackets are supported under the ordinary no-modification W-2 boundary. Delaware's $110 personal credit, other credits, and separate Wilmington city wage tax remain outside this calculation.",
        ["DE-2026-personalCreditAndOtherCredits"],
      );
    }

    case "DC": {
      const stdDed = dollars(byStatus(status, { single: 15_000, marriedFilingJointly: 30_000, marriedFilingSeparately: 15_000, headOfHousehold: 22_500 }));
      const taxable = floor(federal.agi - stdDed);
      const gross = evalMarginal(taxable, DC_SCHEDULE);
      return beforeCredit(
        "DC",
        federal,
        taxable,
        gross,
        "District of Columbia's 2026 D-40 decoupled statutory standard deductions ($15,000/$22,500/$30,000 under D.C. Law 26-189) and 4.00%-10.75% brackets are supported under the ordinary no-modification W-2 boundary. DC EITC, Child Tax Credit, Schedule H, and other credits remain separate.",
        ["DC-2026-eitcChildAndOtherCredits"],
      );
    }

    case "NJ": {
      const threshold = status === "marriedFilingJointly" || status === "headOfHousehold" ? dollars(20_000) : dollars(10_000);
      const exemptions = dollars(1_000 + (status === "marriedFilingJointly" ? 1_000 : 0) + 1_500 * profile.qualifyingDependentCount);
      const taxable = floor(federal.agi - exemptions);
      const schedule = status === "marriedFilingJointly" || status === "headOfHousehold" ? NJ_SCHEDULE_B : NJ_SCHEDULE_A;
      const gross = federal.agi <= threshold ? ZERO : evalMarginal(taxable, schedule);
      return beforeCredit(
        "NJ",
        federal,
        taxable,
        gross,
        "New Jersey's NJ-1040 statutory filing thresholds ($10,000/$20,000), personal/dependent exemptions ($1,000/$1,500), and Schedule A/B brackets (1.40%-10.75%) are supported under the ordinary W-2 boundary. New Jersey property-tax deduction, Child Tax Credit, EITC, other credits, and separate SDI/FLI payroll contributions remain outside this calculation.",
        ["NJ-2026-propertyTaxDeductionChildEitcAndOtherCredits"],
      );
    }

    case "NM": {
      const count = taxpayerSpouseDependentCount(status, profile);
      const lmiStart = dollars(byStatus(status, { single: 20_000, marriedFilingJointly: 30_000, marriedFilingSeparately: 15_000, headOfHousehold: 30_000 }));
      const lmiRate = byStatus(status, { single: "0.1500", marriedFilingJointly: "0.1000", marriedFilingSeparately: "0.2000", headOfHousehold: "0.1000" });
      const perEx =
        federal.agi <= lmiStart
          ? dollars(2_500)
          : floor(dollars(2_500) - scaleDecimal(cents(federal.agi - lmiStart), lmiRate));
      const lmiTotal = cents(perEx * count);
      const taxable = floor(federal.taxable - lmiTotal);
      const schedule =
        status === "marriedFilingJointly" || status === "headOfHousehold"
          ? NM_JOINT_SCHEDULE
          : status === "marriedFilingSeparately"
            ? NM_MFS_SCHEDULE
            : NM_SINGLE_SCHEDULE;
      const gross = evalMarginal(taxable, schedule);
      return beforeCredit(
        "NM",
        federal,
        taxable,
        gross,
        "New Mexico's 2026 Form PIT-1 federal-taxable-income base, Low- and Middle-Income Tax Exemption worksheet, and HB 252 rate schedules (1.50%-5.90%) are supported under the ordinary no-PIT-ADJ boundary. New Mexico Child Tax Credit, Working Families Tax Credit, and other credits remain separate.",
        ["NM-2026-childWorkingFamiliesAndOtherCredits"],
      );
    }

    case "VT": {
      const stdDed = dollars(byStatus(status, { single: 7_850, marriedFilingJointly: 15_700, marriedFilingSeparately: 7_850, headOfHousehold: 11_450 }));
      const exemptions = dollars(5_400 * taxpayerSpouseDependentCount(status, profile));
      const taxable = floor(federal.agi - stdDed - exemptions);
      const scheduleTax = evalMarginal(taxable, VT_SCHEDULES[status]);
      const minTaxFloor = federal.agi > dollars(150_000) ? scaleDecimal(federal.agi, "0.0300") : ZERO;
      const gross = cents(Math.max(scheduleTax, minTaxFloor));
      return beforeCredit(
        "VT",
        federal,
        taxable,
        gross,
        "Vermont's 2026 Form IN-111 standard deductions ($7,850/$11,450/$15,700), $5,400 personal/dependent exemptions, 3.35%-8.75% rate schedules, and statutory 3% minimum tax floor above $150,000 federal AGI are supported under the ordinary no-modification boundary. Vermont Child Tax Credit, EITC, and other credits remain separate.",
        ["VT-2026-childEitcAndOtherCredits"],
      );
    }

    case "HI": {
      const stdDed = dollars(byStatus(status, { single: 8_000, marriedFilingJointly: 16_000, marriedFilingSeparately: 8_000, headOfHousehold: 12_000 }));
      const exemptions = dollars(1_144 * taxpayerSpouseDependentCount(status, profile));
      const taxable = floor(federal.agi - stdDed - exemptions);
      const brackets =
        status === "marriedFilingJointly"
          ? HI_MFJ_BRACKETS
          : status === "headOfHousehold"
            ? HI_HOH_BRACKETS
            : HI_SINGLE_BRACKETS;
      const gross = evalProgressive(taxable, brackets);
      return beforeCredit(
        "HI",
        federal,
        taxable,
        gross,
        "Hawaii's 2026 Form N-11 Act 46 standard deductions ($8,000/$12,000/$16,000), $1,144 personal/dependent exemptions, and 12-bracket schedules (1.40%-11.00%) are supported under the ordinary no-modification boundary. Hawaii refundable food/excise and other credits remain separate, so statewide tax before credits is shown.",
        ["HI-2026-foodExciseAndOtherCredits"],
      );
    }

    case "AR": {
      const stdDed = status === "marriedFilingJointly" ? dollars(4_940) : dollars(2_470);
      const taxable = floor(federal.agi - stdDed);
      let gross: MoneyCents;
      if (taxable <= dollars(94_700)) {
        gross = evalMarginal(taxable, AR_LOW_SCHEDULE);
      } else {
        const highBase = valueOrThrow(addCents(dollars(94), scaleDecimal(cents(taxable - dollars(4_700)), "0.0370")));
        let bracketAdjustment = ZERO;
        if (taxable <= dollars(97_600)) {
          const wholeDollars = Math.ceil(taxable / 100);
          const stepIndex = Math.max(0, Math.floor((wholeDollars - 94_701) / 100));
          bracketAdjustment = dollars(Math.max(0, 290 - stepIndex * 10));
        }
        gross = floor(highBase - bracketAdjustment);
      }
      return beforeCredit(
        "AR",
        federal,
        taxable,
        gross,
        "Arkansas's 2026 Form AR1000F standard deductions ($2,470/$4,940), 3.70% reduced rate schedules, and $94,701-$97,600 bracket-adjustment phaseout are supported under the ordinary no-modification W-2 boundary. Arkansas's $29 personal tax credit and other credits remain separate, so statewide tax before credits is shown.",
        ["AR-2026-personalTaxCreditAndOtherCredits"],
      );
    }

    case "AL": {
      const stdDed = alabamaStandardDeductionCents(status, federal.agi);
      const personalEx = status === "marriedFilingJointly" || status === "headOfHousehold" ? dollars(3_000) : dollars(1_500);
      const perDep = federal.agi <= dollars(50_000) ? 1_000 : federal.agi <= dollars(100_000) ? 500 : 300;
      const depEx = dollars(perDep * profile.qualifyingDependentCount);
      const federalTaxDed = estimateOrdinaryFederalIncomeTax2026Cents(input, federal, profile);
      const taxable = floor(federal.agi - stdDed - personalEx - depEx - federalTaxDed);
      const gross = evalMarginal(taxable, status === "marriedFilingJointly" ? AL_MFJ_SCHEDULE : AL_SINGLE_SCHEDULE);
      return beforeCredit(
        "AL",
        federal,
        taxable,
        gross,
        "Alabama's Form 40 sliding-scale standard deduction chart (Code of Ala. §40-18-15), personal exemptions ($1,500/$3,000, §40-18-19), AGI-tiered dependent exemptions ($1,000/$500/$300), 100% federal income tax liability deduction (§40-18-15(c)), and statutory 2%/4%/5% brackets (§40-18-5) are supported under the ordinary W-2 boundary. Alabama state credits and municipal occupational taxes remain separate.",
        ["AL-2026-creditEligibilityAndAmount"],
      );
    }

    case "CT": {
      const { taxable, tax } = connecticutTaxCalculationSchedule2026(status, federal.agi);
      return beforeCredit(
        "CT",
        federal,
        taxable,
        tax,
        "Connecticut's 2026 Form CT-1040ES Tax Calculation Schedule (Rev. 01/26) Tables A (Personal Exemptions), B (2.00%-6.99% Initial Tax), C (2% Phase-Out Add-Back), D (Tax Recapture), and E (Personal Tax Credits) are supported under the ordinary no-Schedule-1-modification boundary. Connecticut Property Tax Credit, CT EITC, and Schedule CT-IT credits remain separate.",
        ["CT-2026-propertyTaxEitcAndScheduleCtItCredits"],
      );
    }

    case "LA": {
      // Controlling 2026 annual standard deductions per LDR RIB 26-019 (Sept 28, 2026; La. R.S. 47:294(B), 2.7% CPI-U):
      // $12,838 Single/MFS and $25,676 MFJ/HOH (distinct from preliminary withholding RIB 26-005's $12,875/$25,750).
      const stdDed =
        status === "marriedFilingJointly" || status === "headOfHousehold" ? dollars(25_676) : dollars(12_838);
      const taxable = floor(federal.agi - stdDed);
      const gross = scaleDecimal(taxable, "0.0300");
      return beforeCredit(
        "LA",
        federal,
        taxable,
        gross,
        "Louisiana's 2026 Act 11 3.00% flat rate (La. R.S. 47:32) and controlling annual CPI-U standard deductions ($12,838 Single/MFS; $25,676 MFJ/HOH per LDR RIB 26-019 under La. R.S. 47:294(B)) are supported under the ordinary no-modification W-2 boundary. Louisiana EITC and other state credits remain separate, so statewide tax before credits is shown.",
        ["LA-2026-creditEligibilityAndAmount"],
      );
    }

    case "MD": {
      // Maryland Tax-General §10-217 2026 inflation-adjusted flat standard deductions ($3,400 Single/MFS/Dependent; $6,850 MFJ/HOH).
      const stdDed =
        status === "marriedFilingJointly" || status === "headOfHousehold" ? dollars(6_850) : dollars(3_400);
      const jointTier = status === "marriedFilingJointly" || status === "headOfHousehold";
      const perEx = jointTier
        ? federal.agi <= dollars(150_000)
          ? 3_200
          : federal.agi <= dollars(175_000)
            ? 1_600
            : federal.agi <= dollars(200_000)
              ? 800
              : 0
        : federal.agi <= dollars(100_000)
          ? 3_200
          : federal.agi <= dollars(125_000)
            ? 1_600
            : federal.agi <= dollars(150_000)
              ? 800
              : 0;
      const exemptions = dollars(perEx * taxpayerSpouseDependentCount(status, profile));
      const taxable = floor(federal.agi - stdDed - exemptions);
      const gross = evalMarginal(taxable, jointTier ? MD_SCHEDULE_II : MD_SCHEDULE_I);
      return beforeCredit(
        "MD",
        federal,
        taxable,
        gross,
        "Maryland's 2026 Form 502 inflation-adjusted flat standard deductions ($3,400/$6,850 under Tax-General §10-217), AGI-tiered personal/dependent exemptions ($3,200/$1,600/$800/$0), and Schedule I/II brackets (2.00%-6.50%) are supported under the ordinary W-2 boundary. Maryland EITC, Child Tax Credit, Poverty Level Credit, and mandatory county/Baltimore City local income taxes remain separate.",
        ["MD-2026-creditEligibilityAndLocalCountyTax"],
      );
    }

    case "MO": {
      const federalTax = estimateOrdinaryFederalIncomeTax2026Cents(input, federal, profile);
      const fedPct =
        federal.agi <= dollars(25_000)
          ? "0.3500"
          : federal.agi <= dollars(50_000)
            ? "0.2500"
            : federal.agi <= dollars(100_000)
              ? "0.1500"
              : federal.agi <= dollars(125_000)
                ? "0.0500"
                : "0.0000";
      const fedCap = status === "marriedFilingJointly" ? dollars(10_000) : dollars(5_000);
      const fedDed = fedPct === "0.0000" ? ZERO : cents(Math.min(fedCap, scaleDecimal(federalTax, fedPct)));
      const combinedTaxable = floor(federal.taxable - fedDed);
      let gross: MoneyCents;
      if (status === "marriedFilingJointly" && input.earners.length === 2) {
        const w1 = input.earners[0].annualW2WagesCents;
        const w2 = input.earners[1].annualW2WagesCents;
        const totalW = w1 + w2;
        if (totalW > 0 && w1 > 0 && w2 > 0) {
          const t1 = ratioReduceCents(combinedTaxable, w1, totalW);
          const t2 = floor(combinedTaxable - t1);
          gross = valueOrThrow(addCents(evalMarginal(t1, MO_SCHEDULE), evalMarginal(t2, MO_SCHEDULE)));
        } else {
          gross = evalMarginal(combinedTaxable, MO_SCHEDULE);
        }
      } else {
        gross = evalMarginal(combinedTaxable, MO_SCHEDULE);
      }
      return beforeCredit(
        "MO",
        federal,
        combinedTaxable,
        gross,
        "Missouri's 2026 Form MO-1040 federal standard deduction conformity, RSMo §143.171 AGI-tiered federal income tax deduction (35%/25%/15%/5%/0% capped at $5,000/$10,000), combined-return proportional spousal income split, and 0%-4.70% brackets are supported under the ordinary W-2 boundary. Missouri state credits and Kansas City/St. Louis local earnings taxes remain separate.",
        ["MO-2026-creditEligibilityAndLocalEarningsTax"],
      );
    }

    case "NY": {
      const stdDed =
        profile.taxpayerCanBeClaimedAsDependent && status === "single"
          ? dollars(3_100)
          : dollars(byStatus(status, { single: 8_000, marriedFilingJointly: 16_050, marriedFilingSeparately: 8_000, headOfHousehold: 11_200 }));
      const depEx = dollars(1_000 * profile.qualifyingDependentCount);
      const taxable = floor(federal.agi - stdDed - depEx);
      const gross = newYorkSupplementalRecaptureCents(status, federal.agi, taxable);
      return beforeCredit(
        "NY",
        federal,
        taxable,
        gross,
        "New York's 2026 Form IT-201 standard deductions ($8,000/$11,200/$16,050; $3,100 dependent), $1,000 dependent exemptions, Chapter 59 (Laws of 2025) 3.90%-10.90% brackets, and NY Tax Law §601(d) $50,000-window Supplemental Tax Benefit Recapture are supported under the ordinary W-2 boundary. Empire State Child Credit, NY EITC, Household Credit, NYC/Yonkers local income taxes, and NY SDI/PFL remain separate.",
        ["NY-2026-childEitcHouseholdCreditsAndLocalNycYonkersTax"],
      );
    }

    case "OR": {
      const stdDed = dollars(byStatus(status, { single: 2_910, marriedFilingJointly: 5_820, marriedFilingSeparately: 2_910, headOfHousehold: 4_685 }));
      const federalTax = estimateOrdinaryFederalIncomeTax2026Cents(input, federal, profile);
      const fedSubCap = oregonFederalTaxSubtractionCapCents(status, federal.agi);
      const fedSub = cents(Math.min(federalTax, fedSubCap));
      const taxable = floor(federal.agi - stdDed - fedSub);
      const schedule = status === "marriedFilingJointly" || status === "headOfHousehold" ? OR_JOINT_SCHEDULE : OR_SINGLE_SCHEDULE;
      const gross = evalMarginal(taxable, schedule);
      return beforeCredit(
        "OR",
        federal,
        taxable,
        gross,
        "Oregon's 2026 Form OR-40 standard deductions ($2,910/$4,685/$5,820), ORS 316.695 federal tax subtraction (up to $8,750 / $4,375 MFS with AGI phaseout), and 4.75%-9.90% brackets are supported under the ordinary W-2 boundary. Oregon's $263 personal exemption credit, kicker/other credits, statewide transit tax, Paid Leave Oregon, and Metro/Multnomah local taxes remain separate.",
        ["OR-2026-personalExemptionCreditAndLocalTransitTaxes"],
      );
    }

    default:
      return null;
  }
}
