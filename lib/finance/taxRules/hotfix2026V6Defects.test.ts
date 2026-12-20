import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  validateTakeHomePaySavingsScenarioInput,
  type BoundTaxRulesetForScenario,
} from "@/lib/finance/savedScenarios";
import { calculateStateLocalTax } from "@/lib/finance/stateLocalTax/calculate";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import {
  CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATES,
  CONFIRMED_NO_LOCAL_EMPLOYEE_PAYROLL_TAX_SET,
  CONFIRMED_NO_LOCAL_INCOME_TAX_SET,
  hasConfirmedNoEmployeeStatePayrollTax,
  hasConfirmedNoLocalEmployeePayrollTax,
  hasConfirmedNoLocalIncomeTax,
} from "@/lib/finance/taxEngine2026/jurisdictionApplicability";
import { validateOfficialSourceEvidenceReport } from "./adminTaxRulesSourceVerification";
import {
  INACTIVE_2026_V6_HOTFIX_CANDIDATE_IDENTITY,
  RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS,
  prepareInactive2026V5ReleaseCandidateRuleset,
  prepareInactive2026V6HotfixCandidateRuleset,
} from "./candidate2026Release";
import {
  RELEASE_2026_V5_BUNDLE_REFERENCE,
  RELEASE_2026_V6_BUNDLE_REFERENCE,
  getCommittedTechnicalVerificationBundle,
} from "./committedTechnicalVerificationBundles";
import { evaluateGovernedJurisdictionSnapshot } from "./governedJurisdictionPublication";
import { resolveJurisdictionEvidenceLineage } from "./jurisdictionEvidenceLineage";
import {
  TECHNICAL_APPROVAL_MODE,
  hashTechnicalVerificationBundle,
} from "./technicalVerificationBundle";
import { toTakeHomePayTaxRuleset } from "./toTakeHomePayRuleset";
import { validateCanonicalTaxRuleset } from "./validate";

const EXPECTED_IMMUTABLE_2026_5_CANONICAL_SHA =
  "ad401796312d4d5f8e2bedfb0be54679e37c67ed9c1e329fef9ca1ebac8c32f3";

const CANDIDATE_2026_6_PATH =
  "scripts/research/artifacts/release-candidates/2026/us-federal-w2-2026.6-release-candidate.json";
const SOURCE_VERIFICATION_2026_6_PATH =
  "scripts/research/artifacts/official-source-verifications/2026/us-federal-w2-2026.6-release-official-source-verification.json";

function buildBoundV2Candidate(
  prepared: ReturnType<typeof prepareInactive2026V5ReleaseCandidateRuleset>,
  bundleReference: string,
  dbId: string,
): BoundTaxRulesetForScenario {
  const bundle = getCommittedTechnicalVerificationBundle(bundleReference);
  assert.ok(bundle, `Expected committed bundle for ${bundleReference}`);
  const bundleSha256 = hashTechnicalVerificationBundle(bundle);
  const snapshot = {
    verifierReady: true,
    technicalVerifierReady: true,
    professionalVerifierReady: false,
    decisions: RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS.map((jurisdiction) => {
      const packet = prepared.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === jurisdiction)!;
      const lineage = resolveJurisdictionEvidenceLineage(jurisdiction, 2026, packet.evidencePacketSha256)!;
      return {
        id: `dec-${prepared.ruleset.version}-${jurisdiction}`,
        tax_ruleset_id: dbId,
        tax_year: 2026,
        canonical_ruleset_id: prepared.ruleset.id,
        ruleset_version: prepared.ruleset.version,
        canonical_sha256: prepared.canonicalSha256,
        jurisdiction,
        evidence_artifact_id: lineage.artifactId,
        evidence_artifact_path: lineage.artifactPath,
        evidence_sha256: lineage.sha256,
        event_number: 2,
        decision: "APPROVED" as const,
        supersedes_id: null,
        recorded_by_clerk_user_id: "user_founder_hotfix_001",
        recorded_at: "2026-12-20T14:05:00.000Z",
        reason: "IMM-FIN-PROD-DEFECT-001/002 technical verification approval",
        independent_reviewer_id: null,
        reviewer_decided_at: "2026-12-20T14:05:00.000Z",
        reviewer_proof_reference: null,
        reviewer_proof_sha256: null,
        approval_mode: TECHNICAL_APPROVAL_MODE,
        verification_bundle_reference: bundleReference,
        verification_bundle_sha256: bundleSha256,
        verification_bundle_payload: bundle,
      };
    }),
  };

  const evaluated = evaluateGovernedJurisdictionSnapshot(
    {
      databaseId: dbId,
      canonicalSha256: prepared.canonicalSha256,
      ruleset: prepared.ruleset,
    },
    snapshot,
  );
  assert.equal(evaluated.publicationError, null);

  return {
    databaseId: dbId,
    ruleset: toTakeHomePayTaxRuleset(prepared.ruleset),
    canonicalSha256: prepared.canonicalSha256,
    authorizationProvider: evaluated.provider,
  };
}

describe("IMM-FIN-PROD-DEFECT-001 & IMM-FIN-PROD-DEFECT-002 — Shared Applicability & Ruleset 2026.6 Dependent Credits", () => {
  it("reproduces exact Founder Texas MFJ ZIP 77433 scenario on ruleset 2026.6 with complete coverage and exact cent outputs", () => {
    const v6 = prepareInactive2026V6HotfixCandidateRuleset();
    const boundV6 = buildBoundV2Candidate(
      v6,
      RELEASE_2026_V6_BUNDLE_REFERENCE,
      "20260600-0000-4000-8000-000000000006",
    );

    const calc = validateTakeHomePaySavingsScenarioInput(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "TX",
        residenceZipCode: "77433",
        earner1AnnualW2IncomeCents: 10_000_000,
        earner2AnnualW2IncomeCents: 1_000_000,
        monthlyHousingCents: 0,
        monthlyLivingExpensesCents: 0,
        expenseBreakdownCents: { food: 0, transportation: 0, utilities: 0, childcare: 0, healthcare: 0, other: 0 },
        fullYearResidentConfirmed: true,
        dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
        qualifyingChildrenUnder17: 2,
        otherQualifyingDependents: 0,
      },
      boundV6,
      { tier: "pro" },
    );

    assert.equal(calc.ok, true);
    if (!calc.ok) return;
    const v = calc.result.value;

    assert.equal(v.annualHouseholdIncomeCents, 11_000_000); // $110,000.00
    assert.equal(v.taxableIncomeCents, 7_780_000); // $77,800.00
    assert.equal(v.federalIncomeTaxBeforeCreditsCents, 884_000); // $8,840.00
    assert.equal(v.appliedFederalTaxCreditsCents, 440_000); // $4,400.00 CTC
    assert.equal(v.federalDependentCreditsAvailability, "CALCULATED");
    assert.equal(v.federalIncomeTaxCents, 444_000); // $4,440.00
    const totalFica = v.socialSecurityTaxCents + v.medicareTaxCents + v.additionalMedicareTaxCents;
    assert.equal(totalFica, 841_500); // $8,415.00
    assert.equal(v.stateIncomeTaxCents, 0);
    assert.equal(v.stateEmployeePayrollTaxCents, 0);
    assert.equal(v.localIncomeTaxCents, 0);
    assert.equal(v.localEmployeePayrollTaxCents, 0);
    assert.equal(v.taxComponentAvailability.stateIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(v.taxComponentAvailability.stateEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(v.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(v.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(v.completeTotalsAvailable, true);
    assert.equal(v.annualTakeHomeCents, 9_714_500); // $97,145.00
    assert.equal(v.monthlyTakeHomeCents, 809_542); // $8,095.42
  });

  it("preserves immutable 2026.5 canonical SHA-256 and historical scenario reproducibility without silent adapter fallback", () => {
    const v5 = prepareInactive2026V5ReleaseCandidateRuleset();
    assert.equal(v5.canonicalSha256, EXPECTED_IMMUTABLE_2026_5_CANONICAL_SHA);
    assert.equal(v5.ruleset.federalIncomeTax.childTaxCreditPerQualifyingChildCents, undefined);

    const boundV5 = buildBoundV2Candidate(
      v5,
      RELEASE_2026_V5_BUNDLE_REFERENCE,
      "20260500-0000-4000-8000-000000000005",
    );
    assert.equal(boundV5.ruleset.childTaxCreditPerQualifyingChildCents, undefined);

    const historicalCalc = validateTakeHomePaySavingsScenarioInput(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "TX",
        residenceZipCode: "77433",
        earner1AnnualW2IncomeCents: 10_000_000,
        earner2AnnualW2IncomeCents: 1_000_000,
        monthlyHousingCents: 0,
        monthlyLivingExpensesCents: 0,
        expenseBreakdownCents: { food: 0, transportation: 0, utilities: 0, childcare: 0, healthcare: 0, other: 0 },
        fullYearResidentConfirmed: true,
        dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
        qualifyingChildrenUnder17: 2,
        otherQualifyingDependents: 0,
      },
      boundV5,
      { tier: "pro" },
    );

    assert.equal(historicalCalc.ok, true);
    if (!historicalCalc.ok) return;
    // Historical 2026.5 must NOT silently apply CTC
    assert.equal(historicalCalc.result.value.appliedFederalTaxCreditsCents, 0);
    assert.equal(historicalCalc.result.value.federalDependentCreditsAvailability, "UNAVAILABLE");
    assert.equal(historicalCalc.result.value.federalIncomeTaxCents, 884_000);
  });

  it("enforces dependent-credit eligibility states, phaseouts, and all-or-none validator contract on ruleset 2026.6", () => {
    const v6 = prepareInactive2026V6HotfixCandidateRuleset();
    const boundV6 = buildBoundV2Candidate(
      v6,
      RELEASE_2026_V6_BUNDLE_REFERENCE,
      "20260600-0000-4000-8000-000000000006",
    );

    // UNKNOWN eligibility => UNAVAILABLE, $0 credit
    const unknown = validateTakeHomePaySavingsScenarioInput(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "TX",
        earner1AnnualW2IncomeCents: 10_000_000,
        earner2AnnualW2IncomeCents: null,
        monthlyHousingCents: 0,
        monthlyLivingExpensesCents: 0,
        expenseBreakdownCents: { food: 0, transportation: 0, utilities: 0, childcare: 0, healthcare: 0, other: 0 },
        fullYearResidentConfirmed: true,
        dependentCreditEligibility: "UNKNOWN",
        qualifyingChildrenUnder17: 2,
      },
      boundV6,
      { tier: "free" },
    );
    assert.equal(unknown.ok, true);
    if (unknown.ok) {
      assert.equal(unknown.result.value.appliedFederalTaxCreditsCents, 0);
      assert.equal(unknown.result.value.federalDependentCreditsAvailability, "UNAVAILABLE");
    }

    // MFJ phaseout: $410,000 gross ($10,000 over $400,000 threshold => 10 steps * $50 = $500 phaseout)
    // 2 children ($4,400) + 1 other dependent ($500) = $4,900 potential - $500 = $4,400 applied
    const phased = validateTakeHomePaySavingsScenarioInput(
      {
        taxYear: 2026,
        filingStatus: "marriedFilingJointly",
        stateCode: "TX",
        earner1AnnualW2IncomeCents: 41_000_000,
        earner2AnnualW2IncomeCents: null,
        monthlyHousingCents: 0,
        monthlyLivingExpensesCents: 0,
        expenseBreakdownCents: { food: 0, transportation: 0, utilities: 0, childcare: 0, healthcare: 0, other: 0 },
        fullYearResidentConfirmed: true,
        dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
        qualifyingChildrenUnder17: 2,
        otherQualifyingDependents: 1,
      },
      boundV6,
      { tier: "free" },
    );
    assert.equal(phased.ok, true);
    if (phased.ok) {
      assert.equal(phased.result.value.appliedFederalTaxCreditsCents, 440_000);
      assert.equal(phased.result.value.federalDependentCreditsAvailability, "CALCULATED");
    }

    // Structural validator rejects partial dependent-credit fields
    const partialPayload = {
      ...v6.ruleset,
      federalIncomeTax: {
        ...v6.ruleset.federalIncomeTax,
        dependentCreditPhaseoutReductionPerThousandCents: undefined,
      },
    };
    delete (partialPayload.federalIncomeTax as Record<string, unknown>).dependentCreditPhaseoutReductionPerThousandCents;
    const validation = validateCanonicalTaxRuleset(partialPayload);
    assert.equal(validation.ok, false);
  });

  it("verifies shared 51-jurisdiction applicability across Calculator #1 and Calculator #2 without duplicating overrides", () => {
    const v6 = prepareInactive2026V6HotfixCandidateRuleset();
    const boundV6 = buildBoundV2Candidate(
      v6,
      RELEASE_2026_V6_BUNDLE_REFERENCE,
      "20260600-0000-4000-8000-000000000006",
    );

    assert.equal(CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATES.size, 34);
    assert.equal(CONFIRMED_NO_LOCAL_INCOME_TAX_SET.size, 34);
    assert.equal(CONFIRMED_NO_LOCAL_EMPLOYEE_PAYROLL_TAX_SET.size, 34);

    for (const code of US_STATE_AND_DC_CODES) {
      const calc2 = calculateStateLocalTax({
        taxYear: 2026,
        filingStatus: "single",
        tier: "free",
        location: { stateCode: code as StateOrDistrictCode },
        incomeRuleset: boundV6.ruleset,
        incomeRulesetSha256: boundV6.canonicalSha256,
        authorizationProvider: boundV6.authorizationProvider,
        propertyTaxVersion: null,
        currentPropertyTaxRow: null,
        historicalPropertyTaxRows: [],
        salesTaxVersion: null,
        stateSalesTaxRow: null,
        localSalesTaxRow: null,
        localIncomeTaxVersion: null,
        localIncomeTaxRow: null,
      });

      const expectedStatePayroll =
        code === "CA"
          ? "VERIFIED"
          : hasConfirmedNoEmployeeStatePayrollTax(code)
            ? "NOT_APPLICABLE"
            : "UNAVAILABLE";
      assert.equal(
        calc2.incomeBenchmark.stateEmployeePayrollAvailability,
        expectedStatePayroll,
        `Calc #2 stateEmployeePayrollAvailability mismatch for ${code}`,
      );
      if (expectedStatePayroll === "NOT_APPLICABLE") {
        assert.equal(calc2.incomeBenchmark.stateEmployeePayrollTaxCents, 0 as MoneyCents, code);
      }
      if (expectedStatePayroll === "UNAVAILABLE") {
        assert.equal(calc2.incomeBenchmark.stateEmployeePayrollTaxCents, null, code);
      }
      // Verify local applicability helper consistency
      assert.equal(
        hasConfirmedNoLocalIncomeTax(code),
        CONFIRMED_NO_LOCAL_INCOME_TAX_SET.has(code),
      );
      assert.equal(
        hasConfirmedNoLocalEmployeePayrollTax(code),
        CONFIRMED_NO_LOCAL_EMPLOYEE_PAYROLL_TAX_SET.has(code),
      );
    }
  });

  it("matches committed on-disk 2026.6 candidate, Technical Verification Bundle, and Official-Source Report", () => {
    const v6 = prepareInactive2026V6HotfixCandidateRuleset();
    assert.equal(v6.ruleset.id, INACTIVE_2026_V6_HOTFIX_CANDIDATE_IDENTITY.id);
    assert.equal(v6.ruleset.version, "2026.6");
    assert.equal(existsSync(CANDIDATE_2026_6_PATH), true);
    assert.equal(existsSync(SOURCE_VERIFICATION_2026_6_PATH), true);

    const diskJson = readFileSync(CANDIDATE_2026_6_PATH, "utf8");
    const diskSha = createHash("sha256").update(diskJson, "utf8").digest("hex");
    assert.equal(diskSha, v6.sourceSha256);

    const bundle = getCommittedTechnicalVerificationBundle(RELEASE_2026_V6_BUNDLE_REFERENCE);
    assert.ok(bundle);
    assert.equal(bundle.ruleset.version, "2026.6");
    assert.equal(bundle.ruleset.canonicalSha256, v6.canonicalSha256);

    const reportRaw = JSON.parse(readFileSync(SOURCE_VERIFICATION_2026_6_PATH, "utf8")) as unknown;
    const reportCheck = validateOfficialSourceEvidenceReport(reportRaw);
    assert.equal(reportCheck.findings.length, 0);
    assert.ok(reportCheck.reviewedSources.length >= 17);
  });
});
