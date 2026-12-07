import { FinanceDisclaimerGate } from "@/components/finance/FinanceDisclaimerGate";
import { FinanceSidebar } from "@/components/finance/FinanceSidebar";
import { FinanceTakeHomePaySavingsCalculator } from "@/components/finance/TakeHomePaySavingsCalculator";
import { createMetadata } from "@/lib/metadata";
import { resolveGovernedCalculatorRuleset } from "@/lib/finance/savedScenarioService";

export const dynamic = "force-dynamic";

export const metadata = createMetadata({
  title: "Take-Home Pay & Savings",
  description: "Estimate take-home pay, household expenses, and potential savings with IMMIFIN Finance.",
  path: "/finance/take-home-pay-savings",
});

export default async function FinanceTakeHomePaySavingsPage() {
  const governedRuleset = await resolveGovernedCalculatorRuleset(2026);
  return <div className="ds2-finance-page"><div className="ds2-finance-shell ds2-finance-calculator-shell"><FinanceSidebar /><main className="ds2-finance-calculator-page"><style>{`
    @media (min-width:1040px){.finance-fidelity--pro .finance-fidelity-layout,.finance-fidelity--power .finance-fidelity-layout{grid-template-columns:minmax(18rem,.92fr) minmax(22rem,.98fr) minmax(18rem,.92fr)}}
    .finance-fidelity--pro .finance-fidelity-results>header,.finance-fidelity--power .finance-fidelity-results>header{align-items:center}
    .finance-fidelity-results-label{display:flex;flex-wrap:wrap;align-items:center;gap:.42rem}
    .finance-fidelity-results-label>span:first-child{border-radius:99px;background:#e5f9ed;padding:.34rem .65rem;color:#087946;font-size:.66rem;font-weight:800}
    .finance-fidelity-results-label>span:first-child.power{background:#eee5ff;color:#6329cb}
    .finance-fidelity-tier-badge{display:inline-flex;align-items:center;gap:.28rem;min-height:1.72rem;border-radius:.38rem;padding:.28rem .55rem;background:linear-gradient(115deg,#7050ed,#5721d8);color:#fff;font-size:.67rem;font-weight:850;line-height:1}
    .finance-fidelity-tier-badge.power{background:linear-gradient(115deg,#5b36c9,#39138e);color:#fff}
    .finance-fidelity-take-home-row{display:flex;align-items:center;justify-content:space-between;gap:.75rem;margin-top:.9rem}.finance-fidelity--pro .finance-fidelity-take-home-row,.finance-fidelity--power .finance-fidelity-take-home-row{order:2}.finance-fidelity-take-home-row>h2{margin:0}.finance-fidelity-period-tabs{position:relative;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));flex:0 0 10.5rem;width:10.5rem;gap:0;overflow:hidden;margin:0;border:1px solid #c7d6e8;border-radius:.55rem;background:#f4f7fc;padding:.2rem}
    .finance-fidelity-period-tabs>span{position:absolute;z-index:0;top:.2rem;bottom:.2rem;left:.2rem;width:calc(50% - .2rem);border-radius:.38rem;background:var(--immifin-button-default-cyan);box-shadow:0 5px 10px -7px color-mix(in srgb,var(--immifin-button-default-cyan) 85%,transparent);transition:transform .22s ease}
    .finance-fidelity-period-tabs>span.is-monthly{transform:translateX(100%)}
    .finance-fidelity-period-tabs button{position:relative;z-index:1;isolation:isolate;overflow:hidden;min-height:2rem;border:0;border-radius:.38rem;background:transparent;color:#59708f;font:inherit;font-size:.73rem;font-weight:800;cursor:pointer}
    .finance-fidelity-period-tabs button::before{position:absolute;inset:0;z-index:-1;border-radius:inherit;background:var(--immifin-ds2-navy);content:"";pointer-events:none;transform:translateX(-101%);transition:transform var(--immifin-button-sweep-duration) ease-in-out}
    .finance-fidelity-period-tabs button:hover::before,.finance-fidelity-period-tabs button:focus-visible::before{transform:translateX(0)}
    .finance-fidelity-period-tabs button>span{position:relative;z-index:1}
    .finance-fidelity-period-tabs button:hover,.finance-fidelity-period-tabs button:focus-visible{color:#fff}
    .finance-fidelity-period-tabs button.is-active{color:#fff}
    .finance-fidelity-period-tabs button:focus-visible{outline:2px solid var(--immifin-button-default-cyan);outline-offset:-2px}
    .finance-fidelity-calculation-tooltip{position:relative}
    .finance-fidelity-calculation-tooltip>button{border:0;background:transparent;padding:0;color:#2467ba;font:inherit;font-size:.7rem;font-weight:750;cursor:pointer;text-decoration:underline;text-underline-offset:.14rem}
    .finance-fidelity-calculation-tooltip>button:focus-visible{outline:2px solid #146fea;outline-offset:3px;border-radius:.2rem}
    .finance-fidelity-calculation-tooltip>[role="tooltip"]{position:absolute;z-index:15;right:0;top:1.5rem;width:min(25rem,calc(100vw - 3rem));border:1px solid #c9d9ed;border-radius:.55rem;background:#fff;padding:.7rem .8rem;box-shadow:0 14px 30px -18px rgb(12 35 77 / .5);color:#365174;font-size:.71rem;line-height:1.45}
    .finance-fidelity-calculation-tooltip p{margin:.45rem 0}
    .finance-fidelity-calculation-tooltip p:first-child{margin-top:0}
    .finance-fidelity-calculation-tooltip p:last-of-type{margin-bottom:.55rem}
    .finance-fidelity-tooltip-dismiss{min-height:1.75rem;border:1px solid #bed3eb;border-radius:.35rem;background:#f8fbff;padding:.25rem .5rem;color:#315b91;font:inherit;font-size:.65rem;font-weight:800;cursor:pointer}
    .finance-fidelity-tooltip-dismiss:focus-visible{outline:2px solid #146fea;outline-offset:2px}
    .finance-fidelity--pro .finance-fidelity-summary,.finance-fidelity--power .finance-fidelity-summary{grid-template-columns:repeat(2,minmax(0,1fr));gap:.38rem}
    .finance-fidelity--pro .finance-fidelity-savings,.finance-fidelity--power .finance-fidelity-savings{grid-template-columns:repeat(2,minmax(0,1fr));gap:.38rem}
    .finance-fidelity--pro .finance-fidelity-summary>div,.finance-fidelity--power .finance-fidelity-summary>div,.finance-fidelity--pro .finance-fidelity-savings>div,.finance-fidelity--power .finance-fidelity-savings>div{min-width:0;border-radius:.55rem;padding:.54rem}
    .finance-fidelity--pro .finance-fidelity-summary span,.finance-fidelity--power .finance-fidelity-summary span,.finance-fidelity--pro .finance-fidelity-savings span,.finance-fidelity--power .finance-fidelity-savings span{font-size:.61rem;line-height:1.2}
    .finance-fidelity--pro .finance-fidelity-summary b,.finance-fidelity--power .finance-fidelity-summary b,.finance-fidelity--pro .finance-fidelity-savings b,.finance-fidelity--power .finance-fidelity-savings b{margin:.28rem 0 0;font-size:.94rem;overflow-wrap:anywhere}
    .finance-fidelity--pro .finance-fidelity-summary>div:nth-child(1),.finance-fidelity--power .finance-fidelity-summary>div:nth-child(1){background:#e8f4ff;border-color:#c7e3fb}.finance-fidelity--pro .finance-fidelity-summary>div:nth-child(2),.finance-fidelity--power .finance-fidelity-summary>div:nth-child(2),.finance-fidelity--pro .finance-fidelity-summary>div:nth-child(3),.finance-fidelity--power .finance-fidelity-summary>div:nth-child(3){background:#fff0f3;border-color:#ffd4dc}.finance-fidelity--pro .finance-fidelity-summary .finance-fidelity-state-local-card,.finance-fidelity--power .finance-fidelity-summary .finance-fidelity-state-local-card{background:#eaf9ef;border-color:#c8ebd4}.finance-fidelity-state-local-card small{display:block;margin-top:.22rem;color:#57715f;font-size:.57rem;font-weight:800;line-height:1.15}
    .finance-fidelity--pro .finance-fidelity-summary .finance-fidelity-deduction,.finance-fidelity--power .finance-fidelity-summary .finance-fidelity-deduction{color:#b42338}
    .finance-fidelity--pro .finance-fidelity-chart,.finance-fidelity--power .finance-fidelity-chart{display:block}
    .finance-fidelity--pro .finance-fidelity-chart>h3,.finance-fidelity--power .finance-fidelity-chart>h3{display:block;margin:0 0 .62rem}
    .finance-fidelity--pro .finance-fidelity-chart>div,.finance-fidelity--power .finance-fidelity-chart>div{display:flex;flex-direction:row;align-items:center}
    .finance-fidelity--pro .finance-fidelity-chart ul,.finance-fidelity--power .finance-fidelity-chart ul{min-width:0}
    .finance-fidelity--pro .finance-fidelity-chart>div,.finance-fidelity--power .finance-fidelity-chart>div{display:grid;grid-template-columns:minmax(10.5rem,11rem) minmax(0,1fr);align-items:center;gap:clamp(.7rem,2vw,1.2rem)}
    .finance-fidelity--pro .finance-fidelity-donut,.finance-fidelity--power .finance-fidelity-donut{display:grid;place-items:center;flex:0 0 auto;width:11rem;height:11rem;border-radius:50%;padding:0}
    .finance-fidelity--pro .finance-fidelity-donut>div,.finance-fidelity--power .finance-fidelity-donut>div{display:grid;place-items:center;width:70%;height:70%;border-radius:50%;background:#fff;text-align:center}
    .finance-fidelity--pro .finance-fidelity-donut span,.finance-fidelity--power .finance-fidelity-donut span{display:grid;place-items:center;gap:.18rem;max-width:100%;padding:0 .22rem}
    .finance-fidelity--pro .finance-fidelity-donut b,.finance-fidelity--power .finance-fidelity-donut b{display:block;max-width:calc(100% - .44rem);color:#132a50;font-size:clamp(.78rem,1.4vw,.94rem);font-variant-numeric:tabular-nums;letter-spacing:-.065em;line-height:1;white-space:nowrap}
    .finance-fidelity--pro .finance-fidelity-donut small,.finance-fidelity--power .finance-fidelity-donut small{color:#607694;font-size:.59rem;font-weight:800;line-height:1.1;white-space:nowrap}
    .finance-fidelity--pro .finance-fidelity-chart ul,.finance-fidelity--power .finance-fidelity-chart ul{display:grid;gap:.42rem}
    .finance-fidelity--pro .finance-fidelity-chart li,.finance-fidelity--power .finance-fidelity-chart li{display:grid;grid-template-columns:.55rem minmax(0,1fr) max-content 2.25rem;column-gap:.42rem;align-items:center;min-width:0}
    .finance-fidelity--pro .finance-fidelity-chart li>span,.finance-fidelity--power .finance-fidelity-chart li>span{min-width:0;overflow-wrap:anywhere}
    .finance-fidelity--pro .finance-fidelity-chart li>b,.finance-fidelity--power .finance-fidelity-chart li>b{justify-self:end;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
    .finance-fidelity--pro .finance-fidelity-chart li>small,.finance-fidelity--power .finance-fidelity-chart li>small{justify-self:end;text-align:right;white-space:nowrap}
    /* V3 compact-density layer: preserve existing controls and hierarchy while removing excess vertical space. */
    .finance-fidelity--pro .finance-fidelity-inputs,.finance-fidelity--power .finance-fidelity-inputs,.finance-fidelity--pro .finance-fidelity-results,.finance-fidelity--power .finance-fidelity-results,.finance-fidelity--pro .finance-fidelity-rail>section,.finance-fidelity--power .finance-fidelity-rail>section{padding:.78rem}
    .finance-fidelity--pro .finance-fidelity-step+ .finance-fidelity-step,.finance-fidelity--power .finance-fidelity-step+ .finance-fidelity-step{margin-top:.82rem}
    .finance-fidelity--pro .finance-fidelity-step header,.finance-fidelity--power .finance-fidelity-step header{gap:.6rem}
    .finance-fidelity--pro .finance-fidelity-step header>b,.finance-fidelity--power .finance-fidelity-step header>b{width:1.75rem;height:1.75rem;font-size:.82rem}
    .finance-fidelity--pro .finance-fidelity-step header p,.finance-fidelity--power .finance-fidelity-step header p{margin-top:.12rem;line-height:1.3}
    .finance-fidelity--pro .finance-fidelity-field,.finance-fidelity--power .finance-fidelity-field{margin-top:.52rem}
    .finance-fidelity--pro .finance-fidelity-field>span,.finance-fidelity--power .finance-fidelity-field>span,.finance-fidelity--pro .finance-fidelity-two label>span,.finance-fidelity--power .finance-fidelity-two label>span{margin-bottom:.2rem}
    .finance-fidelity--pro .finance-fidelity-field input,.finance-fidelity--power .finance-fidelity-field input,.finance-fidelity--pro .finance-fidelity-two select,.finance-fidelity--power .finance-fidelity-two select{min-height:2.375rem;padding:.38rem .6rem}
    .finance-fidelity--pro .finance-fidelity-field small,.finance-fidelity--power .finance-fidelity-field small{margin-top:.16rem}
    .finance-fidelity--pro .finance-fidelity-two,.finance-fidelity--power .finance-fidelity-two,.finance-fidelity--pro .finance-fidelity-expenses,.finance-fidelity--power .finance-fidelity-expenses{gap:.45rem;margin-top:.52rem}
    .finance-fidelity--pro .finance-fidelity-pending,.finance-fidelity--power .finance-fidelity-pending{margin-top:.52rem;padding:.5rem .56rem;line-height:1.35}
    .finance-fidelity--pro .finance-calc-reset:not(.btn-secondary),.finance-fidelity--power .finance-calc-reset:not(.btn-secondary){min-height:2.1rem;margin-top:.75rem;padding:.38rem .7rem}
    .finance-fidelity--pro .finance-fidelity-take-home-row,.finance-fidelity--power .finance-fidelity-take-home-row{margin-top:.65rem}
    .finance-fidelity--pro .finance-fidelity-summary>div,.finance-fidelity--power .finance-fidelity-summary>div,.finance-fidelity--pro .finance-fidelity-savings>div,.finance-fidelity--power .finance-fidelity-savings>div{padding:.48rem .54rem}
    .finance-fidelity--pro .finance-fidelity-tax,.finance-fidelity--power .finance-fidelity-tax{margin-top:.62rem}
    .finance-fidelity--pro .finance-fidelity-hero,.finance-fidelity--power .finance-fidelity-hero{margin:.42rem 0 0}
    .finance-fidelity--pro .finance-fidelity-chart,.finance-fidelity--power .finance-fidelity-chart{margin-top:.62rem}
    .finance-fidelity--pro .finance-fidelity-chart>h3,.finance-fidelity--power .finance-fidelity-chart>h3{margin-bottom:.45rem}
    .finance-fidelity--pro .finance-fidelity-chart>div,.finance-fidelity--power .finance-fidelity-chart>div{grid-template-columns:10rem minmax(0,1fr);column-gap:.55rem}
    .finance-fidelity--pro .finance-fidelity-donut,.finance-fidelity--power .finance-fidelity-donut{width:10rem;height:10rem}
    .finance-fidelity--pro .finance-fidelity-chart ul,.finance-fidelity--power .finance-fidelity-chart ul{gap:.34rem}
    .finance-fidelity--pro .finance-fidelity-scenarios header,.finance-fidelity--power .finance-fidelity-scenarios header{padding-bottom:.5rem}
    .finance-fidelity--pro .finance-scenarios-save,.finance-fidelity--power .finance-scenarios-save{margin-top:.5rem}
    .finance-fidelity--pro .finance-scenarios-save label,.finance-fidelity--power .finance-scenarios-save label{margin-bottom:.18rem}
    .finance-fidelity--pro .finance-scenarios-save input,.finance-fidelity--power .finance-scenarios-save input{padding:.4rem .5rem}
    .finance-fidelity--pro .finance-scenarios-list,.finance-fidelity--power .finance-scenarios-list{margin-top:.5rem}
    .finance-fidelity--pro .finance-scenario-list-header,.finance-fidelity--power .finance-scenario-list-header{position:sticky;z-index:1;top:0;display:grid;grid-template-columns:1rem minmax(0,1fr) max-content;column-gap:.4rem;align-items:end;border-bottom:1px solid #cfdced;background:#fff;padding:.28rem 0 .22rem;color:#587096;font-size:.59rem;font-weight:800;letter-spacing:.04em;line-height:1.1;text-transform:uppercase}
    .finance-fidelity--pro .finance-scenario-list-header span:last-child,.finance-fidelity--power .finance-scenario-list-header span:last-child{text-align:right}
    .finance-fidelity--pro .finance-scenario-row,.finance-fidelity--power .finance-scenario-row{display:grid;grid-template-columns:1rem minmax(0,1fr) max-content;grid-template-areas:"compare details date" "actions actions actions";align-items:start;column-gap:.4rem;row-gap:.18rem;padding:.32rem 0}
    .finance-fidelity--pro .finance-scenario-compare,.finance-fidelity--power .finance-scenario-compare{grid-area:compare;align-self:start;margin-top:.06rem}
    .finance-fidelity--pro .finance-scenario-details,.finance-fidelity--power .finance-scenario-details{grid-area:details;min-width:0}
    .finance-fidelity--pro .finance-scenario-details>b,.finance-fidelity--power .finance-scenario-details>b{display:block;overflow-wrap:anywhere;line-height:1.25;white-space:normal}
    .finance-fidelity--pro .finance-scenario-date,.finance-fidelity--power .finance-scenario-date{grid-area:date;align-self:start;margin:0;color:#6a7e98;font-size:.66rem;line-height:1.25;text-align:right;white-space:nowrap}
    .finance-fidelity--pro .finance-scenario-actions,.finance-fidelity--power .finance-scenario-actions{grid-area:actions;display:flex;justify-content:flex-end;gap:.32rem}
    .finance-fidelity--pro .finance-scenario-actions button,.finance-fidelity--power .finance-scenario-actions button{min-height:1.4rem;padding:.1rem 0}
    .finance-fidelity--pro .finance-scenario-row .finance-scenario-rename,.finance-fidelity--power .finance-scenario-row .finance-scenario-rename{display:grid;grid-column:1 / -1;grid-template-columns:minmax(0,1fr);gap:.3rem;width:100%;min-width:0}
    .finance-fidelity--pro .finance-scenario-row .finance-scenario-rename input,.finance-fidelity--power .finance-scenario-row .finance-scenario-rename input{box-sizing:border-box;width:100%;min-width:0;min-height:2.25rem;height:2.25rem;margin:0;padding:.38rem .55rem}
    .finance-fidelity--pro .finance-scenario-row .finance-scenario-rename>div,.finance-fidelity--power .finance-scenario-row .finance-scenario-rename>div{display:flex;justify-content:flex-end;gap:.32rem}
    .finance-fidelity--pro .finance-scenario-row .finance-scenario-rename button,.finance-fidelity--power .finance-scenario-row .finance-scenario-rename button{width:auto;min-width:3.15rem;min-height:1.8rem;padding:.2rem .42rem}
    @media (max-width:420px){.finance-fidelity--pro .finance-scenario-list-header,.finance-fidelity--power .finance-scenario-list-header,.finance-fidelity--pro .finance-scenario-row,.finance-fidelity--power .finance-scenario-row{column-gap:.3rem}.finance-fidelity--pro .finance-scenario-date,.finance-fidelity--power .finance-scenario-date{font-size:.61rem}}
    .finance-fidelity--pro .finance-fidelity-power-rail,.finance-fidelity--power .finance-fidelity-power-rail{padding:.62rem}
    .finance-fidelity--pro .finance-fidelity-power-rail .finance-fidelity-lock,.finance-fidelity--power .finance-fidelity-power-rail .finance-fidelity-lock{margin-top:.42rem;padding:.4rem}
    .finance-fidelity--pro>.finance-fidelity-source,.finance-fidelity--power>.finance-fidelity-source{margin-top:1rem}
    @media (prefers-reduced-motion:reduce){.finance-fidelity-period-tabs>span,.finance-fidelity-period-tabs button::before{transition:none}}
    @media (max-width:580px){.finance-fidelity--pro .finance-fidelity-summary,.finance-fidelity--power .finance-fidelity-summary{grid-template-columns:1fr}.finance-fidelity--pro .finance-fidelity-chart>div,.finance-fidelity--power .finance-fidelity-chart>div{grid-template-columns:1fr;justify-items:center}.finance-fidelity--pro .finance-fidelity-chart ul,.finance-fidelity--power .finance-fidelity-chart ul{width:100%}.finance-fidelity-take-home-row{align-items:flex-start;flex-wrap:wrap}.finance-fidelity-period-tabs{flex-basis:10.5rem;width:10.5rem}.finance-fidelity-calculation-tooltip>[role="tooltip"]{right:auto;left:0}}
  `}</style><nav className="finance-calc-breadcrumb" aria-label="Breadcrumb"><span>Finance</span><span aria-hidden="true">›</span><span>Income &amp; Taxes</span><span aria-hidden="true">›</span><strong>Take-Home Pay &amp; Savings</strong></nav><FinanceDisclaimerGate surface="authenticated_finance" /><FinanceTakeHomePaySavingsCalculator surface="member" governedRuleset={governedRuleset} /></main></div></div>;
}
