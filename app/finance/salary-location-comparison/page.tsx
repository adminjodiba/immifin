import Link from "next/link";
import { FinanceSidebar } from "@/components/finance/FinanceSidebar";
import { SalaryLocationComparisonCalculator } from "@/components/finance/SalaryLocationComparisonCalculator";
import { TermsOfUseModalTrigger } from "@/components/legal/TermsOfUseModalTrigger";
import { requireUser } from "@/lib/auth/requireUser";
import { isSupportedFinanceStateCode } from "@/lib/geo/financeGeography";
import { createMetadata } from "@/lib/metadata";
import type { SalaryLocationAudienceTier } from "@/lib/finance/salaryLocation/types";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { isIntelligenceExecutionEnabled } from "@/lib/intelligence/api/intelligence-execution-gate";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const dynamic = "force-dynamic";

export const metadata = createMetadata({
  title: "Salary & Location Comparison",
  description:
    "Compare household W-2 salaries, taxes, housing modes, living costs, and estimated savings side-by-side across two U.S. locations in IMMIFIN Finance.",
  path: "/finance/salary-location-comparison",
});

function extractProfileState(
  preferences: Record<string, unknown> | undefined | null,
): StateOrDistrictCode | "" {
  if (!preferences || typeof preferences !== "object") return "";
  for (const key of ["residenceState", "stateCode", "state", "homeState"]) {
    const val = preferences[key];
    if (typeof val === "string" && isSupportedFinanceStateCode(val)) {
      return val.trim().toUpperCase() as StateOrDistrictCode;
    }
  }
  return "";
}

export default async function FinanceSalaryLocationComparisonPage() {
  let tier: SalaryLocationAudienceTier = "free";
  let initialStateCode: StateOrDistrictCode | "" = "";

  try {
    const profileWithRelations = await requireUser();
    const { profile, subscription, immigrationProfile } = profileWithRelations;
    const resolved = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });
    tier = resolved.tier;
    initialStateCode = extractProfileState(immigrationProfile?.preferences);
  } catch {
    tier = "free";
    initialStateCode = "";
  }

  return (
    <div className="ds2-finance-page">
      <div className="ds2-finance-shell ds2-finance-calculator-shell">
        <FinanceSidebar />
        <main className="ds2-finance-calculator-page">
          <nav className="finance-calc-breadcrumb" aria-label="Breadcrumb">
            <span>Finance</span>
            <span aria-hidden="true">›</span>
            <span>Income &amp; Taxes</span>
            <span aria-hidden="true">›</span>
            <strong>Salary &amp; Location Comparison</strong>
          </nav>
          <SalaryLocationComparisonCalculator
            surface="workspace"
            initialTier={tier}
            initialStateA={initialStateCode || "TX"}
            intelligenceEnabled={isIntelligenceExecutionEnabled()}
          />
          <aside
            aria-label="Legal disclosures"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600"
          >
            <p>
              Educational household financial estimates only — not tax, legal, or financial advice.
              Unavailable tax or living-cost components are excluded rather than treated as $0.
            </p>
            <div className="flex shrink-0 items-center gap-3 whitespace-nowrap">
              <Link
                href="/disclaimer"
                className="font-semibold text-sky-700 underline underline-offset-2 hover:text-sky-900"
              >
                Platform Disclaimer
              </Link>
              <TermsOfUseModalTrigger
                label="Terms of Use"
                className="font-semibold text-sky-700 underline underline-offset-2 hover:text-sky-900"
              />
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
}
