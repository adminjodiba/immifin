"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type FinanceTool = { readonly id: string; readonly label: string; readonly href?: string };
type FinanceGroup = {
  readonly id: string;
  readonly label: string;
  readonly icon: "income" | "home" | "wealth";
  readonly items: readonly FinanceTool[];
};

export const financeNavigationGroups: readonly FinanceGroup[] = [
  { id: "income-taxes", label: "Income & Taxes", icon: "income", items: [{ id: "take-home-pay", label: "Take-Home Pay & Savings", href: "/finance/take-home-pay-savings" }, { id: "state-local-tax", label: "State & Local Tax", href: "/finance/state-local-tax" }, { id: "salary-location", label: "Salary & Location Comparison", href: "/finance/salary-location-comparison" }] },
  { id: "housing-property", label: "Housing & Property", icon: "home", items: [{ id: "home-affordability", label: "Home Affordability" }, { id: "mortgage", label: "Mortgage" }, { id: "rent-buy", label: "Rent vs. Buy" }] },
  { id: "living-wealth", label: "Living & Wealth", icon: "wealth", items: [{ id: "cost-living", label: "Cost of Living Comparison" }, { id: "savings-goal", label: "Savings Goal" }, { id: "net-worth", label: "Net Worth Tracker" }] },
] as const;

function GroupIcon({ icon }: { icon: FinanceGroup["icon"] }) {
  const className = "h-[18px] w-[18px] shrink-0";
  if (icon === "income") return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><ellipse cx="12" cy="6.2" rx="6.6" ry="2.7" /><path d="M5.4 6.2v5.7c0 1.5 3 2.7 6.6 2.7s6.6-1.2 6.6-2.7V6.2M5.4 11.9v5.7c0 1.5 3 2.7 6.6 2.7s6.6-1.2 6.6-2.7v-5.7" /></svg>;
  if (icon === "home") return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m3.8 11 8.2-7 8.2 7v8.1a1.7 1.7 0 0 1-1.7 1.7H5.5a1.7 1.7 0 0 1-1.7-1.7z" /><path strokeLinecap="round" d="M9.2 20.8v-5.4h5.6v5.4" /></svg>;
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 19V11M10 19V7M16 19v-4M22 19V4" /><path strokeLinecap="round" d="M2.5 19.5h20" /></svg>;
}

function OverviewIcon() {
  return <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 11.2 7.5-6.2 7.5 6.2V19A1.5 1.5 0 0 1 18 20.5h-4.2v-5.2h-3.6v5.2H6A1.5 1.5 0 0 1 4.5 19z" /></svg>;
}

export function FinanceSidebar() {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => Object.fromEntries(financeNavigationGroups.map((group) => [group.id, true])));
  const [notice, setNotice] = useState("Finance calculators will appear here as each approved calculator workspace is released.");

  return <nav className="ds2-myimmifin-nav ds2-finance-sidebar" aria-label="Finance">
    <div className="ds2-myimmifin-nav-brand"><p className="ds2-myimmifin-nav-title">Finance</p><p className="ds2-myimmifin-nav-subtitle">Your financial tools and insights</p></div>
    <ul className="ds2-myimmifin-nav-list">
      <li><Link href="/finance" className="ds2-myimmifin-nav-link ds2-finance-overview-link" aria-current={pathname === "/finance" ? "page" : undefined}><OverviewIcon /><span className="ds2-myimmifin-nav-link-text">Overview</span></Link></li>
      {financeNavigationGroups.map((group) => {
        const isOpen = expanded[group.id] ?? true;
        const submenuId = `finance-${group.id}`;
        return <li key={group.id} className="ds2-myimmifin-nav-group">
          <div className="ds2-myimmifin-nav-admin-row"><button type="button" className="ds2-myimmifin-nav-link" aria-expanded={isOpen} aria-controls={submenuId} onClick={() => setExpanded((current) => ({ ...current, [group.id]: !isOpen }))}><GroupIcon icon={group.icon} /><span className="ds2-myimmifin-nav-link-text">{group.label}</span><svg className={`ds2-myimmifin-nav-group-chevron ${isOpen ? "ds2-myimmifin-nav-group-chevron-open" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m7 9 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" /></svg></button></div>
          {isOpen ? <ul id={submenuId} className="ds2-myimmifin-nav-sublist">{group.items.map((item) => <li key={item.id}>{item.href ? <Link href={item.href} className="ds2-myimmifin-nav-sublink ds2-finance-tool-link" aria-current={pathname === item.href ? "page" : undefined}><span className="ds2-myimmifin-nav-sublink-text">{item.label}</span></Link> : <button type="button" className="ds2-myimmifin-nav-sublink ds2-finance-tool-link" onClick={() => setNotice(`${item.label} calculator workspace is not available yet.`)}><span className="ds2-myimmifin-nav-sublink-text">{item.label}</span></button>}</li>)}</ul> : null}
        </li>;
      })}
    </ul>
    <p className="ds2-finance-sidebar-notice" role="status" aria-live="polite">{notice}</p>
  </nav>;
}
