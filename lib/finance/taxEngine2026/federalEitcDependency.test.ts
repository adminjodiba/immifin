import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  calculateTakeHomePay,
  calculateTakeHomePayWithTrustedAuthorizationProvider,
} from "@/lib/finance/takeHomePay/calculate";
import { createTrustedPublishedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/publishedTrustedTaxAuthorization";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import {
  FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
  TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
  TAX_YEAR_2026_RULESET,
} from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import { evaluateTrustedRuntimeTaxComponents } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import { FILING_STATUSES, type FilingStatus } from "@/lib/finance/takeHomePay/types";
import { reviewed2026TaxRulesetImport } from "@/lib/finance/taxRules/reviewed2026Seed";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";
import type {
  AnnualStateIncomeTaxParameterPacket,
  CanonicalTaxRulesetV1,
  CanonicalTaxRulesetV2,
} from "@/lib/finance/taxRules/types";
import { validateCanonicalTaxRuleset } from "@/lib/finance/taxRules/validate";
import {
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
  createCanonicalTaxRulesetV2,
  evaluateAnnualStateIncomeTaxFromPacket,
} from "./annualStateTaxEvaluator";
import {
  evaluateFederalEitcCompletedPhaseout,
  evaluateStateFederalCreditDependencies,
  isValidFederalEitcCompletedPhaseoutTable,
} from "./federalEitcDependency";
import { estimateStandardW2StateIncomeTax2026 } from "./standardW2EstimationProfile2026";

const cents = (value: number): MoneyCents => value as MoneyCents;
const dollars = (value: number): MoneyCents => cents(value * 100);

function packetFor(stateCode: "IA" | "IN" | "MI" | "PA"): AnnualStateIncomeTaxParameterPacket {
  const packet = PROVISIONAL_2026_STATE_PARAMETER_PACKETS.find(
    (candidate) => candidate.stateCode === stateCode,
  );
  if (!packet) throw new Error(`Missing provisional 2026 packet for ${stateCode}`);
  return packet;
}

describe("FIN-01-TAX-015C.2 — Reusable Federal EITC Dependency Framework", () => {
  it("evaluates exact-cent completed-phaseout thresholds, max(AGI, earnedIncome), and fail-closed guards", () => {
    const thresholds = FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS;
    assert.equal(isValidFederalEitcCompletedPhaseoutTable(thresholds), true);

    for (const status of FILING_STATUSES) {
      const ceiling = thresholds[status];
      const oneCentBelow = evaluateFederalEitcCompletedPhaseout({
        filingStatus: status,
        completedPhaseoutByStatusCents: thresholds,
        federalAgiCents: cents(ceiling - 1),
      });
      assert.equal(oneCentBelow.conclusivelyZero, false, `${status} 1 cent below must fail closed`);
      assert.equal(oneCentBelow.failureCode, "BELOW_COMPLETED_PHASEOUT_THRESHOLD");
      assert.equal(oneCentBelow.effectiveIncomeCents, cents(ceiling - 1));
      assert.equal(oneCentBelow.thresholdCents, ceiling);

      const exactCeiling = evaluateFederalEitcCompletedPhaseout({
        filingStatus: status,
        completedPhaseoutByStatusCents: thresholds,
        federalAgiCents: ceiling,
      });
      assert.equal(exactCeiling.conclusivelyZero, true, `${status} exact ceiling must be conclusively zero`);
      assert.equal(exactCeiling.effectiveIncomeCents, ceiling);
      assert.equal(exactCeiling.thresholdCents, ceiling);

      const oneCentAbove = evaluateFederalEitcCompletedPhaseout({
        filingStatus: status,
        completedPhaseoutByStatusCents: thresholds,
        federalAgiCents: cents(ceiling + 1),
      });
      assert.equal(oneCentAbove.conclusivelyZero, true);
    }

    // IRC § 32(a)(2)(B): max(federalAGI, federalEarnedIncome) >= completedPhaseoutThreshold
    const earnedExceedsCeiling = evaluateFederalEitcCompletedPhaseout({
      filingStatus: "single",
      completedPhaseoutByStatusCents: thresholds,
      federalAgiCents: cents(thresholds.single - 500_00),
      federalEarnedIncomeCents: thresholds.single,
    });
    assert.equal(earnedExceedsCeiling.conclusivelyZero, true);
    assert.equal(earnedExceedsCeiling.effectiveIncomeCents, thresholds.single);

    const agiExceedsCeiling = evaluateFederalEitcCompletedPhaseout({
      filingStatus: "single",
      completedPhaseoutByStatusCents: thresholds,
      federalAgiCents: thresholds.single,
      federalEarnedIncomeCents: cents(thresholds.single - 500_00),
    });
    assert.equal(agiExceedsCeiling.conclusivelyZero, true);
    assert.equal(agiExceedsCeiling.effectiveIncomeCents, thresholds.single);

    // Incomplete federal income basis must fail closed even when AGI is well above threshold
    const incompleteBasis = evaluateFederalEitcCompletedPhaseout({
      filingStatus: "single",
      completedPhaseoutByStatusCents: thresholds,
      federalAgiCents: dollars(250_000),
      federalIncomeBasisComplete: false,
    });
    assert.equal(incompleteBasis.conclusivelyZero, false);
    assert.equal(incompleteBasis.failureCode, "INCOMPLETE_FEDERAL_INCOME_BASIS");

    // Missing or invalid federal AGI / earned income fails closed
    const missingAgi = evaluateFederalEitcCompletedPhaseout({
      filingStatus: "single",
      completedPhaseoutByStatusCents: thresholds,
      federalAgiCents: null,
    });
    assert.equal(missingAgi.conclusivelyZero, false);
    assert.equal(missingAgi.failureCode, "MISSING_OR_INVALID_FEDERAL_AGI");

    const invalidEarned = evaluateFederalEitcCompletedPhaseout({
      filingStatus: "single",
      completedPhaseoutByStatusCents: thresholds,
      federalAgiCents: dollars(100_000),
      federalEarnedIncomeCents: cents(-1),
    });
    assert.equal(invalidEarned.conclusivelyZero, false);
    assert.equal(invalidEarned.failureCode, "INVALID_FEDERAL_EARNED_INCOME");

    // Missing or malformed threshold tables fail closed
    const badTables: readonly unknown[] = [
      undefined,
      null,
      [],
      { single: dollars(62_974) },
      { ...thresholds, single: 0 },
      { ...thresholds, marriedFilingJointly: -100 },
      { ...thresholds, headOfHousehold: 62974.5 },
      { ...thresholds, extraStatus: dollars(62_974) },
    ];
    for (const badTable of badTables) {
      assert.equal(isValidFederalEitcCompletedPhaseoutTable(badTable), false);
      const res = evaluateFederalEitcCompletedPhaseout({
        filingStatus: "single",
        completedPhaseoutByStatusCents: badTable as Record<FilingStatus, MoneyCents>,
        federalAgiCents: dollars(250_000),
      });
      assert.equal(res.conclusivelyZero, false);
      assert.equal(res.failureCode, "MISSING_OR_MALFORMED_RULESET_PARAMETERS");
    }

    // Malformed state dependency declaration fails closed
    const malformedDep = evaluateStateFederalCreditDependencies(
      [{ credit: "UNSUPPORTED" as "FEDERAL_EITC", stateCreditName: "X", missingFactKey: "X-2026-credit", failClosedReason: "X" }],
      {
        filingStatus: "single",
        completedPhaseoutByStatusCents: thresholds,
        federalAgiCents: dollars(250_000),
      },
    );
    assert.equal(malformedDep.satisfied, false);
    if (!malformedDep.satisfied) {
      assert.equal(malformedDep.failureCode, "MALFORMED_DEPENDENCY_DECLARATION");
    }
  });

  it("enforces exact-cent cross-engine parity across PA, IN, IA, and MI at threshold-1 cent and exact threshold for all filing statuses", () => {
    const ruleset2026 = getTakeHomePayRuleset(2026)!;
    const thresholds = ruleset2026.federalEitcCompletedPhaseoutByStatusCents!;
    assert.deepEqual(thresholds, FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS);

    const states: readonly ("IA" | "IN" | "MI" | "PA")[] = ["IA", "IN", "MI", "PA"];

    for (const state of states) {
      const packet = packetFor(state);
      for (const status of FILING_STATUSES) {
        if (state === "PA" && status === "marriedFilingSeparately") {
          // PA MFS fails closed earlier on Schedule SP spouse eligibility income regardless of EITC ceiling.
          continue;
        }
        const ceiling = thresholds[status];
        const stdDed = ruleset2026.standardDeductionByStatus[status];

        for (const [label, agiCents, expectEitcFailClosed] of [
          ["1 cent below", cents(ceiling - 1), true],
          ["exact threshold", ceiling, false],
        ] as const) {
          const fedTaxable = cents(Math.max(0, agiCents - stdDed));
          const evaluated = evaluateAnnualStateIncomeTaxFromPacket(packet, {
            taxYear: 2026,
            filingStatus: status,
            federalAgiCents: agiCents,
            federalTaxableIncomeCents: fedTaxable,
            w2GrossWagesCents: agiCents,
            earnerWagesCents: [agiCents],
            qualifyingDependentCount: 0,
            qualifyingChildCount: 0,
            taxpayerCanBeClaimedAsDependent: false,
            fullYearResidentConfirmed: true,
            federalStandardDeductionCents: stdDed,
            federalEitcCompletedPhaseoutByStatusCents: thresholds,
          });
          const legacy = estimateStandardW2StateIncomeTax2026(
            state,
            {
              taxYear: 2026,
              filingStatus: status,
              geography: { residenceStateCode: state },
              earners: [{ id: "one", annualW2WagesCents: agiCents }],
              federalIncome: {
                adjustedGrossIncomeCents: agiCents,
                taxableIncomeCents: fedTaxable,
              },
              householdStateSpecificFacts: { [`${state}-2026-residency`]: "FULL_YEAR_RESIDENT" },
            },
            {
              qualifyingDependentCount: 0,
              qualifyingChildCount: 0,
              noUnsupportedPreTaxAdjustmentsConfirmed: true,
              taxpayerCanBeClaimedAsDependent: false,
              federalRuleset: ruleset2026,
            },
          );

          assert.equal(evaluated.taxBeforeCreditsCents, legacy.taxBeforeCreditsCents, `${state} ${status} ${label} taxBeforeCredits mismatch`);
          assert.equal(evaluated.calculable, legacy.finalEstimatedAnnualLiabilityCalculable, `${state} ${status} ${label} calculable mismatch`);
          assert.deepEqual(evaluated.missingFactKeys, legacy.missingFactKeys, `${state} ${status} ${label} missingFactKeys mismatch`);
          assert.equal(evaluated.estimatedTaxAfterCreditsCents, legacy.annualEstimatedStateIncomeTaxCents, `${state} ${status} ${label} final tax mismatch`);

          if (expectEitcFailClosed) {
            assert.equal(evaluated.calculable, false);
            assert.equal(evaluated.estimatedTaxAfterCreditsCents, null);
            assert.ok(evaluated.taxBeforeCreditsCents !== null && evaluated.taxBeforeCreditsCents > 0);
            assert.deepEqual(evaluated.missingFactKeys, [`${state}-2026-federalEitcEligibilityAndAmount`]);
          } else if (state === "MI") {
            // MI progresses from federal EITC fail-closed to other unresolved Michigan credits
            assert.equal(evaluated.calculable, false);
            assert.equal(evaluated.estimatedTaxAfterCreditsCents, null);
            assert.deepEqual(evaluated.missingFactKeys, ["MI-2026-otherCreditEligibilityAndAmount"]);
          } else {
            assert.equal(evaluated.calculable, true);
            assert.equal(evaluated.estimatedTaxAfterCreditsCents, evaluated.taxBeforeCreditsCents);
            assert.deepEqual(evaluated.missingFactKeys, []);
          }
        }
      }
    }
  });

  it("enforces federal AGI (never PA Box 16 or gross wages) and preserves PA Schedule SP + WPTC interaction order", () => {
    const paPacket = packetFor("PA");
    const ruleset2026 = TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET;
    const thresholds = ruleset2026.federalEitcCompletedPhaseoutByStatusCents!;

    // Case 1: PA Box 16 compensation ($75,000) is ABOVE $62,974, but confirmed federal AGI ($60,000) is BELOW $62,974.
    // Must fail closed on PA-2026-federalEitcEligibilityAndAmount because federal AGI (not PA Box 16) governs federal EITC.
    const box16AboveButAgiBelow = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(60_000),
      federalTaxableIncomeCents: dollars(43_900),
      w2GrossWagesCents: dollars(75_000),
      earnerWagesCents: [dollars(75_000)],
      qualifyingDependentCount: 0,
      qualifyingChildCount: 0,
      taxpayerCanBeClaimedAsDependent: false,
      fullYearResidentConfirmed: true,
      federalEitcCompletedPhaseoutByStatusCents: thresholds,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        earners: [{ paW2Box16CompensationCents: dollars(75_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(box16AboveButAgiBelow.calculable, false);
    assert.equal(box16AboveButAgiBelow.taxBeforeCreditsCents, cents(230_250)); // $75,000 * 3.07%
    assert.equal(box16AboveButAgiBelow.estimatedTaxAfterCreditsCents, null);
    assert.deepEqual(box16AboveButAgiBelow.missingFactKeys, ["PA-2026-federalEitcEligibilityAndAmount"]);

    // Case 2: PA Box 16 compensation ($60,000) is BELOW $62,974, while confirmed federal AGI ($70,000) is ABOVE $62,974
    // (and above 0-child Schedule SP ceiling of $8,750). Must resolve cleanly using PA Box 16 for PA PIT and federal AGI for EITC!
    const box16BelowButAgiAbove = evaluateAnnualStateIncomeTaxFromPacket(paPacket, {
      taxYear: 2026,
      filingStatus: "single",
      federalAgiCents: dollars(70_000),
      federalTaxableIncomeCents: dollars(53_900),
      w2GrossWagesCents: dollars(70_000),
      earnerWagesCents: [dollars(70_000)],
      qualifyingDependentCount: 0,
      qualifyingChildCount: 0,
      taxpayerCanBeClaimedAsDependent: false,
      fullYearResidentConfirmed: true,
      federalEitcCompletedPhaseoutByStatusCents: thresholds,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        earners: [{ paW2Box16CompensationCents: dollars(60_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(box16BelowButAgiAbove.calculable, true);
    assert.equal(box16BelowButAgiAbove.taxableIncomeCents, dollars(60_000));
    assert.equal(box16BelowButAgiAbove.estimatedTaxAfterCreditsCents, cents(184_200)); // $60,000 * 3.07%

    // Case 3: Historical 2026.1 ruleset (without federalEitcCompletedPhaseoutByStatusCents) fails closed on PA/IN/IA/MI
    // and never silently falls back to 2026.2 thresholds.
    const legacyHistoricalV1 = estimateStandardW2StateIncomeTax2026(
      "PA",
      {
        taxYear: 2026,
        filingStatus: "single",
        geography: { residenceStateCode: "PA" },
        earners: [{ id: "one", annualW2WagesCents: dollars(100_000) }],
        householdStateSpecificFacts: { "PA-2026-residency": "FULL_YEAR_RESIDENT" },
      },
      {
        qualifyingDependentCount: 0,
        qualifyingChildCount: 0,
        noUnsupportedPreTaxAdjustmentsConfirmed: true,
        taxpayerCanBeClaimedAsDependent: false,
        federalRuleset: TAX_YEAR_2026_RULESET,
      },
    );
    assert.equal(legacyHistoricalV1.finalEstimatedAnnualLiabilityCalculable, false);
    assert.equal(legacyHistoricalV1.taxBeforeCreditsCents, cents(307_000));
    assert.deepEqual(legacyHistoricalV1.missingFactKeys, ["PA-2026-federalEitcEligibilityAndAmount"]);
    assert.match(legacyHistoricalV1.unsupportedReason ?? "", /missing or invalid in the bound annual federal ruleset/i);

    // Case 4: PA with federalRuleset from wrong tax year fails closed cleanly
    const legacyWrongYearRuleset = estimateStandardW2StateIncomeTax2026(
      "IN",
      {
        taxYear: 2026,
        filingStatus: "single",
        geography: { residenceStateCode: "IN" },
        earners: [{ id: "one", annualW2WagesCents: dollars(100_000) }],
        federalIncome: { adjustedGrossIncomeCents: dollars(100_000), taxableIncomeCents: dollars(83_900) },
        householdStateSpecificFacts: { "IN-2026-residency": "FULL_YEAR_RESIDENT" },
      },
      {
        qualifyingDependentCount: 0,
        qualifyingChildCount: 0,
        noUnsupportedPreTaxAdjustmentsConfirmed: true,
        federalRuleset: { ...TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET, year: 2027 },
      },
    );
    assert.equal(legacyWrongYearRuleset.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(legacyWrongYearRuleset.missingFactKeys, ["IN-2026-federalEitcEligibilityAndAmount"]);
    assert.match(legacyWrongYearRuleset.unsupportedReason ?? "", /does not match requested tax year/i);
  });

  it("enforces V2 schema validation rules and single authoritative annual federal ruleset source across 2026 and synthetic 2027 rollover", () => {
    const seed = reviewed2026TaxRulesetImport();
    assert.equal(seed.ruleset.schemaVersion, 1);
    const v1 = seed.ruleset as CanonicalTaxRulesetV1;

    // 1. Duplicated federal EITC threshold keys inside stateSpecificParameters are rejected
    const withDuplicatedParam = createCanonicalTaxRulesetV2(
      v1,
      PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((packet) =>
        packet.stateCode === "PA"
          ? {
              ...packet,
              stateSpecificParameters: {
                ...packet.stateSpecificParameters,
                federalEitcThresholdSingleCents: dollars(62_974),
              },
            }
          : packet,
      ),
      { federalEitcCompletedPhaseoutByStatusCents: FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS },
    );
    const dupRes = validateCanonicalTaxRuleset(withDuplicatedParam);
    assert.equal(dupRes.ok, false);
    if (!dupRes.ok) {
      assert.ok(dupRes.errors.some((e) => /must not be duplicated in stateSpecificParameters/i.test(e.message)));
    }

    // 2. Runtime-authorized state packet declaring FEDERAL_EITC without parent federalEitcCompletedPhaseoutByStatusCents is rejected
    const authorizedWithoutParentThresholds = createCanonicalTaxRulesetV2(
      v1,
      PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((packet) =>
        packet.stateCode === "IN"
          ? { ...packet, runtimeAuthorization: "AUTHORIZED" as const, reviewerAttested: true }
          : packet,
      ),
    );
    const missingParentRes = validateCanonicalTaxRuleset(authorizedWithoutParentThresholds);
    assert.equal(missingParentRes.ok, false);
    if (!missingParentRes.ok) {
      assert.ok(missingParentRes.errors.some((e) => /requires federalIncomeTax\.federalEitcCompletedPhaseoutByStatusCents/i.test(e.message)));
    }

    // 3. Duplicate or unsupported federalCreditDependencies and unpaired unresolvedCredits keys are rejected
    const withBadDepAndUnpaired = createCanonicalTaxRulesetV2(
      v1,
      PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((packet) => {
        if (packet.stateCode === "IA") {
          return {
            ...packet,
            federalCreditDependencies: [
              ...(packet.federalCreditDependencies ?? []),
              ...(packet.federalCreditDependencies ?? []),
            ],
          };
        }
        if (packet.stateCode === "MI") {
          return {
            ...packet,
            stateSpecificParameters: { unresolvedCreditsMissingFactKey: "MI-2026-otherCreditEligibilityAndAmount" },
          };
        }
        return packet;
      }),
      { federalEitcCompletedPhaseoutByStatusCents: FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS },
    );
    const badDepRes = validateCanonicalTaxRuleset(withBadDepAndUnpaired);
    assert.equal(badDepRes.ok, false);
    if (!badDepRes.ok) {
      assert.ok(badDepRes.errors.some((e) => /Duplicate federalCreditDependencies/i.test(e.message)));
      assert.ok(badDepRes.errors.some((e) => /unresolvedCreditsReason must be a non-empty/i.test(e.message)));
    }

    // 4. Synthetic 2027 rollover: updating ONLY federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents on the 2027 federal ruleset
    // updates the fail-closed ceiling for PA, IN, IA, and MI simultaneously with zero state-packet threshold or code changes.
    const synthetic2027Thresholds: Record<FilingStatus, MoneyCents> = {
      single: dollars(65_000),
      marriedFilingJointly: dollars(72_500),
      marriedFilingSeparately: dollars(65_000),
      headOfHousehold: dollars(65_000),
    };
    const v2Rollover2027: CanonicalTaxRulesetV2 = {
      ...createCanonicalTaxRulesetV2(
        {
          ...v1,
          id: "us-w2-income-payroll-2027-v2",
          taxYear: 2027,
          version: "2027.1-v2",
          effectiveStart: "2027-01-01",
          effectiveEnd: "2027-12-31",
        },
        PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((packet) => ({
          ...packet,
          taxYear: 2027,
          ...(["PA", "IN", "IA", "MI"].includes(packet.stateCode)
            ? { runtimeAuthorization: "AUTHORIZED" as const, reviewerAttested: true }
            : {}),
        })),
        { federalEitcCompletedPhaseoutByStatusCents: synthetic2027Thresholds },
      ),
    };
    const rolloverValidated = validateCanonicalTaxRuleset(v2Rollover2027);
    assert.equal(rolloverValidated.ok, true, rolloverValidated.ok ? "" : JSON.stringify(rolloverValidated.errors));
    if (!rolloverValidated.ok) return;

    const runtime2027 = toTakeHomePayTaxRuleset(rolloverValidated.value);
    assert.deepEqual(runtime2027.federalEitcCompletedPhaseoutByStatusCents, synthetic2027Thresholds);

    const provider2027 = createTrustedPublishedTaxAuthorizationProvider({
      taxYear: 2026,
      decisions: (["PA", "IN", "IA", "MI"] as const).map((code) => ({
        jurisdiction: code,
        component: "stateIndividualIncomeTax" as const,
        evidencePacket: { sha256: packetFor(code).evidencePacketSha256! },
        acceptanceRecord: null,
        reviewerAttestation: {
          required: true,
          attested: true,
          reviewerId: "test-reviewer-eitc-2027",
          reviewedAt: "2026-12-05T12:00:00.000Z",
        },
        productionUseAuthorized: true,
      })),
    });

    // At $64,000 Single (above 2026 $62,974 ceiling, BELOW 2027 $65,000 ceiling): PA, IN, IA, and MI all fail closed!
    for (const state of ["PA", "IN", "IA", "MI"] as const) {
      const below2027 = calculateTakeHomePayWithTrustedAuthorizationProvider(
        {
          taxYear: 2027,
          filingStatus: "single",
          stateCode: state,
          fullYearResidentConfirmed: true,
          earner1AnnualW2IncomeCents: dollars(64_000),
        },
        provider2027,
        runtime2027,
      );
      assert.equal(below2027.status, "ok");
      if (below2027.status !== "ok") return;
      assert.equal(below2027.value.stateIncomeTaxCents, null, `${state} 2027 at $64k must fail closed`);
      assert.equal(below2027.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    }

    // At $65,000 Single (exact 2027 ceiling): PA, IN, IA verify cleanly while MI progresses to other unresolved credits
    for (const state of ["PA", "IN", "IA"] as const) {
      const at2027 = calculateTakeHomePayWithTrustedAuthorizationProvider(
        {
          taxYear: 2027,
          filingStatus: "single",
          stateCode: state,
          fullYearResidentConfirmed: true,
          earner1AnnualW2IncomeCents: dollars(65_000),
        },
        provider2027,
        runtime2027,
      );
      assert.equal(at2027.status, "ok");
      if (at2027.status !== "ok") return;
      assert.equal(at2027.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED", `${state} 2027 at $65k must verify`);
      assert.ok(at2027.value.stateIncomeTaxCents !== null && at2027.value.stateIncomeTaxCents > 0);
    }

    // Direct trustedRuntimeTaxEngine call without confirmed federalAgiCents must fail closed on FEDERAL_EITC
    // rather than substituting earner1AnnualW2IncomeCents
    const unconfirmedAgiResult = evaluateTrustedRuntimeTaxComponents(
      {
        taxYear: 2027,
        filingStatus: "single",
        stateCode: "PA",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: dollars(150_000),
      },
      null,
      provider2027,
      { ruleset: runtime2027 },
    );
    assert.equal(unconfirmedAgiResult.stateIncomeTax?.availability, "UNAVAILABLE");
    assert.equal(unconfirmedAgiResult.stateIncomeTax?.annualCents, null);
    assert.match(unconfirmedAgiResult.stateIncomeTax?.missingReason ?? "", /Complete federal Adjusted Gross Income is unavailable/i);

    // Live default runtime remains strictly fail-closed (0 / 51 authorized)
    for (const state of ["PA", "IN", "IA", "MI"] as const) {
      const liveDefault = calculateTakeHomePay({
        taxYear: 2026,
        filingStatus: "single",
        stateCode: state,
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: dollars(100_000),
      });
      assert.equal(liveDefault.status, "ok");
      if (liveDefault.status !== "ok") return;
      assert.equal(liveDefault.value.stateIncomeTaxCents, null);
      assert.equal(liveDefault.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    }
  });

  it("maintains a single authoritative annual federal ruleset source with zero hardcoded EITC threshold constants in evaluators or state packets", () => {
    const forbiddenNumericPatterns = [/\b6_297_400\b/, /\b7_024_400\b/, /\b6297400\b/, /\b7024400\b/, /\b62_974\b/, /\b70_244\b/];
    const filesToGuard = [
      "lib/finance/taxEngine2026/federalEitcDependency.ts",
      "lib/finance/taxEngine2026/annualStateTaxEvaluator.ts",
      "lib/finance/taxEngine2026/standardW2EstimationProfile2026.ts",
      "lib/finance/taxEngine2026/provisionalStateParameterPackets2026.ts",
    ];
    for (const relativePath of filesToGuard) {
      const content = readFileSync(join(process.cwd(), ...relativePath.split("/")), "utf8");
      for (const pattern of forbiddenNumericPatterns) {
        assert.equal(
          pattern.test(content),
          false,
          `${relativePath} must not hardcode annual federal EITC threshold literal ${pattern}`,
        );
      }
    }
  });
});
