import Link from "next/link";
import { FinanceSidebar } from "@/components/finance/FinanceSidebar";
import { StateLocalTaxCalculator } from "@/components/finance/StateLocalTaxCalculator";
import { TermsOfUseModalTrigger } from "@/components/legal/TermsOfUseModalTrigger";
import { requireUser } from "@/lib/auth/requireUser";
import { isSupportedFinanceStateCode } from "@/lib/geo/financeGeography";
import { createMetadata } from "@/lib/metadata";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";
import type { StateLocalTaxAudienceTier } from "@/lib/finance/stateLocalTax/types";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";

export const dynamic = "force-dynamic";

export const metadata = createMetadata({
  title: "State & Local Tax",
  description:
    "Analyze state and local income, sales, and county effective property taxes with two-location comparisons in IMMIFIN Finance.",
  path: "/finance/state-local-tax",
});

function extractProfileState(preferences: Record<string, unknown> | undefined | null): StateOrDistrictCode | "" {
  if (!preferences || typeof preferences !== "object") return "";
  for (const key of ["residenceState", "stateCode", "state", "homeState"]) {
    const val = preferences[key];
    if (typeof val === "string" && isSupportedFinanceStateCode(val)) {
      return val.trim().toUpperCase() as StateOrDistrictCode;
    }
  }
  return "";
}

export default async function FinanceStateLocalTaxPage() {
  let tier: StateLocalTaxAudienceTier = "free";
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
            <strong>State &amp; Local Tax</strong>
          </nav>
          <StateLocalTaxCalculator
            surface="workspace"
            initialTier={tier}
            initialStateCode={initialStateCode}
          />
          <aside
            aria-label="Legal disclosures"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600"
          >
            <p>
              Educational annual tax liability estimates only — not employer withholding or tax advice. Unavailable components are excluded rather than treated as $0.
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
