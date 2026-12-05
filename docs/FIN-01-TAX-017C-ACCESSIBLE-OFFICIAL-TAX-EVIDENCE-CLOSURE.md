# FIN-01-TAX-017C — Accessible Official Tax Evidence Closure

**Date** 2026-12-05

**Baseline** `6c81ead` on `feature/finance-calculator-1-tax-engine-2026`

Fourteen official files across nine jurisdictions were retained, checked for applicability and bound as supplemental statewide income tax evidence in registry v12. The existing V2 packet, pending-review decision bindings and historical rulesets keep their original hashes. No final 2026 annual return package was verified in any of the 11 jurisdictions.

| Readiness measure | Before | After |
| --- | ---: | ---: |
| Evidence complete and ready for independent review | 19 | 19 |
| Evidence incomplete | 32 | 32 |
| Incomplete with an external publication, availability or access gap | 22 | 32 |
| Incomplete with no recorded external gap | 10 | 0 |
| Registry / V2 packet lineage discrepancies | 0 | 0 |
| Reviewer attestations / runtime-authorized jurisdictions | 0 / 0 | 0 / 0 |

The external-gap count includes the ten newly documented final-form availability gaps. PA was already counted in that group. A missing listing or a draft establishes the gap at the time checked.

## Jurisdiction checkpoints

The [jurisdiction checkpoints](../scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/source-captures/FIN-01-TAX-017C/jurisdiction-checkpoints.json) give the bound sources and exact remaining gaps. The [download ledger](../scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/source-captures/FIN-01-TAX-017C/ledger.json) records URLs, HTTP or transport results, and byte hashes. The PA Act 45 navigation page is retained in the ledger for traceability. The independently fetched PDF contains the enacted text and is the source bound in the registry.

| Jurisdiction | Evidence bound or reused | Annual material still open |
| --- | --- | --- |
| LA | RIB 26-019 and La. R.S. 47:32/294 corroborate the 3% rate and $12,838/$25,676 annual deductions. | IT-540 and instructions. The [2026 forms list](https://revenue.louisiana.gov/tax-forms/individuals/?tax_type=individual&years=2026) includes IT-540ES. |
| DC | D.C. Law 26-189 and the Oct. 1 OTR notice corroborate the decoupled basic deductions. Reused D-40ES for brackets. | D-40 and final credit instructions. The [OTR filing-season 2026 index](https://otr.cfo.dc.gov/page/individual-income-tax-forms) is tax year 2025. |
| OH | R.C. 5747.02(A)(3) establishes the 2026 threshold and rate. The separate H.B. 96 endpoint failed TLS certificate-chain verification (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`). | IT 1040 and instructions. The [agency forms page](https://tax.ohio.gov/business/get-a-form) features the 2025 return. |
| AZ | Reused 017B statutory and estimated-payment bindings. | Form 140 instructions. The agency PDF identified is [tax year 2025](https://azdor.gov/sites/default/files/document/FORMS_INDIVIDUAL_2025_140i.pdf). |
| GA | Bound the Legislative Counsel’s Act 465 summary as corroboration. The [official enrolled text endpoint](https://www.legis.ga.gov/api/legislation/document/20252026/249080) was inaccessible to source browsing. | Form 500 and IT-511. The [DOR taxpayer page](https://dor.georgia.gov/taxes/taxes-individuals) points to the 2025 filing material. |
| IA | Iowa Code § 422.12B confirms 15% of federal EITC and refundability. | IA 1040 instructions. The [expanded instructions](https://revenue.iowa.gov/taxes/tax-guidance/individual-income-tax/1040-expanded-instructions/you-begin) identify 2025. Federal 2026.3 remains inactive. |
| ID | Idaho Code § 63-3024 corroborates 5.3% and the indexing framework. Reused the retained rate schedule. | Form 40 and the 2026 threshold check. The [agency lists 2025 as current](https://tax.idaho.gov/taxes/income-tax/individual-income/forms/form-40/). |
| IL | Reused the 017B Illinois instructions, exemption source and vendor draft. | Final Schedule IL-E/EITC instructions. The identified PDF remains in the [official vendor draft collection](https://tax.illinois.gov/taxprofessionals/draft-forms/individual-income-tax-draft-forms.html). |
| MS | H.B. 1 as sent to the Governor corroborates the 2026 rate of 4% above $10,000. Current official §§ 27-7-17 and 27-7-21 text remains unverified. | 80-105 and annual instructions. The [agency index](https://www.dor.ms.gov/forms-resources/form-search) shows 2025 for 80-105 and 80-100. |
| NC | G.S. §§ 105-153.5/153.7 corroborate deductions and the 3.99% statutory schedule, subject to trigger provisions. | D-400 and D-401. The [agency index](https://www.ncdor.gov/taxes-forms/individual-income-tax/individual-income-tax-forms-instructions) lists both under 2025. |
| PA | Tax Reform Code §§ 302–304 and Act 45 of 2025, Article XVI-W.2. The legacy enrolled bill URL returned HTTP 404. The enacted PDF confirms refundability and 10% of federal EITC for the same year. | Dated PA-40, Schedule SP and WPTC filing materials. The [agency WPTC guidance](https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/working-pennsylvanians-tax-credit) describes automatic computation. Federal 2026.3 remains inactive. |

## Follow-up

See [calculation findings](./FIN-01-TAX-017C-CALCULATION-FINDINGS.md). Continue with FIN-01-TAX-017D for the separate access-blocked sources, then FIN-01-TAX-017E for final return materials as agencies publish them. Keep enrolled Georgia text and Mississippi deduction and exemption statutes on the evidence follow-up list.
