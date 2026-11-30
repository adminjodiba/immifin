# FIN-01-TAX-009D — Batch 3 Estimation Scope Checkpoint

**Checkpoint date:** 2026-11-26  
**Workspace:** `C:\Temp\immifin-finance-calculator-v4` only  
**Environment controls preserved:** `IMMIFIN_WRITE_FREEZE=true`; `IMMIFIN_ENVIRONMENT=development`  
**Scope:** Ordinary full-year-resident W-2 statewide estimates under Standard W-2 Estimation Profile V2.0. This document is not evidence binding, reviewer authorization, runtime activation, or production readiness.

## Estimation result contract

The profile preserves three separate results:

1. **Final estimated liability** — populated only where the supported ordinary-profile tax and common modeled credit treatment are calculable.
2. **Tax before unresolved credits** — populated where the statewide taxable base and annual rate are supported but a material common credit remains unresolved. `annualEstimatedStateIncomeTaxCents` stays `null`; the before-credit amount is never presented by this profile as complete liability.
3. **Unavailable core calculation** — neither amount is populated where the annual statewide taxable-income bridge is not established.

Special-purpose credits outside the V2.0 profile do not by themselves erase an otherwise supported ordinary-profile result. The limitation is retained in metadata and normal runtime remains deny-all pending the existing immutable evidence and authorization process.

## Batch 3 jurisdiction status

| Jurisdiction | Legal parameters established | Calculation implemented | Numerical validation | Before-credit estimate | Final liability | Official evidence captured | Evidence bound | Reviewer authorized | Normal runtime activated | Boundary |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| IA | Yes — 3.8%; federal taxable income plus Iowa modifications | Yes | Passed | Yes | Above federal EITC completed-phaseout only | Yes | No | No | No | V2 ordinary no-modification assumption; below the completed-phaseout ceiling Iowa EITC remains material. |
| KY | Yes — 3.5%; $3,360 deduction per taxpayer/spouse | Yes | Passed | Yes | No | Retained prior bytes; direct recapture blocked | No | No | No | Family Size Tax Credit table/modified-income treatment remains unresolved. |
| ID | Yes — 5.3% framework | Yes | Passed | Yes | No | Yes | No | No | No | Food-tax and other ordinary credit eligibility remain unresolved; current modification bridge still needs annual-form capture. |
| CO | Yes — 4.4%; modified federal taxable income | Yes | Passed | Yes | No | Retained prior bytes; direct recapture blocked | No | No | No | TABOR, credits, and modifications remain explicit limits. |
| OH | Rate only | No | Not started | No | No | No | No | No | No | Ohio IT 1040 line 7 bridge, exemptions, adjustments, and common credits are required. |
| UT | Rate only — 4.45% | No | Not started | No | No | No | No | No | No | Current taxable-income bridge and taxpayer/dependent-credit calculation are required. |

## Arizona scope closure

Arizona’s V2.0 branch applies the retained $125 under-17 and $25 other-dependent ordinary dependent credits. It uses the statutory $200,000/$400,000 federal-AGI thresholds, 5% reduction for each $1,000 or fraction over the threshold, and minimum-zero treatment. The branch requires an under-17 dependent count only while the statutory dependent credit could remain nonzero; it does not accept a customer-entered precomputed credit.

## Capture record

Successful FIN-01-TAX-009D official captures are stored in `source-captures/FIN-01-TAX-009D`:

- Iowa 2026 IA-1040ES instructions: `c2bd976c0c9e76a7539dffc629d6fa2e10fa383f1d7ce3aabb2420d5e315d825`.
- Iowa 2026 rate announcement: `447082a87ee83d13850d5b4c7a803f3edaf032bfb5d6834a0d22743cbc63ca5d`.
- Idaho rate schedule: `29c3b25b42ed21fc1482b3b52f2730d251f67e0d1f52c6e600456b7253ebb8e1`.

Kentucky direct requests returned HTTP 403; Colorado returned HTTP 403; Ohio returned non-repeating 404 responses; Utah returned HTTP 403. No source bytes or hashes were fabricated.

## Non-changes

- No reviewer decision, evidence registry binding, trusted runtime fixture, or normal runtime authorization was added or changed.
- No UI, runtime integration, federal calculation, savings calculation, database, deployment, commit, or push occurred.
- `FIN-01-LEGAL-001` remains deferred.
- The frozen nationwide tax-engine workspace was not accessed or modified.