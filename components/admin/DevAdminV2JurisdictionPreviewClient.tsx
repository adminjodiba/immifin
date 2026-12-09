"use client";

import { useMemo, useState } from "react";
import { AdminTaxRulesV2JurisdictionReviewPanel } from "@/components/admin/AdminTaxRulesV2JurisdictionReviewPanel";
import {
  evaluatePreviewScenarioReadiness,
  type DevPreviewScenarioBundle,
  type DevPreviewScenarioKey,
  type GovernedReviewEventRecord,
} from "@/lib/finance/taxRules/adminV2JurisdictionReadiness";
import {
  parseTechnicalVerificationBundle,
  serializeCanonicalTechnicalVerificationBundle,
  TECHNICAL_APPROVAL_MODE,
  type JurisdictionBundlePreflightEntry,
  type TechnicalVerificationBundlePreflightSummary,
} from "@/lib/finance/taxRules/technicalVerificationBundleTypes";

const PRIMARY_SCENARIO_ORDER: readonly DevPreviewScenarioKey[] = [
  "migrations_unavailable",
  "technical_auth_disabled",
  "invalid_or_missing_bundle",
  "valid_bundle_eligible",
  "simulated_technical_approved",
  "revocation_loses_eligibility",
  "governed_blocked",
];

export function DevAdminV2JurisdictionPreviewClient({
  scenarios,
}: Readonly<{
  scenarios: Readonly<Record<DevPreviewScenarioKey, DevPreviewScenarioBundle>>;
}>) {
  const [scenarioKey, setScenarioKey] = useState<DevPreviewScenarioKey>("valid_bundle_eligible");
  const [resetToken, setResetToken] = useState(0);
  const scenario = scenarios[scenarioKey];

  const [historyState, setHistoryState] = useState<
    Record<DevPreviewScenarioKey, Record<string, readonly GovernedReviewEventRecord[]>>
  >(() => ({
    migrations_unavailable: { ...scenarios.migrations_unavailable.initialHistoryByJurisdiction },
    technical_auth_disabled: { ...scenarios.technical_auth_disabled.initialHistoryByJurisdiction },
    invalid_or_missing_bundle: { ...scenarios.invalid_or_missing_bundle.initialHistoryByJurisdiction },
    valid_bundle_eligible: { ...scenarios.valid_bundle_eligible.initialHistoryByJurisdiction },
    simulated_technical_approved: { ...scenarios.simulated_technical_approved.initialHistoryByJurisdiction },
    revocation_loses_eligibility: { ...scenarios.revocation_loses_eligibility.initialHistoryByJurisdiction },
    governed_blocked: { ...scenarios.governed_blocked.initialHistoryByJurisdiction },
    synthetic_partial_ready: { ...scenarios.synthetic_partial_ready.initialHistoryByJurisdiction },
  }));

  const currentHistory = historyState[scenarioKey];
  const readiness = useMemo(
    () => evaluatePreviewScenarioReadiness(scenario, currentHistory),
    [currentHistory, scenario],
  );

  const handleSimulatedPreflight = (input: {
    verificationBundleReference: string;
    verificationBundleSha256: string;
    verificationBundlePayload: unknown;
  }): TechnicalVerificationBundlePreflightSummary => {
    const parsed = parseTechnicalVerificationBundle(input.verificationBundlePayload);
    const sampleCanonical = scenario.sampleBundlePayload
      ? serializeCanonicalTechnicalVerificationBundle(scenario.sampleBundlePayload)
      : null;
    const submittedCanonical = parsed
      ? serializeCanonicalTechnicalVerificationBundle(parsed)
      : null;

    // In isolated browser preview memory, match against the server-computed synthetic bundle digest.
    const computedBundleSha256 =
      parsed && sampleCanonical && submittedCanonical === sampleCanonical && scenario.sampleBundleSha256
        ? scenario.sampleBundleSha256
        : null;
    const bundleHashMatches =
      computedBundleSha256 !== null && computedBundleSha256 === input.verificationBundleSha256;
    const rulesetBindingMatches =
      parsed !== null &&
      parsed.taxYear === scenario.detail.taxYear &&
      parsed.ruleset.canonicalRulesetId === scenario.detail.canonicalRulesetId &&
      parsed.ruleset.rulesetKey === scenario.detail.rulesetKey &&
      parsed.ruleset.version === scenario.detail.version &&
      parsed.ruleset.canonicalSha256 === scenario.detail.canonicalSha256;

    let errorCode: TechnicalVerificationBundlePreflightSummary["errorCode"] = null;
    let errorMessage: string | null = null;
    if (!parsed) {
      errorCode = "MALFORMED_BUNDLE";
      errorMessage =
        "Technical verification bundle is malformed, incomplete, or fails required verification checks.";
    } else if (!bundleHashMatches) {
      errorCode = "BUNDLE_HASH_MISMATCH";
      errorMessage =
        "Verification bundle content SHA-256 does not match the expected digest (tampered payload or mismatched hash).";
    } else if (!rulesetBindingMatches) {
      errorCode = "RULESET_BINDING_MISMATCH";
      errorMessage =
        "Verification bundle does not match the exact immutable V2 ruleset identity and canonical hash.";
    }

    const byJurisdiction: Record<string, JurisdictionBundlePreflightEntry> = {};
    for (const row of readiness.jurisdictions) {
      const entry = parsed?.jurisdictions.find((item) => item.jurisdiction === row.jurisdiction);
      if (errorCode) {
        byJurisdiction[row.jurisdiction] = {
          jurisdiction: row.jurisdiction,
          valid: false,
          errorCode,
          errorMessage,
          bundleReference: input.verificationBundleReference,
          bundleSha256: computedBundleSha256,
          verifiedAt: parsed?.verifiedAt ?? null,
          gitCommitSha: parsed?.implementationRevision.gitCommitSha ?? null,
          benchmarkPassed: entry?.benchmarkPassed ?? false,
          benchmarkCaseCount: entry?.benchmarkCaseCount ?? null,
          regressionPassed: parsed?.regressionSuite.passed ?? false,
          regressionTotalCount: parsed?.regressionSuite.totalCount ?? null,
          regressionFailedCount: parsed?.regressionSuite.failedCount ?? null,
          secondPassVerified: entry?.secondPassVerified ?? false,
          secondPassMethodology: parsed?.secondPassVerification.methodology ?? null,
          unsupportedComponents: entry?.unsupportedComponents ?? [],
          limitations: entry?.limitations ?? [],
        };
      } else if (!entry) {
        byJurisdiction[row.jurisdiction] = {
          jurisdiction: row.jurisdiction,
          valid: false,
          errorCode: "JURISDICTION_NOT_COVERED",
          errorMessage: `Verification bundle does not cover jurisdiction ${row.jurisdiction}.`,
          bundleReference: input.verificationBundleReference,
          bundleSha256: computedBundleSha256,
          verifiedAt: parsed?.verifiedAt ?? null,
          gitCommitSha: parsed?.implementationRevision.gitCommitSha ?? null,
          benchmarkPassed: false,
          benchmarkCaseCount: null,
          regressionPassed: parsed?.regressionSuite.passed ?? false,
          regressionTotalCount: parsed?.regressionSuite.totalCount ?? null,
          regressionFailedCount: parsed?.regressionSuite.failedCount ?? null,
          secondPassVerified: false,
          secondPassMethodology: parsed?.secondPassVerification.methodology ?? null,
          unsupportedComponents: [],
          limitations: [],
        };
      } else if (
        row.evidenceStatus !== "MATCHED" ||
        entry.evidenceArtifactId !== row.evidenceArtifactId ||
        entry.evidenceArtifactPath !== row.evidenceArtifactPath ||
        entry.evidenceSha256 !== row.evidencePacketSha256
      ) {
        byJurisdiction[row.jurisdiction] = {
          jurisdiction: row.jurisdiction,
          valid: false,
          errorCode: "EVIDENCE_LINEAGE_MISMATCH",
          errorMessage: `Verification bundle evidence lineage for ${row.jurisdiction} does not match retained official evidence.`,
          bundleReference: input.verificationBundleReference,
          bundleSha256: computedBundleSha256,
          verifiedAt: parsed?.verifiedAt ?? null,
          gitCommitSha: parsed?.implementationRevision.gitCommitSha ?? null,
          benchmarkPassed: entry.benchmarkPassed,
          benchmarkCaseCount: entry.benchmarkCaseCount,
          regressionPassed: parsed?.regressionSuite.passed ?? false,
          regressionTotalCount: parsed?.regressionSuite.totalCount ?? null,
          regressionFailedCount: parsed?.regressionSuite.failedCount ?? null,
          secondPassVerified: entry.secondPassVerified,
          secondPassMethodology: parsed?.secondPassVerification.methodology ?? null,
          unsupportedComponents: entry.unsupportedComponents,
          limitations: entry.limitations,
        };
      } else {
        byJurisdiction[row.jurisdiction] = {
          jurisdiction: row.jurisdiction,
          valid: true,
          errorCode: null,
          errorMessage: null,
          bundleReference: input.verificationBundleReference,
          bundleSha256: computedBundleSha256,
          verifiedAt: parsed!.verifiedAt,
          gitCommitSha: parsed!.implementationRevision.gitCommitSha,
          benchmarkPassed: entry.benchmarkPassed,
          benchmarkCaseCount: entry.benchmarkCaseCount,
          regressionPassed: parsed!.regressionSuite.passed,
          regressionTotalCount: parsed!.regressionSuite.totalCount,
          regressionFailedCount: parsed!.regressionSuite.failedCount,
          secondPassVerified: entry.secondPassVerified,
          secondPassMethodology: parsed!.secondPassVerification.methodology,
          unsupportedComponents: entry.unsupportedComponents,
          limitations: entry.limitations,
        };
      }
    }

    return {
      bundleReference: input.verificationBundleReference,
      expectedBundleSha256: input.verificationBundleSha256,
      computedBundleSha256,
      bundleFormatValid: parsed !== null,
      bundleHashMatches,
      rulesetBindingMatches,
      verifiedAt: parsed?.verifiedAt ?? null,
      gitCommitSha: parsed?.implementationRevision.gitCommitSha ?? null,
      regressionSuite: parsed ? { ...parsed.regressionSuite } : null,
      secondPassVerification: parsed ? { ...parsed.secondPassVerification } : null,
      errorCode,
      errorMessage,
      byJurisdiction,
    };
  };

  const handleSimulatedIntake = (input: {
    jurisdiction: string;
    decision: "PENDING" | "REJECTED" | "REVOKED";
    supersedesId: string | null;
    reason: string;
  }) => {
    setHistoryState((prev) => {
      const existing = prev[scenarioKey][input.jurisdiction] ?? [];
      const latest = existing[0];
      const nextEventNumber = (latest?.event_number ?? 0) + 1;
      const row = readiness.jurisdictions.find((j) => j.jurisdiction === input.jurisdiction);
      const nextEvent: GovernedReviewEventRecord = {
        id: `30000000-0000-4000-8000-${String(Date.now()).slice(-12).padStart(12, "0")}`,
        tax_ruleset_id: scenario.detail.id,
        jurisdiction: input.jurisdiction,
        tax_year: scenario.detail.taxYear,
        canonical_ruleset_id: scenario.detail.canonicalRulesetId,
        ruleset_version: scenario.detail.version,
        canonical_sha256: scenario.detail.canonicalSha256,
        evidence_artifact_id: row?.evidenceArtifactId ?? latest?.evidence_artifact_id ?? "synthetic-artifact",
        evidence_artifact_path: row?.evidenceArtifactPath ?? latest?.evidence_artifact_path ?? "fixtures/synthetic.json",
        evidence_sha256: row?.evidencePacketSha256 ?? latest?.evidence_sha256 ?? "a".repeat(64),
        event_number: nextEventNumber,
        decision: input.decision,
        supersedes_id: input.supersedesId,
        recorded_by_clerk_user_id: "user_synthetic_admin",
        recorded_at: new Date().toISOString(),
        reason: input.reason,
        approval_mode: null,
        independent_reviewer_id: null,
        reviewer_decided_at: null,
        reviewer_proof_reference: null,
        reviewer_proof_sha256: null,
        verification_bundle_reference: null,
        verification_bundle_sha256: null,
      };
      return {
        ...prev,
        [scenarioKey]: {
          ...prev[scenarioKey],
          [input.jurisdiction]: [nextEvent, ...existing],
        },
      };
    });
  };

  const handleSimulatedTechnicalApprove = (input: {
    items: ReadonlyArray<{ jurisdiction: string; supersedesId: string }>;
    reason: string;
    verificationBundleReference: string;
    verificationBundleSha256: string;
    verificationBundlePayload: unknown;
  }) => {
    if (scenario.contractStatus !== "available" || !scenario.technicalVerifierReady) {
      return {
        ok: false,
        error: "Technical Founder verification authorization is disabled or migration unavailable.",
      };
    }

    const preflight = handleSimulatedPreflight({
      verificationBundleReference: input.verificationBundleReference,
      verificationBundleSha256: input.verificationBundleSha256,
      verificationBundlePayload: input.verificationBundlePayload,
    });

    for (const item of input.items) {
      const row = readiness.jurisdictions.find((j) => j.jurisdiction === item.jurisdiction);
      const check = preflight.byJurisdiction[item.jurisdiction];
      if (!row || !row.allowedActions.canApproveTechnicalBase || !check?.valid) {
        return {
          ok: false,
          error:
            check?.errorMessage ??
            row?.allowedActions.technicalApproveBaseDisabledReason ??
            `${item.jurisdiction} failed technical verification eligibility checks.`,
        };
      }
    }

    const nowIso = new Date().toISOString();
    setHistoryState((prev) => {
      const updatedScenarioHistory = { ...prev[scenarioKey] };
      input.items.forEach((item, index) => {
        const existing = updatedScenarioHistory[item.jurisdiction] ?? [];
        const latest = existing[0];
        const nextEventNumber = (latest?.event_number ?? 0) + 1;
        const row = readiness.jurisdictions.find((j) => j.jurisdiction === item.jurisdiction);
        const nextEvent: GovernedReviewEventRecord = {
          id: `90000000-0000-4000-8000-${String(Date.now() + index).slice(-12).padStart(12, "0")}`,
          tax_ruleset_id: scenario.detail.id,
          jurisdiction: item.jurisdiction,
          tax_year: scenario.detail.taxYear,
          canonical_ruleset_id: scenario.detail.canonicalRulesetId,
          ruleset_version: scenario.detail.version,
          canonical_sha256: scenario.detail.canonicalSha256,
          evidence_artifact_id: row?.evidenceArtifactId ?? latest?.evidence_artifact_id ?? "synthetic-artifact",
          evidence_artifact_path: row?.evidenceArtifactPath ?? latest?.evidence_artifact_path ?? "fixtures/synthetic.json",
          evidence_sha256: row?.evidencePacketSha256 ?? latest?.evidence_sha256 ?? "a".repeat(64),
          event_number: nextEventNumber,
          decision: "APPROVED",
          supersedes_id: item.supersedesId,
          recorded_by_clerk_user_id: "user_synthetic_admin",
          recorded_at: nowIso,
          reason: input.reason,
          approval_mode: TECHNICAL_APPROVAL_MODE,
          independent_reviewer_id: null,
          reviewer_decided_at: preflight.verifiedAt ?? nowIso,
          reviewer_proof_reference: null,
          reviewer_proof_sha256: null,
          verification_bundle_reference: input.verificationBundleReference,
          verification_bundle_sha256: input.verificationBundleSha256,
        };
        updatedScenarioHistory[item.jurisdiction] = [nextEvent, ...existing];
      });
      return {
        ...prev,
        [scenarioKey]: updatedScenarioHistory,
      };
    });

    return { ok: true, approvedCount: input.items.length };
  };

  const selectScenario = (nextKey: DevPreviewScenarioKey) => {
    setScenarioKey(nextKey);
    setResetToken((token) => token + 1);
  };

  const resetCurrentScenario = () => {
    setHistoryState((prev) => ({
      ...prev,
      [scenarioKey]: { ...scenarios[scenarioKey].initialHistoryByJurisdiction },
    }));
    setResetToken((token) => token + 1);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <header className="rounded-2xl border border-purple-200 bg-purple-50/70 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-purple-800">
              FIN-01-TAX-018B.3C · Isolated DEV-Only Synthetic Preview
            </p>
            <h1 className="mt-1 text-xl font-bold text-slate-950">
              Admin V2 Technical Verification &amp; Publication Readiness Preview
            </h1>
            <p className="mt-1 text-sm text-slate-700">
              Interactive Founder UI acceptance harness. Uses purely synthetic fixtures in browser memory: zero database mutations, zero real approvals, and zero runtime calculator authorization.
            </p>
          </div>
          <button
            type="button"
            onClick={resetCurrentScenario}
            className="rounded-lg border border-purple-300 bg-white px-3 py-1.5 text-xs font-semibold text-purple-900 hover:bg-purple-50"
          >
            Reset Synthetic State
          </button>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {PRIMARY_SCENARIO_ORDER.map((key) => {
            const item = scenarios[key];
            const active = scenarioKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => selectScenario(key)}
                data-testid={`dev-preview-scenario-${key}`}
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-brand-700 bg-white ring-2 ring-brand-200"
                    : "border-slate-200 bg-white/70 hover:bg-white"
                }`}
              >
                <p className="text-xs font-semibold text-slate-950">{item.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{item.description}</p>
              </button>
            );
          })}
        </div>
      </header>

      <AdminTaxRulesV2JurisdictionReviewPanel
        detail={scenario.detail}
        currentVerification={scenario.currentVerification}
        previewMode={{
          readiness,
          historyByJurisdiction: currentHistory,
          resetToken,
          initialPreflight: scenario.initialPreflight ?? null,
          sampleBundleReference: scenario.sampleBundleReference ?? null,
          sampleBundleSha256: scenario.sampleBundleSha256 ?? null,
          sampleBundlePayload: scenario.sampleBundlePayload ?? null,
          onSimulatedPreflight: handleSimulatedPreflight,
          onSimulatedIntake: handleSimulatedIntake,
          onSimulatedTechnicalApprove: handleSimulatedTechnicalApprove,
        }}
      />
    </div>
  );
}
