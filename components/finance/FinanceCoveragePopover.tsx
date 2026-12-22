"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Props = {
  readonly "aria-label": string;
  readonly title: string;
  readonly badgeLabel?: string;
  readonly compact?: boolean;
  readonly children: ReactNode;
};

/** Shared DS 2.0 coverage tooltip, with a viewport-safe compact layout for comparison tables. */
export function FinanceCoveragePopover({ "aria-label": label, title, badgeLabel, compact = false, children }: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0, mobile: false });
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);

  function show() {
    cancelClose();
    if (compact && trigger.current) {
      const rect = trigger.current.getBoundingClientRect();
      const width = Math.min(304, window.innerWidth - 32);
      setPosition({
        left: Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)),
        top: Math.min(rect.bottom + 6, Math.max(16, window.innerHeight - 240)),
        mobile: window.innerWidth <= 580,
      });
    }
    setOpen(true);
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 180);
  }

  const closeAndRestoreFocus = useCallback(() => {
    cancelClose();
    restoreFocus.current = true;
    setOpen(false);
    window.setTimeout(() => trigger.current?.focus(), 0);
  }, [cancelClose]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !popup.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAndRestoreFocus();
    };
    const viewportChanged = (event: Event) => {
      if (compact && !(event.target instanceof Node && popup.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", viewportChanged);
    window.addEventListener("scroll", viewportChanged, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", viewportChanged);
      window.removeEventListener("scroll", viewportChanged, true);
      cancelClose();
    };
  }, [open, compact, cancelClose, closeAndRestoreFocus]);

  const content = open ? (
    <div id={id} ref={popup} role="dialog" aria-label={title}
      onMouseEnter={cancelClose} onMouseLeave={scheduleClose}
      style={compact ? { top: position.mobile ? "auto" : 0, maxHeight: position.mobile ? "calc(100dvh - 2rem)" : `calc(100dvh - ${position.top + 16}px)`, overflowY: "auto", textAlign: "left", fontWeight: 400 } : undefined}>
      <b>{title}</b>
      {children}
      <button type="button" className="finance-fidelity-partial-tax-dismiss" onClick={closeAndRestoreFocus}>Dismiss</button>
    </div>
  ) : null;

  const Root = compact ? "span" : "div";
  return (
    <Root ref={(node) => { root.current = node; }}
      className="finance-fidelity-partial-tax"
      style={compact ? { display: "inline-flex", marginTop: 0, marginLeft: "0.3rem", verticalAlign: "middle" } : undefined}
      onMouseEnter={show} onMouseLeave={scheduleClose}>
      {badgeLabel ? <small>{badgeLabel}</small> : null}
      <button ref={trigger} type="button" aria-label={label}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={id}
        aria-describedby={open ? id : undefined}
        onFocus={() => {
          if (restoreFocus.current) { restoreFocus.current = false; return; }
          show();
        }}
        onBlur={(event) => {
          if (!root.current?.contains(event.relatedTarget) && !popup.current?.contains(event.relatedTarget)) scheduleClose();
        }}
        onClick={show}
        style={compact ? { width: 16, height: 16, padding: 0, border: 0, borderRadius: 0, background: "transparent", flexShrink: 0 } : undefined}>
        {compact ? (
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            <path d="M12 9v4m0 4h.01" />
          </svg>
        ) : "i"}
      </button>
      {compact && content && typeof document !== "undefined"
        ? createPortal(
            <div className="finance-fidelity-partial-tax" style={{ position: "fixed", zIndex: 1100, left: position.left, top: position.top, margin: 0 }}>
              {content}
            </div>, document.body)
        : content}
    </Root>
  );
}
