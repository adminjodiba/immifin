import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildSalaryLocationSavedScenarioRpcPayload } from "@/lib/finance/salaryLocation/savedScenarios";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { ResolvedLocationCostData } from "@/lib/finance/locationCost/types";
import {
  calculateSalaryLocationComparison,
  resolveFreeTierHouseholdBenchmark,
  presentSalaryLocationSnapshot,
} from "@/lib/finance/salaryLocation/calculate";
import {
  WAVE1_NO_INCOME_TAX_JURISDICTIONS,
  prepareInactive2026V4Wave1CandidateRuleset,
} from "@/lib/finance/taxRules/candidate2026Wave1";
import {
  RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS,
  prepareInactive2026V6HotfixCandidateRuleset,
} from "@/lib/finance/taxRules/candidate2026Release";
import {
  RELEASE_2026_V6_BUNDLE_REFERENCE,
  WAVE1_2026_V4_BUNDLE_REFERENCE,
  getCommittedTechnicalVerificationBundle,
} from "@/lib/finance/taxRules/committedTechnicalVerificationBundles";
import { evaluateGovernedJurisdictionSnapshot } from "@/lib/finance/taxRules/governedJurisdictionPublication";
import { resolveJurisdictionEvidenceLineage } from "@/lib/finance/taxRules/jurisdictionEvidenceLineage";
import { TECHNICAL_APPROVAL_MODE, hashTechnicalVerificationBundle } from "@/lib/finance/taxRules/technicalVerificationBundle";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";

const cents = (v: number): MoneyCents => v as MoneyCents;

function makeColData(rppBps: number, fmr1BrCents: number): ResolvedLocationCostData {
  return {
    rpp: {
      datasetVersionId: "rpp-2024",
      versionLabel: "bea-rpp-2024",
      vintageYear: 2024,
      geoScope: "METRO_AREA",
      geoName: "Sample Metro",
      allItemsBps: rppBps,
      goodsBps: rppBps,
      rentsBps: rppBps,
      utilitiesBps: rppBps,
      otherServicesBps: rppBps,
    },
    hudFmr: {
      datasetVersionId: "hud-2026",
      versionLabel: "hud-fmr-fy2026",
      vintageYear: 2026,
      geoScope: "COUNTY",
      br0Cents: cents(fmr1BrCents - 20000),
      br1Cents: cents(fmr1BrCents),
      br2Cents: cents(fmr1BrCents + 30000),
      br3Cents: cents(fmr1BrCents + 70000),
      br4Cents: cents(fmr1BrCents + 110000),
    },
    blsCe: {
      datasetVersionId: "bls-2024",
      versionLabel: "bls-ce-2024",
      vintageYear: 2024,
      householdSize: 2,
      foodHomeAnnualCents: cents(600000),
      foodAwayAnnualCents: cents(300000),
      transportationAnnualCents: cents(960000),
      utilitiesAnnualCents: cents(360000),
      healthcareAnnualCents: cents(420000),
      otherNonTaxAnnualCents: cents(480000),
    },
    childcare: {
      datasetVersionId: "ndcp-2022",
      versionLabel: "dol-ndcp-2022",
      vintageYear: 2022,
      geoScope: "COUNTY",
      availability: "VERIFIED",
      preschoolMonthlyCents: cents(110000),
      unavailabilityReason: null,
    },
    propertyTax: {
      datasetVersionId: "acs-2024",
      versionLabel: "acs-5yr-2024",
      geoScope: "COUNTY",
      effectiveRatePpm: 15000,
      availability: "VERIFIED",
    },
  };
}

const NO_LOCAL_TAX = () => ({
  availability: "NOT_APPLICABLE" as const,
  annualCents: cents(0),
  sourceLabel: "No local income tax",
  disclosure: null,
});

describe("Calculator #3 — Salary & Location Comparison Domain Engine (FIN-CALC-03)", () => {
  const candidate = prepareInactive2026V4Wave1CandidateRuleset();
  const ruleset = toTakeHomePayTaxRuleset(candidate.ruleset);
  const bundle = getCommittedTechnicalVerificationBundle(WAVE1_2026_V4_BUNDLE_REFERENCE);
  assert.ok(bundle, "Committed Wave 1 technical verification bundle must exist");
  const bundleSha256 = hashTechnicalVerificationBundle(bundle);
  const dbId = "dc923d74-6200-48d2-af28-231624332df7";
  const { provider: authProvider } = evaluateGovernedJurisdictionSnapshot(
    {
      databaseId: dbId,
      canonicalSha256: candidate.canonicalSha256,
      ruleset: candidate.ruleset,
    },
    {
      verifierReady: true,
      technicalVerifierReady: true,
      professionalVerifierReady: false,
      decisions: WAVE1_NO_INCOME_TAX_JURISDICTIONS.map((jurisdiction, idx) => {
        const lineage = resolveJurisdictionEvidenceLineage(jurisdiction, 2026)!;
        return {
          id: `90000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
          tax_ruleset_id: dbId,
          jurisdiction,
          tax_year: 2026,
          canonical_ruleset_id: candidate.ruleset.id,
          ruleset_version: candidate.ruleset.version,
          canonical_sha256: candidate.canonicalSha256,
          evidence_artifact_id: lineage.artifactId,
          evidence_artifact_path: lineage.artifactPath,
          evidence_sha256: lineage.sha256,
          event_number: 2,
          decision: "APPROVED" as const,
          supersedes_id: `80000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
          recorded_by_clerk_user_id: "user_founder_admin_test",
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
    },
  );

  it("enforces Free-tier household benchmarks by filing status", () => {
    assert.deepEqual(
      {
        adults: resolveFreeTierHouseholdBenchmark("single").adults,
        children: resolveFreeTierHouseholdBenchmark("single").children,
      },
      { adults: 1, children: 0 },
    );
    assert.deepEqual(
      {
        adults: resolveFreeTierHouseholdBenchmark("marriedFilingJointly").adults,
        children: resolveFreeTierHouseholdBenchmark("marriedFilingJointly").children,
      },
      { adults: 2, children: 0 },
    );
    assert.deepEqual(
      {
        adults: resolveFreeTierHouseholdBenchmark("headOfHousehold").adults,
        children: resolveFreeTierHouseholdBenchmark("headOfHousehold").children,
      },
      { adults: 1, children: 1 },
    );
  });

  it("computes Public COL-adjusted equivalent salary and strips taxes/spouse income", () => {
    const res = calculateSalaryLocationComparison({
      input: {
        taxYear: 2026,
        filingStatus: "single",
        locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(10_000_000), spouseAnnualW2Cents: cents(5_000_000) },
        locationB: { stateCode: "FL", primaryAnnualW2Cents: cents(11_000_000) },
      },
      tier: "public",
      powerIntelligenceEnabled: false,
      ruleset,
      authProvider,
      colDataA: makeColData(10000, 150000),
      colDataB: makeColData(11000, 180000),
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    });
    assert.equal(res.locationA.spouseAnnualW2Cents, 0);
    assert.equal(res.locationA.taxes, null);
    assert.equal(res.colEquivalentSalaryB.annualCents, 11_000_000);
    assert.equal(res.savingsBreakEvenSalaryB.status, "LOCKED_POWER_ONLY");
    assert.equal(res.winnerStatus, "PUBLIC_COL_ONLY");
  });

  it("calculates per-earner Social Security cap separately for Pro dual-earner household and locks break-even to Power", () => {
    // Two earners each at $120,000 ($240,000 combined): each is below SS cap (~$184,500),
    // so BOTH pay full 6.2% SS tax (higher than a single $240,000 earner capped once).
    const dualRes = calculateSalaryLocationComparison({
      input: {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        adults: 2,
        children: 0,
        paidChildcareApplicable: false,
        locationA: {
          stateCode: "TX",
          primaryAnnualW2Cents: cents(12_000_000),
          spouseAnnualW2Cents: cents(12_000_000),
          housing: { mode: "renting", rentMode: "ESTIMATED" },
        },
        locationB: {
          stateCode: "FL",
          primaryAnnualW2Cents: cents(24_000_000),
          spouseAnnualW2Cents: cents(0),
          housing: { mode: "renting", rentMode: "ESTIMATED" },
        },
      },
      tier: "pro",
      powerIntelligenceEnabled: false,
      ruleset,
      authProvider,
      colDataA: makeColData(10000, 160000),
      colDataB: makeColData(10000, 160000),
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    });

    assert.ok(dualRes.locationA.taxes && dualRes.locationB.taxes);
    // Dual earner pays MORE Social Security than single earner at identical $240K household income
    assert.ok(
      dualRes.locationA.taxes.socialSecurityCents > dualRes.locationB.taxes.socialSecurityCents,
    );
    // Break-even salary MUST be locked for Pro (Founder Decision #4)
    assert.equal(dualRes.savingsBreakEvenSalaryB.status, "LOCKED_POWER_ONLY");
    assert.equal(dualRes.savingsBreakEvenSalaryB.requiredPrimaryAnnualW2Cents, null);
    // Savings rate is strictly based on take-home income
    assert.ok(dualRes.locationA.savingsRateOnTakeHomeBps !== null);
  });

  it("gates deterministic dual-earner break-even salary to Power + Intelligence enabled, holding Spouse B fixed", () => {
    const baseParams = {
      input: {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly" as const,
        adults: 2,
        children: 0,
        paidChildcareApplicable: false,
        locationA: {
          stateCode: "TX",
          primaryAnnualW2Cents: cents(12_000_000),
          spouseAnnualW2Cents: cents(6_000_000),
          housing: { mode: "renting" as const, rentMode: "ESTIMATED" as const },
        },
        locationB: {
          stateCode: "FL",
          primaryAnnualW2Cents: cents(10_000_000),
          spouseAnnualW2Cents: cents(5_000_000),
          housing: { mode: "renting" as const, rentMode: "ESTIMATED" as const },
        },
      },
      tier: "power" as const,
      ruleset,
      authProvider,
      colDataA: makeColData(10000, 160000),
      colDataB: makeColData(11000, 220000),
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    };

    // Power with Intelligence disabled -> INTELLIGENCE_DISABLED
    const disabledRes = calculateSalaryLocationComparison({
      ...baseParams,
      powerIntelligenceEnabled: false,
    });
    assert.equal(disabledRes.savingsBreakEvenSalaryB.status, "INTELLIGENCE_DISABLED");
    assert.equal(disabledRes.savingsBreakEvenSalaryB.requiredPrimaryAnnualW2Cents, null);

    // Power with Intelligence enabled -> deterministic solver holding Spouse B ($50k) fixed
    const enabledRes = calculateSalaryLocationComparison({
      ...baseParams,
      powerIntelligenceEnabled: true,
    });
    assert.equal(enabledRes.savingsBreakEvenSalaryB.status, "CALCULATED");
    assert.equal(enabledRes.savingsBreakEvenSalaryB.spouseBHeldFixedAnnualCents, 5_000_000);
    assert.ok(
      (enabledRes.savingsBreakEvenSalaryB.requiredPrimaryAnnualW2Cents ?? 0) > 12_000_000,
    );
  });

  it("declares NO definitive winner (INCONCLUSIVE_PARTIAL_DATA) when an isolated state (e.g. WI) is selected", () => {
    const res = calculateSalaryLocationComparison({
      input: {
        taxYear: 2026,
        filingStatus: "single",
        locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(10_000_000) },
        locationB: { stateCode: "WI", primaryAnnualW2Cents: cents(13_000_000) },
      },
      tier: "power",
      powerIntelligenceEnabled: true,
      ruleset,
      authProvider,
      colDataA: makeColData(10000, 150000),
      colDataB: makeColData(10000, 150000),
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    });
    assert.equal(res.isPartialComparison, true);
    assert.equal(res.winnerStatus, "INCONCLUSIVE_PARTIAL_DATA");
    assert.equal(res.savingsBreakEvenSalaryB.status, "UNAVAILABLE_PARTIAL_DATA");
  });

  it("keeps CA employee payroll visible and Free savings-rate locked with partial coverage", () => {
    const result = calculateSalaryLocationComparison({
      input: {
        taxYear: 2026,
        filingStatus: "single",
        locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(10_000_000) },
        locationB: { stateCode: "CA", primaryAnnualW2Cents: cents(10_000_000) },
      },
      tier: "free",
      powerIntelligenceEnabled: false,
      ruleset,
      authProvider,
      colDataA: makeColData(10000, 150000),
      colDataB: makeColData(11000, 180000),
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    });
    assert.equal(result.locationB.taxes?.stateEmployeePayrollCents, 130_000);
    assert.equal(result.locationB.taxes?.stateEmployeePayrollAvailability, "VERIFIED");
    assert.equal(result.locationB.taxes?.localEmployeePayrollAvailability, "UNAVAILABLE");
    assert.equal(result.locationB.taxes?.localEmployeePayrollCents, null);
    assert.equal(result.locationB.taxes?.localIncomeAvailability, "UNAVAILABLE");
    assert.equal(result.locationB.annualTakeHomeCents, result.locationB.annualKnownTaxTakeHomeCents);
    assert.equal(result.locationB.annualNetSavingsCents, result.locationB.annualKnownTaxTakeHomeCents! - result.locationB.locationCost!.knownAnnualExpensesCents);
    assert.ok(!result.locationB.missingComponents.includes("Local Employee Payroll Tax (CA)"));
    assert.ok(!result.locationB.missingComponents.includes("Local Income Tax (CA)"));
    assert.ok(result.locationB.disclosures.some((d) => d.includes("Local employee payroll tax may apply")));
    assert.equal(result.locationA.savingsRateOnTakeHomeBps, null);
    assert.equal(result.locationB.savingsRateOnTakeHomeBps, null);
    assert.equal(result.winnerStatus, "INCONCLUSIVE_PARTIAL_DATA");
    assert.equal(result.provenance.colDatasetVintages?.beaRpp, "bea-rpp-2024 (2024)");
  });

  it("estimates partial expenses and tax savings without declaring a winner, including historical snapshots", () => {
    const incomplete = { ...makeColData(10000, 150000), hudFmr: null };
    const result = calculateSalaryLocationComparison({
      input: {
        taxYear: 2026, filingStatus: "single",
        locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(18_000_000) },
        locationB: { stateCode: "WI", primaryAnnualW2Cents: cents(25_000_000) },
      },
      tier: "pro", powerIntelligenceEnabled: false, ruleset, authProvider,
      colDataA: makeColData(10000, 150000), colDataB: incomplete,
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    });
    const b = result.locationB;
    assert.equal(b.locationCost?.totalAnnualExpensesCents, null);
    assert.ok(b.locationCost!.knownAnnualExpensesCents > 0);
    assert.equal(b.taxes?.totalAnnualTaxesCents, null);
    assert.equal(b.annualTakeHomeCents, b.annualKnownTaxTakeHomeCents);
    assert.equal(b.annualNetSavingsCents, b.annualTakeHomeCents! - b.locationCost!.knownAnnualExpensesCents);
    assert.equal(b.savingsRateOnTakeHomeBps, Math.round(b.annualNetSavingsCents! / b.annualTakeHomeCents! * 10_000));
    assert.ok(b.missingComponents.length > 1);
    assert.equal(result.winnerStatus, "INCONCLUSIVE_PARTIAL_DATA");
    assert.equal(result.deltasBMinusA.annualNetSavingsCents, b.annualNetSavingsCents! - result.locationA.annualNetSavingsCents!);
    const historical = presentSalaryLocationSnapshot({
      ...result,
      locationB: { ...b, annualTakeHomeCents: null, monthlyTakeHomeCents: null, annualNetSavingsCents: null, monthlyNetSavingsCents: null, savingsRateOnTakeHomeBps: null },
    });
    assert.equal(historical.locationB.annualNetSavingsCents, b.annualNetSavingsCents);
    assert.equal(historical.winnerStatus, "INCONCLUSIVE_PARTIAL_DATA");
  });

  it("integrates shared engine dependent credits (2026.6) and local employee payroll coverage (TX complete vs PA fail-closed)", () => {
    const v6 = prepareInactive2026V6HotfixCandidateRuleset();
    const v6Bundle = getCommittedTechnicalVerificationBundle(RELEASE_2026_V6_BUNDLE_REFERENCE)!;
    const v6BundleSha = hashTechnicalVerificationBundle(v6Bundle);
    const v6DbId = "66666666-6666-4666-8666-666666666666";
    const v6Snapshot = {
      verifierReady: true,
      technicalVerifierReady: true,
      professionalVerifierReady: false,
      decisions: RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS.map((jurisdiction) => {
        const packet = v6.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === jurisdiction)!;
        const lineage = resolveJurisdictionEvidenceLineage(jurisdiction, 2026, packet.evidencePacketSha256)!;
        return {
          id: `dec-v6-${jurisdiction}`,
          tax_ruleset_id: v6DbId,
          tax_year: 2026,
          canonical_ruleset_id: v6.ruleset.id,
          ruleset_version: v6.ruleset.version,
          canonical_sha256: v6.canonicalSha256,
          jurisdiction,
          evidence_artifact_id: lineage.artifactId,
          evidence_artifact_path: lineage.artifactPath,
          evidence_sha256: lineage.sha256,
          event_number: 2,
          decision: "APPROVED" as const,
          supersedes_id: null,
          recorded_by_clerk_user_id: "user_founder_hotfix_001",
          recorded_at: "2026-12-20T14:05:00.000Z",
          reason: "IMM-FIN-PROD-DEFECT-001/002 Calc #3 shared engine verification",
          independent_reviewer_id: null,
          reviewer_decided_at: "2026-12-20T14:05:00.000Z",
          reviewer_proof_reference: null,
          reviewer_proof_sha256: null,
          approval_mode: TECHNICAL_APPROVAL_MODE,
          verification_bundle_reference: RELEASE_2026_V6_BUNDLE_REFERENCE,
          verification_bundle_sha256: v6BundleSha,
          verification_bundle_payload: v6Bundle,
        };
      }),
    };
    const v6Eval = evaluateGovernedJurisdictionSnapshot(
      { databaseId: v6DbId, canonicalSha256: v6.canonicalSha256, ruleset: v6.ruleset },
      v6Snapshot,
    );
    assert.equal(v6Eval.publicationError, null);
    const stateOnlyInput = {
      taxYear: 2026 as const,
      filingStatus: "single" as const,
      locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(18_000_000) },
      locationB: { stateCode: "CA", primaryAnnualW2Cents: cents(25_000_000) },
    };
    const stateOnlyDeps = {
      input: stateOnlyInput,
      powerIntelligenceEnabled: false,
      ruleset: toTakeHomePayTaxRuleset(v6.ruleset),
      rulesetCanonicalSha256: v6.canonicalSha256,
      authProvider: v6Eval.provider,
      colDataA: makeColData(10000, 150000),
      colDataB: makeColData(11000, 180000),
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    };
    const free = calculateSalaryLocationComparison({ ...stateOnlyDeps, tier: "free" });
    assert.equal(free.locationB.taxes?.stateEmployeePayrollCents, 325_000);
    assert.equal(free.locationB.taxes?.localEmployeePayrollCents, null);
    assert.equal(free.locationB.taxes?.localEmployeePayrollAvailability, "UNAVAILABLE");
    assert.equal(free.locationB.taxes?.localIncomeCents, null);
    assert.equal(free.isPartialComparison, false);
    assert.notEqual(free.locationB.annualNetSavingsCents, null);
    assert.equal(free.locationB.savingsRateOnTakeHomeBps, null);
    assert.match(free.winnerSummary, /State-level estimate/);
    assert.ok(free.disclosures.some((d) => d.includes("Local income and employee payroll taxes are outside")));
    assert.equal(free.winnerStatus, "LOCATION_B");
    for (const tier of ["pro", "power"] as const) {
      const detailed = calculateSalaryLocationComparison({ ...stateOnlyDeps, tier });
      assert.equal(detailed.isPartialComparison, true);
      assert.equal(detailed.winnerStatus, "INCONCLUSIVE_PARTIAL_DATA");
      assert.equal(detailed.locationB.annualNetSavingsCents, detailed.locationB.annualKnownTaxTakeHomeCents! - detailed.locationB.locationCost!.knownAnnualExpensesCents);
      assert.equal(detailed.locationB.savingsRateOnTakeHomeBps, Math.round(detailed.locationB.annualNetSavingsCents! / detailed.locationB.annualTakeHomeCents! * 10_000));
      assert.equal(detailed.deltasBMinusA.annualNetSavingsCents, detailed.locationB.annualNetSavingsCents! - detailed.locationA.annualNetSavingsCents!);
      const binding = { databaseId: v6DbId, ruleset: stateOnlyDeps.ruleset, canonicalSha256: v6.canonicalSha256 };
      const saveParams = { profileId: "test-profile", name: "Partial TX versus CA", input: stateOnlyInput, result: detailed, limit: tier === "pro" ? 5 : 20, binding };
      const payload = buildSalaryLocationSavedScenarioRpcPayload(saveParams);
      assert.equal(payload.p_calculator_key, "salary-location-comparison");
      assert.equal(payload.p_calculation.rulesetId, binding.ruleset.id);
      assert.equal(payload.p_calculation.rulesetVersion, binding.ruleset.version);
      assert.equal(payload.p_calculation.rulesetCanonicalSha256, binding.canonicalSha256);
      assert.equal(payload.p_tax_ruleset_id, v6DbId);
      assert.equal(payload.p_allowed_limit, tier === "pro" ? 5 : 20);
      assert.equal(payload.p_calculation.isPartialComparison, true);
      const restored = presentSalaryLocationSnapshot(JSON.parse(JSON.stringify(payload.p_calculation)));
      assert.equal(restored.locationB.annualNetSavingsCents, detailed.locationB.annualNetSavingsCents);
      assert.deepEqual(restored.locationB.missingComponents, detailed.locationB.missingComponents);
      assert.equal(restored.winnerStatus, "INCONCLUSIVE_PARTIAL_DATA");
      assert.throws(() => buildSalaryLocationSavedScenarioRpcPayload({ ...saveParams, binding: { ...binding, canonicalSha256: "different" } }), /Tax rules changed/);

    }


    const res = calculateSalaryLocationComparison({
      input: {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        adults: 2,
        children: 2,
        paidChildcareApplicable: false,
        dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
        qualifyingChildrenUnder17: 2,
        otherQualifyingDependents: 0,
        locationA: {
          stateCode: "TX",
          zipCode: "77433",
          primaryAnnualW2Cents: cents(10_000_000),
          spouseAnnualW2Cents: cents(1_000_000),
          housing: { mode: "renting", rentMode: "ESTIMATED" },
        },
        locationB: {
          stateCode: "PA",
          primaryAnnualW2Cents: cents(10_000_000),
          spouseAnnualW2Cents: cents(1_000_000),
          housing: { mode: "renting", rentMode: "ESTIMATED" },
        },
      },
      tier: "pro",
      powerIntelligenceEnabled: false,
      ruleset: toTakeHomePayTaxRuleset(v6.ruleset),
      authProvider: v6Eval.provider,
      colDataA: makeColData(10000, 160000),
      colDataB: makeColData(10000, 160000),
      evaluateLocalIncomeTax: NO_LOCAL_TAX,
    });

    // Location A (TX, ZIP 77433): exact Founder reproduction
    assert.ok(res.locationA.taxes);
    assert.equal(res.locationA.taxes.federalIncomeBeforeCreditsCents, 884_000);
    assert.equal(res.locationA.taxes.appliedFederalTaxCreditsCents, 440_000);
    assert.equal(res.locationA.taxes.federalIncomeCents, 444_000);
    assert.equal(res.locationA.taxes.totalPayrollCents, 841_500);
    assert.equal(res.locationA.taxes.stateIncomeAvailability, "NOT_APPLICABLE");
    assert.equal(res.locationA.taxes.stateEmployeePayrollAvailability, "NOT_APPLICABLE");
    assert.equal(res.locationA.taxes.localIncomeAvailability, "NOT_APPLICABLE");
    assert.equal(res.locationA.taxes.localEmployeePayrollAvailability, "NOT_APPLICABLE");
    assert.equal(res.locationA.taxes.localEmployeePayrollCents, 0);
    assert.equal(res.locationA.taxes.isPartialTaxEstimate, false);
    assert.equal(res.locationA.annualTakeHomeCents, 9_714_500);
    assert.equal(res.locationA.monthlyTakeHomeCents, 809_542);

    // Location B (PA): local employee payroll remains fail-closed UNAVAILABLE
    assert.ok(res.locationB.taxes);
    assert.equal(res.locationB.taxes.localEmployeePayrollAvailability, "UNAVAILABLE");
    assert.equal(res.locationB.taxes.localEmployeePayrollCents, null);
    assert.equal(res.locationB.taxes.isPartialTaxEstimate, true);
    assert.ok(res.locationB.missingComponents.includes("Local Employee Payroll Tax (PA)"));
  });
});
