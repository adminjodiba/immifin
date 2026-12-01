import { FinanceDisclaimerGate } from "@/components/finance/FinanceDisclaimerGate";
import { FinanceOverviewBody, FinanceOverviewHero } from "@/components/finance/FinanceOverviewBody";
import { FinanceSidebar } from "@/components/finance/FinanceSidebar";
import { createMetadata } from "@/lib/metadata";

export const metadata = createMetadata({
  title: "Finance",
  description: "Explore IMMIFIN Finance tools for income, housing, living costs, savings, and wealth planning.",
  path: "/finance",
});

export default function FinancePage() {
  return (
    <div className="ds2-finance-page">
      <FinanceDisclaimerGate surface="authenticated_finance" />
      <div className="ds2-finance-shell">
        <div className="ds2-finance-hero-slot">
          <FinanceOverviewHero />
        </div>
        <FinanceSidebar />
        <FinanceOverviewBody />
      </div>
    </div>
  );
}
