"use client";

import { useCallback, useRef, useState } from "react";
import { TermsOfUseModal } from "@/components/legal/TermsOfUseModal";

type TermsOfUseModalTriggerProps = {
  label?: string;
  className?: string;
};

/**
 * IMMIFIN-LEGAL-002B — Minimal client trigger that launches the shared
 * read-only `TermsOfUseModal` in-page without converting surrounding Server
 * Components into Client Components.
 */
export function TermsOfUseModalTrigger({
  label = "Terms of Use",
  className,
}: TermsOfUseModalTriggerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const handleClose = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {label}
      </button>
      <TermsOfUseModal
        open={open}
        onClose={handleClose}
        returnFocusRef={triggerRef}
      />
    </>
  );
}
