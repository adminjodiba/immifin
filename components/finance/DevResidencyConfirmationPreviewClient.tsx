"use client";

import { useState } from "react";
import { FinanceTakeHomePaySavingsCalculator } from "@/components/finance/TakeHomePaySavingsCalculator";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";

export function DevResidencyConfirmationPreviewClient({
  syntheticRuleset,
}: Readonly<{
  syntheticRuleset: TakeHomeTaxRuleset;
}>) {
  const [surface, setSurface] = useState<"member" | "visitor">("member");

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <div
        className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"
        role="status"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold">
              DEV-ONLY Synthetic Residency Preview (FIN-01-TAX-018C.2B)
            </p>
            <p className="mt-1 text-amber-900">
              In-memory preview marking <strong>Arizona (AZ)</strong> and{" "}
              <strong>North Carolina (NC)</strong> as authorized taxing states solely to test the
              shared Yes/No residency control, contextual prompt, and state-change reset. Does not
              modify DEV database authorization, published ruleset 2026.4, or live calculation
              permissions.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSurface("visitor")}
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                surface === "visitor"
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-slate-300 bg-white text-slate-700"
              }`}
            >
              Free / Visitor Layout
            </button>
            <button
              type="button"
              onClick={() => setSurface("member")}
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                surface === "member"
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-slate-300 bg-white text-slate-700"
              }`}
            >
              Authenticated Member Layout
            </button>
          </div>
        </div>
      </div>

      <FinanceTakeHomePaySavingsCalculator
        surface={surface}
        governedRuleset={syntheticRuleset}
      />
    </div>
  );
}
