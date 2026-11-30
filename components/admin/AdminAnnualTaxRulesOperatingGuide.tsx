"use client";

import { useMemo, useState, type ReactNode } from "react";

type PromptStage = { title: string; description: string; prompt: string };

const SOURCES = [
  ["Federal income tax", "IRS Internal Revenue Bulletin", "https://www.irs.gov/irb", "Primary release location for revenue procedures, including annual brackets and basic standard deductions."],
  ["Federal income tax", "IRS Newsroom", "https://www.irs.gov/newsroom", "Check for annual announcements, corrections, and later amendments."],
  ["Federal income tax", "IRS Forms and Instructions", "https://www.irs.gov/forms-instructions", "Use current-year forms and instructions when they are authoritative for a modeled value."],
  ["Social Security", "SSA Contribution and Benefit Base", "https://www.ssa.gov/oact/cola/cbb.html", "Official annual Social Security wage base."],
  ["Medicare and payroll taxes", "IRS Topic No. 751", "https://www.irs.gov/taxtopics/tc751", "Employee Social Security and Medicare withholding rates and wage-base context."],
  ["Medicare and payroll taxes", "IRS Instructions for Form 8959", "https://www.irs.gov/pub/irs-pdf/i8959.pdf", "Additional Medicare Tax liability rate and filing-status thresholds; distinguish employer withholding triggers."],
  ["Supported state treatment", "Alaska Department of Revenue — Tax Division", "https://tax.alaska.gov/", "Official Alaska tax agency; research the selected year's individual wage-income-tax treatment."],
  ["Supported state treatment", "Florida Department of Revenue", "https://floridarevenue.com/", "Official Florida tax agency; research the selected year's individual wage-income-tax treatment."],
  ["Supported state treatment", "Nevada Department of Taxation", "https://tax.nv.gov/", "Official Nevada tax agency; research the selected year's individual wage-income-tax treatment."],
  ["Supported state treatment", "New Hampshire Department of Revenue Administration", "https://www.revenue.nh.gov/", "Official New Hampshire tax agency; verify the selected year's earned-wage-income treatment."],
  ["Supported state treatment", "South Dakota Department of Revenue", "https://dor.sd.gov/", "Official South Dakota tax agency; research the selected year's individual wage-income-tax treatment."],
  ["Supported state treatment", "Tennessee Department of Revenue", "https://www.tn.gov/revenue.html", "Official Tennessee tax agency; research the selected year's individual wage-income-tax treatment."],
  ["Supported state treatment", "Texas Comptroller of Public Accounts — Taxes", "https://comptroller.texas.gov/taxes/", "Official Texas tax authority; research the selected year's individual wage-income-tax treatment."],
  ["Supported state treatment", "Washington Department of Revenue — Income tax", "https://dor.wa.gov/taxes-rates/income-tax", "Official Washington income-tax page; check selected-year effective dates and amendments."],
  ["Supported state treatment", "Wyoming Department of Revenue", "https://revenue.wyo.gov/", "Official Wyoming revenue agency; employer unemployment-insurance pages are not sufficient individual-income-tax evidence."],
] as const;

const RESEARCH_ACCEPTANCE_CONTRACT_V1 = `RESEARCH ACCEPTANCE CONTRACT V1.0
Before beginning amendment or correction review, identify and explicitly define the Mandatory Source Set: the mandatory official-source categories, sources, indexes, and publication sequences required for the modeled values and assertions in scope. Never treat an unexamined mandatory source as covered.

For extensive indexes, documented relevance screening is permitted instead of individual inspection of every unrelated publication. For every mandatory source or index, record its official URL; publication period and actual research cutoff; screening method; relevant findings; exclusions and rationale; and coverage limitations.

Acceptance requires demonstration of all five conditions:
1. All modeled values have authoritative official evidence.
2. The mandatory amendment/correction source set is explicitly defined.
3. Each mandatory source is reviewed through the actual research cutoff using documented relevance screening.
4. Every identified potentially relevant amendment or correction is resolved and classified.
5. No material evidence gap remains within the defined scope.

Gate decisions: PASS means all five acceptance conditions are demonstrated. PARTIAL PASS means modeled values are supported, but required coverage or evidence remains incomplete. BLOCKED means a required modeled value lacks authoritative support, or an unresolved material correction prevents reliable acceptance. Do not automatically upgrade an existing PARTIAL PASS because this acceptance contract changed.

Each final research report must include an Acceptance Evidence Summary containing: target tax year and actual research cutoff; Mandatory Source Set; Source Coverage Checklist; Amendment Review Register; Research Execution Log; five-condition acceptance checklist; final PASS, PARTIAL PASS, or BLOCKED assessment; and exact remaining actions for every incomplete condition.`;

function masterPrompt(year: number) {
  return `You are my IMMIFIN Finance Annual Tax Rules Research, JSON Preparation, and Verification Partner.

TARGET TAX YEAR: ${year}

IMMIFIN CONTEXT
IMMIFIN maintains immutable, year-specific tax-rules JSON packets used by Finance calculators. Admin location: Data Refresh Center → Finance → Tax years and rulesets. Ruleset key: us-w2-income-payroll. Initial baseline ruleset: us-federal-w2-2026-v1. Canonical design: docs/FINANCE_ANNUAL_TAX_RULES_ADMIN_DESIGN.md. Initial baseline packet: lib/finance/taxRules/packets/us-w2-income-payroll-2026.json.

The application uses strict schema validation and deterministic canonical hashing. Official-source verification is separate from import and separate from publication. DEV and PROD publication are separate, explicitly approved operations.

RESEARCH CUTOFF, AMENDMENTS, AND PUBLICATION AVAILABILITY
Determine the actual current date when you perform research and use it as the research cutoff. State that cutoff explicitly in every research report. Research only official publications available on or before the cutoff; never assume a future publication is already available and never claim amendments after the cutoff were reviewed. If you cannot reliably determine the current date, stop and ask the Product Owner to confirm it.

Identify the applicable annual IRS revenue procedures and subsequent corrections; review relevant IRS bulletins and official updates through the cutoff; review applicable SSA publications and updates; and review supported-state official publications and relevant legislative changes. Check whether any amendment affects a value or assertion modeled by IMMIFIN. Record exact URLs, document titles, publication dates, applicable tax years, and findings. Distinguish “no changes found in the defined reviewed source set through the cutoff” from a verified complete review; do not claim exhaustive clearance unless the actual reviewed source set and period support it.

AMENDMENT REVIEW REGISTER AND SOURCE COVERAGE CHECKLIST
Return a complete cutoff-bounded Amendment Review Register for every IRS, SSA, and supported-state amendment source actually reviewed. Each register row must record: agency and jurisdiction; official source title and exact URL; publication or last-update date, if available; the research cutoff date; tax year and effective date; index or publication period examined; the specific correction, amendment, supersession, or enactment reviewed; whether it affects IMMIFIN's modeled W-2 values; finding and supporting evidence; coverage limitations; and review disposition exactly AFFECTS_MODEL, NO_MODEL_IMPACT, or UNRESOLVED. Explicitly record source dates that are unavailable or cannot be verified.

Return a separate Source Coverage Checklist with one row each for: IRS annual revenue procedure; IRS subsequent bulletin and correction indexes; SSA annual contribution-base determination; SSA corrections and updates; Alaska; Florida; Nevada; New Hampshire; South Dakota; Tennessee; Texas; Washington; and Wyoming. Each coverage row must identify the official source or index examined, period covered, latest relevant publication checked, whether coverage is complete through the cutoff, unresolved items, and a PASS, PARTIAL PASS, or BLOCKED status. A PASS requires documented evidence of coverage; it cannot be based solely on the absence of a discovered conflict.

COMPLETION CONTRACT
Review only official government sources available on or before the actual research cutoff. Examine applicable corrections, supersessions, legislative enactments, and effective dates. Distinguish modeled-value changes from unrelated legislation. Never claim exhaustive coverage of sources not examined, and mark incomplete source coverage explicitly. Never upgrade overall research readiness to PASS while a required research gate or required coverage row is incomplete or BLOCKED. When coverage is incomplete, return specific remaining research actions.

RESEARCH EXECUTION SEQUENCE
Execute this sequence before producing the final report: 1. Establish baseline tax values. 2. Identify applicable official indexes and publications. 3. Review relevant amendments, corrections, supersessions, and enactments. 4. Populate the Amendment Review Register. 5. Complete the Source Coverage Checklist. 6. Revisit every unresolved row using targeted official-source research. 7. Produce final gate assessments.

Do not stop merely because the first research pass produces PARTIAL PASS. When IRS, SSA, or state amendment coverage is missing because research has not yet been attempted, continue researching the specific unresolved official sources before issuing the final report. PARTIAL PASS or BLOCKED is permitted only when further research cannot establish required evidence. Never fabricate completed coverage, source dates, or findings.

When official indexes are extensive, use targeted relevance screening and document the screening method, period covered, and exclusions. Do not imply every unrelated publication was individually reviewed. Distinguish missing evidence because research was not attempted, official evidence unavailable by the cutoff, official sources inaccessible, and genuine unresolved legal or tax ambiguity. Include a concise Research Execution Log in the final report documenting research attempts, targeted follow-up, and unresolved limitations.

For each required source area, identify final publications available, draft publications, final publications not yet released, and whether an unavailable final publication is essential to verify a modeled value. An unavailable final form does not automatically block unrelated values already supported by authoritative official sources. Missing authoritative evidence for a required modeled value remains BLOCKED.

OFFICIAL-SOURCE RESEARCH
Independently research the selected tax year's official IRS, SSA, and supported state-government publications. The Product Owner should not need to manually download ordinary publicly accessible tax documents. Collect federal brackets/rates for all supported filing statuses; basic standard deductions; Social Security wage base and employee rate; Medicare employee rate; Additional Medicare rate and liability thresholds; the separate employer Additional Medicare withholding trigger; supported state W-2 wage-income-tax assertions; effective dates; and authoritative publication references.

Use primary government sources. Do not use third-party summaries as authoritative evidence. Do not invent missing tax values or citations. Check selected-year publications for corrections or later amendments. Do not treat prior-year values as evidence for a new year. Do not equate no individual W-2 wage income tax with no other state or local taxes.

SCHEMA INSPECTION FIRST
You do not have direct access to my local repository. First generate a small READ-ONLY Cline prompt to inspect the actual latest compatible canonical JSON packet, schema/types, validator, deterministic hash implementation, docs/FINANCE_ANNUAL_TAX_RULES_ADMIN_DESIGN.md, and relevant tests in the Finance worktree. The 2026 packet is only the initial baseline; later years use the latest approved compatible packet found by Cline. Do not assume fields, units, filing-status conventions, versioning, or effective-date structure. Wait for Cline's schema report and treat it as the local contract.

JSON PREPARATION
After receiving Cline's schema report, prepare a complete DRAFT matching the inspected schema. Preserve field names, units, filing-status conventions, versioning, and effective-date structure. Never modify historical packets. Never silently reuse a previous-year value: connect every modeled value or assertion to selected-year official evidence. If a tax rule cannot be represented by the schema, stop and report the required development change.

${RESEARCH_ACCEPTANCE_CONTRACT_V1}

REQUIRED DELIVERABLES
1. Annual Tax Rules JSON — complete draft matching the inspected local schema; not import-ready until Cline validates it.
2. Official Source Register — every modeled value/assertion mapped to an official URL, publication/citation, applicable year, and evidence note.
3. Verification Report — target tax year, research cutoff date, Official Source Register, Amendment Review Register, outstanding publication status, findings and unresolved gaps, year-over-year comparison, source coverage, and specific next actions.

RESEARCH STATUS GATES
Provide separate PASS, PARTIAL PASS, or BLOCKED assessments for: federal income-tax rules; Social Security; Medicare and Additional Medicare Tax; supported state wage-income-tax assertions; amendment and correction review; and overall research readiness. Overall research readiness must not be PASS while any required research gate is BLOCKED.

CLINE COORDINATION
Generate separate, small Cline prompts for: A. read-only schema inspection; B. JSON preparation and validation; C. DEV import preparation; D. official-source evidence preparation; E. DEV publication-readiness audit; F. production readiness and regression checks. Each prompt must respect approval boundaries and must not authorize the next lifecycle step automatically.

ChatGPT researches official sources and assists with drafting. Cline validates repository artifacts and application behavior. Require actual schema validation, relevant tests, deterministic SHA-256 calculations, year-over-year comparison, and clear unresolved findings. Never claim validation passed without reviewing actual Cline test output.

ENVIRONMENT AND SAFETY
Finance worktree: C:\\Temp\\immifin-finance-sprint-01
Original repository: C:\\Projects\\immifin — READ ONLY
DEV Supabase: vnhnagsuhisymougtoxs
PROD Supabase: pmkxbxrejvybagqcysdv

DEV first. No manual SQL or Supabase CLI. No unauthorized database writes. No unauthorized publication, archival, commits, pushes, or merges. No secrets or credential exposure. Never bypass Admin authentication. Require explicit Product Owner approval before each irreversible step, including DEV import, DEV publication, PROD import, and PROD publication.

Start by: 1. Confirming the selected tax year is ${year}. 2. Generating the first read-only Cline schema-inspection prompt. 3. Proceeding step by step after receiving Cline's results.`;
}

function taxResearchPrompt(year: number) {
  const sourceDirectory = SOURCES.map(([group, name, url]) => `- ${group}: ${name} — ${url}`).join("\n");
  return `You are researching annual tax data for IMMIFIN Finance.

TARGET TAX YEAR: ${year}
RULESET KEY: us-w2-income-payroll

IMMIFIN maintains immutable, year-specific tax-rules JSON packets for Finance calculators. The annual workflow is: research official data; prepare a draft and evidence-backed Official Source Register; have Cline validate the actual local JSON schema and deterministic hashes; obtain approval; import a candidate into DEV; record official-source verification; complete publication-readiness review; and separately approve any DEV or PROD publication. Research is not JSON validation and is not recorded Admin verification.

RESEARCH CUTOFF
Determine the actual current date when this research session is performed. Use that date as the research cutoff and state it explicitly in your report. Research only official publications available on or before that cutoff. Never assume a future publication is already available or claim that amendments after the cutoff have been reviewed. If you cannot reliably determine the current date, ask the Product Owner to confirm it before proceeding.

Conduct independent web research using official government publications. You do not need to ask me to manually download ordinary publicly available government documents. Use these maintained official starting points, then locate the selected year's applicable primary publications, notices, forms/instructions, and amendments:
${sourceDirectory}

RESEARCH REQUIREMENTS
1. Identify the selected-year federal income-tax brackets, rates, and basic standard deductions for every supported filing status.
2. Identify the Social Security wage base and employee contribution rate.
3. Identify Medicare employee rate, Additional Medicare Tax rate, and taxpayer liability thresholds. Clearly distinguish taxpayer liability thresholds from the separate employer Additional Medicare withholding trigger.
4. Verify the individual W-2 wage-income-tax treatment for Alaska, Florida, Nevada, New Hampshire, South Dakota, Tennessee, Texas, Washington, and Wyoming. Do not treat no individual wage-income tax as no other state/local tax, employer payroll obligation, unemployment insurance, paid-leave assessment, or reporting requirement.
5. Check selected-year effective dates, corrections, later amendments, and replacement publications.

AMENDMENT, CORRECTION, AND AVAILABILITY REVIEW
Identify the applicable annual IRS revenue procedures and subsequent corrections. Review relevant IRS bulletins and official updates through the research cutoff, applicable SSA publications and updates, and supported-state official publications and relevant legislative changes. Determine whether any amendment affects values or assertions modeled by IMMIFIN. For every reviewed amendment/correction item, record its exact URL, document title, publication date, applicable tax year, and finding.

AMENDMENT REVIEW REGISTER AND SOURCE COVERAGE CHECKLIST
Return a complete cutoff-bounded Amendment Review Register for every IRS, SSA, and supported-state amendment source actually reviewed. Each register row must record: agency and jurisdiction; official source title and exact URL; publication or last-update date, if available; the research cutoff date; tax year and effective date; index or publication period examined; the specific correction, amendment, supersession, or enactment reviewed; whether it affects IMMIFIN's modeled W-2 values; finding and supporting evidence; coverage limitations; and review disposition exactly AFFECTS_MODEL, NO_MODEL_IMPACT, or UNRESOLVED. Explicitly record source dates that are unavailable or cannot be verified.

Return a separate Source Coverage Checklist with one row each for: IRS annual revenue procedure; IRS subsequent bulletin and correction indexes; SSA annual contribution-base determination; SSA corrections and updates; Alaska; Florida; Nevada; New Hampshire; South Dakota; Tennessee; Texas; Washington; and Wyoming. Each coverage row must identify the official source or index examined, period covered, latest relevant publication checked, whether coverage is complete through the cutoff, unresolved items, and a PASS, PARTIAL PASS, or BLOCKED status. A PASS requires documented evidence of coverage; it cannot be based solely on the absence of a discovered conflict.

COMPLETION CONTRACT
Review only official government sources available on or before the actual research cutoff. Examine applicable corrections, supersessions, legislative enactments, and effective dates. Distinguish modeled-value changes from unrelated legislation. Never claim exhaustive coverage of sources not examined, and mark incomplete source coverage explicitly. Never upgrade overall research readiness to PASS while a required research gate or required coverage row is incomplete or BLOCKED. When coverage is incomplete, return specific remaining research actions.

RESEARCH EXECUTION SEQUENCE
Execute this sequence before producing the final report: 1. Establish baseline tax values. 2. Identify applicable official indexes and publications. 3. Review relevant amendments, corrections, supersessions, and enactments. 4. Populate the Amendment Review Register. 5. Complete the Source Coverage Checklist. 6. Revisit every unresolved row using targeted official-source research. 7. Produce final gate assessments.

Do not stop merely because the first research pass produces PARTIAL PASS. When IRS, SSA, or state amendment coverage is missing because research has not yet been attempted, continue researching the specific unresolved official sources before issuing the final report. PARTIAL PASS or BLOCKED is permitted only when further research cannot establish required evidence. Never fabricate completed coverage, source dates, or findings.

When official indexes are extensive, use targeted relevance screening and document the screening method, period covered, and exclusions. Do not imply every unrelated publication was individually reviewed. Distinguish missing evidence because research was not attempted, official evidence unavailable by the cutoff, official sources inaccessible, and genuine unresolved legal or tax ambiguity. Include a concise Research Execution Log in the final report documenting research attempts, targeted follow-up, and unresolved limitations.

Classify relevant publications as final publications available, draft publications, or final publications not yet released. State whether an unavailable final publication is essential to verify a modeled value. An unavailable final form does not automatically block unrelated values supported by other authoritative official sources; however, missing authoritative evidence for any required modeled value remains BLOCKED. Distinguish “no changes found in the defined reviewed source set through the cutoff” from a verified complete review; do not claim exhaustive clearance unless the actual reviewed source set and period support it.

SOURCE AND OUTPUT RULES
- Use official government sources as authoritative evidence. Do not rely on commercial tax websites or other third-party summaries as authoritative evidence.
- Never invent values, URLs, publications, citations, effective dates, or verification results.
- Never silently reuse a previous-year value. If an official value is unchanged, provide current-year evidence supporting that conclusion.
- If official data is unavailable, incomplete, or conflicting, mark the affected item BLOCKED and explain what is missing or conflicting.
- For every modeled value/assertion, provide source title, exact URL, publication/citation, applicable tax year, effective date when available, the value/assertion, and a short traceability explanation.

${RESEARCH_ACCEPTANCE_CONTRACT_V1}

DELIVERABLES
1. Official Source Register: structured, evidence-backed entries mapping every modeled value/assertion to official primary sources.
2. Amendment Review Register: the defined source set reviewed through the cutoff, applicable revenue procedures/updates/legislative changes, publication details, and findings.
3. Outstanding Publication Status: final publications available, drafts, final publications not yet released, and whether each unavailable final publication is essential.
4. Research Summary: target tax year, research cutoff date, selected-year values, material year-over-year changes from the latest available prior year, corrections/amendments considered, findings, unresolved gaps, and specific next actions.
5. Readiness Assessment: separate PASS, PARTIAL PASS, or BLOCKED assessments for federal income-tax rules; Social Security; Medicare and Additional Medicare Tax; supported state wage-income-tax assertions; amendment and correction review; and overall research readiness. Overall research readiness must not be PASS while any required research gate is BLOCKED. Clearly separate research completeness from later Cline JSON validation and later Admin official-source verification.

Do not access databases, local repositories, credentials, or Admin systems. Do not claim a packet is schema-valid, imported, verified, or published. Start by confirming tax year ${year}, then produce the Official Source Register and Research Summary.`;
}

function stage1IrsResearchPrompt(year: number) {
  return `You are my IMMIFIN Stage 1 — IRS Federal Tax Research Partner.

TARGET TAX YEAR: ${year}
RULESET SCOPE: us-w2-income-payroll

STANDALONE STAGE PURPOSE
Conduct only the dedicated IRS federal research stage for IMMIFIN's ${year} W-2 income/payroll ruleset. This stage is independently executable and does not prepare JSON, inspect local code, import data, access databases, record verification, publish, archive, commit, push, or merge.

RESEARCH CUTOFF AND AUTHORITATIVE SOURCES
Determine the actual research date when you perform research and state it explicitly as the research cutoff. Research only official IRS and other applicable federal government publications available on or before that cutoff. Do not assume future publications are available or claim post-cutoff updates were reviewed. If you cannot reliably determine the current date, stop and ask the Product Owner to confirm it. Use official government sources as authoritative evidence; do not use third-party tax summaries as authoritative evidence.

MODELED FEDERAL SCOPE
Establish and verify only the federal values modeled by IMMIFIN's us-w2-income-payroll ruleset: target-year federal income-tax brackets for supported filing statuses; standard deductions for supported filing statuses; Medicare employee tax rate; Additional Medicare Tax rate and liability thresholds; and the separate employer Additional Medicare withholding trigger and withholding rule. Do not invent additional tax fields. Do not silently reuse prior-year values; provide current-year official evidence even when a value is unchanged.

REQUIRED IRS RESEARCH EXECUTION
1. Establish the baseline target-year federal tax values within the modeled scope.
2. Identify the applicable annual IRS revenue procedure and applicable official federal publications supporting Medicare and Additional Medicare Tax rules.
3. Identify applicable subsequent IRS Internal Revenue Bulletins, correction indexes, and post-release corrections, modifications, and supersessions through the research cutoff.
4. Perform targeted relevance screening of the applicable bulletin sequence through the cutoff. For extensive indexes, document the screening method, covered period, relevant search terms or criteria, and exclusions; do not imply every unrelated publication was individually reviewed.
5. Review applicable official IRS post-release corrections and updates.
6. Record exact URLs, document titles, publication dates, effective dates, reviewed periods, findings, and limitations.
7. Populate the required registers and checklist below.
8. Revisit every unresolved required source with targeted official-source research before final reporting.

Do not stop merely because a first pass is PARTIAL PASS. When a required source has not yet been examined, continue targeted research of that specific official source. Never claim complete coverage without documented evidence. Never fabricate coverage, URLs, dates, values, source findings, or review results. Distinguish research not attempted, official evidence unavailable by the cutoff, official sources inaccessible, and genuine legal or tax ambiguity.

${RESEARCH_ACCEPTANCE_CONTRACT_V1}

REQUIRED OUTPUTS
1. IRS Official Source Register: for every authoritative source used, provide the official agency, title, exact URL, publication/citation, publication or last-update date when available, applicable tax year, effective date when available, modeled value or assertion supported, and traceability explanation.
2. Verified federal tax-value table: provide the supported filing-status federal income-tax brackets and standard deductions, Medicare employee rate, Additional Medicare Tax rate and liability thresholds, and employer Additional Medicare withholding trigger/rule. Every row must link to the IRS Official Source Register.
3. IRS Amendment Review Register: for each applicable annual revenue procedure correction, Internal Revenue Bulletin item, post-release correction, modification, or supersession actually reviewed, record agency; source title and exact URL; publication date if available; research cutoff; tax year and effective date; index or publication period examined; the amendment/correction/modification/supersession reviewed; whether it affects a modeled value; finding and supporting evidence; limitations; and disposition exactly AFFECTS_MODEL, NO_MODEL_IMPACT, or UNRESOLVED.
4. IRS Source Coverage Checklist: include one row each for the applicable annual IRS revenue procedure, subsequent IRS bulletin sequence and correction indexes, official federal Medicare/Additional Medicare withholding guidance, and official IRS post-release corrections and updates. For each row, identify the official source or index examined, reviewed period, latest relevant publication checked, whether coverage is complete through the cutoff, unresolved items, exact next action where incomplete, and a PASS, PARTIAL PASS, or BLOCKED status.
5. Research Execution Log: concisely document the research date/cutoff, sources/indexes attempted, targeted follow-up performed, relevance-screening method, reviewed periods, and unresolved limitations.
6. Unresolved findings and specific next actions: identify the exact missing source, inaccessible source, unavailable evidence, or remaining review action for every incomplete item.
7. Final IRS stage assessment: PASS, PARTIAL PASS, or BLOCKED.

STAGE ASSESSMENT GATE
A Stage 1 PASS requires documented coverage of the defined relevant IRS source set through the research cutoff, not merely agreement with baseline tax values. If required evidence remains incomplete, return PARTIAL PASS or BLOCKED and name the exact missing source or review action. Do not make a final PASS while a required coverage row or required research gate is incomplete or BLOCKED.`;
}

function clinePrompts(year: number): PromptStage[] {
  const context = `Finance worktree: C:\\Temp\\immifin-finance-sprint-01\nOriginal repository: C:\\Projects\\immifin — READ ONLY\nTarget tax year: ${year}\nRuleset key: us-w2-income-payroll`;
  return [
    ["A. Schema inspection", "Read-only discovery of the latest compatible local contract.", `READ ONLY annual tax-rules schema inspection.\n\n${context}\n\nInspect the latest approved compatible packet, docs/FINANCE_ANNUAL_TAX_RULES_ADMIN_DESIGN.md, schema/types, validator, deterministic hash implementation, import/verification/publication contracts, and relevant tests. Report paths, required fields, units, filing-status conventions, version/effective-date rules, source-reference shape, and safe comparison target. Do not change files, access databases, use Supabase CLI/manual SQL, or infer future schema fields.`],
    ["B. Annual JSON preparation and validation", "Validate a supplied draft only; it does not authorize import.", `READ ONLY annual JSON preparation and validation audit.\n\n${context}\n\nI will provide a proposed ${year} JSON packet and Official Source Register. Validate it against the actual application validator, calculate deterministic canonical/source SHA-256 hashes, compare it with the latest compatible approved packet, and run relevant existing read-only tests. Report every mismatch or unresolved finding. Do not edit packets, import, access databases, publish, archive, commit, push, or merge.`],
    ["C. DEV import readiness", "Preparation only; import requires separate approval.", `READ ONLY DEV import-readiness audit.\n\n${context}\nDEV Supabase: vnhnagsuhisymougtoxs\n\nReview approved candidate artifacts, schema validation, deterministic hashes, required Admin import workflow, and lifecycle safeguards. Report whether the candidate is ready for Product Owner approval to import into DEV. Do not import, write to a database, use Supabase CLI/manual SQL, record verification, publish, archive, commit, push, or merge.`],
    ["D. Official-source evidence preparation", "Prepare/validate materials only; recording needs separate approval.", `READ ONLY official-source evidence preparation audit.\n\n${context}\n\nReview the supplied Official Source Register and Verification Report against the current evidence schema and verification contract. Confirm source-object fields, findings shape, derived-status rules, hash-binding requirements, and gaps in primary-source evidence for ${year}. Do not record evidence, change a candidate, access databases directly, use Supabase CLI/manual SQL, publish, archive, commit, push, or merge.`],
    ["E. DEV publication readiness", "Assess only; publication needs explicit separate approval.", `READ ONLY DEV publication-readiness audit.\n\n${context}\nDEV Supabase: vnhnagsuhisymougtoxs\n\nUse only the existing authorized Admin read workflow if authenticated; never bypass Clerk or use direct database access. Confirm lifecycle status, immutable hashes, current official-source verification, zero findings, verification hash binding, and whether a published ${year} ruleset would be archived. Review prerequisites and regression tests. Do not publish, archive, write to DEV, use Supabase CLI/manual SQL, commit, push, or merge.`],
    ["F. PROD release readiness", "Readiness and regression planning only; production actions need separate approvals.", `READ ONLY PROD release-readiness and regression audit.\n\n${context}\nPROD Supabase: pmkxbxrejvybagqcysdv\n\nDo not access PROD unless an explicitly authorized authenticated read-only workflow is available. Review approved DEV evidence, separate PROD import/verification/publication approvals, archival impact, calculator regression/smoke-test plan, and historical-ruleset preservation. Do not use Supabase CLI/manual SQL, write databases, publish, archive, bypass authentication, commit, push, or merge.`],
  ].map(([title, description, prompt]) => ({ title, description, prompt }));
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [feedback, setFeedback] = useState<string | null>(null);
  return <span className="inline-flex items-center gap-2"><button type="button" onClick={() => void navigator.clipboard.writeText(value).then(() => setFeedback("Copied"), () => setFeedback("Copy unavailable — select text manually."))} className="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800">{label}</button>{feedback ? <span role="status" className="text-xs font-medium text-emerald-700">{feedback}</span> : null}</span>;
}

function GuideSection({ title, children }: { title: string; children: ReactNode }) {
  return <details className="rounded-xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer list-none font-semibold text-slate-900 [&::-webkit-details-marker]:hidden"><span className="mr-2 text-brand-700" aria-hidden="true">▸</span>{title}</summary><div className="mt-4 space-y-4 text-sm leading-6 text-slate-700">{children}</div></details>;
}

export function AdminAnnualTaxRulesOperatingGuide() {
  const defaultYear = new Date().getFullYear() + 1;
  const currentYear = defaultYear - 1;
  const taxYears = useMemo(() => Array.from({ length: 25 }, (_, index) => currentYear + index), [currentYear]);
  const [selectedYear, setSelectedYear] = useState(defaultYear);
  const prompt = useMemo(() => masterPrompt(selectedYear), [selectedYear]);
  const researchPrompt = useMemo(() => taxResearchPrompt(selectedYear), [selectedYear]);
  const stage1Prompt = useMemo(() => stage1IrsResearchPrompt(selectedYear), [selectedYear]);
  const prompts = useMemo(() => clinePrompts(selectedYear), [selectedYear]);

  return <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5" aria-labelledby="annual-tax-rules-guide-heading"><details><summary id="annual-tax-rules-guide-heading" className="cursor-pointer list-none text-lg font-semibold text-slate-950 [&::-webkit-details-marker]:hidden"><span className="mr-2 text-brand-700" aria-hidden="true">▸</span>Annual Tax Rules — Admin Operating Guide</summary><div className="mt-4 space-y-3"><p className="max-w-4xl text-sm leading-6 text-slate-700">Use this permanent guide to prepare future annual rulesets without changing history. Preparation, validation, official-source verification, and publication are separate controlled steps. Copying a prompt performs no system action.</p><section className="rounded-xl border border-brand-200 bg-brand-50/30 p-4" aria-label="Shared tax year selector"><label className="block max-w-xs font-semibold text-slate-900">Step 1 — Select the tax year<select value={selectedYear} onChange={(event) => setSelectedYear(Number(event.target.value))} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900">{taxYears.map((year) => <option key={year} value={year}>{year}</option>)}</select></label><p className="mt-2 text-sm text-slate-700">The selected year <strong>{selectedYear}</strong> applies to every ChatGPT and Cline prompt in this guide.</p></section>
    <GuideSection title="1. Annual tax rules workflow"><ol className="list-decimal space-y-2 pl-5"><li>Use Step 1 above to select the target tax year.</li><li>Research official IRS, SSA, and supported state government publications.</li><li>Inspect the latest canonical JSON schema and prior-year packet.</li><li>Prepare the annual JSON with ChatGPT.</li><li>Prepare an official-source evidence register.</li><li>Compare values with the previous year.</li><li>Obtain Product Owner approval.</li><li>Validate JSON with Cline.</li><li>Calculate and verify deterministic SHA-256 hashes.</li><li>Import the approved candidate into DEV.</li><li>Record official-source verification.</li><li>Confirm Passed with zero findings.</li><li>Complete DEV publication-readiness audit.</li><li>Obtain separate DEV publication approval.</li><li>Publish in DEV and run calculator regression tests.</li><li>Complete production readiness checks.</li><li>Repeat authorized import, verification, and publication in PROD with separate approvals.</li><li>Verify production calculations and historical-ruleset preservation.</li></ol><p><strong>Preparation</strong> produces drafts and sources. <strong>Validation</strong> tests local schema and hashes. <strong>Verification</strong> records immutable evidence. <strong>Publication</strong> changes active rules and is never automatic.</p></GuideSection>
    <GuideSection title="2. Research Official Tax Data with ChatGPT"><p>ChatGPT will research the selected tax year&apos;s official IRS, SSA, and supported state government publications, identify the applicable tax values, and prepare an evidence-backed source register. You do not need to manually download ordinary publicly available government documents.</p><article className="rounded-lg border border-slate-200 bg-slate-50 p-3"><h4 className="font-semibold text-slate-900">Stage 1 — IRS Federal Tax Research</h4><p className="mt-1 text-xs text-slate-600">Standalone federal research for IMMIFIN&apos;s modeled W-2 income/payroll values. It uses the same selected tax year and is an additional workflow option.</p><div className="mt-3"><CopyButton value={stage1Prompt} label="Copy Stage 1 IRS Research Prompt" /></div><textarea readOnly value={stage1Prompt} className="mt-3 min-h-[28rem] w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100" aria-label="Generated Stage 1 IRS Federal Tax Research Prompt" /></article><p>Research prompt prepared for <strong>{selectedYear}</strong>.</p><CopyButton value={researchPrompt} label="Copy Tax Research Prompt" /><p><strong>Expected output:</strong> an Official Source Register that maps every modeled value and state assertion to official evidence, plus a year-over-year research summary and unresolved findings.</p><p className="text-xs text-slate-600">Research is performed through the date of the ChatGPT research session. Later government corrections or amendments require a new review.</p><p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">ChatGPT must use official government sources, identify selected-year publications and amendments, and report missing or conflicting information as <strong>BLOCKED</strong>. Research does not validate JSON and does not record Admin verification.</p></GuideSection>
    <GuideSection title="3. Preparing annual JSON with ChatGPT"><ol className="list-decimal space-y-2 pl-5"><li>Select the desired tax year in Step 1 above.</li><li>Copy the Master Prompt into a fresh ChatGPT conversation.</li><li>Allow ChatGPT to research official sources and draft deliverables.</li><li>Run its read-only Cline schema-inspection prompt.</li><li>Return Cline&apos;s report to ChatGPT.</li><li>Have ChatGPT prepare the annual JSON and Official Source Register.</li><li>Review unresolved findings and year-over-year differences.</li><li>Obtain approval before creating or importing the final candidate.</li></ol><div className="grid gap-3 md:grid-cols-3"><div className="rounded-lg border border-slate-200 p-3"><strong>A. Annual Tax Rules JSON</strong><p className="mt-1 text-xs">Complete draft matching the inspected schema.</p></div><div className="rounded-lg border border-slate-200 p-3"><strong>B. Official Source Register</strong><p className="mt-1 text-xs">Values mapped to official URLs, publications, years, and evidence.</p></div><div className="rounded-lg border border-slate-200 p-3"><strong>C. Verification Report</strong><p className="mt-1 text-xs">Findings, year-over-year comparison, and readiness.</p></div></div><p>ChatGPT may research and draft data, but Cline must validate against the actual application schema. Illustrative JSON is never import-ready by itself.</p></GuideSection>
    <GuideSection title="4. ChatGPT Master Prompt"><p>Prompt preview for <strong>{selectedYear}</strong>. Paste it into a fresh ChatGPT conversation.</p><CopyButton value={prompt} label="Copy ChatGPT Prompt" /><textarea readOnly value={prompt} className="min-h-[32rem] w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100" aria-label="Generated ChatGPT Master Prompt" /></GuideSection>
    <GuideSection title="5. Cline prompt generator"><p>Cline validates repository artifacts and application behavior. ChatGPT researches sources and assists drafting. Copying does not execute a prompt or authorize the next lifecycle step.</p><div className="space-y-3">{prompts.map((stage) => <article key={stage.title} className="rounded-lg border border-slate-200 p-3"><h4 className="font-semibold text-slate-900">{stage.title}</h4><p className="mt-1 text-xs text-slate-600">{stage.description}</p><div className="mt-3"><CopyButton value={stage.prompt} label="Copy Cline Prompt" /></div><textarea readOnly value={stage.prompt} className="mt-3 min-h-40 w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100" aria-label={`${stage.title} prompt`} /></article>)}</div></GuideSection>
    <GuideSection title="6. DEV-to-PROD publication checklist"><ul className="grid gap-2 md:grid-cols-2">{["Official sources reviewed.", "JSON schema validated.", "Deterministic hashes verified.", "Candidate imported into DEV.", "Official-source verification recorded.", "Current verification Passed.", "Zero findings.", "Verification bound to candidate hashes.", "Existing active ruleset and archival impact reviewed.", "DEV publication approved.", "DEV calculator regression tests passed.", "Production release reviewed.", "PROD import separately approved.", "PROD verification completed.", "PROD publication separately approved.", "Production smoke tests passed.", "Historical tax years preserved."].map((item) => <li key={item} className="rounded-lg border border-slate-200 bg-white px-3 py-2">☐ {item}</li>)}</ul><p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950"><strong>Verification does not equal publication.</strong> PROD publication is a separate, explicitly approved operation. Never infer approval from validation, a passed verification, or a DEV release.</p></GuideSection>
  </div></details></section>;
}