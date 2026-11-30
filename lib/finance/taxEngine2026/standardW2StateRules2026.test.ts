import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "./contracts";
import { estimateStandardW2StateIncomeTax2026 } from "./standardW2EstimationProfile2026";

const cents = (value: number): MoneyCents => value as MoneyCents;
const dollars = (value: number): MoneyCents => cents(value * 100);

const makeInput = (
  stateCode: StateOrDistrictCode,
  incomeDollars: number,
  filingStatus: FilingStatus = "single",
  splitJoint = false,
) => ({
  taxYear: 2026 as const,
  filingStatus,
  geography: { residenceStateCode: stateCode },
  earners: splitJoint
    ? [
        { id: "one", annualW2WagesCents: dollars(incomeDollars / 2) },
        { id: "two", annualW2WagesCents: dollars(incomeDollars / 2) },
      ]
    : [{ id: "one", annualW2WagesCents: dollars(incomeDollars) }],
  householdStateSpecificFacts: { [`${stateCode}-2026-residency`]: "FULL_YEAR_RESIDENT" },
});

const baseProfile = {
  qualifyingDependentCount: 0,
  qualifyingChildCount: 0,
  noUnsupportedPreTaxAdjustmentsConfirmed: true,
  taxpayerCanBeClaimedAsDependent: false,
} as const;

type GridExpectations = Readonly<{
  s25: number;
  s100: number;
  s180: number;
  s1m: number;
  m100: number;
  m360: number | null;
  h100: number | null;
  ms100: number;
}>;

const BENCHMARKS: Readonly<Record<string, GridExpectations>> = {
  MN: { s25: 51_895, s100: 527_661, s180: 1_129_695, s1m: 9_250_359, m100: 401_305, m360: 2_268_234, h100: 428_096, ms100: 540_653 },
  RI: { s25: 32_063, s100: 314_813, s180: 694_813, s1m: 5_676_753, m100: 251_625, m360: 1_843_153, h100: 272_625, ms100: 314_813 },
  UT: { s25: 111_250, s100: 445_000, s180: 801_000, s1m: 4_450_000, m100: 445_000, m360: 1_602_000, h100: 445_000, ms100: 445_000 },
  ND: { s25: 0, s100: 66_934, s180: 222_934, s1m: 2_225_359, m100: 0, m360: 490_373, h100: 18_428, ms100: 82_875 },
  MA: { s25: 93_438, s100: 468_000, s180: 868_000, s1m: 4_968_000, m100: 436_000, m360: 1_726_000, h100: 451_000, ms100: 468_000 },
  ME: { s25: 23_200, s100: 512_873, s180: 1_197_128, s1m: 7_098_023, m100: 339_363, m360: 2_394_198, h100: 441_238, ms100: 512_873 },
  NE: { s25: 52_350, s100: 384_646, s180: 748_646, s1m: 4_479_646, m100: 314_292, m360: 1_497_292, h100: 346_788, ms100: 384_646 },
  OK: { s25: 57_950, s100: 395_450, s180: 755_450, s1m: 4_445_450, m100: 340_900, m360: 1_501_900, h100: 355_975, ms100: 395_450 },
  WI: { s25: 38_240, s100: 442_752, s180: 889_936, s1m: 6_802_399, m100: 379_543, m360: 1_812_691, h100: 439_042, ms100: 486_051 },
  VA: { s25: 63_600, s100: 493_590, s180: 953_590, s1m: 5_668_590, m100: 437_930, m360: 1_922_235, h100: 488_243, ms100: 493_590 },
  SC: { s25: 19_900, s100: 424_400, s180: 841_200, s1m: 5_113_400, m100: 296_518, m360: null, h100: null, ms100: 424_400 },
  OH: { s25: 0, s100: 231_338, s180: 451_338, s1m: 2_711_563, m100: 226_113, m360: 930_663, h100: 226_113, ms100: 231_338 },
  WV: { s25: 57_630, s100: 369_090, s180: 735_490, s1m: 4_491_090, m100: 359_930, m360: 1_532_410, h100: 359_930, ms100: 408_965 },
  MT: { s25: 41_830, s100: 428_910, s180: 880_910, s1m: 5_513_910, m100: 318_660, m360: 1_761_820, h100: 360_865, ms100: 428_910 },
  DE: { s25: 83_200, s100: 536_900, s180: 1_064_900, s1m: 6_476_900, m100: 515_450, m360: 2_231_450, h100: 536_900, ms100: 536_900 },
  DC: { s25: 40_000, s100: 562_500, s180: 1_242_500, s1m: 9_006_250, m100: 435_000, m360: 2_705_000, h100: 498_750, ms100: 562_500 },
  NJ: { s25: 35_000, s100: 418_005, s180: 927_605, s1m: 7_448_405, m100: 263_950, m360: 1_857_100, h100: 261_188, ms100: 418_005 },
  NM: { s25: 13_530, s100: 356_910, s180: 748_910, s1m: 5_540_810, m100: 257_560, m360: 1_537_920, h100: 295_395, ms100: 370_560 },
  VT: { s25: 39_363, s100: 407_600, s180: 979_540, s1m: 8_051_538, m100: 246_225, m360: 1_984_788, h100: 292_150, ms100: 434_940 },
  HI: { s25: 36_808, s100: 579_626, s180: 1_201_382, s1m: 9_921_036, m100: 404_966, m360: 2_384_690, h100: 485_091, ms100: 579_626 },
  AR: { s25: 47_802, s100: 351_871, s180: 648_871, s1m: 3_682_871, m100: 317_732, m360: 1_305_732, h100: 351_871, ms100: 351_871 },
  AL: { s25: 94_050, s100: 410_150, s180: 716_330, s1m: 3_375_999, m100: 413_800, m360: 1_451_660, h100: 429_060, ms100: 410_150 },
  CT: { s25: 13_000, s100: 497_500, s180: 1_005_000, s1m: 6_985_000, m100: 392_000, m360: 2_010_000, h100: 454_000, ms100: 500_000 },
  LA: { s25: 36_486, s100: 261_486, s180: 501_486, s1m: 2_961_486, m100: 222_972, m360: 1_002_972, h100: 222_972, ms100: 261_486 },
  MD: { s25: 82_150, s100: 438_400, s180: 872_300, s1m: 5_817_250, m100: 406_813, m360: 1_812_863, h100: 406_813, ms100: 438_400 },
  MO: { s25: 22_472, s100: 366_982, s180: 752_267, s1m: 4_606_267, m100: 277_148, m360: 1_504_534, h100: 333_223, ms100: 366_982 },
  NY: { s25: 75_300, s100: 485_975, s180: 1_014_800, s1m: 6_795_200, m100: 420_080, m360: 2_261_299, h100: 449_258, ms100: 485_975 },
  OR: { s25: 153_600, s100: 741_075, s180: 1_577_541, s1m: 9_695_541, m100: 693_425, m360: 3_155_082, h100: 705_561, ms100: 779_356 },
};

describe("FIN-01-TAX-012 / FIN-01-TAX-013 — Extended 2026 Standard W-2 State Rules (28 jurisdictions -> 51/51 total)", () => {
  for (const [code, exp] of Object.entries(BENCHMARKS)) {
    const state = code as StateOrDistrictCode;
    it(`matches independent 2026 numerical benchmark grid for ${state} as bounded tax-before-credits`, () => {
      const s25 = estimateStandardW2StateIncomeTax2026(state, makeInput(state, 25_000), baseProfile);
      const s100 = estimateStandardW2StateIncomeTax2026(state, makeInput(state, 100_000), baseProfile);
      const s180 = estimateStandardW2StateIncomeTax2026(state, makeInput(state, 180_000), baseProfile);
      const s1m = estimateStandardW2StateIncomeTax2026(state, makeInput(state, 1_000_000), baseProfile);
      const m100 = estimateStandardW2StateIncomeTax2026(state, makeInput(state, 100_000, "marriedFilingJointly", true), baseProfile);
      const m360 = estimateStandardW2StateIncomeTax2026(
        state,
        makeInput(state, 360_000, "marriedFilingJointly", true),
        { ...baseProfile, qualifyingDependentCount: 2, qualifyingChildCount: 2 },
      );
      const h100 = estimateStandardW2StateIncomeTax2026(
        state,
        makeInput(state, 100_000, "headOfHousehold"),
        { ...baseProfile, qualifyingDependentCount: 1, qualifyingChildCount: 1 },
      );
      const ms100 = estimateStandardW2StateIncomeTax2026(state, makeInput(state, 100_000, "marriedFilingSeparately"), baseProfile);

      for (const res of [s25, s100, s180, s1m, m100, ms100]) {
        assert.equal(res.finalEstimatedAnnualLiabilityCalculable, false, `${state} must remain before-credit`);
        assert.equal(res.annualEstimatedStateIncomeTaxCents, null, `${state} must not claim final liability`);
        assert.ok(res.missingFactKeys.length > 0, `${state} must report unresolved credit/fact keys`);
      }

      assert.equal(s25.taxBeforeCreditsCents, exp.s25, `${state} Single $25k`);
      assert.equal(s100.taxBeforeCreditsCents, exp.s100, `${state} Single $100k`);
      assert.equal(s180.taxBeforeCreditsCents, exp.s180, `${state} Single $180k`);
      assert.equal(s1m.taxBeforeCreditsCents, exp.s1m, `${state} Single $1M`);
      assert.equal(m100.taxBeforeCreditsCents, exp.m100, `${state} MFJ $100k`);
      assert.equal(ms100.taxBeforeCreditsCents, exp.ms100, `${state} MFS $100k`);
      assert.equal(m360.taxBeforeCreditsCents, exp.m360, `${state} MFJ $360k (2 children)`);
      assert.equal(h100.taxBeforeCreditsCents, exp.h100, `${state} HOH $100k (1 child)`);
    });
  }

  it("enforces statutory boundaries: MN/ME/WI dependent-filer standard deduction closure, RI phaseout, UT §59-10-104.1, MA NTS & surtax", () => {
    // MN dependent filer (Minn. Stat. §290.0123 Subd. 3): $5k W-2 wages -> $5,350 std ded -> $0 taxable; $25k W-2 wages -> full $15,300 std ded
    const mnDepLow = estimateStandardW2StateIncomeTax2026("MN", makeInput("MN", 5_000), { ...baseProfile, taxpayerCanBeClaimedAsDependent: true });
    assert.equal(mnDepLow.taxableIncomeCents, 0);
    assert.equal(mnDepLow.taxBeforeCreditsCents, 0);
    const mnDep25k = estimateStandardW2StateIncomeTax2026("MN", makeInput("MN", 25_000), { ...baseProfile, taxpayerCanBeClaimedAsDependent: true });
    assert.equal(mnDep25k.taxableIncomeCents, dollars(9_700));
    assert.equal(mnDep25k.taxBeforeCreditsCents, 51_895);
    const mnHigh = estimateStandardW2StateIncomeTax2026("MN", makeInput("MN", 1_000_000), baseProfile);
    assert.equal(mnHigh.taxableIncomeCents, dollars(1_000_000 - 3_060));

    // RI phaseout: $261,000 keeps 100%, $290,801 reduces to 0%
    const riAtThreshold = estimateStandardW2StateIncomeTax2026("RI", makeInput("RI", 261_000), baseProfile);
    assert.equal(riAtThreshold.taxableIncomeCents, dollars(261_000 - 11_200 - 5_250));
    const riPhasedOut = estimateStandardW2StateIncomeTax2026("RI", makeInput("RI", 290_801), baseProfile);
    assert.equal(riPhasedOut.taxableIncomeCents, dollars(290_801));

    // UT §59-10-104.1 low-income exemption vs 4.45% above threshold
    assert.equal(estimateStandardW2StateIncomeTax2026("UT", makeInput("UT", 16_100), baseProfile).taxBeforeCreditsCents, 0);
    assert.equal(estimateStandardW2StateIncomeTax2026("UT", makeInput("UT", 16_101), baseProfile).taxBeforeCreditsCents, 71_649);

    // MA No Tax Status ($8,000 single), per-earner $2,000 FICA cap, and 4% Fair Share Surtax above $1,107,750
    assert.equal(estimateStandardW2StateIncomeTax2026("MA", makeInput("MA", 8_000), baseProfile).taxBeforeCreditsCents, 0);
    const maSurtax = estimateStandardW2StateIncomeTax2026("MA", makeInput("MA", 1_200_000), baseProfile);
    assert.equal(maSurtax.taxableIncomeCents, dollars(1_200_000 - 2_000 - 4_400));
    assert.equal(maSurtax.taxBeforeCreditsCents, 6_311_400);

    // ME dependent filer: IRC §63(c)(5) std ded ($15,700 at $25k wages) & $0 self personal exemption -> $9,300 taxable -> 5.8% = $539.40
    const meDep = estimateStandardW2StateIncomeTax2026("ME", makeInput("ME", 25_000), { ...baseProfile, taxpayerCanBeClaimedAsDependent: true });
    assert.equal(meDep.taxableIncomeCents, dollars(9_300));
    assert.equal(meDep.taxBeforeCreditsCents, 53_940);
    const meFullPhaseout = estimateStandardW2StateIncomeTax2026("ME", makeInput("ME", 466_000), baseProfile);
    assert.equal(meFullPhaseout.taxableIncomeCents, dollars(466_000));

    // ME 2026 2% Income Tax Surcharge (Rev. May 20, 2026 Note 1): >$1,000,000 Single, >$750,000 MFS, >$1,500,000 MFJ/HOH
    const meSingle1_2m = estimateStandardW2StateIncomeTax2026("ME", makeInput("ME", 1_200_000), baseProfile);
    // Base schedule on $1.2M: $4,117 + 7.15% * ($1,200,000 - $64,850) = $85,280.23; + 2% * $200,000 ($4,000) = $89,280.23
    assert.equal(meSingle1_2m.taxBeforeCreditsCents, 8_928_023);
    const meMfs800k = estimateStandardW2StateIncomeTax2026("ME", makeInput("ME", 800_000, "marriedFilingSeparately"), baseProfile);
    // Base schedule on $800k: $4,117 + 7.15% * ($800,000 - $64,850) = $56,680.23; + 2% * $50,000 ($1,000) = $57,680.23
    assert.equal(meMfs800k.taxBeforeCreditsCents, 5_768_023);
    const meMfj1_6m = estimateStandardW2StateIncomeTax2026("ME", makeInput("ME", 1_600_000, "marriedFilingJointly", true), baseProfile);
    // Base schedule on $1.6M: $8,237 + 7.15% * ($1,600,000 - $129,750) = $113,359.88; + 2% * $100,000 ($2,000) = $115,359.88
    assert.equal(meMfj1_6m.taxBeforeCreditsCents, 11_535_988);

    // WI dependent filer: $0 self exemption + sliding-scale std ded ($13,374 at $25k wages) -> $11,626 taxable -> 3.5% = $406.91
    const wiDep = estimateStandardW2StateIncomeTax2026("WI", makeInput("WI", 25_000), { ...baseProfile, taxpayerCanBeClaimedAsDependent: true });
    assert.equal(wiDep.taxBeforeCreditsCents, 40_690);
  });

  it("enforces statutory boundaries: WI sliding scale, SC SCIAD/dependent guard, OH $26,050 & $332, VT 3% floor, NJ threshold, AR transition", () => {
    // WI sliding scale complete phaseout above $136,453 single
    const wiZeroStd = estimateStandardW2StateIncomeTax2026("WI", makeInput("WI", 136_454), baseProfile);
    assert.equal(wiZeroStd.taxableIncomeCents, dollars(136_454 - 700));

    // SC SCIAD full at $40k ($15k), zero at $95k, and explicit guard when dependents > 0
    assert.equal(estimateStandardW2StateIncomeTax2026("SC", makeInput("SC", 40_000), baseProfile).taxableIncomeCents, dollars(25_000));
    assert.equal(estimateStandardW2StateIncomeTax2026("SC", makeInput("SC", 95_000), baseProfile).taxableIncomeCents, dollars(95_000));
    const scDep = estimateStandardW2StateIncomeTax2026("SC", makeInput("SC", 100_000), { ...baseProfile, qualifyingDependentCount: 1 });
    assert.equal(scDep.taxBeforeCreditsCents, null);
    assert.deepEqual(scDep.missingFactKeys, ["SC-2026-publishedDependentExemption", "SC-2026-dependentUnderSixCount"]);

    // OH controlling 2026 HB 96 schedule: 0% through $26,050; $332.00 + 2.75% above; $0 exemption at $750k+
    assert.equal(estimateStandardW2StateIncomeTax2026("OH", makeInput("OH", 28_450), baseProfile).taxBeforeCreditsCents, 0);
    assert.equal(estimateStandardW2StateIncomeTax2026("OH", makeInput("OH", 750_000), baseProfile).taxableIncomeCents, dollars(750_000));

    // VT 3% minimum tax floor > $150k AGI (e.g., MFJ $160k with 10 dependents lowers regular tax below $4,800 floor)
    const vtFloor = estimateStandardW2StateIncomeTax2026(
      "VT",
      makeInput("VT", 160_000, "marriedFilingJointly", true),
      { ...baseProfile, qualifyingDependentCount: 10, qualifyingChildCount: 10 },
    );
    assert.equal(vtFloor.taxBeforeCreditsCents, dollars(4_800));

    // NJ filing thresholds ($10,000 single, $20,000 MFJ)
    assert.equal(estimateStandardW2StateIncomeTax2026("NJ", makeInput("NJ", 10_000), baseProfile).taxBeforeCreditsCents, 0);
    assert.equal(estimateStandardW2StateIncomeTax2026("NJ", makeInput("NJ", 20_000, "marriedFilingJointly", true), baseProfile).taxBeforeCreditsCents, 0);

    // AR $94,701-$97,600 bracket-adjustment phaseout
    const arAtCliff = estimateStandardW2StateIncomeTax2026("AR", makeInput("AR", 97_170), baseProfile); // taxable = $94,700
    const arJustOver = estimateStandardW2StateIncomeTax2026("AR", makeInput("AR", 97_171), baseProfile); // taxable = $94,701 -> -$290 adj
    assert.equal(arAtCliff.taxableIncomeCents, dollars(94_700));
    assert.equal(arAtCliff.taxBeforeCreditsCents, 313_670);
    assert.equal(arJustOver.taxBeforeCreditsCents, 313_404);
  });

  it("verifies statutory boundaries for AL, CT, LA, MD, MO, NY, OR, GA low-income, and 51/51 nationwide provisional coverage", () => {
    // AL sliding-scale standard deduction: $25,999 gets $3,000; $26,000 steps to $2,975; $35,500+ floors at $2,500
    const alLow = estimateStandardW2StateIncomeTax2026("AL", makeInput("AL", 25_000), baseProfile);
    const alFloor = estimateStandardW2StateIncomeTax2026("AL", makeInput("AL", 40_000), baseProfile);
    assert.equal(alLow.taxableIncomeCents, dollars(25_000 - 3_000 - 1_500 - 890)); // fed tax at $25k = $890
    assert.equal(alFloor.taxableIncomeCents, dollars(40_000 - 2_500 - 1_500 - 2_620)); // fed tax at $40k = $2,620

    // CT Table A exemption ($15k <= $30k -> $0 > $44k) & Table E personal tax credit ($25k Single 35%)
    const ctZero = estimateStandardW2StateIncomeTax2026("CT", makeInput("CT", 15_000), baseProfile);
    assert.equal(ctZero.taxableIncomeCents, 0);
    assert.equal(ctZero.taxBeforeCreditsCents, 0);

    // LA controlling 2026 annual standard deduction per RIB 26-019 ($12,838 Single / $25,676 MFJ, not withholding $12,875 / $25,750)
    assert.equal(estimateStandardW2StateIncomeTax2026("LA", makeInput("LA", 12_838), baseProfile).taxBeforeCreditsCents, 0);
    assert.equal(estimateStandardW2StateIncomeTax2026("LA", makeInput("LA", 25_676, "marriedFilingJointly", true), baseProfile).taxBeforeCreditsCents, 0);

    // MD §10-217 flat standard deduction ($3,400/$6,850) & exemption step-down ($0 above $150k single)
    const mdHigh = estimateStandardW2StateIncomeTax2026("MD", makeInput("MD", 160_000), baseProfile);
    assert.equal(mdHigh.taxableIncomeCents, dollars(160_000 - 3_400));

    // MO MFJ 2-earner combined-return split reduces tax vs 1-earner MFJ at same household income
    const moSplit = estimateStandardW2StateIncomeTax2026("MO", makeInput("MO", 100_000, "marriedFilingJointly", true), baseProfile);
    const moOneEarner = estimateStandardW2StateIncomeTax2026("MO", makeInput("MO", 100_000, "marriedFilingJointly", false), baseProfile);
    assert.ok(moSplit.taxBeforeCreditsCents! < moOneEarner.taxBeforeCreditsCents!);

    // NY dependent $3,100 standard deduction & §601(d) full recapture at $180k (5.90% flat) and $1M (6.85% flat)
    const nyDep = estimateStandardW2StateIncomeTax2026("NY", makeInput("NY", 10_000), { ...baseProfile, taxpayerCanBeClaimedAsDependent: true });
    assert.equal(nyDep.taxableIncomeCents, dollars(6_900));
    assert.equal(nyDep.taxBeforeCreditsCents, 26_910); // 3.9% of $6,900
    assert.equal(estimateStandardW2StateIncomeTax2026("NY", makeInput("NY", 180_000), baseProfile).taxBeforeCreditsCents, 1_014_800);
    assert.equal(estimateStandardW2StateIncomeTax2026("NY", makeInput("NY", 1_000_000), baseProfile).taxBeforeCreditsCents, 6_795_200);

    // OR ORS 316.695 federal tax subtraction phaseout: $0 cap at $145k single, $8,750 cap below $125k
    const orPhasedOut = estimateStandardW2StateIncomeTax2026("OR", makeInput("OR", 145_000), baseProfile);
    assert.equal(orPhasedOut.taxableIncomeCents, dollars(145_000 - 2_910));

    // GA low-income (< $20k) now emits taxBeforeCreditsCents while keeping finalEstimatedAnnualLiabilityCalculable false
    const gaLow = estimateStandardW2StateIncomeTax2026("GA", makeInput("GA", 19_000), baseProfile);
    assert.equal(gaLow.finalEstimatedAnnualLiabilityCalculable, false);
    assert.equal(gaLow.taxBeforeCreditsCents, 19_960); // ($19,000 - $15,000) * 4.99% = $199.60

    // Nationwide 51 / 51 provisional coverage check: all 42 taxing jurisdictions calculate ordinary Single $100k
    const noIncomeTaxStates = new Set<StateOrDistrictCode>(["AK", "FL", "NV", "NH", "SD", "TN", "TX", "WA", "WY"]);
    assert.equal(US_STATE_AND_DC_CODES.length, 51);
    let taxingSupported = 0;
    for (const code of US_STATE_AND_DC_CODES) {
      if (noIncomeTaxStates.has(code)) continue;
      const res = estimateStandardW2StateIncomeTax2026(code, makeInput(code, 100_000), baseProfile);
      assert.ok(
        res.taxBeforeCreditsCents !== null,
        `Expected provisional calculation for ${code}, got unavailable: ${res.unsupportedReason}`,
      );
      taxingSupported += 1;
    }
    assert.equal(taxingSupported, 42); // 42 taxing + 9 no-income-tax = 51 / 51
  });

  it("enforces strict tax-year isolation and never silently falls back to 2026 rules (FIN-01-ARCH-001)", () => {
    const unsupportedYearInput = {
      ...makeInput("CA", 100_000),
      taxYear: 2027 as unknown as 2026,
    };
    const res = estimateStandardW2StateIncomeTax2026("CA", unsupportedYearInput, baseProfile);
    assert.equal(res.finalEstimatedAnnualLiabilityCalculable, false);
    assert.equal(res.annualEstimatedStateIncomeTaxCents, null);
    assert.equal(res.taxBeforeCreditsCents, null);
    assert.deepEqual(res.missingFactKeys, ["taxYear"]);
    assert.match(res.unsupportedReason ?? "", /2027/);
  });
});
