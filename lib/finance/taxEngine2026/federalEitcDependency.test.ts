import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  inspectSavedScenarioForLoad,
  type SavedScenario,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { resolveSavedScenarioHistoricalRulesetWithResolver } from "@/lib/finance/savedScenarioService";
import {
  calculateTakeHomePay,
  calculateTakeHomePayWithTrustedAuthorizationProvider,
} from "@/lib/finance/takeHomePay/calculate";
import { calculateSavedScenarioComparison } from "@/lib/finance/takeHomePay/comparison";
import { createTrustedPublishedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/publishedTrustedTaxAuthorization";
import {
  getEmbeddedTakeHomePayRulesetByProvenance,
  getTakeHomePayRuleset,
} from "@/lib/finance/takeHomePay/rulesets";
import {
  FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
  TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
  TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
  TAX_YEAR_2026_RULESET,
} from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import { evaluateTrustedRuntimeTaxComponents } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import {
  FILING_STATUSES,
  type FilingStatus,
  type TakeHomeTaxRuleset,
} from "@/lib/finance/takeHomePay/types";
import { prepareCandidateImport } from "@/lib/finance/taxRules/adminTaxRulesCandidateImport";
import { previewTaxRulesetJson } from "@/lib/finance/taxRules/adminTaxRulesUploadPreview";
import {
  INACTIVE_2026_EITC_CANDIDATE_IDENTITY,
  prepareInactive2026V3EitcCandidateRuleset,
} from "@/lib/finance/taxRules/candidate2026Eitc";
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
import { currentFlatRateStateIncomeTaxEvidenceSha256 } from "./flatRateStateIncomeTax2026";

const cents = (value: number): MoneyCents => value as MoneyCents;
const dollars = (value: number): MoneyCents => cents(value * 100);

function sha256Json(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function packetFor(stateCode: "IA" | "IN" | "MI" | "PA"): AnnualStateIncomeTaxParameterPacket {
  const packet = PROVISIONAL_2026_STATE_PARAMETER_PACKETS.find(
    (candidate) => candidate.stateCode === stateCode,
  );
  if (!packet) throw new Error(`Missing provisional 2026 packet for ${stateCode}`);
  return packet;
}

function makeCandidateRulesetWithThresholds(
  thresholds: unknown,
  overrides?: Partial<TakeHomeTaxRuleset>,
): TakeHomeTaxRuleset {
  return {
    ...TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
    ...overrides,
    federalEitcCompletedPhaseoutByStatusCents: thresholds as Record<FilingStatus, MoneyCents>,
  };
}

describe("FIN-01-TAX-015C.2 / FIN-01-TAX-015C.4 — Reusable Federal EITC Dependency Framework & Ruleset Immutability", () => {
  it("preserves exact historical payload, provenance, and baseline digests for immutable 2026.1 and 2026.2 while keeping 2026.3 inactive", () => {
    // 1. Exact pre-be830c7 (6f72930) immutable digests and provenance for 2026.1 and 2026.2
    assert.equal(
      sha256Json(TAX_YEAR_2026_RULESET),
      "271bfb6fb893d11cf2265849536af5ed371754a80317002a93ea945a89766148",
    );
    assert.equal(
      sha256Json(TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET),
      "b513e87594c60898d8c5c62803349b707f591c6cd454e44998df1775da807f30",
    );
    assert.equal(TAX_YEAR_2026_RULESET.version, "2026.1");
    assert.equal(TAX_YEAR_2026_RULESET.id, "us-federal-w2-2026-v1");
    assert.equal(
      TAX_YEAR_2026_RULESET.provenance.source,
      "IRS Rev. Proc. 2025-32 / IRB 2025-45 §4.01 and §4.14; SSA 2026 Contribution and Benefit Base; IRS Topic No. 560",
    );
    assert.equal("federalEitcCompletedPhaseoutByStatusCents" in TAX_YEAR_2026_RULESET, false);

    assert.equal(TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.version, "2026.2");
    assert.equal(TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.id, "us-federal-w2-2026-v2-dependent-credits");
    assert.equal(
      TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.provenance.source,
      "IRS Rev. Proc. 2025-32 / IRB 2025-45 §4.01 and §4.05; 2026 Schedule 8812; SSA 2026 Contribution and Benefit Base; IRS Topic No. 560",
    );
    assert.equal(
      "federalEitcCompletedPhaseoutByStatusCents" in TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
      false,
    );

    // Bundled canonical 2026.1 JSON packet remains byte/hash-identical
    const seed = reviewed2026TaxRulesetImport();
    assert.equal(
      seed.canonicalSha256,
      "f145355a7badf25e98f6a468713a1e253126714f176e2e01ac5f0c25e0bc11d4",
    );
    assert.equal(
      seed.sourceSha256,
      "472891303ba95d8a65c9878af390f5ec9d794d891fc8f84710005910a6d69654",
    );

    // 2. Active embedded ruleset stays strictly on 2026.2; inactive 2026.3 candidate cannot become active via default resolution
    assert.strictEqual(getTakeHomePayRuleset(2026), TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET);
    assert.strictEqual(
      getEmbeddedTakeHomePayRulesetByProvenance(2026, "us-federal-w2-2026-v1", "2026.1"),
      TAX_YEAR_2026_RULESET,
    );
    assert.strictEqual(
      getEmbeddedTakeHomePayRulesetByProvenance(
        2026,
        "us-federal-w2-2026-v2-dependent-credits",
        "2026.2",
      ),
      TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
    );
    assert.equal(
      getEmbeddedTakeHomePayRulesetByProvenance(
        2026,
        TAX_YEAR_2026_EITC_CANDIDATE_RULESET.id,
        TAX_YEAR_2026_EITC_CANDIDATE_RULESET.version,
      ),
      null,
    );

    // Default Calculator #1 execution reports immutable 2026.2 provenance
    const defaultCalc = calculateTakeHomePay({
      taxYear: 2026,
      filingStatus: "single",
      stateCode: "TX",
      fullYearResidentConfirmed: true,
      earner1AnnualW2IncomeCents: dollars(100_000),
      monthlyHousingCents: cents(0),
      monthlyLivingExpensesCents: cents(0),
    });
    assert.equal(defaultCalc.status, "ok");
    if (defaultCalc.status !== "ok") return;
    assert.equal(defaultCalc.metadata.ruleset.rulesetId, "us-federal-w2-2026-v2-dependent-credits");
    assert.equal(defaultCalc.metadata.ruleset.version, "2026.2");
  });

  it("preserves historical saved scenario load, comparison, and update notifications for 2026.1 and 2026.2", async () => {
    const baseInput: TakeHomePaySavingsScenarioInput = {
      taxYear: 2026,
      filingStatus: "single",
      stateCode: "TX",
      earner1AnnualW2IncomeCents: 10_000_000,
      earner2AnnualW2IncomeCents: null,
      monthlyHousingCents: 200_000,
      monthlyLivingExpensesCents: 100_000,
      expenseBreakdownCents: {
        food: 40_000,
        transportation: 20_000,
        utilities: 15_000,
        childcare: 0,
        healthcare: 15_000,
        other: 10_000,
      },
    };
    const scenario2026v1: SavedScenario = {
      id: "a746ca9c-65e5-4cc5-ba34-b43ac85d332b",
      name: "Alaska 2026.1",
      createdAt: "2026-11-15T03:05:23.158Z",
      taxRulesetId: null,
      input: { ...baseInput, stateCode: "AK" },
      calculation: {
        schemaVersion: 1,
        engineVersion: "finance-calculation-engine-v1",
        rulesetId: "us-federal-w2-2026-v1",
        rulesetVersion: "2026.1",
        taxYear: 2026,
      },
    };
    const scenario2026v2: SavedScenario = {
      id: "88c0ef6c-9cea-4206-99ba-6f865d6567bb",
      name: "Baseline 2026",
      createdAt: "2026-11-02T01:58:02.480Z",
      updatedAt: "2026-12-02T19:10:29.861Z",
      taxRulesetId: null,
      input: baseInput,
      calculation: {
        schemaVersion: 1,
        engineVersion: "finance-calculation-engine-v1",
        rulesetId: "us-federal-w2-2026-v2-dependent-credits",
        rulesetVersion: "2026.2",
        taxYear: 2026,
      },
    };

    const active = getTakeHomePayRuleset(2026)!;

    // 1. Update notifications remain unchanged: 2026.2 matches active without a popup; 2026.1 triggers ruleset_updated
    const v2Load = inspectSavedScenarioForLoad(scenario2026v2, active);
    assert.equal(v2Load.status, "match");
    if (v2Load.status === "match") {
      assert.equal(v2Load.activeVersion, "2026.2");
    }
    const v1Load = inspectSavedScenarioForLoad(scenario2026v1, active);
    assert.equal(v1Load.status, "mismatch");
    if (v1Load.status === "mismatch") {
      assert.equal(v1Load.mismatchReason, "ruleset_updated");
      assert.equal(v1Load.originalVersion, "2026.1");
      assert.equal(v1Load.latestVersion, "2026.2");
    }

    // 2. Historical resolution returns the exact frozen 2026.1 and 2026.2 snapshots without EITC parameters
    const resolvedV1 = await resolveSavedScenarioHistoricalRulesetWithResolver(
      scenario2026v1,
      async () => null,
    );
    assert.equal(resolvedV1.available, true);
    if (resolvedV1.available) {
      assert.strictEqual(resolvedV1.ruleset, TAX_YEAR_2026_RULESET);
      assert.equal(resolvedV1.ruleset.federalEitcCompletedPhaseoutByStatusCents, undefined);
    }

    const resolvedV2 = await resolveSavedScenarioHistoricalRulesetWithResolver(
      scenario2026v2,
      async () => null,
    );
    assert.equal(resolvedV2.available, true);
    if (resolvedV2.available) {
      assert.strictEqual(resolvedV2.ruleset, TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET);
      assert.equal(resolvedV2.ruleset.federalEitcCompletedPhaseoutByStatusCents, undefined);
    }

    // 3. Saved scenario comparison preserves exact provenance for both 2026.1 and 2026.2
    const comparison = calculateSavedScenarioComparison([scenario2026v1, scenario2026v2]);
    assert.equal(comparison.scenarios.length, 2);
    assert.equal(comparison.scenarios[0].rulesetVersion, "2026.1");
    assert.equal(comparison.scenarios[1].rulesetVersion, "2026.2");
  });

  it("prepares the uniquely identified inactive 2026.3 CanonicalTaxRuleset V2 candidate through the existing annual lifecycle without activating or publishing", async () => {
    const prepared = prepareInactive2026V3EitcCandidateRuleset();
    assert.equal(prepared.lifecycleStatus, "INACTIVE_CANDIDATE");
    assert.equal(prepared.ruleset.schemaVersion, 2);
    assert.equal(prepared.ruleset.id, INACTIVE_2026_EITC_CANDIDATE_IDENTITY.id);
    assert.equal(prepared.ruleset.version, "2026.3");
    assert.equal(prepared.ruleset.taxYear, 2026);
    assert.equal(prepared.ruleset.stateIncomeTaxRulesets.length, 51);
    assert.deepEqual(
      prepared.ruleset.federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents,
      FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
    );

    // Every provisional state packet stays NOT_AUTHORIZED and unattested
    for (const packet of prepared.ruleset.stateIncomeTaxRulesets) {
      assert.equal(packet.runtimeAuthorization, "NOT_AUTHORIZED");
      assert.equal(packet.reviewerAttested, false);
    }

    // Compatible 1:1 with Admin preview & candidate import preparation (read-only in memory)
    const bytes = new TextEncoder().encode(prepared.serializedJson);
    const preview = await previewTaxRulesetJson({
      filename: "us-w2-income-payroll-2026-v3-eitc-candidate.json",
      bytes,
      includeComparison: false,
    });
    assert.equal(preview.valid, true, JSON.stringify(preview.errors));
    assert.equal(preview.canonicalSha256, prepared.canonicalSha256);

    const importReady = prepareCandidateImport({
      filename: "us-w2-income-payroll-2026-v3-eitc-candidate.json",
      bytes,
      approvedCanonicalSha256: preview.canonicalSha256!,
    });
    assert.equal(importReady.ruleset.id, "us-federal-w2-2026-v3-eitc-candidate");
    assert.equal(importReady.ruleset.version, "2026.3");
    const runtimeCandidate = toTakeHomePayTaxRuleset(importReady.ruleset);
    assert.deepEqual(
      runtimeCandidate.federalEitcCompletedPhaseoutByStatusCents,
      FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS,
    );
  });

  it("requires explicitly bound, tax-year-compatible federal ruleset provenance and fails closed on missing context, historical rulesets, or malformed parameters", () => {
    const thresholds = FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS;
    assert.equal(isValidFederalEitcCompletedPhaseoutTable(thresholds), true);

    for (const status of FILING_STATUSES) {
      const ceiling = thresholds[status];
      const oneCentBelow = evaluateFederalEitcCompletedPhaseout({
        taxYear: 2026,
        filingStatus: status,
        boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
        federalAgiCents: cents(ceiling - 1),
      });
      assert.equal(oneCentBelow.conclusivelyZero, false, `${status} 1 cent below must fail closed`);
      assert.equal(oneCentBelow.failureCode, "BELOW_COMPLETED_PHASEOUT_THRESHOLD");
      assert.equal(oneCentBelow.effectiveIncomeCents, cents(ceiling - 1));
      assert.equal(oneCentBelow.thresholdCents, ceiling);

      const exactCeiling = evaluateFederalEitcCompletedPhaseout({
        taxYear: 2026,
        filingStatus: status,
        boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
        federalAgiCents: ceiling,
      });
      assert.equal(exactCeiling.conclusivelyZero, true, `${status} exact ceiling must be conclusively zero`);
      assert.equal(exactCeiling.effectiveIncomeCents, ceiling);
      assert.equal(exactCeiling.thresholdCents, ceiling);
      assert.deepEqual(exactCeiling.rulesetProvenance, {
        taxYear: 2026,
        rulesetId: "us-federal-w2-2026-v3-eitc-candidate",
        version: "2026.3",
      });

      const oneCentAbove = evaluateFederalEitcCompletedPhaseout({
        taxYear: 2026,
        filingStatus: status,
        boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
        federalAgiCents: cents(ceiling + 1),
      });
      assert.equal(oneCentAbove.conclusivelyZero, true);
    }

    // IRC § 32(a)(2)(B): max(federalAGI, federalEarnedIncome) >= completedPhaseoutThreshold
    const earnedExceedsCeiling = evaluateFederalEitcCompletedPhaseout({
      taxYear: 2026,
      filingStatus: "single",
      boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
      federalAgiCents: cents(thresholds.single - 500_00),
      federalEarnedIncomeCents: thresholds.single,
    });
    assert.equal(earnedExceedsCeiling.conclusivelyZero, true);
    assert.equal(earnedExceedsCeiling.effectiveIncomeCents, thresholds.single);

    const agiExceedsCeiling = evaluateFederalEitcCompletedPhaseout({
      taxYear: 2026,
      filingStatus: "single",
      boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
      federalAgiCents: thresholds.single,
      federalEarnedIncomeCents: cents(thresholds.single - 500_00),
    });
    assert.equal(agiExceedsCeiling.conclusivelyZero, true);
    assert.equal(agiExceedsCeiling.effectiveIncomeCents, thresholds.single);

    // Missing bound federal ruleset or mismatched provenance fails closed
    for (const missingOrBad of [
      undefined,
      null,
      { ...TAX_YEAR_2026_EITC_CANDIDATE_RULESET, id: "tampered-id" },
      { ...TAX_YEAR_2026_EITC_CANDIDATE_RULESET, version: "2026.99" },
    ]) {
      const res = evaluateFederalEitcCompletedPhaseout({
        taxYear: 2026,
        filingStatus: "single",
        boundFederalRuleset: missingOrBad as TakeHomeTaxRuleset,
        federalAgiCents: dollars(250_000),
      });
      assert.equal(res.conclusivelyZero, false);
      assert.equal(res.failureCode, "MISSING_BOUND_FEDERAL_RULESET");
    }

    // Tax-year mismatch fails closed
    const wrongYear = evaluateFederalEitcCompletedPhaseout({
      taxYear: 2027,
      filingStatus: "single",
      boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
      federalAgiCents: dollars(250_000),
    });
    assert.equal(wrongYear.conclusivelyZero, false);
    assert.equal(wrongYear.failureCode, "RULESET_TAX_YEAR_MISMATCH");

    // Historical immutable 2026.1 and 2026.2 rulesets cannot inherit candidate EITC parameters
    for (const historical of [TAX_YEAR_2026_RULESET, TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET]) {
      const res = evaluateFederalEitcCompletedPhaseout({
        taxYear: 2026,
        filingStatus: "single",
        boundFederalRuleset: historical,
        federalAgiCents: dollars(250_000),
      });
      assert.equal(res.conclusivelyZero, false);
      assert.equal(res.failureCode, "MISSING_OR_MALFORMED_RULESET_PARAMETERS");
    }

    // Incomplete federal income basis must fail closed even when AGI is well above threshold
    const incompleteBasis = evaluateFederalEitcCompletedPhaseout({
      taxYear: 2026,
      filingStatus: "single",
      boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
      federalAgiCents: dollars(250_000),
      federalIncomeBasisComplete: false,
    });
    assert.equal(incompleteBasis.conclusivelyZero, false);
    assert.equal(incompleteBasis.failureCode, "INCOMPLETE_FEDERAL_INCOME_BASIS");

    // Missing or invalid federal AGI / earned income fails closed
    const missingAgi = evaluateFederalEitcCompletedPhaseout({
      taxYear: 2026,
      filingStatus: "single",
      boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
      federalAgiCents: null,
    });
    assert.equal(missingAgi.conclusivelyZero, false);
    assert.equal(missingAgi.failureCode, "MISSING_OR_INVALID_FEDERAL_AGI");

    const invalidEarned = evaluateFederalEitcCompletedPhaseout({
      taxYear: 2026,
      filingStatus: "single",
      boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
      federalAgiCents: dollars(100_000),
      federalEarnedIncomeCents: cents(-1),
    });
    assert.equal(invalidEarned.conclusivelyZero, false);
    assert.equal(invalidEarned.failureCode, "INVALID_FEDERAL_EARNED_INCOME");

    // Missing or malformed threshold tables inside a bound ruleset fail closed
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
        taxYear: 2026,
        filingStatus: "single",
        boundFederalRuleset: makeCandidateRulesetWithThresholds(badTable),
        federalAgiCents: dollars(250_000),
      });
      assert.equal(res.conclusivelyZero, false);
      assert.equal(res.failureCode, "MISSING_OR_MALFORMED_RULESET_PARAMETERS");
    }

    // Malformed state dependency declaration fails closed
    const malformedDep = evaluateStateFederalCreditDependencies(
      [{ credit: "UNSUPPORTED" as "FEDERAL_EITC", stateCreditName: "X", missingFactKey: "X-2026-credit", failClosedReason: "X" }],
      {
        taxYear: 2026,
        filingStatus: "single",
        boundFederalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
        federalAgiCents: dollars(250_000),
      },
    );
    assert.equal(malformedDep.satisfied, false);
    if (!malformedDep.satisfied) {
      assert.equal(malformedDep.failureCode, "MALFORMED_DEPENDENCY_DECLARATION");
    }
  });

  it("enforces exact-cent cross-engine parity across PA, IN, IA, and MI under inactive 2026.3 candidate and fails closed when ruleset is omitted, 2026.1, or 2026.2", () => {
    const candidate2026 = TAX_YEAR_2026_EITC_CANDIDATE_RULESET;
    const thresholds = candidate2026.federalEitcCompletedPhaseoutByStatusCents!;
    assert.deepEqual(thresholds, FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS);

    const states: readonly ("IA" | "IN" | "MI" | "PA")[] = ["IA", "IN", "MI", "PA"];

    for (const state of states) {
      const packet = packetFor(state);

      // Missing ruleset context, 2026.1, and 2026.2 ALL fail closed in both evaluators (zero static fallback!)
      for (const blockedRuleset of [
        undefined,
        TAX_YEAR_2026_RULESET,
        TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
      ]) {
        const evalBlocked = evaluateAnnualStateIncomeTaxFromPacket(packet, {
          taxYear: 2026,
          filingStatus: "single",
          federalAgiCents: dollars(150_000),
          federalTaxableIncomeCents: dollars(133_900),
          w2GrossWagesCents: dollars(150_000),
          earnerWagesCents: [dollars(150_000)],
          qualifyingDependentCount: 0,
          qualifyingChildCount: 0,
          taxpayerCanBeClaimedAsDependent: false,
          fullYearResidentConfirmed: true,
          federalRuleset: blockedRuleset,
        });
        const legacyBlocked = estimateStandardW2StateIncomeTax2026(
          state,
          {
            taxYear: 2026,
            filingStatus: "single",
            geography: { residenceStateCode: state },
            earners: [{ id: "one", annualW2WagesCents: dollars(150_000) }],
            federalIncome: {
              adjustedGrossIncomeCents: dollars(150_000),
              taxableIncomeCents: dollars(133_900),
            },
            householdStateSpecificFacts: { [`${state}-2026-residency`]: "FULL_YEAR_RESIDENT" },
          },
          {
            qualifyingDependentCount: 0,
            qualifyingChildCount: 0,
            noUnsupportedPreTaxAdjustmentsConfirmed: true,
            taxpayerCanBeClaimedAsDependent: false,
            ...(blockedRuleset !== undefined ? { federalRuleset: blockedRuleset } : {}),
          },
        );
        assert.equal(evalBlocked.calculable, false, `${state} evaluator must fail closed without candidate EITC ruleset`);
        assert.equal(legacyBlocked.finalEstimatedAnnualLiabilityCalculable, false, `${state} legacy must fail closed without candidate EITC ruleset`);
        assert.deepEqual(evalBlocked.missingFactKeys, [`${state}-2026-federalEitcEligibilityAndAmount`]);
        assert.deepEqual(legacyBlocked.missingFactKeys, [`${state}-2026-federalEitcEligibilityAndAmount`]);
        assert.equal(evalBlocked.taxBeforeCreditsCents, legacyBlocked.taxBeforeCreditsCents);
      }

      // Exact-cent threshold-1 cent and exact-threshold parity across all 4 filing statuses under inactive 2026.3 candidate
      for (const status of FILING_STATUSES) {
        if (state === "PA" && status === "marriedFilingSeparately") {
          continue;
        }
        const ceiling = thresholds[status];
        const stdDed = candidate2026.standardDeductionByStatus[status];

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
            federalRuleset: candidate2026,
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
              federalRuleset: candidate2026,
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
    const candidate2026 = TAX_YEAR_2026_EITC_CANDIDATE_RULESET;

    // Case 1: PA Box 16 ($75k) ABOVE ceiling, confirmed federal AGI ($60k) BELOW ceiling -> fails closed on WPTC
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
      federalRuleset: candidate2026,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        earners: [{ paW2Box16CompensationCents: dollars(75_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(box16AboveButAgiBelow.calculable, false);
    assert.equal(box16AboveButAgiBelow.taxBeforeCreditsCents, cents(230_250));
    assert.equal(box16AboveButAgiBelow.estimatedTaxAfterCreditsCents, null);
    assert.deepEqual(box16AboveButAgiBelow.missingFactKeys, ["PA-2026-federalEitcEligibilityAndAmount"]);

    // Case 2: PA Box 16 ($60k) BELOW ceiling, confirmed federal AGI ($70k) ABOVE ceiling -> resolves cleanly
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
      federalRuleset: candidate2026,
      stateSpecificInputs: {
        household: { taxpayerCanBeClaimedAsDependent: false },
        earners: [{ paW2Box16CompensationCents: dollars(60_000) }],
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(box16BelowButAgiAbove.calculable, true);
    assert.equal(box16BelowButAgiAbove.taxableIncomeCents, dollars(60_000));
    assert.equal(box16BelowButAgiAbove.estimatedTaxAfterCreditsCents, cents(184_200));

    // Case 3: Wrong-year federal ruleset fails closed in legacy profile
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
        federalRuleset: { ...candidate2026, year: 2027 },
      },
    );
    assert.equal(legacyWrongYearRuleset.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(legacyWrongYearRuleset.missingFactKeys, ["IN-2026-federalEitcEligibilityAndAmount"]);
    assert.match(legacyWrongYearRuleset.unsupportedReason ?? "", /does not match requested tax year/i);
  });

  it("enforces V2 schema validation rules, synthetic 2027 rollover, and strict runtime bridge context isolation", () => {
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

    // 3. Duplicate federalCreditDependencies and unpaired unresolvedCredits keys are rejected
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

    // 4. Synthetic 2027 rollover via explicitly bound V2 ruleset (zero state-packet threshold or code edits)
    const synthetic2027Thresholds: Record<FilingStatus, MoneyCents> = {
      single: dollars(65_000),
      marriedFilingJointly: dollars(72_500),
      marriedFilingSeparately: dollars(65_000),
      headOfHousehold: dollars(65_000),
    };
    const v2Rollover2027: CanonicalTaxRulesetV2 = createCanonicalTaxRulesetV2(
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
    );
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

    // Direct trustedRuntimeTaxEngine call without confirmed federalAgiCents fails closed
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

    // Direct trustedRuntimeTaxEngine legacy call WITHOUT context.ruleset fails closed on PA (no static fallback)
    const legacyPaProvider = createTrustedPublishedTaxAuthorizationProvider({
      taxYear: 2026,
      decisions: [
        {
          jurisdiction: "PA",
          component: "stateIndividualIncomeTax",
          evidencePacket: { sha256: currentFlatRateStateIncomeTaxEvidenceSha256() },
          acceptanceRecord: null,
          reviewerAttestation: {
            required: true,
            attested: true,
            reviewerId: "test-reviewer-legacy-pa",
            reviewedAt: "2026-12-05T12:00:00.000Z",
          },
          productionUseAuthorized: true,
        },
      ],
    });
    const missingRulesetLegacyResult = evaluateTrustedRuntimeTaxComponents(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "PA",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: dollars(150_000),
      },
      {
        taxYear: 2026,
        filingStatus: "single",
        geography: { residenceStateCode: "PA" },
        earners: [{ id: "one", annualW2WagesCents: dollars(150_000) }],
        federalIncome: {
          adjustedGrossIncomeCents: dollars(150_000),
          taxableIncomeCents: dollars(133_900),
        },
        householdStateSpecificFacts: { "PA-2026-residency": "FULL_YEAR_RESIDENT" },
      },
      legacyPaProvider,
      undefined,
    );
    assert.equal(missingRulesetLegacyResult.stateIncomeTax?.availability, "UNAVAILABLE");
    assert.equal(missingRulesetLegacyResult.stateIncomeTax?.annualCents, null);
    assert.match(
      missingRulesetLegacyResult.stateIncomeTax?.missingReason ?? "",
      /explicitly bound immutable annual federal ruleset/i,
    );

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
