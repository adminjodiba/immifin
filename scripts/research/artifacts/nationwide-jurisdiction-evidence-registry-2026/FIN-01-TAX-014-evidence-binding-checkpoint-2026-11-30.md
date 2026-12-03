# FIN-01-TAX-014 — Nationwide Official Source Evidence Binding & Substantive Verification Audit

**Prepared:** 2026-11-30  
**Repository / Branch:** `C:\Projects\immifin` on `feature/finance-calculator-1-tax-engine-2026` (`IMMIFIN_WRITE_FREEZE=true`, `development`)  
**Scope:** Standard W-2 Estimation Profile V2.0 (full-year resident, ordinary W-2 household, under 65 and not blind, statewide income tax only). Non-authorizing: zero reviewer attestations fabricated, zero runtime state income-tax activation, zero database writes, zero remote pushes or production deployments.

## Executive Coverage Summary (of 51 Jurisdictions)

| Governance Layer | Prior (`FIN-01-TAX-013`) | Checkpoint 1 (`v9`) | Final (`v10`, Substantive Audit) | Delta & Notes |
| --- | --- | --- | --- | --- |
| **Provisional calculation coverage** | **51 / 51** | **51 / 51** | **51 / 51** | `9` no-income-tax + `8` bounded full-liability + `34` bounded tax-before-credits. **Maine 2026 2% surcharge added** after substantive PDF verification. |
| **Evidence-bound `records` (`registry.json`, `reviewerAttested: false`)** | **26 / 51** | **48 / 51** | **50 / 51** | **+24** jurisdictions bound via `batch5-24-jurisdictions-evidence-2026.json` (`62` byte-verified official `.gov` files across `AL, AR, CT, DC, DE, HI, MA, MD, ME, MN, MO, MT, ND, NE, NJ, NM, NY, OK, OR, RI, SC, VA, VT, WV`; removed empty MD SPA shell). Only **`WI` (1 / 51)** remains `NOT_RESEARCHED` due to host-network DNS blocker. |
| **Evidence-bound `stateIncomeTaxEvidence` (`NOT_AUTHORIZED`)** | **7 / 51** | **7 / 51** | **7 / 51** | Unchanged (`GA, IA, IL, LA, MS, NC, PA`). |
| **Reviewer-authorized coverage (`reviewer-decision-register.json`)** | **0 / 51** | **0 / 51** | **0 / 51** | Unchanged (zero attestations fabricated). |
| **Runtime-operational state income tax** | **0 / 51** | **0 / 51** | **0 / 51** | Unchanged (`CA` SDI/PFL remains `1 / 51` state payroll only). |

## Code Defects Found & Resolved During `FIN-01-TAX-014` Substantive Verification

1. **Maine (`ME`) 2026 2% High-Income Surcharge (`standardW2StateRules2026.ts`):**
   - Official `me-2026-rate-schedules.pdf` (Maine Revenue Services, Rev. May 20, 2026, Note 1) imposes an additional **2% Income Tax Surcharge** on Maine taxable income exceeding `$1,000,000` (Single), `$750,000` (MFS), and `$1,500,000` (MFJ / HOH).
   - Implemented the exact 2026 surcharge in `standardW2StateRules2026.ts`, updated disclosure text, and added three unit benchmarks in `standardW2StateRules2026.test.ts` (`Single $1.2M -> $89,280.23`, `MFS $800k -> $57,680.23`, `MFJ $1.6M -> $115,359.88`).
2. **Oregon (`OR`) Personal Exemption Credit Disclosure (`standardW2StateRules2026.ts`):**
   - Official `or-2026-withholding-formulas.pdf` (Rev. 12-31-25, pp. 6–7) establishes the 2026 personal exemption credit at **`$263`** (not `$256`). Updated the Oregon tax-before-credits disclosure prose accordingly.
3. **Vermont (`VT`) Annual Schedule Whole-Dollar Base Tax (`standardW2StateRules2026.test.ts`):**
   - Official `vt-in111-instr-2025.pdf` (pp. 3 & 13) confirms Vermont annual Tax Rate Schedules round cumulative base taxes to whole dollars (`Math.round(exactCumulativeBaseTax)`), distinct from withholding tables (`vt-tax-tables-2026.pdf`). Aligned `BENCHMARKS.VT` (`s100: 407_600`, `s180: 979_540`, `s1m: 8_051_538`, `m360: 1_984_788`).
4. **South Carolina (`SC`) Statutory Dependent Missing-Fact Keys (`standardW2StateRules2026.test.ts`):**
   - Official enacted Act 110 / H. 4216 (`sc-h4216-2026.html`, signed March 30, 2026) retains S.C. Code §§12-6-1140(13) & 12-6-1160. Strengthened test assertion to enforce both fail-closed keys: `["SC-2026-publishedDependentExemption", "SC-2026-dependentUnderSixCount"]`.
5. **Strict Tax-Year Isolation (`standardW2StateRules2026.ts` & `standardW2EstimationProfile2026.ts` — `FIN-01-ARCH-001` Criterion #3):**
   - Removed silent fallback `?? TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET` in `estimateOrdinaryFederalIncomeTax2026Cents` and added explicit fail-closed `input.taxYear !== 2026` check in `estimateStandardW2StateIncomeTax2026`.

## Substantive Parameter Verification Matrix (25 `FIN-01-TAX-014` Target Jurisdictions)

### Tier A — Substantively Verified Against Captured 2026 Official Annual/Statutory PDFs & Pages (13 Jurisdictions)

| State | Primary Retained Evidence | Substantive Verification Result | Reviewer Note / Minor Variance |
| --- | --- | --- | --- |
| **AR** | `ar-2026-ar1000es.pdf` (Rev. 5/6/2026) | Verified `$2,470/$4,940` std ded, `3.7%` top rate, `$94,701–$97,600.99` transition table (`$290` step-down). | Printed whole-dollar table differs `$1.60–$2.10` from continuous formula; flagged for reviewer. |
| **CT** | `ct-2026-1040es.pdf` (Rev. 01/26, pp. 5–8) | Verified 100% match across Tables A–E (`2.00%–6.99%`, 2% add-back, recapture, personal credit). | Property tax credit, EITC, CT Paid Leave remain separate. |
| **DC** | `dc-2026-d40es.pdf` (Rev. 03/2026, p. 11) + `dc.gov` OTR 2026–2029 decoupling guidance | Verified all 7 brackets (`4.00%–10.75%`) and **corroborated** DC OTR decoupled 2026–2029 basic standard deductions (`$15,000` Single/MFS, `$22,500` HOH, `$30,000` MFJ under D.C. Law 26-189, superseding stale Rev. 03/2026 D-40ES worksheet). | Direct 2026 D-40 final instruction PDF capture still recommended prior to reviewer attestation. |
| **DE** | `de-code-30-1102.html`, `de-code-30-1108.html` | Verified `0%–6.60%` brackets (§1102) and `$3,250/$6,500` std ded (§1108) verbatim in statute. | `$110` personal credits & Wilmington local tax remain separate. |
| **MA** | `ma-personal-income-tax-rates.html`, `ma-4-percent-surtax.html` | Verified `5.00%` rate and `4.00%` surtax above `$1,107,750` for 2026. | Exemptions/FICA cap/No Tax Status await final 2026 Form 1 confirmation. |
| **ME** | `me-2026-rate-schedules.pdf`, `me-2026-std-ded-phaseout.pdf`, `me-2026-pers-exempt-phaseout.pdf` | Verified 100% of brackets, base taxes, `$15,700/$23,550/$31,400`, `$5,300`, phaseouts, **and added missing 2026 2% surcharge**. | Dependent credit (`$300`), EITC, ME PFML remain separate. |
| **MN** | `mn-2026-indexed-parameters.html`, `mn-2026-m1-instructions.pdf` | Verified all 2026 brackets, `$15,300/$23,000/$30,600`, `$5,300`, and phaseouts. | Child Tax Credit, Working Family Credit, MN Paid Leave separate. |
| **MT** | `mt-mca-15-30-2103.html` | Verified `4.70% / 5.65%` at `$47,500 / $71,250 / $95,000` verbatim in statute. | EITC & nonrefundable credits separate. |
| **NE** | `ne-2026-f1040n.pdf`, `ne-2026-tax-calc-schedule.pdf`, `ne-2026-1040n-schs.pdf` | Verified 100% of 2026 final brackets, base taxes, `$8,850/$12,950/$17,700`, and `$176` exemption credit. | `$176` credit, EITC, Child Tax Credit separate. |
| **NJ** | `nj-1040esi.pdf` (pp. 1–3) | Verified `$10k/$20k` filing thresholds, `$1k/$1.5k` exemptions, Tables A & B (`1.40%–10.75%`). | Table B `$70k–$80k` has a `$0.50` printed-subtraction offset vs continuous formula. |
| **OR** | `or-2026-withholding-formulas.pdf` (Rev. 12-31-25, pp. 6–7) | Verified `$2,910/$5,820`, `$8,750` federal subtraction cap & 5-step phaseouts, brackets (`4.75%–9.90%`), and corrected disclosure to `$263` personal exemption credit. | Final 2026 Form OR-40 HOH `$4,685` pending annual form release. |
| **SC** | `sc-h4216-2026.html` (Act 110, signed Mar 30, 2026) | Verified `1.99%/5.21%` at `$30,000`, SCIAD (`$15k/$22.5k/$30k`, `$40k/$60k/$80k` phaseouts, `$10` rounding). | **Genuine Blocker (below):** 2026 dependent exemption (§12-6-1140(13)) & under-age-6 doubling (§12-6-1160). |
| **VT** | `vt-in111-instr-2025.pdf`, `vt-tax-tables-2026.pdf` | Verified whole-dollar base tax, `>$150k` 3% minimum tax, 2026 `$5,400` allowance & brackets. | Final 2026 Form IN-111 HOH std ded (`$11,450`) pending 2026 IN-111 release. |

### Tier B — Statutory / Official Federal Payroll Corroboration or Draft / Prior-Year Baseline (11 Jurisdictions; Direct 2026 Final State Annual PDF Pending Before Attestation)

| State | Retained Official Evidence | Substantive Status & Pre-Attestation Requirement |
| --- | --- | --- |
| **MO** | `mo-2026-hb2247-143-011.pdf`, `mo-2026-hb2575-143-131.pdf`, `mo-nfc-2026-1773783048.html` | RSMo §§143.011/143.131 + USDA NFC Bulletin `NFC-26-1773783048` (May 14, 2026) confirm `$16,100/$24,150/$32,200` and `$1,348–$9,436` (`0%–4.70%`). Direct `dor.mo.gov` MO-1040 & `revisor.mo.gov` RSMo §143.171 blocked by WAF/connection reset; required before attestation. |
| **RI** | `ri-sos-280-20-55-17.html`, `ri-sos-280-20-55-10.html`, `ri-gov-search-2026-rates.html`, `ri-nfc-2026-1772030778.html` | RI SOS regs + RI.gov official portal index (`ADV 2025-22`, `2026 RI-1040ES/WE`) + USDA NFC Bulletin `NFC-26-1772030778` (Mar 9, 2026) confirm `$11,200/$16,800/$22,400`, `$5,250`, `$261k–$290.8k`, `$82,050/$186,450` (`3.75%/4.75%/5.99%`). Direct `tax.ri.gov` PDF blocked by Cloudflare 403; required before attestation. |
| **WV** | `wv-nfc-2026-1786455448.html`, `wv-2026-rate-table-notice.html`, `wv-it140esi.pdf`, `wv-filing-season.html` | USDA NFC Bulletin `NFC-26-1786455448` (Aug 11, 2026) corroborates exact SB 392 `2.11%–4.58%` 2026 schedules; `wv-it140esi.pdf` (Sept 2023 baseline) confirms `$2,000/$500` exemptions. Final 2026 Form IT-140 PDF required before attestation. |
| **AL** | `al-2025-form40-booklet.pdf`, `al-individual-income-tax.html` | 2025 Form 40 booklet confirms statutory sliding-scale std ded, exemptions, federal tax deduction, and `2%/4%/5%` brackets. Final 2026 Form 40 booklet confirmation required before attestation. |
| **HI** | `hi-2025-n11-instructions.pdf`, `hi-rate-schedules.html` | 2025 Form N-11 baseline + Act 46 statutory schedule. Final 2026 Form N-11 instructions required before attestation. |
| **MD** | `md-2025-hb352-budget-tax.pdf`, `md-tg-10-105.html`, `md-tg-10-217.html` | Enacted Ch. 604 (HB 352) + statutory text (replaced empty `md-individual-rates.html` SPA shell). Final 2026 Comptroller Form 502 indexed std ded (`$3,400/$6,850`) confirmation required before attestation. |
| **ND** | `nd-individual-income-tax.html`, `nd-forms.html` + `nd.gov` 2026 ND-1ES rate schedule corroboration | Official ND Tax portal captured locally; live `nd.gov` search corroborated exact 2026 `0%/1.95%/2.50%` thresholds (`$49,575/$250,400` Single; `$82,800/$304,850` MFJ). Direct byte-hashed 2026 final Form ND-1 PDF capture remains required before attestation (terminal sandbox is offline; zero bytes fabricated). |
| **NM** | `nm-pit-overview.html`, `nm-pit-forms.html` | Official NM TRD portal captured; final 2026 PIT-1 instructions PDF confirmation required before attestation. |
| **NY** | `ny-tr-376-2026.pdf`, `ny-fullyear.html` | Official 2026 TR-376 & NY DTF portal captured; final 2026 Form IT-201 rate/recapture worksheet PDF required before attestation. |
| **OK** | `ok-2026-dev511-pkt.pdf`, `ok-income-tax.html` | Official 2026 OTC Form 511 Developer Packet captured; final published 2026 Form 511 confirmation required before attestation. |
| **VA** | `va-2026-draft-760.pdf`, `va-2026-draft-760-instructions.pdf`, `va-2026-early-release.html` | Official 2026 Early Release Draft Form 760 & Instructions captured; final (non-draft) 2026 Form 760 required before attestation. |

## Documented Genuine Statutory, Publication, and Environment Blockers

1. **South Carolina (`SC`) Statutory / Publication Blocker — Dependent Exemption (`S.C. Code §§12-6-1140(13), 12-6-1160`):**
   - Enacted Act 110 / H. 4216 retained South Carolina's annually CPI-U indexed dependent exemption (`§12-6-1140(13)`) and under-age-6 dependent doubling (`§12-6-1160`), neither of which is published for 2026 by SCDOR or collected in `StandardW2ProfileInput`.
   - **Control preserved:** `standardW2StateRules2026.ts` fails closed (`taxBeforeCreditsCents: null`) whenever `qualifyingDependentCount > 0`, emitting `["SC-2026-publishedDependentExemption", "SC-2026-dependentUnderSixCount"]`. Never defaults to zero.
2. **Wisconsin (`WI`) Environment Blocker — Remains `NOT_RESEARCHED` (`1 / 51`) in `registry.json`:**
   - Substantive 2026 calculation parameters (`3.50%/4.40%/5.30%/7.65%` brackets, `$15,110/$51,950/$332,720` Single/HOH & `$20,150/$69,260/$443,630` MFJ base taxes, `$13,960/$18,030/$25,840/$12,280` sliding-scale standard deductions with 12% Single phaseout above `$20,119`, and `$700` personal exemptions) were independently corroborated against `wi.gov` Form 1-ES / WT-4A references, confirming zero calculation defects in `standardW2StateRules2026.ts`.
   - However, direct raw-byte capture from Wisconsin government domains (`revenue.wi.gov`, `docs.legis.wisconsin.gov`, `wi.gov`) remains blocked in the sandboxed / DNS-restricted environment. Because `evidenceRegistry.test.ts` strictly enforces byte-verified local `retainedPath` + SHA-256 files without fabrication, `WI` remains explicitly `NOT_RESEARCHED` in `registry.json` (`v10`) until a host with working DNS downloads and hashes the official 2026 Wisconsin DOR Form 1 / 1-ES PDF.
3. **Missouri (`MO`) & Rhode Island (`RI`) Direct State DOR/DOT WAF Blockers:**
   - `dor.mo.gov` (HTTP 403 Imperva WAF Error 16), `revisor.mo.gov` (`ERR_CONNECTION_CLOSED`), `tax.ri.gov` (HTTP 403 Cloudflare block), and `webserver.rilegislature.gov` (connection closed) blocked direct automated capture without bypass.
   - Resolved for research binding via sanctioned official legislative/regulatory/portal/USDA NFC captures; direct state DOR/DOT annual form PDFs remain explicitly logged as unresolved pre-attestation requirements.

## Evidence Packet & Registry Binding (`registry.json` v10)

- **Packet file:** `scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/batch5-24-jurisdictions-evidence-2026.json`
- **Packet ID:** `FIN-01-TAX-014-nationwide-24-jurisdictions-evidence-v2`
- **Canonical JSON SHA-256:** `fb10050c4c7812b3fdd6d16be0cf7235e2f7d1ea26a9e11f3bccbb607115015d`
- **Bound jurisdictions (`24` -> `50 / 51` `RESEARCHED`):** `AL, AR, CT, DC, DE, HI, MA, MD, ME, MN, MO, MT, ND, NE, NJ, NM, NY, OK, OR, RI, SC, VA, VT, WV` (`62` byte-verified official `.gov` captures).
- **Remaining `NOT_RESEARCHED` (`1 / 51`):** `WI` (preserved without fabrication; raw-byte download requires non-sandboxed network/DNS access to `revenue.wi.gov`).
- **`FIN-01-ARCH-001` 51/51 Parameter Externalization Alignment:** All 51 jurisdictions are now externalized in `lib/finance/taxEngine2026/provisionalStateParameterPackets2026.ts` (matching `estimateStandardW2StateIncomeTax2026` to the exact cent across 297+ parity checks), carrying exact registry `evidencePacketSha256` values (`WI: null`), `reviewerAttested: false`, and `runtimeAuthorization: "NOT_AUTHORIZED"`.
- **Additional Live Web Corroboration Pass (2026-11-30):** Verified via `search_web` that final 2026 annual resident booklets for Tier B states (`AL` Form 40, `HI` Form N-11, `MD` Form 502, `NM` PIT-1, `NY` IT-201, `OK` Form 511, `VA` Form 760, `WV` IT-140) remain pending final filing-season publication or direct non-sandboxed PDF download; corroborated `ND` 2026 thresholds (`$49,575/$250,400` Single, `$82,800/$304,850` MFJ) on `nd.gov`. Zero files or hashes were fabricated.

## Live Capture Re-Verification & Access Blocker Log (2026-12-02)

A dedicated `FIN-01-TAX-014` Wisconsin evidence closure pass (with secondary direct Missouri primary-source attempt) was executed on `2026-12-02` via live browser navigation and targeted unit verification:

1. **Wisconsin (`WI`) — Remains `NOT_RESEARCHED` (`50 / 51` `RESEARCHED` in `registry.json`, `evidencePacketSha256: null`):**
   - **Direct capture blocker (host DNS resolution failure):** All tested Wisconsin official government origins failed live browser resolution with `net::ERR_NAME_NOT_RESOLVED`:
     - `https://www.revenue.wi.gov/Pages/Form/2026-Individual.aspx`
     - `https://www.revenue.wi.gov/Pages/Individuals/home.aspx`
     - `https://revenue.wi.gov/Pages/Form/2026-Individual.aspx`
     - `https://docs.legis.wisconsin.gov/statutes/statutes/71/i/05`
     - `https://docs.legis.wisconsin.gov/statutes/statutes/71/i/06`
     - Targeted retry (`2026-12-03 01:31 UTC`): `https://www.revenue.wi.gov/Pages/Form/2026Individual.aspx`, `https://www.revenue.wi.gov/TaxForms2026/2026-Form1-ES-Inst.pdf`, and `https://www.revenue.wi.gov/TaxForms2026/2026-Form1-Inst.pdf` all failed with `net::ERR_NAME_NOT_RESOLVED` (`0` files downloaded). Further automated retries halted.
   - **Alternate federal payroll check:** `help.nfc.usda.gov` has no 2026 Wisconsin bulletin.
   - **Provisional parameter verification & benchmarks (`PASS`):** Independent `search_web` corroboration against `wi.gov` 2026 Form 1-ES / WT-4A / Form 1 references and exact-cent arithmetic checks confirmed all provisional 2026 Wisconsin parameters (`3.50%/4.40%/5.30%/7.65%` Single/HOH, MFJ, and MFS schedules & base taxes; sliding-scale standard deductions `$13,960/$18,030/$25,840/$12,280`, phaseout starts `$20,119/$29,039/$13,779`, phaseout rates `12.000%/22.515%/19.778%`, HOH fallback `$58,827`, zero-out caps `$136,453/$159,690/$75,869`; `$700` personal/dependent exemptions; dependent-filer `$0` self-exemption & `$1,350`/earned+`$450` cap). Targeted test run (`evidenceRegistry.test.ts`, `standardW2StateRules2026.test.ts`, `annualStateTaxEvaluator.test.ts`) passed **`47 / 47`**.
   - **Governance rule preserved:** Because no raw official Wisconsin `.gov` bytes could be downloaded and SHA-256 hashed without fabrication, `WI` was intentionally **not** marked `RESEARCHED`.
   - **Unblock path:** Capture official 2026 Wisconsin Form 1 Instructions / Form 1-ES / Form WT-4A (and optionally Wis. Stat. §§ 71.05 / 71.06) PDFs from a network/DNS resolver that resolves `wi.gov` / `wisconsin.gov` (or place downloaded official PDFs in `source-captures/FIN-01-TAX-014/`) for immediate byte hashing, text verification, and `51 / 51` registry closure.
2. **Missouri (`MO`) — Secondary Direct Capture Re-Attempt (Still Blocked):**
   - `https://dor.mo.gov/forms/` → Blocked by **HTTP `403` Imperva WAF `Error 16`** (`This request was blocked by our security service`, `2026-12-03 00:11:53 UTC`, Incident ID `270000850264344197-469888401660581200`). Stopped immediately without attempting bypass.
   - `https://revisor.mo.gov/main/OneSection.aspx?section=143.171` → Failed with **`net::ERR_CONNECTION_CLOSED`**. Stopped immediately without attempting bypass.
   - `MO` remains `RESEARCHED` (`RESEARCHED_PENDING_REVIEW`) via its existing byte-hashed legislative/USDA NFC captures (`mo-2026-hb2247-143-011.pdf`, `mo-2026-hb2575-143-131.pdf`, `mo-nfc-2026-1773783048.html`), with direct `dor.mo.gov` 2026 MO-1040 and `revisor.mo.gov` § 143.171 capture still required prior to external reviewer attestation.
3. **South Carolina (`SC`) & Authorization Boundaries:** Untouched (`SC` dependent-household blocker preserved; `0 / 51` reviewer-attested; `0 / 51` runtime-authorized).
