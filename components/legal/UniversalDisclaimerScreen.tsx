"use client";

import { useClerk } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { TermsOfUseModal } from "@/components/legal/TermsOfUseModal";
import styles from "./UniversalDisclaimerScreen.module.css";
import {
  UNIVERSAL_DISCLAIMER_API_PATH,
  UNIVERSAL_DISCLAIMER_BROADCAST_CHANNEL,
  UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
  UNIVERSAL_DISCLAIMER_DOCUMENT,
  UNIVERSAL_DISCLAIMER_SYNC_STORAGE_KEY,
  UNIVERSAL_DISCLAIMER_VERSION,
  sanitizeDisclaimerNextPath,
} from "@/lib/legal/universalDisclaimer";
import { clearContactStatusCache } from "@/lib/onboarding/contactStatusCache";

type SyncEventPayload = Readonly<{
  type: "ACCEPTED" | "DECLINED";
  sessionId: string;
  version: string;
  timestamp: number;
}>;

export type UniversalDisclaimerScreenProps = Readonly<{
  sessionId: string;
  nextPath?: string;
  migrationPending?: boolean;
  writeFreezeActive?: boolean;
  /** Optional overrides strictly for isolated DEV preview simulation. */
  previewHandlers?: Readonly<{
    versionOverride?: string;
    onAcknowledge: () => Promise<{ ok: true } | { ok: false; error: string }>;
    onDecline: () => Promise<{ ok: true } | { ok: false; error: string }>;
  }>;
}>;

function broadcastTabSync(payload: SyncEventPayload): void {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(UNIVERSAL_DISCLAIMER_BROADCAST_CHANNEL);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // Ignore BroadcastChannel errors in restricted browsers.
  }

  try {
    window.localStorage.setItem(UNIVERSAL_DISCLAIMER_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function UniversalDisclaimerScreen({
  sessionId,
  nextPath,
  migrationPending = false,
  writeFreezeActive = false,
  previewHandlers,
}: UniversalDisclaimerScreenProps) {
  const { signOut, loaded: clerkLoaded } = useClerk();
  const [busyAction, setBusyAction] = useState<"acknowledge" | "decline" | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const acknowledgeBtnRef = useRef<HTMLButtonElement>(null);
  const termsTriggerRef = useRef<HTMLButtonElement>(null);
  const submittingRef = useRef(false);
  const handleCloseTermsModal = useCallback(() => setTermsModalOpen(false), []);

  const safeNext = sanitizeDisclaimerNextPath(nextPath);
  const activeVersion = previewHandlers?.versionOverride ?? UNIVERSAL_DISCLAIMER_VERSION;

  useEffect(() => {
    acknowledgeBtnRef.current?.focus();
  }, []);

  // Multi-tab consistency: if another tab accepts or declines this exact session,
  // synchronize immediately without requiring a redundant prompt or allowing drift.
  useEffect(() => {
    if (previewHandlers) return;

    const handleSync = (payload: SyncEventPayload | null) => {
      if (!payload || payload.sessionId !== sessionId) return;
      if (payload.type === "ACCEPTED" && payload.version === activeVersion) {
        window.location.assign(safeNext);
      } else if (payload.type === "DECLINED") {
        clearContactStatusCache();
        window.location.replace("/");
      }
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(UNIVERSAL_DISCLAIMER_BROADCAST_CHANNEL);
      channel.onmessage = (event: MessageEvent<SyncEventPayload>) => {
        handleSync(event.data ?? null);
      };
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== UNIVERSAL_DISCLAIMER_SYNC_STORAGE_KEY || !event.newValue) return;
      try {
        handleSync(JSON.parse(event.newValue) as SyncEventPayload);
      } catch {
        // Ignore malformed cross-tab payloads.
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      channel?.close();
      window.removeEventListener("storage", handleStorage);
    };
  }, [activeVersion, previewHandlers, safeNext, sessionId]);

  const handleAcknowledge = async () => {
    if (submittingRef.current || busyAction) return;
    submittingRef.current = true;
    setBusyAction("acknowledge");
    setErrorMessage(null);

    let navigating = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15_000);

    try {
      if (previewHandlers) {
        const result = await previewHandlers.onAcknowledge();
        if (!result.ok) {
          setErrorMessage(result.error);
        }
        return;
      }

      const response = await fetch(UNIVERSAL_DISCLAIMER_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({
          acknowledged: true,
          version: UNIVERSAL_DISCLAIMER_VERSION,
          contentSha256: UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
        }),
      });

      const body = (await response.json().catch(() => ({}))) as {
        accepted?: boolean;
        error?: string;
      };

      if (!response.ok || body.accepted !== true) {
        setErrorMessage(
          body.error ??
            "Unable to record your disclaimer acknowledgement. Protected access remains blocked until acknowledgement succeeds.",
        );
        return;
      }

      broadcastTabSync({
        type: "ACCEPTED",
        sessionId,
        version: UNIVERSAL_DISCLAIMER_VERSION,
        timestamp: Date.now(),
      });

      navigating = true;
      window.location.replace(safeNext);
    } catch (error: unknown) {
      const timedOut = error instanceof DOMException && error.name === "AbortError";
      setErrorMessage(
        timedOut
          ? "The acknowledgement request timed out. Protected access remains blocked. Please try again or decline and log out."
          : "A network error occurred while processing your acknowledgement. Protected access remains blocked. Please try again or decline and log out.",
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (!navigating) {
        submittingRef.current = false;
        setBusyAction(null);
      }
    }
  };

  const handleDecline = async () => {
    if (submittingRef.current || busyAction) return;
    submittingRef.current = true;
    setBusyAction("decline");
    setErrorMessage(null);

    let navigating = false;

    try {
      if (previewHandlers) {
        const result = await previewHandlers.onDecline();
        if (!result.ok) {
          setErrorMessage(result.error);
        }
        return;
      }

      if (!clerkLoaded) {
        setErrorMessage(
          "Authentication client is still initializing. Please wait a moment and click Decline & Logout again.",
        );
        return;
      }

      // IMMIFIN-LEGAL-001J: Reuse Clerk's standard single-call logout mechanism
      // (`signOut({ redirectUrl: "/" })`), matching normal IMMIFIN logout. Clerk
      // terminates the active session on its backend, clears browser session cookies,
      // and redirects to `/`.
      await signOut({ redirectUrl: "/" });

      navigating = true;
      clearContactStatusCache();
      broadcastTabSync({
        type: "DECLINED",
        sessionId,
        version: activeVersion,
        timestamp: Date.now(),
      });
    } catch {
      setErrorMessage(
        "Unable to complete logout. Protected access remains blocked. Please retry Decline & Logout or close your browser.",
      );
    } finally {
      if (!navigating) {
        submittingRef.current = false;
        setBusyAction(null);
      }
    }
  };

  const acknowledgeDisabled =
    busyAction !== null || (!previewHandlers && (writeFreezeActive || migrationPending));

  return (
    <div className={styles.page}>
      <section
        className={styles.card}
        role="region"
        aria-labelledby="universal-disclaimer-title"
        aria-describedby="universal-disclaimer-intro"
      >
        <header className={styles.header}>
          <div className={styles.brandGroup}>
            <span className={styles.brandMark}>IMMIFIN</span>
            <h1 id="universal-disclaimer-title" className={styles.title}>
              {UNIVERSAL_DISCLAIMER_DOCUMENT.title}
            </h1>
          </div>
          <span className={styles.versionBadge} aria-label={`Disclaimer version ${activeVersion}`}>
            Version {activeVersion}
          </span>
        </header>

        <div className={styles.body}>
          <p id="universal-disclaimer-intro" className={styles.intro}>
            Before accessing protected IMMIFIN tools and account features in this session, please
            review and acknowledge the platform disclaimers below.
          </p>

          <div className={styles.sectionsGrid}>
            {UNIVERSAL_DISCLAIMER_DOCUMENT.sections.map((section) => (
              <section key={section.id} className={styles.section} aria-labelledby={section.id}>
                <h2 id={section.id} className={styles.sectionHeading}>
                  {section.heading}
                </h2>
                <p className={styles.sectionBody}>{section.body}</p>
              </section>
            ))}
          </div>

          <section
            className={styles.liabilitySection}
            aria-labelledby="universal-disclaimer-liability"
          >
            <h2 id="universal-disclaimer-liability" className={styles.liabilityHeading}>
              {UNIVERSAL_DISCLAIMER_DOCUMENT.limitationOfLiability.heading}
            </h2>
            <p className={styles.liabilityBody}>
              {UNIVERSAL_DISCLAIMER_DOCUMENT.limitationOfLiability.body}
            </p>
          </section>

          <p className={styles.termsAcknowledgement}>
            {(() => {
              const { text } = UNIVERSAL_DISCLAIMER_DOCUMENT.termsAcknowledgement;
              const label = "Terms of Use";
              const idx = text.indexOf(label);
              if (idx === -1) return text;
              return (
                <>
                  {text.slice(0, idx)}
                  <button
                    ref={termsTriggerRef}
                    type="button"
                    className={styles.termsLink}
                    onClick={() => setTermsModalOpen(true)}
                    aria-haspopup="dialog"
                    aria-expanded={termsModalOpen}
                  >
                    {label}
                  </button>
                  {text.slice(idx + label.length)}
                </>
              );
            })()}
          </p>

          {!previewHandlers && migrationPending ? (
            <div className={`${styles.notice} ${styles.noticeWarning}`} role="status">
              Development notice: Database migration 034 (<code>legal_session_acceptances</code>)
              is authored and awaiting Founder authorization before applying to DEV. Use{" "}
              <code>/dev/universal-disclaimer-preview</code> for interactive acceptance testing.
            </div>
          ) : null}

          {!previewHandlers && writeFreezeActive ? (
            <div className={`${styles.notice} ${styles.noticeWarning}`} role="status">
              IMMIFIN is currently in scheduled maintenance mode. Acknowledgements cannot be saved
              until maintenance ends.
            </div>
          ) : null}

          {errorMessage ? (
            <div
              className={`${styles.notice} ${styles.noticeError}`}
              role="alert"
              aria-live="assertive"
            >
              {errorMessage}
            </div>
          ) : null}
        </div>

        <footer className={styles.actions}>
          <button
            type="button"
            className={styles.declineButton}
            onClick={handleDecline}
            disabled={busyAction !== null}
          >
            {busyAction === "decline" ? "Logging out..." : "Decline & Logout"}
          </button>
          <button
            ref={acknowledgeBtnRef}
            type="button"
            className={styles.acknowledgeButton}
            onClick={handleAcknowledge}
            disabled={acknowledgeDisabled}
            aria-busy={busyAction === "acknowledge"}
          >
            {busyAction === "acknowledge" ? (
              <span className={styles.spinner} aria-hidden="true" />
            ) : null}
            <span>Accept &amp; Continue</span>
          </button>
        </footer>
      </section>
      <TermsOfUseModal
        open={termsModalOpen}
        onClose={handleCloseTermsModal}
        returnFocusRef={termsTriggerRef}
      />
    </div>
  );
}
