"use client";

import { useMemo, useState } from "react";
import { AdminTaxRulesV2JurisdictionReviewPanel } from "@/components/admin/AdminTaxRulesV2JurisdictionReviewPanel";
import {
  evaluatePreviewScenarioReadiness,
  type DevPreviewScenarioBundle,
  type DevPreviewScenarioKey,
  type GovernedReviewEventRecord,
} from "@/lib/finance/taxRules/adminV2JurisdictionReadiness";

export function DevAdminV2JurisdictionPreviewClient({
  scenarios,
}: Readonly<{
  scenarios: Readonly<Record<DevPreviewScenarioKey, DevPreviewScenarioBundle>>;
}>) {
  const [scenarioKey, setScenarioKey] = useState<DevPreviewScenarioKey>("governed_blocked");
  const [resetToken, setResetToken] = useState(0);
  const scenario = scenarios[scenarioKey];

  const [historyState, setHistoryState] = useState<
    Record<DevPreviewScenarioKey, Record<string, readonly GovernedReviewEventRecord[]>>
  >(() => ({
    governed_blocked: { ...scenarios.governed_blocked.initialHistoryByJurisdiction },
    migrations_unavailable: { ...scenarios.migrations_unavailable.initialHistoryByJurisdiction },
    synthetic_partial_ready: { ...scenarios.synthetic_partial_ready.initialHistoryByJurisdiction },
  }));

  const currentHistory = historyState[scenarioKey];
  const readiness = useMemo(
    () => evaluatePreviewScenarioReadiness(scenario, currentHistory),
    [currentHistory, scenario],
  );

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
        independent_reviewer_id: null,
        reviewer_decided_at: null,
        reviewer_proof_reference: null,
        reviewer_proof_sha256: null,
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
              FIN-01-TAX-018B.2D · Isolated DEV-Only Synthetic Preview
            </p>
            <h1 className="mt-1 text-xl font-bold text-slate-950">
              Admin V2 Jurisdiction Review &amp; Publication Readiness Preview
            </h1>
            <p className="mt-1 text-sm text-slate-700">
              Interactive Founder UI acceptance harness. Uses purely synthetic fixtures in browser memory: zero database mutations, zero real reviewer approvals, and zero runtime calculator authorization.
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

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {(Object.keys(scenarios) as DevPreviewScenarioKey[]).map((key) => {
            const item = scenarios[key];
            const active = scenarioKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => selectScenario(key)}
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
          onSimulatedIntake: handleSimulatedIntake,
        }}
      />
    </div>
  );
}
