import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addCents, scaleCents, subtractCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import packet2026Json from "@/lib/finance/taxRules/packets/us-w2-income-payroll-2026.json";
import { hashCanonicalTaxRuleset } from "@/lib/finance/taxRules/canonical";
import type { AnnualStateIncomeTaxParameterPacket, CanonicalTaxRulesetV1 } from "@/lib/finance/taxRules/types";
import { validateCanonicalTaxRuleset } from "@/lib/finance/taxRules/validate";
import {
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
  createCanonicalTaxRulesetV2,
  evaluateAnnualStateIncomeTaxFromPacket,
} from "./annualStateTaxEvaluator";
import { estimateStandardW2StateIncomeTax2026 } from "./standardW2EstimationProfile2026";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "./contracts";

const cents = (v: number): MoneyCents => v as MoneyCents;
const dollars = (v: number): MoneyCents => cents(Math.round(v * 100));

function getPacket(stateCode: string): AnnualStateIncomeTaxParameterPacket {
  const found = PROVISIONAL_2026_STATE_PARAMETER_PACKETS.find((p) => p.stateCode === stateCode);
  assert.ok(found, `Missing externalized 2026 packet for ${stateCode}`);
  return found;
}

function computeOrdinaryFederalTax2026(
  status: FilingStatus,
  agi: MoneyCents,
  taxable: MoneyCents,
  qualifyingChildCount: number,
  qualifyingDependentCount: number,
): MoneyCents {
  const ruleset = getTakeHomePayRuleset(2026)!;
  let remaining = taxable;
  let lower = 0;
  let beforeCredits = cents(0);
  for (const bracket of ruleset.federalBracketsByStatus[status]) {
    if (remaining <= 0) break;
    const span = bracket.upToCents === null ? remaining : cents(Math.max(0, bracket.upToCents - lower));
    const taxed = cents(Math.min(remaining, span));
    const scaled = scaleCents(taxed, (bracket.rateBasisPoints / 10_000).toFixed(4), "test-fed");
    if (scaled.status !== "ok") throw new Error("scale error");
    const added = addCents(beforeCredits, scaled.value);
    if (added.status !== "ok") throw new Error("add error");
    beforeCredits = added.value;
    const rem = subtractCents(remaining, taxed);
    if (rem.status !== "ok") throw new Error("sub error");
    remaining = rem.value;
    if (bracket.upToCents !== null) lower = bracket.upToCents;
  }
  const otherDeps = Math.max(0, qualifyingDependentCount - qualifyingChildCount);
  if (qualifyingChildCount === 0 && otherDeps === 0) return beforeCredits;
  const potential = dollars(qualifyingChildCount * 2_200 + otherDeps * 500);
  const threshold = status === "marriedFilingJointly" ? dollars(400_000) : dollars(200_000);
  const phaseoutSteps = Math.max(0, Math.ceil((agi - threshold) / dollars(1_000)));
  const credit = cents(Math.min(beforeCredits, Math.max(0, potential - dollars(phaseoutSteps * 50))));
  const net = subtractCents(beforeCredits, credit);
  if (net.status !== "ok") throw new Error("sub error");
  return net.value;
}

describe("FIN-01-ARCH-001 — Complete 51-Jurisdiction Externalized Annual State Parameters & Reusable Evaluator", () => {
  it("covers all 51 US jurisdictions without duplicates, preserves non-authorizing guards, and validates as CanonicalTaxRulesetV2", () => {
    assert.equal(PROVISIONAL_2026_STATE_PARAMETER_PACKETS.length, 51);
    const codes = new Set(PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((p) => p.stateCode));
    assert.equal(codes.size, 51);
    for (const code of US_STATE_AND_DC_CODES) {
      assert.equal(codes.has(code), true, `Missing jurisdiction ${code}`);
    }

    for (const packet of PROVISIONAL_2026_STATE_PARAMETER_PACKETS) {
      assert.equal(packet.taxYear, 2026);
      assert.equal(packet.runtimeAuthorization, "NOT_AUTHORIZED", `${packet.stateCode} must remain NOT_AUTHORIZED`);
      assert.equal(packet.reviewerAttested, false, `${packet.stateCode} must remain unattested`);
      if (packet.stateCode === "WI") {
        assert.equal(packet.evidencePacketSha256, null, "WI must remain null evidence hash while NOT_RESEARCHED");
      } else {
        assert.match(packet.evidencePacketSha256 ?? "", /^[0-9a-f]{64}$/, `${packet.stateCode} must bind registry SHA-256`);
      }
    }

    const v1Base = validateCanonicalTaxRuleset(packet2026Json);
    assert.equal(v1Base.ok, true);
    if (!v1Base.ok) throw new Error("Expected valid 2026 v1 seed.");

    const v2All51 = createCanonicalTaxRulesetV2(
      v1Base.value as CanonicalTaxRulesetV1,
      PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
    );
    const validated = validateCanonicalTaxRuleset(v2All51);
    assert.equal(validated.ok, true, validated.ok ? "" : JSON.stringify(validated.errors));
    if (!validated.ok) return;
    assert.equal(validated.value.schemaVersion, 2);
    assert.equal(validated.value.stateIncomeTaxRulesets.length, 51);
    assert.match(hashCanonicalTaxRuleset(validated.value), /^[0-9a-f]{64}$/);
  });

  it("matches estimateStandardW2StateIncomeTax2026 to the exact cent across ALL 42 taxing states and 9 no-tax states", () => {
    const noTaxStates = new Set<StateOrDistrictCode>(["AK", "FL", "NV", "NH", "SD", "TN", "TX", "WA", "WY"]);
    const federalRuleset2026 = getTakeHomePayRuleset(2026)!;

    // 1. All 9 no-income-tax jurisdictions evaluate to $0
    for (const code of noTaxStates) {
      const evaluated = evaluateAnnualStateIncomeTaxFromPacket(getPacket(code), {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: dollars(150_000),
        federalTaxableIncomeCents: dollars(133_900),
        w2GrossWagesCents: dollars(150_000),
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: true,
      });
      assert.equal(evaluated.calculable, true);
      assert.equal(evaluated.taxBeforeCreditsCents, cents(0));
      assert.equal(evaluated.surtaxCents, cents(0));
    }

    // 2. Baseline matrix across ALL 42 taxing jurisdictions (all 4 filing statuses & multiple income tiers)
    const taxingStates = US_STATE_AND_DC_CODES.filter((c) => !noTaxStates.has(c));
    assert.equal(taxingStates.length, 42);

    const standardScenarios: readonly {
      wagesDollars: number;
      status: FilingStatus;
      dependents: number;
      children: number;
    }[] = [
      { wagesDollars: 30_000, status: "single", dependents: 0, children: 0 },
      { wagesDollars: 100_000, status: "single", dependents: 0, children: 0 },
      { wagesDollars: 180_000, status: "headOfHousehold", dependents: 0, children: 0 },
      { wagesDollars: 180_000, status: "marriedFilingSeparately", dependents: 0, children: 0 },
      { wagesDollars: 360_000, status: "marriedFilingJointly", dependents: 0, children: 0 },
      { wagesDollars: 1_200_000, status: "single", dependents: 0, children: 0 },
    ];

    for (const state of taxingStates) {
      for (const sc of standardScenarios) {
        const legacy = estimateStandardW2StateIncomeTax2026(
          state,
          {
            taxYear: 2026,
            filingStatus: sc.status,
            geography: { residenceStateCode: state },
            earners: [{ id: "one", annualW2WagesCents: dollars(sc.wagesDollars) }],
            householdStateSpecificFacts: { [`${state}-2026-residency`]: "FULL_YEAR_RESIDENT" },
          },
          {
            qualifyingDependentCount: sc.dependents,
            qualifyingChildCount: sc.children,
            noUnsupportedPreTaxAdjustmentsConfirmed: true,
            taxpayerCanBeClaimedAsDependent: false,
          },
        );
        assert.ok(legacy.taxBeforeCreditsCents !== null, `Legacy ${state} must produce taxBeforeCreditsCents`);
        const fedTax = computeOrdinaryFederalTax2026(
          sc.status,
          legacy.federalAdjustedGrossIncomeCents!,
          legacy.federalTaxableIncomeCents!,
          sc.children,
          sc.dependents,
        );

        const evaluated = evaluateAnnualStateIncomeTaxFromPacket(getPacket(state), {
          taxYear: 2026,
          filingStatus: sc.status,
          federalAgiCents: legacy.federalAdjustedGrossIncomeCents!,
          federalTaxableIncomeCents: legacy.federalTaxableIncomeCents!,
          w2GrossWagesCents: dollars(sc.wagesDollars),
          qualifyingDependentCount: sc.dependents,
          qualifyingChildCount: sc.children,
          taxpayerCanBeClaimedAsDependent: false,
          fullYearResidentConfirmed: true,
          federalStandardDeductionCents: federalRuleset2026.standardDeductionByStatus[sc.status],
          ordinaryFederalIncomeTaxCents: fedTax,
        });

        assert.equal(evaluated.calculable, true, `${state} (${sc.status} $${sc.wagesDollars}) must be calculable`);
        assert.equal(
          evaluated.taxableIncomeCents,
          legacy.taxableIncomeCents,
          `${state} (${sc.status} $${sc.wagesDollars}) taxableIncomeCents exact-cent mismatch`,
        );
        assert.equal(
          evaluated.taxBeforeCreditsCents,
          legacy.taxBeforeCreditsCents,
          `${state} (${sc.status} $${sc.wagesDollars}) taxBeforeCreditsCents exact-cent mismatch`,
        );
      }
    }

    // 3. Targeted edge cases across complex jurisdictions (dependents, dependent filers, dual earners, transition tables, phaseouts, recaptures, surtaxes)
    type EdgeCase = {
      label: string;
      state: StateOrDistrictCode;
      earnerWagesDollars: readonly number[];
      status: FilingStatus;
      dependents: number;
      children?: number;
      dependentFiler?: boolean;
      firstTimeChildren?: number;
      paBox16Dollars?: number;
    };

    const edgeCases: readonly EdgeCase[] = [
      { label: "AL MFS sliding-scale std ded + 2 deps", state: "AL", earnerWagesDollars: [15_100], status: "marriedFilingSeparately", dependents: 2 },
      { label: "AL MFJ high income + 3 deps", state: "AL", earnerWagesDollars: [120_000], status: "marriedFilingJointly", dependents: 3 },
      { label: "AR transition zone $96,000", state: "AR", earnerWagesDollars: [98_470], status: "single", dependents: 0 },
      { label: "AR transition zone $97,550", state: "AR", earnerWagesDollars: [100_020], status: "single", dependents: 0 },
      { label: "CA MHST above $1M MFJ", state: "CA", earnerWagesDollars: [1_500_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "CT Table E low-income credit $22k single", state: "CT", earnerWagesDollars: [22_000], status: "single", dependents: 0 },
      { label: "CT Table C add-back + Table E $62k single", state: "CT", earnerWagesDollars: [62_000], status: "single", dependents: 0 },
      { label: "CT Table D recapture tier 2 $260k single", state: "CT", earnerWagesDollars: [260_000], status: "single", dependents: 0 },
      { label: "CT Table D recapture max $1.2M MFJ", state: "CT", earnerWagesDollars: [1_200_000], status: "marriedFilingJointly", dependents: 0 },
      { label: "HI dependent filer + 12 brackets", state: "HI", earnerWagesDollars: [350_000], status: "single", dependents: 0, dependentFiler: true },
      { label: "IL below vs above cliff", state: "IL", earnerWagesDollars: [250_001], status: "single", dependents: 2 },
      { label: "IN child + first-time child exemptions", state: "IN", earnerWagesDollars: [110_000], status: "marriedFilingJointly", dependents: 3, children: 2, firstTimeChildren: 1 },
      { label: "KS HOH exemption + 2 deps", state: "KS", earnerWagesDollars: [85_000], status: "headOfHousehold", dependents: 2 },
      { label: "MA No Tax Status single $8k", state: "MA", earnerWagesDollars: [8_000], status: "single", dependents: 0 },
      { label: "MA No Tax Status MFJ with 2 deps $18,400", state: "MA", earnerWagesDollars: [18_400], status: "marriedFilingJointly", dependents: 2 },
      { label: "MA dual-earner FICA cap + Fair Share surtax", state: "MA", earnerWagesDollars: [800_000, 600_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "MD tiered exemptions $115k single + 2 deps", state: "MD", earnerWagesDollars: [115_000], status: "single", dependents: 2 },
      { label: "MD tiered exemptions $165k MFJ + 2 deps", state: "MD", earnerWagesDollars: [165_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "ME dependent filer + mid phaseout", state: "ME", earnerWagesDollars: [125_000], status: "single", dependents: 0, dependentFiler: true },
      { label: "ME 2% surcharge MFS $800k", state: "ME", earnerWagesDollars: [800_000], status: "marriedFilingSeparately", dependents: 0 },
      { label: "ME 2% surcharge MFJ $1.6M", state: "ME", earnerWagesDollars: [1_600_000], status: "marriedFilingJointly", dependents: 0 },
      { label: "MN two-tier std ded + dep exemption phaseout", state: "MN", earnerWagesDollars: [295_000], status: "single", dependents: 2 },
      { label: "MN dependent filer", state: "MN", earnerWagesDollars: [20_000], status: "single", dependents: 0, dependentFiler: true },
      { label: "MO MFJ dual-earner proportional split + fed tax ded", state: "MO", earnerWagesDollars: [60_000, 40_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "MS MFJ dual-earner optimal zero-band allocation", state: "MS", earnerWagesDollars: [80_000, 35_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "NC AGI-banded child deduction $55k MFJ 2 children", state: "NC", earnerWagesDollars: [55_000], status: "marriedFilingJointly", dependents: 2, children: 2 },
      { label: "NJ below $20k MFJ filing threshold", state: "NJ", earnerWagesDollars: [19_500], status: "marriedFilingJointly", dependents: 1 },
      { label: "NM LMI exemption mid-phaseout $25k single 2 deps", state: "NM", earnerWagesDollars: [25_000], status: "single", dependents: 2 },
      { label: "NY dependent filer $3,100 std ded", state: "NY", earnerWagesDollars: [45_000], status: "single", dependents: 0, dependentFiler: true },
      { label: "NY §601(d) recapture $130k single", state: "NY", earnerWagesDollars: [130_000], status: "single", dependents: 1 },
      { label: "NY §601(d) recapture $2.5M MFJ", state: "NY", earnerWagesDollars: [2_500_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "NY §601(d) recapture $6M HOH", state: "NY", earnerWagesDollars: [6_000_000], status: "headOfHousehold", dependents: 1 },
      { label: "OH zero-tax boundary $26,050 taxable", state: "OH", earnerWagesDollars: [28_450], status: "single", dependents: 0 },
      { label: "OH high MAGI >=$750k zero exemption", state: "OH", earnerWagesDollars: [800_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "OR fed tax subtraction step 3 $136k single", state: "OR", earnerWagesDollars: [136_000], status: "single", dependents: 1 },
      { label: "OR fed tax subtraction step 4 $275k MFJ", state: "OR", earnerWagesDollars: [275_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "PA W-2 Box 16 modified compensation", state: "PA", earnerWagesDollars: [100_000], status: "single", dependents: 1, paBox16Dollars: 94_000 },
      { label: "RI combined ded+exemption phaseout $275k MFJ 2 deps", state: "RI", earnerWagesDollars: [275_000], status: "marriedFilingJointly", dependents: 2 },
      { label: "SC SCIAD mid-phaseout $65k single 0 deps", state: "SC", earnerWagesDollars: [65_000], status: "single", dependents: 0 },
      { label: "UT low-income exemption threshold $18k single 1 dep", state: "UT", earnerWagesDollars: [18_000], status: "single", dependents: 1 },
      { label: "VT 3% minimum tax floor >$150k with large exemptions", state: "VT", earnerWagesDollars: [160_000], status: "marriedFilingJointly", dependents: 12 },
      { label: "WI HOH sliding-scale < $58,827", state: "WI", earnerWagesDollars: [45_000], status: "headOfHousehold", dependents: 1 },
      { label: "WI HOH sliding-scale fallback to single > $58,827", state: "WI", earnerWagesDollars: [85_000], status: "headOfHousehold", dependents: 1 },
      { label: "WI dependent filer sliding-scale cap", state: "WI", earnerWagesDollars: [10_000], status: "single", dependents: 0, dependentFiler: true },
      { label: "WV dependent filer $500 fixed exemption", state: "WV", earnerWagesDollars: [25_000], status: "single", dependents: 0, dependentFiler: true },
    ];

    for (const tc of edgeCases) {
      const earnerWages = tc.earnerWagesDollars.map((d) => dollars(d));
      const totalWages = cents(earnerWages.reduce((a, b) => a + b, 0));
      const children = tc.children ?? tc.dependents;
      const legacy = estimateStandardW2StateIncomeTax2026(
        tc.state,
        {
          taxYear: 2026,
          filingStatus: tc.status,
          geography: { residenceStateCode: tc.state },
          earners: earnerWages.map((w, idx) => ({
            id: `e${idx + 1}`,
            annualW2WagesCents: w,
            ...(tc.paBox16Dollars !== undefined && idx === 0
              ? { stateSpecificFacts: { "PA-2026-w2Box16CompensationCents": dollars(tc.paBox16Dollars) } }
              : {}),
          })),
          householdStateSpecificFacts: {
            [`${tc.state}-2026-residency`]: "FULL_YEAR_RESIDENT",
            ...(tc.firstTimeChildren !== undefined
              ? { "IN-2026-firstTimeAdditionalDependentChildCount": tc.firstTimeChildren }
              : {}),
          },
        },
        {
          qualifyingDependentCount: tc.dependents,
          qualifyingChildCount: children,
          noUnsupportedPreTaxAdjustmentsConfirmed: true,
          taxpayerCanBeClaimedAsDependent: tc.dependentFiler ?? false,
        },
      );
      assert.ok(legacy.taxBeforeCreditsCents !== null, `Legacy failed for ${tc.label}`);
      const fedTax = computeOrdinaryFederalTax2026(
        tc.status,
        legacy.federalAdjustedGrossIncomeCents!,
        legacy.federalTaxableIncomeCents!,
        children,
        tc.dependents,
      );
      const evaluated = evaluateAnnualStateIncomeTaxFromPacket(getPacket(tc.state), {
        taxYear: 2026,
        filingStatus: tc.status,
        federalAgiCents: legacy.federalAdjustedGrossIncomeCents!,
        federalTaxableIncomeCents: legacy.federalTaxableIncomeCents!,
        w2GrossWagesCents: totalWages,
        earnerWagesCents: earnerWages,
        qualifyingDependentCount: tc.dependents,
        qualifyingChildCount: children,
        taxpayerCanBeClaimedAsDependent: tc.dependentFiler ?? false,
        firstTimeAdditionalDependentChildCount: tc.firstTimeChildren ?? 0,
        stateModifiedWagesCents: tc.paBox16Dollars !== undefined ? dollars(tc.paBox16Dollars) : undefined,
        fullYearResidentConfirmed: true,
        federalStandardDeductionCents: federalRuleset2026.standardDeductionByStatus[tc.status],
        ordinaryFederalIncomeTaxCents: fedTax,
      });

      assert.equal(evaluated.calculable, true, `Expected calculable for ${tc.label}`);
      assert.equal(evaluated.taxableIncomeCents, legacy.taxableIncomeCents, `taxableIncomeCents mismatch on ${tc.label}`);
      assert.equal(evaluated.taxBeforeCreditsCents, legacy.taxBeforeCreditsCents, `taxBeforeCreditsCents mismatch on ${tc.label}`);
    }
  });

  it("enforces fail-closed statutory guards (SC dependent blocker, tax-year mismatch, missing federal tax deduction input)", () => {
    // 1. South Carolina statutory dependent blocker (S.C. Code §§12-6-1140(13), 12-6-1160)
    const scDeps = evaluateAnnualStateIncomeTaxFromPacket(getPacket("SC"), {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(67_800),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 1,
      fullYearResidentConfirmed: true,
    });
    assert.equal(scDeps.calculable, false);
    assert.equal(scDeps.taxBeforeCreditsCents, null);
    assert.deepEqual(scDeps.missingFactKeys, [
      "SC-2026-publishedDependentExemption",
      "SC-2026-dependentUnderSixCount",
    ]);

    // 2. Strict tax-year isolation
    const wrongYear = evaluateAnnualStateIncomeTaxFromPacket(getPacket("CO"), {
      taxYear: 2027,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(83_900),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(wrongYear.calculable, false);
    assert.equal(wrongYear.taxBeforeCreditsCents, null);
    assert.deepEqual(wrongYear.missingFactKeys, ["taxYear"]);

    // 3. Missing ordinaryFederalIncomeTaxCents for federal-tax-deduction state (OR) fails closed
    const orMissingFed = evaluateAnnualStateIncomeTaxFromPacket(getPacket("OR"), {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(83_900),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(orMissingFed.calculable, false);
    assert.deepEqual(orMissingFed.missingFactKeys, ["ordinaryFederalIncomeTaxCents"]);
  });

  it("demonstrates full 51-jurisdiction synthetic 2027 annual rollover purely via data with ZERO calculation-code changes", () => {
    const v1Base = validateCanonicalTaxRuleset(packet2026Json);
    assert.equal(v1Base.ok, true);
    if (!v1Base.ok) throw new Error("Expected valid 2026 v1 seed.");

    const v1For2027: CanonicalTaxRulesetV1 = {
      ...(v1Base.value as CanonicalTaxRulesetV1),
      id: "us-federal-w2-2027-synthetic-v1",
      taxYear: 2027,
      version: "2027.1.0",
      effectiveStart: "2027-01-01",
      effectiveEnd: "2027-12-31",
    };

    // Clone all 51 jurisdictions to taxYear 2027 and apply synthetic CPI/statutory updates purely in data
    const packets2027: AnnualStateIncomeTaxParameterPacket[] = PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((packet) => {
      if (packet.stateCode === "CO") {
        return {
          ...packet,
          taxYear: 2027,
          rateModel: { kind: "flat", ratePpm: 42_500 }, // hypothetical 2027 rate cut to 4.25%
        };
      }
      if (packet.stateCode === "MA") {
        return {
          ...packet,
          taxYear: 2027,
          surtaxes: [
            {
              id: "ma-fair-share-surtax",
              thresholdByStatusCents: {
                single: dollars(1_150_000),
                marriedFilingJointly: dollars(1_150_000),
                marriedFilingSeparately: dollars(1_150_000),
                headOfHousehold: dollars(1_150_000),
              },
              ratePpm: 40_000,
            },
          ],
        };
      }
      if (packet.stateCode === "WI") {
        return {
          ...packet,
          taxYear: 2027,
          standardDeductionByStatus: {
            single: dollars(14_500),
            marriedFilingJointly: dollars(26_800),
            marriedFilingSeparately: dollars(12_750),
            headOfHousehold: dollars(18_700),
          },
        };
      }
      return { ...packet, taxYear: 2027 };
    });

    const v2For2027 = createCanonicalTaxRulesetV2(v1For2027, packets2027);
    const validated = validateCanonicalTaxRuleset(v2For2027);
    assert.equal(validated.ok, true, validated.ok ? "" : JSON.stringify(validated.errors));
    if (!validated.ok) return;
    assert.equal(validated.value.schemaVersion, 2);
    assert.equal(validated.value.stateIncomeTaxRulesets.length, 51);
    assert.match(hashCanonicalTaxRuleset(validated.value), /^[0-9a-f]{64}$/);

    // Evaluate synthetic 2027 CO (4.25% on $80,000 = $3,400.00)
    const co2027 = packets2027.find((p) => p.stateCode === "CO")!;
    const evalCo2027 = evaluateAnnualStateIncomeTaxFromPacket(co2027, {
      taxYear: 2027,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(80_000),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(evalCo2027.calculable, true);
    assert.equal(evalCo2027.taxBeforeCreditsCents, dollars(3_400));

    // Evaluate synthetic 2027 MA ($1,200,000 wages - $2,000 FICA - $4,400 ex = $1,193,600 taxable; surtax only above $1,150,000 -> $43,600 * 4% = $1,744.00)
    const ma2027 = packets2027.find((p) => p.stateCode === "MA")!;
    const evalMa2027 = evaluateAnnualStateIncomeTaxFromPacket(ma2027, {
      taxYear: 2027,
      filingStatus: "single",
      federalAgiCents: dollars(1_200_000),
      federalTaxableIncomeCents: dollars(1_183_500),
      w2GrossWagesCents: dollars(1_200_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(evalMa2027.calculable, true);
    assert.equal(evalMa2027.surtaxCents, dollars(1_744));
    assert.equal(evalMa2027.taxBeforeCreditsCents, dollars(59_680 + 1_744));

    // Evaluate synthetic 2027 WI with indexed $14,500 single standard deduction at $18,000 AGI (below $20,119 phaseout start -> taxable = $18,000 - $14,500 - $700 = $2,800 -> * 3.5% = $98.00)
    const wi2027 = packets2027.find((p) => p.stateCode === "WI")!;
    const evalWi2027 = evaluateAnnualStateIncomeTaxFromPacket(wi2027, {
      taxYear: 2027,
      filingStatus: "single",
      federalAgiCents: dollars(18_000),
      federalTaxableIncomeCents: dollars(1_500),
      w2GrossWagesCents: dollars(18_000),
      qualifyingDependentCount: 0,
      taxpayerCanBeClaimedAsDependent: false,
      fullYearResidentConfirmed: true,
    });
    assert.equal(evalWi2027.calculable, true);
    assert.equal(evalWi2027.taxableIncomeCents, dollars(2_800));
    assert.equal(evalWi2027.taxBeforeCreditsCents, dollars(98));

    // Confirm 2027 packet fails closed if passed 2026 input
    const mismatch = evaluateAnnualStateIncomeTaxFromPacket(ma2027, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(1_200_000),
      federalTaxableIncomeCents: dollars(1_183_500),
      w2GrossWagesCents: dollars(1_200_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(mismatch.calculable, false);
    assert.deepEqual(mismatch.missingFactKeys, ["taxYear"]);
  });
});
