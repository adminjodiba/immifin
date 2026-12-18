import Link from "next/link";
import { Ds2PublicPageShell } from "@/components/ds2/Ds2PublicPageShell";
import { StateLocalTaxCalculator } from "@/components/finance/StateLocalTaxCalculator";
import { TermsOfUseModalTrigger } from "@/components/legal/TermsOfUseModalTrigger";
import { createMetadata } from "@/lib/metadata";

export const metadata = createMetadata({
  title: "State & Local Tax Calculator",
  description:
    "Compare U.S. state and local income, sales, and effective property taxes using standardized IMMIFIN benchmarks.",
  path: "/calculators/state-local-tax",
});

export default function StateLocalTaxPublicPage() {
  return (
    <Ds2PublicPageShell
      eyebrow="Finance calculator"
      title="State & Local Tax"
      description="Explore state income, sales, and county effective property taxes using IMMIFIN's standardized $100,000 Reference Income and $500K Market-Value Reference Home benchmarks."
    >
      <StateLocalTaxCalculator surface="visitor" initialTier="public" />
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
    </Ds2PublicPageShell>
  );
}
