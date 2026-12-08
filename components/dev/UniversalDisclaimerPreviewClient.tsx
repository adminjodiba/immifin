"use client";

import { useState } from "react";
import { UniversalDisclaimerScreen } from "@/components/legal/UniversalDisclaimerScreen";
import {
  UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
  UNIVERSAL_DISCLAIMER_VERSION,
} from "@/lib/legal/universalDisclaimer";

type PreviewScenario =
  | "new_session"
  | "version_change"
  | "persistence_failure"
  | "logout_failure";

type SimulatedRecord = Readonly<{
  sessionId: string;
  version: string;
  contentSha256: string;
  acceptedAtIso: string;
}>;

export function UniversalDisclaimerPreviewClient() {
  const [scenario, setScenario] = useState<PreviewScenario>("new_session");
  const [sessionCounter, setSessionCounter] = useState(1);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Awaiting acknowledgement for synthetic session sess_dev_preview_1.",
  );
  const [protectedGranted, setProtectedGranted] = useState(false);
  const [loggedOut, setLoggedOut] = useState(false);
  const [history, setHistory] = useState<readonly SimulatedRecord[]>([]);

  const sessionId = `sess_dev_preview_${sessionCounter}`;
  const activeVersion = scenario === "version_change" ? "V1.2" : UNIVERSAL_DISCLAIMER_VERSION;

  const resetForScenario = (nextScenario: PreviewScenario) => {
    setScenario(nextScenario);
    setProtectedGranted(false);
    setLoggedOut(false);
    setStatusMessage(`Scenario switched to "${nextScenario}" for session ${sessionId}.`);
  };

  const startNewLoginSession = () => {
    const nextCount = sessionCounter + 1;
    setSessionCounter(nextCount);
    setProtectedGranted(false);
    setLoggedOut(false);
    setStatusMessage(
      `Simulated new Clerk login session sess_dev_preview_${nextCount}. Fresh acknowledgement required.`,
    );
  };

  return (
    <div style={{ background: "#f1f5f9", minHeight: "100vh", paddingBottom: "2rem" }}>
      <div
        style={{
          maxWidth: "54rem",
          margin: "0 auto",
          padding: "1rem 1rem 0.5rem",
        }}
      >
        <div
          style={{
            background: "#0f172a",
            color: "#f8fafc",
            borderRadius: "0.75rem",
            padding: "1rem 1.25rem",
            marginBottom: "1rem",
          }}
        >
          <div style={{ fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.1em", color: "#38bdf8" }}>
            DEV-ONLY ISOLATED PREVIEW · ZERO DATABASE WRITES
          </div>
          <h2 style={{ margin: "0.25rem 0 0.5rem", fontSize: "1.05rem", fontWeight: 700 }}>
            IMMIFIN-LEGAL-001 — Universal Disclaimer Session Acknowledgement Preview
          </h2>
          <p style={{ margin: "0 0 0.75rem", fontSize: "0.82rem", color: "#cbd5e1" }}>
            Test all Founder acceptance scenarios locally while migration 034 awaits authorization.
            Active session: <code>{sessionId}</code> · Active version: <code>{activeVersion}</code>
          </p>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.75rem" }}>
            {(
              [
                ["new_session", "1. New Login Session (V1.1)"],
                ["version_change", "2. Version Bump (V1.2)"],
                ["persistence_failure", "3. Persistence Failure"],
                ["logout_failure", "4. Logout Failure"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => resetForScenario(key)}
                style={{
                  padding: "0.4rem 0.75rem",
                  borderRadius: "0.45rem",
                  border: scenario === key ? "1px solid #38bdf8" : "1px solid #475569",
                  background: scenario === key ? "#0284c7" : "#1e293b",
                  color: "#ffffff",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={startNewLoginSession}
              style={{
                padding: "0.4rem 0.75rem",
                borderRadius: "0.45rem",
                border: "1px solid #10b981",
                background: "#065f46",
                color: "#ffffff",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Simulate New Login Session
            </button>
          </div>

          <div
            style={{
              fontSize: "0.8rem",
              padding: "0.55rem 0.75rem",
              borderRadius: "0.45rem",
              background: "#1e293b",
              color: "#e2e8f0",
            }}
          >
            <strong>Preview state:</strong> {statusMessage}
          </div>
        </div>

        {protectedGranted ? (
          <div
            style={{
              background: "#ecfdf5",
              border: "1px solid #10b981",
              borderRadius: "0.75rem",
              padding: "1.25rem",
              marginBottom: "1rem",
            }}
          >
            <h3 style={{ margin: "0 0 0.4rem", color: "#065f46", fontSize: "1rem" }}>
              Protected Access Granted (Session {sessionId})
            </h3>
            <p style={{ margin: "0 0 0.75rem", fontSize: "0.85rem", color: "#047857" }}>
              Acknowledgement persisted for version <strong>{activeVersion}</strong>. Page refreshes
              and navigation within this session will not repeat the disclaimer.
            </p>
            <button
              type="button"
              onClick={startNewLoginSession}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "0.45rem",
                border: "1px solid #047857",
                background: "#047857",
                color: "#fff",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Simulate Logout &amp; New Login Session
            </button>
          </div>
        ) : loggedOut ? (
          <div
            style={{
              background: "#eff6ff",
              border: "1px solid #3b82f6",
              borderRadius: "0.75rem",
              padding: "1.25rem",
              marginBottom: "1rem",
            }}
          >
            <h3 style={{ margin: "0 0 0.4rem", color: "#1d4ed8", fontSize: "1rem" }}>
              Session Terminated — Redirected to Public Landing Page (/)
            </h3>
            <p style={{ margin: "0 0 0.75rem", fontSize: "0.85rem", color: "#1e40af" }}>
              Decline &amp; Logout immediately ended session <code>{sessionId}</code> with no extra
              confirmation dialog.
            </p>
            <button
              type="button"
              onClick={startNewLoginSession}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "0.45rem",
                border: "1px solid #1d4ed8",
                background: "#1d4ed8",
                color: "#fff",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Simulate Next Login Session
            </button>
          </div>
        ) : (
          <UniversalDisclaimerScreen
            sessionId={sessionId}
            previewHandlers={{
              versionOverride: activeVersion,
              onAcknowledge: async () => {
                if (scenario === "persistence_failure") {
                  setStatusMessage("Simulated DB persistence error — protected access stays BLOCKED.");
                  return {
                    ok: false,
                    error:
                      "Simulated persistence failure (HTTP 503). Protected access remains blocked until acknowledgement is saved.",
                  };
                }
                const record: SimulatedRecord = {
                  sessionId,
                  version: activeVersion,
                  contentSha256: UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
                  acceptedAtIso: new Date().toISOString(),
                };
                setHistory((prev) => [record, ...prev]);
                setProtectedGranted(true);
                setStatusMessage(
                  `Persisted immutable acceptance record for ${sessionId} (${activeVersion}).`,
                );
                return { ok: true };
              },
              onDecline: async () => {
                if (scenario === "logout_failure") {
                  setStatusMessage("Simulated Clerk logout failure — protected access stays BLOCKED.");
                  return {
                    ok: false,
                    error:
                      "Unable to complete logout. Protected access remains blocked. Please retry Decline & Logout.",
                  };
                }
                setLoggedOut(true);
                setStatusMessage(`Immediately terminated ${sessionId} and redirected to /.`);
                return { ok: true };
              },
            }}
          />
        )}

        {history.length > 0 ? (
          <div
            style={{
              background: "#ffffff",
              border: "1px solid #cbd5e1",
              borderRadius: "0.75rem",
              padding: "1rem 1.25rem",
              marginTop: "1rem",
            }}
          >
            <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", color: "#0f2447" }}>
              Simulated Append-Only Session Audit History ({history.length})
            </h3>
            <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.78rem", color: "#334155" }}>
              {history.map((item, idx) => (
                <li key={`${item.sessionId}-${item.version}-${idx}`}>
                  <code>{item.sessionId}</code> · <strong>{item.version}</strong> ·{" "}
                  <code>{item.contentSha256.slice(0, 12)}…</code> · {item.acceptedAtIso}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
