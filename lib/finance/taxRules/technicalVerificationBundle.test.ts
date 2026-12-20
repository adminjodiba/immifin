import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import { isMutatingSupabaseRpc } from "@/lib/platform/writeFreeze";
import { evaluateGovernedJurisdictionSnapshot } from "./governedJurisdictionPublication";
import {
  LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL,
  LOCKED_TECHNICAL_CUSTOMER_DISCLOSURE,
  TECHNICAL_APPROVAL_MODE,
  TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION,
  buildDeterministicTechnicalVerificationBundle,
  validateTechnicalVerificationBundleForJurisdiction,
  type TechnicalVerificationBundle,
} from "./technicalVerificationBundle";
import { hashCanonicalTaxRuleset } from "./canonical";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import type { CanonicalTaxRulesetV2 } from "./types";

const root = process.cwd();

function buildFixture() {
  const candidate = prepareInactive2026V3EitcCandidateRuleset().ruleset;
  const caRule = evidenceRegistry.stateIncomeTaxEvidence.find((e) => e.jurisdiction === "CA")!;
  const ruleset: CanonicalTaxRulesetV2 = {
    ...candidate,
    stateIncomeTaxRulesets: candidate.stateIncomeTaxRulesets.map((packet) =>
      packet.stateCode === "CA"
        ? { ...packet, runtimeAuthorization: "AUTHORIZED", reviewerAttested: true }
        : packet,
    ),
  };
  const canonicalSha256 = hashCanonicalTaxRuleset(ruleset);
  const bundleInput: TechnicalVerificationBundle = {
    schemaVersion: TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION,
    approvalMode: TECHNICAL_APPROVAL_MODE,
    taxYear: ruleset.taxYear,
    verifiedAt: "2026-12-08T20:00:00.000Z",
    ruleset: {
      canonicalRulesetId: ruleset.id,
      rulesetKey: ruleset.rulesetKey,
      version: ruleset.version,
      canonicalSha256,
    },
    implementationRevision: {
      gitCommitSha: "2622f3a",
      engineModules: [
        "lib/finance/taxEngine2026/annualStateTaxEvaluator.ts",
        "lib/finance/taxEngine2026/stateIncomeTaxEvaluator.ts",
      ],
    },
    regressionSuite: {
      command: "npx tsx --conditions=react-server --test lib/finance/**/*.test.ts",
      passed: true,
      totalCount: 387,
      failedCount: 0,
    },
    secondPassVerification: {
      completed: true,
      actorType: "INTERNAL_TECHNICAL_CROSS_CHECK",
      methodology: "Parameter-by-parameter verification against retained 2026 FTB primary sources.",
    },
    jurisdictions: [
      {
        jurisdiction: "CA",
        evidenceArtifactId: caRule.evidenceArtifact.id,
        evidenceArtifactPath: caRule.evidenceArtifact.path,
        evidenceSha256: caRule.evidenceArtifact.sha256,
        benchmarkPassed: true,
        benchmarkCaseCount: 24,
        secondPassVerified: true,
        unsupportedComponents: ["localIncomeTax", "itemizedDeductions"],
        limitations: ["Standard full-year W-2 resident estimation profile only."],
      },
    ],
  };
  const built = buildDeterministicTechnicalVerificationBundle(bundleInput);
  return { ruleset, canonicalSha256, caArtifact: caRule.evidenceArtifact, built };
}

describe("FIN-01-TAX-018B.3B — Technical Verification Bundle & Two-Tier Governance", () => {
  it("locks exact customer-facing disclosure and Admin provenance wording", () => {
    assert.equal(
      LOCKED_TECHNICAL_CUSTOMER_DISCLOSURE,
      "Tax estimates are based on our research of official government sources and reflect our understanding of applicable tax rules to the best of our knowledge.",
    );
    assert.equal(
      LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL,
      "Technical Verification — Founder Authorized",
    );
  });

  it("validates exact bundle content against SHA-256 and rejects tampered, fabricated, mismatched, or future bundles", () => {
    const { ruleset, canonicalSha256, caArtifact, built } = buildFixture();
    const expectedRuleset = {
      taxYear: ruleset.taxYear,
      canonicalRulesetId: ruleset.id,
      rulesetKey: ruleset.rulesetKey,
      version: ruleset.version,
      canonicalSha256,
    };
    const expectedEvidence = {
      artifactId: caArtifact.id,
      artifactPath: caArtifact.path,
      sha256: caArtifact.sha256,
    };

    const valid = validateTechnicalVerificationBundleForJurisdiction({
      rawBundle: built.bundle,
      expectedBundleSha256: built.sha256,
      expectedRuleset,
      expectedJurisdiction: "CA",
      expectedEvidence,
      nowMs: Date.parse("2026-12-08T20:05:00.000Z"),
    });
    assert.equal(valid.ok, true);

    // Hash-only / tampered content rejected
    const tampered = validateTechnicalVerificationBundleForJurisdiction({
      rawBundle: { ...built.bundle, verifiedAt: "2026-12-08T19:59:00.000Z" },
      expectedBundleSha256: built.sha256,
      expectedRuleset,
      expectedJurisdiction: "CA",
      expectedEvidence,
      nowMs: Date.parse("2026-12-08T20:05:00.000Z"),
    });
    assert.equal(tampered.ok, false);
    assert.equal(tampered.code, "BUNDLE_HASH_MISMATCH");

    // Missing / fabricated payload rejected
    const fabricated = validateTechnicalVerificationBundleForJurisdiction({
      rawBundle: { sha256Only: built.sha256 },
      expectedBundleSha256: built.sha256,
      expectedRuleset,
      expectedJurisdiction: "CA",
      expectedEvidence,
    });
    assert.equal(fabricated.ok, false);
    assert.equal(fabricated.code, "MALFORMED_BUNDLE");

    // Uncovered jurisdiction rejected
    const wrongJurisdiction = validateTechnicalVerificationBundleForJurisdiction({
      rawBundle: built.bundle,
      expectedBundleSha256: built.sha256,
      expectedRuleset,
      expectedJurisdiction: "TX",
      expectedEvidence,
      nowMs: Date.parse("2026-12-08T20:05:00.000Z"),
    });
    assert.equal(wrongJurisdiction.ok, false);
    assert.equal(wrongJurisdiction.code, "JURISDICTION_NOT_COVERED");

    // Evidence mismatch rejected
    const wrongEvidence = validateTechnicalVerificationBundleForJurisdiction({
      rawBundle: built.bundle,
      expectedBundleSha256: built.sha256,
      expectedRuleset,
      expectedJurisdiction: "CA",
      expectedEvidence: { ...expectedEvidence, sha256: "a".repeat(64) },
      nowMs: Date.parse("2026-12-08T20:05:00.000Z"),
    });
    assert.equal(wrongEvidence.ok, false);
    assert.equal(wrongEvidence.code, "EVIDENCE_LINEAGE_MISMATCH");

    // Future timestamp rejected
    const future = validateTechnicalVerificationBundleForJurisdiction({
      rawBundle: built.bundle,
      expectedBundleSha256: built.sha256,
      expectedRuleset,
      expectedJurisdiction: "CA",
      expectedEvidence,
      nowMs: Date.parse("2026-12-08T19:00:00.000Z"),
    });
    assert.equal(future.ok, false);
    assert.equal(future.code, "STALE_OR_FUTURE_TIMESTAMP");
  });

  it("enforces mode-specific readiness and prevents professional reviewer impersonation in governed publication", () => {
    const { ruleset, canonicalSha256, caArtifact, built } = buildFixture();
    const databaseId = "11111111-1111-4111-8111-111111111111";
    const technicalHead = {
      tax_ruleset_id: databaseId,
      jurisdiction: "CA",
      tax_year: ruleset.taxYear,
      canonical_ruleset_id: ruleset.id,
      ruleset_version: ruleset.version,
      canonical_sha256: canonicalSha256,
      evidence_artifact_id: caArtifact.id,
      evidence_artifact_path: caArtifact.path,
      evidence_sha256: caArtifact.sha256,
      decision: "APPROVED",
      approval_mode: TECHNICAL_APPROVAL_MODE,
      recorded_by_clerk_user_id: "user_admin_1",
      recorded_at: "2026-12-08T20:01:00.000Z",
      reviewer_decided_at: "2026-12-08T20:00:00.000Z",
      independent_reviewer_id: null,
      reviewer_proof_reference: null,
      reviewer_proof_sha256: null,
      verification_bundle_reference: "bundles/2026-wave2.json",
      verification_bundle_sha256: built.sha256,
    };

    // Disabled technical mode -> fails closed
    const disabled = evaluateGovernedJurisdictionSnapshot(
      { databaseId, canonicalSha256, ruleset },
      {
        verifierReady: false,
        technicalVerifierReady: false,
        professionalVerifierReady: false,
        decisions: [technicalHead],
      },
    );
    assert.equal(disabled.publicationError, "VERIFIER_UNAVAILABLE");

    // Enabled technical mode with clean null independent_reviewer_id -> authorized
    const enabled = evaluateGovernedJurisdictionSnapshot(
      { databaseId, canonicalSha256, ruleset },
      {
        verifierReady: true,
        technicalVerifierReady: true,
        professionalVerifierReady: false,
        decisions: [technicalHead],
      },
    );
    assert.equal(enabled.publicationError, null);
    const auth = enabled.provider.authorizationFor("CA", "stateIndividualIncomeTax", {
      taxYear: ruleset.taxYear,
      rulesetId: ruleset.id,
      rulesetVersion: ruleset.version,
      rulesetSha256: canonicalSha256,
    });
    assert.ok(auth);
    assert.equal(auth.acceptanceRecordSha256, built.sha256);

    // Impersonation attempt: technical approval with non-null independent_reviewer_id -> fails closed
    const impersonated = evaluateGovernedJurisdictionSnapshot(
      { databaseId, canonicalSha256, ruleset },
      {
        verifierReady: true,
        technicalVerifierReady: true,
        professionalVerifierReady: false,
        decisions: [{ ...technicalHead, independent_reviewer_id: "fake_cpa_123" }],
      },
    );
    assert.equal(impersonated.publicationError, "APPROVAL_MISMATCH");
  });

  it("registers migration 035 RPC in write-freeze and keeps both modes disabled in migration 035", () => {
    const migration035 = readFileSync(
      join(
        root,
        "supabase",
        "migrations",
        "20261209090000_035_finance_tax_ruleset_tiered_approval_governance.sql",
      ),
      "utf8",
    );
    assert.equal(isMutatingSupabaseRpc("record_technical_finance_jurisdiction_approval"), true);
    assert.equal(isMutatingSupabaseRpc("record_technical_finance_jurisdiction_approvals_batch"), true);
    assert.match(migration035, /finance_jurisdiction_review_technical_verifier_ready\(\)[\s\S]*select false;/);
    assert.match(migration035, /finance_jurisdiction_review_professional_verifier_ready\(\)[\s\S]*select false;/);
    assert.match(migration035, /approval_mode = 'TECHNICAL_FOUNDER_VERIFIED'[\s\S]*independent_reviewer_id is null/);
  });

  it("enables only TECHNICAL_FOUNDER_VERIFIED in migration 036 while keeping professional mode disabled and committed registry strictly allowlisted (FIN-01-TAX-018B.3D.2 / 018B.3E.1)", async () => {
    const migration036 = readFileSync(
      join(
        root,
        "supabase",
        "migrations",
        "20261210090000_036_finance_tax_ruleset_activate_technical_verifier.sql",
      ),
      "utf8",
    );
    const {
      RELEASE_2026_V5_BUNDLE_REFERENCE,
      RELEASE_2026_V6_BUNDLE_REFERENCE,
      WAVE1_2026_V4_BUNDLE_REFERENCE,
      listCommittedTechnicalVerificationBundleReferences,
    } = await import("./committedTechnicalVerificationBundles");

    assert.match(migration036, /finance_jurisdiction_review_technical_verifier_ready\(\)[\s\S]*select true;/);
    assert.match(migration036, /finance_jurisdiction_review_professional_verifier_ready\(\)[\s\S]*select false;/);
    assert.match(
      migration036,
      /revoke all on function public\.finance_jurisdiction_review_technical_verifier_ready\(\) from public, anon, authenticated, service_role;/,
    );
    assert.match(
      migration036,
      /revoke all on function public\.finance_jurisdiction_review_professional_verifier_ready\(\) from public, anon, authenticated, service_role;/,
    );
    assert.deepEqual(listCommittedTechnicalVerificationBundleReferences(), [
      WAVE1_2026_V4_BUNDLE_REFERENCE,
      RELEASE_2026_V5_BUNDLE_REFERENCE,
      RELEASE_2026_V6_BUNDLE_REFERENCE,
    ]);

    // Migration 037 mode-aware publication trigger contract (FIN-01-TAX-018B.3E.2)
    const migration037 = readFileSync(
      join(
        root,
        "supabase",
        "migrations",
        "20261210100000_037_finance_tax_ruleset_mode_aware_publication.sql",
      ),
      "utf8",
    );
    assert.match(
      migration037,
      /head ->> 'approval_mode' = 'TECHNICAL_FOUNDER_VERIFIED'[\s\S]*packet ->> 'authorizationMode' = 'TECHNICAL_FOUNDER_VERIFIED'[\s\S]*packet -> 'reviewerAttested' = 'false'::jsonb/,
    );
    assert.match(
      migration037,
      /head ->> 'approval_mode' = 'INDEPENDENT_PROFESSIONAL_ATTESTED'[\s\S]*packet -> 'reviewerAttested' = 'true'::jsonb/,
    );
    assert.match(
      migration037,
      /revoke all on function public\.enforce_finance_governed_jurisdiction_publication\(\) from public, anon, authenticated, service_role;/,
    );
  });
});
