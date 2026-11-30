# FIN-01-TAX-011 — Nationwide 2026 Normalization Checkpoint

**Prepared:** 2026-11-28  
**Scope:** Standard W-2 Estimation Profile V2.0; full-year resident, ordinary W-2 household; under 65 and not blind; statewide income tax only.  
**Authorization:** Research normalization only. This checkpoint does not bind evidence, authorize a reviewer decision, activate runtime behavior, make database changes, or satisfy `FIN-01-LEGAL-001` / `FIN-01-ARCH-001`.

## Executive result

No new jurisdiction was implemented in this checkpoint. The provisional calculation total therefore remains **23 of 51**.

The retained nationwide artifact was converted into a more precise implementation decision for the highest-priority candidates:

| Jurisdiction | Normalized result | Implementation decision | Exact reason |
| --- | --- | --- | --- |
| MN | Core computation parameters extracted | Do not implement yet | 2026 M1 instructions are draft/early material; dependent-status standard-deduction branch and final-source confirmation remain material. |
| RI | Core base/deduction/exemption/rate path extracted | Do not implement yet | 2026 instruction/worksheet paths returned HTTP 403 on direct byte capture; confirm worksheet rows and the phaseout calculation from retained official bytes before coding. |
| UT | Rate conflict resolved to 4.45% effective January 1, 2026 | Do not implement yet | Utah Code §59-10-104.1 contains a material tax exemption/threshold interaction. A rate-only gross-tax calculation would overstate tax. Normalize §59-10-104.1 with §59-10-1018 and current TC-40 instructions before coding. |
| OH | Rate conflict resolved to $332.00, not $360.69 | Do not implement | Ohio taxable income / IT-1040 line-7 bridge, exemptions, and credits remain unresolved. |

This is a non-authorizing checkpoint. It does **not** convert unresolved credits to zero and does **not** treat withholding rules as annual liability authority.

## Conflict resolution

### Utah — controlling rate

- **Controlling 2026 annual-liability rate:** **4.45%**.
- **Authority:** Utah Code §59-10-104, effective January 1, 2026.
- **Rejected value:** 4.50% is not selected as the 2026 controlling annual-liability rate. It appeared in a stale/draft/current-form-path research finding and must not override the effective statute.
- **Further material authority:** §59-10-104.1 tax exemption threshold and §59-10-1018 taxpayer credit. These prevent a safe implementation based only on `4.45% × federal AGI`.
- **Capture status:** Direct Legislature PDF capture failed with Windows Schannel TLS handshake failure; do not invent source bytes or hashes.

### Ohio — controlling published schedule

- **Controlling 2026 rate-page formula:** 0% through $26,050; for Ohio taxable income from $26,051 through $100,000, **$332.00 plus 2.75% of excess over $26,050**.
- **Rejected values:** `$360.69` was a later/misapplied schedule finding and `$332` in the earlier handoff is superseded only to the extent the prior record omitted the controlling tax-year confirmation. The controlling annual page must be re-captured before evidence binding.
- **Implementation status:** unavailable. The formula applies to Ohio IT-1040 line 7, not directly to W-2 wages, federal AGI, or federal taxable income.

## Extracted implementation specifications — pending source-finality/capture closure

### Minnesota — 2026 M1 core path

**Official authority:** 2026 Form M1 Instructions, lines 1, 4, 5, and tax-rate schedules. Retained direct capture: `source-captures/FIN-01-TAX-011/mn-2026-m1-instructions.pdf`, SHA-256 `dea66f14850458051f39abf04f387f7c2157da870ac47a286de0a645d6d8718c`.

1. Start with Minnesota adjusted gross income: federal AGI, absent V2-excluded Minnesota additions/subtractions.
2. Standard deduction before limitation: Single $15,300; MFJ $30,600; MFS $15,300; HOH $23,000.
3. Standard-deduction limitation: begins over $244,400 ($122,200 MFS). Reduce by 3% of AGI above the threshold through $337,800 ($168,900 MFS), then by 10% above that amount; reduction cannot exceed 80% of the deduction. At AGI over $1,107,750, deduction is 20% of the otherwise applicable amount.
4. Dependent exemption: $5,300 per Schedule M1DQC dependent; zero when taxpayer may be claimed by another taxpayer. Phaseout begins at MFJ $366,700, HOH $305,600, Single $244,500, MFS $183,350. Reduce 2% for each $2,500 of excess ($1,250 MFS), rounding each quotient up; zero above $122,500 of excess ($61,250 MFS).
5. Marginal schedules:
   - Single: 5.35% to $33,310; $1,782.09 + 6.80% to $109,430; $6,958.25 + 7.85% to $203,150; $14,315.27 + 9.85% above.
   - MFJ: 5.35% to $48,700; $2,605.45 + 6.80% to $193,480; $12,450.49 + 7.85% to $337,930; $23,789.82 + 9.85% above.
   - MFS: 5.35% to $24,350; $1,302.73 + 6.80% to $96,740; $6,225.25 + 7.85% to $168,965; $11,894.91 + 9.85% above.
   - HOH: 5.35% to $41,010; $2,194.04 + 6.80% to $164,800; $10,611.76 + 7.85% to $270,060; $18,874.67 + 9.85% above.
6. Do not calculate final liability without separate child/working-family and other-credit treatment.

**Exact blocker:** final publication confirmation for the draft instruction packet; dependent standard-deduction branch requires earned-income/dependent-status facts outside current V2 inputs.

### Rhode Island — 2026 RI-1040 core path

**Official authority identified:** 2026 RI-1040 Instructions, revised November 2026, and 2026 tax-rate/worksheet packet. Direct source paths are retained in `FIN-01-RESEARCH-MASTER-001`; direct capture on 2026-11-28 returned HTTP 403 for both files.

1. Start with federal AGI plus/minus Schedule M modifications.
2. Ordinary no-modification standard deduction: Single $11,200; MFJ $22,400; MFS $11,200; HOH $16,800.
3. Exemption: $5,250 per allowable exemption; no taxpayer exemption where another taxpayer can claim that taxpayer.
4. Deduction/exemption phaseout begins when modified federal AGI exceeds $261,000. Extract the official worksheet's exact reduction percentage/increment and rounding rule before code; do not infer it from a summary.
5. Extract the resident tax-table/computation worksheet rows, base taxes, and rounding exactly from retained official bytes before code.
6. Keep individual health-insurance mandate, tax-paid-to-other-state credit, federal-credit percentage, certificate credits, and recapture separate from a before-credit result.

**Exact blocker:** direct official byte capture and worksheet-row/phaseout normalization. Credits do not themselves block outcome B once those core rows are final.

### Utah — 2026 core path

**Authorities identified:** Utah Code §§59-10-103, 59-10-104, 59-10-104.1, 59-10-114, 59-10-115, and 59-10-1018; TC-40/TC-40A annual instructions.

1. Resident state taxable income begins with federal AGI, adjusted by statutory Utah additions and subtractions.
2. Tax rate is 4.45% under §59-10-104 effective January 1, 2026.
3. Before using a gross-rate calculation, normalize §59-10-104.1's tax exemption threshold and how it interacts with filing status, federal standard deduction, exemption measure, modified AGI, and any associated recapture/credit path.
4. Separately normalize §59-10-1018 taxpayer credit formula, phaseout, ordering, and interaction with dependent/child/EITC and other credits.

**Exact blocker:** §59-10-104.1 prevents `rate × AGI` from being a complete tax-before-credit calculation. Statutory/current-form source bytes also remain uncaptured due to TLS/404 failures.

## Remaining jurisdiction closure queue

| Jurisdiction(s) | Exact remaining core requirement before outcome B | Credit limitation after core closure |
| --- | --- | --- |
| ME | Normalize 1040ME base, 2026 rate schedule, standard/itemized-deduction phaseout, personal-exemption phaseout, and annual rounding. | Maine household credits. |
| NE | Normalize 1040N tax-calculation schedule and personal-exemption credit mechanics. | Child/dependent-care and property-tax credits. |
| OK | Extract Form 511 standard deduction, exemptions, full 2026 tax tables, and rounding. | Oklahoma credit/phaseout rules. |
| MA | Normalize Form 1 Massachusetts-income bridge, FICA/Medicare deduction, exemptions, no-tax/limited-income computation, and surtax base. | State credits after core closure. |
| VA | Finalize Form 760 standard deduction, rate table, spouse adjustment, exemptions, and Schedule ADJ bridge. | Low-income/EITC and Schedule CR credits. |
| WI | Normalize Form 1 standard-deduction formula/phaseout, exemptions, bridge, and annual rounding. | Wisconsin EITC and other credits. |
| ND | 2026 ND-1 annual bridge, indexed deduction/rates, and adjustments. | Credits. |
| SC | Exact SCIAD AGI-reduction formula plus complete modification bridge. | Credits. |
| OH | IT-1040 line-7 bridge, adjustments, exemptions, and rounding. | Joint filing/common credits. |
| WV | 2026 IT-140 bridge and certified rate-cut schedule. | Family Tax Credit. |
| AL, AR, CT, DE, DC, HI, LA, MD, MO, MT, NJ, NM, NY, OR, VT | Current annual resident return/instructions establishing each taxable-income bridge, status-specific deductions/exemptions, brackets, phaseouts, and annual rounding. | State-specific ordinary credits after core closure. |

## Independent numerical benchmarks

No new numerical benchmarks were added because no new jurisdiction was implemented. The required benchmark grid remains mandatory upon each supported implementation:

- Single $25,000 / $100,000 / $180,000 / $1,000,000;
- MFJ $100,000 and MFJ $360,000 with two qualifying children;
- HOH $100,000 with one qualifying child;
- MFS $100,000;
- every bracket, surtax, deduction-phaseout, exemption-phaseout, and tax-exemption boundary.

## Validation record

| Validation | Actual result |
| --- | --- |
| Targeted V2 profile test | Exit 0; 20 passed, 0 failed. |
| TypeScript `npx tsc --noEmit --pretty false` | Exit 0. |
| Finance rules/write-freeze suite | Exit 0; 39 passed, 0 failed. |
| Write-freeze configuration | `IMMIFIN_WRITE_FREEZE=true`; environment `development`. |
| Frozen tax-engine workspace | No modification performed. |
| Evidence registry / reviewer-decision / coverage-matrix validation | No dedicated runnable validator was located; no evidence binding or reviewer decision was created. |
| Scoped Git diff validation | No FIN-01-TAX-011 implementation source change retained; pre-existing untracked `lib/finance/taxEngine2026/` files remain outside Git baseline. |

## Non-changes

- No calculation implementation, runtime activation, UI change, database write, evidence binding, reviewer authorization, commit, push, or deployment.
- Existing federal, savings, and supported-state behavior was not changed.
- `FIN-01-LEGAL-001` and `FIN-01-ARCH-001` remain mandatory production gates.