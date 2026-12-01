import { FinanceDisclaimerGate } from "@/components/finance/FinanceDisclaimerGate";
import { FinanceTakeHomePaySavingsCalculator } from "@/components/finance/TakeHomePaySavingsCalculator";
import { Ds2PublicPageShell } from "@/components/ds2/Ds2PublicPageShell";
import { createMetadata } from "@/lib/metadata";

export const metadata = createMetadata({
  title: "Take-Home Pay Calculator",
  description: "Estimate 2026 federal and payroll taxes and your monthly take-home pay for supported no-wage-income-tax states.",
  path: "/calculators/take-home-pay-savings",
});

export default function TakeHomePaySavingsPublicPage() {
  return <Ds2PublicPageShell eyebrow="Finance calculator" title="Take-Home Pay & Savings" description="See an estimated 2026 known-tax take-home pay from annual W-2 income, filing status, and any U.S. state or Washington, DC. Incomplete state or local coverage remains clearly identified."><FinanceDisclaimerGate surface="public_calculator" /><FinanceTakeHomePaySavingsCalculator surface="visitor" /></Ds2PublicPageShell>;
}