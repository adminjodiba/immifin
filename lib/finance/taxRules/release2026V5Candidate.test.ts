import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  validateTakeHomePaySavingsScenarioInput,
  type BoundTaxRulesetForScenario,
} from "@/lib/finance/savedScenarios";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { hasConfirmedNoLocalIncomeTax } from "@/lib/finance/taxEngine2026/jurisdictionApplicability";
import { validateOfficialSourceEvidenceReport } from "./adminTaxRulesSourceVerification";
import {
  INACTIVE_2026_V5_RELEASE_CANDIDATE_IDENTITY,
  RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS,
  RELEASE_2026_V5_ISOLATED_JURISDICTIONS,
  prepareInactive2026V5ReleaseCandidateRuleset,
} from "./candidate2026Release";
import {
  WAVE1_NO_INCOME_TAX_JURISDICTIONS,
  prepareInactive2026V4Wave1CandidateRuleset,
} from "./candidate2026Wave1";
import {
  RELEASE_2026_V5_BUNDLE_REFERENCE,
  getCommittedTechnicalVerificationBundle,
} from "./committedTechnicalVerificationBundles";
import { evaluateGovernedJurisdictionSnapshot } from "./governedJurisdictionPublication";
import { resolveJurisdictionEvidenceLineage } from "./jurisdictionEvidenceLineage";
import {
  TECHNICAL_APPROVAL_MODE,
  hashTechnicalVerificationBundle,
} from "./technicalVerificationBundle";
import { toTakeHomePayTaxRuleset } from "./toTakeHomePayRuleset";

const EXPECTED_PUBLISHED_2026_4_CANONICAL_SHA =
  "284f0abde303df8c8afce4762c0d8ab546fc1b38cd61fb42e4853376c8dc6d65";

const CANDIDATE_2026_5_PATH =
  "scripts/research/artifacts/release-candidates/2026/us-federal-w2-2026.5-release-candidate.json";
const SOURCE_VERIFICATION_2026_5_PATH =
  "scripts/research/artifacts/official-source-verifications/2026/us-federal-w2-2026.5-release-official-source-verification.json";

const WAVE1_SET = new Set<string>(WAVE1_NO_INCOME_TAX_JURISDICTIONS);
const AUTHORIZED_SET = new Set<string>(RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS);
const ISOLATED_SET = new Set<string>(RELEASE_2026_V5_ISOLATED_JURISDICTIONS);

function sortCanonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortCanonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sortCanonicalValue(v)]),
    );
  }
  return value;
}

function canonicalSha256(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(sortCanonicalValue(value)), "utf8")
    .digest("hex");
}

const DEPENDENT_STATUS_INPUT_STATES = new Set<string>([
  "HI",
  "MD",
  "ME",
  "MN",
  "NM",
  "NY",
  "OH",
  "OK",
  "RI",
  "VT",
  "WV",
]);

function makeScenarioInput(
  stateCode: StateOrDistrictCode,
  annualWagesCents = 10_000_000 as MoneyCents,
) {
  return {
    taxYear: 2026 as const,
    stateCode,
    filingStatus: "single" as const,
    earner1AnnualW2IncomeCents: annualWagesCents,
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
    ...(DEPENDENT_STATUS_INPUT_STATES.has(stateCode)
      ? {
          stateSpecificInputs: {
            household: {
              taxpayerCanBeClaimedAsDependent: false,
            },
          },
        }
      : {}),
  };
}

describe("FIN-01-RELEASE-001 — Consolidated 2026.5 Release Candidate (45 Authorized / 6 Isolated)", () => {
  it("preserves immutable published 2026.4 hash and matches on-disk 2026.5 candidate JSON", () => {
    const v4 = prepareInactive2026V4Wave1CandidateRuleset();
    assert.equal(v4.canonicalSha256, EXPECTED_PUBLISHED_2026_4_CANONICAL_SHA);

    const v5 = prepareInactive2026V5ReleaseCandidateRuleset();
    assert.equal(v5.ruleset.id, INACTIVE_2026_V5_RELEASE_CANDIDATE_IDENTITY.id);
    assert.equal(v5.ruleset.version, "2026.5");
    assert.equal(v5.lifecycleStatus, "INACTIVE_CANDIDATE");
    assert.equal(RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS.length, 45);
    assert.equal(RELEASE_2026_V5_ISOLATED_JURISDICTIONS.length, 6);
    assert.equal(existsSync(CANDIDATE_2026_5_PATH), true);

    const diskJson = readFileSync(CANDIDATE_2026_5_PATH, "utf8");
    const diskSha = createHash("sha256").update(diskJson, "utf8").digest("hex");
    assert.equal(diskSha, v5.sourceSha256);
  });

  it("resolves exact on-disk canonical SHA-256 evidence lineage for all 45 authorized states and isolates 6 states", () => {
    const v5 = prepareInactive2026V5ReleaseCandidateRuleset();

    for (const code of RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS) {
      const packet = v5.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === code);
      assert.ok(packet, `Missing packet for ${code}`);
      assert.equal(packet.runtimeAuthorization, "AUTHORIZED");
      assert.equal(packet.authorizationMode, TECHNICAL_APPROVAL_MODE);
      assert.equal(packet.reviewerAttested, false);

      const lineage = resolveJurisdictionEvidenceLineage(code, 2026, packet.evidencePacketSha256);
      assert.ok(lineage, `Expected evidence lineage for ${code}`);
      assert.equal(existsSync(lineage.artifactPath), true, `Missing artifact file for ${code}`);
      const diskParsed = JSON.parse(readFileSync(lineage.artifactPath, "utf8")) as unknown;
      assert.equal(canonicalSha256(diskParsed), lineage.sha256, `Hash mismatch for ${code}`);
    }

    for (const code of RELEASE_2026_V5_ISOLATED_JURISDICTIONS) {
      const packet = v5.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === code);
      assert.ok(packet, `Missing packet for isolated ${code}`);
      assert.equal(packet.runtimeAuthorization, "NOT_AUTHORIZED");
      assert.equal(packet.reviewerAttested, false);
      assert.equal(resolveJurisdictionEvidenceLineage(code, 2026, packet.evidencePacketSha256), null);
    }
  });

  it("validates committed 2026.5 Technical Verification Bundle, Official-Source Report, and Calculator #1 runtime across all 51 jurisdictions", () => {
    const v5 = prepareInactive2026V5ReleaseCandidateRuleset();
    const bundle = getCommittedTechnicalVerificationBundle(RELEASE_2026_V5_BUNDLE_REFERENCE);
    assert.ok(bundle, "Expected committed 2026.5 release Technical Verification Bundle");
    assert.equal(bundle.ruleset.canonicalSha256, v5.canonicalSha256);
    assert.equal(bundle.jurisdictions.length, 45);
    const bundleSha256 = hashTechnicalVerificationBundle(bundle);

    // Validate official-source verification artifact
    assert.equal(existsSync(SOURCE_VERIFICATION_2026_5_PATH), true);
    const sourceReportRaw = JSON.parse(readFileSync(SOURCE_VERIFICATION_2026_5_PATH, "utf8")) as unknown;
    const validatedReport = validateOfficialSourceEvidenceReport(sourceReportRaw);
    assert.equal(validatedReport.findings.length, 0);
    assert.ok(validatedReport.reviewedSources.length >= 16);

    const dbId = "55555555-5555-4555-8555-555555555555";
    const snapshot = {
      verifierReady: true,
      technicalVerifierReady: true,
      professionalVerifierReady: false,
      decisions: RELEASE_2026_V5_AUTHORIZED_JURISDICTIONS.map((jurisdiction, idx) => {
        const lineage = resolveJurisdictionEvidenceLineage(jurisdiction, 2026);
        assert.ok(lineage, `Expected lineage for ${jurisdiction}`);
        return {
          id: `91000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
          tax_ruleset_id: dbId,
          jurisdiction,
          tax_year: 2026,
          canonical_ruleset_id: v5.ruleset.id,
          ruleset_version: v5.ruleset.version,
          canonical_sha256: v5.canonicalSha256,
          evidence_artifact_id: lineage.artifactId,
          evidence_artifact_path: lineage.artifactPath,
          evidence_sha256: lineage.sha256,
          event_number: 2,
          decision: "APPROVED" as const,
          supersedes_id: null,
          recorded_by_clerk_user_id: "user_founder_release_001",
          recorded_at: "2026-12-13T19:58:00.000Z",
          reason: "FIN-01-RELEASE-001 technical verification approval",
          independent_reviewer_id: null,
          reviewer_decided_at: "2026-12-13T19:58:00.000Z",
          reviewer_proof_reference: null,
          reviewer_proof_sha256: null,
          approval_mode: TECHNICAL_APPROVAL_MODE,
          verification_bundle_reference: RELEASE_2026_V5_BUNDLE_REFERENCE,
          verification_bundle_sha256: bundleSha256,
          verification_bundle_payload: bundle,
        };
      }),
    };

    const evaluated = evaluateGovernedJurisdictionSnapshot(
      {
        databaseId: dbId,
        canonicalSha256: v5.canonicalSha256,
        ruleset: v5.ruleset,
      },
      snapshot,
    );
    assert.equal(evaluated.publicationError, null);

    const bound: BoundTaxRulesetForScenario = {
      databaseId: dbId,
      ruleset: toTakeHomePayTaxRuleset(v5.ruleset),
      canonicalSha256: v5.canonicalSha256,
      authorizationProvider: evaluated.provider,
    };

    let wave1Count = 0;
    let taxingCalculatedCount = 0;
    let isolatedUnavailableCount = 0;

    for (const code of US_STATE_AND_DC_CODES) {
      const calc = validateTakeHomePaySavingsScenarioInput(makeScenarioInput(code), bound, {
        tier: "pro",
      });
      assert.equal(calc.ok, true, `Expected valid scenario result for ${code}`);
      if (!calc.ok) continue;

      const breakdown = calc.result.value;
      const sit = breakdown.taxComponentAvailability.stateIncomeTax;

      if (WAVE1_SET.has(code)) {
        wave1Count += 1;
        assert.equal(sit.availability, "NOT_APPLICABLE");
        assert.equal(breakdown.stateIncomeTaxCents, 0);
      } else if (AUTHORIZED_SET.has(code)) {
        taxingCalculatedCount += 1;
        assert.equal(sit.availability, "VERIFIED", `Expected VERIFIED for ${code}`);
        assert.ok((breakdown.stateIncomeTaxCents ?? 0) > 0, `Expected positive tax for ${code}`);
      } else {
        assert.equal(ISOLATED_SET.has(code), true);
        isolatedUnavailableCount += 1;
        assert.equal(sit.availability, "UNAVAILABLE", `Expected UNAVAILABLE for isolated ${code}`);
        assert.equal(breakdown.stateIncomeTaxCents, null);
      }

      assert.equal(
        breakdown.taxComponentAvailability.localIncomeTax.availability,
        hasConfirmedNoLocalIncomeTax(code) ? "NOT_APPLICABLE" : "UNAVAILABLE",
        `Unexpected localIncomeTax availability for ${code}`,
      );
      assert.equal(
        JSON.stringify(calc.result).includes("reviewerAttested"),
        false,
        "Internal reviewerAttested signal must never leak",
      );
    }

    assert.equal(wave1Count, 9);
    assert.equal(taxingCalculatedCount, 36);
    assert.equal(isolatedUnavailableCount, 6);

    // Confirm GA < $20k low-income credit fail-closed safeguard remains enforced in 2026.5
    const gaLow = validateTakeHomePaySavingsScenarioInput(
      makeScenarioInput("GA", 1_800_000 as MoneyCents),
      bound,
      { tier: "pro" },
    );
    assert.equal(gaLow.ok, true);
    if (gaLow.ok) {
      assert.equal(gaLow.result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
      assert.equal(gaLow.result.value.stateIncomeTaxCents, null);
    }

    // Confirm IL below EITC ceiling fail-closed safeguard remains enforced in 2026.5
    const ilLow = validateTakeHomePaySavingsScenarioInput(
      makeScenarioInput("IL", 5_000_000 as MoneyCents),
      bound,
      { tier: "pro" },
    );
    assert.equal(ilLow.ok, true);
    if (ilLow.ok) {
      assert.equal(ilLow.result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
      assert.equal(ilLow.result.value.stateIncomeTaxCents, null);
    }
  });
});
