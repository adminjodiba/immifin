"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./FinanceDisclaimerGate.module.css";
import {
  FINANCE_DISCLAIMER_CANONICAL_SHA256,
  FINANCE_DISCLAIMER_DOCUMENT,
  FINANCE_DISCLAIMER_STORAGE_KEY,
  FINANCE_DISCLAIMER_VERSION,
  isFinanceDisclaimerActive,
  resolveFinanceDisclaimerGateState,
  type FinanceDisclaimerAcceptanceRecord,
  type FinanceDisclaimerGateState,
  type FinanceSurfaceKind,
} from "@/lib/finance/legal/financeDisclaimer";

type Props = Readonly<{
  surface: FinanceSurfaceKind;
}>;

type ServerDisclaimerResponse = {
  gate?: FinanceDisclaimerGateState;
  migrationPending?: boolean;
  error?: unknown;
};

function readStoredPublicAcceptance(): FinanceDisclaimerAcceptanceRecord | null {
  try {
    const raw = window.localStorage.getItem(FINANCE_DISCLAIMER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FinanceDisclaimerAcceptanceRecord> | null;
    if (
      parsed &&
      typeof parsed.version === "string" &&
      typeof parsed.contentSha256 === "string" &&
      typeof parsed.acceptedAtIso === "string"
    ) {
      return {
        version: parsed.version,
        contentSha256: parsed.contentSha256,
        acceptedAtIso: parsed.acceptedAtIso,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * FIN-01-LEGAL-001 — Versioned Finance Disclaimer & Terms of Use Gate.
 *
 * Preserves full SSR HTML crawlability on public calculator routes (renders
 * null on the server) and approved Calculator #1 visual design (renders null
 * once current version + SHA-256 acceptance is confirmed).
 */
export function FinanceDisclaimerGate({ surface }: Props) {
  const disclaimerActive = isFinanceDisclaimerActive();
  const [gateState, setGateState] = useState<FinanceDisclaimerGateState | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [checked, setChecked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const checkboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!disclaimerActive) return;
    if (surface === "public_calculator") {
      const stored = readStoredPublicAcceptance();
      setGateState(
        resolveFinanceDisclaimerGateState({
          surface: "public_calculator",
          acceptance: stored,
        }),
      );
      return;
    }

    let active = true;
    void fetch("/api/finance/legal/disclaimer", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          if (response.status === 401) {
            if (active) {
              setGateState(
                resolveFinanceDisclaimerGateState({
                  surface: "public_calculator",
                  acceptance: readStoredPublicAcceptance(),
                }),
              );
            }
            return;
          }
          throw new Error("Unable to verify Finance disclaimer acceptance status.");
        }
        const data = (await response.json()) as ServerDisclaimerResponse;
        if (!active) return;
        setMigrationPending(Boolean(data.migrationPending));
        setGateState(
          data.gate ??
            resolveFinanceDisclaimerGateState({
              surface: "authenticated_finance",
              acceptance: null,
            }),
        );
      })
      .catch(() => {
        if (!active) return;
        setGateState(
          resolveFinanceDisclaimerGateState({
            surface: "authenticated_finance",
            acceptance: null,
          }),
        );
      });
    return () => {
      active = false;
    };
  }, [disclaimerActive, surface]);

  const isOpen = disclaimerActive && gateState?.status === "REQUIRED";

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    checkboxRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  async function handleAccept() {
    if (!checked || !gateState || gateState.status !== "REQUIRED") return;
    setErrorMessage(null);

    if (gateState.surface === "public_calculator") {
      const record: FinanceDisclaimerAcceptanceRecord = {
        version: FINANCE_DISCLAIMER_VERSION,
        contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
        acceptedAtIso: new Date().toISOString(),
      };
      try {
        window.localStorage.setItem(FINANCE_DISCLAIMER_STORAGE_KEY, JSON.stringify(record));
      } catch {
        // Private browsing or blocked storage still permits current session continuation.
      }
      setGateState({
        status: "ACCEPTED",
        version: record.version,
        contentSha256: record.contentSha256,
      });
      return;
    }

    if (gateState.writeFreezeBlocked) {
      setErrorMessage(
        "IMMIFIN is currently in read-only maintenance mode. Acceptance cannot be recorded until maintenance concludes.",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/finance/legal/disclaimer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accepted: true,
          version: FINANCE_DISCLAIMER_VERSION,
          contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
        }),
      });
      const data = (await response.json().catch(() => null)) as ServerDisclaimerResponse | null;
      if (!response.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Unable to record Finance disclaimer acceptance.",
        );
      }
      setGateState(
        data?.gate ?? {
          status: "ACCEPTED",
          version: FINANCE_DISCLAIMER_VERSION,
          contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
        },
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to record Finance disclaimer acceptance.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isOpen || typeof document === "undefined") return null;

  const isBlockedByMaintenance = gateState.writeFreezeBlocked || migrationPending;

  return createPortal(
    <div className={styles.overlay} role="presentation">
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="finance-disclaimer-title"
        aria-describedby="finance-disclaimer-summary"
      >
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>IMMIFIN Finance Legal Notice</p>
            <h2 id="finance-disclaimer-title" className={styles.title}>
              {FINANCE_DISCLAIMER_DOCUMENT.title}
            </h2>
          </div>
          <span className={styles.versionBadge}>{FINANCE_DISCLAIMER_DOCUMENT.version}</span>
        </header>

        <p id="finance-disclaimer-summary" className={styles.summary}>
          {FINANCE_DISCLAIMER_DOCUMENT.summary}
        </p>

        <ul className={styles.clauses}>
          {FINANCE_DISCLAIMER_DOCUMENT.clauses.map((clause) => (
            <li key={clause.id} className={styles.clause}>
              <h3>{clause.heading}</h3>
              <p>{clause.body}</p>
            </li>
          ))}
        </ul>

        {gateState.writeFreezeBlocked ? (
          <p className={styles.notice} role="status">
            IMMIFIN is currently in read-only maintenance mode. Acceptance cannot be saved right now;
            please return shortly to accept and continue into Finance.
          </p>
        ) : migrationPending ? (
          <p className={styles.notice} role="status">
            Authenticated legal acceptance persistence is awaiting database migration approval in this
            environment.
          </p>
        ) : null}

        <label className={styles.checkboxRow}>
          <input
            ref={checkboxRef}
            type="checkbox"
            checked={checked}
            disabled={isSubmitting || isBlockedByMaintenance}
            onChange={(event) => {
              setChecked(event.target.checked);
              setErrorMessage(null);
            }}
          />
          <span>
            I have read and understand these Finance estimation disclosures and agree to the{" "}
            <Link
              href={FINANCE_DISCLAIMER_DOCUMENT.termsPath}
              className={styles.termsLink}
              target="_blank"
              rel="noopener noreferrer"
            >
              IMMIFIN Terms of Use
            </Link>
            .
          </span>
        </label>

        {errorMessage ? (
          <p className={styles.error} role="alert">
            {errorMessage}
          </p>
        ) : null}

        <div className={styles.actions}>
          <Link href="/" className={styles.returnLink}>
            Return to Home
          </Link>
          <button
            type="button"
            className={styles.acceptButton}
            disabled={!checked || isSubmitting || isBlockedByMaintenance}
            onClick={() => void handleAccept()}
          >
            {isSubmitting ? "Recording acceptance…" : "Accept & Continue"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
