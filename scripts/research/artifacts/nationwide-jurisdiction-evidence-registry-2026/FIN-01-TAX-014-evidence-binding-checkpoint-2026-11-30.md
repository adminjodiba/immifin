# FIN-01-TAX-014 — Nationwide Official Source Evidence Binding Checkpoint

**Prepared:** 2026-11-30  
**Repository / Branch:** `C:\Projects\immifin` on `feature/finance-calculator-1-tax-engine-2026` (`IMMIFIN_WRITE_FREEZE=true`, `development`)  
**Scope:** Standard W-2 Estimation Profile V2.0 (full-year resident, ordinary W-2 household, under 65 and not blind, statewide income tax only). Non-authorizing: zero reviewer attestations fabricated, zero runtime state income-tax activation, zero database writes, zero remote pushes or production deployments.

## Executive Coverage Summary (of 51 Jurisdictions)

| Governance Layer | Previous (`FIN-01-TAX-013`) | Current (`FIN-01-TAX-014`) | Delta & Notes |
| --- | --- | --- | --- |
| **Provisional calculation coverage** | **51 / 51** | **51 / 51** | Unchanged (`9` no-income-tax + `8` bounded full-liability + `34` bounded tax-before-credits). |
| **Evidence-bound `records` (`registry.json`, `reviewerAttested: false`)** | **26 / 51** | **48 / 51** | **+22** jurisdictions reconciled and hash-bound via `batch5-22-jurisdictions-evidence-2026.json` (`45` verified official `.gov` captures across `AL, AR, CT, DC, DE, HI, MA, MD, ME, MN, MT, ND, NE, NJ, NM, NY, OK, OR, SC, VA, VT, WV`). **3 / 51** remain explicitly `NOT_RESEARCHED` (`MO, RI, WI`). |
| **Evidence-bound `stateIncomeTaxEvidence` (`NOT_AUTHORIZED`)** | **7 / 51** | **7 / 51** | Unchanged (`GA, IA, IL, LA, MS, NC, PA`). |
| **Reviewer-authorized coverage (`reviewer-decision-register.json`)** | **0 / 51** | **0 / 51** | Unchanged (zero attestations fabricated). |
| **Runtime-operational state income tax** | **0 / 51** | **0 / 51** | Unchanged (`CA` SDI/PFL remains `1 / 51` state payroll only). |

## Resolution of Two `FIN-01-TAX-014` Test Discrepancies (`standardW2StateRules2026.test.ts`)

1. **Vermont (`VT`) annual Tax Rate Schedule whole-dollar base taxes (`standardW2StateRules2026.test.ts:66`):**
   - Verified directly against official Vermont Form IN-111 Instructions (`vt-in111-instr-2025.pdf`, Page 3 *"Use Whole Dollars"* and Page 13 *"2025 Vermont Tax Rate Schedules"*): Vermont rounds cumulative base taxes in its annual Tax Rate Schedules to the nearest whole dollar (`Math.round(exactCumulativeBaseTax)`), distinguishing annual return tax liability from unrounded employer withholding tables (`vt-tax-tables-2026.pdf`).
   - All 12 bracket base-tax entries across Single, MFJ, HOH, and MFS in `VT_SCHEDULES` (`standardW2StateRules2026.ts:366-391`) match `Math.round(exactCumulativeBaseTax)` to the exact dollar (e.g., Single `$50,750 * 3.35% = $1,700.125 -> $1,700.00`).
   - Updated `BENCHMARKS.VT` in `standardW2StateRules2026.test.ts` from legacy withholding-table cents to the verified Form IN-111 annual schedule values: `s100: 407_600` (`$4,076.00`), `s180: 979_540` (`$9,795.40`), `s1m: 8_051_538` (`$80,515.38`), `m360: 1_984_788` (`$19,847.88`).
2. **South Carolina (`SC`) Act 110 / H. 4216 dependent missing-fact guard (`standardW2StateRules2026.test.ts:165`):**
   - Verified directly against enacted South Carolina Act 110 / H. 4216 (`sc-h4216-2026.html`, signed March 30, 2026, effective for tax years beginning after 2025): Act 110 added SCIAD (S.C. Code §12-6-1140(15)) and 1.99%/5.21% brackets (§12-6-510(C)) while leaving in place S.C. Code §12-6-1140(13) (annually CPI-U indexed dependent exemption) and §12-6-1160 (under-age-6 doubling).
   - Strengthened `standardW2StateRules2026.test.ts:165` to assert both exact statutory missing-fact keys emitted by `standardW2StateRules2026.ts:1062`: `["SC-2026-publishedDependentExemption", "SC-2026-dependentUnderSixCount"]`.

## Evidence Packet & Registry Binding (`registry.json` v9)

- **Packet file:** `scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/batch5-22-jurisdictions-evidence-2026.json`
- **Packet ID:** `FIN-01-TAX-014-nationwide-22-jurisdictions-evidence-v1`
- **Canonical JSON SHA-256:** `173a6bc69633a5d77137643e510257b13474216a4ec3943a3d8b139b97666efe`
- **Bound jurisdictions (+22 -> 48 / 51):** `AL, AR, CT, DC, DE, HI, MA, MD, ME, MN, MT, ND, NE, NJ, NM, NY, OK, OR, SC, VA, VT, WV`
  - Includes `+2` newly captured official `mass.gov` pages (`ma-personal-income-tax-rates.html`, `ma-4-percent-surtax.html`) combined with existing verified `FIN-01-TAX-010`, `FIN-01-TAX-010A`, `FIN-01-TAX-011`, and `FIN-01-TAX-014` official captures (`45` retained files total, every file SHA-256 verified byte-for-byte in `evidenceRegistry.test.ts`).
  - Excluded `FIN-01-TAX-010A/ct-2026-1040-instructions.pdf` from packet binding because byte inspection showed an HTML payload rather than a PDF; Connecticut binds its verified 431 KB official PDF `FIN-01-TAX-010/ct-2026-1040es.pdf` (`9acc1552...`).
- **Supplemental captures retained on disk (already `RESEARCHED`):** `LA` (`la-2026-individual-forms.html`) and `OH` (`oh-annual-tax-rates.html`, `oh-whats-new.html`).

## Remaining `NOT_RESEARCHED` Jurisdictions (3 / 51)

Automated direct `.gov` HTTPS byte capture was blocked without anti-bot bypass for three remaining jurisdictions; they remain honestly `NOT_RESEARCHED` in `registry.json` pending manual/direct official capture:

| Jurisdiction | Environment Blocker Observed (2026-11-30) | Next Action |
| --- | --- | --- |
| **MO** | `dor.mo.gov` returned HTTP 403 WAF; `revisor.mo.gov` timed out. | Acquire official 2026 Missouri DOR tax-rate / MO-1040 & RSMo §§143.011/143.171 captures in a standard browser session and hash-bind. |
| **RI** | `tax.ri.gov` returned HTTP 403 WAF; `webserver.rilegislature.gov` timed out. | Acquire official 2026 Rhode Island Division of Taxation Advisory / RI-1040 rate schedule captures and hash-bind. |
| **WI** | `revenue.wi.gov` and `docs.legis.wisconsin.gov` DNS unresolvable in current host network. | Acquire official 2026 Wisconsin DOR Form 1 / rate & sliding-scale standard deduction captures and hash-bind. |
