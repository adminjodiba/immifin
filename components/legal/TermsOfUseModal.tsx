"use client";

import { useEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { TermsOfServiceContent } from "@/components/legal/TermsOfServiceContent";
import { TERMS_OF_SERVICE_DOCUMENT } from "@/lib/legal/termsOfService";
import styles from "./TermsOfUseModal.module.css";

type TermsOfUseModalProps = {
  open: boolean;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

/**
 * IMMIFIN-LEGAL-002A — Read-only in-page Terms of Service modal launched from
 * Universal Disclaimer V1.2. Opening or closing this modal never records
 * disclaimer acceptance or alters pending disclaimer state.
 */
export function TermsOfUseModal({ open, onClose, returnFocusRef }: TermsOfUseModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeIconRef = useRef<HTMLButtonElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open || typeof document === "undefined") {
      return;
    }

    const explicitReturnTarget = returnFocusRef?.current ?? null;
    previousActiveElementRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.requestAnimationFrame(() => {
      closeIconRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const container = dialogRef.current;
      if (!container) {
        return;
      }

      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null);

      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.overflow = previousOverflow;

      const targetToFocus = explicitReturnTarget ?? previousActiveElementRef.current;
      if (targetToFocus && typeof targetToFocus.focus === "function") {
        targetToFocus.focus({ preventScroll: true });
      }
    };
  }, [open, onClose, returnFocusRef]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-of-use-modal-title"
        aria-describedby="terms-of-use-modal-updated"
      >
        <header className={styles.header}>
          <div className={styles.headerMeta}>
            <h2 id="terms-of-use-modal-title" className={styles.title}>
              {TERMS_OF_SERVICE_DOCUMENT.title}
            </h2>
            <p id="terms-of-use-modal-updated" className={styles.updated}>
              {TERMS_OF_SERVICE_DOCUMENT.lastUpdatedLabel}
            </p>
          </div>
          <button
            ref={closeIconRef}
            type="button"
            className={styles.closeIconButton}
            onClick={onClose}
            aria-label="Close Terms of Service"
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </header>

        <div className={styles.body} tabIndex={0} aria-label="Terms of Service content">
          <TermsOfServiceContent className={styles.prose} headingLevel="h3" />
        </div>

        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
          >
            Close
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
