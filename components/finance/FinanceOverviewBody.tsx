import { Ds2SplitSceneHero } from "@/components/ds2/Ds2SplitSceneHero";
import { DashboardCloseAction } from "@/components/dashboard/DashboardCloseAction";
import Link from "next/link";

const FINANCE_HERO_IMAGE = "/images/FINANCE_HERO.png";

type FinanceIcon = "income" | "tax" | "comparison" | "home" | "mortgage" | "rent" | "living" | "savings" | "wealth";

const journeyCards = [
  { key: "income", title: "Income & Taxes", copy: "Understand your take-home pay, tax burden, and salary differences.", tools: [{ title: "Take-Home Pay & Savings", icon: "income", href: "/finance/take-home-pay-savings" }, { title: "State & Local Tax", icon: "tax" }, { title: "Salary & Location Comparison", icon: "comparison" }] },
  { key: "housing", title: "Housing & Property", copy: "Make informed decisions about homeownership and housing costs.", tools: [{ title: "Home Affordability", icon: "home" }, { title: "Mortgage", icon: "mortgage" }, { title: "Rent vs. Buy", icon: "rent" }] },
  { key: "wealth", title: "Living & Wealth", copy: "Compare living expenses, set savings goals, and track your financial progress.", tools: [{ title: "Cost of Living Comparison", icon: "living" }, { title: "Savings Goal", icon: "savings" }, { title: "Net Worth Tracker", icon: "wealth" }] },
] as const;

const popularTools = [
  { title: "Take-Home Pay & Savings", copy: "Estimate what remains after taxes, expenses, and savings.", icon: "income", href: "/finance/take-home-pay-savings" },
  { title: "State & Local Tax", copy: "Compare the taxes that affect your pay in each location.", icon: "tax" },
  { title: "Salary & Location Comparison", copy: "Compare pay and purchasing power across U.S. locations.", icon: "comparison" },
  { title: "Home Affordability", copy: "Explore a home budget that fits your income and goals.", icon: "home" },
  { title: "Mortgage", copy: "Estimate payments for a prospective home loan.", icon: "mortgage" },
  { title: "Rent vs. Buy", copy: "Compare the financial tradeoffs of renting or buying.", icon: "rent" },
  { title: "Cost of Living Comparison", copy: "See how everyday expenses vary between locations.", icon: "living" },
  { title: "Savings Goal", copy: "Build a timeline and plan for your next financial goal.", icon: "savings" },
  { title: "Net Worth Tracker", copy: "Track assets, debts, and your overall financial progress.", icon: "wealth" },
] as const;

function IconLines() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h10M4 12h16M4 18h8" /></svg>; }
function IconChart() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 19V10M12 19V5M19 19v-7" /></svg>; }
function ArrowIcon() { return <svg className="ds2-finance-tool-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M13 6l6 6-6 6" /></svg>; }
function FinanceGlyph({ name }: { name: FinanceIcon }) {
  if (name === "income" || name === "tax") return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" d="M12 4.5v15" /><path strokeLinecap="round" d="M15.3 7.5c-.7-1.1-1.8-1.7-3.3-1.7-1.8 0-3 1-3 2.4 0 3.4 6.2 1.6 6.2 5 0 1.5-1.3 2.6-3.2 2.6-1.6 0-2.8-.7-3.4-1.8" /></svg>;
  if (name === "comparison" || name === "living") return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" d="M5 19V10M12 19V5M19 19v-7" /></svg>;
  if (name === "home" || name === "mortgage" || name === "rent") return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 11.2 7.5-6.2 7.5 6.2V19a1.5 1.5 0 0 1-1.5 1.5h-4.2v-5.2h-3.6V20.5H6A1.5 1.5 0 0 1 4.5 19z" /></svg>;
  if (name === "savings") return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7.2" /><path strokeLinecap="round" d="M12 8.2V12l2.6 1.6" /></svg>;
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 18.5h16M6.5 16V10M12 16V6M17.5 16v-3" /></svg>;
}

export function FinanceOverviewHero() {
  return (
    <Ds2SplitSceneHero
      className="ds2-finance-split-hero"
      labelledBy="finance-overview-heading"
      imageSrc={FINANCE_HERO_IMAGE}
      imageWidth={2171}
      imageHeight={724}
      leftLock={0.3}
      rightLock={0.27}
      fillLeft={0.35}
      fillRight={0.72}
      skyLeft={0.38}
      skyRight={0.62}
    >
      <div className="ds2-finance-split-hero-inner">
        <div className="ds2-finance-split-hero-copy">
          <p className="ds2-share-eyebrow">FINANCE</p>
          <span className="ds2-section-header-accent" aria-hidden="true" />
          <div className="landing-v3-hero-title-lane hero-ribbon-title-rail ds2-finance-split-hero-title-lane">
            <div className="hero-ribbon-title-shuttle landing-v3-hero-title-shuttle">
              <h1 id="finance-overview-heading" className="ds2-share-hero-title hero-ribbon-title-float">
                Make Smarter Financial Decisions
              </h1>
            </div>
          </div>
          <p className="ds2-finance-split-hero-description">
            Tools and calculators to help you with income, taxes, housing, living costs, savings, and long-term wealth.
          </p>
        </div>
      </div>
    </Ds2SplitSceneHero>
  );
}

export function FinanceOverviewBody() {
  return <main className="ds2-finance-body" id="finance-overview-content">
    <section className="ds2-finance-section ds2-finance-section-explore" aria-labelledby="finance-explore-heading">
      <div className="ds2-finance-section-head"><span className="ds2-finance-section-icon"><IconLines /></span><div className="ds2-finance-section-head-copy"><h2 id="finance-explore-heading" className="ds2-finance-heading">Explore Your Financial Journey</h2><p className="ds2-finance-lead">Find the financial decision you&apos;re working on, then open the IMMIFIN tool that helps you plan your next step.</p></div><DashboardCloseAction href="/" /></div>
      <div className="ds2-finance-journey-grid">{journeyCards.map((card) => <article key={card.key} className={`ds2-finance-journey ds2-finance-journey-${card.key}`}><div className="ds2-finance-journey-deco" aria-hidden="true" /><div className="ds2-finance-journey-head"><span className="ds2-finance-journey-icon"><FinanceGlyph name={card.key === "income" ? "income" : card.key === "housing" ? "home" : "wealth"} /></span><h3 className="ds2-finance-journey-title">{card.title}</h3></div><p className="ds2-finance-journey-copy">{card.copy}</p><ul className="ds2-finance-journey-tools">{card.tools.map((tool) => <li key={tool.title}>{"href" in tool ? <Link href={tool.href} className="ds2-finance-inline-tool"><span className="ds2-finance-inline-tool-icon"><FinanceGlyph name={tool.icon} /></span><span className="ds2-finance-inline-tool-label">{tool.title}</span><ArrowIcon /></Link> : <button type="button" className="ds2-finance-inline-tool" aria-disabled="true" aria-label={`${tool.title} — Coming Soon`}><span className="ds2-finance-inline-tool-icon"><FinanceGlyph name={tool.icon} /></span><span className="ds2-finance-inline-tool-label">{tool.title}</span><span className="ds2-finance-coming-soon">Coming Soon</span><ArrowIcon /></button>}</li>)}</ul></article>)}</div>
    </section>
    <section className="ds2-finance-section ds2-finance-section-discover" aria-labelledby="finance-tools-heading" id="finance-popular-tools">
      <div className="ds2-finance-section-head"><span className="ds2-finance-section-icon"><IconChart /></span><div><h2 id="finance-tools-heading" className="ds2-finance-heading">Popular Finance Tools</h2><p className="ds2-finance-lead">Open the IMMIFIN tool that answers your next financial question.</p></div></div>
      <div className="ds2-finance-tools-grid">{popularTools.map((tool) => "href" in tool ? <Link key={tool.title} href={tool.href} className={`ds2-finance-toolcard ds2-finance-toolcard-${tool.icon}`}><span className="ds2-finance-toolcard-icon"><FinanceGlyph name={tool.icon} /></span><span className="ds2-finance-toolcard-text"><span className="ds2-finance-toolcard-title">{tool.title}</span><span className="ds2-finance-toolcard-copy">{tool.copy}</span></span><span className="ds2-finance-toolcard-chevron" aria-hidden="true">›</span></Link> : <button key={tool.title} type="button" className={`ds2-finance-toolcard ds2-finance-toolcard-${tool.icon}`} aria-disabled="true" aria-label={`${tool.title} — Coming Soon`}><span className="ds2-finance-toolcard-icon"><FinanceGlyph name={tool.icon} /></span><span className="ds2-finance-toolcard-text"><span className="ds2-finance-toolcard-title">{tool.title}</span><span className="ds2-finance-toolcard-copy">{tool.copy}</span><span className="ds2-finance-toolcard-status">Coming Soon</span></span><span className="ds2-finance-toolcard-chevron" aria-hidden="true">›</span></button>)}</div>
    </section>
  </main>;
}
