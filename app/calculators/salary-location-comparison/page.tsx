import Link from "next/link";
import { Ds2PublicPageShell } from "@/components/ds2/Ds2PublicPageShell";
import { SalaryLocationComparisonCalculator } from "@/components/finance/SalaryLocationComparisonCalculator";
import { TermsOfUseModalTrigger } from "@/components/legal/TermsOfUseModalTrigger";
import { createMetadata } from "@/lib/metadata";

export const metadata = createMetadata({
  title: "Salary & Location Comparison Calculator",
  description:
    "Compare two U.S. salaries and locations with BEA cost-of-living adjustments, taxes, housing costs, and household savings.",
  path: "/calculators/salary-location-comparison",
});

export default function SalaryLocationComparisonPublicPage() {
  return (
    <Ds2PublicPageShell
      eyebrow="Finance calculator"
      title="Salary & Location Comparison"
      description="Compare two job offers or relocation options side by side to see how salaries, cost of living, taxes, and household expenses change what you keep."
    >
      <SalaryLocationComparisonCalculator surface="visitor" initialTier="public" initialStateA="TX" />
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
    </Ds2PublicPageShell>
  );
}
