# FIN-01-TAX-012 — Nationwide Implementation Acceleration Checkpoint

**Prepared:** 2026-11-28  
**Workspace:** `C:\Temp\immifin-finance-calculator-v4` only (`IMMIFIN_WRITE_FREEZE=true`, `development`)  
**Scope:** Standard W-2 Estimation Profile V2.0 (full-year resident, ordinary W-2 household, under 65 and not blind, statewide income tax only). Non-authorizing: no runtime activation, no reviewer attestation, no database writes, no commit/push/deploy.

## Executive Coverage Summary (of 51 Jurisdictions)

| Governance Layer | Previous (`FIN-01-TAX-011`) | Current (`FIN-01-TAX-012`) | Delta |
| --- | --- | --- | --- |
| **Provisional calculation coverage** | **23 / 51** | **44 / 51** | **+21** (`MN, RI, UT, ND, MA, ME, NE, OK, WI, VA, SC, OH, WV, MT, DE, DC, NJ, NM, VT, HI, AR`) |
| **Evidence-bound registry `records`** (`reviewerAttested: false`) | **24 / 51** | **26 / 51** | **+2** (`CA` and `KS` reconciled from retained `FIN-01-TAX-010/010A/010B` captures via `ca-ks-batch4-evidence-2026.json`) |
| **Evidence-bound `stateIncomeTaxEvidence`** (`NOT_AUTHORIZED`) | **7 / 51** | **7 / 51** | Unchanged (`GA, IA, IL, LA, MS, NC, PA`) |
| **Reviewer-authorized coverage** | **0 / 51** | **0 / 51** | Unchanged (no attestation fabricated) |
| **Runtime-operational state income tax** | **0 / 51** | **0 / 51** | Unchanged (`CA` SDI/PFL remains `1 / 51` state payroll only) |

## Newly Implemented Provisional Jurisdictions (+21, all bounded `beforeCreditEstimate`)

Implemented in `lib/finance/taxEngine2026/standardW2StateRules2026.ts` and wired from `standardW2EstimationProfile2026.ts` without modifying any of the 14 existing state branches:

### Priority Wave 1 (11 of 11 implemented)
1. **MN** — 2026 M1 standard deduction ($15,300/$30,600/$23,000), 3%/10% limitation (max 80% reduction), $5,300 dependent exemption phaseout, 5.35%–9.85% schedules; dependent-filer guard (`unavailable`).
2. **RI** — 2026 RI-1040 standard deduction ($11,200/$16,800/$22,400), $5,250 exemptions, $261,000–$290,800 phaseout (20% per $7,450), 3.75%/4.75%/5.99% Tax Computation Worksheet ($3,076.88 / $8,035.88 base taxes).
3. **UT** — Controlling 2026 rate conflict verified at **4.45%** (Utah Code §59-10-104, SB 60; 2025's 4.50% rejected), §59-10-104.1 low-income exemption threshold (federal standard deduction + $2,167/dependent); §59-10-1018 Taxpayer Tax Credit & TC-40A credits kept separate (`beforeCreditEstimate`).
4. **ND** — 2026 ND-1 federal-taxable-income base and 0%/1.95%/2.50% schedules across all four filing statuses.
5. **MA** — 2026 Form 1 per-earner FICA/Medicare deduction (capped at $2,000/earner), $4,400/$6,800/$8,800 personal + $1,000 dependent exemptions, No Tax Status thresholds, 5% regular rate + 4% Fair Share Surtax above $1,107,750.
6. **ME** — 2026 Form 1040ME standard deductions ($15,700/$23,550/$31,400) with $102,250/$153,400/$204,550 phaseouts, $5,300 taxpayer/spouse exemptions with 36 M.R.S. §5126-A(2) phaseout ($62,500 MFS / $125,000 others), 5.80%/6.75%/7.15% schedules; dependent-filer guard (`unavailable`).
7. **NE** — 2026 Form 1040N standard deductions ($8,850/$12,950/$17,700) and 2.46%/3.51%/4.55% Tax Calculation Schedules ($176 personal exemption is a credit, kept separate).
8. **OK** — 2026 Form 511 / HB 2764 standard deductions ($6,350/$9,350/$12,700), $1,000 exemptions, and 0%/2.50%/3.50%/4.50% schedules.
9. **WI** — 2026 Form 1 sliding-scale standard deduction formulas (Single/HOH/MFJ/MFS), $700 personal/dependent exemptions, and 3.50%/4.40%/5.30%/7.65% schedules; dependent-filer guard (`unavailable`).
10. **VA** — 2026 Form 760 standard deductions ($8,750 Single/MFS/HOH; $17,500 MFJ), $930 exemptions, and statutory 2%/3%/5%/5.75% brackets (Va. Code §58.1-320).
11. **SC** — 2026 Act 110 (H. 4216) SCIAD ($15,000/$22,500/$30,000 with AGI phaseouts $40k–$95k / $60k–$142.5k / $80k–$190k) and 1.99%/5.21% brackets; explicitly returns `unavailable` when `qualifyingDependentCount > 0` pending final 2026 indexed dependent exemption (S.C. Code §§12-6-1140, 12-6-1160).

### Wave 2 (10 of 17 implemented)
12. **OH** — Controlling 2026 rate conflict verified under HB 96: 0% through $26,050; **$332.00 + 2.75%** above $26,050 (2025's $360.69 rejected); MAGI-tiered personal/dependent exemptions ($2,400/$2,150/$1,900/$0).
13. **WV** — 2026 SB 392 5%-reduced schedules (2.11%–4.58%, MFS halved) and $2,000 personal/dependent exemptions ($500 dependent filer).
14. **MT** — 2026 HB 337 federal-taxable-income base and 4.70%/5.65% brackets ($47,500/$71,250/$95,000).
15. **DE** — Statutory PIT-RES standard deductions ($3,250/$6,500) and 0%–6.60% brackets ($110 personal credit separate).
16. **DC** — D.C. Law 26-189 decoupled 2026 standard deductions ($15,000/$22,500/$30,000, not federal $16,100/$32,200) and 4.00%–10.75% brackets.
17. **NJ** — Statutory NJ-1040 filing thresholds ($10,000/$20,000), $1,000/$1,500 exemptions, and continuous Schedule A/B brackets (1.40%–10.75%).
18. **NM** — 2026 HB 252 federal-taxable-income base, PIT-1 Line 14 Low- and Middle-Income Tax Exemption worksheet, and 1.50%–5.90% schedules.
19. **VT** — 2026 Form IN-111 standard deductions ($7,850/$11,450/$15,700), $5,400 exemptions, 3.35%–8.75% schedules, and statutory 3% minimum tax floor above $150,000 AGI.
20. **HI** — 2026 Act 46 standard deductions ($8,000/$12,000/$16,000), $1,144 exemptions, and 12-bracket schedules (1.40%–11.00%) for Single/MFS, HOH, and MFJ.
21. **AR** — 2026 rate cut (3.70% top rate), $2,470/$4,940 standard deductions, dual-table schedules (≤$94,700 vs >$94,700), and $94,701–$97,600 bracket-adjustment phaseout ($290 stepping down $10 per $100).

## Remaining Blocked Jurisdictions (7 / 51)

| Jurisdiction | Exact Blocker |
| --- | --- |
| **AL** | Sliding-scale Form 40 Standard Deduction Chart ($25,500–$35,500) and 100% Federal Income Tax Liability Deduction worksheet require official 2026 Form 40 normalization. |
| **CT** | 2026 CT-1040 Personal Exemption Phaseout table, 3% lower-bracket benefit phaseout table, and high-income Benefit Recapture table require exact line-by-line normalization from `ct-2026-1040-instructions.pdf`. |
| **LA** | `RIB 26-005` ($12,875/$25,750) is explicitly an employer withholding notice; final 2026 annual CPI-U standard deduction and IT-540 bridge remain required (no withholding proxy). |
| **MD** | 2026 Schedule I/II brackets (up to 6.50%) and exemption phaseout are verified, but 2026 annual indexed flat standard deduction under Tax-General §10-217 (2025 base $3,350/$6,700 vs withholding $3,400/$6,800/$6,850) requires official 2026 Comptroller annual confirmation. |
| **MO** | AGI-tiered Federal Income Tax Deduction (5%–35%, capped $5,000/$10,000) and MFJ combined-return separate spousal tax computation require official 2026 MO-1040 normalization. |
| **NY** | Chapter 59 (Laws of 2025) 2026 rate schedule (0.1% lower-bracket cuts) and multi-tier IT-201 Supplemental Tax Benefit Recapture Worksheet (for NYAGI > $107,650) require official 2026 IT-201 normalization. |
| **OR** | 2026 MFJ/HOH Federal Tax Subtraction phaseout step values ($250,000–$290,000) and annual federal-liability subtraction linkage require official 2026 Form OR-40 / Pub OR-17 confirmation (not withholding tables). |

## Registry Reconciliation
- Created `ca-ks-batch4-evidence-2026.json` (canonical SHA-256 `d43e4d4a3921fb81f8974525e784215da46f6d171e8c36e4bfdd6113493886af`) binding all 9 verified retained official captures for **CA** (2 files) and **KS** (7 files).
- Reconciled `CA` and `KS` in `registry.json` from `NOT_RESEARCHED` to `RESEARCHED` (`RESEARCHED_PENDING_REVIEW`, `reviewerAttested: false`, `NOT_AUTHORIZED`). `reviewer-decision-register.json` unchanged (`0 / 51` authorized).
