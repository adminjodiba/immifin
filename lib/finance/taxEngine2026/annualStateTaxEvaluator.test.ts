import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addCents, scaleCents, subtractCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import { TAX_YEAR_2026_EITC_CANDIDATE_RULESET } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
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
    const federalRuleset2026 = TAX_YEAR_2026_EITC_CANDIDATE_RULESET;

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
            federalRuleset: federalRuleset2026,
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
          federalRuleset: federalRuleset2026,
        });

        const eitcThreshold = federalRuleset2026.federalEitcCompletedPhaseoutByStatusCents![sc.status];
        const belowFederalEitcCeiling = legacy.federalAdjustedGrossIncomeCents! < eitcThreshold;

        if (state === "PA" && sc.status === "marriedFilingSeparately") {
          assert.equal(evaluated.calculable, false, "PA MFS must fail closed for Schedule SP spouse eligibility income");
          assert.equal(legacy.finalEstimatedAnnualLiabilityCalculable, false, "Legacy PA MFS must fail closed");
          assert.deepEqual(evaluated.missingFactKeys, ["PA-2026-spouseEligibilityIncome"]);
          assert.equal(evaluated.estimatedTaxAfterCreditsCents, null);
        } else if (state === "MI") {
          assert.equal(evaluated.calculable, false, `MI (${sc.status} $${sc.wagesDollars}) must fail closed`);
          assert.equal(legacy.finalEstimatedAnnualLiabilityCalculable, false);
          assert.deepEqual(
            evaluated.missingFactKeys,
            [belowFederalEitcCeiling ? "MI-2026-federalEitcEligibilityAndAmount" : "MI-2026-otherCreditEligibilityAndAmount"],
          );
          assert.deepEqual(evaluated.missingFactKeys, legacy.missingFactKeys);
          assert.equal(evaluated.estimatedTaxAfterCreditsCents, null);
        } else if ((state === "IA" || state === "IN" || state === "PA") && belowFederalEitcCeiling) {
          assert.equal(evaluated.calculable, false, `${state} (${sc.status} $${sc.wagesDollars}) below EITC ceiling must fail closed`);
          assert.equal(legacy.finalEstimatedAnnualLiabilityCalculable, false);
          assert.deepEqual(evaluated.missingFactKeys, [`${state}-2026-federalEitcEligibilityAndAmount`]);
          assert.deepEqual(evaluated.missingFactKeys, legacy.missingFactKeys);
          assert.equal(evaluated.estimatedTaxAfterCreditsCents, null);
        } else {
          assert.equal(evaluated.calculable, true, `${state} (${sc.status} $${sc.wagesDollars}) must be calculable`);
        }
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
          federalRuleset: federalRuleset2026,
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
        federalRuleset: federalRuleset2026,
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

  it("FIN-01-TAX-015A: reconciles Arizona 2026 nonrefundable dependent credit across all statutory boundaries with exact-cent evaluator parity", () => {
    const azPacket = getPacket("AZ");
    assert.equal(azPacket.runtimeAuthorization, "NOT_AUTHORIZED");
    assert.equal(azPacket.reviewerAttested, false);

    type AzScenario = Readonly<{
      label: string;
      status: FilingStatus;
      agiCents: MoneyCents;
      under17: number;
      otherDeps: number;
      expectedTaxableCents: MoneyCents;
      expectedTaxBeforeCreditsCents: MoneyCents;
      expectedCreditCents: MoneyCents;
      expectedFinalTaxCents: MoneyCents;
    }>;

    const scenarios: readonly AzScenario[] = [
      // 1. Zero dependents (below threshold) -> $0 credit
      {
        label: "Single $100k, 0 dependents",
        status: "single",
        agiCents: dollars(100_000),
        under17: 0,
        otherDeps: 0,
        expectedTaxableCents: dollars(83_900),
        expectedTaxBeforeCreditsCents: dollars(2_097.5),
        expectedCreditCents: cents(0),
        expectedFinalTaxCents: dollars(2_097.5),
      },
      // 2. Under-17 dependents only ($125 each under H.B. 4168)
      {
        label: "Single $100k, 2 under-17 dependents",
        status: "single",
        agiCents: dollars(100_000),
        under17: 2,
        otherDeps: 0,
        expectedTaxableCents: dollars(83_900),
        expectedTaxBeforeCreditsCents: dollars(2_097.5),
        expectedCreditCents: dollars(250),
        expectedFinalTaxCents: dollars(1_847.5),
      },
      // 3. Age 17+ dependents only ($25 each)
      {
        label: "Single $100k, 2 age-17+ dependents",
        status: "single",
        agiCents: dollars(100_000),
        under17: 0,
        otherDeps: 2,
        expectedTaxableCents: dollars(83_900),
        expectedTaxBeforeCreditsCents: dollars(2_097.5),
        expectedCreditCents: dollars(50),
        expectedFinalTaxCents: dollars(2_047.5),
      },
      // 4. Mixed household (MFJ $150k, 2 under-17 + 1 age-17+)
      {
        label: "MFJ $150k, 2 under-17 + 1 age-17+",
        status: "marriedFilingJointly",
        agiCents: dollars(150_000),
        under17: 2,
        otherDeps: 1,
        expectedTaxableCents: dollars(117_800),
        expectedTaxBeforeCreditsCents: dollars(2_945),
        expectedCreditCents: dollars(275),
        expectedFinalTaxCents: dollars(2_670),
      },
      // 5. Exact threshold boundary ($200,000.00 Single / MFS / HOH -> 0% reduction -> 100% credit)
      {
        label: "Single exact $200,000.00 threshold, 1 under-17 + 1 age-17+",
        status: "single",
        agiCents: dollars(200_000),
        under17: 1,
        otherDeps: 1,
        expectedTaxableCents: dollars(183_900),
        expectedTaxBeforeCreditsCents: dollars(4_597.5),
        expectedCreditCents: dollars(150),
        expectedFinalTaxCents: dollars(4_447.5),
      },
      {
        label: "HOH exact $200,000.00 threshold, 1 under-17 + 1 age-17+",
        status: "headOfHousehold",
        agiCents: dollars(200_000),
        under17: 1,
        otherDeps: 1,
        expectedTaxableCents: dollars(175_850),
        expectedTaxBeforeCreditsCents: dollars(4_396.25),
        expectedCreditCents: dollars(150),
        expectedFinalTaxCents: dollars(4_246.25),
      },
      {
        label: "MFS exact $200,000.00 threshold, 1 under-17",
        status: "marriedFilingSeparately",
        agiCents: dollars(200_000),
        under17: 1,
        otherDeps: 0,
        expectedTaxableCents: dollars(183_900),
        expectedTaxBeforeCreditsCents: dollars(4_597.5),
        expectedCreditCents: dollars(125),
        expectedFinalTaxCents: dollars(4_472.5),
      },
      // 6. First cent over threshold ($200,000.01 -> fraction of $1,000 -> 1 step = 5% reduction -> 95% credit)
      {
        label: "Single $200,000.01 (first cent over threshold), 1 under-17 + 1 age-17+",
        status: "single",
        agiCents: cents(20_000_001),
        under17: 1,
        otherDeps: 1,
        expectedTaxableCents: cents(18_390_001),
        expectedTaxBeforeCreditsCents: cents(459_750),
        expectedCreditCents: dollars(142.5), // $118.75 + $23.75
        expectedFinalTaxCents: cents(459_750 - 14_250),
      },
      // 7. Exact $201,000.00 -> still 1 step (95% credit)
      {
        label: "Single $201,000.00 (end of step 1), 1 under-17 + 1 age-17+",
        status: "single",
        agiCents: dollars(201_000),
        under17: 1,
        otherDeps: 1,
        expectedTaxableCents: dollars(184_900),
        expectedTaxBeforeCreditsCents: dollars(4_622.5),
        expectedCreditCents: dollars(142.5),
        expectedFinalTaxCents: dollars(4_480),
      },
      // 8. Mid-phaseout ($210,000 Single -> 10 steps = 50% credit)
      {
        label: "Single $210,000.00 (50% phaseout), 1 under-17 + 1 age-17+",
        status: "single",
        agiCents: dollars(210_000),
        under17: 1,
        otherDeps: 1,
        expectedTaxableCents: dollars(193_900),
        expectedTaxBeforeCreditsCents: dollars(4_847.5),
        expectedCreditCents: dollars(75), // $62.50 + $12.50
        expectedFinalTaxCents: dollars(4_772.5),
      },
      // 9. Last positive step ($219,000.00 Single -> 19 steps = 5% credit)
      {
        label: "Single $219,000.00 (step 19, 5% credit), 1 under-17 + 1 age-17+",
        status: "single",
        agiCents: dollars(219_000),
        under17: 1,
        otherDeps: 1,
        expectedTaxableCents: dollars(202_900),
        expectedTaxBeforeCreditsCents: dollars(5_072.5),
        expectedCreditCents: dollars(7.5), // $6.25 + $1.25
        expectedFinalTaxCents: dollars(5_065),
      },
      // 10. Exact full phaseout ($219,000.01 Single -> 20 steps = 100% reduction -> $0)
      {
        label: "Single $219,000.01 (step 20, fully phased out), 1 under-17 + 1 age-17+",
        status: "single",
        agiCents: cents(21_900_001),
        under17: 1,
        otherDeps: 1,
        expectedTaxableCents: cents(20_290_001),
        expectedTaxBeforeCreditsCents: cents(507_250),
        expectedCreditCents: cents(0),
        expectedFinalTaxCents: cents(507_250),
      },
      // 11. MFJ thresholds: exact $400,000 (100%), $400,000.01 (95%), $419,000 (5%), $419,000.01 (0%)
      {
        label: "MFJ exact $400,000.00 threshold, 2 under-17 + 1 age-17+",
        status: "marriedFilingJointly",
        agiCents: dollars(400_000),
        under17: 2,
        otherDeps: 1,
        expectedTaxableCents: dollars(367_800),
        expectedTaxBeforeCreditsCents: dollars(9_195),
        expectedCreditCents: dollars(275),
        expectedFinalTaxCents: dollars(8_920),
      },
      {
        label: "MFJ $400,000.01 (step 1, 95% credit), 2 under-17 + 1 age-17+",
        status: "marriedFilingJointly",
        agiCents: cents(40_000_001),
        under17: 2,
        otherDeps: 1,
        expectedTaxableCents: cents(36_780_001),
        expectedTaxBeforeCreditsCents: cents(919_500),
        expectedCreditCents: dollars(261.25), // 2 * $118.75 + $23.75
        expectedFinalTaxCents: cents(919_500 - 26_125),
      },
      {
        label: "MFJ $419,000.00 (step 19, 5% credit), 2 under-17 + 1 age-17+",
        status: "marriedFilingJointly",
        agiCents: dollars(419_000),
        under17: 2,
        otherDeps: 1,
        expectedTaxableCents: dollars(386_800),
        expectedTaxBeforeCreditsCents: dollars(9_670),
        expectedCreditCents: dollars(13.75), // 2 * $6.25 + $1.25
        expectedFinalTaxCents: dollars(9_656.25),
      },
      {
        label: "MFJ $419,000.01 (step 20, fully phased out), 2 under-17 + 1 age-17+",
        status: "marriedFilingJointly",
        agiCents: cents(41_900_001),
        under17: 2,
        otherDeps: 1,
        expectedTaxableCents: cents(38_680_001),
        expectedTaxBeforeCreditsCents: cents(967_000),
        expectedCreditCents: cents(0),
        expectedFinalTaxCents: cents(967_000),
      },
      // 12. Nonrefundability floor (low-tax household: $17,000 Single -> $900 taxable -> $22.50 gross tax, $250 raw credit -> capped at $22.50, $0 final tax)
      {
        label: "Single $17,000 low-tax nonrefundable cap, 2 under-17",
        status: "single",
        agiCents: dollars(17_000),
        under17: 2,
        otherDeps: 0,
        expectedTaxableCents: dollars(900),
        expectedTaxBeforeCreditsCents: dollars(22.5),
        expectedCreditCents: dollars(22.5),
        expectedFinalTaxCents: cents(0),
      },
      // 13. Zero taxable income ($15,000 Single -> $0 tax, $0 applied credit, never negative)
      {
        label: "Single $15,000 zero-tax nonrefundable cap, 1 under-17",
        status: "single",
        agiCents: dollars(15_000),
        under17: 1,
        otherDeps: 0,
        expectedTaxableCents: cents(0),
        expectedTaxBeforeCreditsCents: cents(0),
        expectedCreditCents: cents(0),
        expectedFinalTaxCents: cents(0),
      },
    ];

    for (const sc of scenarios) {
      const totalDeps = sc.under17 + sc.otherDeps;
      const evaluated = evaluateAnnualStateIncomeTaxFromPacket(azPacket, {
        taxYear: 2026,
        filingStatus: sc.status,
        federalAgiCents: sc.agiCents,
        federalTaxableIncomeCents: sc.expectedTaxableCents,
        w2GrossWagesCents: sc.agiCents,
        qualifyingDependentCount: totalDeps,
        qualifyingChildCount: sc.under17,
        fullYearResidentConfirmed: true,
      });

      assert.equal(evaluated.calculable, true, `${sc.label}: V2 evaluator must be calculable`);
      assert.equal(evaluated.taxableIncomeCents, sc.expectedTaxableCents, `${sc.label}: taxable`);
      assert.equal(evaluated.taxBeforeCreditsCents, sc.expectedTaxBeforeCreditsCents, `${sc.label}: taxBeforeCredits`);
      assert.equal(evaluated.nonrefundableCreditsCents, sc.expectedCreditCents, `${sc.label}: nonrefundableCredits`);
      assert.equal(evaluated.estimatedTaxAfterCreditsCents, sc.expectedFinalTaxCents, `${sc.label}: estimatedTaxAfterCredits`);

      const legacy = estimateStandardW2StateIncomeTax2026(
        "AZ",
        {
          taxYear: 2026,
          filingStatus: sc.status,
          geography: { residenceStateCode: "AZ" },
          earners: [{ id: "one", annualW2WagesCents: sc.agiCents }],
          householdStateSpecificFacts: {
            "AZ-2026-residency": "FULL_YEAR_RESIDENT",
            ...(totalDeps > 0 ? { "AZ-2026-dependentUnderSeventeenCount": sc.under17 } : {}),
          },
        },
        {
          qualifyingDependentCount: totalDeps,
          qualifyingChildCount: sc.under17,
          noUnsupportedPreTaxAdjustmentsConfirmed: true,
          taxpayerCanBeClaimedAsDependent: false,
        },
      );

      assert.equal(legacy.finalEstimatedAnnualLiabilityCalculable, true, `${sc.label}: legacy must be calculable`);
      assert.equal(evaluated.taxableIncomeCents, legacy.taxableIncomeCents, `${sc.label}: parity taxable`);
      assert.equal(evaluated.taxBeforeCreditsCents, legacy.taxBeforeCreditsCents, `${sc.label}: parity taxBeforeCredits`);
      assert.equal(evaluated.nonrefundableCreditsCents, legacy.creditsCents, `${sc.label}: parity credits`);
      assert.equal(evaluated.estimatedTaxAfterCreditsCents, legacy.annualEstimatedStateIncomeTaxCents, `${sc.label}: parity final tax`);
    }

    // Strict missing-vs-zero fail-closed guards:
    // A. Dependents > 0 with omitted qualifyingChildCount at or below $219,000 must fail closed (never silently coerce to 0 or all-under-17)
    for (const agiCents of [dollars(100_000), dollars(219_000)] as const) {
      const missingCount = evaluateAnnualStateIncomeTaxFromPacket(azPacket, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: agiCents,
        federalTaxableIncomeCents: cents(agiCents - dollars(16_100)),
        w2GrossWagesCents: agiCents,
        qualifyingDependentCount: 2,
        fullYearResidentConfirmed: true,
      });
      assert.equal(missingCount.calculable, false);
      assert.deepEqual(missingCount.missingFactKeys, ["AZ-2026-dependentUnderSeventeenCount"]);
    }

    // B. Dependents > 0 with omitted qualifyingChildCount ABOVE $219,000 ($219,000.01) or ABOVE $419,000 MFJ resolves cleanly to $0 credit
    const aboveSingleCeiling = evaluateAnnualStateIncomeTaxFromPacket(azPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: cents(21_900_001),
      federalTaxableIncomeCents: cents(20_290_001),
      w2GrossWagesCents: cents(21_900_001),
      qualifyingDependentCount: 2,
      fullYearResidentConfirmed: true,
    });
    assert.equal(aboveSingleCeiling.calculable, true);
    assert.equal(aboveSingleCeiling.nonrefundableCreditsCents, cents(0));
    assert.equal(aboveSingleCeiling.estimatedTaxAfterCreditsCents, cents(507_250));

    // C. Zero dependents with omitted qualifyingChildCount below threshold resolves cleanly to $0 credit
    const zeroDepsOmittedChild = evaluateAnnualStateIncomeTaxFromPacket(azPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(83_900),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(zeroDepsOmittedChild.calculable, true);
    assert.equal(zeroDepsOmittedChild.nonrefundableCreditsCents, cents(0));

    // D. Out-of-bounds under-17 count (> qualifyingDependentCount) fails closed
    const outOfBounds = evaluateAnnualStateIncomeTaxFromPacket(azPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(83_900),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 1,
      qualifyingChildCount: 2,
      fullYearResidentConfirmed: true,
    });
    assert.equal(outOfBounds.calculable, false);
    assert.deepEqual(outOfBounds.missingFactKeys, ["AZ-2026-dependentUnderSeventeenCount"]);

    // E. Year-agnostic parameter verification: synthetic 2027 AZ packet with $150 under-17 / $50 other evaluates purely from packet data
    const syntheticAz2027: AnnualStateIncomeTaxParameterPacket = {
      ...azPacket,
      taxYear: 2027,
      stateSpecificParameters: {
        ...azPacket.stateSpecificParameters,
        dependentCreditUnder17MaxCents: dollars(150),
        dependentCreditOtherMaxCents: dollars(50),
      },
    };
    const az2027Eval = evaluateAnnualStateIncomeTaxFromPacket(syntheticAz2027, {
      taxYear: 2027,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(83_900),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 2,
      qualifyingChildCount: 1,
      fullYearResidentConfirmed: true,
    });
    assert.equal(az2027Eval.calculable, true);
    assert.equal(az2027Eval.nonrefundableCreditsCents, dollars(200));
    assert.equal(az2027Eval.estimatedTaxAfterCreditsCents, dollars(1_897.5));
  });

  it("FIN-01-TAX-015B.2 — reconciles Pennsylvania 2026 Schedule SP tax forgiveness across Table 1/Table 2 boundaries, >9 children, Line 10 divergence, MFS/dependent-filer/ambiguous-dependent guards, malformed parameters, and exact-cent parity", () => {
    const paPacket = getPacket("PA");
    assert.equal(paPacket.runtimeAuthorization, "NOT_AUTHORIZED");
    assert.equal(paPacket.reviewerAttested, false);
    assert.equal(paPacket.stateSpecificParameters.scheduleSpBaseSingleDollars, 6_500);
    assert.equal(paPacket.stateSpecificParameters.scheduleSpBaseMfjDollars, 13_000);
    assert.equal(paPacket.stateSpecificParameters.scheduleSpPerChildDollars, 9_500);
    assert.equal(paPacket.stateSpecificParameters.scheduleSpStepDollars, 250);
    assert.equal(paPacket.stateSpecificParameters.scheduleSpStepPct, 10);
    assert.equal(paPacket.stateSpecificParameters.scheduleSpMaxPhaseoutDollars, 2_250);

    type PaParityCase = Readonly<{
      label: string;
      status: FilingStatus;
      wagesCents: MoneyCents;
      dependents: number;
      children: number;
      dependentFiler?: boolean;
      expectedTaxBeforeCents: MoneyCents;
      expectedCreditCents: MoneyCents;
      expectedFinalCents: MoneyCents;
    }>;

    const candidateRuleset2026 = TAX_YEAR_2026_EITC_CANDIDATE_RULESET;

    const parityCases: readonly PaParityCase[] = [
      // Table 1 (Single, 6 children -> $63,500 100% threshold >= $62,974 federal EITC ceiling): whole-dollar rounding & exact percentage boundaries
      { label: "Single 6ch $63,500.00 (100%)", status: "single", wagesCents: cents(6_350_000), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(194_945), expectedCreditCents: cents(194_945), expectedFinalCents: cents(0) },
      { label: "Single 6ch $63,500.49 rounds to $63,500 (100%)", status: "single", wagesCents: cents(6_350_049), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(194_947), expectedCreditCents: cents(194_947), expectedFinalCents: cents(0) },
      { label: "Single 6ch $63,500.50 rounds to $63,501 (90%)", status: "single", wagesCents: cents(6_350_050), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(194_947), expectedCreditCents: cents(175_452), expectedFinalCents: cents(19_495) },
      { label: "Single 6ch $63,750.00 (90%)", status: "single", wagesCents: cents(6_375_000), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(195_713), expectedCreditCents: cents(176_142), expectedFinalCents: cents(19_571) },
      { label: "Single 6ch $63,750.01 rounds to $63,750 (90%)", status: "single", wagesCents: cents(6_375_001), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(195_713), expectedCreditCents: cents(176_142), expectedFinalCents: cents(19_571) },
      { label: "Single 6ch $63,750.50 rounds to $63,751 (80%)", status: "single", wagesCents: cents(6_375_050), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(195_714), expectedCreditCents: cents(156_571), expectedFinalCents: cents(39_143) },
      { label: "Single 6ch $64,500.00 (60%)", status: "single", wagesCents: cents(6_450_000), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(198_015), expectedCreditCents: cents(118_809), expectedFinalCents: cents(79_206) },
      { label: "Single 6ch $65,000.00 (40%)", status: "single", wagesCents: cents(6_500_000), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(199_550), expectedCreditCents: cents(79_820), expectedFinalCents: cents(119_730) },
      { label: "Single 6ch $65,750.00 (10%)", status: "single", wagesCents: cents(6_575_000), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(201_853), expectedCreditCents: cents(20_185), expectedFinalCents: cents(181_668) },
      { label: "Single 6ch $65,750.49 rounds to $65,750 (10%)", status: "single", wagesCents: cents(6_575_049), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(201_854), expectedCreditCents: cents(20_185), expectedFinalCents: cents(181_669) },
      { label: "Single 6ch $65,750.50 rounds to $65,751 (0%)", status: "single", wagesCents: cents(6_575_050), dependents: 6, children: 6, dependentFiler: false, expectedTaxBeforeCents: cents(201_854), expectedCreditCents: cents(0), expectedFinalCents: cents(201_854) },
      // HOH 6ch omits depFiler & resolves cleanly above EITC ceiling
      { label: "HOH 6ch $63,500 (100%, HOH omits depFiler)", status: "headOfHousehold", wagesCents: dollars(63_500), dependents: 6, children: 6, expectedTaxBeforeCents: cents(194_945), expectedCreditCents: cents(194_945), expectedFinalCents: cents(0) },
      { label: "Single 9ch $92,000 (100%)", status: "single", wagesCents: dollars(92_000), dependents: 9, children: 9, dependentFiler: false, expectedTaxBeforeCents: cents(282_440), expectedCreditCents: cents(282_440), expectedFinalCents: cents(0) },
      { label: "Single 9ch $94,250 (10%)", status: "single", wagesCents: dollars(94_250), dependents: 9, children: 9, dependentFiler: false, expectedTaxBeforeCents: cents(289_348), expectedCreditCents: cents(28_935), expectedFinalCents: cents(260_413) },
      { label: "Single 10ch >9 statutory linear $101,500 (100%)", status: "single", wagesCents: dollars(101_500), dependents: 10, children: 10, dependentFiler: false, expectedTaxBeforeCents: cents(311_605), expectedCreditCents: cents(311_605), expectedFinalCents: cents(0) },
      { label: "Single 10ch >9 statutory linear $103,750 (10%)", status: "single", wagesCents: dollars(103_750), dependents: 10, children: 10, dependentFiler: false, expectedTaxBeforeCents: cents(318_513), expectedCreditCents: cents(31_851), expectedFinalCents: cents(286_662) },
      { label: "Single 10ch >9 statutory linear $103,751 (0%)", status: "single", wagesCents: dollars(103_751), dependents: 10, children: 10, dependentFiler: false, expectedTaxBeforeCents: cents(318_516), expectedCreditCents: cents(0), expectedFinalCents: cents(318_516) },
      // Table 2 (MFJ): 7ch ($79,500 >= $70,244 EITC ceiling), 9ch, and 10ch
      { label: "MFJ 7ch $79,500 (100%)", status: "marriedFilingJointly", wagesCents: dollars(79_500), dependents: 7, children: 7, dependentFiler: false, expectedTaxBeforeCents: cents(244_065), expectedCreditCents: cents(244_065), expectedFinalCents: cents(0) },
      { label: "MFJ 7ch $81,750 (10%)", status: "marriedFilingJointly", wagesCents: dollars(81_750), dependents: 7, children: 7, dependentFiler: false, expectedTaxBeforeCents: cents(250_973), expectedCreditCents: cents(25_097), expectedFinalCents: cents(225_876) },
      { label: "MFJ 7ch $81,751 (0%)", status: "marriedFilingJointly", wagesCents: dollars(81_751), dependents: 7, children: 7, dependentFiler: false, expectedTaxBeforeCents: cents(250_976), expectedCreditCents: cents(0), expectedFinalCents: cents(250_976) },
      { label: "MFJ 9ch $98,500 (100%)", status: "marriedFilingJointly", wagesCents: dollars(98_500), dependents: 9, children: 9, dependentFiler: false, expectedTaxBeforeCents: cents(302_395), expectedCreditCents: cents(302_395), expectedFinalCents: cents(0) },
      { label: "MFJ 10ch >9 statutory linear $108,000 (100%)", status: "marriedFilingJointly", wagesCents: dollars(108_000), dependents: 10, children: 10, dependentFiler: false, expectedTaxBeforeCents: cents(331_560), expectedCreditCents: cents(331_560), expectedFinalCents: cents(0) },
      { label: "MFJ 10ch >9 statutory linear $110,250 (10%)", status: "marriedFilingJointly", wagesCents: dollars(110_250), dependents: 10, children: 10, dependentFiler: false, expectedTaxBeforeCents: cents(338_468), expectedCreditCents: cents(33_847), expectedFinalCents: cents(304_621) },
      // Above ceiling: dependent-filer status omitted or true still resolves cleanly to 0% forgiveness
      { label: "Single 0ch $100,000 depFiler undefined above ceiling (0%)", status: "single", wagesCents: dollars(100_000), dependents: 0, children: 0, expectedTaxBeforeCents: cents(307_000), expectedCreditCents: cents(0), expectedFinalCents: cents(307_000) },
      { label: "Single 0ch $100,000 depFiler true above ceiling (0%)", status: "single", wagesCents: dollars(100_000), dependents: 0, children: 0, dependentFiler: true, expectedTaxBeforeCents: cents(307_000), expectedCreditCents: cents(0), expectedFinalCents: cents(307_000) },
    ];

    for (const sc of parityCases) {
      const evaluated = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
        taxYear: 2026,
        filingStatus: sc.status,
        federalAgiCents: sc.wagesCents,
        federalTaxableIncomeCents: cents(Math.max(0, sc.wagesCents - dollars(16_100))),
        w2GrossWagesCents: sc.wagesCents,
        qualifyingDependentCount: sc.dependents,
        qualifyingChildCount: sc.children,
        ...(sc.dependentFiler !== undefined ? { taxpayerCanBeClaimedAsDependent: sc.dependentFiler } : {}),
        fullYearResidentConfirmed: true,
        federalRuleset: candidateRuleset2026,
      });
      const legacy = estimateStandardW2StateIncomeTax2026(
        "PA",
        {
          taxYear: 2026,
          filingStatus: sc.status,
          geography: { residenceStateCode: "PA" },
          earners: [{ id: "one", annualW2WagesCents: sc.wagesCents }],
          householdStateSpecificFacts: { "PA-2026-residency": "FULL_YEAR_RESIDENT" },
        },
        {
          qualifyingDependentCount: sc.dependents,
          qualifyingChildCount: sc.children,
          noUnsupportedPreTaxAdjustmentsConfirmed: true,
          ...(sc.dependentFiler !== undefined ? { taxpayerCanBeClaimedAsDependent: sc.dependentFiler } : {}),
          federalRuleset: candidateRuleset2026,
        },
      );

      assert.equal(evaluated.calculable, true, `${sc.label}: evaluator must be calculable`);
      assert.equal(legacy.finalEstimatedAnnualLiabilityCalculable, true, `${sc.label}: legacy must be calculable`);
      assert.equal(evaluated.taxBeforeCreditsCents, sc.expectedTaxBeforeCents, `${sc.label}: taxBeforeCredits`);
      assert.equal(evaluated.nonrefundableCreditsCents, sc.expectedCreditCents, `${sc.label}: credit`);
      assert.equal(evaluated.estimatedTaxAfterCreditsCents, sc.expectedFinalCents, `${sc.label}: final tax`);
      assert.equal(evaluated.taxableIncomeCents, legacy.taxableIncomeCents, `${sc.label}: parity taxable`);
      assert.equal(evaluated.taxBeforeCreditsCents, legacy.taxBeforeCreditsCents, `${sc.label}: parity taxBeforeCredits`);
      assert.equal(evaluated.nonrefundableCreditsCents, legacy.creditsCents, `${sc.label}: parity credits`);
      assert.equal(evaluated.estimatedTaxAfterCreditsCents, legacy.annualEstimatedStateIncomeTaxCents, `${sc.label}: parity final`);
    }

    // 1. Strict MFS fail-closed (both below and above ceiling) with taxBeforeCreditsCents preserved
    for (const mfsWages of [dollars(10_000), dollars(180_000)] as const) {
      const evalMfs = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
        taxYear: 2026,
        filingStatus: "marriedFilingSeparately",
        federalAgiCents: mfsWages,
        federalTaxableIncomeCents: cents(Math.max(0, mfsWages - dollars(16_100))),
        w2GrossWagesCents: mfsWages,
        qualifyingDependentCount: 0,
        qualifyingChildCount: 0,
        taxpayerCanBeClaimedAsDependent: false,
        fullYearResidentConfirmed: true,
      });
      const legacyMfs = estimateStandardW2StateIncomeTax2026(
        "PA",
        {
          taxYear: 2026,
          filingStatus: "marriedFilingSeparately",
          geography: { residenceStateCode: "PA" },
          earners: [{ id: "one", annualW2WagesCents: mfsWages }],
          householdStateSpecificFacts: { "PA-2026-residency": "FULL_YEAR_RESIDENT" },
        },
        { qualifyingDependentCount: 0, qualifyingChildCount: 0, noUnsupportedPreTaxAdjustmentsConfirmed: true, taxpayerCanBeClaimedAsDependent: false },
      );
      assert.equal(evalMfs.calculable, false);
      assert.equal(legacyMfs.finalEstimatedAnnualLiabilityCalculable, false);
      assert.equal(evalMfs.taxBeforeCreditsCents, legacyMfs.taxBeforeCreditsCents);
      assert.equal(evalMfs.estimatedTaxAfterCreditsCents, null);
      assert.deepEqual(evalMfs.missingFactKeys, ["PA-2026-spouseEligibilityIncome"]);
      assert.deepEqual(legacyMfs.missingFactKeys, ["PA-2026-spouseEligibilityIncome"]);
    }

    // 2. Dependent-filer unknown (undefined) and true within Schedule SP range must fail closed (never coerce undefined -> false)
    for (const depCase of [
      { status: "single" as const, wages: dollars(8_000), depFiler: undefined, expectedKey: "PA-2026-taxpayerCanBeClaimedAsDependent" },
      { status: "marriedFilingJointly" as const, wages: dollars(14_000), depFiler: undefined, expectedKey: "PA-2026-taxpayerCanBeClaimedAsDependent" },
      { status: "single" as const, wages: dollars(8_000), depFiler: true, expectedKey: "PA-2026-claimingHouseholdTaxForgivenessEligibility" },
    ]) {
      const evalDep = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
        taxYear: 2026,
        filingStatus: depCase.status,
        federalAgiCents: depCase.wages,
        federalTaxableIncomeCents: cents(0),
        w2GrossWagesCents: depCase.wages,
        qualifyingDependentCount: 0,
        qualifyingChildCount: 0,
        ...(depCase.depFiler !== undefined ? { taxpayerCanBeClaimedAsDependent: depCase.depFiler } : {}),
        fullYearResidentConfirmed: true,
      });
      const legacyDep = estimateStandardW2StateIncomeTax2026(
        "PA",
        {
          taxYear: 2026,
          filingStatus: depCase.status,
          geography: { residenceStateCode: "PA" },
          earners: [{ id: "one", annualW2WagesCents: depCase.wages }],
          householdStateSpecificFacts: { "PA-2026-residency": "FULL_YEAR_RESIDENT" },
        },
        {
          qualifyingDependentCount: 0,
          qualifyingChildCount: 0,
          noUnsupportedPreTaxAdjustmentsConfirmed: true,
          ...(depCase.depFiler !== undefined ? { taxpayerCanBeClaimedAsDependent: depCase.depFiler } : {}),
        },
      );
      assert.equal(evalDep.calculable, false);
      assert.equal(legacyDep.finalEstimatedAnnualLiabilityCalculable, false);
      assert.equal(evalDep.taxBeforeCreditsCents, legacyDep.taxBeforeCreditsCents);
      assert.deepEqual(evalDep.missingFactKeys, [depCase.expectedKey]);
      assert.deepEqual(legacyDep.missingFactKeys, [depCase.expectedKey]);
    }

    // 3. Schedule SP Line 10 eligibility-income basis divergence:
    // PA compensation reduced below gross W-2 wages within Schedule SP range must fail closed (both pre-tax health & Box 16 < gross)
    const paHealthInRangeEval = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(10_000),
      federalTaxableIncomeCents: cents(0),
      w2GrossWagesCents: dollars(10_000),
      earnerWagesCents: [dollars(10_000)],
      qualifyingDependentCount: 0,
      qualifyingChildCount: 0,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        earners: [{ paSupportedPreTaxHealthDeductionsCents: dollars(2_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    const paHealthInRangeLegacy = estimateStandardW2StateIncomeTax2026(
      "PA",
      {
        taxYear: 2026,
        filingStatus: "single",
        geography: { residenceStateCode: "PA" },
        earners: [{ id: "one", annualW2WagesCents: dollars(10_000), stateSpecificFacts: { "PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents": dollars(2_000) } }],
        householdStateSpecificFacts: { "PA-2026-residency": "FULL_YEAR_RESIDENT" },
      },
      { qualifyingDependentCount: 0, qualifyingChildCount: 0, noUnsupportedPreTaxAdjustmentsConfirmed: true, taxpayerCanBeClaimedAsDependent: false },
    );
    assert.equal(paHealthInRangeEval.calculable, false);
    assert.equal(paHealthInRangeLegacy.finalEstimatedAnnualLiabilityCalculable, false);
    assert.equal(paHealthInRangeEval.taxBeforeCreditsCents, cents(24_560));
    assert.equal(paHealthInRangeLegacy.taxBeforeCreditsCents, cents(24_560));
    assert.deepEqual(paHealthInRangeEval.missingFactKeys, ["PA-2026-scheduleSpEligibilityIncome"]);
    assert.deepEqual(paHealthInRangeLegacy.missingFactKeys, ["PA-2026-scheduleSpEligibilityIncome"]);

    const paBox16ReducedEval = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(10_000),
      federalTaxableIncomeCents: cents(0),
      w2GrossWagesCents: dollars(10_000),
      earnerWagesCents: [dollars(10_000)],
      qualifyingDependentCount: 0,
      qualifyingChildCount: 0,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        earners: [{ paW2Box16CompensationCents: dollars(8_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(paBox16ReducedEval.calculable, false);
    assert.deepEqual(paBox16ReducedEval.missingFactKeys, ["PA-2026-scheduleSpEligibilityIncome"]);

    // Explicit $0 pre-tax deduction does NOT reduce wages below gross -> resolves cleanly (40% forgiveness for 6ch $65k >= $62,974 EITC ceiling)
    const paZeroHealthEval = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(65_000),
      federalTaxableIncomeCents: dollars(48_900),
      w2GrossWagesCents: dollars(65_000),
      earnerWagesCents: [dollars(65_000)],
      qualifyingDependentCount: 6,
      qualifyingChildCount: 6,
      fullYearResidentConfirmed: true,
      federalRuleset: candidateRuleset2026,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        earners: [{ paSupportedPreTaxHealthDeductionsCents: cents(0) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(paZeroHealthEval.calculable, true);
    assert.equal(paZeroHealthEval.estimatedTaxAfterCreditsCents, cents(119_730));

    // Pre-tax deduction above ceiling ($100k - $5k = $95k > $8,750) resolves cleanly to 0% forgiveness
    const paHealthAboveCeiling = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(83_900),
      w2GrossWagesCents: dollars(100_000),
      earnerWagesCents: [dollars(100_000)],
      qualifyingDependentCount: 0,
      qualifyingChildCount: 0,
      fullYearResidentConfirmed: true,
      federalRuleset: candidateRuleset2026,
      stateSpecificInputs: {
        earners: [{ paSupportedPreTaxHealthDeductionsCents: dollars(5_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(paHealthAboveCeiling.calculable, true);
    assert.equal(paHealthAboveCeiling.estimatedTaxAfterCreditsCents, cents(291_650));

    // 4. Ambiguous otherQualifyingDependents (qualifyingDependentCount > qualifyingChildCount)
    // Within expanded ceiling ($16,000 <= $6,500 + 1*$9,500 + $2,250) -> fail closed in both engines
    const paAmbiguousDepEval = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(16_000),
      federalTaxableIncomeCents: cents(0),
      w2GrossWagesCents: dollars(16_000),
      qualifyingDependentCount: 1,
      qualifyingChildCount: 0,
      taxpayerCanBeClaimedAsDependent: false,
      fullYearResidentConfirmed: true,
    });
    const paAmbiguousDepLegacy = estimateStandardW2StateIncomeTax2026(
      "PA",
      {
        taxYear: 2026,
        filingStatus: "single",
        geography: { residenceStateCode: "PA" },
        earners: [{ id: "one", annualW2WagesCents: dollars(16_000) }],
        householdStateSpecificFacts: { "PA-2026-residency": "FULL_YEAR_RESIDENT" },
      },
      { qualifyingDependentCount: 1, qualifyingChildCount: 0, noUnsupportedPreTaxAdjustmentsConfirmed: true, taxpayerCanBeClaimedAsDependent: false },
    );
    assert.equal(paAmbiguousDepEval.calculable, false);
    assert.equal(paAmbiguousDepLegacy.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(paAmbiguousDepEval.missingFactKeys, ["PA-2026-scheduleSpEligibleDependentChildrenCount"]);
    assert.deepEqual(paAmbiguousDepLegacy.missingFactKeys, ["PA-2026-scheduleSpEligibleDependentChildrenCount"]);

    // Above expanded Schedule SP ceiling AND above federal EITC ceiling ($70,000 > $62,974) -> resolves cleanly to 0% forgiveness
    const paOtherDepAboveCeiling = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(70_000),
      federalTaxableIncomeCents: dollars(53_900),
      w2GrossWagesCents: dollars(70_000),
      qualifyingDependentCount: 1,
      qualifyingChildCount: 0,
      taxpayerCanBeClaimedAsDependent: false,
      fullYearResidentConfirmed: true,
      federalRuleset: candidateRuleset2026,
    });
    assert.equal(paOtherDepAboveCeiling.calculable, true);
    assert.equal(paOtherDepAboveCeiling.nonrefundableCreditsCents, cents(0));
    assert.equal(paOtherDepAboveCeiling.estimatedTaxAfterCreditsCents, cents(214_900));

    // Out-of-bounds qualifyingChildCount > qualifyingDependentCount fails closed
    const paChildExceedsDep = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(20_000),
      federalTaxableIncomeCents: dollars(3_900),
      w2GrossWagesCents: dollars(20_000),
      qualifyingDependentCount: 1,
      qualifyingChildCount: 2,
      taxpayerCanBeClaimedAsDependent: false,
      fullYearResidentConfirmed: true,
    });
    assert.equal(paChildExceedsDep.calculable, false);
    assert.deepEqual(paChildExceedsDep.missingFactKeys, ["PA-2026-qualifyingChildCount"]);

    // 5. Malformed Schedule SP parameter handling fails closed
    const malformedParamVariants: readonly Readonly<Record<string, number | string | boolean>>[] = [
      { ...paPacket.stateSpecificParameters, scheduleSpStepDollars: 0 },
      { ...paPacket.stateSpecificParameters, scheduleSpStepPct: 120 },
      { ...paPacket.stateSpecificParameters, scheduleSpMaxPhaseoutDollars: 2_300 }, // not divisible by 250
      { ...paPacket.stateSpecificParameters, scheduleSpMaxPhaseoutDollars: 2_500 }, // 10*10% = 100% not < 100%
      { ...paPacket.stateSpecificParameters, scheduleSpMaxDependentChildren: -1 },
      { scheduleSpBaseSingleDollars: 6_500 }, // incomplete set
    ];
    for (const badParams of malformedParamVariants) {
      const badEval = evaluateAnnualStateIncomeTaxFromPacket(
        { ...paPacket, stateSpecificParameters: badParams },
        {
          taxYear: 2026,
          filingStatus: "single",
          federalAgiCents: dollars(8_000),
          federalTaxableIncomeCents: cents(0),
          w2GrossWagesCents: dollars(8_000),
          qualifyingDependentCount: 0,
          qualifyingChildCount: 0,
          taxpayerCanBeClaimedAsDependent: false,
          fullYearResidentConfirmed: true,
        },
      );
      assert.equal(badEval.calculable, false);
      assert.deepEqual(badEval.missingFactKeys, ["PA-2026-scheduleSpParameters"]);
    }

    // 6. Year-agnostic synthetic 2027 PA packet evaluates purely from packet data (including optional scheduleSpMaxDependentChildren)
    const syntheticPa2027: AnnualStateIncomeTaxParameterPacket = {
      ...paPacket,
      taxYear: 2027,
      stateSpecificParameters: {
        scheduleSpBaseSingleDollars: 7_000,
        scheduleSpBaseMfjDollars: 14_000,
        scheduleSpPerChildDollars: 10_000,
        scheduleSpStepDollars: 200,
        scheduleSpStepPct: 10,
        scheduleSpMaxPhaseoutDollars: 1_800,
        scheduleSpMaxDependentChildren: 9,
      },
    };
    // 10 children capped at 9 -> 100% threshold = $7,000 + 9*$10,000 = $97,000; $97,400 -> 2 steps -> 80% forgiveness
    const syntheticFederalRuleset2027 = {
      ...candidateRuleset2026,
      year: 2027,
      id: "us-federal-w2-2027-synthetic-candidate",
      version: "2027.1-synthetic",
      provenance: {
        rulesetId: "us-federal-w2-2027-synthetic-candidate",
        version: "2027.1-synthetic",
        source: "Synthetic 2027 rollover fixture",
      },
      federalEitcCompletedPhaseoutByStatusCents: {
        single: dollars(65_000),
        marriedFilingJointly: dollars(72_500),
        marriedFilingSeparately: dollars(65_000),
        headOfHousehold: dollars(65_000),
      },
    };
    const pa2027Eval = evaluateAnnualStateIncomeTaxFromPacket(syntheticPa2027, {
      taxYear: 2027,
      filingStatus: "single",
      federalAgiCents: dollars(97_400),
      federalTaxableIncomeCents: dollars(81_300),
      w2GrossWagesCents: dollars(97_400),
      qualifyingDependentCount: 10,
      qualifyingChildCount: 10,
      taxpayerCanBeClaimedAsDependent: false,
      fullYearResidentConfirmed: true,
      federalRuleset: syntheticFederalRuleset2027,
    });
    assert.equal(pa2027Eval.calculable, true);
    assert.equal(pa2027Eval.taxBeforeCreditsCents, cents(299_018));
    assert.equal(pa2027Eval.nonrefundableCreditsCents, cents(239_214));
    assert.equal(pa2027Eval.estimatedTaxAfterCreditsCents, cents(59_804));
  });
});
