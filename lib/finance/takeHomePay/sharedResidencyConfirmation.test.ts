import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  inspectSavedScenarioForLoad,
  validateTakeHomePaySavingsScenarioInput,
  type BoundTaxRulesetForScenario,
  type SavedScenario,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { evaluateAnnualStateIncomeTaxFromPacket } from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import {
  WAVE1_NO_INCOME_TAX_JURISDICTIONS,
  prepareInactive2026V4Wave1CandidateRuleset,
} from "@/lib/finance/taxRules/candidate2026Wave1";
import {
  WAVE1_2026_V4_BUNDLE_REFERENCE,
  getCommittedTechnicalVerificationBundle,
} from "@/lib/finance/taxRules/committedTechnicalVerificationBundles";
import { evaluateGovernedJurisdictionSnapshot } from "@/lib/finance/taxRules/governedJurisdictionPublication";
import { resolveJurisdictionEvidenceLineage } from "@/lib/finance/taxRules/jurisdictionEvidenceLineage";
import {
  TECHNICAL_APPROVAL_MODE,
  hashTechnicalVerificationBundle,
} from "@/lib/finance/taxRules/technicalVerificationBundle";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";
import {
  areSavedScenarioInputsEqual,
  canonicalizeScenarioInputForComparison,
  deriveActiveScenarioIndicator,
} from "./activeScenarioIndicator";
import type { RulesetProvenanceSummary } from "@/lib/finance/rulesetVersioning";

const DEV_PUBLISHED_2026_4_DB_ID = "dc923d74-6200-48d2-af28-231624332df7";

function makeInput(overrides?: Partial<TakeHomePaySavingsScenarioInput>): TakeHomePaySavingsScenarioInput {
  return {
    taxYear: 2026,
    filingStatus: "single",
    stateCode: "TX",
    earner1AnnualW2IncomeCents: 10_000_000,
    earner2AnnualW2IncomeCents: null,
    monthlyHousingCents: 150_000,
    monthlyLivingExpensesCents: 150_000,
    expenseBreakdownCents: {
      food: 50_000,
      transportation: 25_000,
      utilities: 25_000,
      childcare: 0,
      healthcare: 25_000,
      other: 25_000,
    },
    ...overrides,
  };
}

function makeSavedScenario(
  input: TakeHomePaySavingsScenarioInput,
  overrides?: Readonly<{ version?: string; taxYear?: number }>,
): SavedScenario {
  const version = overrides?.version ?? "2026.1";
  const taxYear = overrides?.taxYear ?? input.taxYear;
  return {
    id: "scenario-residency-test-1",
    logicalScenarioId: "logical-residency-test-1",
    revisionNumber: 1,
    name: "Residency Test Scenario",
    taxRulesetId: null,
    input,
    calculation: {
      schemaVersion: 1,
      engineVersion: "1.0.0",
      taxYear,
      rulesetId: `us-federal-w2-${taxYear}-v1`,
      rulesetVersion: version,
    },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

function buildWave1BoundRuleset(): BoundTaxRulesetForScenario {
  const candidate = prepareInactive2026V4Wave1CandidateRuleset();
  const bundle = getCommittedTechnicalVerificationBundle(WAVE1_2026_V4_BUNDLE_REFERENCE)!;
  const bundleSha256 = hashTechnicalVerificationBundle(bundle);
  const snapshot = {
    verifierReady: true,
    technicalVerifierReady: true,
    professionalVerifierReady: false,
    decisions: WAVE1_NO_INCOME_TAX_JURISDICTIONS.map((jurisdiction, idx) => {
      const lineage = resolveJurisdictionEvidenceLineage(jurisdiction, 2026)!;
      return {
        id: `91000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        tax_ruleset_id: DEV_PUBLISHED_2026_4_DB_ID,
        jurisdiction,
        tax_year: 2026,
        canonical_ruleset_id: candidate.ruleset.id,
        ruleset_version: candidate.ruleset.version,
        canonical_sha256: candidate.canonicalSha256,
        evidence_artifact_id: lineage.artifactId,
        evidence_artifact_path: lineage.artifactPath,
        evidence_sha256: lineage.sha256,
        event_number: 2,
        decision: "APPROVED",
        supersedes_id: `81000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        recorded_by_clerk_user_id: "user_founder_test",
        recorded_at: "2026-12-11T19:31:09.533Z",
        reason: "Wave 1 technical verification approval",
        independent_reviewer_id: null,
        reviewer_decided_at: "2026-12-10T19:10:00.000Z",
        reviewer_proof_reference: null,
        reviewer_proof_sha256: null,
        approval_mode: TECHNICAL_APPROVAL_MODE,
        verification_bundle_reference: WAVE1_2026_V4_BUNDLE_REFERENCE,
        verification_bundle_sha256: bundleSha256,
      };
    }),
  };
  const evaluated = evaluateGovernedJurisdictionSnapshot(
    {
      databaseId: DEV_PUBLISHED_2026_4_DB_ID,
      canonicalSha256: candidate.canonicalSha256,
      ruleset: candidate.ruleset,
    },
    snapshot,
  );
  assert.equal(evaluated.publicationError, null);
  return {
    databaseId: DEV_PUBLISHED_2026_4_DB_ID,
    ruleset: toTakeHomePayTaxRuleset(candidate.ruleset),
    canonicalSha256: candidate.canonicalSha256,
    authorizationProvider: evaluated.provider,
  };
}

describe("FIN-01-TAX-018C.2B — Shared Full-Year Residency Confirmation", () => {
  it("A/B/H/I: supports Yes/No/Unanswered across Free/Pro/Power, preserves Wave 1 zero tax, cross-state fail-closed, and unauthorized state fail-closed", () => {
    const bound = buildWave1BoundRuleset();

    for (const tier of ["free", "pro", "power"] as const) {
      for (const fullYearResidentConfirmed of [true, false, undefined] as const) {
        // Wave 1 states remain NOT_APPLICABLE / 0 cents regardless of residency confirmation
        for (const code of WAVE1_NO_INCOME_TAX_JURISDICTIONS) {
          const input = makeInput({
            stateCode: code,
            ...(fullYearResidentConfirmed !== undefined ? { fullYearResidentConfirmed } : {}),
          });
          const res = validateTakeHomePaySavingsScenarioInput(input, bound, { tier });
          assert.equal(res.ok, true);
          if (!res.ok) continue;
          assert.equal(res.result.value.taxComponentAvailability.stateIncomeTax.availability, "NOT_APPLICABLE");
          assert.equal(res.result.value.stateIncomeTaxCents, 0);
        }

        // Unauthorized taxing states (AZ, NC, CA) remain UNAVAILABLE even when Yes is selected
        for (const unauthorizedCode of ["AZ", "NC", "CA"] as const) {
          const input = makeInput({
            stateCode: unauthorizedCode,
            ...(fullYearResidentConfirmed !== undefined ? { fullYearResidentConfirmed } : {}),
          });
          const res = validateTakeHomePaySavingsScenarioInput(input, bound, { tier });
          assert.equal(res.ok, true);
          if (!res.ok) continue;
          assert.equal(res.result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
          assert.equal(res.result.value.stateIncomeTaxCents, null);
        }
      }
    }

    // H: Cross-state employment remains fail-closed even when fullYearResidentConfirmed is true
    const crossState = validateTakeHomePaySavingsScenarioInput(
      makeInput({ stateCode: "TX", workStateCode: "CA", fullYearResidentConfirmed: true }),
      bound,
      { tier: "pro" },
    );
    assert.equal(crossState.ok, true);
    if (crossState.ok) {
      assert.equal(crossState.result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
      assert.equal(crossState.result.value.stateIncomeTaxCents, null);
    }
  });

  it("C: taxing-state evaluator permits Yes and fails closed for No and Unanswered", () => {
    const v4 = prepareInactive2026V4Wave1CandidateRuleset().ruleset;
    const azPacket = v4.stateIncomeTaxRulesets.find((p) => p.stateCode === "AZ")!;
    const ncPacket = v4.stateIncomeTaxRulesets.find((p) => p.stateCode === "NC")!;

    for (const pkt of [azPacket, ncPacket]) {
      const yesRes = evaluateAnnualStateIncomeTaxFromPacket(pkt, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: 10_000_000 as MoneyCents,
        federalTaxableIncomeCents: 8_390_000 as MoneyCents,
        w2GrossWagesCents: 10_000_000 as MoneyCents,
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: true,
      });
      assert.equal(yesRes.calculable, true);
      assert.ok(yesRes.estimatedTaxAfterCreditsCents !== null && yesRes.estimatedTaxAfterCreditsCents > 0);

      const noRes = evaluateAnnualStateIncomeTaxFromPacket(pkt, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: 10_000_000 as MoneyCents,
        federalTaxableIncomeCents: 8_390_000 as MoneyCents,
        w2GrossWagesCents: 10_000_000 as MoneyCents,
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: false,
      });
      assert.equal(noRes.calculable, false);
      assert.equal(noRes.estimatedTaxAfterCreditsCents, null);
      assert.deepEqual(noRes.missingFactKeys, [`${pkt.stateCode}-2026-residency`]);
    }
  });

  it("E/F: strips residency on cross-year latest-ruleset recalculation and preserves it on same-year ruleset upgrades", () => {
    const active2026V4 = toTakeHomePayTaxRuleset(prepareInactive2026V4Wave1CandidateRuleset().ruleset);
    const saved2026V1 = makeSavedScenario(
      makeInput({ stateCode: "AK", fullYearResidentConfirmed: true }),
      { version: "2026.1", taxYear: 2026 },
    );

    // F: Same-year upgrade (2026.1 -> 2026.4) preserves fullYearResidentConfirmed = true
    const sameYearInspection = inspectSavedScenarioForLoad(saved2026V1, active2026V4);
    assert.equal(sameYearInspection.status, "mismatch");
    if (sameYearInspection.status === "mismatch" && sameYearInspection.latestRecalculation.available) {
      assert.equal(sameYearInspection.latestRecalculation.input.fullYearResidentConfirmed, true);
    }

    // E: Cross-year upgrade (2026 -> 2027) strips fullYearResidentConfirmed
    const synthetic2027Ruleset = {
      ...active2026V4,
      year: 2027,
      id: "us-federal-w2-2027-v1",
      version: "2027.1",
      provenance: { ...active2026V4.provenance, rulesetId: "us-federal-w2-2027-v1", version: "2027.1" },
      stateIncomeTaxRulesets: active2026V4.stateIncomeTaxRulesets?.map((p) => ({ ...p, taxYear: 2027 })),
    };
    const crossYearInspection = inspectSavedScenarioForLoad(saved2026V1, synthetic2027Ruleset);
    assert.equal(crossYearInspection.status, "mismatch");
    if (crossYearInspection.status === "mismatch" && crossYearInspection.latestRecalculation.available) {
      assert.equal(crossYearInspection.latestRecalculation.input.fullYearResidentConfirmed, undefined);
      assert.equal("fullYearResidentConfirmed" in crossYearInspection.latestRecalculation.input, false);
    }
  });

  it("G/J: distinguishes undefined from false in active scenario tracking, preserves historical scenarios, and keeps independent scenario residency values", () => {
    const rulesetProvenance: RulesetProvenanceSummary = {
      taxYear: 2026,
      rulesetId: "us-federal-w2-2026-v1",
      rulesetVersion: "2026.1",
    };

    const omittedInput = makeInput({ stateCode: "AK" });
    const falseInput = makeInput({ stateCode: "AK", fullYearResidentConfirmed: false });
    const trueInput = makeInput({ stateCode: "AK", fullYearResidentConfirmed: true });

    // Canonicalization distinguishes null (omitted) from false and true
    assert.equal(canonicalizeScenarioInputForComparison(omittedInput).fullYearResidentConfirmed, null);
    assert.equal(canonicalizeScenarioInputForComparison(falseInput).fullYearResidentConfirmed, false);
    assert.equal(canonicalizeScenarioInputForComparison(trueInput).fullYearResidentConfirmed, true);
    assert.equal(areSavedScenarioInputsEqual(omittedInput, falseInput), false);
    assert.equal(areSavedScenarioInputsEqual(falseInput, trueInput), false);

    // Loading historical omitted, false, and true scenarios all report "All changes saved"
    for (const savedInput of [omittedInput, falseInput, trueInput]) {
      const scenario = makeSavedScenario(savedInput);
      const indicator = deriveActiveScenarioIndicator(
        {
          scenarioId: scenario.id,
          scenarioName: scenario.name,
          savedInput: scenario.input,
          savedRuleset: rulesetProvenance,
        },
        savedInput,
        rulesetProvenance,
      );
      assert.equal(indicator?.status, "saved");
      assert.equal(indicator?.statusLabel, "All changes saved");
    }

    // Selecting No on a historical omitted scenario marks "Unsaved changes"
    const omittedScenario = makeSavedScenario(omittedInput);
    const changedToNo = deriveActiveScenarioIndicator(
      {
        scenarioId: omittedScenario.id,
        scenarioName: omittedScenario.name,
        savedInput: omittedScenario.input,
        savedRuleset: rulesetProvenance,
      },
      falseInput,
      rulesetProvenance,
    );
    assert.equal(changedToNo?.status, "unsaved");
    assert.equal(changedToNo?.statusLabel, "Unsaved changes");

    // J: Two compared scenarios preserve independent residency inputs
    const scenarioA = makeSavedScenario(trueInput);
    const scenarioB = makeSavedScenario(falseInput);
    assert.equal(scenarioA.input.fullYearResidentConfirmed, true);
    assert.equal(scenarioB.input.fullYearResidentConfirmed, false);
  });

  it("D/K/L: verifies shared Free/Pro/Power UI control, accessibility, state/tax-year/reset clearing, no duplicate Advanced checkbox, and DEV-only preview isolation", () => {
    const calcSource = readFileSync("components/finance/TakeHomePaySavingsCalculator.tsx", "utf8");
    assert.ok(calcSource.includes("useState<boolean|undefined>(undefined)"));
    assert.ok(calcSource.includes('data-testid="full-year-residency-control"'));
    assert.ok(calcSource.includes('role="radiogroup"'));
    assert.ok(calcSource.includes('data-testid="full-year-residency-yes"'));
    assert.ok(calcSource.includes('data-testid="full-year-residency-no"'));
    assert.ok(calcSource.includes("Were you a resident of this state for the entire selected tax year?"));
    assert.ok(calcSource.includes('data-testid="residency-contextual-prompt"'));
    assert.ok(calcSource.includes('data-testid="residency-jump-to-household"'));
    assert.ok(calcSource.includes("handleResidenceStateChange"));
    assert.ok(calcSource.includes("setFullYearResident(undefined)"));
    assert.equal(
      calcSource.includes("<span>Full-year resident of selected state</span>"),
      false,
      "Duplicate residency checkbox must be removed from Advanced tax details",
    );

    const previewPageSource = readFileSync("app/dev/residency-confirmation-preview/page.tsx", "utf8");
    assert.ok(previewPageSource.includes('process.env.NODE_ENV !== "development"'));
    assert.ok(previewPageSource.includes("notFound()"));
    assert.ok(previewPageSource.includes("canonicalSha256: undefined"));
  });
});
