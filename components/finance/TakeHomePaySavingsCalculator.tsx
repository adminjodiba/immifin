"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  TakeHomePaySavedScenarios,
  type LoadedSavedScenarioSelection,
  type LoadedScenarioUpdateTarget,
} from "@/components/finance/TakeHomePaySavedScenarios";
import { StateSpecificTaxInputs } from "@/components/finance/StateSpecificTaxInputs";
import rulesetBannerStyles from "./TakeHomePayRulesetBanner.module.css";
import { type MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  draftToStateSpecificInputBundle,
  EMPTY_STATE_SPECIFIC_INPUT_DRAFT,
  hasPopulatedStateSpecificDraft,
  resolveApplicableStateInputs,
  stateSpecificInputBundleToDraft,
  stripTimeSensitiveInputsOnTaxYearChange,
  type EarnerStateSpecificInputKey,
  type HouseholdStateSpecificInputKey,
  type StateSpecificInputDraft,
  type StateSpecificInputKey,
} from "@/lib/finance/taxInputs";
import { formatTaxRulesetVersionLabel, type RulesetProvenanceSummary } from "@/lib/finance/rulesetVersioning";
import { calculateTakeHomePay, calculateTakeHomePayWithTrustedAuthorizationProvider } from "@/lib/finance/takeHomePay/calculate";
import { NO_TRUSTED_TAX_AUTHORIZATION } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import {
  deriveActiveScenarioIndicator,
  extractActiveRulesetIdentity,
  extractSavedScenarioRulesetIdentity,
} from "@/lib/finance/takeHomePay/activeScenarioIndicator";
import { displayPeriodAmount, type TakeHomePayDisplayPeriod } from "@/lib/finance/takeHomePay/displayPeriod";
import { parseOptionalNonNegativeMoney, parseRequiredNonNegativeMoney } from "@/lib/finance/takeHomePay/inputNormalization";
import {
  buildStateLocalTaxPresentation,
  type StateLocalTaxPresentation,
} from "@/lib/finance/takeHomePay/taxSummary";
import { buildCompleteTaxInsights, buildKnownTaxInsights, type TakeHomePayInsights } from "@/lib/finance/takeHomePay/insights";
import { SUPPORTED_WAGE_TAX_JURISDICTIONS } from "@/lib/finance/takeHomePay/jurisdictions";
import { FILING_STATUSES, type FilingStatus, type TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import { useEffectiveSubscriptionTier } from "@/lib/hooks/useEffectiveSubscriptionTier";
import { canAccessFinanceTakeHomePayDetails } from "@/lib/subscription/capabilities";
import type { SubscriptionTier } from "@/lib/subscription/tiers";
import type { SavedScenario, TakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";

type Surface = "visitor" | "member";
type Expense = "food" | "transportation" | "utilities" | "childcare" | "healthcare" | "other";
const labels: Record<FilingStatus, string> = { single: "Single", marriedFilingJointly: "Married filing jointly", marriedFilingSeparately: "Married filing separately", headOfHousehold: "Head of household" };
const expenseLabels: Record<Expense, string> = { food: "Food", transportation: "Transportation", utilities: "Utilities", childcare: "Childcare", healthcare: "Health Insurance", other: "Other" };
const expenseColors: Record<"housing" | Expense, string> = { housing: "#3487f5", food: "#ffba16", transportation: "#485dcc", utilities: "#14ab79", childcare: "#ff741f", healthcare: "#4c95a7", other: "#9160dc" };
const cents = parseRequiredNonNegativeMoney;
const money = (value: number) => { const normalized = Object.is(value, -0) ? 0 : value; const negative = normalized < 0; const absolute = Math.abs(normalized); const dollars = Math.floor(absolute / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","); const fraction = String(absolute % 100).padStart(2, "0"); return `${negative ? "-" : ""}${dollars}.${fraction}`; };
const cash = (value: number) => `$${money(value)}`;
const formatEditableMoney = (raw: string) => { const value = cents(raw); return value === null ? raw : money(value); };

function Field({ id, label, value, set, hint, help, placeholder = "Enter amount", required = false, invalid = false, onBlur }: { id: string; label: string; value: string; set: (value: string) => void; hint?: string; help?: string; placeholder?: string; required?: boolean; invalid?: boolean; onBlur?: () => void }) { const errorId=`${id}-required-error`; return <label className="finance-fidelity-field" htmlFor={id}><span>{label}{required?<sup className="finance-fidelity-required" aria-hidden="true">*</sup>:null}{help ? <details className="finance-fidelity-help"><summary aria-label={`Help: ${label}`}>i</summary><p>{help}</p></details> : null}</span><div className={invalid?"is-invalid":undefined}><b>$</b><input id={id} inputMode="decimal" value={value} placeholder={placeholder} required={required} aria-required={required||undefined} aria-invalid={invalid||undefined} aria-describedby={invalid?errorId:undefined} onFocus={() => set(value.replace(/,/g, ""))} onChange={(event) => set(event.target.value.replace(/,/g, ""))} onBlur={() => { set(formatEditableMoney(value)); onBlur?.(); }} /></div>{invalid?<small id={errorId} className="finance-fidelity-field-error">Required field.</small>:hint ? <small>{hint}</small> : null}</label>; }
function Step({ n, title, copy, open, setOpen, optional = false, populated = false, children }: { n: number; title: string; copy: string; open: boolean; setOpen: (open: boolean) => void; optional?: boolean; populated?: boolean; children: React.ReactNode }) { const contentId=`take-home-step-${n}`; return <section className={`finance-fidelity-step${open?" is-open":""}`}><header><button type="button" className="finance-fidelity-step-toggle" aria-expanded={open} aria-controls={contentId} onClick={()=>setOpen(!open)}><b>{n}</b><span className="finance-fidelity-step-copy"><span><h2>{title}</h2>{optional?<em>Optional</em>:null}{populated&&!open?<i>Entered</i>:null}</span><p>{copy}</p></span><strong aria-hidden="true">{open?"−":"+"}</strong></button></header>{open?<div id={contentId} className="finance-fidelity-step-content">{children}</div>:null}</section>; }
function Lock({ title, copy }: { title: string; copy: string }) { return <div className="finance-fidelity-lock"><i></i><div><b>{title}</b><small>{copy}</small></div></div>; }
function CalculationTooltip() { const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null); useEffect(()=>{const outside=(event:PointerEvent)=>{if(root.current&&!root.current.contains(event.target as Node))setOpen(false)};const escape=(event:KeyboardEvent)=>{if(event.key==="Escape"){setOpen(false);trigger.current?.focus()}};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape)};},[]);return <div className="finance-fidelity-calculation-tooltip" ref={root} onMouseEnter={()=>setOpen(true)} onMouseLeave={()=>setOpen(false)}><button ref={trigger} type="button" aria-describedby={open?"take-home-calculation-tooltip":undefined} aria-expanded={open} onFocus={()=>setOpen(true)} onClick={()=>setOpen(current=>!current)}>How is this calculated?</button>{open?<div id="take-home-calculation-tooltip" role="tooltip"><p>Annual W-2 income is used for federal income tax, Social Security, Medicare, Additional Medicare, and any verified applicable state or local wage taxes.</p><p>Yearly shows calculated annual totals. Monthly shows annual totals divided by 12 and rounded to cents. Recurring monthly expenses are annualized in Yearly mode; savings is take-home less those expenses.</p><p>If a modeled tax component is unavailable, it is not treated as zero. The known-tax estimate excludes it and is not an after-all-tax total. Verified sources and exclusions are in the tax rules disclosure below.</p><button type="button" className="finance-fidelity-tooltip-dismiss" onClick={()=>{setOpen(false);trigger.current?.focus()}}>Dismiss</button></div>:null}</div>; }
function StateLocalCoveragePopover({ presentation }: { presentation: StateLocalTaxPresentation }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const id = "partial-tax-coverage-popover";
  const closeAndRestoreFocus = () => {
    restoreFocus.current = true;
    setOpen(false);
    window.setTimeout(() => trigger.current?.focus(), 0);
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAndRestoreFocus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <div
      className="finance-fidelity-partial-tax"
      ref={root}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <small>{presentation.badgeLabel ?? "Partial · Known taxes only"}</small>
      <button
        ref={trigger}
        type="button"
        aria-label="More information about state and local tax coverage"
        aria-haspopup="dialog"
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        aria-controls={id}
        onFocus={() => {
          if (restoreFocus.current) {
            restoreFocus.current = false;
            return;
          }
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
      >
        i
      </button>
      {open ? (
        <div id={id} role="dialog" aria-label={presentation.popoverTitle}>
          <b>{presentation.popoverTitle}</b>
          <p>{presentation.popoverSummary}</p>
          {presentation.includedComponents.length > 0 ? (
            <>
              <strong className="finance-fidelity-partial-tax-included">
                Included / known ({presentation.includedComponents.length})
              </strong>
              <ul>
                {presentation.includedComponents.map((component) => (
                  <li key={component.id}>
                    <span>{component.shortLabel}</span>: <b>{component.formattedValue}</b>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <strong>Unavailable ({presentation.unavailableComponents.length})</strong>
          <ul>
            {presentation.unavailableComponents.map((component) => (
              <li key={component.id}>{component.shortLabel}</li>
            ))}
          </ul>
          <button
            type="button"
            className="finance-fidelity-partial-tax-dismiss"
            onClick={closeAndRestoreFocus}
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}
export function FinanceTakeHomePaySavingsCalculator({ surface, governedRuleset }: { surface: Surface; governedRuleset?: TakeHomeTaxRuleset | null }) { const { tier } = useEffectiveSubscriptionTier(); return <Calculator governedRuleset={governedRuleset} surface={surface} tier={surface === "visitor" ? "free" : tier} />; }

type ActiveScenarioBinding = Readonly<{
  scenarioId: string;
  scenarioName: string;
  updatedAt: string;
  savedTaxYear: number;
  savedVersion: string;
  savedInput: TakeHomePaySavingsScenarioInput;
  savedRuleset: RulesetProvenanceSummary;
}>;

type CalculatorRulesetState =
 | { readonly kind: "active"; readonly activeScenario?: ActiveScenarioBinding }
 | { readonly kind: "historical"; readonly scenarioId: string; readonly scenarioName: string; readonly updatedAt: string; readonly savedInput: TakeHomePaySavingsScenarioInput; readonly savedRuleset: RulesetProvenanceSummary; readonly ruleset: TakeHomeTaxRuleset }
 | { readonly kind: "recalculated"; readonly scenarioId: string; readonly scenarioName: string; readonly updatedAt: string; readonly savedInput: TakeHomePaySavingsScenarioInput; readonly savedRuleset: RulesetProvenanceSummary; readonly originalTaxYear: number; readonly originalVersion: string };

const toActiveScenarioBinding = (scenario: SavedScenario): ActiveScenarioBinding => {
  const savedRuleset = extractSavedScenarioRulesetIdentity(scenario);
  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    updatedAt: scenario.updatedAt ?? scenario.createdAt,
    savedTaxYear: savedRuleset.taxYear,
    savedVersion: savedRuleset.rulesetVersion,
    savedInput: scenario.input,
    savedRuleset,
  };
};

function Calculator({ surface, tier, governedRuleset }: { surface: Surface; tier: SubscriptionTier; governedRuleset?: TakeHomeTaxRuleset | null }) {
 const visitor = surface === "visitor", pro = !visitor && canAccessFinanceTakeHomePayDetails(tier), power = pro && tier === "power", expensesEnabled = !visitor;
 const [displayPeriod,setDisplayPeriod]=useState<TakeHomePayDisplayPeriod>("yearly"),[keyboardFocus,setKeyboardFocus]=useState(false);
 const latestRuleset = governedRuleset ?? getTakeHomePayRuleset(2026);
 const [loadedRulesetState, setLoadedRulesetState] = useState<CalculatorRulesetState>({ kind: "active" });
 const activeRuleset = loadedRulesetState.kind === "historical" ? loadedRulesetState.ruleset : latestRuleset;
 const effectiveTaxYear = activeRuleset?.year ?? 2026;
 const activeRulesetLabel = activeRuleset ? formatTaxRulesetVersionLabel(activeRuleset.year, activeRuleset.provenance.version) : "Tax Year 2026";
 const isHistoricalView = loadedRulesetState.kind === "historical";
 useEffect(()=>{const keyboard=(event:KeyboardEvent)=>{if(event.key==="Tab")setKeyboardFocus(true)},pointer=()=>setKeyboardFocus(false);document.addEventListener("keydown",keyboard);document.addEventListener("pointerdown",pointer);return()=>{document.removeEventListener("keydown",keyboard);document.removeEventListener("pointerdown",pointer)};},[]);
  const [income,setIncome]=useState("0.00"),[second,setSecond]=useState(""),[state,setState]=useState(""),[filing,setFiling]=useState<FilingStatus|"">(""),[housing,setHousing]=useState(""),[other,setOther]=useState("");
  const [children,setChildren]=useState(""),[otherDependents,setOtherDependents]=useState(""),[dependentEligibility,setDependentEligibility]=useState<"CONFIRMED_ELIGIBLE"|"CONFIRMED_NONE"|"UNKNOWN">("UNKNOWN"),[zip,setZip]=useState(""),[county,setCounty]=useState(""),[city,setCity]=useState(""),[workState,setWorkState]=useState(""),[fullYearResident,setFullYearResident]=useState<boolean|undefined>(undefined),[residencyReconfirmationReason,setResidencyReconfirmationReason]=useState<"state"|"taxYear"|null>(null),[earner1Employment,setEarner1Employment]=useState<"PRIVATE_SECTOR_W2"|"FEDERAL_GOVERNMENT_W2"|"STATE_OR_LOCAL_GOVERNMENT_W2"|"OTHER_OR_UNKNOWN">("OTHER_OR_UNKNOWN"),[earner2Employment,setEarner2Employment]=useState<"PRIVATE_SECTOR_W2"|"FEDERAL_GOVERNMENT_W2"|"STATE_OR_LOCAL_GOVERNMENT_W2"|"OTHER_OR_UNKNOWN">("OTHER_OR_UNKNOWN");
  const residencyControlRef = useRef<HTMLFieldSetElement | null>(null);
  const selectedStatePacket = useMemo(
    () => activeRuleset?.stateIncomeTaxRulesets?.find((packet) => packet.stateCode === state) ?? null,
    [activeRuleset, state],
  );
  const selectedStateLabel = useMemo(
    () => SUPPORTED_WAGE_TAX_JURISDICTIONS.find((item) => item.code === state)?.label ?? state,
    [state],
  );
  const isSupportedNoIncomeTaxState = Boolean(
    selectedStatePacket &&
      selectedStatePacket.runtimeAuthorization === "AUTHORIZED" &&
      selectedStatePacket.authorityStatus === "NO_STATE_INCOME_TAX" &&
      selectedStatePacket.rateModel.kind === "none" &&
      selectedStatePacket.taxBase === "NONE",
  );
  const requiresResidencyConfirmation = Boolean(
    selectedStatePacket &&
      selectedStatePacket.runtimeAuthorization === "AUTHORIZED" &&
      !isSupportedNoIncomeTaxState,
  );
  const residencyPromptNeeded = Boolean(state && requiresResidencyConfirmation && fullYearResident !== true);
  const handleResidenceStateChange = (nextState: string) => {
    if (nextState !== state) {
      setResidencyReconfirmationReason(fullYearResident !== undefined ? "state" : null);
      setFullYearResident(undefined);
    }
    setState(nextState);
  };
  const jumpToResidencyConfirmation = () => {
    setSections((current) => ({ ...current, household: true }));
    window.requestAnimationFrame(() => {
      residencyControlRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      residencyControlRef.current?.focus();
    });
  };
  const [stateSpecificDraft, setStateSpecificDraft] = useState<StateSpecificInputDraft>(EMPTY_STATE_SPECIFIC_INPUT_DRAFT);
  const [reconfirmationRequiredKeys, setReconfirmationRequiredKeys] = useState<readonly StateSpecificInputKey[]>([]);
 const [expenses,setExpenses]=useState<Record<Expense,string>>({food:"",transportation:"",utilities:"",childcare:"",healthcare:"",other:""});
  const [sections,setSections]=useState({income:true,household:false,housing:false,expenses:false}),[advancedOpen,setAdvancedOpen]=useState(false),[expensesComplete,setExpensesComplete]=useState(false),[touchedCore,setTouchedCore]=useState({income:false,state:false,filing:false});
 const resolvedStateInputs = useMemo(() => {
   const parsedChildren = children.trim() === "" ? 0 : Number(children);
   const parsedOtherDeps = otherDependents.trim() === "" ? 0 : Number(otherDependents);
   const safeChildren = Number.isSafeInteger(parsedChildren) && parsedChildren >= 0 ? parsedChildren : 0;
   const safeOtherDeps = Number.isSafeInteger(parsedOtherDeps) && parsedOtherDeps >= 0 ? parsedOtherDeps : 0;
   return resolveApplicableStateInputs({
     packets: activeRuleset?.stateIncomeTaxRulesets ?? [],
     stateCodes: state ? [state] : [],
     taxYear: effectiveTaxYear,
     filingStatus: filing || undefined,
     qualifyingDependentCount: safeChildren + safeOtherDeps,
     qualifyingChildCount: safeChildren,
     earnerCount: pro && second.trim() ? 2 : 1,
     userEntitlementTier: visitor ? "free" : tier,
     includeUnauthorizedPackets: false,
   });
 }, [activeRuleset, state, effectiveTaxYear, filing, children, otherDependents, pro, second, visitor, tier]);
 const parsedStateInputs = useMemo(() => {
   const parsedChildren = children.trim() === "" ? 0 : Number(children);
   const parsedOtherDeps = otherDependents.trim() === "" ? 0 : Number(otherDependents);
   const safeChildren = Number.isSafeInteger(parsedChildren) && parsedChildren >= 0 ? parsedChildren : 0;
   const safeOtherDeps = Number.isSafeInteger(parsedOtherDeps) && parsedOtherDeps >= 0 ? parsedOtherDeps : 0;
   const primaryWages = cents(income) ?? (0 as MoneyCents);
   const secondWages = pro && second.trim() ? (cents(second) ?? undefined) : undefined;
   return draftToStateSpecificInputBundle(stateSpecificDraft, resolvedStateInputs.fields, {
     taxYear: effectiveTaxYear,
     qualifyingDependentCount: safeChildren + safeOtherDeps,
     qualifyingChildCount: safeChildren,
     earnerWagesCents: secondWages !== undefined ? [primaryWages, secondWages] : [primaryWages],
   });
 }, [stateSpecificDraft, resolvedStateInputs.fields, effectiveTaxYear, children, otherDependents, income, pro, second]);
 useEffect(() => {
   if (
     parsedStateInputs.hasMissingAdvancedRequired ||
     reconfirmationRequiredKeys.some((key) =>
       resolvedStateInputs.advancedTaxDetailsFields.some((field) => field.key === key),
     )
   ) {
     setAdvancedOpen(true);
   }
 }, [parsedStateInputs.hasMissingAdvancedRequired, reconfirmationRequiredKeys, resolvedStateInputs.advancedTaxDetailsFields]);
 const handleStateSpecificDraftChange = (nextDraft: StateSpecificInputDraft) => {
   setStateSpecificDraft(nextDraft);
   setReconfirmationRequiredKeys((current) => {
     if (current.length === 0) return current;
     return current.filter((key) => {
       const householdVal = nextDraft.household[key as HouseholdStateSpecificInputKey];
       if (householdVal !== undefined && householdVal.trim() !== "" && householdVal.trim().toUpperCase() !== "UNKNOWN") {
         return false;
       }
       const earnerEntered = nextDraft.earners.some((earner) => {
         const val = earner[key as EarnerStateSpecificInputKey];
         return val !== undefined && val.trim() !== "";
       });
       return !earnerEntered;
     });
   });
 };
 const parsed=useMemo(()=>{const coreReady=income.trim()!==""&&filing!=="";if(!coreReady)return {initial:true as const};const primary=cents(income),two=second.trim()?cents(second):undefined,home=housing.trim()?cents(housing):undefined,basic=other.trim()?cents(other):undefined,detail=Object.values(expenses).map(raw=>raw.trim()?cents(raw):undefined),childCount=children.trim()===""?undefined:Number(children),otherDependentCount=otherDependents.trim()===""?undefined:Number(otherDependents); if(primary===null||two===null||home===null||basic===null||detail.some(v=>v===null)) return { error:"Enter non-negative dollar amounts with no more than two decimal places." }; if((childCount!==undefined&&(!Number.isSafeInteger(childCount)||childCount<0))||(otherDependentCount!==undefined&&(!Number.isSafeInteger(otherDependentCount)||otherDependentCount<0))) return {error:"Dependent counts must be non-negative whole numbers."}; if(!parsedStateInputs.ok) return { error: parsedStateInputs.firstError }; const enteredLiving=detail.reduce((sum,value)=>sum+(value??0),0) as MoneyCents;const hasExpenses=Boolean(housing.trim()||other.trim()||Object.values(expenses).some(value=>value.trim()));const canEstimateSavings=expensesEnabled;const calculationInput = {taxYear:effectiveTaxYear,filingStatus:filing as FilingStatus,stateCode:state,earner1AnnualW2IncomeCents:primary,earner2AnnualW2IncomeCents:pro&&two!==undefined?two:undefined,monthlyHousingCents:home,monthlyLivingExpensesCents:pro?enteredLiving:basic,qualifyingChildrenUnder17:childCount,otherQualifyingDependents:otherDependentCount,dependentCreditEligibility:dependentEligibility,residenceZipCode:zip,residenceCounty:county,residenceCity:city,workStateCode:workState||undefined,...(typeof fullYearResident==="boolean"?{fullYearResidentConfirmed:fullYearResident}:{}),earner1EmploymentClassification:earner1Employment,earner2EmploymentClassification:pro&&two!==undefined?earner2Employment:undefined,...(parsedStateInputs.bundle?{stateSpecificInputs:parsedStateInputs.bundle}:{})};
 const result = activeRuleset?.stateIncomeTaxRulesets
   ? calculateTakeHomePayWithTrustedAuthorizationProvider(calculationInput, NO_TRUSTED_TAX_AUTHORIZATION, activeRuleset)
   : calculateTakeHomePay(calculationInput, activeRuleset?{rulesetOverride:activeRuleset}:undefined);
 return { home, living: pro ? enteredLiving : basic, hasExpenses, canEstimateSavings, result };},[income,second,state,filing,housing,other,expenses,pro,expensesEnabled,children,otherDependents,dependentEligibility,zip,county,city,workState,fullYearResident,earner1Employment,earner2Employment,effectiveTaxYear,activeRuleset,parsedStateInputs]);
 const localCalc = "result" in parsed ? parsed.result : null;
 const scenarioInput:TakeHomePaySavingsScenarioInput|null=localCalc?.status==="ok"&&parsedStateInputs.ok?{taxYear:effectiveTaxYear,filingStatus:filing as FilingStatus,stateCode:state,earner1AnnualW2IncomeCents:cents(income)??0,earner2AnnualW2IncomeCents:pro&&second.trim()?parseOptionalNonNegativeMoney(second):null,monthlyHousingCents:parsed.home??0,monthlyLivingExpensesCents:parsed.living??0,expenseBreakdownCents:pro?{food:parseOptionalNonNegativeMoney(expenses.food)??0,transportation:parseOptionalNonNegativeMoney(expenses.transportation)??0,utilities:parseOptionalNonNegativeMoney(expenses.utilities)??0,childcare:parseOptionalNonNegativeMoney(expenses.childcare)??0,healthcare:parseOptionalNonNegativeMoney(expenses.healthcare)??0,other:parseOptionalNonNegativeMoney(expenses.other)??0}:{food:0,transportation:0,utilities:0,childcare:0,healthcare:0,other:parsed.living??0},qualifyingChildrenUnder17:children.trim()?Number(children):undefined,otherQualifyingDependents:otherDependents.trim()?Number(otherDependents):undefined,dependentCreditEligibility:dependentEligibility,residenceZipCode:zip,residenceCounty:county,residenceCity:city,workStateCode:workState||undefined,...(typeof fullYearResident==="boolean"?{fullYearResidentConfirmed:fullYearResident}:{}),earner1EmploymentClassification:earner1Employment,earner2EmploymentClassification:pro&&second.trim()?earner2Employment:undefined,...(parsedStateInputs.bundle?{stateSpecificInputs:parsedStateInputs.bundle}:{})}:null;
 const requestBody = !visitor && scenarioInput && activeRuleset?.stateIncomeTaxRulesets && activeRuleset.canonicalSha256
   ? JSON.stringify({
       input: scenarioInput,
       rulesetSha256: activeRuleset.canonicalSha256,
       scenarioId: loadedRulesetState.kind === "historical" ? loadedRulesetState.scenarioId : undefined,
     })
   : null;
 const calculationRequest = useMemo(() => requestBody ? { body: requestBody } : null, [requestBody]);
 const [serverCalculation, setServerCalculation] = useState<{
   request: NonNullable<typeof calculationRequest>;
   result: NonNullable<typeof localCalc>;
 } | null>(null);
 useEffect(() => {
   if (!calculationRequest) return;
   const controller = new AbortController();
   const timer = window.setTimeout(async () => {
     try {
       const response = await fetch("/api/finance/take-home-pay-savings/calculate", {
         method: "POST",
         headers: { "Content-Type": "application/json" },
         body: calculationRequest.body,
         cache: "no-store",
         signal: controller.signal,
       });
       if (!response.ok || controller.signal.aborted) return;
       const payload = await response.json() as { result: NonNullable<typeof localCalc> };
       if (!controller.signal.aborted) setServerCalculation({ request: calculationRequest, result: payload.result });
     } catch {
       // While the server calculation is unavailable, the local preview excludes state authorization.
     }
   }, 250);
   return () => {
     window.clearTimeout(timer);
     controller.abort();
   };
 }, [calculationRequest]);
 const calc = serverCalculation?.request === calculationRequest ? serverCalculation.result : localCalc;
 const value = calc?.status === "ok" ? calc.value : null;
 const error = "error" in parsed ? parsed.error : calc?.status !== "ok" ? calc?.errors[0]?.message : null;
 const payrollTaxes=value?(value.socialSecurityTaxCents+value.medicareTaxCents+value.additionalMedicareTaxCents) as MoneyCents:0 as MoneyCents;
 const stateLocalPresentation=value?buildStateLocalTaxPresentation(value,displayPeriod,state):null;
 const display=(annualCents:MoneyCents)=>displayPeriodAmount(annualCents,displayPeriod);
  const complete=value?.completeTotalsAvailable===true&&value.annualTakeHomeCents!==null&&value.annualSavingsCents!==null&&value.savingsRateBasisPoints!==null&&expensesComplete===true;
 const reset=()=>{setIncome("0.00");setSecond("");setState("");setFiling("");setHousing("");setOther("");setChildren("");setOtherDependents("");setDependentEligibility("UNKNOWN");setZip("");setCounty("");setCity("");setWorkState("");setFullYearResident(undefined);setResidencyReconfirmationReason(null);setEarner1Employment("OTHER_OR_UNKNOWN");setEarner2Employment("OTHER_OR_UNKNOWN");setStateSpecificDraft(EMPTY_STATE_SPECIFIC_INPUT_DRAFT);setReconfirmationRequiredKeys([]);setExpenses({food:"",transportation:"",utilities:"",childcare:"",healthcare:"",other:""});setExpensesComplete(false);setAdvancedOpen(false);setTouchedCore({income:false,state:false,filing:false});setSections({income:true,household:false,housing:false,expenses:false});setLoadedRulesetState({kind:"active"});};
 const switchToLatestRules=()=>{if(loadedRulesetState.kind==="historical"&&latestRuleset&&loadedRulesetState.ruleset.year!==latestRuleset.year){if(fullYearResident!==undefined){setResidencyReconfirmationReason("taxYear");}setFullYearResident(undefined);if(parsedStateInputs.ok&&parsedStateInputs.bundle){const rolled=stripTimeSensitiveInputsOnTaxYearChange(latestRuleset.stateIncomeTaxRulesets??[],latestRuleset.year,parsedStateInputs.bundle);setStateSpecificDraft(stateSpecificInputBundleToDraft(rolled.bundle));setReconfirmationRequiredKeys(rolled.clearedKeys);}}setLoadedRulesetState((current)=>current.kind==="historical"?{kind:"recalculated",scenarioId:current.scenarioId,scenarioName:current.scenarioName,updatedAt:current.updatedAt,savedInput:current.savedInput,savedRuleset:current.savedRuleset,originalTaxYear:current.ruleset.year,originalVersion:current.ruleset.provenance.version}:{kind:"active"});};
 const enteredExpenseDetails=(pro?[{key:"housing" as const,label:"Housing",value:cents(housing)??0,entered:housing.trim()!==""},...Object.entries(expenses).map(([key,raw])=>({key:key as Expense,label:expenseLabels[key as Expense],value:cents(raw)??0,entered:raw.trim()!==""}))]:[{key:"housing" as const,label:"Housing",value:cents(housing)??0,entered:housing.trim()!==""},{key:"other" as const,label:"Other living expenses",value:cents(other)??0,entered:other.trim()!==""}]);const monthlyDetails=enteredExpenseDetails.map(item=>({key:item.key,label:item.label,value:item.value}));
 const details=enteredExpenseDetails.map(item=>({...item,value:displayPeriod==="yearly"?item.value*12:item.value}));
 const expenseTotal=details.reduce((sum,item)=>sum+item.value,0) as number, conic=details.length&&expenseTotal>0?`conic-gradient(${details.reduce<{part:string[];at:number}>((chart,item)=>{const next=chart.at+(expenseTotal?item.value/expenseTotal*100:0);chart.part.push(`${expenseColors[item.key]} ${chart.at}% ${next}%`);chart.at=next;return chart;},{part:[],at:0}).part.join(",")})`:"#edf2f8";
 const expenseBreakdown=details.length?<ExpenseBreakdown details={details} expenseTotal={expenseTotal} conic={conic} period={displayPeriod}/>:null;
 const completeInsights=complete&&value?buildCompleteTaxInsights({annualHouseholdIncomeCents:value.annualHouseholdIncomeCents,annualTakeHomeCents:value.annualTakeHomeCents!,monthlyTakeHomeCents:value.monthlyTakeHomeCents!,savingsRateBasisPoints:value.savingsRateBasisPoints!,monthlyHousingCents:(parsed.home??0) as MoneyCents,expenses:monthlyDetails,displayPeriod}):null;
 const knownTaxInsights=value?.knownTaxEstimateAvailable&&value.annualKnownTaxTakeHomeCents!==null&&value.monthlyKnownTaxTakeHomeCents!==null&&value.knownTaxSavingsRateBasisPoints!==null?buildKnownTaxInsights({annualHouseholdIncomeCents:value.annualHouseholdIncomeCents,annualTakeHomeCents:value.annualKnownTaxTakeHomeCents,monthlyTakeHomeCents:value.monthlyKnownTaxTakeHomeCents,savingsRateBasisPoints:value.knownTaxSavingsRateBasisPoints,monthlyHousingCents:(parsed.home??0) as MoneyCents,expenses:monthlyDetails,displayPeriod}):null;
 const sourceDisclosure=<details id="calculation-sources" className="finance-fidelity-source"><summary>{activeRulesetLabel} · Sources &amp; assumptions</summary><div><p>Active tax rules: <strong>{activeRulesetLabel}</strong>{activeRuleset?` (${activeRuleset.provenance.source})`:""}.</p><p>Modeled taxes are federal income tax, Social Security, Medicare, Additional Medicare, state individual wage-income tax, verified mandatory employee-paid state payroll tax, local individual wage-income tax, and verified mandatory local employee payroll tax. State and local rules come from their relevant government authorities, not the IRS.</p><p>Estimate only. Excludes credits, itemized deductions, optional employer benefits, voluntary payroll deductions, retirement or HSA contributions, employer-specific deductions, and any unavailable modeled tax component.</p>{value?<p className="finance-fidelity-source-attribution">Tax component sources: State income: {value.taxComponentAvailability.stateIncomeTax.source}. State payroll: {value.taxComponentAvailability.stateEmployeePayrollTax.source}. Local income: {value.taxComponentAvailability.localIncomeTax.source}. Local payroll: {value.taxComponentAvailability.localEmployeePayrollTax.source}.</p>:null}</div></details>;
 const calculationExplanation=<CalculationTooltip/>;
 const activeScenarioSnapshot=loadedRulesetState.kind==="active"?(loadedRulesetState.activeScenario?{scenarioId:loadedRulesetState.activeScenario.scenarioId,scenarioName:loadedRulesetState.activeScenario.scenarioName,savedInput:loadedRulesetState.activeScenario.savedInput,savedRuleset:loadedRulesetState.activeScenario.savedRuleset}:null):{scenarioId:loadedRulesetState.scenarioId,scenarioName:loadedRulesetState.scenarioName,savedInput:loadedRulesetState.savedInput,savedRuleset:loadedRulesetState.savedRuleset};
 const activeScenarioIndicator=pro?deriveActiveScenarioIndicator(activeScenarioSnapshot,scenarioInput,extractActiveRulesetIdentity(activeRuleset)):null;
 const previewPrimary=(cents(income)??0) as MoneyCents,previewSecond=(pro&&second.trim()?cents(second)??0:0) as MoneyCents,previewGross=(previewPrimary+previewSecond) as MoneyCents,previewRules=activeRuleset,previewPayroll=previewRules?(Math.round(Math.min(previewPrimary,previewRules.socialSecurityWageBaseCents)*previewRules.socialSecurityRateBasisPoints/10_000)+Math.round(Math.min(previewSecond,previewRules.socialSecurityWageBaseCents)*previewRules.socialSecurityRateBasisPoints/10_000)+Math.round(previewGross*previewRules.medicareRateBasisPoints/10_000)) as MoneyCents:0 as MoneyCents;const optionalHousehold=Boolean(children||otherDependents||zip||county||city||workState||typeof fullYearResident==="boolean"||dependentEligibility!=="UNKNOWN"||earner1Employment!=="OTHER_OR_UNKNOWN"||earner2Employment!=="OTHER_OR_UNKNOWN"||hasPopulatedStateSpecificDraft(stateSpecificDraft));const optionalHousing=Boolean(housing||other);const optionalExpenses=Object.values(expenses).some(Boolean);const canEstimateSavings="canEstimateSavings" in parsed&&parsed.canEstimateSavings;const inputs=<section className="finance-fidelity-inputs"><Step n={1} title="Income & tax information" copy="Tell us about your income and tax situation." open={sections.income} setOpen={open=>setSections(current=>({...current,income:open}))}><Field id={`${surface}-annual-income`} label={pro?"Primary earner annual W-2 income":"Annual W-2 income"} value={income} set={setIncome} required invalid={touchedCore.income&&income.trim()===""} onBlur={()=>setTouchedCore(current=>({...current,income:true}))} help="Enter annual gross W-2 wages before federal and payroll tax withholding."/>{pro&&<Field id="second-earner-income" label="Second earner annual W-2 income" value={second} set={setSecond} hint="Optional. Payroll tax is calculated per earner." placeholder="Optional"/>}<div className="finance-fidelity-two"><label><span>Residence state<sup className="finance-fidelity-required" aria-hidden="true">*</sup></span><select id={`${surface}-state`} value={state} required aria-required="true" aria-invalid={touchedCore.state&&state===""||undefined} onBlur={()=>setTouchedCore(current=>({...current,state:true}))} onChange={e=>handleResidenceStateChange(e.target.value)}> <option value="">Select state</option>{SUPPORTED_WAGE_TAX_JURISDICTIONS.map(item=><option key={item.code} value={item.code}>{item.label}</option>)}</select></label><label><span>Filing status<sup className="finance-fidelity-required" aria-hidden="true">*</sup></span><select id={`${surface}-filing-status`} value={filing} required aria-required="true" aria-invalid={touchedCore.filing&&filing===""||undefined} onBlur={()=>setTouchedCore(current=>({...current,filing:true}))} onChange={e=>setFiling(e.target.value as FilingStatus|"")}><option value="">Select status</option>{FILING_STATUSES.map(item=><option key={item} value={item}>{labels[item]}</option>)}</select></label></div><p className="finance-fidelity-required-note">* Required fields</p></Step><Step n={2} title="Household & location" copy="Personalize your tax estimate." open={sections.household} setOpen={open=>setSections(current=>({...current,household:open}))} optional populated={optionalHousehold}><fieldset ref={residencyControlRef} tabIndex={-1} className="finance-fidelity-field" data-testid="full-year-residency-control" style={{border:"1px solid #d7e4f2",borderRadius:"0.55rem",padding:"0.55rem 0.65rem",background:"#f8fbff",marginTop:"0.52rem"}}><legend style={{fontSize:"0.75rem",fontWeight:700,color:"#132a50",padding:"0 0.25rem"}}>{state?`Full-year resident of ${selectedStateLabel}?`:"Full-year resident of selected state?"}</legend><p style={{margin:"0.15rem 0 0.45rem",fontSize:"0.71rem",color:"#4d6484",lineHeight:1.35}}>Were you a resident of this state for the entire selected tax year?</p><div role="radiogroup" aria-label={state?`Full-year resident of ${selectedStateLabel}?`:"Full-year resident of selected state?"} style={{display:"inline-flex",gap:"0.4rem",flexWrap:"wrap"}}><button type="button" role="radio" aria-checked={fullYearResident===true} data-testid="full-year-residency-yes" onClick={()=>{setFullYearResident(true);setResidencyReconfirmationReason(null);}} style={{minHeight:"2rem",minWidth:"4.25rem",padding:"0.28rem 0.75rem",borderRadius:"0.42rem",border:fullYearResident===true?"1px solid #0e58b5":"1px solid #bfd2e8",background:fullYearResident===true?"#0e58b5":"#ffffff",color:fullYearResident===true?"#ffffff":"#1e3a5f",fontSize:"0.76rem",fontWeight:700,cursor:"pointer"}}>Yes</button><button type="button" role="radio" aria-checked={fullYearResident===false} data-testid="full-year-residency-no" onClick={()=>{setFullYearResident(false);setResidencyReconfirmationReason(null);}} style={{minHeight:"2rem",minWidth:"4.25rem",padding:"0.28rem 0.75rem",borderRadius:"0.42rem",border:fullYearResident===false?"1px solid #334e70":"1px solid #bfd2e8",background:fullYearResident===false?"#334e70":"#ffffff",color:fullYearResident===false?"#ffffff":"#1e3a5f",fontSize:"0.76rem",fontWeight:700,cursor:"pointer"}}>No</button></div>{residencyReconfirmationReason?<p className="finance-fidelity-eligibility-action" role="status" data-testid="residency-reconfirmation-notice">{residencyReconfirmationReason==="taxYear"?"Tax year changed — please reconfirm full-year residency if applicable.":"Residence state changed — please reconfirm full-year residency if applicable."}</p>:null}{requiresResidencyConfirmation&&fullYearResident!==true?<p className="finance-fidelity-eligibility-action" role="status" data-testid="residency-required-inline-note">{fullYearResident===false?"Full-year residency is not confirmed. State income tax remains unavailable because part-year and nonresident rules are not yet supported.":`Confirm full-year residency for ${selectedStateLabel} to calculate state income tax.`}</p>:null}</fieldset>{pro?<><div className="finance-fidelity-two"><label><span>Children under 17</span><input inputMode="numeric" value={children} onChange={event=>setChildren(event.target.value.replace(/[^0-9]/g,""))} placeholder="Optional"/></label><label><span>Other dependents</span><input inputMode="numeric" value={otherDependents} onChange={event=>setOtherDependents(event.target.value.replace(/[^0-9]/g,""))} placeholder="Optional"/></label></div>{(children||otherDependents)&&dependentEligibility==="UNKNOWN"?<p className="finance-fidelity-eligibility-action">Confirm federal dependent-credit eligibility in Advanced tax details.</p>:null}{reconfirmationRequiredKeys.length>0&&resolvedStateInputs.fields.length>0?<p className="finance-fidelity-eligibility-action" role="status" data-testid="state-inputs-reconfirmation-banner">Tax year changed — please reconfirm time-sensitive state tax details before saving.</p>:null}<StateSpecificTaxInputs fields={resolvedStateInputs.inlineHouseholdDependentFields} draft={stateSpecificDraft} onChange={handleStateSpecificDraftChange} errorsByFieldKey={parsedStateInputs.errorsByFieldKey} reconfirmationRequiredKeys={reconfirmationRequiredKeys} idPrefix="take-home-inline-state" /><div className="finance-fidelity-two"><label><span>ZIP code</span><input inputMode="numeric" value={zip} onChange={event=>setZip(event.target.value.replace(/[^0-9-]/g,""))} placeholder="Optional"/></label><label><span>County</span><input value={county} onChange={event=>setCounty(event.target.value)} placeholder="Optional"/></label></div><label className="finance-fidelity-field"><span>City / Municipality</span><input value={city} onChange={event=>setCity(event.target.value)} placeholder="Optional"/></label><div className="finance-fidelity-location-note">Local tax calculation is not yet supported.</div><details className="finance-fidelity-advanced" open={advancedOpen} onToggle={event=>setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}><summary><span>Advanced tax details</span><b aria-hidden="true">{advancedOpen?"−":"+"}</b></summary><div><label className="finance-fidelity-field"><span>Dependent-credit eligibility</span><select value={dependentEligibility} onChange={event=>setDependentEligibility(event.target.value as typeof dependentEligibility)}><option value="UNKNOWN">Unknown — show tax before credits</option><option value="CONFIRMED_ELIGIBLE">Confirmed eligible</option><option value="CONFIRMED_NONE">Confirmed no qualifying dependents</option></select></label><div className="finance-fidelity-two"><label><span>Work state</span><select value={workState} onChange={event=>setWorkState(event.target.value)}><option value="">Unknown / not confirmed</option>{SUPPORTED_WAGE_TAX_JURISDICTIONS.map(item=><option key={item.code} value={item.code}>{item.label}</option>)}</select></label><label><span>Primary employment</span><select value={earner1Employment} onChange={event=>setEarner1Employment(event.target.value as typeof earner1Employment)}><option value="OTHER_OR_UNKNOWN">Other or unknown</option><option value="PRIVATE_SECTOR_W2">Private-sector W-2</option><option value="FEDERAL_GOVERNMENT_W2">Federal government W-2</option><option value="STATE_OR_LOCAL_GOVERNMENT_W2">State/local government W-2</option></select></label></div>{second.trim()?<label className="finance-fidelity-field"><span>Second employment</span><select value={earner2Employment} onChange={event=>setEarner2Employment(event.target.value as typeof earner2Employment)}><option value="OTHER_OR_UNKNOWN">Other or unknown</option><option value="PRIVATE_SECTOR_W2">Private-sector W-2</option><option value="FEDERAL_GOVERNMENT_W2">Federal government W-2</option><option value="STATE_OR_LOCAL_GOVERNMENT_W2">State/local government W-2</option></select></label>:null}<StateSpecificTaxInputs fields={resolvedStateInputs.advancedTaxDetailsFields} draft={stateSpecificDraft} onChange={handleStateSpecificDraftChange} errorsByFieldKey={parsedStateInputs.errorsByFieldKey} reconfirmationRequiredKeys={reconfirmationRequiredKeys} idPrefix="take-home-advanced-state" /></div></details></>:<><div className="finance-fidelity-location-note">Local tax calculation is not yet supported.</div>{resolvedStateInputs.hasEntitlementGatedRequiredInputs?<StateSpecificTaxInputs fields={resolvedStateInputs.fields.filter(field=>field.blockedByEntitlement)} draft={stateSpecificDraft} onChange={handleStateSpecificDraftChange} idPrefix="take-home-gated-state" />:null}</>}</Step><Step n={3} title={pro?"Housing costs":"Your living costs (monthly)"} copy={pro?"Enter your current recurring housing cost.":"Add your estimated monthly expenses."} open={sections.housing} setOpen={open=>setSections(current=>({...current,housing:open}))} optional populated={optionalHousing}>{pro?<Field id="housing-cost" label="Monthly housing cost" value={housing} set={setHousing}/>:<><Field id="housing-cost" label="Housing cost (rent / mortgage)" value={housing} set={setHousing}/><Field id="other-expenses" label="Other living expenses" value={other} set={setOther} hint="Includes food, transportation, utilities, insurance, healthcare, and more."/></>}{(optionalHousing||optionalExpenses)?<label className="finance-fidelity-checkbox finance-fidelity-expense-confirmation"><input type="checkbox" checked={expensesComplete} onChange={event=>setExpensesComplete(event.target.checked)}/><span>These are my complete monthly expense estimate.</span></label>:null}</Step>{pro?<Step n={4} title="Other living expenses (monthly)" copy="Add your typical monthly expenses." open={sections.expenses} setOpen={open=>setSections(current=>({...current,expenses:open}))} optional populated={optionalExpenses}><div className="finance-fidelity-expenses">{Object.entries(expenses).map(([key,raw])=><Field key={key} id={`expense-${key}`} label={expenseLabels[key as Expense]} value={raw} set={next=>setExpenses(old=>({...old,[key]:next}))}/>)}</div></Step>:null}<button type="button" className="finance-calc-reset btn-secondary" onClick={reset}><span>Reset all</span></button>{activeScenarioIndicator?<div className={rulesetBannerStyles.activeScenarioIndicator} role="status" data-testid="active-scenario-indicator" data-scenario-status={activeScenarioIndicator.status}><div className={rulesetBannerStyles.activeScenarioHeader}><svg className={rulesetBannerStyles.activeScenarioIcon} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M2.5 6.25A1.75 1.75 0 0 1 4.25 4.5h3.4l1.6 1.75h6.5a1.75 1.75 0 0 1 1.75 1.75v6.25A1.75 1.75 0 0 1 15.75 16h-11.5a1.75 1.75 0 0 1-1.75-1.75v-8Z" /></svg><div className={rulesetBannerStyles.activeScenarioCopy}><span className={rulesetBannerStyles.activeScenarioLabel}>Currently loaded scenario</span><strong className={rulesetBannerStyles.activeScenarioName} data-testid="active-scenario-indicator-name">{activeScenarioIndicator.scenarioName}</strong></div></div><span className={`${rulesetBannerStyles.activeScenarioStatus} ${activeScenarioIndicator.status==="saved"?rulesetBannerStyles.activeScenarioStatusSaved:rulesetBannerStyles.activeScenarioStatusUnsaved}`} data-testid="active-scenario-indicator-status"><span className={rulesetBannerStyles.activeScenarioStatusDot} aria-hidden="true" />{activeScenarioIndicator.statusLabel}</span></div>:null}</section>;
const dashboardGross=(value?.annualHouseholdIncomeCents??previewGross) as MoneyCents,dashboardFederal=value?.federalIncomeTaxCents??null,dashboardPayroll=(value?payrollTaxes:previewPayroll) as MoneyCents,dashboardTakeHome=value?.annualKnownTaxTakeHomeCents??(previewGross===0?0 as MoneyCents:null),dashboardPartial=Boolean(stateLocalPresentation?.hasUnavailableComponents),dashboardKnownSavings=expensesEnabled&&value&&value.annualKnownTaxSavingsCents!==null?display(value.annualKnownTaxSavingsCents):null,dashboardKnownSavingsRate=expensesEnabled&&value&&value.knownTaxSavingsRateBasisPoints!==null?value.knownTaxSavingsRateBasisPoints:null,dashboardSavings=complete&&value?display(value.annualSavingsCents!):dashboardKnownSavings,dashboardSavingsRate=complete&&value?value.savingsRateBasisPoints:dashboardKnownSavingsRate,taxDeduction=(amount:MoneyCents)=>amount===0?cash(display(amount)):`- ${cash(display(amount))}`;const results=<section className="finance-fidelity-results" aria-live="polite"><header><div className="finance-fidelity-results-label"><span className={power?"power":""}>YOUR RESULTS</span>{pro?<span className={`finance-fidelity-tier-badge ${power?"power":"pro"}`}>{power?<svg className={rulesetBannerStyles.powerLightningIcon} viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M9.4 1.2L3.1 8.8h4.2L6.6 14.8l6.3-7.6H8.7l.7-6z"/></svg>:"✦"}<span>{power?"Power":"Pro"}</span></span>:null}</div>{calculationExplanation}</header>{loadedRulesetState.kind==="historical"?<div className={rulesetBannerStyles.historicalBanner} role="status" data-testid="historical-ruleset-banner"><div className={rulesetBannerStyles.historicalBannerText}><strong>Historical Tax Rules View</strong><span>Viewing &ldquo;{loadedRulesetState.scenarioName}&rdquo; using its original {activeRulesetLabel}.</span></div><button type="button" className={rulesetBannerStyles.switchLatestButton} onClick={switchToLatestRules}>Switch to Latest Tax Rules</button></div>:null}<div className="finance-fidelity-take-home-row"><div className={rulesetBannerStyles.takeHomeHeading}><h2>Estimated Take Home</h2><p className={`${rulesetBannerStyles.rulesetSubtitle}${isHistoricalView?` ${rulesetBannerStyles.rulesetSubtitleHistorical}`:""}`} data-testid="active-tax-ruleset-label">{activeRulesetLabel}</p></div><div className="finance-fidelity-period-tabs" role="tablist" aria-label="Results period"><span className={displayPeriod==="monthly"?"is-monthly":undefined} aria-hidden="true"/>{(["yearly","monthly"] as const).map(period=><button key={period} type="button" role="tab" aria-selected={displayPeriod===period} className={displayPeriod===period?"is-active":undefined} onClick={()=>setDisplayPeriod(period)}><span>{period==="yearly"?"Yearly":"Monthly"}</span></button>)}</div></div>{error?<p className="finance-fidelity-error" role="alert">{error}</p>:null}<p className="finance-fidelity-hero">{dashboardTakeHome===null?"—":cash(display(dashboardTakeHome))}</p>{dashboardPartial?<p className="finance-fidelity-coverage-note">Based on known taxes only</p>:!filing?<p className="finance-fidelity-coverage-note">Select filing status to calculate federal income tax and a known-tax take-home amount.</p>:!state?<p className="finance-fidelity-coverage-note">Select residence state to check state and local tax coverage.</p>:null}{residencyPromptNeeded?<div role="status" data-testid="residency-contextual-prompt" style={{marginTop:"0.5rem",border:"1px solid #c7d9ee",borderRadius:"0.55rem",background:"#f4f9ff",padding:"0.55rem 0.7rem",display:"flex",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:"0.5rem",fontSize:"0.73rem",color:"#1e3a5f"}}><span>{fullYearResident===false?`Full-year residency for ${selectedStateLabel} is not confirmed. State income tax remains unavailable.`:`Full-year residency confirmation for ${selectedStateLabel} is required to estimate state income tax.`}</span><button type="button" data-testid="residency-jump-to-household" onClick={jumpToResidencyConfirmation} style={{minHeight:"1.85rem",borderRadius:"0.4rem",border:"1px solid #0e58b5",background:"#ffffff",padding:"0.25rem 0.6rem",color:"#0e58b5",fontSize:"0.72rem",fontWeight:700,cursor:"pointer"}}>Confirm in Household &amp; location</button></div>:null}<div className="finance-fidelity-summary"><div><span>Gross income</span><b>{cash(display(dashboardGross))}</b></div><div><span>Federal income tax (est.)</span><b className={dashboardFederal===null?undefined:"finance-fidelity-deduction"}>{dashboardFederal===null?"—":taxDeduction(dashboardFederal)}</b>{dashboardFederal===null?<small>Select filing status to calculate.</small>:null}</div><div><span>Social Security + Medicare</span><b className="finance-fidelity-deduction">{taxDeduction(dashboardPayroll)}</b></div><div className="finance-fidelity-state-local-card" data-state-local-status={stateLocalPresentation?.status??"UNSELECTED"}><span>State &amp; Local Taxes (est.)</span>{stateLocalPresentation&&stateLocalPresentation.hasUnavailableComponents?<StateLocalCoveragePopover presentation={stateLocalPresentation}/>:stateLocalPresentation&&stateLocalPresentation.badgeLabel?<small className="finance-fidelity-state-local-status">{stateLocalPresentation.badgeLabel}</small>:null}<b className={stateLocalPresentation?.isDeduction?"finance-fidelity-deduction":undefined}>{stateLocalPresentation?stateLocalPresentation.primaryDisplay:"—"}</b>{!stateLocalPresentation?<small>{state?"Select filing status to calculate.":"Select residence state to check coverage."}</small>:null}</div></div><details className="finance-fidelity-tax"><summary>View detailed tax breakdown</summary><dl><div><dt>Federal income tax before credits</dt><dd>{value?taxDeduction(value.federalIncomeTaxBeforeCreditsCents):"—"}</dd></div><div><dt>Social Security</dt><dd>{taxDeduction(value?value.socialSecurityTaxCents:previewRules?Math.round(Math.min(previewPrimary,previewRules.socialSecurityWageBaseCents)*previewRules.socialSecurityRateBasisPoints/10_000) as MoneyCents:0 as MoneyCents)}</dd></div><div><dt>Medicare</dt><dd>{taxDeduction(value?value.medicareTaxCents:previewRules?Math.round(previewGross*previewRules.medicareRateBasisPoints/10_000) as MoneyCents:0 as MoneyCents)}</dd></div><div><dt>Additional Medicare</dt><dd>{value?taxDeduction(value.additionalMedicareTaxCents):previewGross===0?cash(0 as MoneyCents):"—"}</dd></div>{stateLocalPresentation?stateLocalPresentation.components.map(item=><div key={item.id} className="finance-fidelity-tax-row--explained"><dt>{item.label}</dt><dd className={item.isDeduction?"finance-fidelity-deduction":item.isKnown?"finance-fidelity-tax-status finance-fidelity-tax-status--known":"finance-fidelity-tax-status"}>{item.formattedValue}</dd><dd className="finance-fidelity-tax-note">{item.explanation}</dd></div>):<><div className="finance-fidelity-tax-row--explained"><dt>State individual income tax</dt><dd className="finance-fidelity-tax-status">Unavailable</dd><dd className="finance-fidelity-tax-note">Select a residence state to check coverage.</dd></div><div className="finance-fidelity-tax-row--explained"><dt>State employee payroll tax</dt><dd className="finance-fidelity-tax-status">Unavailable</dd><dd className="finance-fidelity-tax-note">Select a residence state to check coverage.</dd></div><div className="finance-fidelity-tax-row--explained"><dt>Local income tax</dt><dd className="finance-fidelity-tax-status">Unavailable</dd><dd className="finance-fidelity-tax-note">Select a residence state to check coverage.</dd></div><div className="finance-fidelity-tax-row--explained"><dt>Local employee payroll tax</dt><dd className="finance-fidelity-tax-status">Unavailable</dd><dd className="finance-fidelity-tax-note">Select a residence state to check coverage.</dd></div></>}{value?<div><dt>Verified tax subtotal (excludes unavailable components)</dt><dd>{taxDeduction(value.verifiedTaxSubtotalCents)}</dd></div>:null}</dl></details><ExpenseBreakdown details={details} expenseTotal={expenseTotal} conic={conic} period={displayPeriod}/><p className="finance-fidelity-expense-prompt">{value&&(dashboardPartial||!expensesComplete)?<>{dashboardPartial?!expensesComplete?"Based on known taxes and entered expenses only.":"Based on known taxes only.":"Based on entered expenses only."}{!details.some(item=>item.entered)?<><br/>No expenses entered.</>:null}</>:null}</p><Savings amount={dashboardSavings} savingsRateBasisPoints={dashboardSavingsRate}/>{complete&&completeInsights?<Insights insights={completeInsights}/>:null}</section>;const publicRail=<aside className="finance-fidelity-public-rail"><div><span>FREE ACCOUNT PREVIEW</span><h2>Want to know how much you could actually save?</h2><p>Add housing and living expenses to see your estimated monthly savings and savings rate.</p><Link href="/signup" className="finance-fidelity-button">Create free account</Link><small>Already have an account? <Link href="/login">Sign in</Link></small></div><footer><span>Add housing and living costs</span><span>See monthly savings</span><span>Plan for goals</span></footer><section><span>PRO PREVIEW</span><h3>Need deeper financial modeling?</h3><p>Pro adds household-level detail and scenario-ready planning.</p><Link href="/pricing">Explore Pro</Link></section></aside>;
 const freeRail=<aside className="finance-fidelity-rail"><section className="finance-fidelity-pro-rail"><h2>Unlock more with Pro</h2><p>Get a more accurate and personalized plan with Pro.</p><Lock title="Detailed housing costs" copy="Owner-cost inputs when approved"/><Lock title="Detailed living expenses" copy="Food, utilities, transportation, childcare"/><Lock title="Compare multiple scenarios" copy="Pending approved scenario persistence"/><Link href="/pricing" className="finance-fidelity-button">Upgrade to Pro</Link><Link href="/pricing" className="finance-fidelity-text">See all Pro features</Link></section><section className="finance-fidelity-power-rail"><h2>Coming in Power</h2><p>Everything in Pro, plus AI insights.</p><Lock title="Ask IMMIFIN AI" copy="Pending approved Finance AI grounding"/><Lock title="What-if analysis" copy="Pending approved Finance AI grounding"/><Lock title="Recommendations" copy="Pending approved Finance AI grounding"/><span>Learn about Power</span></section></aside>;
 const loadScenario=(selection:LoadedSavedScenarioSelection)=>{const scenario=selection.input;setIncome(money(scenario.earner1AnnualW2IncomeCents));setSecond(scenario.earner2AnnualW2IncomeCents===null?"":money(scenario.earner2AnnualW2IncomeCents));setState(scenario.stateCode);setFiling(scenario.filingStatus);setHousing(money(scenario.monthlyHousingCents));setOther(money(scenario.monthlyLivingExpensesCents));setChildren(scenario.qualifyingChildrenUnder17===undefined?"":String(scenario.qualifyingChildrenUnder17));setOtherDependents(scenario.otherQualifyingDependents===undefined?"":String(scenario.otherQualifyingDependents));setDependentEligibility(scenario.dependentCreditEligibility??"UNKNOWN");setZip(scenario.residenceZipCode??"");setCounty(scenario.residenceCounty??"");setCity(scenario.residenceCity??"");setWorkState(scenario.workStateCode??"");setFullYearResident(typeof scenario.fullYearResidentConfirmed==="boolean"?scenario.fullYearResidentConfirmed:undefined);setResidencyReconfirmationReason(null);setEarner1Employment(scenario.earner1EmploymentClassification??"OTHER_OR_UNKNOWN");setEarner2Employment(scenario.earner2EmploymentClassification??"OTHER_OR_UNKNOWN");setStateSpecificDraft(stateSpecificInputBundleToDraft(scenario.stateSpecificInputs));setReconfirmationRequiredKeys(selection.mode==="historical"?[]:(selection.reconfirmationRequiredKeys??[]));setExpenses({food:money(scenario.expenseBreakdownCents.food),transportation:money(scenario.expenseBreakdownCents.transportation),utilities:money(scenario.expenseBreakdownCents.utilities),childcare:money(scenario.expenseBreakdownCents.childcare),healthcare:money(scenario.expenseBreakdownCents.healthcare),other:money(scenario.expenseBreakdownCents.other)});setExpensesComplete(false);const updatedAt=selection.scenario.updatedAt??selection.scenario.createdAt;const savedRuleset=extractSavedScenarioRulesetIdentity(selection.scenario);if(selection.mode==="historical"){setLoadedRulesetState({kind:"historical",scenarioId:selection.scenario.id,scenarioName:selection.scenario.name,updatedAt,savedInput:selection.scenario.input,savedRuleset,ruleset:selection.ruleset});}else if(selection.mode==="latest"){setLoadedRulesetState({kind:"recalculated",scenarioId:selection.scenario.id,scenarioName:selection.scenario.name,updatedAt,savedInput:selection.scenario.input,savedRuleset,originalTaxYear:selection.originalTaxYear,originalVersion:selection.originalVersion});}else{setLoadedRulesetState({kind:"active",activeScenario:toActiveScenarioBinding(selection.scenario)});}};
 const loadedScenarioUpdateTarget:LoadedScenarioUpdateTarget|null=loadedRulesetState.kind==="recalculated"&&latestRuleset?{scenarioId:loadedRulesetState.scenarioId,scenarioName:loadedRulesetState.scenarioName,updatedAt:loadedRulesetState.updatedAt,previousTaxYear:loadedRulesetState.originalTaxYear,previousVersion:loadedRulesetState.originalVersion,updatedTaxYear:latestRuleset.year,updatedVersion:latestRuleset.provenance.version}:loadedRulesetState.kind==="active"&&loadedRulesetState.activeScenario&&latestRuleset?{scenarioId:loadedRulesetState.activeScenario.scenarioId,scenarioName:loadedRulesetState.activeScenario.scenarioName,updatedAt:loadedRulesetState.activeScenario.updatedAt,previousTaxYear:loadedRulesetState.activeScenario.savedTaxYear,previousVersion:loadedRulesetState.activeScenario.savedVersion,updatedTaxYear:latestRuleset.year,updatedVersion:latestRuleset.provenance.version}:null;
 const setActiveSavedScenario=(saved:SavedScenario)=>setLoadedRulesetState({kind:"active",activeScenario:toActiveScenarioBinding(saved)});
 const premiumRail=<aside className="finance-fidelity-rail finance-fidelity-premium-rail"><TakeHomePaySavedScenarios input={scenarioInput} activeRuleset={latestRuleset} isHistoricalView={isHistoricalView} loadedScenarioUpdateTarget={loadedScenarioUpdateTarget} onSwitchToLatestRules={switchToLatestRules} onScenarioCreated={setActiveSavedScenario} onScenarioUpdated={setActiveSavedScenario} onScenarioSavedAsNew={setActiveSavedScenario} onScenarioRenamed={(updated)=>setLoadedRulesetState((current)=>current.kind==="active"&&current.activeScenario?.scenarioId===updated.id?{kind:"active",activeScenario:{...current.activeScenario,scenarioName:updated.name,updatedAt:updated.updatedAt??updated.createdAt}}:(current.kind==="historical"||current.kind==="recalculated")&&current.scenarioId===updated.id?{...current,scenarioName:updated.name,updatedAt:updated.updatedAt??updated.createdAt}:current)} onScenarioDeleted={(deletedId)=>setLoadedRulesetState((current)=>(current.kind==="active"&&current.activeScenario?.scenarioId===deletedId)||((current.kind==="historical"||current.kind==="recalculated")&&current.scenarioId===deletedId)?{kind:"active"}:current)} onLoad={loadScenario}/><section className="finance-fidelity-power-rail"><h2>{power?"Ask IMMIFIN AI":"Go further with Power"}</h2><p>{power?"AI insights are planned for a later release.":"Get AI insights and advanced what-if analysis."}</p><Lock title="AI finance insights" copy="Coming in a later approved release"/><Lock title="What-if analysis" copy="Coming in a later approved release"/><Lock title="Personalized suggestions" copy="Coming in a later approved release"/><span>{power?"AI coming later":"Upgrade to Power"}</span></section></aside>;
 return <section className={`finance-fidelity finance-fidelity--${visitor?"public":pro?(power?"power":"pro"):"free"}${keyboardFocus?" finance-fidelity--keyboard-focus":""}`} aria-label="Take-Home Pay and Savings calculator"><div className="finance-fidelity-layout">{inputs}{results}{visitor?publicRail:pro?premiumRail:freeRail}</div>{sourceDisclosure}</section>;
}

function Savings({amount,savingsRateBasisPoints}:{amount:MoneyCents|null;savingsRateBasisPoints:number|null}){return <div className="finance-fidelity-savings"><div><span>Estimated savings</span><b>{amount===null?"—":cash(amount)}</b></div><div><span>Savings rate</span><b>{savingsRateBasisPoints===null?"—":`${Math.round(savingsRateBasisPoints/100)}%`}</b></div></div>}
function ExpenseBreakdown({details,expenseTotal,conic,period}:{details:{key:"housing"|Expense;label:string;value:number;entered:boolean}[];expenseTotal:number;conic:string;period:TakeHomePayDisplayPeriod}){return <section className="finance-fidelity-chart"><h3>Your {period==="yearly"?"Yearly":"Monthly"} Expense Breakdown</h3><div><div className="finance-fidelity-donut" style={{background:conic}}><div><span><b>{cash(expenseTotal)}</b><small>{expenseTotal===0?"Entered expenses":"Total Expense"}</small></span></div></div><ul>{details.map(item=><li key={item.key}><i style={{background:item.entered?expenseColors[item.key]:"#cbd5e1"}}/><span>{item.label}</span><b>{cash(item.value)}</b><small>{expenseTotal&&item.entered?`${Math.round(item.value/expenseTotal*100)}%`:"—"}</small></li>)}</ul></div></section>}function Insights({insights}:{insights:TakeHomePayInsights}){return <section className="finance-fidelity-insights"><h3>{insights.title}</h3><ul>{insights.items.map(item=><li key={item}>{item}</li>)}</ul></section>}
