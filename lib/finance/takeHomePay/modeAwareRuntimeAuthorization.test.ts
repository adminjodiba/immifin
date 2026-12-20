import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  validateTakeHomePaySavingsScenarioInput,
  type BoundTaxRulesetForScenario,
} from "@/lib/finance/savedScenarios";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { evaluateAnnualStateIncomeTaxFromPacket } from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";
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
  PROFESSIONAL_APPROVAL_MODE,
  TECHNICAL_APPROVAL_MODE,
  hashTechnicalVerificationBundle,
} from "@/lib/finance/taxRules/technicalVerificationBundle";
import { createTrustedPublishedTaxAuthorizationProvider } from "./publishedTrustedTaxAuthorization";
import {
  evaluateTrustedRuntimeTaxComponents,
  type TrustedTaxAuthorizationProvider,
} from "./trustedRuntimeTaxEngine";
import type { TakeHomePayInput } from "./types";

const DEV_PUBLISHED_2026_4_DB_ID = "dc923d74-6200-48d2-af28-231624332df7";
const WAVE1_SET = new Set<string>(WAVE1_NO_INCOME_TAX_JURISDICTIONS);

function buildWave1ApprovedSnapshot(
  candidate: ReturnType<typeof prepareInactive2026V4Wave1CandidateRuleset>,
  overrides?: Readonly<{
    technicalVerifierReady?: boolean;
    revokeState?: StateOrDistrictCode;
    tamperBundleShaFor?: StateOrDistrictCode;
    tamperEvidenceShaFor?: StateOrDistrictCode;
  }>,
) {
  const bundle = getCommittedTechnicalVerificationBundle(WAVE1_2026_V4_BUNDLE_REFERENCE);
  assert.ok(bundle, "Expected committed Wave 1 bundle");
  const bundleSha256 = hashTechnicalVerificationBundle(bundle);

  return {
    verifierReady: true,
    technicalVerifierReady: overrides?.technicalVerifierReady ?? true,
    professionalVerifierReady: false,
    decisions: WAVE1_NO_INCOME_TAX_JURISDICTIONS.map((jurisdiction, idx) => {
      const lineage = resolveJurisdictionEvidenceLineage(jurisdiction, 2026);
      assert.ok(lineage, `Expected evidence lineage for ${jurisdiction}`);
      const isRevoked = overrides?.revokeState === jurisdiction;
      return {
        id: `90000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        tax_ruleset_id: DEV_PUBLISHED_2026_4_DB_ID,
        jurisdiction,
        tax_year: 2026,
        canonical_ruleset_id: candidate.ruleset.id,
        ruleset_version: candidate.ruleset.version,
        canonical_sha256: candidate.canonicalSha256,
        evidence_artifact_id: lineage.artifactId,
        evidence_artifact_path: lineage.artifactPath,
        evidence_sha256:
          overrides?.tamperEvidenceShaFor === jurisdiction
            ? "f".repeat(64)
            : lineage.sha256,
        event_number: isRevoked ? 3 : 2,
        decision: isRevoked ? "REVOKED" : "APPROVED",
        supersedes_id: `80000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        recorded_by_clerk_user_id: "user_founder_admin_test",
        recorded_at: "2026-12-11T19:31:09.533Z",
        reason: "Wave 1 technical verification approval",
        independent_reviewer_id: null,
        reviewer_decided_at: "2026-12-10T19:10:00.000Z",
        reviewer_proof_reference: null,
        reviewer_proof_sha256: null,
        approval_mode: isRevoked ? null : TECHNICAL_APPROVAL_MODE,
        verification_bundle_reference: isRevoked ? null : WAVE1_2026_V4_BUNDLE_REFERENCE,
        verification_bundle_sha256: isRevoked
          ? null
          : overrides?.tamperBundleShaFor === jurisdiction
            ? "0".repeat(64)
            : bundleSha256,
      };
    }),
  };
}

function makeScenarioInput(stateCode: StateOrDistrictCode) {
  return {
    taxYear: 2026 as const,
    stateCode,
    filingStatus: "single" as const,
    earner1AnnualW2IncomeCents: 10_000_000 as MoneyCents,
    earner2AnnualW2IncomeCents: null,
    monthlyHousingCents: 150_000 as MoneyCents,
    monthlyLivingExpensesCents: 150_000 as MoneyCents,
    expenseBreakdownCents: {
      food: 50_000,
      transportation: 25_000,
      utilities: 25_000,
      childcare: 0,
      healthcare: 25_000,
      other: 25_000,
    },
    qualifyingChildrenUnder17: 0,
    otherQualifyingDependents: 0,
    fullYearResidentConfirmed: true,
  };
}

function makeTakeHomeInput(stateCode: StateOrDistrictCode): TakeHomePayInput {
  return {
    taxYear: 2026,
    stateCode,
    filingStatus: "single",
    earner1AnnualW2IncomeCents: 10_000_000 as MoneyCents,
    earner2AnnualW2IncomeCents: undefined,
    qualifyingChildrenUnder17: 0,
    otherQualifyingDependents: 0,
    fullYearResidentConfirmed: true,
    monthlyLivingExpensesCents: 300_000 as MoneyCents,
  };
}

describe("FIN-01-TAX-018B.3E.6B — Mode-Aware Runtime Authorization", () => {
  it("resolves authorized zero state wage income tax for all 9 Wave 1 states through Calculator #1 runtime while keeping the other 42 unauthorized", () => {
    const candidate = prepareInactive2026V4Wave1CandidateRuleset();
    const snapshot = buildWave1ApprovedSnapshot(candidate);
    const evaluated = evaluateGovernedJurisdictionSnapshot(
      {
        databaseId: DEV_PUBLISHED_2026_4_DB_ID,
        canonicalSha256: candidate.canonicalSha256,
        ruleset: candidate.ruleset,
      },
      snapshot,
    );
    assert.equal(evaluated.publicationError, null);

    const bound: BoundTaxRulesetForScenario = {
      databaseId: DEV_PUBLISHED_2026_4_DB_ID,
      ruleset: toTakeHomePayTaxRuleset(candidate.ruleset),
      canonicalSha256: candidate.canonicalSha256,
      authorizationProvider: evaluated.provider,
    };

    // Exact Founder acceptance scenario: TX, $100,000, Single, 2026
    const txCalc = validateTakeHomePaySavingsScenarioInput(makeScenarioInput("TX"), bound, {
      tier: "pro",
    });
    assert.equal(txCalc.ok, true);
    if (!txCalc.ok) return;
    const tx = txCalc.result.value;
    assert.equal(tx.federalIncomeTaxCents, 1_317_000);
    assert.equal(tx.socialSecurityTaxCents + tx.medicareTaxCents, 765_000);
    assert.equal(tx.annualKnownTaxTakeHomeCents, 7_918_000);
    assert.equal(tx.taxComponentAvailability.stateIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(tx.stateIncomeTaxCents, 0);
    assert.equal(tx.taxComponentAvailability.stateEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(tx.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(tx.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(tx.completeTotalsAvailable, true);
    assert.equal(
      JSON.stringify(txCalc.result).includes("reviewerAttested"),
      false,
      "Internal reviewerAttested signal must never leak into user-facing calculation output",
    );

    // Exhaustive check across all 51 jurisdictions: 9 Wave 1 authorized, 42 unauthorized
    let authorizedCount = 0;
    for (const code of US_STATE_AND_DC_CODES) {
      const res = validateTakeHomePaySavingsScenarioInput(makeScenarioInput(code), bound, {
        tier: "pro",
      });
      assert.equal(res.ok, true, `Expected calculation result for ${code}`);
      if (!res.ok) continue;
      const breakdown = res.result.value;

      if (WAVE1_SET.has(code)) {
        authorizedCount += 1;
        assert.equal(
          breakdown.taxComponentAvailability.stateIncomeTax.availability,
          "NOT_APPLICABLE",
          `Wave 1 state ${code} must resolve NOT_APPLICABLE`,
        );
        assert.equal(
          breakdown.stateIncomeTaxCents,
          0,
          `Wave 1 state ${code} must resolve 0 cents state wage income tax`,
        );
        const expectedStatePayroll = code === "AK" || code === "WA" ? "UNAVAILABLE" : "NOT_APPLICABLE";
        assert.equal(breakdown.taxComponentAvailability.stateEmployeePayrollTax.availability, expectedStatePayroll);
        assert.equal(breakdown.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE");
        assert.equal(breakdown.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE");
      } else {
        assert.equal(
          breakdown.taxComponentAvailability.stateIncomeTax.availability,
          "UNAVAILABLE",
          `Non-Wave-1 state ${code} must remain UNAVAILABLE`,
        );
        assert.equal(breakdown.stateIncomeTaxCents, null);
      }
    }
    assert.equal(authorizedCount, 9);
  });

  it("fails closed on falsified reviewerAttested=true, missing/malformed bundle SHA-256, unknown approval mode, cross-mode mismatch, and evidence mismatch", () => {
    const candidate = prepareInactive2026V4Wave1CandidateRuleset();
    const ruleset = toTakeHomePayTaxRuleset(candidate.ruleset);
    const txPacket = ruleset.stateIncomeTaxRulesets!.find((p) => p.stateCode === "TX")!;
    const bundle = getCommittedTechnicalVerificationBundle(WAVE1_2026_V4_BUNDLE_REFERENCE)!;
    const bundleSha256 = hashTechnicalVerificationBundle(bundle);
    const publication = {
      taxYear: 2026,
      rulesetId: ruleset.id,
      rulesetVersion: ruleset.version,
      rulesetSha256: ruleset.canonicalSha256!,
    };

    const validTechProvider: TrustedTaxAuthorizationProvider = {
      authorizationFor: () => ({
        reviewerAttested: true,
        reviewerId: `technical-founder-verified:${bundleSha256.slice(0, 12)}`,
        approvalMode: TECHNICAL_APPROVAL_MODE,
        jurisdiction: "TX",
        component: "stateIndividualIncomeTax",
        evidencePacketSha256: txPacket.evidencePacketSha256!,
        acceptanceRecordSha256: bundleSha256,
        publication,
      }),
    };

    // Baseline sanity: valid technical authorization passes
    const validRes = evaluateTrustedRuntimeTaxComponents(makeTakeHomeInput("TX"), null, validTechProvider, {
      ruleset,
    });
    assert.equal(validRes.stateIncomeTax?.availability, "NOT_APPLICABLE");
    assert.equal(validRes.stateIncomeTax?.annualCents, 0);

    // 1. Falsified reviewerAttested=true on TECHNICAL_FOUNDER_VERIFIED packet -> rejected
    const falsifiedRuleset = {
      ...ruleset,
      stateIncomeTaxRulesets: ruleset.stateIncomeTaxRulesets!.map((p) =>
        p.stateCode === "TX" ? { ...p, reviewerAttested: true } : p,
      ),
    };
    assert.equal(
      evaluateTrustedRuntimeTaxComponents(makeTakeHomeInput("TX"), null, validTechProvider, {
        ruleset: falsifiedRuleset,
      }).stateIncomeTax,
      null,
    );

    // 2. Missing or malformed bundle SHA-256 -> rejected
    for (const badSha of [null, "", "not-a-64-hex-sha", "Z".repeat(64)]) {
      const badBundleProvider: TrustedTaxAuthorizationProvider = {
        authorizationFor: () => ({
          reviewerAttested: true,
          reviewerId: "technical-founder-verified:bad",
          approvalMode: TECHNICAL_APPROVAL_MODE,
          jurisdiction: "TX",
          component: "stateIndividualIncomeTax",
          evidencePacketSha256: txPacket.evidencePacketSha256!,
          acceptanceRecordSha256: badSha,
          publication,
        }),
      };
      assert.equal(
        evaluateTrustedRuntimeTaxComponents(makeTakeHomeInput("TX"), null, badBundleProvider, {
          ruleset,
        }).stateIncomeTax,
        null,
      );
    }

    // 3. Cross-mode mismatch: TECHNICAL packet + PROFESSIONAL provider -> rejected
    const profProviderForTechPacket: TrustedTaxAuthorizationProvider = {
      authorizationFor: () => ({
        reviewerAttested: true,
        reviewerId: "cpa-external-001",
        approvalMode: PROFESSIONAL_APPROVAL_MODE,
        jurisdiction: "TX",
        component: "stateIndividualIncomeTax",
        evidencePacketSha256: txPacket.evidencePacketSha256!,
        acceptanceRecordSha256: null,
        publication,
      }),
    };
    assert.equal(
      evaluateTrustedRuntimeTaxComponents(makeTakeHomeInput("TX"), null, profProviderForTechPacket, {
        ruleset,
      }).stateIncomeTax,
      null,
    );

    // 4. Unknown approval mode on provider or packet -> rejected
    const unknownModeProvider: TrustedTaxAuthorizationProvider = {
      authorizationFor: () => ({
        reviewerAttested: true,
        reviewerId: "unknown-actor",
        approvalMode: "UNKNOWN_MODE" as never,
        jurisdiction: "TX",
        component: "stateIndividualIncomeTax",
        evidencePacketSha256: txPacket.evidencePacketSha256!,
        acceptanceRecordSha256: bundleSha256,
        publication,
      }),
    };
    assert.equal(
      evaluateTrustedRuntimeTaxComponents(makeTakeHomeInput("TX"), null, unknownModeProvider, {
        ruleset,
      }).stateIncomeTax,
      null,
    );
    const unknownPacketRuleset = {
      ...ruleset,
      stateIncomeTaxRulesets: ruleset.stateIncomeTaxRulesets!.map((p) =>
        p.stateCode === "TX" ? { ...p, authorizationMode: "UNKNOWN_MODE" as never } : p,
      ),
    };
    assert.equal(
      evaluateTrustedRuntimeTaxComponents(makeTakeHomeInput("TX"), null, validTechProvider, {
        ruleset: unknownPacketRuleset,
      }).stateIncomeTax,
      null,
    );

    // 5. Evidence hash mismatch -> rejected
    const mismatchedEvidenceProvider: TrustedTaxAuthorizationProvider = {
      authorizationFor: () => ({
        reviewerAttested: true,
        reviewerId: "technical-founder-verified:abc123456789",
        approvalMode: TECHNICAL_APPROVAL_MODE,
        jurisdiction: "TX",
        component: "stateIndividualIncomeTax",
        evidencePacketSha256: "a".repeat(64),
        acceptanceRecordSha256: bundleSha256,
        publication,
      }),
    };
    assert.equal(
      evaluateTrustedRuntimeTaxComponents(
        makeTakeHomeInput("TX"),
        null,
        mismatchedEvidenceProvider,
        { ruleset },
      ).stateIncomeTax,
      null,
    );
  });

  it("rejects revoked authorization, unpublished/mismatched ruleset binding, and preserves legacy Tier 2 professional attestation compatibility", () => {
    const candidate = prepareInactive2026V4Wave1CandidateRuleset();

    // 1. Revoked TX authorization -> fails closed immediately
    const revokedSnapshot = buildWave1ApprovedSnapshot(candidate, { revokeState: "TX" });
    const revokedEval = evaluateGovernedJurisdictionSnapshot(
      {
        databaseId: DEV_PUBLISHED_2026_4_DB_ID,
        canonicalSha256: candidate.canonicalSha256,
        ruleset: candidate.ruleset,
      },
      revokedSnapshot,
    );
    assert.equal(revokedEval.publicationError, "APPROVAL_MISMATCH");
    const revokedTxRes = evaluateTrustedRuntimeTaxComponents(
      makeTakeHomeInput("TX"),
      null,
      revokedEval.provider,
      { ruleset: toTakeHomePayTaxRuleset(candidate.ruleset) },
    );
    assert.equal(revokedTxRes.stateIncomeTax, null);

    // 2. Unpublished / mismatched ruleset identity or SHA-256 -> rejected
    const validSnapshot = buildWave1ApprovedSnapshot(candidate);
    const validEval = evaluateGovernedJurisdictionSnapshot(
      {
        databaseId: DEV_PUBLISHED_2026_4_DB_ID,
        canonicalSha256: candidate.canonicalSha256,
        ruleset: candidate.ruleset,
      },
      validSnapshot,
    );
    const differentVersionRuleset = {
      ...toTakeHomePayTaxRuleset(candidate.ruleset),
      version: "2026.99-unpublished",
    };
    assert.equal(
      evaluateTrustedRuntimeTaxComponents(makeTakeHomeInput("TX"), null, validEval.provider, {
        ruleset: differentVersionRuleset,
      }).stateIncomeTax,
      null,
    );

    // 3. Legacy Tier 2 (omitted authorizationMode + reviewerAttested=true + acceptanceRecordSha256=null)
    const legacyTxRuleset = {
      ...toTakeHomePayTaxRuleset(candidate.ruleset),
      stateIncomeTaxRulesets: toTakeHomePayTaxRuleset(candidate.ruleset).stateIncomeTaxRulesets!.map(
        (p) =>
          p.stateCode === "TX"
            ? { ...p, authorizationMode: undefined, reviewerAttested: true }
            : p,
      ),
    };
    const txPacket = legacyTxRuleset.stateIncomeTaxRulesets!.find((p) => p.stateCode === "TX")!;
    const legacyProfProvider: TrustedTaxAuthorizationProvider = {
      authorizationFor: () => ({
        reviewerAttested: true,
        reviewerId: "cpa-legacy-001",
        jurisdiction: "TX",
        component: "stateIndividualIncomeTax",
        evidencePacketSha256: txPacket.evidencePacketSha256!,
        acceptanceRecordSha256: null,
        publication: {
          taxYear: 2026,
          rulesetId: legacyTxRuleset.id,
          rulesetVersion: legacyTxRuleset.version,
          rulesetSha256: legacyTxRuleset.canonicalSha256!,
        },
      }),
    };
    const legacyRes = evaluateTrustedRuntimeTaxComponents(
      makeTakeHomeInput("TX"),
      null,
      legacyProfProvider,
      { ruleset: legacyTxRuleset },
    );
    assert.equal(legacyRes.stateIncomeTax?.availability, "NOT_APPLICABLE");
    assert.equal(legacyRes.stateIncomeTax?.annualCents, 0);

    // 4. Published trusted provider rejects unknown approvalMode cleanly
    const unknownSourceProvider = createTrustedPublishedTaxAuthorizationProvider(
      {
        taxYear: 2026,
        decisions: [],
        stateIncomeTaxDecisions: [
          {
            jurisdiction: "TX",
            recommendation: "APPROVED_FOR_PRODUCTION",
            evidenceArtifact: {
              id: "FIN-01-TAX-004A-004D-texas-2026-evidence-packet-v2",
              path: "scripts/research/artifacts/texas-2026/texas-2026-tax-evidence-packet.json",
              sha256: txPacket.evidencePacketSha256!,
            },
            publication: {
              taxYear: 2026,
              rulesetId: legacyTxRuleset.id,
              rulesetVersion: legacyTxRuleset.version,
              rulesetSha256: legacyTxRuleset.canonicalSha256!,
            },
            approvalMode: "UNSUPPORTED_MODE" as never,
            reviewerAttestation: {
              required: true,
              attested: true,
              reviewerId: "cpa-001",
              reviewedAt: "2026-12-10T00:00:00Z",
            },
            productionUseAuthorized: true,
          },
        ],
      },
      undefined,
    );
    assert.equal(
      unknownSourceProvider.authorizationFor("TX", "stateIndividualIncomeTax", {
        taxYear: 2026,
        rulesetId: legacyTxRuleset.id,
        rulesetVersion: legacyTxRuleset.version,
        rulesetSha256: legacyTxRuleset.canonicalSha256!,
      }),
      null,
    );
  });

  it("FIN-01-TAX-018B.3E.6D: resolves Wave 1 zero state tax across Free/Pro/Power with false/undefined/true residency while enforcing taxing-state, tax-year, packet-integrity, and cross-state fail-closed guards", () => {
    const candidate = prepareInactive2026V4Wave1CandidateRuleset();
    const snapshot = buildWave1ApprovedSnapshot(candidate);
    const evaluated = evaluateGovernedJurisdictionSnapshot(
      {
        databaseId: DEV_PUBLISHED_2026_4_DB_ID,
        canonicalSha256: candidate.canonicalSha256,
        ruleset: candidate.ruleset,
      },
      snapshot,
    );
    assert.equal(evaluated.publicationError, null);

    const bound: BoundTaxRulesetForScenario = {
      databaseId: DEV_PUBLISHED_2026_4_DB_ID,
      ruleset: toTakeHomePayTaxRuleset(candidate.ruleset),
      canonicalSha256: candidate.canonicalSha256,
      authorizationProvider: evaluated.provider,
    };

    // A. All 9 Wave 1 states across Free, Pro, Power with fullYearResidentConfirmed = false, undefined, true
    for (const tier of ["free", "pro", "power"] as const) {
      for (const fullYearResidentConfirmed of [false, undefined, true] as const) {
        for (const code of WAVE1_NO_INCOME_TAX_JURISDICTIONS) {
          const input = {
            ...makeScenarioInput(code),
            fullYearResidentConfirmed,
          };
          const res = validateTakeHomePaySavingsScenarioInput(input, bound, { tier });
          assert.equal(res.ok, true, `Expected ok for ${code} (${tier}, fyrc=${String(fullYearResidentConfirmed)})`);
          if (!res.ok) continue;
          const b = res.result.value;
          assert.equal(
            b.taxComponentAvailability.stateIncomeTax.availability,
            "NOT_APPLICABLE",
            `${code} (${tier}, fyrc=${String(fullYearResidentConfirmed)}) must resolve NOT_APPLICABLE`,
          );
          assert.equal(b.stateIncomeTaxCents, 0);
          const expectedStatePayroll = code === "AK" || code === "WA" ? "UNAVAILABLE" : "NOT_APPLICABLE";
          assert.equal(b.taxComponentAvailability.stateEmployeePayrollTax.availability, expectedStatePayroll);
          assert.equal(b.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE");
          assert.equal(b.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE");
          const excludedCount = Object.values(b.taxComponentAvailability).filter(
            (c) => c.availability === "UNAVAILABLE",
          ).length;
          assert.equal(excludedCount, expectedStatePayroll === "UNAVAILABLE" ? 1 : 0);
        }
      }
    }

    // B. Non-Wave-1 unauthorized states remain UNAVAILABLE with default fullYearResidentConfirmed: false
    for (const code of ["CA", "NY", "GA", "AL", "DC"] as const) {
      const res = validateTakeHomePaySavingsScenarioInput(
        { ...makeScenarioInput(code), fullYearResidentConfirmed: false },
        bound,
        { tier: "pro" },
      );
      assert.equal(res.ok, true);
      if (!res.ok) continue;
      assert.equal(res.result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
      assert.equal(res.result.value.stateIncomeTaxCents, null);
    }

    // C. Taxing-state residency guard remains strictly enforced
    const caPacket = candidate.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === "CA")!;
    const gaPacket = candidate.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === "GA")!;
    for (const taxingPacket of [caPacket, gaPacket]) {
      const taxingRes = evaluateAnnualStateIncomeTaxFromPacket(taxingPacket, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: 10_000_000 as MoneyCents,
        federalTaxableIncomeCents: 8_400_000 as MoneyCents,
        w2GrossWagesCents: 10_000_000 as MoneyCents,
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: false,
      });
      assert.equal(taxingRes.calculable, false);
      assert.equal(taxingRes.estimatedTaxAfterCreditsCents, null);
      assert.deepEqual(taxingRes.missingFactKeys, [`${taxingPacket.stateCode}-2026-residency`]);
    }

    // D. Tax-year mismatch remains fail-closed even for NO_STATE_INCOME_TAX packets
    const txPacket = candidate.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === "TX")!;
    const wrongYearRes = evaluateAnnualStateIncomeTaxFromPacket(txPacket, {
      taxYear: 2025,
      filingStatus: "single",
      federalAgiCents: 10_000_000 as MoneyCents,
      federalTaxableIncomeCents: 8_400_000 as MoneyCents,
      w2GrossWagesCents: 10_000_000 as MoneyCents,
      qualifyingDependentCount: 0,
      fullYearResidentConfirmed: false,
    });
    assert.equal(wrongYearRes.calculable, false);
    assert.equal(wrongYearRes.estimatedTaxAfterCreditsCents, null);
    assert.deepEqual(wrongYearRes.missingFactKeys, ["taxYear"]);

    // E. Inconsistent no-income-tax packets fail closed
    const inconsistentPackets = [
      { ...txPacket, authorityStatus: "BOUNDED_FULL_LIABILITY" as const },
      { ...txPacket, taxBase: "FEDERAL_AGI" as const },
      { ...txPacket, rateModel: { kind: "flat" as const, ratePpm: 50_000 } },
    ];
    for (const badPacket of inconsistentPackets) {
      const badRes = evaluateAnnualStateIncomeTaxFromPacket(badPacket, {
        taxYear: 2026,
        filingStatus: "single",
        federalAgiCents: 10_000_000 as MoneyCents,
        federalTaxableIncomeCents: 8_400_000 as MoneyCents,
        w2GrossWagesCents: 10_000_000 as MoneyCents,
        qualifyingDependentCount: 0,
        fullYearResidentConfirmed: true,
      });
      assert.equal(badRes.calculable, false);
      assert.equal(badRes.estimatedTaxAfterCreditsCents, null);
      assert.deepEqual(badRes.missingFactKeys, ["TX-2026-packetIntegrity"]);
    }

    // F. Explicit cross-state work scenario (TX residence + CA work state) fails closed conservatively
    for (const fullYearResidentConfirmed of [false, true] as const) {
      const crossState = validateTakeHomePaySavingsScenarioInput(
        {
          ...makeScenarioInput("TX"),
          fullYearResidentConfirmed,
          workStateCode: "CA",
        },
        bound,
        { tier: "pro" },
      );
      assert.equal(crossState.ok, true);
      if (!crossState.ok) continue;
      assert.equal(
        crossState.result.value.taxComponentAvailability.stateIncomeTax.availability,
        "UNAVAILABLE",
        "Cross-state TX residence + CA work must NOT imply zero overall state income tax",
      );
      assert.equal(crossState.result.value.stateIncomeTaxCents, null);
    }

    // Same-state workStateCode ("TX") still resolves authorized zero state tax
    const sameStateWork = validateTakeHomePaySavingsScenarioInput(
      {
        ...makeScenarioInput("TX"),
        fullYearResidentConfirmed: false,
        workStateCode: "TX",
      },
      bound,
      { tier: "pro" },
    );
    assert.equal(sameStateWork.ok, true);
    if (sameStateWork.ok) {
      assert.equal(
        sameStateWork.result.value.taxComponentAvailability.stateIncomeTax.availability,
        "NOT_APPLICABLE",
      );
      assert.equal(sameStateWork.result.value.stateIncomeTaxCents, 0);
    }
  });
});
