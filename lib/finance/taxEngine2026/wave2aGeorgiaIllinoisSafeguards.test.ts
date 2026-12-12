import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { prepareInactive2026V4Wave1CandidateRuleset } from "@/lib/finance/taxRules/candidate2026Wave1";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";
import { validateCanonicalTaxRuleset } from "@/lib/finance/taxRules/validate";
import { evaluateAnnualStateIncomeTaxFromPacket } from "./annualStateTaxEvaluator";
import {
  GA_2026_LOW_INCOME_CREDIT_MISSING_FACT_KEY,
  IL_2026_EITC_MISSING_FACT_KEY,
  WAVE2A_SAFEGUARDED_2026_STATE_PARAMETER_PACKETS,
  applyWave2aGeorgiaAndIllinoisSafeguards,
} from "./wave2aSafeguardedPackets2026";

const EXPECTED_PUBLISHED_2026_4_CANONICAL_SHA =
  "284f0abde303df8c8afce4762c0d8ab546fc1b38cd61fb42e4853376c8dc6d65";

describe("FIN-01-TAX-018C.2C — Georgia & Illinois V2 Tax Safeguards", () => {
  it("preserves immutable ruleset 2026.4 canonical hash, keeps safeguarded packets NOT_AUTHORIZED, and passes structural V2 validation", () => {
    const v4 = prepareInactive2026V4Wave1CandidateRuleset();
    assert.equal(v4.canonicalSha256, EXPECTED_PUBLISHED_2026_4_CANONICAL_SHA);

    const gaPacket = WAVE2A_SAFEGUARDED_2026_STATE_PARAMETER_PACKETS.find((p) => p.stateCode === "GA")!;
    const ilPacket = WAVE2A_SAFEGUARDED_2026_STATE_PARAMETER_PACKETS.find((p) => p.stateCode === "IL")!;
    assert.equal(gaPacket.runtimeAuthorization, "NOT_AUTHORIZED");
    assert.equal(gaPacket.reviewerAttested, false);
    assert.equal(ilPacket.runtimeAuthorization, "NOT_AUTHORIZED");
    assert.equal(ilPacket.reviewerAttested, false);

    // Verify safeguarded overlay validates cleanly as a CanonicalTaxRulesetV2
    const overlaidV2 = {
      ...v4.ruleset,
      stateIncomeTaxRulesets: applyWave2aGeorgiaAndIllinoisSafeguards(
        v4.ruleset.stateIncomeTaxRulesets,
      ),
    };
    const validation = validateCanonicalTaxRuleset(overlaidV2);
    assert.equal(validation.ok, true);
  });

  it("enforces Georgia < $20,000 AGI low-income credit fail-closed boundary while calculating >= $20,000 AGI accurately", () => {
    const gaPacket = WAVE2A_SAFEGUARDED_2026_STATE_PARAMETER_PACKETS.find((p) => p.stateCode === "GA")!;

    // Below $20,000 ($18,000 and $19,999.99) -> fails closed, retains taxBeforeCreditsCents
    const at18k = evaluateAnnualStateIncomeTaxFromPacket(gaPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 1_800_000 as MoneyCents,
      federalTaxableIncomeCents: 190_000 as MoneyCents,
      w2GrossWagesCents: 1_800_000 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalIncomeBasisComplete: true,
    });
    assert.equal(at18k.calculable, false);
    assert.equal(at18k.estimatedTaxAfterCreditsCents, null);
    assert.equal(at18k.taxBeforeCreditsCents, 14_970); // ($18,000 - $15,000) * 4.99%
    assert.deepEqual(at18k.missingFactKeys, [GA_2026_LOW_INCOME_CREDIT_MISSING_FACT_KEY]);

    const at19999_99 = evaluateAnnualStateIncomeTaxFromPacket(gaPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 1_999_999 as MoneyCents,
      federalTaxableIncomeCents: 389_999 as MoneyCents,
      w2GrossWagesCents: 1_999_999 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalIncomeBasisComplete: true,
    });
    assert.equal(at19999_99.calculable, false);
    assert.equal(at19999_99.estimatedTaxAfterCreditsCents, null);
    assert.deepEqual(at19999_99.missingFactKeys, [GA_2026_LOW_INCOME_CREDIT_MISSING_FACT_KEY]);

    // Exact boundary $20,000 -> calculable
    const at20k = evaluateAnnualStateIncomeTaxFromPacket(gaPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 2_000_000 as MoneyCents,
      federalTaxableIncomeCents: 390_000 as MoneyCents,
      w2GrossWagesCents: 2_000_000 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalIncomeBasisComplete: true,
    });
    assert.equal(at20k.calculable, true);
    assert.equal(at20k.estimatedTaxAfterCreditsCents, 24_950); // ($20,000 - $15,000) * 4.99%

    // $100,000 Single + 1 dependent -> ($100,000 - $15,000 - $5,000) * 4.99% = $3,992.00
    const at100kWithDep = evaluateAnnualStateIncomeTaxFromPacket(gaPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 10_000_000 as MoneyCents,
      federalTaxableIncomeCents: 8_390_000 as MoneyCents,
      w2GrossWagesCents: 10_000_000 as MoneyCents,
      qualifyingDependentCount: 1,
      fullYearResidentConfirmed: true,
      federalIncomeBasisComplete: true,
    });
    assert.equal(at100kWithDep.calculable, true);
    assert.equal(at100kWithDep.estimatedTaxAfterCreditsCents, 399_200);

    // Incomplete federal income basis -> fails closed even at $100k
    const incompleteBasis = evaluateAnnualStateIncomeTaxFromPacket(gaPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 10_000_000 as MoneyCents,
      federalTaxableIncomeCents: 8_390_000 as MoneyCents,
      w2GrossWagesCents: 10_000_000 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalIncomeBasisComplete: false,
    });
    assert.equal(incompleteBasis.calculable, false);
    assert.deepEqual(incompleteBasis.missingFactKeys, [GA_2026_LOW_INCOME_CREDIT_MISSING_FACT_KEY]);

    // Unconfirmed residency & cross-state work -> fail closed
    assert.equal(
      evaluateAnnualStateIncomeTaxFromPacket(gaPacket, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: 10_000_000 as MoneyCents,
        federalTaxableIncomeCents: 8_390_000 as MoneyCents,
        w2GrossWagesCents: 10_000_000 as MoneyCents,
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: false,
        federalIncomeBasisComplete: true,
      }).calculable,
      false,
    );
    assert.equal(
      evaluateAnnualStateIncomeTaxFromPacket(gaPacket, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: 10_000_000 as MoneyCents,
        federalTaxableIncomeCents: 8_390_000 as MoneyCents,
        w2GrossWagesCents: 10_000_000 as MoneyCents,
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: true,
        workStateCode: "NC",
        federalIncomeBasisComplete: true,
      }).calculable,
      false,
    );
  });

  it("enforces Illinois EITC & Expanded EIC fail-closed guard below 2026 federal EITC phaseout ceilings and preserves $250k/$500k exemption cliff", () => {
    const v4 = prepareInactive2026V4Wave1CandidateRuleset();
    const federalRuleset2026V4 = toTakeHomePayTaxRuleset(v4.ruleset);
    const ilPacket = WAVE2A_SAFEGUARDED_2026_STATE_PARAMETER_PACKETS.find((p) => p.stateCode === "IL")!;

    // Single at $30,000 and $62,973.99 ($0.01 below completed phaseout) -> fails closed for IL EIC / Expanded EIC
    for (const agiCents of [3_000_000, 6_297_399]) {
      const res = evaluateAnnualStateIncomeTaxFromPacket(ilPacket, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: agiCents as MoneyCents,
        federalTaxableIncomeCents: Math.max(0, agiCents - 1_610_000) as MoneyCents,
        w2GrossWagesCents: agiCents as MoneyCents,
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: true,
        federalRuleset: federalRuleset2026V4,
        federalIncomeBasisComplete: true,
      });
      assert.equal(res.calculable, false);
      assert.equal(res.estimatedTaxAfterCreditsCents, null);
      assert.ok(res.taxBeforeCreditsCents !== null && res.taxBeforeCreditsCents > 0);
      assert.deepEqual(res.missingFactKeys, [IL_2026_EITC_MISSING_FACT_KEY]);
    }

    // Single at exact completed phaseout $62,974.00 -> calculable: ($62,974 - $2,925) * 4.95% = $2,972.43
    const singleAtCeiling = evaluateAnnualStateIncomeTaxFromPacket(ilPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 6_297_400 as MoneyCents,
      federalTaxableIncomeCents: 4_687_400 as MoneyCents,
      w2GrossWagesCents: 6_297_400 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalRuleset: federalRuleset2026V4,
      federalIncomeBasisComplete: true,
    });
    assert.equal(singleAtCeiling.calculable, true);
    assert.equal(singleAtCeiling.estimatedTaxAfterCreditsCents, 297_243);

    // MFJ at $70,243.99 ($0.01 below ceiling) -> fails closed; at exact $70,244.00 -> calculable
    const mfjBelowCeiling = evaluateAnnualStateIncomeTaxFromPacket(ilPacket, {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: 7_024_399 as MoneyCents,
      federalTaxableIncomeCents: 3_804_399 as MoneyCents,
      w2GrossWagesCents: 7_024_399 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalRuleset: federalRuleset2026V4,
      federalIncomeBasisComplete: true,
    });
    assert.equal(mfjBelowCeiling.calculable, false);
    assert.deepEqual(mfjBelowCeiling.missingFactKeys, [IL_2026_EITC_MISSING_FACT_KEY]);

    const mfjAtCeiling = evaluateAnnualStateIncomeTaxFromPacket(ilPacket, {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: 7_024_400 as MoneyCents,
      federalTaxableIncomeCents: 3_804_400 as MoneyCents,
      w2GrossWagesCents: 7_024_400 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalRuleset: federalRuleset2026V4,
      federalIncomeBasisComplete: true,
    });
    assert.equal(mfjAtCeiling.calculable, true);
    assert.equal(mfjAtCeiling.estimatedTaxAfterCreditsCents, 318_750); // ($70,244 - $5,850) * 4.95%

    // Exemption AGI cliff: $250,000 gets $2,925 exemption; $250,001 loses exemption
    const at250k = evaluateAnnualStateIncomeTaxFromPacket(ilPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 25_000_000 as MoneyCents,
      federalTaxableIncomeCents: 23_390_000 as MoneyCents,
      w2GrossWagesCents: 25_000_000 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalRuleset: federalRuleset2026V4,
      federalIncomeBasisComplete: true,
    });
    assert.equal(at250k.calculable, true);
    assert.equal(at250k.estimatedTaxAfterCreditsCents, 1_223_021); // ($250,000 - $2,925) * 4.95%

    const above250k = evaluateAnnualStateIncomeTaxFromPacket(ilPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 25_000_100 as MoneyCents,
      federalTaxableIncomeCents: 23_390_100 as MoneyCents,
      w2GrossWagesCents: 25_000_100 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalRuleset: federalRuleset2026V4,
      federalIncomeBasisComplete: true,
    });
    assert.equal(above250k.calculable, true);
    assert.equal(above250k.estimatedTaxAfterCreditsCents, 1_237_505); // $250,001 * 4.95%

    // Missing federal ruleset -> fails closed even at $100,000
    const missingFed = evaluateAnnualStateIncomeTaxFromPacket(ilPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: 10_000_000 as MoneyCents,
      federalTaxableIncomeCents: 8_390_000 as MoneyCents,
      w2GrossWagesCents: 10_000_000 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalRuleset: null,
      federalIncomeBasisComplete: true,
    });
    assert.equal(missingFed.calculable, false);
    assert.deepEqual(missingFed.missingFactKeys, [IL_2026_EITC_MISSING_FACT_KEY]);
  });
});
