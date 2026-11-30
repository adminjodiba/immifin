# FIN-01-TAX-013 — Nationwide Calculation Coverage Closure Checkpoint

**Prepared:** 2026-11-28  
**Workspace:** `C:\Temp\immifin-finance-calculator-v4` only (`IMMIFIN_WRITE_FREEZE=true`, `development`)  
**Scope:** Standard W-2 Estimation Profile V2.0 (full-year resident, ordinary W-2 household, under 65 and not blind, statewide income tax only). Non-authorizing: no reviewer attestation, no runtime activation, no database writes, no commit/push/deploy.

## Executive Coverage Summary (of 51 Jurisdictions)

| Governance Layer | Previous (`FIN-01-TAX-012`) | Current (`FIN-01-TAX-013`) | Notes |
| --- | --- | --- | --- |
| **Provisional jurisdiction coverage** | 44 / 51 | **51 / 51** | **9** no-income-tax (`AK, FL, NV, NH, SD, TN, TX, WA, WY`) + **8** bounded full-liability (`AZ, GA, IA, IL, IN, MS, NC, PA`) + **34** bounded tax-before-credits (including `+7`: `AL, CT, LA, MD, MO, NY, OR`). |
| **Complete standard-profile coverage (all 4 filing statuses, spouse incomes, dependents, and dependent-filer status)** | 40 / 51 | **48 / 51** | Closed dependent-filer standard deduction gaps in `MN, ME, WI` and low-income `<$20k` before-credit disclosure in `GA`. Remaining 3 with explicit sub-scenario guards: `SC` (dependents > 0), `MS` (MFJ election — explicit profile exclusion), `PA` (MFS & dependent-filer Schedule SP external-household income — genuinely out-of-scope). |
| **Evidence-bound `records` (`registry.json`, `reviewerAttested: false`)** | 26 / 51 | **26 / 51** | Unchanged from `FIN-01-TAX-012` (`CA, KS` reconciled). Formal evidence-packet binding for the 28 newly implemented states remains pending direct official byte capture & packet assembly. |
| **Reviewer-authorized coverage (`reviewer-decision-register.json`)** | 0 / 51 | **0 / 51** | Unchanged (zero attestations fabricated). |
| **Runtime-operational state income tax** | 0 / 51 | **0 / 51** | Unchanged (`CA` SDI/PFL remains `1 / 51` state payroll only). |

## Final 7 Jurisdictions Implemented (+7 -> 51 / 51)

1. **AL (Alabama)** — Code of Ala. §§40-18-5, 40-18-15, 40-18-19: Form 40 sliding-scale standard deduction chart (`$8,500→$5,000` MFJ; `$5,200→$2,500` HOH; `$3,000→$2,500` Single; `$4,250→$2,500` MFS), personal exemptions (`$1,500`/`$3,000`), AGI-tiered dependent exemptions (`$1,000`/`$500`/`$300`), 100% federal income tax liability deduction, and 2%/4%/5% brackets (`beforeCreditEstimate`).
2. **CT (Connecticut)** — Retained official 2026 Form CT-1040ES (Rev. 01/26, SHA-256 `9acc1552...`): exact Table A (Personal Exemptions), Table B (2.00%–6.99% Initial Tax), Table C (2% Phase-Out Add-Back), Table D (Tax Recapture), and Table E (Personal Tax Credits) — Tax Calculation Schedule Lines 1–10 (`beforeCreditEstimate`; Property Tax Credit, CT EITC, Schedule CT-IT separate).
3. **LA (Louisiana)** — Controlling **LDR RIB 26-019** (issued Sept 28, 2026 under La. R.S. 47:294(B), 2.7% CPI-U): annual 2026 standard deductions **`$12,838`** (Single/MFS) and **`$25,676`** (MFJ/HOH) — explicitly NOT using withholding RIB 26-005's preliminary `$12,875/$25,750` — and Act 11 flat 3.00% rate (`La. R.S. 47:32`; `beforeCreditEstimate`).
4. **MD (Maryland)** — MD Tax-General §10-217 2026 inflation-adjusted flat standard deductions (`$3,400` Single/MFS/Dependent; `$6,850` MFJ/HOH), AGI-tiered personal/dependent exemptions (`$3,200→$1,600→$800→$0`), and 2026 Schedule I/II brackets (`2.00%–6.50%`; `beforeCreditEstimate`; county/Baltimore City local income tax separate).
5. **MO (Missouri)** — RSMo §§143.011 & 143.171: 2026 federal standard deduction conformity, AGI-tiered federal income tax deduction (`35%/25%/15%/5%/0%` capped `$5,000/$10,000`), MO-1040 combined-return proportional spousal income split for 2-earner MFJ, and 2026 brackets (`0%–4.70%` at `$1,348` increments; `beforeCreditEstimate`).
6. **NY (New York)** — NY Tax Law §601 as amended by Chapter 59 (Laws of 2025): standard deductions (`$8,000/$11,200/$16,050`; `$3,100` dependent), `$1,000` dependent exemptions, 2026 reduced rates (`3.90%–10.90%`), and §601(d) `$50,000`-window Supplemental Tax Benefit Recapture (`beforeCreditEstimate`; NYC/Yonkers local income taxes & NY SDI/PFL separate).
7. **OR (Oregon)** — ORS 316.695: 2026 standard deductions (`$2,910/$4,685/$5,820`), federal tax subtraction (`min(federalTax, cap)` with 5-step phaseout `$8,750→$0` over `$125k–$145k` Single, `$250k–$290k` MFJ/HOH per ORS 316.695(3)(e), `$4,375→$0` MFS), and 2026 brackets (`4.75%–9.90%`; `beforeCreditEstimate`; `$256` personal exemption credit & local/transit taxes separate).

## Ordinary Household Gap Closures & 51-Jurisdiction Audit

- **Closed gaps (+4):**
  - **MN:** Closed `taxpayerCanBeClaimedAsDependent: true` via Minn. Stat. §290.0123 Subd. 3 (`max($1,300, earnedIncome + $350)` capped at basic standard deduction, subject to high-income limitation).
  - **ME:** Closed `taxpayerCanBeClaimedAsDependent: true` via 2026 IRC §63(c)(5) conformity (`max($1,400, earnedIncome + $450)` capped at basic standard deduction; `$0` self personal exemption).
  - **WI:** Closed `taxpayerCanBeClaimedAsDependent: true` via Form 1 Dependent Worksheet (`min(slidingScaleStd, max($1,400, earnedIncome + $450))`; `$0` self exemption).
  - **GA:** Closed `< $20,000` AGI unavailability by emitting `taxBeforeCreditsCents` while preserving `finalEstimatedAnnualLiabilityCalculable: false` and `GA-2026-lowIncomeCreditTable`.
- **Remaining household-specific guards (3 / 51 — distinguished between profile gap vs genuinely out-of-scope):**
  - **SC (`qualifyingDependentCount > 0` — standard-profile gap pending 2026 publication):** SCDOR has not yet published the final 2026 CPI-indexed S.C. Code §12-6-1140 dependent exemption (2025 was `$4,930`), and §12-6-1160 doubles the exemption for children under age 6 (age-under-6 count not in `StandardW2ProfileInput`).
  - **MS (MFJ — explicitly out-of-scope taxpayer election):** `STANDARD_W2_ESTIMATION_PROFILE_2026.exclusions` explicitly excludes `"taxpayer-elected Mississippi MFJ deduction allocation"` (Miss. Code Ann. §27-7-17 allows arbitrary inter-spousal allocation; preserved per approved profile & tests).
  - **PA (MFS & dependent-filer — genuinely out-of-scope external household income):** PA Schedule SP requires non-filing spouse eligibility income (MFS) or claiming-household eligibility income (dependent filer), which cannot be derived from the taxpayer's W-2 inputs.
- **Note on AZ (`qualifyingDependentCount > 0` without `AZ-2026-dependentUnderSeventeenCount`):** Still computes `taxBeforeCreditsCents` cleanly; only final credit deduction requires the under-17 dependent count below the `$200k/$400k` phaseout.

## Controlling 2026 UT & OH Authority Verification

- **UT (Utah):** **4.45%** verified as controlling 2026 statutory rate under **Utah S.B. 60** (2026 General Session, effective May 6, 2026, retrospective to tax years beginning on or after January 1, 2026; amending **Utah Code §59-10-104** from 4.50% to 4.45%). Low-income exemption threshold verified under **Utah Code §59-10-104.1** (federal standard deduction + `$2,167` per dependent).
- **OH (Ohio):** **0% through `$26,050`; `$332.00 + 2.75%` above `$26,050`** verified as controlling 2026 statutory schedule under **Ohio H.B. 96** (136th General Assembly; **Ohio R.C. 5747.02**), which also expressly suspended inflation indexing of brackets and personal exemptions (`$2,400/$2,150/$1,900/$0`) for tax years 2025–2026. Prior 2025 base tax `$360.69` is rejected.
