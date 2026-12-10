# Immifin — Project Status

**Last updated:** 2026-12-10  
**Version:** v0.4.2 + Notification Platform v1.0 on production; Sprint 7 commercial + UX polish in repo  
**Latest production commit:** `6f1df7e` — Notification Platform v1.0  
**Development workflow:** v2.1 (see [ENGINEERING_PLAYBOOK.md](./ENGINEERING_PLAYBOOK.md))

> **Authoritative status:** [CURRENT_PROJECT_STATE.md](./CURRENT_PROJECT_STATE.md) supersedes this document for current production state.  
> **Sprint 5 sign-off:** [SPRINT_5_SIGNOFF.md](./SPRINT_5_SIGNOFF.md)  
> **Sprint 6 handoff:** [SPRINT_6_HANDOFF.md](./SPRINT_6_HANDOFF.md) — planned vs completed  
> **Sprint 7 handoff:** [SPRINT_7_HANDOFF.md](./SPRINT_7_HANDOFF.md) — **Stripe Subscription Platform (current)** — includes shared My Immifin menu, guest login modal over Home, menu-sweep label fix  
> **Notification Platform v1.0:** [NOTIFICATION_PLATFORM_SIGNOFF.md](./NOTIFICATION_PLATFORM_SIGNOFF.md) — **Production Validated**

---

## Finance Calculator #1 - Atomic Bulk Technical Approval & Admin V2 Controls (FIN-01-TAX-018B.3A–018B.3C.2 — CLOSED)

**`FIN-01-TAX-018B.3C.2` complete and closed locally (partial bulk approval defect resolved; migration `035` confirmed unapplied in DEV `vnhnagsuhisymougtoxs` [highest applied: `034`] and PROD `pmkxbxrejvybagqcysdv` [INACTIVE]; both authorization modes remain disabled).** Extended unapplied migration `035` (`20261209090000_035_finance_tax_ruleset_tiered_approval_governance.sql`) with single-transaction `public.record_technical_finance_jurisdiction_approvals_batch(...)` (`security definer`, `set search_path = ''`, `service_role`-only execute grant, shared candidate row `FOR UPDATE` lock, duplicate-jurisdiction rejection, stale-head/lineage/bundle validation per item: all selected jurisdictions commit together or none commit). Registered `record_technical_finance_jurisdiction_approvals_batch` in `lib/platform/writeFreeze.ts` and updated `lib/finance/taxRules/adminTaxRulesJurisdictionReviews.ts` so bulk approval executes ONE atomic batch RPC call after `requireAdmin()` and server-side committed-bundle validation (`committedTechnicalVerificationBundles.ts`), while preserving individual approval (`record_technical_finance_jurisdiction_approval`). **Privileged `service_role` trust boundary:** Postgres enforces authorization-mode readiness, `FOR UPDATE` serialization, duplicate rejection, lineage, stale-head checks, and bundle structure/jurisdiction bindings, while exact canonical SHA-256 recomputation and committed-artifact registry enforcement run in the trusted server-only `requireAdmin()` service; direct `service_role` callers bypassing the application service remain a privileged infrastructure boundary (mitigated by server-only `SUPABASE_SERVICE_ROLE_KEY` isolation and offline re-verifiability of stored `verification_bundle_payload` JSONB). **Validation (2026-12-10):** disposable PostgreSQL `17.6` (`127.0.0.1:54399`, prerequisite base migrations `001–002` including `public.set_updated_at()` + migrations `024–035` with `ON_ERROR_STOP=1`, cleanly stopped after run): `tieredGovernance.database.test.sql` PASS (exit code `0`) & two-session `test-atomic-bulk-approval-concurrency.mjs` `DISPOSABLE_PG_035_BATCH_CONCURRENCY_PASS` (exit code `0` — multi-jurisdiction success, 1st/middle/final failure → `0` committed, concurrent decision change → complete rollback, concurrent publication/revocation `FOR UPDATE` serialization, duplicate rejection, disabled modes, `anon`/`authenticated` denied, append-only integrity, individual approval regression), complete Finance + write-freeze regression `395/395` PASS across `58` files (`63` suites, `0` failures), `tsc --noEmit` `0` errors, scoped `next lint` `0` errors/warnings, localhost `http://localhost:3000` HTTP `200`. See [ADR-FIN-01-TAX-018A-STATE-INCOME-TAX-RUNTIME-AUTHORIZATION.md](./Architecture/ADR-FIN-01-TAX-018A-STATE-INCOME-TAX-RUNTIME-AUTHORIZATION.md). **Governance boundaries preserved:** migration `035` unapplied in DEV/PROD, migration `036` not authored, `0/51` jurisdictions runtime-authorized, Calculator #1 UI & Universal Disclaimer `V1.1` untouched, Supabase DEV/PROD untouched. Next step: separately authorized **`FIN-01-TAX-018B.3D`** (DEV apply of migration `035`, activation migration `036` for `TECHNICAL_FOUNDER_VERIFIED` only, and Wave 1 + Wave 2 DEV validation).

---

## Finance Calculator #1 - Two-Tier Tax Ruleset Governance Infrastructure (FIN-01-TAX-018B.3A.1 / 018B.3A.2 / 018B.3B)

**`FIN-01-TAX-018B.3B` implemented and validated locally (migration `035` authored and validated on disposable PostgreSQL `17.6`; unapplied in Supabase DEV/PROD; both authorization modes remain disabled).** Implemented forward-only migration `035` (`20261209090000_035_finance_tax_ruleset_tiered_approval_governance.sql`) adding `approval_mode` (`TECHNICAL_FOUNDER_VERIFIED` with `independent_reviewer_id IS NULL` enforced by DB check constraint vs. `INDEPENDENT_PROFESSIONAL_ATTESTED`), `verification_bundle_reference`, `verification_bundle_sha256`, `verification_bundle_payload`, separate readiness functions (`technical_verifier_ready() = false`, `professional_verifier_ready() = false`), mode-aware `read_finance_governed_jurisdiction_reviews` and `enforce_finance_governed_jurisdiction_publication`, and `service_role`-only `record_technical_finance_jurisdiction_approval` RPC (registered in `writeFreeze.ts`). Implemented deterministic Technical Verification Bundle contract and content-verifying validator (`lib/finance/taxRules/technicalVerificationBundle.ts`), CLI generator (`scripts/finance/generate-technical-verification-bundle.mjs`), and service/runtime integration across `adminTaxRulesJurisdictionReviews.ts`, `governedJurisdictionPublication.ts`, `publishedTrustedTaxAuthorization.ts`, and `adminV2JurisdictionReadiness.ts` reusing existing `requireAdmin()`. **Validation:** disposable PostgreSQL `17.6` (`024–035` + `tieredGovernance.database.test.sql`) `DISPOSABLE_PG_035_TEST_PASS` (exit code `0`), complete Finance + write-freeze regression suite `391/391` PASS across `57` files (`0` failures), `tsc --noEmit` `0` errors, scoped `next lint` `0` errors/warnings. See [ADR-FIN-01-TAX-018A-STATE-INCOME-TAX-RUNTIME-AUTHORIZATION.md](./Architecture/ADR-FIN-01-TAX-018A-STATE-INCOME-TAX-RUNTIME-AUTHORIZATION.md). **Governance boundaries preserved:** migration `036` not authored, `0/51` jurisdictions runtime-authorized, Calculator #1 UI & Universal Disclaimer `V1.1` untouched, Supabase DEV/PROD untouched. Next step: **`FIN-01-TAX-018B.3C`** (Admin V2 Technical Verification approval controls).

---

## Platform Legal Readiness - Universal Disclaimer & Mandatory Session Acknowledgement (IMMIFIN-LEGAL-001 / 001A–001K — CLOSED & FROZEN)

**Workstream CLOSED & FROZEN after Founder live DEV acceptance (`IMMIFIN-LEGAL-001K`).** Active version `V1.1` (canonical SHA-256 `f69d2a215dbbbb23b62d6f22152cbffebca243c959fca6cd5900a8df6b6a9f3c`) covers Immigration Disclaimer, Finance Disclaimer, Life Disclaimer, and bold-red Limitation of Liability with mandatory per-Clerk-session acknowledgement enforced server-side (`requireUser` / `requireAdmin` / `requireCapability` / `requireUniversalDisclaimerForPage` / `/auth/start`) and standard Clerk `signOut({ redirectUrl: "/" })` for Decline & Logout. **Automated closure verification:** complete platform regression `769/769` PASS across `106/106` test files (`0` failures), `npx tsc --noEmit` `0` errors, `npm run lint` `0` errors, local `npm run build` PASS (`BUILD_EXIT=0`, `101/101` pages, `90.4 kB` Clerk-only middleware). **Read-only Supabase DEV verification (`vnhnagsuhisymougtoxs`, migration `034` at `20261208191533`):** `3` historical `V1.0` rows preserved, `1` `V1.1` row persisted, `0` duplicates, `0` rows for declined sessions, and `2` historical `finance_legal_acceptances` rows preserved untouched. **Founder-confirmed live DEV acceptance:** `V1.1` design, Acknowledge & Continue, responsiveness, same-session refresh, multiple Chrome tabs, fresh-login enforcement, and Decline & Logout all PASS. See [UNIVERSAL_DISCLAIMER_DESIGN.md](./UNIVERSAL_DISCLAIMER_DESIGN.md) for the complete security audit and documented limitations. **Governance boundaries preserved:** Supabase PROD remains completely untouched (migration `034` unapplied in PROD); ready to resume Finance Calculator #1.

---

## Finance Calculator #1 - Supabase DEV Migrations 032/033 Applied & Validated (FIN-01-TAX-018B.2H)

**Migrations `032` and `033` applied and verified exclusively on Supabase DEV (`vnhnagsuhisymougtoxs` — `immifin Dev`, PostgreSQL `17.11`).** Applied via scoped MCP `apply_migration` (`032_finance_tax_ruleset_jurisdiction_reviews` at remote version `20261208150356`; `033_finance_tax_ruleset_governed_publication` at remote version `20261208150513`; `31` total DEV migrations applied; pre-existing `029`/`030` timestamps preserved untouched). Verified `public.finance_tax_ruleset_jurisdiction_reviews` (`0` rows, `relrowsecurity = true`, `0` direct policies, `finance_jurisdiction_reviews_append_only` trigger), `finance_tax_rulesets_governed_jurisdiction_publication` trigger, exact `anon`/`authenticated`/`service_role` privilege boundaries, and `public.finance_jurisdiction_review_verifier_ready() = false`. Confirmed 100% before-and-after DEV data integrity (`1` imported `2026.1` ruleset with unchanged `canonical_sha256` `f145355a…` & `source_sha256` `47289130…`, `1` official-source verification, `5` saved scenarios / `1` bound, `1` revision, `2` legal acceptances). Application validation passed (`387/387` Finance + write-freeze tests across `61` suites, `tsc --noEmit` 0 errors, scoped `next lint` 0 errors/warnings). **Governance boundaries preserved:** Supabase PROD untouched (migrations `032`/`033` unapplied in PROD), independent reviewer verifier remains disabled (`false`), `0` real reviewer approvals, `0/51` runtime V2 state income tax authorizations, and candidate `2026.3` remains inactive.

---

## Finance Calculator #1 - Disposable PostgreSQL Integration Validation (FIN-01-TAX-018B.2F)

**Disposable database integration validation PASS (`0` defects).** Provisioned official EnterpriseDB portable PostgreSQL `17.6` (`postgresql-17.6-2-windows-x64-binaries.zip`, matching Supabase DEV `17.6.1.127`; SHA-256 `46128e93245cab5fd18beb13e10a43ad8b31acf9bef1790a811bd59f1b721a58`) in an isolated temp cluster bound exclusively to `127.0.0.1:54399` with zero Supabase DEV/PROD contact. Applied both the minimal chain (`024, 025, 027, 032, 033`) and full Finance chain (`024–033`) cleanly (`ON_ERROR_STOP=1`). Extended and executed [jurisdictionReviews.database.test.sql](../lib/finance/taxRules/jurisdictionReviews.database.test.sql) and [governedPublication.database.test.sql](../lib/finance/taxRules/governedPublication.database.test.sql) against both chains (covering `UPDATE`/`DELETE`/`TRUNCATE` append-only triggers, table-level duplicate-root & competing-successor uniqueness, RLS `relrowsecurity = true` with zero policies, runtime `SET LOCAL ROLE anon/authenticated/service_role` denials, `reviewerAttested = false` & `evidence_sha256` mismatch rejection, atomic archive rollback, exact-subset partial publication, post-publication revocation, stale-head rejection, and `FINANCE_TAX_RULESET_IMMUTABLE` preservation) plus [test-governed-publication-concurrency.mjs](../scripts/finance/test-governed-publication-concurrency.mjs) verifying real two-session `FOR UPDATE` row-lock serialization in both orderings (Ordering A: concurrent revocation blocks publication -> `FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH`; Ordering B: concurrent publication blocks revocation -> post-commit revocation immediately updates snapshot to `GA=REVOKED`). Disposable server stopped (`0` listeners on `54399`); portable binaries retained at `C:\Temp\immifin-portable-postgres-17`. Application validation passed (`387/387` Finance + write-freeze tests across `61` suites, `tsc --noEmit` 0 errors, scoped `next lint` 0 errors/warnings). **Supabase DEV and PROD remain untouched:** migrations `032` and `033` remain unapplied in DEV/PROD, independent reviewer verification remains disabled, real V2 runtime authorization remains `0/51`, and candidate `2026.3` remains inactive.

---

## Finance Calculator #1 - Admin V2 Jurisdiction Review & Publication Readiness UI (FIN-01-TAX-018B.2D / 018B.2D.1)

**Founder UI acceptance complete (all 5 stages passed).** Extended the existing Admin Tax Rules Management V2 interface with a governed jurisdiction review summary, 51-jurisdiction readiness table (evidence lineage, reviewer decision status, provenance, requested vs actual runtime authorization, and exact publication blockers), expandable append-only reviewer history, integrated secure intake/revocation controls (`PENDING`, `REJECTED`, `REVOKED`), permanently disabled approval submission while the independent verifier is unavailable, explicit dual-gate separation between official-source verification and independent reviewer approval, and graceful handling when migrations `032`/`033` are unapplied. Added an isolated DEV-only synthetic preview (`/dev/admin-v2-jurisdiction-review-preview`) strictly gated to `NODE_ENV === "development"` with zero DB mutations or runtime authorization. **FIN-01-TAX-018B.2D.1 boundary fix & acceptance closure:** resolved the Webpack `node:crypto` client-bundle leak (`fba2afd`), cleared synthetic action notices on scenario switch/reset, and aligned unavailable decision history and reviewer provenance wording when migrations `032`/`033` are unapplied. **Validation boundary:** Founder acceptance covers synthetic UI behavior across all 3 preview scenarios and live Admin V2 visual/preservation inspection only; live database integration testing of migrations `032`/`033` (`jurisdictionReviews.database.test.sql` and `governedPublication.database.test.sql`) remains separately gated on a disposable database. Automated validation passed (`387/387` Finance + write-freeze tests across `61` suites, `tsc --noEmit` 0 errors, scoped `next lint` 0 errors/warnings). Migrations `032` and `033` remain unapplied, independent verifier remains disabled, real V2 runtime state income tax authorization remains `0/51`, and candidate `2026.3` remains inactive.

---

## Finance Calculator #1 - Governed Publication and Runtime (FIN-01-TAX-018B.2C)

**Founder acceptance complete.** The Founder reported 10/10 localhost acceptance tests passed at `9abe4f9`. V2 publication now checks the exact approved jurisdiction subset in the Admin service and the authored database guard (`033`), in addition to existing official-source verification. Authenticated Finance calculations (`/api/finance/take-home-pay-savings/calculate`), saved-scenario calculations and comparisons use current server-side decision history for the selected immutable V2 ruleset, with debounced stale-response protection in the calculator UI. Application validation passed (`382/382` Finance + write-freeze tests across `60` suites, `tsc --noEmit` 0 errors, scoped `next lint` 0 errors/warnings). Transactional database regression fixture `lib/finance/taxRules/governedPublication.database.test.sql` is authored for migration `033` and requires a separately authorized disposable database with migrations `032` and `033` applied. Migrations `032` and `033` remain unapplied. Independent reviewer verification remains disabled, with zero runtime state income tax authorizations and candidate `2026.3` inactive.

---

## Finance Calculator #1 - Jurisdiction Reviewer Intake (FIN-01-TAX-018B.2B)

Implemented restricted server-side intake and history retrieval, with forward-only migration `032` authored and unapplied. Approval intake is blocked at both the service and database RPC until independent reviewer identity and proof verification are approved. Existing evidence bindings, publication, runtime authorization and inactive candidate `2026.3` remain unchanged. The database regression fixture requires a separately authorized disposable test database with the migration applied.

---

## Finance Calculator #1 - Runtime Authorization Framework (FIN-01-TAX-018A)

**Founder acceptance complete.** The Founder reported 10/10 localhost acceptance tests passed at `cb5843d`, covering Texas, California, saved scenarios, and existing ruleset behavior. Recorded under `FIN-01-TAX-018B.1`. Independent reviewer approval and DEV ruleset publication remain separate gates.

The V2 state-income runtime gate now requires jurisdiction-specific approval, exact immutable ruleset identity and canonical hash, matching evidence lineage and both packet authorization flags. All 51 jurisdictions remain unauthorized for runtime state income tax. The 18 taxing-state decisions remain pending, 24 taxing states still need decisions, and nine no-income-tax states retain legacy pending decisions. Historical rulesets and inactive candidate `2026.3` are unchanged.

See the [runtime authorization decision](./Architecture/ADR-FIN-01-TAX-018A-STATE-INCOME-TAX-RUNTIME-AUTHORIZATION.md) for the publication and reviewer gates.

---

## Finance Calculator #1 - Accessible Official Tax Evidence (FIN-01-TAX-017C)

Registry v12 binds 14 official sources across nine jurisdictions and records checkpoints for all 11 targets. Independent-review readiness remains **19 / 51**, with **32 / 51** incomplete. All 11 targets still lack verified final 2026 annual return material. V2 packet lineage has zero discrepancies and reviewer attestations and runtime authorizations remain at zero.

See the [017C closure report](./FIN-01-TAX-017C-ACCESSIBLE-OFFICIAL-TAX-EVIDENCE-CLOSURE.md) and [calculation findings](./FIN-01-TAX-017C-CALCULATION-FINDINGS.md). Next task is FIN-01-TAX-017D for the separate access-blocked sources, followed by FIN-01-TAX-017E as final forms become available.

---
## Finance Calculator #1 — Tax Evidence Status (FIN-01-TAX-017B)

**Branch:** `feature/finance-calculator-1-tax-engine-2026` (local only; not pushed or deployed). Calculator #1 UI is frozen except for release-blocking defects.

| Item | Status |
|------|--------|
| Registry `RESEARCHED` | 50 / 51 (`WI` blocked by DNS) |
| Evidence complete — ready for independent review | 19 / 51 (Wave 1: 9 no-income-tax; Wave 2: `AR, CA, CT, DE, KS, ME, MN, MT, NE, NJ`) |
| Evidence incomplete | 32 / 51 |
| Registry / V2 packet lineage discrepancies | **0 / 51** (was 8 / 51; reconciled in 017B) |
| Pending-review state-income-tax decision entries | 18 (Wave 2 prepared, all `attested: false`) |
| Reviewer attestations / runtime-authorized state income tax | 0 / 51 / 0 / 51 |
| Runtime `stateIncomeTaxDecisions[]` lookup | Specified, **not implemented** (see 017B report §8) |

Details: [FIN-01-TAX-017B report](./FIN-01-TAX-017B-EVIDENCE-REGISTRY-AND-PACKET-LINEAGE-RECONCILIATION.md) and [017A audit](./FIN-01-TAX-017A-NATIONWIDE-TAX-EVIDENCE-READINESS-AUDIT.md) (Addendum A). The follow-up evidence pass is recorded above.

---
## Overall status

**Production Stable** — Sprint 7 kicked off (**Stripe**)

| Area | Status |
|------|--------|
| **Infrastructure** | ✅ Complete — Cloudflare OpenNext (`npm run deploy`) |
| **Authentication** | ✅ Complete |
| **Deployment** | ✅ Complete — Build vs Runtime variables documented |
| **Subscription Foundation** | ✅ Complete — Development Subscription Mode + admin testing access |
| **Design System 2.0** | ✅ Sprint 5 scope complete — Visa Bulletin + Visa Stamping Wait Map promoted |
| **Admin Dashboard** | ✅ MVP — Data Refresh Center + force-refresh for stamping & bulletin |
| **Notification Platform** | ✅ **Completed — Production Validated** — [NOTIFICATION_PLATFORM_SIGNOFF.md](./NOTIFICATION_PLATFORM_SIGNOFF.md) |
| **Stripe billing** | 🔄 **Sprint 7 — In Progress** |
| **Cloudflare Workers plan** | ✅ Paid (upgraded Sprint 6) |

---

## Completed (Sprint 5)

| Deliverable | Status / Reference |
|-------------|-------------------|
| Development Subscription Mode | `ef412e0` |
| Pricing UX polish | `b64317c` |
| Visa Bulletin DS 2.0 (History, Movement, Dashboard) | S5-004, S5-007, S5-008 |
| Workspace page shell | `WorkspacePageShell` — site-wide |
| My Immifin dashboard polish | v0.4.2 — [MY_IMMIFIN_DASHBOARD_2.0.md](./design-system/MY_IMMIFIN_DASHBOARD_2.0.md) |
| Favorites (Pro/Power) | `/api/account/favorites` |
| Pro calculator auto-population | Green Card Wait Time + Citizenship |
| **H-1B Wage Level Estimator** | [CALCULATORS.md](./CALCULATORS.md) |
| **H-1B Lottery Odds Calculator** | [CALCULATORS.md](./CALCULATORS.md) |
| **Global Visa Stamping Wait Map** | [VISA_STAMPING_WAIT_MAP_2.0.md](./design-system/VISA_STAMPING_WAIT_MAP_2.0.md) |
| **Admin Dashboard MVP + Data Refresh** | [ADMIN_DASHBOARD.md](./ADMIN_DASHBOARD.md) |
| **My Immifin → Admin (role-gated)** | `profiles.role = admin` |
| **Admin subscription tier testing** | Free/Pro/Power without global dev flag |
| **Unified Manage Profile hub** | `/user-profile` |
| Subscription data retention policy | `lib/subscription/dataRetention.ts` |
| Site-wide scroll-to-top + Calculator menu fix | `ScrollToTop`, `lib/calculator-menu.ts` |
| **Sprint 5 sign-off** | [SPRINT_5_SIGNOFF.md](./SPRINT_5_SIGNOFF.md) |

---

## Sprint 7 (in progress) / deferred from Sprint 6

| Item | Notes |
|------|-------|
| 🔄 **Stripe Subscription Platform** | **Current sprint** — [SPRINT_7_HANDOFF.md](./SPRINT_7_HANDOFF.md) |
| ✅ Cloudflare Workers Paid | Completed Sprint 6 |
| ✅ Notification Design (S6-DOC-001) | [NOTIFICATION_DESIGN.md](./NOTIFICATION_DESIGN.md) |
| ✅ Notification Platform (v1.0) | **Production Validated** — [NOTIFICATION_PLATFORM_SIGNOFF.md](./NOTIFICATION_PLATFORM_SIGNOFF.md) |
| ⏳ Admin archive UI / richer ops panel | Deferred from Sprint 6 (S6-ADM-001) |
| ⏳ AI & Personalization | Deferred from Sprint 6 (S6-AI-xxx) |
| ⏳ Remaining DS 2.0 page redesigns | Homepage, full Manage Profile polish |
| ⏳ Finance Personal Profile defaults | Deferred: future Finance calculators may derive residence state, ZIP code, county, city, marital status, preferred tax filing status, qualifying children, and other dependents from Personal Profile, always allowing customer override. Marital status remains distinct from tax filing status; dependent eligibility remains tax-year aware. No schema or profile implementation is included in FIN-01-RELEASE-005E. |
| 🔄 FIN-01-LEGAL-001 — Mandatory Finance Disclaimer & Terms of Use acceptance | Approved for DEV implementation (2026-12-01). Revised four-clause contract (`lib/finance/legal/financeDisclaimer.ts`, preserved canonical SHA-256 `df7388c5ea0f5a483764efa234fa3f11f31ddd688404fbbebb7a2d37eff79e96`, `FINANCE_DISCLAIMER_RELEASE_GATE = "APPROVED_FOR_DEV_IMPLEMENTATION"`, `isFinanceDisclaimerActive() === true`), client gate (`components/finance/FinanceDisclaimerGate.tsx`) mounted across public & authenticated Finance routes (including direct routes and Favorites), API route (`/api/finance/legal/disclaimer`, JSON 401 middleware boundary), write-freeze RPC registration, and DEV migration `030` (`030_finance_legal_acceptances`) applied & validated in DEV (`vnhnagsuhisymougtoxs`). **Public production release & PROD migration remain separately gated.** |
| 🔄 Finance Calculator #1 & 2026 Tax Engine (Consolidated locally) | Consolidated into `C:\Projects\immifin` on `feature/finance-calculator-1-tax-engine-2026` (2026-11-29). Completed locally & DEV-validated (2026-12-01/03): amended `IMMIFIN-GUARD` scoped host execution + `AGENTS.md` v2.2 Autonomous Execution Standard (`b22dc11`) + incremental commits (`327045b`–`6ae64ff`); Founder browser acceptance PASS for Finance disclaimer display/acceptance/persistence and DEV Pro entitlement restoration under `npm run dev`; `FIN-01-ARCH-001` (`CanonicalTaxRuleset` v2 full Admin/DB/runtime lifecycle, all 51/51 externalized annual state parameter packets + reusable `annualStateTaxEvaluator.ts` behind double fail-closed authorization gate with `0/51` runtime activation, fail-closed saved-scenario ruleset binding); **Saved Scenarios, Quota Management & Active Save Workflow CLOSED (2026-12-02)** (`5a51578`, `2cfc396`, `d54a0de`; DEV Pro active, `5` retained scenarios with `Baseline 2026` updated to `2026.2` rev `2` during Founder testing and rev `1` archived; `0` disposable rows); **Admin Tax Rules Management V2 Upload, Validation & Preview CLOSED (Founder UI accepted 2026-12-02)** (`706e3df`; dynamic `51 / 0 / 0` V2 jurisdiction summary clearly separated from V1 9-state coverage, `12/12` tests PASS, zero DB writes/publications); DEV migrations `029`, `030`, and `031` applied in `vnhnagsuhisymougtoxs` (`29` DEV-applied: `001–021, 024–031`; `022–023` untouched); `FIN-01-TAX-014` (`50/51` `RESEARCHED` — 2026-12-02 live re-verification confirmed `WI` provisional parameters & `47/47` benchmark/registry tests PASS while `WI` stays `NOT_RESEARCHED` due to host DNS `net::ERR_NAME_NOT_RESOLVED` on `revenue.wi.gov`/`docs.legis.wisconsin.gov`; `MO` secondary direct capture re-confirmed HTTP 403 Imperva WAF Error 16 on `dor.mo.gov` and `net::ERR_CONNECTION_CLOSED` on `revisor.mo.gov`; `SC` untouched with Act 110 dependent-exemption statutory/input blocker; `0/51` reviewer-attested/runtime-authorized); **`FIN-01-TAX-014A/B/C/D` State-Specific Tax Input Framework CLOSED (Founder Accepted 2026-12-03)** (`e749b67`, `d0b1978`, `dfe5757`, `c536bcf`, `84fc4bb`; all 8 Founder localhost acceptance milestones PASS across `/dev/state-tax-inputs-preview` — including `IN` inline first-time qualifying dependent children, `PA` per-earner W-2 Box 16 overrides / supported pre-tax health deductions / mutual-exclusion validation, and `NY` dependent-filer eligibility / automatic Advanced Tax Details expansion / explicit `No` preservation — plus live `/finance/take-home-pay-savings` TX `2026.2` baseline `$100,000` gross / `$13,170` fed tax / `$7,650` payroll / `$79,180` known-tax take-home with zero extra fields; combined State & Local Taxes `Unavailable` summary display tracked as an outstanding UI verification item); **`FIN-01-TAX-015A` Arizona Dependent Credit Reconciliation CLOSED (2026-12-03)** (`7116929`; verified against retained `A.R.S. § 43-1073.01`, Laws 2026 Ch. 140 / H.B. 4168 §§ 18, 35(B), and 2026 Form 140ES: `$125` under-17 / `$25` age 17+, nonrefundable, 5% reduction per `$1,000` or fraction thereof over `$200k` non-MFJ / `$400k` MFJ FAGI, fully phased out above `$219k/$419k`; existing Calculator #1 `qualifyingChildrenUnder17` + `otherQualifyingDependents` inputs sufficient; `AZ-DEP-CREDIT-DISCREPANCY-2026` marked `RESOLVED`); **`FIN-01-UX-001` Active Saved Scenario Indicator CLOSED (Founder Accepted 2026-12-03)** (`6ae64ff`; compact indicator directly below **Reset all** in Calculator #1's left-hand input panel reusing `loadedRulesetState` + `scenarioInput` + `activeRuleset` with no duplicate state; compares both canonical persisted inputs and immutable tax ruleset identity via `compareTaxRulesetProvenance`; 10/10 Founder visual & functional acceptance checks PASS, `55/55` targeted tests PASS, `tsc` 0 errors, scoped `next lint` 0 errors; existing DEV saved scenarios including `Alaska` `2026.1` preserved untouched); **`FIN-01-TAX-015B.1` / `FIN-01-TAX-015B.2` Pennsylvania Schedule SP Reconciliation CLOSED (2026-12-03)** (`6f72930`; data-driven Step 11 Schedule SP evaluation in `annualStateTaxEvaluator.ts` with all 6 externalized parameters, existing `taxpayerCanBeClaimedAsDependent` reused as `OPTIONAL_OVERRIDE` with conditional evaluator enforcement and zero silent `undefined → false` coercion, strict MFS fail-closed, Schedule SP Line 10 eligibility-income divergence fail-closed when PA compensation is reduced below gross W-2 wages inside the threshold range, ambiguous `otherQualifyingDependents > 0` fail-closed inside the expanded ceiling, linear `+$9,500/child` scaling beyond 9 children per `72 P.S. § 7304(d)(1)`, malformed-parameter fail-closed in evaluator & V2 validator, and exact-cent parity with `standardW2EstimationProfile2026.ts`; `PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026` marked `RESOLVED`); **`FIN-01-TAX-015C.2` / `FIN-01-TAX-015C.3` / `FIN-01-TAX-015C.4` Reusable Federal EITC Dependency Framework & Ruleset Immutability Correction CLOSED (2026-12-05)** (`be830c7` + immutability correction; restored embedded `2026.2` `TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET` to exact pre-`be830c7` payload/provenance `SHA-256 b513e875…` and preserved `2026.1` `SHA-256 271bfb6f…` & canonical `us-w2-income-payroll-2026.json` `f145355a…` unchanged while keeping `2026.2` as active embedded ruleset; prepared uniquely identified inactive `2026.3` candidate `us-federal-w2-2026-v3-eitc-candidate` in `taxYear2026.ts` & `lib/finance/taxRules/candidate2026Eitc.ts` carrying single-source IRS Rev. Proc. 2025-32 § 4.06(1) thresholds `$62,974` non-MFJ / `$70,244` MFJ verified in retained `irs-rp-25-32.pdf`; removed implicit latest-ruleset fallback and detached threshold overrides across `federalEitcDependency.ts`, `annualStateTaxEvaluator.ts`, `standardW2EstimationProfile2026.ts`, and `trustedRuntimeTaxEngine.ts` so every EITC-dependent state `PA`/`IN`/`IA`/`MI` requires an explicitly bound, tax-year-compatible federal ruleset and fails closed on missing context or historical `2026.1`/`2026.2`; extended Criterion 2 & Admin Design §3.2 immutability rules to exposed/scenario-referenced embedded rulesets; `PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026` + `IN-EITC-V2-PARITY-DISCREPANCY-2026` marked `RESOLVED`; `349/349` Finance tests across `53` suites PASS, `tsc` 0 errors, scoped `next lint` 0 errors/warnings; all `51/51` states remain `NOT_AUTHORIZED` / `reviewerAttested: false`); **`FIN-01-TAX-016A` / `FIN-01-TAX-016B` State & Local Tax Availability Presentation — CLOSED (FOUNDER FUNCTIONAL ACCEPTANCE PASS 2026-12-05)** (`5d9fe13`; 10/10 Founder functional acceptance tests passed across TX, CA, PA, and IN, monthly and yearly calculations, state and filing status recalculation, saved scenario tracking, comparison selection order in both directions, corrected US state names, and incomplete-coverage winner-indicator suppression; **preserved observation:** an intermittent recalculation issue occurred once during Founder testing, was not subsequently reproducible, and state/filing-status transition retests passed — preserved without claiming root-cause resolution and with no speculative fix); **`FIN-01-TAX-016C` State & Local Tax Presentation — Final UI Refinement CLOSED (FOUNDER DESKTOP VISUAL ACCEPTANCE PASS 2026-12-05; CALCULATOR #1 UI FROZEN)** (`dc05c45`; Texas and California desktop visual acceptance passed and both cosmetic corrections accepted: removed duplicate "Unavailable" wording on `ALL_UNAVAILABLE` summary card so main value is `Unavailable` and coverage label is `4 components excluded` while preserving the info icon/popover and all other coverage statuses, and refactored `<details className="finance-fidelity-tax">` into a responsive two-column grid with left-aligned component names, right-aligned amounts/statuses, full-width simplified customer-facing explanations underneath, reduced vertical spacing, and preserved distinctions between `Unavailable`, `Verified zero ($0.00)`, `Not applicable`, and calculated amounts; **UI Freeze:** Calculator #1 UI is formally frozen except for release-blocking defects; **outstanding final release regression checks:** mobile responsiveness and latest coverage popover interaction); **`FIN-01-TAX-017A` UI Closure & Nationwide Tax Evidence Readiness Audit — CLOSED (2026-12-05)** ([FIN-01-TAX-017A-NATIONWIDE-TAX-EVIDENCE-READINESS-AUDIT.md](./FIN-01-TAX-017A-NATIONWIDE-TAX-EVIDENCE-READINESS-AUDIT.md); read-only 51-jurisdiction audit at baseline `dc05c45` reconciling all 50 states + DC: **19 / 51 Evidence complete — ready for independent review** [`9` no-tax Wave 1 `AK, FL, NH, NV, SD, TN, TX, WA, WY` ready today via `FIN-01-RELEASE-008A` + `10` taxing Wave 2 `AR, CA, CT, DE, KS, ME, MN, MT, NE, NJ`], **32 / 51 Evidence incomplete — additional research required**, **8 / 51 Engineering discrepancy — registry/packet-lineage correction required** [`AZ, GA, IA, IL, LA, MS, NC, PA`; `0 / 51` open calculation-engine formula defects; plus cross-cutting `publishedTrustedTaxAuthorization.ts` `stateIncomeTaxDecisions[]` wiring across all 42 taxing states], **22 / 51 External publication or access blocker** [`8` access blockers `CO, IN, KY, MI, MO, RI, UT, WI` + `14` pending 2026 statutory/final-form publications `AL, HI, MA, MD, ND, NM, NY, OK, OR, PA, SC, VA, VT, WV`]; reconciled `WI` DNS blocker [`50/51` `RESEARCHED`], `MO` Imperva 403 / `revisor.mo.gov` reset, `SC` Dec 15 C-CPI-U dependent-exemption publication [input framework closed], `PA` enrolled WPTC statute & dated 2026 PA-40/Schedule SP/WPTC gaps, Federal EITC IRS Rev. Proc. 2025-32 § 4.06(1) primary evidence [100% complete], and inactive `2026.3` candidate readiness; `0 / 51` reviewer-attested, `0 / 51` state income tax runtime-authorized). **Next active track:** **`FIN-01-TAX-017B`** (zero-blocker local evidence-registry & packet-lineage reconciliation for `AZ, GA, IA, IL, LA, MS, NC, PA` + unbound `ID, OH` captures + Wave 2 `reviewer-decision-register.json` entries), parallel Wave 1 external review (`FIN-01-RELEASE-008A`), non-blocked 2026 captures (`FIN-01-TAX-017C`), clean-DNS/manual access-blocked captures (`FIN-01-TAX-017D`), Dec 15 / filing-season publication wave (`FIN-01-TAX-017E`), runtime authorization provider + `2026.3` publication (`FIN-01-TAX-018A`), and 51-jurisdiction external reviewer attestation + production release gates. Not pushed, not deployed, PROD DB untouched. |

### Parked (post–July 16, 2026 MVP)

| Item | Notes |
|------|-------|
| 📦 Immigration Broadcast Platform | [IMMIGRATION_BROADCAST_PLATFORM_VISION.md](./IMMIGRATION_BROADCAST_PLATFORM_VISION.md) — vision only; revisit after MVP |

> **Future Vision — IMMIFIN Immigration Broadcast Platform:** Documented in `docs/IMMIGRATION_BROADCAST_PLATFORM_VISION.md`. Parked until after the July 16, 2026 MVP release.

---

## Related documentation

| Document | Role |
|----------|------|
| [CURRENT_PROJECT_STATE.md](./CURRENT_PROJECT_STATE.md) | Authoritative project state |
| [SPRINT_5_SIGNOFF.md](./SPRINT_5_SIGNOFF.md) | Sprint 5 formal sign-off |
| [SPRINT_5_HANDOFF.md](./SPRINT_5_HANDOFF.md) | Sprint 5 deliverables and constraints |
| [SPRINT_7_HANDOFF.md](./SPRINT_7_HANDOFF.md) | **Current sprint** — Stripe Subscription Platform |
| [SPRINT_6_HANDOFF.md](./SPRINT_6_HANDOFF.md) | Sprint 6 — planned vs completed |
| [NOTIFICATION_PLATFORM_SIGNOFF.md](./NOTIFICATION_PLATFORM_SIGNOFF.md) | **Notification Platform v1.0** — Production Validated |
| [NOTIFICATION_DESIGN.md](./NOTIFICATION_DESIGN.md) | **Notification Platform blueprint** — architecture, roadmap, milestones |
| [IMMIGRATION_BROADCAST_PLATFORM_VISION.md](./IMMIGRATION_BROADCAST_PLATFORM_VISION.md) | **Parked future vision** — Broadcast Platform (post-MVP) |
| [CALCULATORS.md](./CALCULATORS.md) | Live + planned calculators |
| [design-system/VISA_STAMPING_WAIT_MAP_2.0.md](./design-system/VISA_STAMPING_WAIT_MAP_2.0.md) | Visa Stamping Wait Map DS 2.0 page record |
| [ADMIN_DASHBOARD.md](./ADMIN_DASHBOARD.md) | Admin MVP + access model |
| [RELEASE_NOTES_v0.4.2.md](./RELEASE_NOTES_v0.4.2.md) | v0.4.2 release notes |
| [FIN-01-TAX-017A-NATIONWIDE-TAX-EVIDENCE-READINESS-AUDIT.md](./FIN-01-TAX-017A-NATIONWIDE-TAX-EVIDENCE-READINESS-AUDIT.md) | Calculator #1 UI closure, freeze record & 51-jurisdiction tax evidence readiness audit |
| [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md) | Deployment guide |
