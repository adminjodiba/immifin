# FIN-01-TAX-008 — Batch 2 Progress Checkpoint

**Checkpoint date:** 2026-11-26  
**Workspace:** `C:\Temp\immifin-finance-calculator-v4` only  
**Frozen reference verified:** `C:\Temp\immifin-finance-tax-engine-2026` at `10532ea9862bd3eab9f6769617f9f3999da1dfd9`  
**Environment controls preserved:** `IMMIFIN_WRITE_FREEZE=true`; `IMMIFIN_ENVIRONMENT=development`

## Scope

FIN-01-TAX-008 requires state individual income-tax support for all 50 states and the District of Columbia before Calculator #1 may be released. Batch 2 covers Georgia, North Carolina, Pennsylvania, and Mississippi. This checkpoint does not claim Batch 2 completion, nationwide completion, reviewer approval, publication, runtime activation, or production readiness.

## Completed engineering integration

- Pennsylvania was added to the existing retained-evidence flat-rate rule inventory, retaining the established 3.07% annual-rule representation.
- The existing trusted-runtime path now uses the existing Standard W-2 Estimation Profile's final state liability after the existing immutable authorization and evidence-hash gates pass. This preserves Pennsylvania Schedule SP tax-forgiveness calculations instead of replacing them with gross tax before credits.
- An isolated trusted-authorization fixture proves a supported Pennsylvania single-resident scenario at $6,750 produces a $20.72 annual state liability, while normal runtime remains unavailable without genuine publication authorization.
- An isolated trusted-authorization fixture also proves Pennsylvania married-filing-separately Schedule SP scenarios remain unavailable rather than falling back to a 3.07% gross-tax result.

## Authorization and coverage boundaries preserved

- No reviewer identity, review timestamp, attestation, or production-use authorization was created or modified.
- Normal runtime is still deny-all for Pennsylvania and every other retained Batch 2 rule because the published reviewer decision register remains unattested and unauthorized.
- Local income-tax and statewide employee-payroll components remain independent and unavailable unless separately evidenced and authorized.
- No UI, federal tax, federal payroll, rounding, expense, savings, saved-scenario, entitlement, database, deployment, or production-release behavior was changed.

## Batch 2 blockers remaining

| Jurisdiction | Current supported profile boundary | Blocking work before completion |
| --- | --- | --- |
| GA | Full-year resident ordinary W-2 profile at federal AGI of $20,000 or more; $15,000/$30,000 standard deduction, $5,000 dependent deduction, and 4.99% rate are retained. | Retain and verify the official low-income-credit computation table; complete supported additions/subtractions and credit applicability treatment. |
| NC | Full-year resident ordinary W-2 profile includes retained standard deductions, child deduction, and 3.99% rate. | Complete official annual-return evidence and supported ordinary additions/subtractions/credit applicability beyond the bounded profile. |
| MS | Single/MFS/HOH ordinary W-2 calculations retain exemptions, deductions, and the $10,000 zero-rate band. | Resolve legally supported MFJ per-spouse deduction/exemption allocation and joint zero-band treatment without inventing a taxpayer election; complete ordinary adjustments and credit treatment. |
| PA | Bounded ordinary full-year resident W-2 profile derives compensation and applies retained Schedule SP treatment for supported single, HOH, and MFJ scenarios. | Resolve MFS and dependent-claim Schedule SP scenarios, other eligibility-income cases, and any ordinary credit applicability outside the bounded profile. |

## Validation performed

- Targeted Batch 2/authorization/tax-summary suite: **31 passing tests**.
- Complete finance suite: **216 passing tests**.
- TypeScript: `npx tsc --noEmit` passed.
- Production build: `npm run build` passed.
- Evidence-registry validation passed, including canonical evidence hashes and retained source-file hashes.

## Next execution step

Continue official-source research and bounded-profile implementation for the outstanding Batch 2 gaps, recording exact official URLs, retained bytes, excerpts, effective dates, and canonical hashes. Do not activate normal runtime until a genuine reviewer decision supplies per-component reviewer ID, valid ISO-8601 review timestamp, attestation, and explicit production-use authorization through the existing immutable publication process.