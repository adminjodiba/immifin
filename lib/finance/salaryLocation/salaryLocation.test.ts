import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { ResolvedLocationCostData } from "@/lib/finance/locationCost/types";
import {
  calculateSalaryLocationComparison,
  resolveFreeTierHouseholdBenchmark,
} from "@/lib/finance/salaryLocation/calculate";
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
});
