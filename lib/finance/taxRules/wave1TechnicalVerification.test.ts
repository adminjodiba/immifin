import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { evaluateAnnualStateIncomeTaxFromPacket } from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import { createAdminTaxRulesJurisdictionReviewService } from "./adminTaxRulesJurisdictionReviews";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import {
  INACTIVE_2026_WAVE1_CANDIDATE_IDENTITY,
  WAVE1_NO_INCOME_TAX_JURISDICTIONS,
  prepareInactive2026V4Wave1CandidateRuleset,
} from "./candidate2026Wave1";
import {
  WAVE1_2026_V4_BUNDLE_REFERENCE,
  getCommittedTechnicalVerificationBundle,
} from "./committedTechnicalVerificationBundles";
import { evaluateGovernedJurisdictionSnapshot } from "./governedJurisdictionPublication";
import { resolveJurisdictionEvidenceLineage } from "./jurisdictionEvidenceLineage";
import {
  TECHNICAL_APPROVAL_MODE,
  hashTechnicalVerificationBundle,
} from "./technicalVerificationBundle";
import { validateCanonicalTaxRuleset } from "./validate";

function sortCanonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortCanonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sortCanonical(v)]),
    );
  }
  return value;
}

describe("FIN-01-TAX-018B.3E.1 — Wave 1 Technical Verification Bundle, Resolver & Candidate 2026.4", () => {
  it("resolves evidence lineage for both stateIncomeTaxEvidence (taxing states) and records[].evidencePacket (Wave 1 states) while rejecting invalid lineage", () => {
    // Existing taxing state (CA) still resolves strictly via stateIncomeTaxEvidence
    const caLineage = resolveJurisdictionEvidenceLineage("CA", 2026);
    assert.ok(caLineage);
    assert.equal(caLineage.sourceStructure, "stateIncomeTaxEvidence");

    // All 9 Wave 1 no-income-tax states resolve strictly via records.evidencePacket
    for (const code of WAVE1_NO_INCOME_TAX_JURISDICTIONS) {
      const lineage = resolveJurisdictionEvidenceLineage(code, 2026);
      assert.ok(lineage, `Expected Wave 1 lineage for ${code}`);
      assert.equal(lineage.sourceStructure, "records.evidencePacket");
      assert.equal(existsSync(lineage.artifactPath), true, `Missing retained packet: ${lineage.artifactPath}`);

      // Verify on-disk canonical SHA-256 matches registry & resolver exactly
      const parsed = JSON.parse(readFileSync(lineage.artifactPath, "utf8"));
      const diskSha = createHash("sha256")
        .update(JSON.stringify(sortCanonical(parsed)), "utf8")
        .digest("hex");
      assert.equal(diskSha, lineage.sha256, `On-disk canonical SHA mismatch for ${code}`);

      // Mismatched packet hash fails closed
      assert.equal(resolveJurisdictionEvidenceLineage(code, 2026, "0".repeat(64)), null);
      // Wrong tax year fails closed
      assert.equal(resolveJurisdictionEvidenceLineage(code, 2025, lineage.sha256), null);
    }

    // Incomplete non-Wave-1 state without retained artifact path fails closed
    assert.equal(resolveJurisdictionEvidenceLineage("WI", 2026), null);
  });

  it("prepares immutable inactive candidate 2026.4 with truthful reviewerAttested=false for Wave 1 only while preserving 2026.3 unchanged", () => {
    const v3 = prepareInactive2026V3EitcCandidateRuleset();
    const v4 = prepareInactive2026V4Wave1CandidateRuleset();

    assert.equal(v3.ruleset.version, "2026.3");
    assert.equal(
      v3.ruleset.stateIncomeTaxRulesets.filter((p) => p.runtimeAuthorization === "AUTHORIZED").length,
      0,
      "Inactive 2026.3 must remain untouched with 0 authorized states",
    );

    assert.equal(v4.ruleset.id, INACTIVE_2026_WAVE1_CANDIDATE_IDENTITY.id);
    assert.equal(v4.ruleset.version, "2026.4");
    assert.equal(v4.lifecycleStatus, "INACTIVE_CANDIDATE");

    const authorized = v4.ruleset.stateIncomeTaxRulesets.filter(
      (p) => p.runtimeAuthorization === "AUTHORIZED",
    );
    assert.deepEqual(
      authorized.map((p) => p.stateCode).sort(),
      [...WAVE1_NO_INCOME_TAX_JURISDICTIONS].sort(),
    );

    for (const pkt of authorized) {
      assert.equal(pkt.authorizationMode, TECHNICAL_APPROVAL_MODE);
      assert.equal(
        pkt.reviewerAttested,
        false,
        `Wave 1 packet ${pkt.stateCode} must keep reviewerAttested=false truthfully`,
      );
    }

    // Falsely setting reviewerAttested=true under TECHNICAL_FOUNDER_VERIFIED is rejected by validator
    const falsified = {
      ...v4.ruleset,
      stateIncomeTaxRulesets: v4.ruleset.stateIncomeTaxRulesets.map((p) =>
        p.stateCode === "TX" ? { ...p, reviewerAttested: true } : p,
      ),
    };
    const invalidResult = validateCanonicalTaxRuleset(falsified);
    assert.equal(invalidResult.ok, false);
  });

  it("executes 162 Wave 1 W-2 benchmarks across all 9 states, 4 filing statuses, 4 incomes, and dual-earner MFJ households", () => {
    const v4 = prepareInactive2026V4Wave1CandidateRuleset();
    const statuses: readonly FilingStatus[] = [
      "single",
      "marriedFilingJointly",
      "marriedFilingSeparately",
      "headOfHousehold",
    ];
    const incomes = [3_500_000, 8_500_000, 17_500_000, 40_000_000] as MoneyCents[];
    const dualPairs: readonly [MoneyCents, MoneyCents][] = [
      [9_000_000 as MoneyCents, 6_000_000 as MoneyCents],
      [16_000_000 as MoneyCents, 12_000_000 as MoneyCents],
    ];

    let totalCases = 0;
    for (const code of WAVE1_NO_INCOME_TAX_JURISDICTIONS) {
      const pkt = v4.ruleset.stateIncomeTaxRulesets.find((p) => p.stateCode === code)!;
      const rec = evidenceRegistry.records.find((r) => r.jurisdiction === code)!;
      const sit = rec.components.find((c) => c.component === "stateIndividualIncomeTax");

      // Verify retained official source files exist and match recorded hashes
      for (const ev of sit?.evidence ?? []) {
        if (!ev.retainedPath) continue;
        const p = ev.retainedPath.startsWith("scripts/")
          ? ev.retainedPath
          : join("scripts/research/artifacts/no-state-wage-income-tax-2026", ev.retainedPath);
        assert.equal(existsSync(p) && statSync(p).isFile(), true, `Missing source ${p}`);
        const rawSha = createHash("sha256").update(readFileSync(p)).digest("hex");
        const canonSha = p.endsWith(".json")
          ? createHash("sha256")
              .update(JSON.stringify(sortCanonical(JSON.parse(readFileSync(p, "utf8")))), "utf8")
              .digest("hex")
          : null;
        assert.equal(rawSha === ev.sha256 || canonSha === ev.sha256, true);
      }

      for (const filingStatus of statuses) {
        for (const wages of incomes) {
          const res = evaluateAnnualStateIncomeTaxFromPacket(pkt, {
            taxYear: 2026,
            filingStatus,
            federalAgiCents: wages,
            federalTaxableIncomeCents: Math.max(0, wages - 1_500_000) as MoneyCents,
            w2GrossWagesCents: wages,
            qualifyingDependentCount: filingStatus === "headOfHousehold" ? 1 : 0,
            fullYearResidentConfirmed: true,
            earnerWagesCents: [wages],
          });
          assert.equal(res.unsupportedReason, null);
          assert.equal(res.missingFactKeys.length, 0);
          assert.equal(res.estimatedTaxAfterCreditsCents, 0);
          totalCases += 1;
        }
      }

      for (const [w1, w2] of dualPairs) {
        const total = (w1 + w2) as MoneyCents;
        const res = evaluateAnnualStateIncomeTaxFromPacket(pkt, {
          taxYear: 2026,
          filingStatus: "marriedFilingJointly",
          federalAgiCents: total,
          federalTaxableIncomeCents: Math.max(0, total - 3_000_000) as MoneyCents,
          w2GrossWagesCents: total,
          qualifyingDependentCount: 2,
          fullYearResidentConfirmed: true,
          earnerWagesCents: [w1, w2],
        });
        assert.equal(res.unsupportedReason, null);
        assert.equal(res.estimatedTaxAfterCreditsCents, 0);
        totalCases += 1;
      }
    }

    assert.equal(totalCases, 162);
  });

  it("passes trusted server-side preflight for all 9 Wave 1 states against the committed bundle and evaluates governed publication truthfully", async () => {
    const v4 = prepareInactive2026V4Wave1CandidateRuleset();
    const committedBundle = getCommittedTechnicalVerificationBundle(WAVE1_2026_V4_BUNDLE_REFERENCE);
    assert.ok(committedBundle, "Committed Wave 1 bundle must be registered");

    const bundleSha256 = hashTechnicalVerificationBundle(committedBundle);
    assert.equal(
      bundleSha256,
      "4bc78486001f6b99fa3de693635e0e222a3f1c64d3a7801273f9500a17a2c391",
    );

    const databaseId = "44444444-4444-4444-8444-444444442026";
    const service = createAdminTaxRulesJurisdictionReviewService({
      authorize: async () => "user_admin_founder",
      getRuleset: async () => ({
        id: databaseId,
        rulesetKey: v4.ruleset.rulesetKey,
        canonicalRulesetId: v4.ruleset.id,
        taxYear: v4.ruleset.taxYear,
        version: v4.ruleset.version,
        schemaVersion: 2,
        status: "imported",
        canonicalSha256: v4.canonicalSha256,
        sourceFilename: "2026.4-wave1.json",
        sourceSha256: v4.sourceSha256,
        importedAt: "2026-12-10T19:00:00.000Z",
        importedByClerkUserId: "user_admin_founder",
        publishedAt: null,
        publishedByClerkUserId: null,
        archivedAt: null,
        archivedByClerkUserId: null,
        supersededByRulesetId: null,
        sourceCount: v4.ruleset.sources.length,
        canonicalPayload: v4.ruleset,
        sourceReferences: v4.ruleset.sources,
        validationReport: {},
      }),
      append: async () => ({ data: null, error: null }),
      list: async () => ({ data: [], error: null }),
      resolveCommittedBundle: getCommittedTechnicalVerificationBundle,
    });

    const preflight = await service.preflightTechnicalVerificationBundle(databaseId, async () => ({
      verificationBundleReference: WAVE1_2026_V4_BUNDLE_REFERENCE,
      verificationBundleSha256: bundleSha256,
      verificationBundlePayload: committedBundle,
    }));

    assert.equal(preflight.bundleHashMatches, true);
    assert.equal(preflight.rulesetBindingMatches, true);
    assert.equal(preflight.errorCode, null);
    assert.equal(preflight.computedBundleSha256, bundleSha256);

    for (const code of WAVE1_NO_INCOME_TAX_JURISDICTIONS) {
      assert.equal(
        preflight.byJurisdiction[code]?.valid,
        true,
        `Expected Wave 1 preflight valid for ${code}: ${preflight.byJurisdiction[code]?.errorMessage}`,
      );
    }
    // Non-Wave-1 state (e.g. CA) must NOT be valid in the Wave 1 bundle
    assert.equal(preflight.byJurisdiction.CA?.valid, false);

    // Governed snapshot evaluation authorizes all 9 Wave 1 states truthfully with reviewerAttested=false
    const decisions = WAVE1_NO_INCOME_TAX_JURISDICTIONS.map((code) => {
      const lineage = resolveJurisdictionEvidenceLineage(code, 2026)!;
      return {
        tax_ruleset_id: databaseId,
        jurisdiction: code,
        tax_year: 2026,
        canonical_ruleset_id: v4.ruleset.id,
        ruleset_version: v4.ruleset.version,
        canonical_sha256: v4.canonicalSha256,
        evidence_artifact_id: lineage.artifactId,
        evidence_artifact_path: lineage.artifactPath,
        evidence_sha256: lineage.sha256,
        decision: "APPROVED",
        approval_mode: TECHNICAL_APPROVAL_MODE,
        recorded_by_clerk_user_id: "user_admin_founder",
        recorded_at: "2026-12-10T19:15:00.000Z",
        reviewer_decided_at: "2026-12-10T19:10:00.000Z",
        independent_reviewer_id: null,
        reviewer_proof_reference: null,
        reviewer_proof_sha256: null,
        verification_bundle_reference: WAVE1_2026_V4_BUNDLE_REFERENCE,
        verification_bundle_sha256: bundleSha256,
      };
    });

    const governed = evaluateGovernedJurisdictionSnapshot(
      { databaseId, canonicalSha256: v4.canonicalSha256, ruleset: v4.ruleset },
      {
        verifierReady: true,
        technicalVerifierReady: true,
        professionalVerifierReady: false,
        decisions,
      },
    );
    assert.equal(governed.publicationError, null);
    for (const code of WAVE1_NO_INCOME_TAX_JURISDICTIONS) {
      const auth = governed.provider.authorizationFor(code, "stateIndividualIncomeTax", {
        taxYear: 2026,
        rulesetId: v4.ruleset.id,
        rulesetVersion: v4.ruleset.version,
        rulesetSha256: v4.canonicalSha256,
      });
      assert.ok(auth, `Expected governed authorization for ${code}`);
      assert.equal(auth.acceptanceRecordSha256, bundleSha256);
    }
  });
});
