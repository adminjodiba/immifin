import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  inspectSavedScenarioForLoad,
  parseTakeHomePaySavingsScenarioInputStructure,
  TAKE_HOME_PAY_SAVINGS_SCENARIO_SCHEMA_VERSION,
  validateTakeHomePaySavingsScenarioInput,
  type SavedScenario,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import {
  calculateTakeHomePay,
  calculateTakeHomePayWithTrustedAuthorizationProvider,
} from "@/lib/finance/takeHomePay/calculate";
import {
  calculateSavedScenarioComparison,
  calculateTakeHomePayComparison,
} from "@/lib/finance/takeHomePay/comparison";
import { createTrustedPublishedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/publishedTrustedTaxAuthorization";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import { FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import {
  createCanonicalTaxRulesetV2,
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
} from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import packet2026Json from "@/lib/finance/taxRules/packets/us-w2-income-payroll-2026.json";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";
import type {
  AnnualStateIncomeTaxParameterPacket,
  CanonicalTaxRulesetV1,
  CanonicalTaxRulesetV2,
} from "@/lib/finance/taxRules/types";
import { validateCanonicalTaxRuleset } from "@/lib/finance/taxRules/validate";

const cents = (value: number): MoneyCents => value as MoneyCents;
const dollars = (value: number): MoneyCents => Math.round(value * 100) as MoneyCents;

function baseScenarioInput(
  overrides: Partial<TakeHomePaySavingsScenarioInput> = {},
): TakeHomePaySavingsScenarioInput {
  return {
    taxYear: 2026,
    filingStatus: "single",
    stateCode: "TX",
    earner1AnnualW2IncomeCents: 100_000_00,
    earner2AnnualW2IncomeCents: null,
    monthlyHousingCents: 2_000_00,
    monthlyLivingExpensesCents: 1_500_00,
    expenseBreakdownCents: {
      food: 500_00,
      transportation: 300_00,
      utilities: 200_00,
      childcare: 0,
      healthcare: 200_00,
      other: 300_00,
    },
    fullYearResidentConfirmed: true,
    ...overrides,
  };
}

function buildAuthorizedV2Fixture(
  authorizedStates: readonly string[],
  mutatePacket?: (packet: AnnualStateIncomeTaxParameterPacket) => AnnualStateIncomeTaxParameterPacket,
) {
  const v1 = validateCanonicalTaxRuleset(packet2026Json);
  assert.equal(v1.ok, true);
  if (!v1.ok) throw new Error("Expected valid 2026 v1 seed.");
  const packets = PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((packet) => {
    const mutated = mutatePacket ? mutatePacket(packet) : packet;
    if (authorizedStates.includes(mutated.stateCode)) {
      return { ...mutated, runtimeAuthorization: "AUTHORIZED" as const, reviewerAttested: true };
    }
    return mutated;
  });
  const v2: CanonicalTaxRulesetV2 = createCanonicalTaxRulesetV2(v1.value as CanonicalTaxRulesetV1, packets, {
    federalEitcCompletedPhaseoutByStatusCents: FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
  });
  const validated = validateCanonicalTaxRuleset(v2);
  assert.equal(validated.ok, true, validated.ok ? "" : JSON.stringify(validated.errors));
  if (!validated.ok) throw new Error("Expected valid authorized V2 test fixture.");

  const provider = createTrustedPublishedTaxAuthorizationProvider({
    taxYear: 2026,
    decisions: authorizedStates.map((stateCode) => {
      const p = packets.find((candidate) => candidate.stateCode === stateCode)!;
      return {
        jurisdiction: stateCode as "IN" | "NY" | "PA" | "SC" | "TX",
        component: "stateIndividualIncomeTax",
        evidencePacket: { sha256: p.evidencePacketSha256! },
        acceptanceRecord: null,
        reviewerAttestation: {
          required: true,
          attested: true,
          reviewerId: "phase2-test-reviewer",
          reviewedAt: "2026-12-02T12:00:00.000Z",
        },
        productionUseAuthorized: true,
      };
    }),
  });

  return {
    ruleset: toTakeHomePayTaxRuleset(validated.value),
    provider,
  };
}

describe("FIN-01-TAX-014B — State-Specific Tax Input Framework (Phase 2)", () => {
  it("preserves backward compatibility with legacy saved scenarios lacking stateSpecificInputs", () => {
    const legacyInput = baseScenarioInput({ stateCode: "AK", qualifyingChildrenUnder17: 1 });
    const parsed = parseTakeHomePaySavingsScenarioInputStructure(legacyInput);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.input.stateSpecificInputs, undefined);

    const validated = validateTakeHomePaySavingsScenarioInput(legacyInput, null, { tier: "pro" });
    assert.equal(validated.ok, true);
    if (!validated.ok) return;
    assert.equal(validated.calculation.schemaVersion, TAKE_HOME_PAY_SAVINGS_SCENARIO_SCHEMA_VERSION);
    assert.equal(validated.input.stateSpecificInputs, undefined);
  });

  it("enforces strict server-side structure, bounds, mutual exclusion, tax-year confirmation, pruning, and tier validation", () => {
    // 1. Valid SC + IN + PA inputs pass for Pro/Power and stamp confirmedForTaxYear
    const validSc = validateTakeHomePaySavingsScenarioInput(
      baseScenarioInput({
        stateCode: "SC",
        qualifyingChildrenUnder17: 2,
        stateSpecificInputs: { household: { dependentUnderSixCount: 0 } },
      }),
      null,
      { tier: "pro" },
    );
    assert.equal(validSc.ok, true);
    if (!validSc.ok) return;
    assert.deepEqual(validSc.input.stateSpecificInputs, {
      household: { dependentUnderSixCount: 0 },
      confirmedForTaxYear: 2026,
    });

    // 2. Free tier cannot smuggle Pro-gated stateSpecificInputs
    const blockedFree = validateTakeHomePaySavingsScenarioInput(
      baseScenarioInput({
        stateCode: "SC",
        qualifyingChildrenUnder17: 1,
        stateSpecificInputs: { household: { dependentUnderSixCount: 1 } },
      }),
      null,
      { tier: "free" },
    );
    assert.equal(blockedFree.ok, false);
    if (!blockedFree.ok) assert.match(blockedFree.error, /requires pro/i);

    // 3. Rejects unknown keys, client-injected tax params, out-of-range counts, mutual exclusion, extra earner slots, stale year
    assert.equal(
      parseTakeHomePaySavingsScenarioInputStructure({
        ...baseScenarioInput(),
        stateSpecificInputs: { household: { fabricatedTaxRate: 100 } },
      }).ok,
      false,
    );
    assert.equal(
      parseTakeHomePaySavingsScenarioInputStructure(
        baseScenarioInput({
          stateCode: "SC",
          qualifyingChildrenUnder17: 1,
          stateSpecificInputs: { household: { dependentUnderSixCount: 2 } },
        }),
      ).ok,
      false,
    );
    assert.equal(
      parseTakeHomePaySavingsScenarioInputStructure(
        baseScenarioInput({
          stateCode: "PA",
          earner1AnnualW2IncomeCents: 100_000_00,
          stateSpecificInputs: {
            earners: [
              {
                paW2Box16CompensationCents: 95_000_00,
                paSupportedPreTaxHealthDeductionsCents: 5_000_00,
              },
            ],
          },
        }),
      ).ok,
      false,
    );
    assert.equal(
      parseTakeHomePaySavingsScenarioInputStructure(
        baseScenarioInput({
          stateCode: "PA",
          earner2AnnualW2IncomeCents: null,
          stateSpecificInputs: {
            earners: [{}, { paW2Box16CompensationCents: 50_000_00 }],
          },
        }),
      ).ok,
      false,
    );
    const staleConfirm = validateTakeHomePaySavingsScenarioInput(
      baseScenarioInput({
        taxYear: 2026,
        stateCode: "SC",
        qualifyingChildrenUnder17: 1,
        stateSpecificInputs: {
          household: { dependentUnderSixCount: 1 },
          confirmedForTaxYear: 2025,
        },
      }),
      null,
      { tier: "pro" },
    );
    assert.equal(staleConfirm.ok, false);
    if (!staleConfirm.ok) assert.match(staleConfirm.error, /reconfirmed for tax year 2026/i);

    // 4. Prunes non-applicable cross-state keys when saving against a V2 bound ruleset
    const { ruleset } = buildAuthorizedV2Fixture(["TX"]);
    const prunedTx = validateTakeHomePaySavingsScenarioInput(
      baseScenarioInput({
        stateCode: "TX",
        qualifyingChildrenUnder17: 2,
        stateSpecificInputs: { household: { dependentUnderSixCount: 1 }, confirmedForTaxYear: 2026 },
      }),
      { databaseId: "v2-test", ruleset, canonicalSha256: "a".repeat(64) },
      { tier: "pro" },
    );
    assert.equal(prunedTx.ok, true);
    if (!prunedTx.ok) return;
    assert.equal(prunedTx.input.stateSpecificInputs, undefined);
  });

  it("bridges stateSpecificInputs through trustedRuntimeTaxEngine without missing-to-zero coercion or misleading complete totals", () => {
    const { ruleset, provider } = buildAuthorizedV2Fixture(["IN", "NY", "PA", "SC"]);

    // 1. IN with qualifying child and OMITTED firstTimeAdditionalDependentChildCount fails closed -> UNAVAILABLE & completeTotalsAvailable=false
    const inMissing = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "IN",
        earner1AnnualW2IncomeCents: dollars(100_000),
        qualifyingChildrenUnder17: 1,
        fullYearResidentConfirmed: true,
      },
      provider,
      ruleset,
    );
    assert.equal(inMissing.status, "ok");
    if (inMissing.status !== "ok") return;
    assert.equal(inMissing.value.stateIncomeTaxCents, null);
    assert.equal(inMissing.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.equal(inMissing.value.completeTotalsAvailable, false);
    assert.equal(inMissing.value.annualTakeHomeCents, null);

    // 2. IN with EXPLICIT 0 vs EXPLICIT 1 produces distinct exact verified amounts
    const inZero = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "IN",
        earner1AnnualW2IncomeCents: dollars(100_000),
        qualifyingChildrenUnder17: 1,
        fullYearResidentConfirmed: true,
        stateSpecificInputs: {
          household: { firstTimeAdditionalDependentChildCount: 0 },
          confirmedForTaxYear: 2026,
        },
      },
      provider,
      ruleset,
    );
    const inOne = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "IN",
        earner1AnnualW2IncomeCents: dollars(100_000),
        qualifyingChildrenUnder17: 1,
        fullYearResidentConfirmed: true,
        stateSpecificInputs: {
          household: { firstTimeAdditionalDependentChildCount: 1 },
          confirmedForTaxYear: 2026,
        },
      },
      provider,
      ruleset,
    );
    assert.equal(inZero.status, "ok");
    assert.equal(inOne.status, "ok");
    if (inZero.status !== "ok" || inOne.status !== "ok") return;
    // ($100k - $2k personal - $1k dep - $1.5k child) * 2.95% = $95,500 * 0.0295 = $2,817.25
    assert.equal(inZero.value.stateIncomeTaxCents, cents(281_725));
    // Additional $1,500 first-time child exemption saves $44.25 -> $2,773.00
    assert.equal(inOne.value.stateIncomeTaxCents, cents(277_300));
    assert.equal(inZero.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED");

    // 3. NY single with omitted taxpayerCanBeClaimedAsDependent fails closed; explicit true uses $3,100 std ded
    const nyMissing = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "NY",
        earner1AnnualW2IncomeCents: dollars(50_000),
        fullYearResidentConfirmed: true,
      },
      provider,
      ruleset,
    );
    assert.equal(nyMissing.status, "ok");
    if (nyMissing.status !== "ok") return;
    assert.equal(nyMissing.value.stateIncomeTaxCents, null);
    assert.equal(nyMissing.value.completeTotalsAvailable, false);

    const nyDepFalse = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "NY",
        earner1AnnualW2IncomeCents: dollars(50_000),
        fullYearResidentConfirmed: true,
        stateSpecificInputs: { household: { taxpayerCanBeClaimedAsDependent: false }, confirmedForTaxYear: 2026 },
      },
      provider,
      ruleset,
    );
    const nyDepTrue = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "NY",
        earner1AnnualW2IncomeCents: dollars(50_000),
        fullYearResidentConfirmed: true,
        stateSpecificInputs: { household: { taxpayerCanBeClaimedAsDependent: true }, confirmedForTaxYear: 2026 },
      },
      provider,
      ruleset,
    );
    assert.equal(nyDepFalse.status, "ok");
    assert.equal(nyDepTrue.status, "ok");
    if (nyDepFalse.status !== "ok" || nyDepTrue.status !== "ok") return;
    assert.ok(nyDepTrue.value.stateIncomeTaxCents! > nyDepFalse.value.stateIncomeTaxCents!);

    // 4. PA dual-earner per-earner Box 16 + pre-tax health deduction through live runtime bridge
    const paDual = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "PA",
        earner1AnnualW2IncomeCents: dollars(100_000),
        earner2AnnualW2IncomeCents: dollars(60_000),
        fullYearResidentConfirmed: true,
        stateSpecificInputs: {
          earners: [
            { paW2Box16CompensationCents: dollars(94_000) },
            { paSupportedPreTaxHealthDeductionsCents: dollars(3_000) },
          ],
          confirmedForTaxYear: 2026,
        },
      },
      provider,
      ruleset,
    );
    assert.equal(paDual.status, "ok");
    if (paDual.status !== "ok") return;
    // ($94,000 + $57,000) * 3.07% = $151,000 * 0.0307 = $4,635.70
    assert.equal(paDual.value.stateIncomeTaxCents, cents(463_570));

    // 4b. PA Schedule SP runtime bridge:
    // - Omitted dependent-filer status within Schedule SP range fails closed (never coerces to false).
    // - Below $62,974 federal EITC ceiling ($8,000 Single), even with dependent-filer false, PA fails closed on WPTC.
    // - Above $62,974 federal EITC ceiling (Single 6ch $65,000 -> 40% Schedule SP forgiveness), explicit false verifies exact net PA PIT.
    const paLowMissingDepFiler = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "PA",
        earner1AnnualW2IncomeCents: dollars(65_000),
        qualifyingChildrenUnder17: 6,
        fullYearResidentConfirmed: true,
      },
      provider,
      ruleset,
    );
    assert.equal(paLowMissingDepFiler.status, "ok");
    if (paLowMissingDepFiler.status !== "ok") return;
    assert.equal(paLowMissingDepFiler.value.stateIncomeTaxCents, null);
    assert.equal(paLowMissingDepFiler.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.equal(paLowMissingDepFiler.value.completeTotalsAvailable, false);

    const paBelowEitcCeiling = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "PA",
        earner1AnnualW2IncomeCents: dollars(8_000),
        fullYearResidentConfirmed: true,
        stateSpecificInputs: {
          household: { taxpayerCanBeClaimedAsDependent: false },
          confirmedForTaxYear: 2026,
        },
      },
      provider,
      ruleset,
    );
    assert.equal(paBelowEitcCeiling.status, "ok");
    if (paBelowEitcCeiling.status !== "ok") return;
    assert.equal(paBelowEitcCeiling.value.stateIncomeTaxCents, null);
    assert.equal(paBelowEitcCeiling.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.match(paBelowEitcCeiling.value.taxComponentAvailability.stateIncomeTax.message ?? "", /Working Pennsylvanians Tax Credit/i);

    const paScheduleSpAboveEitcConfirmed = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "PA",
        earner1AnnualW2IncomeCents: dollars(65_000),
        qualifyingChildrenUnder17: 6,
        fullYearResidentConfirmed: true,
        stateSpecificInputs: {
          household: { taxpayerCanBeClaimedAsDependent: false },
          confirmedForTaxYear: 2026,
        },
      },
      provider,
      ruleset,
    );
    assert.equal(paScheduleSpAboveEitcConfirmed.status, "ok");
    if (paScheduleSpAboveEitcConfirmed.status !== "ok") return;
    // $65,000 * 3.07% = $1,995.50 (199,550 cents); 40% Schedule SP forgiveness -> 79,820 credit -> 119,730 net ($1,197.30)
    assert.equal(paScheduleSpAboveEitcConfirmed.value.stateIncomeTaxCents, cents(119_730));
    assert.equal(paScheduleSpAboveEitcConfirmed.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED");

    // 4c. Live/default PA runtime without authorization stays UNAVAILABLE (fail-closed authorization preserved)
    const paDefaultRuntime = calculateTakeHomePay({
      taxYear: 2026,
      filingStatus: "single",
      stateCode: "PA",
      earner1AnnualW2IncomeCents: dollars(8_000),
      fullYearResidentConfirmed: true,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(paDefaultRuntime.status, "ok");
    if (paDefaultRuntime.status !== "ok") return;
    assert.equal(paDefaultRuntime.value.stateIncomeTaxCents, null);
    assert.equal(paDefaultRuntime.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");

    // 5. SC 2026 statutory publication blocker STILL fails closed even with explicit dependentUnderSixCount
    const scBlocked = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "SC",
        earner1AnnualW2IncomeCents: dollars(100_000),
        qualifyingChildrenUnder17: 2,
        fullYearResidentConfirmed: true,
        stateSpecificInputs: { household: { dependentUnderSixCount: 1 }, confirmedForTaxYear: 2026 },
      },
      provider,
      ruleset,
    );
    assert.equal(scBlocked.status, "ok");
    if (scBlocked.status !== "ok") return;
    assert.equal(scBlocked.value.stateIncomeTaxCents, null);
    assert.equal(scBlocked.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.equal(scBlocked.value.completeTotalsAvailable, false);

    // 6. Default production runtime behavior remains completely unchanged (CA SDI 1.3%, state income UNAVAILABLE)
    const prodCa = calculateTakeHomePay({
      taxYear: 2026,
      filingStatus: "single",
      stateCode: "CA",
      earner1AnnualW2IncomeCents: dollars(100_000),
      fullYearResidentConfirmed: true,
    });
    assert.equal(prodCa.status, "ok");
    if (prodCa.status !== "ok") return;
    assert.equal(prodCa.value.stateIncomeTaxCents, null);
    assert.equal(prodCa.value.stateEmployeePayrollTaxCents, dollars(1_300));
  });

  it("strips time-sensitive facts on cross-year load while keeping historical scenario inputs immutable and preserving within-year inputs", () => {
    const active2026 = getTakeHomePayRuleset(2026)!;
    const savedInput = baseScenarioInput({
      taxYear: 2026,
      stateCode: "SC",
      qualifyingChildrenUnder17: 2,
      stateSpecificInputs: {
        household: { dependentUnderSixCount: 1 },
        confirmedForTaxYear: 2026,
      },
    });
    const savedScenario: Pick<SavedScenario, "name" | "input" | "calculation"> = {
      name: "SC Family 2026",
      input: savedInput,
      calculation: {
        schemaVersion: 1,
        engineVersion: "1.0.0",
        rulesetId: active2026.id,
        rulesetVersion: "2026.1",
        taxYear: 2026,
      },
    };

    // 1. Within-year ruleset revision (2026.1 -> 2026.2): preserves stateSpecificInputs intact
    const withinYear = inspectSavedScenarioForLoad(savedScenario, active2026);
    assert.equal(withinYear.status, "mismatch");
    if (withinYear.status !== "mismatch") return;
    assert.equal(withinYear.mismatchReason, "ruleset_updated");
    assert.deepEqual(withinYear.originalInput.stateSpecificInputs, savedInput.stateSpecificInputs);
    assert.equal(withinYear.latestRecalculation.available, true);
    if (!withinYear.latestRecalculation.available) return;
    assert.deepEqual(
      withinYear.latestRecalculation.input.stateSpecificInputs,
      savedInput.stateSpecificInputs,
    );
    assert.equal(withinYear.latestRecalculation.reconfirmationRequiredKeys, undefined);

    // 2. Cross-year load (2026 -> synthetic 2027): keeps originalInput immutable and strips time-sensitive facts for 2027 reconfirmation
    const active2027 = {
      ...active2026,
      year: 2027,
      id: "us-federal-w2-2027-synthetic",
      version: "2027.1",
      provenance: {
        ...active2026.provenance,
        taxYear: 2027,
        rulesetId: "us-federal-w2-2027-synthetic",
        version: "2027.1",
      },
    };
    const crossYear = inspectSavedScenarioForLoad(savedScenario, active2027);
    assert.equal(crossYear.status, "mismatch");
    if (crossYear.status !== "mismatch") return;
    assert.equal(crossYear.mismatchReason, "tax_year_changed");
    assert.equal(crossYear.originalInput.taxYear, 2026);
    assert.deepEqual(crossYear.originalInput.stateSpecificInputs, savedInput.stateSpecificInputs);
    assert.equal(crossYear.latestRecalculation.available, true);
    if (!crossYear.latestRecalculation.available) return;
    assert.equal(crossYear.latestRecalculation.input.taxYear, 2027);
    assert.equal(crossYear.latestRecalculation.input.stateSpecificInputs, undefined);
    assert.deepEqual(crossYear.latestRecalculation.reconfirmationRequiredKeys, [
      "dependentUnderSixCount",
    ]);
  });

  it("propagates stateSpecificInputs cleanly in ad-hoc and saved-scenario comparisons", () => {
    const left = baseScenarioInput({
      stateCode: "SC",
      qualifyingChildrenUnder17: 2,
      stateSpecificInputs: { household: { dependentUnderSixCount: 1 }, confirmedForTaxYear: 2026 },
    });
    const right = baseScenarioInput({
      stateCode: "IN",
      qualifyingChildrenUnder17: 1,
      stateSpecificInputs: {
        household: { firstTimeAdditionalDependentChildCount: 0 },
        confirmedForTaxYear: 2026,
      },
    });
    const adHoc = calculateTakeHomePayComparison(left, right);
    assert.deepEqual(adHoc.left.input.stateSpecificInputs, left.stateSpecificInputs);
    assert.deepEqual(adHoc.right.input.stateSpecificInputs, right.stateSpecificInputs);
    assert.equal(adHoc.left.result.completeTotalsAvailable, false);
    assert.equal(adHoc.right.result.completeTotalsAvailable, false);

    const active2026 = getTakeHomePayRuleset(2026)!;
    const savedCompare = calculateSavedScenarioComparison([
      {
        id: "sc-1",
        name: "SC Scenario",
        taxRulesetId: null,
        input: left,
        calculation: {
          rulesetId: active2026.provenance.rulesetId,
          rulesetVersion: active2026.provenance.version,
          taxYear: 2026,
        },
      },
      {
        id: "in-1",
        name: "IN Scenario",
        taxRulesetId: null,
        input: right,
        calculation: {
          rulesetId: active2026.provenance.rulesetId,
          rulesetVersion: active2026.provenance.version,
          taxYear: 2026,
        },
      },
    ]);
    assert.equal(savedCompare.scenarios.length, 2);
    assert.ok(savedCompare.scenarios[0].unavailableComponents.includes("State income tax"));
    assert.ok(savedCompare.scenarios[1].unavailableComponents.includes("State income tax"));
  });
});
