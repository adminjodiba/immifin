# FIN-01-RELEASE-002 Reviewer Acceptance Manifest

## Status and common authorization fields

- Tax year: 2026.
- This inventory is a review aid only. It is **not** reviewer attestation, production authorization, canonical publication, or runtime integration.
- Pending-review items require all of: `reviewerId`, `reviewedAt`, `reviewerAttested: true`, current evidence artifact/packet ID and SHA-256, current acceptance-record SHA-256 when an acceptance record exists, and `productionUseAuthorized: true` through the approved external process.
- Current state for every pending-review item below: `reviewerAttested: false`; `productionUseAuthorized: false`.
- A missing or unresolved rule remains unavailable; it must not be treated as zero.

## Existing federal W-2 base

| Component | Exact supported scenario and parameters | Official source / evidence | Limitation | Recommendation |
| --- | --- | --- | --- | --- |
| Federal income tax | Ordinary W-2 household; standard deduction only. 2026 brackets and deductions by filing status: single/MFS $16,100; MFJ $32,200; HOH $24,150. | IRS Rev. Proc. 2025-32 / IRB 2025-45 §4.01 and §4.14; retained ruleset `us-federal-w2-2026-v1`, version `2026.1`. Official URL: `https://www.irs.gov/pub/irs-drop/rp-25-32.pdf`. | Credits, itemization, other income, and unsupported adjustments excluded. | Retain existing verified base; any future change requires normal ruleset provenance review. |
| Social Security | Per-earner W-2 wages up to $184,500; 6.2% employee rate. | SSA 2026 Contribution and Benefit Base. Official URL: `https://www.ssa.gov/oact/cola/cbb.html`; ruleset `us-federal-w2-2026-v1`. | Per-earner calculation only; non-W-2 treatment excluded. | Retain existing verified base. |
| Medicare | Ordinary household W-2 wages; 1.45% employee rate. | IRS Topic No. 560. Official URL: `https://www.irs.gov/taxtopics/tc560`; ruleset `us-federal-w2-2026-v1`. | Non-W-2 treatment excluded. | Retain existing verified base. |
| Additional Medicare | Ordinary household W-2 wages; 0.9% above $200,000 single/HOH, $250,000 MFJ, $125,000 MFS. | IRS Topic No. 560. Official URL: `https://www.irs.gov/taxtopics/tc560`; ruleset `us-federal-w2-2026-v1`. | Withholding reconciliation and non-W-2 treatment excluded. | Retain existing verified base. |

## Pending no-state-wage-income-tax definitions

All entries require the common external authorization fields above. Evidence-packet hashes below are the current canonical reviewer-decision bindings.

| Component | Exact supported scenario / parameter | Official source URL(s) | Packet ID / SHA-256 | Limitation | Recommendation |
| --- | --- | --- | --- | --- | --- |
| TX state individual income tax | Ordinary 2026 W-2 wage income; state component neutral after authorization. | `https://comptroller.texas.gov/transparency/revenue/docs/96-1774.pdf`; `https://star.comptroller.texas.gov/view/9610803L` | `FIN-01-TAX-004A-004D-texas-2026-evidence-packet-v2` / `5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b` | Does not resolve local payroll programs. | Pending reviewer acceptance. |
| FL state individual income tax | Ordinary 2026 W-2 wage income; state component neutral after authorization. | `https://floridarevenue.com/faq/Pages/FAQDetails.aspx?FAQID=1466` | `FIN-01-TAX-005A-FL-2026-v1` / `2589a2207df6c443bea2b1ea142fa8aad91e5876fd101f74e6c586e335ade0de` | Local income/payroll remains separately unresolved. | Pending reviewer acceptance. |
| NV state individual income tax | Ordinary 2026 W-2 wage income; state component neutral after authorization. | Retained official Nevada source is bound in packet. | `FIN-01-TAX-005A-NV-2026-v1` / `2a2acc1a485a5e367254b0a676391becdce5b01c92fb359068e4d68524c5ef3a` | Local income/payroll remains separately unresolved. | Pending reviewer acceptance. |
| NH state individual income tax | Ordinary 2026 W-2 wage income; state component neutral after authorization. | Retained official New Hampshire statutory source is bound in packet. | `FIN-01-TAX-005B-NH-2026-v2` / `0d0e2e08ee3362771019cc46695b48670aff0345d8ee1ecf3fe8306ff5e0d4e7` | Local income/payroll remains separately unresolved. | Pending reviewer acceptance. |
| SD state individual income tax | Ordinary 2026 W-2 wage income; state component neutral after authorization. | Retained official South Dakota source is bound in packet. | `FIN-01-TAX-005A-SD-2026-v1` / `18784bd153bba85d4f54ccfb4c4b8d2e66d0631ffda42947aa3214090401d566` | Local income/payroll remains separately unresolved. | Pending reviewer acceptance. |
| TN state individual income tax | Ordinary 2026 W-2 wage income; Hall income tax repealed for tax years beginning January 1, 2021; former tax did not apply to wages. | `https://www.tn.gov/content/dam/tn/revenue/documents/tax_manuals/august-2022/Hall-Income-Tax.pdf` | `FIN-01-TAX-005A-TN-2026-v1` / `6be3089645a0c9e677ed55da2a6338a15f22830245637cd6028ede518286e98f` | No local income-tax conclusion; Tennessee employer-paid UI exclusion is separate. | Pending reviewer acceptance. |
| WA state individual income tax | Ordinary 2026 W-2 wage income; state component neutral after authorization. | `https://apps.leg.wa.gov/rcw/default.aspx?cite=1.90.100` | `FIN-01-TAX-005A-WA-2026-v1` / `064bb301d69e18981e47ce02c4a98db485c352e17e14afe3ee0a79ef07b33dc2` | Paid Leave and WA Cares remain independently unresolved pending program acceptance. | Pending reviewer acceptance. |
| WY state individual income tax | Ordinary 2026 W-2 wage income; Wyoming ACFR states the state does not impose income, earnings, or wage-based income taxes. | `https://sao.wyo.gov/wp-content/uploads/2026/01/2025-ACFR-12.22.25.pdf`; `https://www.wyoleg.gov/statutes/compress/title39.pdf` | `FIN-01-TAX-005B-WY-2026-v2` / `2329074512f074b00dafbd0713d5580daa5343ab630290973c7ffc46fa155d27` | Employee payroll programs remain unavailable. State PIT evidence is independently corroborated by ACFR; local prohibition is separately grounded in Section 39-12-101. | Pending reviewer acceptance. |

## Supported local income-tax exclusions

| Component | Exact supported scenario / parameter | Official source URL(s) | Packet ID / SHA-256 | Limitation | Recommendation |
| --- | --- | --- | --- | --- | --- |
| TX local individual income tax | Statewide ordinary 2026 W-2 conclusion; no city/county/ZIP resolver required after authorization. | `https://star.comptroller.texas.gov/view/9610803L` | `FIN-01-TAX-004A-004D-texas-2026-evidence-packet-v2` / `5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b`; acceptance record `FIN-01-TAX-004B-004D-texas-component-acceptance-v2` / `54456857b7615bc75a1af56d3843a2a8138e09ede10c17ef4f43460db22eac83` | Does not establish local employee payroll-program absence. | Pending reviewer acceptance. |
| WA local individual income tax | Statewide ordinary 2026 W-2 conclusion; no city/county/ZIP resolver required after authorization. | `https://apps.leg.wa.gov/rcw/default.aspx?cite=1.90.100` | `FIN-01-TAX-005A-WA-2026-v1` / `064bb301d69e18981e47ce02c4a98db485c352e17e14afe3ee0a79ef07b33dc2` | Does not establish local employee payroll-program absence. | Pending reviewer acceptance. |
| WY local individual income tax | Statewide ordinary 2026 W-2 conclusion; no city/county/ZIP resolver required after authorization. Wyoming Statutes Section 39-12-101 expressly bars counties, cities, towns, and other subdivisions from wage/income taxes. | `https://www.wyoleg.gov/statutes/compress/title39.pdf` | `FIN-01-TAX-005B-WY-2026-v2` / `2329074512f074b00dafbd0713d5580daa5343ab630290973c7ffc46fa155d27` | Does not establish local employee payroll-program absence. | Pending reviewer acceptance. |

## Supported state-income scenarios

All rows use `FIN-01-TAX-007F-flat-rate-state-income-tax-evidence-v6` / `d3bf2088be78f1cb143defb1b4c6f5ff8999bc32e7b6801f0fb151123d59a930`; external reviewer attestation and explicit production authorization remain required.

| Component | Exact supported scenario and parameters | Official source URL(s) | Known limitations | Recommendation |
| --- | --- | --- | --- | --- |
| GA state income tax | Full-year resident ordinary W-2 household, standard deduction, federal AGI at least $20,000: 4.99%; deduction $15,000 single/HOH/MFS or $30,000 MFJ; $5,000 per qualifying dependent. | `https://dor.georgia.gov/taxes/important-tax-updates`; `https://www.ers.ga.gov/post/retirees-georgia-income-tax-rate-changes`; `https://help.nfc.usda.gov/bulletins/2026/1784643404.htm` | Low-income credit below $20,000 AGI; itemization, special exclusions, and residency allocation unavailable. Georgia DOR retained annual-update text confirms 2026 applicability; NFC provides annual withholding-formula corroboration. | Pending reviewer acceptance only for stated scenario. |
| NC state income tax | Full-year resident ordinary W-2 household: 3.99%; retained standard deduction and statutory child deduction by filing status, AGI, and qualifying-child count. | `https://www.ncdor.gov/taxes-forms/individual-income-tax/tax-rate-schedules` | Itemization, exceptional additions/subtractions, unsupported credits, and residency allocation unavailable. | Pending reviewer acceptance only for stated scenario. |
| PA state income tax | Full-year resident ordinary W-2 household: 3.07% PA taxable compensation; gross W-2 salary default, supported health/benefit reduction or Box 16 override; supported Schedule SP paths. | `https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/tax-forgiveness`; `https://www.pa.gov/agencies/revenue/forms-and-publications/pa-personal-income-tax-guide/gross-compensation` | MFS, potential dependency, other eligibility income, invalid compensation facts, local EIT/LST unavailable. | Pending reviewer acceptance only for stated scenario. |
| MS state income tax | Single/MFS/HOH full-year resident ordinary W-2: retained deductions/exemptions, 0% first $10,000 taxable income, then 4.0%. | `https://www.dor.ms.gov/sites/default/files/tax-forms/business/89700251revised1.13.2026.pdf` | MFJ remains unavailable because spouses may allocate deductions; retained FAQ says 4.4% and is documented as stale/conflicting rather than used. | Pending reviewer acceptance only for stated scenario; retain MFJ unavailable. |

## Pending employee payroll programs

All rows require the common external authorization fields. Artifact: `FIN-01-TAX-006A-payroll-program-evidence-v1` / `d6e1cdfd019eff8143ce40e89f5510dc43a820210b748e9dc409fdc0f358db92`.

| Component | Exact supported scenario and parameters | Official source URLs | Required facts / limitations | Recommendation |
| --- | --- | --- | --- | --- |
| Alaska employee unemployment insurance | Ordinary covered Alaska employee wages: 0.50% employee rate; $54,200 wage base; final annual-cent rounding. | Retained Alaska official sources in artifact: `alaska-ui-2026-rates.html`, `alaska-wages-deductions-faq.html`. | Covered-employment/exemption status and covered wages required; officer/owner, multiple-employer allocation, and paycheck rounding unavailable. | Continue unavailable until external reviewer accepts the program-specific scope. |
| Washington Paid Leave | Ordinary covered Washington employee, state plan: 1.13% total premium × 71.43% employee allocation = 0.807159%; $184,500 wage base; final annual-cent rounding. | `https://paidleave.wa.gov/estimate-your-paid-leave-payments/` | Covered status, voluntary-plan status, covered wages excluding tips, exemption status, and employer absorption required; no paycheck-level calculation. | Continue unavailable until external reviewer accepts the program-specific scope. |
| Washington Cares | Washington-localized employment included in Paid Leave and no effective exemption: 0.58%; no wage cap; final annual-cent rounding. | Retained official WA Cares employer-role source in artifact. | Covered status, exemption status, and covered wages excluding tips required; partial-year exemption requires actual covered wages and is never salary-prorated. | Continue unavailable until external reviewer accepts the program-specific scope. |

## Release boundary

- Alaska individual wage-income-tax research remains unavailable pending direct Alaska authority; Minnesota material is corroboration only.
- All states/DC may be selectable only when the integrating calculator preserves unavailable components as `null`, legally not-applicable components as neutral, known-tax results separately available, and complete totals unavailable whenever a required component remains unresolved.
- This manifest does not authorize publication, database changes, runtime integration, or production use.