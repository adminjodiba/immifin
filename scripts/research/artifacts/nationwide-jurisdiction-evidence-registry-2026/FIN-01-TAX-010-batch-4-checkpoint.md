# FIN-01-TAX-010 — Batch 4 Estimation Scope Checkpoint

**Checkpoint date:** 2026-11-26  
**Workspace:** `C:\Temp\immifin-finance-calculator-v4` only  
**Environment controls preserved:** `IMMIFIN_WRITE_FREEZE=true`; `IMMIFIN_ENVIRONMENT=development`  
**Scope:** Ordinary full-year-resident W-2 statewide estimates under Standard W-2 Estimation Profile V2.0. This checkpoint is not evidence binding, reviewer authorization, runtime activation, or production readiness.

## Batch 4 outcome

| Jurisdiction | Legal parameters established | Calculation implemented | Numerical validation | Before-credit estimate | Final liability | Official evidence captured | Evidence bound | Reviewer authorized | Runtime activated | Boundary |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CA | Yes — 2026 Schedule X/Y/Z, standard deductions, 1% taxable-income amount above $1M | Yes | Passed | Yes | No | Yes | No | No | No | Personal/dependent exemption-credit phaseouts and ordinary credit eligibility remain unresolved; SDI/PFL are separate and unchanged. |
| AL | Partial | No | Not started | No | No | Partial | No | No | No | Current annual Form 40 resident bridge, deduction/exemption parameters, and rate table not retained. |
| AR | Partial | No | Not started | No | No | Partial | No | No | No | Current annual resident instructions, deductions/exemptions, and credit authority not retained. |
| CT | Partial — federal AGI plus/minus CT modifications | No | Not started | No | No | Partial | No | No | No | Complete annual rates/recapture and credits remain required. |
| DE | Partial — official rate framework | No | Not started | No | No | Partial | No | No | No | PIT-RES bridge, deductions, personal credits, and complete credit authority remain required. |
| DC | No | No | Not started | No | No | No | No | No | No | D-40 annual authority could not be retained; endpoint moved/returned 404 and MyTax DC requires cookies. |
| HI | Partial — rate-table schedules after December 31, 2024 | No | Not started | No | No | Partial | No | No | No | N-11 bridge, standard deduction, exemptions, and credits remain required. |
| KS | Yes — statutory federal-AGI starting point; standard deductions; ordinary personal/dependent/HOH exemptions; and 2024-and-later rates | Yes | Passed | Yes | No | Yes | No | No | No | Corrected in FIN-01-TAX-010B: $3,605/$8,240/$4,120/$6,180 standard deductions and statutory $9,160/$18,320 personal, $2,320 dependent, and $2,320 HOH exemptions reduce taxable income before rates. HB 2629 is died and excluded. Individual-credit eligibility/amounts remain unresolved, so the V2 profile reports tax before credits only. |
| ME | No | No | Not started | No | No | No | No | No | No | Direct 2026 official rate-schedule capture returned HTTP 403; 1040ME authority remains required. |

## California calculation boundary

The V2 branch derives California taxable income from the ordinary-profile federal AGI less the retained 2026 California standard deduction: $5,900 for single/MFS and $11,800 for MFJ/HOH. It applies the official Schedule X/Y/Z published base-tax schedules and separately adds 1% of California taxable income above $1,000,000. It reports this result only as `taxBeforeCreditsCents` because the profile does not yet retain the complete 2026 exemption-credit phaseout and ordinary-credit rules. It never treats unresolved credits as zero.

California employee SDI/PFL is not part of this state-income-tax branch and was not changed.

## Captures

- California 2026 tax-rate schedules: `17d22dcf30285cc45c692f6c7ad2805593d95d5c264887da14156d4b992643b3`.
- California FTB October 2026 Tax News / indexing announcement: `9f138c312ad93bf32011bf74906d19e50f147bb5598d8cc43da1f6f1c778fa5e`.
- Connecticut 2026 CT-1040ES: `9acc155236a24c9bce3ab62d6604036c16d60bb425c37778814d770f34765068`.
- Hawaii rate-table page: `d95dce3084e4baa67e10b8d815930130bec2786c78a71ff1cf8690fc85e1d2bb`.
- Alabama individual-income-tax hub: `118ffbe54744fa41189c2ce49f3ea4e09cd8c9dd3f9c92e1ab96f3286ed576ec`.
- Kansas statutes 79-32,110 / 110b / 117 / 119: `09a3780223f6adc47c541dbc4b26f6a7b1a656cd65728ecf16788db27e835102`; `358e45e5b65a01c7092c61c8f1ff06a08e6fbc2c2832d59d80893670c4bb5f29`; `39b6021effd34cf8c2c0de299d9e4a4981c6520ecb6d06914c18549cc45b6577`; `8896edf96b0dc479f831ba8c9e2ebf233640e2dddf469b8abb26c77f12b921b5`.
- Kansas correction sources: current 79-32,119 (`c46b4dddb4b189ea96a3e109334e207341884466b00bc773cfc0722044992ccd`), 79-32,121b (`c11c66f6ff4241650a40b84cbe159804eab583ba1d4622e81e4adf6a2350db62`), enacted 2026 HB 2029 (`bb85a801a0f2c5f5ffb72106bd3607dec726d7c9915cd9c6a8b3c741037f546a`), and official HB 2629 bill status (`32fc19d52e8889719988b0a1ae2da1079a62c352e0c0e1fc0e701b7ed93015bb`) showing Died. Kansas DOR FAQ/booklet direct capture remained TLS-blocked; HB 2629 was not treated as law.

Maine direct rate-schedule capture returned HTTP 403. Kansas direct K-40ES capture failed TLS. California form-index/browser fetches returned HTTP 403, but the official files were captured by direct request. No unavailable bytes or hashes were fabricated.

## Non-changes

- Louisiana, Ohio, and Utah were not re-researched or implemented.
- No evidence binding, reviewer decision, trusted runtime fixture, or normal runtime authorization was added or changed.
- No UI, federal formula, savings formula, California SDI/PFL behavior, database, deployment, commit, or push changed.
- The frozen nationwide tax-engine workspace was not modified.