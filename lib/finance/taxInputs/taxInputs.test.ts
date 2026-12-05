import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import {
  createCanonicalTaxRulesetV2,
  evaluateAnnualStateIncomeTaxFromPacket,
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
} from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import {
  getStateInputDiscrepanciesForState,
  getTimeSensitiveInputsRequiringReconfirmation,
  parseExplicitNonNegativeIntegerInput,
  parseExplicitNonNegativeMoneyCentsInput,
  parseExplicitTriStateBooleanInput,
  resolveApplicableStateInputs,
  STATE_INPUT_INTEGRATION_DISCREPANCIES,
  STATE_SPECIFIC_INPUT_CATALOG,
  stripTimeSensitiveInputsOnTaxYearChange,
} from "@/lib/finance/taxInputs";
import packet2026Json from "@/lib/finance/taxRules/packets/us-w2-income-payroll-2026.json";
import type {
  AnnualStateIncomeTaxParameterPacket,
  CanonicalTaxRulesetV1,
} from "@/lib/finance/taxRules/types";
import { validateCanonicalTaxRuleset } from "@/lib/finance/taxRules/validate";

const dollars = (amount: number): MoneyCents => Math.round(amount * 100) as MoneyCents;

function packetFor(stateCode: string): AnnualStateIncomeTaxParameterPacket {
  const found = PROVISIONAL_2026_STATE_PARAMETER_PACKETS.find((p) => p.stateCode === stateCode);
  assert.ok(found, `Expected 2026 packet for ${stateCode}`);
  return found;
}

describe("FIN-01-TAX-014A — State-Specific Tax Input Framework (Phase 1)", () => {
  it("distinguishes missing/blank inputs from explicitly entered zero and false", () => {
    assert.deepEqual(parseExplicitNonNegativeIntegerInput(""), { status: "missing" });
    assert.deepEqual(parseExplicitNonNegativeIntegerInput("   "), { status: "missing" });
    assert.deepEqual(parseExplicitNonNegativeIntegerInput("0"), { status: "value", value: 0 });
    assert.deepEqual(parseExplicitNonNegativeIntegerInput("2"), { status: "value", value: 2 });
    assert.equal(parseExplicitNonNegativeIntegerInput("-1").status, "invalid");
    assert.equal(parseExplicitNonNegativeIntegerInput("1.5").status, "invalid");

    assert.deepEqual(parseExplicitNonNegativeMoneyCentsInput(""), { status: "missing" });
    assert.deepEqual(parseExplicitNonNegativeMoneyCentsInput("0"), { status: "value", value: 0 });
    assert.deepEqual(parseExplicitNonNegativeMoneyCentsInput("0.00"), { status: "value", value: 0 });
    assert.deepEqual(parseExplicitNonNegativeMoneyCentsInput("1,250.50"), { status: "value", value: 125_050 });
    assert.equal(parseExplicitNonNegativeMoneyCentsInput("-10").status, "invalid");

    assert.deepEqual(parseExplicitTriStateBooleanInput(""), { status: "missing" });
    assert.deepEqual(parseExplicitTriStateBooleanInput("UNKNOWN"), { status: "missing" });
    assert.deepEqual(parseExplicitTriStateBooleanInput("NO"), { status: "value", value: false });
    assert.deepEqual(parseExplicitTriStateBooleanInput("YES"), { status: "value", value: true });
    assert.equal(parseExplicitTriStateBooleanInput("MAYBE").status, "invalid");
  });

  it("enforces Product Option 1 placement groups and live runtime-authorization visibility gating", () => {
    assert.equal(STATE_SPECIFIC_INPUT_CATALOG.dependentUnderSixCount.displayGroup, "inlineHouseholdDependents");
    assert.equal(
      STATE_SPECIFIC_INPUT_CATALOG.firstTimeAdditionalDependentChildCount.displayGroup,
      "inlineHouseholdDependents",
    );
    assert.equal(STATE_SPECIFIC_INPUT_CATALOG.taxpayerCanBeClaimedAsDependent.displayGroup, "advancedTaxDetails");
    assert.equal(STATE_SPECIFIC_INPUT_CATALOG.paW2Box16CompensationCents.displayGroup, "advancedTaxDetails");
    assert.equal(
      STATE_SPECIFIC_INPUT_CATALOG.paSupportedPreTaxHealthDeductionsCents.displayGroup,
      "advancedTaxDetails",
    );

    // Live default (includeUnauthorizedPackets: false) surfaces ZERO fields while all 51 packets remain NOT_AUTHORIZED
    const liveDefault = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["SC", "IN", "PA", "NY"],
      taxYear: 2026,
      filingStatus: "single",
      qualifyingDependentCount: 2,
      qualifyingChildCount: 2,
      earnerCount: 2,
      userEntitlementTier: "pro",
    });
    assert.equal(liveDefault.fields.length, 0);

    // Preview/test mode (includeUnauthorizedPackets: true) resolves deduplicated multi-state union cleanly
    const multiState = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["SC", "IN", "TX", "PA", "NY", "WI"],
      taxYear: 2026,
      filingStatus: "single",
      qualifyingDependentCount: 2,
      qualifyingChildCount: 2,
      earnerCount: 2,
      userEntitlementTier: "pro",
      includeUnauthorizedPackets: true,
    });
    assert.deepEqual(
      multiState.inlineHouseholdDependentFields.map((f) => f.key),
      ["dependentUnderSixCount", "firstTimeAdditionalDependentChildCount"],
    );
    assert.deepEqual(
      multiState.advancedTaxDetailsFields.map((f) => f.key),
      ["paW2Box16CompensationCents", "paSupportedPreTaxHealthDeductionsCents", "taxpayerCanBeClaimedAsDependent"],
    );
    const depFilerField = multiState.advancedTaxDetailsFields.find(
      (f) => f.key === "taxpayerCanBeClaimedAsDependent",
    )!;
    assert.deepEqual(depFilerField.applicableStateCodes, ["PA", "NY", "WI"]);
    assert.equal(depFilerField.requirementMode, "REQUIRED_FOR_CALCULATION");

    // PA alone surfaces taxpayerCanBeClaimedAsDependent as OPTIONAL_OVERRIDE in Advanced Tax Details (single & MFJ)
    const paOnlySingle = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["PA"],
      taxYear: 2026,
      filingStatus: "single",
      earnerCount: 1,
      userEntitlementTier: "pro",
      includeUnauthorizedPackets: true,
    });
    const paDepField = paOnlySingle.advancedTaxDetailsFields.find(
      (f) => f.key === "taxpayerCanBeClaimedAsDependent",
    );
    assert.ok(paDepField, "PA single must surface taxpayerCanBeClaimedAsDependent in Advanced Tax Details");
    assert.equal(paDepField.requirementMode, "OPTIONAL_OVERRIDE");
    assert.equal(paOnlySingle.hasEntitlementGatedRequiredInputs, false);
    const paBox16 = multiState.advancedTaxDetailsFields.find((f) => f.key === "paW2Box16CompensationCents")!;
    assert.equal(paBox16.earnerSlotCount, 2);
    assert.equal(multiState.hasEntitlementGatedRequiredInputs, false);

    // Free-tier entitlement preservation: flags gated required inputs so incomplete estimates are never presented as complete
    const freeTier = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["SC", "IN"],
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      qualifyingDependentCount: 1,
      qualifyingChildCount: 1,
      userEntitlementTier: "free",
      includeUnauthorizedPackets: true,
    });
    assert.equal(freeTier.hasEntitlementGatedRequiredInputs, true);
    assert.deepEqual(freeTier.entitlementBlockedKeys, [
      "dependentUnderSixCount",
      "firstTimeAdditionalDependentChildCount",
    ]);

    // Head of household excludes dependent-filer question (statutorily incompatible) and SC hides under-6 when dependents === 0
    const hohZeroDeps = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["SC", "IN", "NY", "WI", "WV"],
      taxYear: 2026,
      filingStatus: "headOfHousehold",
      qualifyingDependentCount: 0,
      qualifyingChildCount: 0,
      userEntitlementTier: "pro",
      includeUnauthorizedPackets: true,
    });
    assert.equal(hohZeroDeps.fields.length, 0);
  });

  it("preserves South Carolina statutory publication blocker AND evaluates data-driven under-6 exemptions once published", () => {
    const sc2026 = packetFor("SC");

    // 1. 2026 SC with dependents and missing dependentUnderSixCount fails closed with BOTH statutory keys
    const scMissingBoth = evaluateAnnualStateIncomeTaxFromPacket(sc2026, {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(67_800),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 2,
      fullYearResidentConfirmed: true,
    });
    assert.equal(scMissingBoth.calculable, false);
    assert.deepEqual(scMissingBoth.missingFactKeys, [
      "SC-2026-publishedDependentExemption",
      "SC-2026-dependentUnderSixCount",
    ]);

    // 2. 2026 SC with explicit valid dependentUnderSixCount STILL fails closed on unpublished SCDOR exemption
    const scProvidedUnderSix = evaluateAnnualStateIncomeTaxFromPacket(sc2026, {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(67_800),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 2,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: { household: { dependentUnderSixCount: 1 }, confirmedForTaxYear: 2026 },
    });
    assert.equal(scProvidedUnderSix.calculable, false);
    assert.deepEqual(scProvidedUnderSix.missingFactKeys, ["SC-2026-publishedDependentExemption"]);

    // 3. Synthetic published SC packet (zero hardcoded numbers in evaluator) enforces missing-vs-zero & doubled under-6 exemption
    const syntheticPublishedSc: AnnualStateIncomeTaxParameterPacket = {
      ...sc2026,
      dependentExemptionCents: dollars(5_000),
      stateSpecificParameters: {
        ...sc2026.stateSpecificParameters,
        failClosedWhenDependentsPresent: false,
        dependentUnderSixAdditionalExemptionCents: dollars(5_000),
      },
    };

    // Missing dependentUnderSixCount MUST fail closed (never silently coerced to 0)
    const missingUnderSix = evaluateAnnualStateIncomeTaxFromPacket(syntheticPublishedSc, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(40_000),
      federalTaxableIncomeCents: dollars(23_900),
      w2GrossWagesCents: dollars(40_000),
      qualifyingDependentCount: 2,
      fullYearResidentConfirmed: true,
    });
    assert.equal(missingUnderSix.calculable, false);
    assert.deepEqual(missingUnderSix.missingFactKeys, ["SC-2026-dependentUnderSixCount"]);

    // Explicit 0 under-6: $40k AGI - $15k std ded - (2 * $5k) = $15k taxable
    const explicitZero = evaluateAnnualStateIncomeTaxFromPacket(syntheticPublishedSc, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(40_000),
      federalTaxableIncomeCents: dollars(23_900),
      w2GrossWagesCents: dollars(40_000),
      qualifyingDependentCount: 2,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: { household: { dependentUnderSixCount: 0 }, confirmedForTaxYear: 2026 },
    });
    assert.equal(explicitZero.calculable, true);
    assert.equal(explicitZero.taxableIncomeCents, dollars(15_000));

    // Explicit 1 under-6: $40k AGI - $15k std ded - (2 * $5k + 1 * $5k) = $10k taxable
    const explicitOne = evaluateAnnualStateIncomeTaxFromPacket(syntheticPublishedSc, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(40_000),
      federalTaxableIncomeCents: dollars(23_900),
      w2GrossWagesCents: dollars(40_000),
      qualifyingDependentCount: 2,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: { household: { dependentUnderSixCount: 1 }, confirmedForTaxYear: 2026 },
    });
    assert.equal(explicitOne.calculable, true);
    assert.equal(explicitOne.taxableIncomeCents, dollars(10_000));

    // Exceeding qualifyingDependentCount fails closed
    const outOfBounds = evaluateAnnualStateIncomeTaxFromPacket(syntheticPublishedSc, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(40_000),
      federalTaxableIncomeCents: dollars(23_900),
      w2GrossWagesCents: dollars(40_000),
      qualifyingDependentCount: 2,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: { household: { dependentUnderSixCount: 3 }, confirmedForTaxYear: 2026 },
    });
    assert.equal(outOfBounds.calculable, false);
    assert.deepEqual(outOfBounds.missingFactKeys, ["SC-2026-dependentUnderSixCount"]);
  });

  it("never silently converts missing required facts to zero (IN) or false (NY/WI)", () => {
    // Indiana with qualifyingChildCount > 0 and omitted firstTimeAdditionalDependentChildCount MUST fail closed
    const inMissing = evaluateAnnualStateIncomeTaxFromPacket(packetFor("IN"), {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(67_800),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 1,
      qualifyingChildCount: 1,
      fullYearResidentConfirmed: true,
    });
    assert.equal(inMissing.calculable, false);
    assert.deepEqual(inMissing.missingFactKeys, ["IN-2026-firstTimeAdditionalDependentChildCount"]);

    // Indiana with explicit 0 calculates cleanly when bound annual federal EITC thresholds are provided
    const inExplicitZero = evaluateAnnualStateIncomeTaxFromPacket(packetFor("IN"), {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(67_800),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 1,
      qualifyingChildCount: 1,
      fullYearResidentConfirmed: true,
      federalEitcCompletedPhaseoutByStatusCents: FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
      stateSpecificInputs: { household: { firstTimeAdditionalDependentChildCount: 0 }, confirmedForTaxYear: 2026 },
    });
    assert.equal(inExplicitZero.calculable, true);
    assert.equal(inExplicitZero.taxableIncomeCents, dollars(100_000 - 2_000 - 1_000 - 1_500));

    // NY single with omitted taxpayerCanBeClaimedAsDependent MUST fail closed; NY MFJ does NOT require it
    const nySingleMissing = evaluateAnnualStateIncomeTaxFromPacket(packetFor("NY"), {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(50_000),
      federalTaxableIncomeCents: dollars(33_900),
      w2GrossWagesCents: dollars(50_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(nySingleMissing.calculable, false);
    assert.deepEqual(nySingleMissing.missingFactKeys, ["NY-2026-taxpayerCanBeClaimedAsDependent"]);

    const nyMfjNotRequired = evaluateAnnualStateIncomeTaxFromPacket(packetFor("NY"), {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(67_800),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
    });
    assert.equal(nyMfjNotRequired.calculable, true);
  });

  it("supports per-earner PA compensation overrides, mutual exclusion, and earner wage bounds", () => {
    const pa = packetFor("PA");

    // Dual-earner: Earner 1 uses Box 16 ($94k), Earner 2 uses pre-tax health deduction ($3k off $60k = $57k) -> $151k PA compensation
    const paDual = evaluateAnnualStateIncomeTaxFromPacket(pa, {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(160_000),
      federalTaxableIncomeCents: dollars(127_800),
      w2GrossWagesCents: dollars(160_000),
      earnerWagesCents: [dollars(100_000), dollars(60_000)],
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      federalEitcCompletedPhaseoutByStatusCents: FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
      stateSpecificInputs: {
        earners: [
          { paW2Box16CompensationCents: dollars(94_000) },
          { paSupportedPreTaxHealthDeductionsCents: dollars(3_000) },
        ],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(paDual.calculable, true);
    assert.equal(paDual.taxableIncomeCents, dollars(151_000));

    // Mutual exclusion on same earner fails closed
    const paConflict = evaluateAnnualStateIncomeTaxFromPacket(pa, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(83_900),
      w2GrossWagesCents: dollars(100_000),
      earnerWagesCents: [dollars(100_000)],
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: {
        earners: [
          {
            paW2Box16CompensationCents: dollars(95_000),
            paSupportedPreTaxHealthDeductionsCents: dollars(5_000),
          },
        ],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(paConflict.calculable, false);
    assert.ok(paConflict.missingFactKeys.includes("PA-2026-paW2Box16CompensationCents:earner-1"));

    // Pre-tax deduction exceeding earner wages fails closed
    const paExceedsWages = evaluateAnnualStateIncomeTaxFromPacket(pa, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(50_000),
      federalTaxableIncomeCents: dollars(33_900),
      w2GrossWagesCents: dollars(50_000),
      earnerWagesCents: [dollars(50_000)],
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: {
        earners: [{ paSupportedPreTaxHealthDeductionsCents: dollars(55_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(paExceedsWages.calculable, false);
    assert.deepEqual(paExceedsWages.missingFactKeys, [
      "PA-2026-paSupportedPreTaxHealthDeductionsCents:earner-1",
    ]);
  });

  it("requires explicit reconfirmation of time-sensitive facts on tax-year change", () => {
    const in2027: AnnualStateIncomeTaxParameterPacket = {
      ...packetFor("IN"),
      taxYear: 2027,
    };
    const staleBundle = {
      household: { firstTimeAdditionalDependentChildCount: 1 },
      confirmedForTaxYear: 2026,
    } as const;

    const flagged = getTimeSensitiveInputsRequiringReconfirmation([in2027], 2027, staleBundle);
    assert.deepEqual(flagged, ["firstTimeAdditionalDependentChildCount"]);

    // Evaluator MUST reject stale 2026-confirmed time-sensitive fact when evaluating 2027
    const staleEval = evaluateAnnualStateIncomeTaxFromPacket(in2027, {
      taxYear: 2027,
      filingStatus: "marriedFilingJointly",
      federalAgiCents: dollars(100_000),
      federalTaxableIncomeCents: dollars(67_800),
      w2GrossWagesCents: dollars(100_000),
      qualifyingDependentCount: 1,
      qualifyingChildCount: 1,
      fullYearResidentConfirmed: true,
      stateSpecificInputs: staleBundle,
    });
    assert.equal(staleEval.calculable, false);
    assert.deepEqual(staleEval.missingFactKeys, ["IN-2027-firstTimeAdditionalDependentChildCount"]);

    // Rollover stripper clears stale time-sensitive facts cleanly for 2027 re-entry
    const rolled = stripTimeSensitiveInputsOnTaxYearChange([in2027], 2027, staleBundle);
    assert.deepEqual(rolled.clearedKeys, ["firstTimeAdditionalDependentChildCount"]);
    assert.equal(rolled.bundle.confirmedForTaxYear, 2027);
    assert.equal(rolled.bundle.household, undefined);
  });

  it("rejects V2 ruleset packets missing mandatory requiredInputs declarations for dependent calculation methods", () => {
    const v1Base = validateCanonicalTaxRuleset(packet2026Json);
    assert.equal(v1Base.ok, true);
    if (!v1Base.ok) return;

    const makeWithMutation = (
      stateCode: string,
      mutate: (packet: AnnualStateIncomeTaxParameterPacket) => AnnualStateIncomeTaxParameterPacket,
    ) =>
      createCanonicalTaxRulesetV2(
        v1Base.value as CanonicalTaxRulesetV1,
        PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((p) => (p.stateCode === stateCode ? mutate(p) : p)),
      );

    // Stripping SC requiredInputs must fail validation
    const badSc = validateCanonicalTaxRuleset(
      makeWithMutation("SC", ({ requiredInputs: _removed, ...rest }) => rest),
    );
    assert.equal(badSc.ok, false);
    if (!badSc.ok) assert.ok(badSc.errors.some((e) => /dependentUnderSixCount/.test(e.message)));

    // Stripping IN requiredInputs must fail validation
    const badIn = validateCanonicalTaxRuleset(
      makeWithMutation("IN", ({ requiredInputs: _removed, ...rest }) => rest),
    );
    assert.equal(badIn.ok, false);
    if (!badIn.ok) {
      assert.ok(badIn.errors.some((e) => /firstTimeAdditionalDependentChildCount/.test(e.message)));
    }

    // Stripping WI dependent-filer declaration must fail validation
    const badWi = validateCanonicalTaxRuleset(
      makeWithMutation("WI", ({ requiredInputs: _removed, ...rest }) => rest),
    );
    assert.equal(badWi.ok, false);
    if (!badWi.ok) {
      assert.ok(badWi.errors.some((e) => /taxpayerCanBeClaimedAsDependent/.test(e.message)));
    }

    // Stripping PA STATE_MODIFIED_WAGES & Schedule SP declarations must fail validation
    const badPa = validateCanonicalTaxRuleset(
      makeWithMutation("PA", ({ requiredInputs: _removed, ...rest }) => rest),
    );
    assert.equal(badPa.ok, false);
    if (!badPa.ok) {
      assert.ok(badPa.errors.some((e) => /STATE_MODIFIED_WAGES/.test(e.message)));
      assert.ok(badPa.errors.some((e) => /Schedule SP.*taxpayerCanBeClaimedAsDependent/.test(e.message)));
    }

    // Malformed PA Schedule SP parameters must fail V2 schema validation
    const badPaParams = validateCanonicalTaxRuleset(
      makeWithMutation("PA", (packet) => ({
        ...packet,
        stateSpecificParameters: { ...packet.stateSpecificParameters, scheduleSpStepDollars: 0 },
      })),
    );
    assert.equal(badPaParams.ok, false);
    if (!badPaParams.ok) {
      assert.ok(badPaParams.errors.some((e) => /Schedule SP tax forgiveness requires all six valid integer parameters/.test(e.message)));
    }
  });

  it("records AZ, PA Schedule SP, PA WPTC, and IN EITC engineering discrepancies as RESOLVED while preserving statutory/attestation blockers", () => {
    const azDiscrepancies = getStateInputDiscrepanciesForState("AZ", 2026);
    assert.equal(azDiscrepancies.length, 1);
    assert.equal(azDiscrepancies[0].id, "AZ-DEP-CREDIT-DISCREPANCY-2026");
    assert.equal(azDiscrepancies[0].status, "RESOLVED");
    assert.equal(azDiscrepancies[0].blocksRuntimeAuthorization, false);
    assert.equal(azDiscrepancies[0].resolvedInTaskId, "FIN-01-TAX-015A");

    const paDiscrepancies = getStateInputDiscrepanciesForState("PA", 2026);
    assert.equal(paDiscrepancies.length, 2);

    const paScheduleSp = STATE_INPUT_INTEGRATION_DISCREPANCIES.find(
      (item) => item.stateCode === "PA" && item.id === "PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026",
    );
    assert.ok(paScheduleSp);
    assert.equal(paScheduleSp.status, "RESOLVED");
    assert.equal(paScheduleSp.blocksRuntimeAuthorization, false);
    assert.equal(paScheduleSp.resolvedInTaskId, "FIN-01-TAX-015B.2");

    const paWptc = STATE_INPUT_INTEGRATION_DISCREPANCIES.find(
      (item) => item.stateCode === "PA" && item.id === "PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026",
    );
    assert.ok(paWptc);
    assert.equal(paWptc.status, "RESOLVED");
    assert.equal(paWptc.severity, "HIGH");
    assert.equal(paWptc.blocksRuntimeAuthorization, false);
    assert.equal(paWptc.resolvedInTaskId, "FIN-01-TAX-015C.2");
    assert.match(paWptc.requiredRemediation, /external tax reviewer attestation/i);

    const inEitc = STATE_INPUT_INTEGRATION_DISCREPANCIES.find(
      (item) => item.stateCode === "IN" && item.id === "IN-EITC-V2-PARITY-DISCREPANCY-2026",
    );
    assert.ok(inEitc);
    assert.equal(inEitc.status, "RESOLVED");
    assert.equal(inEitc.resolvedInTaskId, "FIN-01-TAX-015C.2");
  });
});
