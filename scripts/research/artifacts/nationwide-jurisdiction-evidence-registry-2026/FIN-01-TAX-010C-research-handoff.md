# FIN-01-TAX-010C — 2026 Nationwide Research Gap Consolidation Handoff

**Prepared:** 2026-11-26  
**Workspace:** `C:\Temp\immifin-finance-calculator-v4`  
**Scope:** Existing-artifact consolidation only for the 28 jurisdictions without a supported Standard W-2 Profile calculation. This is a research handoff for separate official-source work; it is not calculation implementation, evidence binding, reviewer authorization, runtime activation, or production approval.

## Use instructions and status boundary

- Use only current first-party state revenue, tax, legislature, annual-return, or enacted-law material to resolve a listed legal gap.
- A **legal gap** means the annual rule is not established. A **capture gap** means a rule may be known, but official bytes/provenance were not retained. They are not interchangeable.
- `None retained` means the active artifacts contain neither a usable legal conclusion nor a state-specific official URL for that field. It does **not** mean that no official authority exists.
- Do not turn unknown credits into zero; do not use withholding rules as annual-liability rules; do not infer a federal-AGI or federal-taxable-income starting point unless the annual authority says so.
- Local income tax and employee payroll programs remain independent from the statewide ordinary W-2 income-tax scope unless explicitly stated below.
- All entries remain `NOT_AUTHORIZED` in normal runtime. `FIN-01-LEGAL-001` and `FIN-01-ARCH-001` remain deferred, mandatory production gates.

## Consolidated priority

| Priority | Jurisdiction | Why it is first | Minimum next legal research target | Gap type |
| --- | --- | --- | --- | --- |
| 1 | UT | A 4.45% rate and taxpayer/dependent-credit framework are already retained; two material calculation categories remain. | 2026 TC-40 instructions and/or controlling statute establishing base, credit amounts, and phaseout. | Legal + capture |
| 2 | LA | 3% rate is retained; a single authoritative annual IT-540 package should resolve the known annual bridge, indexed deduction, and rounding questions. | 2026 resident IT-540 instructions/return and annual indexed-deduction authority. | Legal |
| 3 | OH | Statewide rate formula is retained precisely; annual line-7 base bridge remains the blocker. | 2026 IT 1040 instructions/line-by-line computation plus exemption and credit treatment. | Legal + capture |
| 4 | SC | Earlier work was described as partial, but no usable SC-specific findings, URLs, or capture records are present in the active artifacts. | Start with current resident annual return/instructions and SCIAD authority. | No retained research |
| 5 | MA, ND, RI | No usable state-specific legal findings or URL records are in the active artifacts. | Start with current resident annual return/instructions and rate/indexing authority. | No retained research |

### One- or two-parameter assessment

- **UT:** closest to a two-category legal gap: (1) current taxable-income bridge; (2) taxpayer/dependent credit amount and phaseout. The retained 4.45% rate is insufficient by itself. Capture is also blocked, so resolve both legal content and official-byte provenance.
- **LA:** not a one/two-parameter gap. The retained sources identify at least three core requirements: annual indexed deduction, statutory rounding, and ordinary-resident taxable-income bridge. A single 2026 IT-540 instruction package may efficiently establish all three.
- **OH:** not a one/two-parameter gap. Although the rate formula is known, Ohio AGI, adjustments, exemptions, and common-credit treatment must be established before line 7 can be derived.
- **No other unimplemented jurisdiction has retained evidence sufficient to assert that only one or two independent parameters are missing.**

## Prioritized jurisdiction records

### MA — Massachusetts

- **Known rate/brackets:** None retained.
- **Known starting point / standard deduction / personal or dependent exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual taxable-income bridge, rates, deductions/exemptions, material adjustments, and common-credit treatment.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs:** None retained in the active artifacts.
- **Failed retrieval URLs/reasons:** None retained. The prior status is `NOT_RESEARCHED`, not a recorded retrieval failure.
- **Alternative official-source lead already identified:** None state-specific retained; use current Massachusetts resident annual return/instructions and current DOR rate/indexing authority.
- **Implementation after missing parameter?:** No. A full annual rule bridge is required.

### UT — Utah

- **Known rate/brackets:** Flat **4.45%** 2026 rate framework.
- **Known starting point:** Not established; do **not** infer federal AGI or federal taxable income.
- **Known standard deduction / exemptions:** None retained.
- **Known material adjustments:** None retained.
- **Known common credits:** Taxpayer/dependent credits with phaseout mechanics exist, but current calculation values and phaseout parameters are not retained.
- **Core legal gap:** Current Utah taxable-income bridge.
- **Credit gap:** Taxpayer/dependent credit amount, eligibility inputs, phaseout threshold/rate, and ordering.
- **Existing official URLs:** None retained in the active artifact for the statewide income-tax component.
- **Failed retrieval URLs/reasons:** Direct official 2026 source capture returned **HTTP 403**; exact URL was not retained.
- **Alternative official-source lead already identified:** Current **TC-40 instructions** and controlling statutory authority; the registry also identifies official annual-return, rate, and local-tax authority as the alternative path.
- **Implementation after missing parameter?:** Potentially yes for a before-credit or credit-aware bounded profile only after both the taxable-income bridge and full taxpayer/dependent-credit phaseout calculation are established and captured.

### ND — North Dakota

- **Known rate/brackets:** None retained.
- **Known starting point / standard deduction / personal or dependent exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs:** None retained.
- **Failed retrieval URLs/reasons:** None retained. The prior status is `NOT_RESEARCHED`.
- **Alternative official-source lead already identified:** None state-specific retained; use current North Dakota resident annual return/instructions and rate/indexing authority.
- **Implementation after missing parameter?:** No. Full annual research is required.

### LA — Louisiana

- **Known rate/brackets:** Flat **3%** rate model retained.
- **Known starting point:** Complete ordinary-resident taxable-income bridge is not retained.
- **Known standard deduction:** `RIB 26-005` identifies **$12,875 / $25,750** only as preliminary 2026 **withholding** deductions and expressly warns final annual deductions may differ after January 2026 CPI-U data. These values must not be used for annual liability.
- **Known personal/dependent exemptions:** None retained for the annual calculation.
- **Known material adjustments:** None retained beyond the incomplete annual bridge.
- **Known common credits:** Required annual credit authority is not retained.
- **Core legal gap:** Final 2026 indexed annual deduction, statutory rounding derivation, and resident IT-540 taxable-income bridge.
- **Credit gap:** Common-credit parameters and applicability are unresolved.
- **Existing official URLs:** No durable source URL is retained in the active register; retained local capture: `source-captures/FIN-01-TAX-009C/la-rib-26-005.pdf` (SHA-256 `1da6f9f7632a0780ce70a136f36f184761c2a7b7c5d87d9e9077c2dea40edb25`).
- **Failed retrieval URLs/reasons:** None specifically retained for Louisiana.
- **Alternative official-source lead already identified:** Official annual return, rate, deduction, exemption, and credit authority; specifically current resident **IT-540** materials and the annual indexing source.
- **Implementation after missing parameter?:** Yes, a bounded before-credit calculation may be evaluated after all three core legal gaps are resolved. Do not promote withholding deductions to annual deductions.

### OH — Ohio

- **Known rate/brackets:** **0% through $26,050; then $332 plus 2.75% of the excess.** The schedule applies to Ohio IT 1040 line 7.
- **Known starting point:** Ohio IT 1040 line 7, but the derivation of Ohio AGI/base is not retained.
- **Known standard deduction / exemptions:** Not retained.
- **Known material adjustments:** Ohio AGI additions/subtractions are not retained.
- **Known common credits:** Common-credit treatment is not retained.
- **Core legal gap:** 2026 IT 1040 derivation for Ohio AGI, additions/subtractions, exemptions, and line-7 taxable base.
- **Credit gap:** Common credits, ordering, and phaseouts.
- **Existing official URLs:** None retained in the active artifact for this component.
- **Failed retrieval URLs/reasons:** The coverage matrix records that official paths moved/returned **404**; exact URLs are not retained.
- **Alternative official-source lead already identified:** 2026 **Ohio IT 1040 instructions** or statutory derivation, plus official annual-return, rate, and local-tax authority.
- **Implementation after missing parameter?:** Yes for statewide before-credit treatment once the complete line-7 bridge and applicable exemptions are established. Municipal and school-district tax remain independent.

### RI — Rhode Island

- **Known rate/brackets:** None retained.
- **Known starting point / standard deduction / personal or dependent exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs:** None retained.
- **Failed retrieval URLs/reasons:** None retained. The prior status is `NOT_RESEARCHED`.
- **Alternative official-source lead already identified:** None state-specific retained; use current Rhode Island resident annual return/instructions and annual rate/indexing authority.
- **Implementation after missing parameter?:** No. Full annual research is required.

### SC — South Carolina

- **Known rate/brackets:** None retained in the active artifacts.
- **Known starting point / standard deduction / personal or dependent exemptions / adjustments / credits:** None retained in the active artifacts.
- **Core legal gap:** Current South Carolina resident annual bridge, including the treatment and calculation of any standard/itemized-deduction regime relevant to the bounded profile.
- **Credit gap:** Common credit parameters are unresolved; a prior research note referenced SCIAD, but no usable SCIAD formula, reduction parameters, URL, or raw capture is retained here.
- **Existing official URLs:** None retained.
- **Failed retrieval URLs/reasons:** None retained in active artifacts.
- **Alternative official-source lead already identified:** Current resident annual return/instructions and SCIAD authority; no exact official URL was retained.
- **Implementation after missing parameter?:** No. The retained record is insufficient to identify a limited parameter set safely.

## Remaining unimplemented jurisdiction records

### AL — Alabama

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** No annual values retained.
- **Core legal gap:** Federal-income-tax deduction, standard-deduction computation, personal/dependent exemptions, annual rate table, and resident Form 40 bridge.
- **Credit gap:** Common-credit authority is unresolved.
- **Existing official URLs:** Alabama DOR individual-income-tax hub retained locally in `source-captures/FIN-01-TAX-010/al-individual-income-tax.html` (SHA-256 `118ffbe54744fa41189c2ce49f3ea4e09cd8c9dd3f9c92e1ab96f3286ed576ec`). The canonical URL was not retained in the summary registers.
- **Failed retrieval URLs/reasons:** Current annual Form 40 booklet/table was not reachable at attempted official paths; exact paths/reasons were not retained.
- **Alternative lead:** 2026 resident Form 40 instructions or equivalent statutory annual authority.
- **Implementation after missing parameter?:** No; multiple core annual parameters remain.

### AR — Arkansas

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** No current annual values retained.
- **Core legal gap:** 2026 resident annual bridge, deductions, exemptions, and rates.
- **Credit gap:** Ordinary credit authority is unresolved.
- **Existing official URLs:** Official DFA individual-income-tax hub was reachable, but its exact URL was not retained.
- **Failed retrieval URLs/reasons:** No exact failed URL/reason retained; 2026 resident return/instructions were not retained.
- **Alternative lead:** Official 2026 resident annual return/instructions; do not substitute withholding material.
- **Implementation after missing parameter?:** No; full annual rule set remains required.

### CT — Connecticut

- **Known rate/brackets:** Complete annual rate/recapture schedule not retained.
- **Known starting point:** Federal AGI plus/minus Connecticut modifications.
- **Known standard deduction / exemptions:** Not retained.
- **Known material adjustments:** Connecticut modifications are known in principle; their complete annual application is not retained.
- **Known common credits:** Credits apply separately, but complete credit instructions are not retained.
- **Core legal gap:** Complete 2026 rates, recapture, resident deductions/exemptions if applicable, and annual modification bridge.
- **Credit gap:** Complete credit instructions/parameters.
- **Existing official URLs:** Retained capture `source-captures/FIN-01-TAX-010/ct-2026-1040es.pdf` (SHA-256 `9acc155236a24c9bce3ab62d6604036c16d60bb425c37778814d770f34765068`); exact official URL is not preserved in the register.
- **Failed retrieval URLs/reasons:** A purported `ct-2026-1040-instructions.pdf` local capture is an official Connecticut **404 page**, not instructions; the requested URL moved or was invalid.
- **Alternative lead:** Complete 2026 CT-1040 resident instructions, rate/recapture schedules, and credit instructions.
- **Implementation after missing parameter?:** No; multiple legal components remain.

### DE — Delaware

- **Known rate/brackets:** Official FAQ confirms graduated rates through **6.6%**; full 2026 schedule is not retained.
- **Known starting point / standard deduction / exemptions:** Not retained.
- **Known material adjustments:** PIT-RES annual bridge is not retained.
- **Known common credits:** Personal credits and complete credit treatment are not retained.
- **Core legal gap:** PIT-RES taxable-income bridge, standard deduction, and complete rate schedule.
- **Credit gap:** Personal credits and other common credits.
- **Existing official URLs:** None retained.
- **Failed retrieval URLs/reasons:** None specifically retained.
- **Alternative lead:** Official PIT-RES instructions/return.
- **Implementation after missing parameter?:** No; annual bridge and multiple parameters remain.

### DC — District of Columbia

- **Known rate/brackets / starting point / standard deduction / exemptions / credits:** None retained.
- **Core legal gap:** 2026 D-40 resident base, annual rate schedule, standard deduction, and exemption/credit treatment.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs:** None retained.
- **Failed retrieval URLs/reasons:** Current Office of Tax and Revenue individual-rate endpoint moved/returned **404**; MyTax DC requires cookies. Exact URLs were not retained.
- **Alternative lead:** 2026 D-40 instructions or equivalent annual authority.
- **Implementation after missing parameter?:** No; full annual research is required.

### HI — Hawaii

- **Known rate/brackets:** Official retained rate-table page confirms schedules for tax years after December 31, 2024; individual bracket values are not transcribed in this handoff.
- **Known starting point / standard deduction / exemptions:** Not retained.
- **Known material adjustments:** N-11 bridge is not retained.
- **Known common credits:** Ordinary credits are not retained.
- **Core legal gap:** Current N-11 taxable-income bridge, standard deduction, and exemption authority.
- **Credit gap:** Ordinary credit rules.
- **Existing official URLs:** Retained local capture `source-captures/FIN-01-TAX-010/hi-rate-schedules.html` (SHA-256 `d95dce3084e4baa67e10b8d815930130bec2786c78a71ff1cf8690fc85e1d2bb`); exact URL is not preserved in the summary register.
- **Failed retrieval URLs/reasons:** None specifically retained.
- **Alternative lead:** Current N-11 resident instructions.
- **Implementation after missing parameter?:** No; bridge, deductions/exemptions, and credits remain.

### ME — Maine

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Current resident brackets, standard deduction, exemptions, and annual bridge.
- **Credit gap:** Credits are unresolved.
- **Existing official URLs:** None retained.
- **Failed retrieval URLs/reasons:** Direct official 2026 rate-schedule retrieval returned **HTTP 403**; exact URL was not retained.
- **Alternative lead:** Current resident Form 1040ME instructions or equivalent annual authority.
- **Implementation after missing parameter?:** No; full annual rule set is required.

### MD — Maryland

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 statewide annual computation, including the state base and material resident parameters.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### MN — Minnesota

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### MO — Missouri

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### MT — Montana

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### NE — Nebraska

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### NJ — New Jersey

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### NM — New Mexico

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### NY — New York

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### OK — Oklahoma

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### OR — Oregon

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### VT — Vermont

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### VA — Virginia

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

### WV — West Virginia

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained in the active artifacts.
- **Core legal gap:** Current resident annual bridge, deduction/exemption line rules, and current rate-cut schedule.
- **Credit gap:** Common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs:** None retained in the active artifacts.
- **Alternative lead:** Current resident IT-140 materials and current rate-cut authority; no exact URL was retained.
- **Implementation after missing parameter?:** No. Multiple core annual inputs are absent.

### WI — Wisconsin

- **Known rate/brackets / starting point / standard deduction / exemptions / adjustments / credits:** None retained.
- **Core legal gap:** Complete 2026 resident annual computation.
- **Credit gap:** All common-credit parameters are unresolved.
- **Existing official URLs / failed retrieval URLs / alternative leads:** None state-specific retained; prior status is `NOT_RESEARCHED`.
- **Implementation after missing parameter?:** No. Full annual research is required.

## Suggested ChatGPT research request

> Research only the listed 2026 jurisdiction using current first-party state authority. Establish the annual resident taxable-income bridge before rates; separately identify standard deduction, personal/dependent exemptions or exemption credits, material W-2-relevant additions/subtractions, rate/bracket/surtax schedule, and common credits/phaseouts. Provide exact official URLs, publication/effective date, page/line/form references, and distinguish enacted annual-liability law from withholding guidance. Where official retrieval fails, provide the exact attempted URL, HTTP/TLS failure, and an alternative first-party source. Do not propose code, activation, or a value for unresolved credits.

## Source artifacts consolidated

- `FIN-01-TAX-008A-coverage-matrix-2026-11-26.md`
- `FIN-01-TAX-009B-outstanding-evidence-register.md`
- `FIN-01-TAX-010-batch-4-checkpoint.md`
- `registry.json`
- Retained source-capture inventory under `source-captures/FIN-01-TAX-009C`, `FIN-01-TAX-009D`, `FIN-01-TAX-010`, `FIN-01-TAX-010A`, and `FIN-01-TAX-010B`.

## Non-changes

- No external retrieval was performed for FIN-01-TAX-010C.
- No calculation code, tests, UI, federal/savings formulas, database data, evidence binding, authorization, runtime activation, commit, push, or deployment changed.
- V1, V2, V3, and the frozen nationwide tax-engine workspace remain preserved.