# IMMIFIN Current Project State

**Last Updated:** 2026-12-20 (`IMM-VB-PROD-INV-002` — FORMALLY CLOSED · NO DEFECT CONFIRMED — EXPECTED BEHAVIOR; `IMM-VB-UX-002` recorded as deferred usability enhancement; `IMM-MAP-PROD-DEFECT-001` Production LIVE on `origin/main` `6e50f66` / Worker `#216`; Calculator #3 branch & DEV COL datasets preserved)

**Production baseline:** `origin/main` `6e50f66` · Worker `6871dda2-1b7d-40eb-977e-81617233f6ee` (`#216`, `100%`, deployment `48de0d02-af1f-499a-9104-0ab086d42203`; rollback checkpoint `#215` `fe8356c4-d223-4f13-a915-fe5f7d2ae62f` / `b29b61a`) · Next.js `16.5.1` / OpenNext `1.21.0`


**Document role:** Operational single source of truth — where the project is today  
**Finance canonical architecture:** [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md) · [FINANCE_CALCULATOR_01_DESIGN.md](./FINANCE_CALCULATOR_01_DESIGN.md) · [FINANCE_CALCULATOR_02_DESIGN.md](./FINANCE_CALCULATOR_02_DESIGN.md) · [FINANCE_CALCULATOR_03_DESIGN.md](./FINANCE_CALCULATOR_03_DESIGN.md)  
**Program:** [BETA_LAUNCH_PROGRAM.md](./BETA_LAUNCH_PROGRAM.md)  
**Sprint history:** [SPRINT_5_HANDOFF.md](./SPRINT_5_HANDOFF.md) · [SPRINT_7_HANDOFF.md](./SPRINT_7_HANDOFF.md) · [SPRINT_8_HANDOFF.md](./SPRINT_8_HANDOFF.md)  
**Persistent-cache ops:** [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md)

---

## Executive Summary

IMMIFIN is a production immigration/finance web application on Cloudflare Workers (OpenNext) with Clerk auth, Supabase data, and a Free / Pro / Power capability model.

The project has transitioned from sprint-based feature development into the **IMMIFIN Beta Launch Program (BLP)** — coordinating invite-only beta, billing validation, operations, support, feedback, and controlled Intelligence enablement before any public launch.

**IMM-VB-PROD-INV-002 (FORMALLY CLOSED — NO DEFECT CONFIRMED — EXPECTED BEHAVIOR — 2026-12-20):** Independent read-only Production investigation of the Visa Bulletin Movement Tracker for December 2026 (`Advanced: 0`, `Retrogressed: 0`, `No Change: 15`, `Current: 0`, `No movement changes for this comparison.`) confirmed expected behavior based on official U.S. Department of State data: all `15/15` supported `EB-1`/`EB-2`/`EB-3` combinations (`China`, `India`, `Mexico`, `Philippines`, `Rest of the World`; `EB-4`/`EB-5` out of sheet scope) had zero official movement from November 2026 to December 2026 across both Final Action Dates and Dates for Filing. Google Sheets CSV audit confirmed distinct Nov/Dec imports (`gid=0`, `909059527`, `267529746`, `175108841`), `540/540` clean `VisaBulletinHistory` rows across `18` months (`2025 07`–`2026 12`, `0` duplicates), DEV `admin_audit_log` sync parity (`2026-12-15`, `latestMonth = 2026-12`), live PROD public SSR parity (`/immigration/visa-bulletin/eb2/india`, `/eb3/india`), and intact `C → C = no-change` / `updates-only` semantics. Recorded verification limitations: direct `travel.state.gov` access hit Cloudflare anti-bot `HTTP 403` (Ray ID `a6d164293af909b4`, no bypass; cross-verified via indexed DOS + independent trackers), authenticated PROD `/api/visa-bulletin-movement` was not invoked (`NOT RUN`; fails closed `404` unauthenticated), and direct PROD Supabase SQL inspection was blocked by `IMMIFIN-GUARD` (non-blocking; bulletin data is in Google Sheets). Previously closed Visa Bulletin workstreams (`IMM-VB-RECOVERY-001` et al.) remain closed. **Deferred Usability Enhancement (`IMM-VB-UX-002`, awaiting authorization):** (1) rename `Current` KPI to `Became Current`, (2) add contextual empty-state guidance when all supported records have no movement, (3) preserve existing calculation and filtering semantics, and (4) add regression tests and monthly sheet integrity validation when authorized. See [IMM-VB-PROD-INV-002-CLOSURE-REPORT.md](./releases/IMM-VB-PROD-INV-002-CLOSURE-REPORT.md).

**IMM-MAP-PROD-DEFECT-001 (FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED — 2026-12-20):** Replaced deprecated unauthenticated CARTO raster tiles (`basemaps.cartocdn.com`, which returned `"API KEY REQUIRED"` placeholders) in `components/visa/VisaStampingLeafletMap.tsx` with commercial-safe, zero-key **OpenFreeMap** vector tiles (`https://tiles.openfreemap.org/styles/liberty`) via `maplibre-gl` + `@maplibre/maplibre-gl-leaflet` and static worker `public/maplibre-gl-worker.js` (zero paid services, zero DB changes, zero Cloudflare secrets). Deployed on `origin/main` `6e50f66`, Cloudflare Worker **`#216`** (`6871dda2-1b7d-40eb-977e-81617233f6ee`, deployment `48de0d02-af1f-499a-9104-0ab086d42203`, `100%`, `2026-12-20T18:18:15Z`; rollback checkpoint `#215` `fe8356c4-d223-4f13-a915-fe5f7d2ae62f` / `b29b61a`). Live Production Playwright & visual verification **PASS** across both `/immigration/visa-stamping-wait-map` and `/immigration-v4/visa-stamping-wait-map`: `maplibre-gl-worker.js` HTTP `200`, `66` OpenFreeMap HTTP `200` requests, `0` CARTO requests, `0` failed map requests, `0` console/page errors, all `5/5` India consulate markers, wait-time tooltips, popups, zoom controls, and attribution verified. Calculators #1 & #2 verified operational on PROD ruleset `2026.6` (`a76327db...`); Calculator #3 strictly isolated (`/calculators/salary-location-comparison` HTTP `404`; `feature/finance-calculator-03-salary-location` & DEV COL datasets preserved). Founder Production acceptance received (`2026-12-20`).

**IMM-FIN-PROD-DEFECT-001 & IMM-FIN-PROD-DEFECT-002 (FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED — 2026-12-20):** Isolated Finance hotfix deployed to Production on `origin/main` `b29b61a`, Cloudflare Worker **`#215`** (`fe8356c4-d223-4f13-a915-fe5f7d2ae62f`, deployment `c33b1af1-1eb4-495d-b999-e00331b5454b`, `100%`, `2026-12-20T15:11:25Z`; rollback checkpoint `#214` `1138b75a-5f16-43ab-b4ae-6858f649dd36` / `f3cf13b` + archived PROD ruleset `2026.5`). Calculator #3 strictly excluded (`/calculators/salary-location-comparison` HTTP `404`, authenticated `/finance/salary-location-comparison` HTTP `404`; `feature/finance-calculator-03-salary-location`, DEV Migration 042 & all `4/4` DEV COL datasets preserved). **Shared Applicability & Ruleset `2026.6` Architecture:** centralized 51-jurisdiction verified applicability (`lib/finance/taxEngine2026/jurisdictionApplicability.ts`) across Calculators #1, #2, and #3 (`34` confirmed `NOT_APPLICABLE` for state employee payroll, local income, and local employee payroll; CA SDI `VERIFIED`; remaining jurisdictions fail-closed `UNAVAILABLE`), fixed `localIncomeTaxCents` synchronization, and restored canonical 2026 federal nonrefundable Child Tax Credit (`$2,200`) and Credit for Other Dependents (`$500`) + statutory phaseouts via immutable V2 ruleset **`2026.6`** (`us-federal-w2-2026-v6-dependent-credits`, PROD `rulesetId = 7eeccebf-1e9d-497f-90fa-d9211138abb8`, `canonicalSha256 = a76327db60492704bc0ee65b30576541fce070d5a2c9326722ef48e0910b280e`, `sourceSha256 = 7c57098dabc40f1827d6395bcf7a8f1d6c2fcb9aae14f3c9914e018469945473`, official-source `verificationId = 12090820-1870-4dee-ad4c-e96e6be97b0d` `passed`, `45/45` jurisdictions technically approved via committed Technical Verification Bundle SHA-256 `8d307149c58a1e5d48175ccefa012b31fd5c640f554533f3484fe0f545b2b1ef`, `publishedAt = 2026-12-20T15:32:50Z`). Historical PROD `2026.5` (`a18894d6-bd3f-4823-be70-0aea2b59bb15`) cleanly `archived` with immutable SHA `ad401796312d4d5f8e2bedfb0be54679e37c67ed9c1e329fef9ca1ebac8c32f3` and zero silent fallback. **IMMIFIN-GUARD Compliance & Subscription Testing Restoration:** direct PROD Supabase MCP access remained blocked by `IMMIFIN-GUARD` and was respected without bypass; PROD `2026.6` publication ran exclusively via sanctioned `/admin/tax-rules`; Pro-tier PROD UAT ran via sanctioned Subscription Testing Management (`/admin/subscription-test-accounts` + `/account/subscription-testing`) on `admin.jodiba@gmail.com` with zero billing/Stripe impact and full post-UAT restoration (`FREE`, authorization revoked, `immifin.free.test+prod@gmail.com` untouched). **Founder-Accepted Production UAT PASS:** exact TX ZIP `77433` MFJ `$100K + $10K` 2-child reproduction (`$110,000.00` gross, `- $8,840.00` federal pre-credits, `$4,400.00` CTC, `- $4,440.00` federal after credits, `- $8,415.00` FICA, `$0.00` state/local with all 4 components `Not applicable`, `$97,145.00` annual / `$8,095.42` monthly take-home, complete coverage); `Unknown` and `Confirmed none` eligibility (`$92,745.00` / `- $8,840.00`); `WI` and `PA` fail-closed; Calc #2 TX Harris County MFJ complete; temporary `2026.6` saved scenario save/reset/load/delete verified & cleaned (`0 of 5 saved`). *Accepted Non-Blocking Limitation:* historical `2026.5` saved-scenario loading passed DEV and automated tests (`$0` CTC / `UNAVAILABLE`, zero silent fallback) but was not exercised in the Production UI because no historical `2026.5` saved scenario existed in the authorized test account (`0` PROD baseline). See [IMM-FIN-PROD-DEFECT-001-002-CLOSURE-REPORT.md](./releases/IMM-FIN-PROD-DEFECT-001-002-CLOSURE-REPORT.md).

**FIN-CALC-03 (IN PROGRESS — DEV MIGRATION 042 & COL DATASETS PUBLISHED · SHARED ENGINE INTEGRATED · SYNCHRONIZED WITH MAIN · READY FOR FOUNDER LOCALHOST UAT — 2026-12-20):** Finance Calculator #3 (`Salary & Location Comparison`, `calculator_key = 'salary-location-comparison'`, branch `feature/finance-calculator-03-salary-location`) is implemented with the shared Location Cost Engine (`lib/finance/locationCost/*`), Calculator #3 domain/validation/saved-scenario engine (`lib/finance/salaryLocation/*`), DS 2.0 UI (`SalaryLocationComparisonCalculator.tsx`, `SalaryLocationSavedScenarios.tsx`), capability/write-freeze controls, and offline federal dataset ingestion tooling (`scripts/finance/col-import/*`). Disposable PostgreSQL Migration 042 contract test PASSED (`RLS`, `service_role`-only grants, `SECURITY DEFINER` + empty `search_path`, immutability, atomic publish). Migration `042_finance_col_datasets` applied and verified on **DEV ONLY (`vnhnagsuhisymougtoxs`)** with all 4 authoritative U.S. federal public-domain datasets published in DEV: `bea-rpp-2025-omb2023` (`485` RPP rows + `1,844` county-CBSA maps), `hud-fmr-fy2026` (`41,609` rows: `51` state medians, `3,145` counties, `38,413` ZIP SAFMRs), `bls-ce-2024` (`5` non-overlapping household-size baselines), and `dol-ndcp-2018` (`3,193` rows: `2,360` verified counties, `782` fail-closed `UNAVAILABLE` counties, `41` verified state medians, `10` fail-closed `UNAVAILABLE` states). Integrated corrected shared tax engine (explicit dependent-credit eligibility handling and local employee payroll coverage) and synchronized with finalized `main` (`IMM-FIN-PROD-DEFECT-001/002`). **PROD database, remote push, merge to `main`, and production deployment remain unauthorized pending Founder UAT acceptance.** See [FINANCE_CALCULATOR_03_DESIGN.md](./FINANCE_CALCULATOR_03_DESIGN.md).

**FIN-CALC-02 (FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED — 2026-12-18):** Finance Calculator #2 (`State & Local Tax`, `calculator_key = 'state-local-tax'`) is **Production LIVE and Founder-Accepted** on `origin/main` `f3cf13b` (`f3cf13bc70b5b17c06616e7b8255ff866e4ce86c`), Cloudflare Git Build `fa7fe5de-a618-47f5-b354-c92a57ba1089` (`success`), Worker Version **`#214`** (`1138b75a-5f16-43ab-b4ae-6858f649dd36`, deployment `61aae080-30b8-4b39-8963-13b76b321378` at `100%`, `33` bindings preserved, `NEXT_PUBLIC_DEV_SUBSCRIPTION_MODE = "false"`). Supabase PROD (`pmkxbxrejvybagqcysdv`) pre-migration backup (`8,768,155` bytes, `6/6` core tables), atomic migrations `039–041` (`20261217140000`, `3/3` registered, `6/6` RLS-enabled tables), and governed PostgreSQL/`psql` SALT dataset ingestion (`3,144` Gazetteer counties / `51` states; `8/8` SALT versions: `4` published, `4` archived, `0` imported; `100%` DEV SHA-256 parity; baseline unchanged) verified PASS. Automated unauthenticated PROD health smoke **`15/15 PASS`** (`8/8` public HTTP `200`, `5/5` protected fail-closed `404`/`401`, `2/2` live PROD Calculator #2 APIs HTTP `200` with exact DEV parity hashes); **Founder Production UAT and Calculator #1 regression formally accepted (`2026-12-18`)**. *Untested / not independently verified in PROD:* Public UI entitlement walkthrough, maximum saved-location/scenario quota enforcement (`0/5/20` cap boundary), Calculator #1 saved-scenario write lifecycle (`take-home-pay-savings` PROD baseline `0`), authenticated Immigration & live Stripe billing lifecycle checks, live `invoice.paid` renewal delivery, scheduled Dec 24, 2026 cancellation lifecycle verification, Jan 2027 Internal Test notification verification, and Power AI tax explanations (gated by platform Intelligence flag; non-blocking V1). *Finance Delivery Phasing (Founder Approved — 2026-12-18):* **Phase 1** delivers all nine Finance V1 calculators (#1–#2 Production LIVE & Closed; #3–#9 queued sequentially starting with Calculator #3 — Salary & Location Comparison). Interactive Admin Data Refresh Center SALT upload/import/publish routes and UI (`app/api/admin/salt-datasets/**`; freshness cards only in Phase 1) are **formally deferred to Phase 2**. *Preserved V1 data limitations:* `6/51` isolated state income-tax jurisdictions (`CO, IN, KY, MI, UT, WI`), deferred school/special property-tax districts & exemptions (H2), fail-closed uncovered local sales/income jurisdictions, and ZCTA county fallback for high-MOE/suppressed ZCTAs. See [FINANCE_CALCULATOR_02_DESIGN.md](./FINANCE_CALCULATOR_02_DESIGN.md) and [FIN-CALC-02-PROD-DATASET-INGESTION-RUNBOOK.md](./releases/FIN-CALC-02-PROD-DATASET-INGESTION-RUNBOOK.md).

**IMM-VB-RECOVERY-001 · IMM-VB-INV-001 · IMM-VB-TEST-001 · IMM-VB-UI-001 · IMM-ADMIN-001 (FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED — 2026-12-15):** Production LIVE and Founder-Accepted on `origin/main` `0f5f048`, Cloudflare Worker Version `#213` (`49d6e5b2-c359-459c-91d4-25f15c8918ab` at `100%`, automated validation `110/110 PASS`, zero DB migrations, zero Stripe changes). Founder authenticated Production verification confirmed: legacy `/admin` → `/admin/overview` redirect operational, canonical DS2 Admin navigation operational, Data Refresh Center accessible, separate **Actual Pro / Actual Power / Internal Test / Total Eligible / Excluded** classifications + collapsible 6-category Excluded Recipients Breakdown operational, centered `AdminMonthlyUpdateConfirmModal` live, December 2026 campaign preserved completed with duplicate-send protection active and delivery history intact (`Provider Accepted: 1`; `Failed/Skipped/Unknown/Retryable: 0`; `Original audience: 1 eligible, 4 excluded`). *Known monthly campaign limitation:* completing an internal-only bulk campaign blocks another bulk send for that same bulletin month (individual notifications remain available). **January 2027 Operational Follow-Up (non-blocking):** Activate the authorized Production internal Power testing entitlement after the actual paid subscription expires (`2026-12-24`), validate **Internal Test** recipient classification during the next monthly campaign, and verify actual email receipt without requiring a paid Stripe subscription. See [ADMIN_DASHBOARD.md](./ADMIN_DASHBOARD.md), [NOTIFICATION_DESIGN.md](./NOTIFICATION_DESIGN.md), and [SUBSCRIPTION_TESTING_ARCHITECTURE.md](./SUBSCRIPTION_TESTING_ARCHITECTURE.md).

**SUB-01-001 through SUB-01-007 (FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED):** Internal Production Subscription Testing and Durable Billing Synchronization (`SUB-01-006A`) are **Production LIVE and Founder-Accepted** on Worker `b32e5e7d-e63b-450c-8297-bc9986cb99f4` (`100%`, `origin/main` `e6e3df9`, migration `038` active on `pmkxbxrejvybagqcysdv`, DEV & PROD Stripe `/api/webhooks/stripe` endpoints configured with all `5` events including `invoice.paid`). Verified `immifin.free.test+prod@gmail.com` reauthorization, `Power → Free → Pro → Power` switching without billing, unchanged `4`-transaction Stripe history, first-attempt `customer.subscription.updated` sync, and scheduled cancellation for `2026-12-24` with no next invoice. **Operational lifecycle verification (non-blocking):** On **December 24, 2026 after 9:47:27 AM Houston time**, verify automatic `customer.subscription.deleted` transition to `Actual: Free`, continued Internal Subscription Testing (`Enabled`), and zero additional charges. *(Notes: `canceled_at` reflects request timestamp and does not prematurely end paid access; PROD saved-scenario baseline was `0`; live `invoice.paid` renewal delivery remains unverified until an actual paid renewal occurs.)* **Finance Calculator #2 development may resume independently.** See [SUBSCRIPTION_TESTING_ARCHITECTURE.md](./SUBSCRIPTION_TESTING_ARCHITECTURE.md) & [BILLING_ARCHITECTURE.md](./BILLING_ARCHITECTURE.md).

**FIN-01-RELEASE-020 (Production LIVE & CLOSED):** Finance Calculator #1 (`Take-Home Pay & Savings`), Admin Tax Rules Management, Universal Disclaimer V1.2, and Next.js `16.5.1` / `@opennextjs/cloudflare@1.21.0` are **Production LIVE** on Worker `34bec3c8-6fa1-4ca9-8ef1-ed99f973a21e` (`origin/main` `8181cdb`, Cloudflare build `42102c9a`). Supabase PROD (`pmkx...ysdv`) has migrations `024–037` applied & verified over pre-migration backup (`C:\IMMIFIN-Recovery\prod-backup-20261213-170314`). Ruleset **`2026.5`** (`a18894d6-bd3f-4823-be70-0aea2b59bb15`, verification `a2418eb8-59bc-49f8-abe2-5b99b49c51a9`) is **published in Production** (`45/51` verified jurisdictions under `TECHNICAL_FOUNDER_VERIFIED`; `6/51` isolated `CO, IN, KY, MI, UT, WI` fail-closed `UNAVAILABLE`). **Founder PROD Finance acceptance: `3/3 PASS`** (`AZ` `$77,082.50`, `TX` `$79,180`, `WI` `$79,180` with state/local unavailable). Public/unauthenticated route smoke **`16/16 PASS`**; **authenticated Immigration & Billing PROD checks remain outstanding (`NOT RUN`)** until separately verified.

**SEC-IP-PROD-011/012:** H-1B Official Wage Platform is **Production LIVE**. HUD-USPS 2026 Q2 and OFLC All Industries 2026-27 are **ACTIVE**. Official H-1B APIs and server-side estimator protection are live. AbuseGate (DO migration **v2**) is live. That platform shipped on Worker `25c7449e-a287-4c0a-ac41-d319d40499ba` / commit `6b7bf1dafa3ca20d19981c7af8030bed74a34e07`. Current Production is Worker `0911cbb3-bae8-463a-99cd-a547f12b67f5` (100%) from `origin/main` `1105bfc2ec29f7bcf42d1aaec2767c9f41d4f0b9`. Safe rollback is **post-v2 only**. Premium Visa Bulletin server-side capability enforcement is **DEPLOYED**; Production account-level entitlement smoke is **PENDING**.

**Sprint 7A SEO is Production-complete.** The planned sequence — Green Card Wait Time, H-1B Wage, H-1B Lottery Odds, Visa Stamping Wait Times — is live. None of those four remain pending, local-only, uncommitted, or awaiting deployment.

**Movement Tracker semantic correction is Production-complete** (`1105bfc2ec29f7bcf42d1aaec2767c9f41d4f0b9`). `U → U` is **No Change**. The Visa Bulletin cell may still read Unavailable; the movement is No Change. Implementation is frozen unless a real defect is found.

**S7A-PERF-003 is CLOSED** — Production persistent OpenNext cache (R2 + D1 + Durable Object queue) is implemented and validated. **S7A-PERF-004 is CLOSED** — remaining warm HIT latency is accepted. **PERF-005 is not authorized.**

**Sprint 7** delivered the commercial Stripe platform **in application code**: Checkout, webhooks with billing-state sync, Pricing UI, Billing Center (plan changes), capability enforcement helpers, and commercial UX polish. **LIVE Free→Pro PASS**; remaining Live matrix and public launch are still pending.

| Field | Value |
|-------|-------|
| **Current Phase** | **IMMIFIN Beta Launch Program** |
| **Engineering Status** | **H-1B Official Wage Platform LIVE** + **Sprint 7A SEO complete** + **Movement Tracker semantics LIVE**. Worker `0911cbb3-bae8-463a-99cd-a547f12b67f5` · commit `1105bfc` |
| **Operational Status** | **Preparing Invite-only Beta** |
| **Current Recommendation** | **Controlled Beta** |
| **Public Launch** | **Not Approved** |
| **Overall health** | Strong — core product stable; H-1B official wage + AbuseGate live; **LIVE Free→Pro PASS**; **LIVE Pro→Power technical PASS** (upgrade UX enhancement required); Intelligence engineered, not beta-enabled |
| **Commercial readiness** | LIVE activation + Pro→Power technical path validated; **Sprint 7 billing UX TEST E2E PASS** (002–008D); **Production-deployed** 2026-08-25 ([REL-002](./S7_BILLING_REL_002_PRODUCTION_DEPLOYMENT.md)); **LIVE UX lifecycle validation not yet performed** |
| **Engineering blockers** | September Monthly Immigration Update bulk send **blocked** until S7-PROD-NOTIFY-FIX-001 is Production-deployed and preview-rechecked ([signoff](./S7_PROD_NOTIFY_FIX_001_MONTH_ALIGNMENT_SIGNOFF.md)) |
| **H-1B / AbuseGate** | **LIVE.** HUD 2026 Q2 ACTIVE · OFLC 2026-27 ACTIVE · AbuseGate LIVE · rollback **post-v2 only** · VB account-level smoke **PENDING** |

---

## Sprint 7A go-live release (historical as-built on `release/s7a-go-live`)

This section is a **historical as-built** of Sprint 7A on `release/s7a-go-live`. It is **not** current Production state. After SEC-IP-PROD-011, Production was `origin/main` `6b7bf1dafa3ca20d19981c7af8030bed74a34e07`, Worker `25c7449e-a287-4c0a-ac41-d319d40499ba`. Current Production is `origin/main` `1105bfc2ec29f7bcf42d1aaec2767c9f41d4f0b9`, Worker `0911cbb3-bae8-463a-99cd-a547f12b67f5`. Protected Sprint 7A work and `origin/main` were reconciled in **S7A-RELEASE-MERGE-010**.

| Field | Value |
|-------|-------|
| **Release branch** | `release/s7a-go-live` |
| **Merge commit** | `23343740b1d7ef84903303fe6e3f290fe84c2e06` (parents `8f001fc` + `bdd0075`) |
| **Push / Production deploy** | **Not done** |
| **Local validation after merge** | TypeScript PASS · lint PASS (2 known warnings) · `npm run build` PASS · localhost public smoke PASS |

### Public Design System 2.0

| Surface | Implemented behavior |
|---------|----------------------|
| **Production homepage in this branch** | `/` renders `LandingV3PageContent` (DS2 commercial landing). Preview routes `/landing-v2` (locked V7 copy), `/landing-v3` (workspace), and `/landing-v7` (approved source) remain. |
| **Reusable split-scene hero** | `Ds2SplitSceneHero` is the locked method. Playbook: [EMMIFIN-HERO-DESIGN.MD](../EMMIFIN-HERO-DESIGN.MD). Approved reference is `/about/share-feedback`. Contact Us uses the same architecture. |
| **Public About navigation** | Header About menu: About IMMIFIN, What Users Say, Share Your Feedback, Pricing, Contact Us (`lib/about-menu.ts`). |
| **About** | DS2 public About page. |
| **Contact Us** | `/contact` redesigned with split-scene hero + DS2 body. Form waits for Clerk `ready` before fields enable (UX, not a broken submit path). |
| **Share Your Feedback** | `/about/share-feedback` — signed-in submitters only; page is `noindex`. Public visitors cannot submit. |
| **What Users Say** | `/about/what-users-say` — public testimonials from approved Feedback Pool. |

### User Feedback and What Users Say

Locked lifecycle for `/admin/feedback`. Admins moderate only three buckets. All admin feedback APIs use `requireAdmin()`.

| Path | Lifecycle |
|------|-----------|
| **Public** | Submit → Public Review → Approve → Feedback Pool |
| **Public reject** | Submit → Public Review → Reject → Permanent delete |
| **Private** | Submit → Private Review → Acknowledge → Permanent delete |
| **Pool delete** | Feedback Pool → Delete → Permanent delete |

Select All applies to the current page only (max 100), including Feedback Pool. Bulk approve/reject/acknowledge/delete re-validates eligibility server-side. Private feedback cannot be approved. Public feedback cannot be acknowledged. Pool delete cannot remove pending review records. Reject, Acknowledge, and Pool Delete require confirmation and permanently delete; Approve does not. Feedback Pool has no Publish checkbox.

`/about/what-users-say` builds a daily Top-100 snapshot from approved public pool records (`moderation_status = approved` and `publication_permission = true`). Candidate window is 500; unique-user selection is 100; sort is rating DESC, then `created_at` DESC, then `id` DESC. The page shows **four ticker rows** with **alternating direction** and **hover pause**.

Public identity order (server-side, before snapshot/cache):

1. **Display Name** from `user_feedback.display_name` when non-empty
2. Otherwise the submitter's login email from `profiles.email`, **masked** by `maskEmailForPublicDisplay()`
3. Otherwise **IMMIFIN User**

Raw login email is never included in public testimonial payloads or snapshot records. Admin Feedback Review may still use account email for authorized moderation.

Snapshot cache: `unstable_cache` revalidate **86,400 seconds**, tag `what-users-say-daily`. Localhost/development bypasses the cache. **No `revalidateTag` on approve / reject / pool delete.** A deleted pool quote can remain on the public page until snapshot expiry **if** production cache persists. Pending rejects never entered the snapshot. Production/runtime persistence of this 24-hour cache still requires verification after deploy.

### Data Refresh and daily Google Sheet sync

| Item | Implemented behavior |
|------|----------------------|
| **Data Refresh Center** | `/admin` and `/admin/data-refresh` share `AdminDataRefreshCenter`. Admin-only. Manual Visa Bulletin and Visa Stamping refresh remain. |
| **Daily scheduled sync** | Custom Worker `cloudflare/custom-worker.ts` POSTs `/api/internal/daily-sheet-sync` with `Authorization: Bearer <DAILY_SHEET_SYNC_SECRET>`. Route returns 401 without the secret. |
| **Design time** | 12:01 AM America/Chicago. Handler proceeds only when Chicago local time is 00:01. |
| **DST-safe crons** | `1 5 * * *` (05:01 UTC / CDT) and `1 6 * * *` (06:01 UTC / CST). Not live until Production deploy. Set Worker secret `DAILY_SHEET_SYNC_SECRET` before relying on cron. Secret values are not documented. |

### Combined Cloudflare architecture (this release)

Reconciled from `origin/main` persistent-cache close-out and Sprint 7A scheduled sync:

| Component | Status in this branch |
|-----------|------------------------|
| Custom Worker `main` | `./cloudflare/custom-worker.ts` — `scheduled()` plus OpenNext `fetch` delegation |
| 05:01 UTC cron | Yes |
| 06:01 UTC cron | Yes |
| R2 incremental cache | `NEXT_INC_CACHE_R2_BUCKET` → `immifin-prod-opennext-inc-cache` |
| D1 tag cache | `NEXT_TAG_CACHE_D1` → `immifin-prod-opennext-tag-cache` |
| Durable Object queue | `NEXT_CACHE_DO_QUEUE` → `DOQueueHandler` |
| Migration v1 | `new_sqlite_classes: ["DOQueueHandler"]` — do not remove |
| AbuseGate | Binding `ABUSE_GATE` / class `AbuseGate` / migration **v2** — Production LIVE |
| OpenNext persistent cache | `open-next.config.ts` — R2 + D1 + DO + `enableCacheInterception=true` |

Production already validated the persistent-cache bindings (S7A-PERF-003 / PERF-004). Custom Worker + Chicago crons are **in this release only** until the next Production deploy.

### SEO / Google Search Foundation

Source `app/sitemap.ts` lists **29** crawlable public URLs: the previous static marketing/calculator set **without** the private Current Visa Bulletin Dashboard, plus the **15** canonical public Visa Bulletin search URLs from `lib/visaBulletinPublicSlugs.ts`. It does **not** list `/immigration/visa-bulletin`, History, Movement, dashboard, profile, admin, Intelligence, mock routes, or `/about/share-feedback` (`noindex`).

Production Google Search Console (2026-09-17) still reflects the previously submitted public set. The 29-URL source sitemap is **not Production-live until this change is committed and deployed**. History and Movement remain Clerk-protected and stay off the sitemap. Runbook: [SPRINT_7A_GOOGLE_SEARCH_FOUNDATION.md](./SPRINT_7A_GOOGLE_SEARCH_FOUNDATION.md).

### Visa Bulletin public search / private product (S7A-SEO-VB-DYNAMIC-005)

| Field | Value |
|-------|-------|
| **Private product** | `/immigration/visa-bulletin` — full Current Visa Bulletin Dashboard; **login required** |
| **Private product API** | `GET /api/visa-bulletin` — login required; signed-in dashboard SWR continues to use it |
| **Public search** | `/immigration/visa-bulletin/{category}/{country}` — exactly 15 canonical combinations (EB-1 / EB-2 / EB-3 × India / China / Mexico / Philippines / Rest of the World) |
| **Template** | One dynamic Server Component + deterministic `getPublicVisaBulletinAnswer()` |
| **Public context** | Limited current / previous / movement / recent-history facts. Not a personalized product dashboard |
| **Still protected** | History, Movement, Priority Date tracking, saved profile, personalized dashboard, alerts, Intelligence, admin |
| **Matcher** | Two-segment only. Never `visa-bulletin(.*)` |
| **Sitemap** | 29 URLs. Parent removed. 15 search URLs added from the slug model. Not Production-indexed until deploy |

### Security remediation (code-level, this branch)

| Item | Status |
|------|--------|
| `GET /api/debug/clerk-env` | **Deleted** |
| `GET /api/debug/supabase` | **Deleted** |
| `GET /api/google-test` | **Deleted** |
| `GET /api/visa-bulletin/sheets` | **Deleted** |
| Clerk webhook / profile upsert console logs | Routine email/name/full payload dumps removed; remaining logs use ids only |

### Post-go-live observations (not release blockers)

Recorded in S7A-CODE-SANITY-TRIAGE-005 and still true after merge:

- `components/H1bWageLevelEstimator.tsx:151` — `jsx-a11y/role-has-required-aria-props` (`role="option"` without `aria-selected`)
- `lib/hooks/useFavorites.ts:46` — `react-hooks/exhaustive-deps`
- Admin Feedback year histogram uses one count query per year (`Promise.all` over years) — admin-only optimization opportunity
- What Users Say 24-hour Cloudflare/OpenNext cache persistence still requires **production/runtime verification** after deploy
- Daily WUS snapshot may temporarily retain previously cached approved content until expiry; optional later `revalidateTag('what-users-say-daily')` if Product Owner wants immediate public refresh
- Contact form fields stay disabled until Clerk `ready`
- Unused `ContactOfficeCard` export; unused unbounded `getPublishedUserFeedback()` helper
- Homepage Open Graph still has no `og:image` (SEO F9)

---

## Landing Page Design System workspace (S7A-LANDING-DS2-BASELINE-001)

| Field | Value |
|-------|-------|
| **Approved source** | `/landing-v7` — Product Owner approved commercial landing |
| **Locked commercial baseline** | `/landing-v2` — exact copy of V7; frozen |
| **Design System 2.0 workspace** | `/landing-v3` — working copy; V3-only navigation experiment started |
| **Removed preview routes** | `/landing-v4`, `/landing-v5`, `/landing-v6` |
| **Homepage in this release** | `/` serves Landing V3 (`LandingV3PageContent`). Not Production-deployed yet. |
| **Sprint** | Sprint 7A — Production Marketing / SEO / Public Launch Readiness |

Future Design System work must not modify `/landing-v2` or `/landing-v7`.

## Billing Center Design System 2.0 (S7A-DS2-BILLING-FINAL-007)

| Field | Value |
|-------|-------|
| **Status** | LOCKED paid-user visual architecture |
| **Approved visual** | `public/images/immifin-billing-center-paid-ds2-final-approved.png` |
| **Route** | `/account/billing` |
| **Page architecture** | Current-plan digital card + Billing Details; paid Billing Management (history + subscription actions + scheduled change); Free / Pro / Power identity cards with one-at-a-time hover/focus preview |
| **Plan card identities** | Free blue/navy · Pro purple/violet · Power gold/amber |
| **Not shown** | Duplicate Subscription Details column; current-plan row in Billing Details; old View Plans / Manage Billing cards; Plan Features; HR; payment-method UI |
| **Invoice history** | Not currently supported by production architecture — empty state only, no fabricated rows |
| **My Immifin → Plan & Billing** | Billing Center → `/account/billing`; View full plan → `/pricing` |
| **Workspace sidebar** | Canonical My Immifin list: Immigration Dashboard, My Profile, Personalization, Plan & Billing, Account Settings, Help & Support |
| **Billing/Stripe/entitlement logic** | Unchanged — existing plan-change, interval-change, and downgrade-to-Free actions are presented in the new layout |

## Admin Dashboard Design System 2.0 mock (S7A-DS2-ADMIN-DASHBOARD-MOCK-001)

| Field | Value |
|-------|-------|
| **Status** | Overview remains a DS2 mock/foundation pane. **User Feedback** and **Data Refresh Center** are operational. **Notifications** is Production deployed and verified. |
| **Approved visual** | `public/images/immifin-admin-dashboard-ds2-approved-reference.png` |
| **Mock route** | `/admin/overview` — presentation only; do not treat as a metrics migration |
| **Working pages** | `/admin` (legacy, still available); `/admin/data-refresh` (shared Data Refresh Center); `/admin/feedback` (review queue); `/admin/notifications` (approved DS2 Notifications page) |
| **Information architecture** | Admin stays inside My Immifin. Authorized admins see expandable **Admin Dashboard**: Overview, User Management, User Feedback, Data Refresh Center, Notifications, Content Management, System Logs, Settings |
| **Authorization** | Same `requireAdmin()` / `isAdminRole(profiles.role)` as `/admin` |
| **Still mock-only** | Overview metrics, User Management, Content Management, System Logs, Settings |
| **Notifications migration** | Production deployed and verified. Release commit `2e229f215c25c86104578768662d5f4f3788e58d`. `/admin/notifications` is the operational monthly workspace: Review Audience → Generate Update → Preview → Confirm & Send. Campaign Details distinguish current vs previous bulletin campaigns using the existing summary API. Group workflow is **Notify User Group**; individual workflow is **Notify Individual User**. Existing Sprint 6 Notification Platform business logic, APIs, and database tables are reused. Duplicate bulk send is not offered when the current bulletin is already sent. Development test/preview tools are not exposed on this route. Legacy `/admin` remains temporarily available. Production Bulletin Refreshed still means last `force_sync_visa_bulletin` audit time — follow-up after workflow validation; do not change Data Refresh here. |
| **Notification Delivery Details / recovery** | **Implementation closed in Production** — recipient-level tracking, immutable delivery attempts, guarded manual failed-recipient recovery, recovery history, and clickable latest-status filters released in `b6e1310` / `4028d0a` on Worker `1e9782c6-695c-41a7-8afa-a28803470e1a`. Provider acceptance is not inbox-delivery proof. October 2026 is legacy and cannot be retried because it has no recipient-level evidence. Future authenticated Admin UI/API validation on a real newly tracked campaign remains an operational follow-up; see [NOTIFICATION_DELIVERY_TRACKING_AND_RECOVERY.md](./NOTIFICATION_DELIVERY_TRACKING_AND_RECOVERY.md). |
| **Follow-up (non-blocking)** | Authenticated Production `/admin/notifications` currently shows Current Bulletin September 2026 and Previous Bulletin July 2026. Observation only — not classified as a defect without investigation. |

## User Feedback Review Queue (S7A-DS2-ADMIN-FEEDBACK)

Locked lifecycle for `/admin/feedback`. Visitors cannot submit feedback. Admins moderate only three buckets.

| Path | Lifecycle |
|------|-----------|
| **Public** | Submit → Public Review → Approve → Feedback Pool |
| **Public reject** | Submit → Public Review → Reject → Permanent delete |
| **Private** | Submit → Private Review → Acknowledge → Permanent delete |
| **Pool delete** | Feedback Pool → Delete → Permanent delete |

Select All applies to the current page only (max 100), including Feedback Pool. Bulk approve/reject/acknowledge/delete re-validates eligibility server-side with `requireAdmin()`. Private feedback cannot be approved. Public feedback cannot be acknowledged. Pool delete cannot remove pending review records. Reject, Acknowledge, and Pool Delete require a confirmation dialog and permanently delete; Approve does not. Feedback Pool has no Publish checkbox. `/about/what-users-say` pulls a daily Top-100 snapshot from approved public pool records.

## Public What Users Say identity (S7A-FEEDBACK-PUBLIC-IDENTITY-004)

Public testimonial cards on `/about/what-users-say` show identity in this order:

1. **Display Name** from `user_feedback.display_name` when the submitter supplied a non-empty value
2. Otherwise the submitter's **login email** from `profiles.email`, **masked on the server** by `maskEmailForPublicDisplay()`
3. Otherwise the privacy-safe generic identity **IMMIFIN User**

**RAW LOGIN EMAIL MUST NEVER BE INCLUDED IN PUBLIC TESTIMONIAL PAYLOADS OR PUBLIC TESTIMONIAL CACHE/SNAPSHOT RECORDS.** Masking happens before `buildWhatUsersSaySnapshot()`. The browser receives only Display Name, the masked email, or IMMIFIN User. Admin Feedback Review may still use account email for authorized moderation and is not subject to this public-display rule.

## My Profile Design System 2.0 (S7A-DS2-MY-PROFILE-FINAL-CLOSE-001)

| Field | Value |
|-------|-------|
| **Status** | LOCKED — current localhost `/user-profile` presentation is the DS2 visual baseline |
| **Visual reference** | `public/images/immifin-my-profile-ds2-final-approved.png` |
| **Route** | `/user-profile` |
| **Workspace sidebar** | One flat My Immifin list: Immigration Dashboard, My Profile, Personalization, Plan & Billing, Account Settings, Help & Support |
| **Page architecture** | Compact action bar + 2×2 quadrants (Personal, Immigration, Green Card, Notifications). No profile tabs. |
| **Save** | One page-level Save All Changes action; existing section save contracts reused |
| **Close** | Returns to `/` |
| **DS2 header My Immifin** | Direct link to `/user-profile` — no mega menu, no chevron |
| **Plan & Billing sidebar** | One item only; Billing / Plans tabs remain on the Billing Center page |
| **Design principle** | Authenticated My Immifin product surfaces use restrained premium SaaS visual language; photography is reserved primarily for marketing/discovery surfaces unless separately approved |
| **Profile / Clerk / Supabase logic** | Unchanged — presentation and coordinated existing persistence only |
| **Further visual refinement** | Do not start another My Profile redesign cycle |

## My Profile access (S7A-DS2-MY-PROFILE-ACCESS-CLOSE-001)

Profile data entry is available to signed-in Free, Pro and Power users.
Subscription entitlements govern premium functionality that consumes or acts
on profile data; they do not prevent the user from maintaining foundational
profile information.

| Field | Value |
|-------|-------|
| **Data entry (Free / Pro / Power)** | Personal Info, Immigration, Green Card, Notifications preferences |
| **Still Pro** | Immigration Dashboard, Priority Date Tracking, Visa Bulletin History, Movement Tracker, Email Alerts delivery, calculator autofill |
| **Still Power** | IMMIFIN AI Advisor |

## My Immifin Personalization (S7A-DS2-MYIMMIFIN-PERSONALIZATION-001)

| Field | Value |
|-------|-------|
| **Status** | Implemented locally — start-page preference for Pro / Power |
| **Route** | `/user-profile/personalization` |
| **Persistence** | `immigration_profiles.preferences.startPage` (existing JSONB; no migration) |
| **Post-login resolver** | `/auth/start` — used only when there is no explicit return path |
| **Safe fallback** | IMMIFIN Home (`/`) |
| **Destinations** | Home (all); Immigration Dashboard (existing `accessPersonalDashboard`); Admin Dashboard (admin role only) |
| **Free** | Sidebar item visible with PRO badge; page is locked; cannot save; default start remains Home |
| **Finance Dashboard** | Not created |

## IMMIFIN Beta Launch Program

| Field | Value |
|-------|-------|
| **Program ID** | BLP-001 (Phase 1 — Program Foundation) |
| **Master document** | [BETA_LAUNCH_PROGRAM.md](./BETA_LAUNCH_PROGRAM.md) |
| **Epics** | Beta Infrastructure · Billing Validation · Operational Readiness · Customer Support · Beta User Management · Analytics · Immigration Data Quality · Intelligence Controlled Rollout · Public Launch Readiness |
| **Sprint 9+** | Not started — resumes only when engineering work is approved |

---

## Sprint 8 Status (preserved)

| Field | Value |
|-------|-------|
| **Engineering status** | **FROZEN** — complete through S8-IIP-001 … S8-IIP-011 (+ S8-IIP-012 handoff) |
| **Operational status** | **PRE-BETA ENABLEMENT PENDING** (Intelligence enablement) |
| **S8-IIP-011 status** | **COMPLETE WITH OPEN PRE-ENABLE ACTIONS** |
| **Launch recommendation (Intelligence)** | **CONDITIONAL GO FOR INVITE-ONLY CONTROLLED BETA** |
| **Public launch** | **NOT APPROVED** |
| **Handoff** | [SPRINT_8_HANDOFF.md](./SPRINT_8_HANDOFF.md) |

### What exists now

* Power-gated single-turn `/intelligence` workspace
* Authenticated `POST /api/intelligence/ask` with `accessAI`
* Server kill switch (`IMMIFIN_INTELLIGENCE_ENABLED`)
* Server controlled-beta allowlist (`IMMIFIN_INTELLIGENCE_BETA_USER_IDS`)
* Ops runbook + readiness audit docs
* Drafted privacy/terms AI wording (pending approval)

### What remains disabled / not validated

* Real invite cohort not selected / not enabled
* OpenAI configuration not production-secret-managed in this freeze
* Authenticated Free/Pro/Power browser matrix not performed
* Live provider smoke test not authorized / not performed
* Legal AI wording not approved
* Kill-switch owner acceptance not recorded

### Before invited users receive Intelligence access

Complete the roadmap **Pre-Beta Enablement Gate** and BLP Epic 8 criteria (see [ROADMAP_v2.md](./ROADMAP_v2.md) and [SPRINT_8_HANDOFF.md](./SPRINT_8_HANDOFF.md)).

### Deferred until real-user feedback

Multi-turn chat, streaming, RAG, citations, durable rate limits, commercial quotas, provider-selector removal debt, broader Intelligence UX.

---

## Latest Production Validation

### LIVE Pro Monthly → Power Monthly (S7-OPS-STRIPE-033 / 034)

| Item | Detail |
|------|--------|
| **Technical LIVE E2E** | **PASS** |
| **Customer upgrade UX** | **ENHANCEMENT REQUIRED** before final commercial UX signoff |
| **Signoff** | [S7_OPS_STRIPE_033_LIVE_PRO_POWER_MONTHLY_E2E_SIGNOFF.md](./S7_OPS_STRIPE_033_LIVE_PRO_POWER_MONTHLY_E2E_SIGNOFF.md) |
| **Validated** | Billing Center → policy → `subscriptions.update` → FetchHttpClient → `customer.subscription.updated` → sync → Power entitlement |
| **Backlog** | **S7-BILLING-REL-002** Production-deployed UX-002–008D (`8f01cd67` / Worker `1200e05b-…`). **008E TEST E2E PASS** remains the TEST authority. **LIVE UX-002–008D lifecycle validation not yet performed.** |

### LIVE Free → Pro Monthly Stripe E2E (S7-OPS-STRIPE-032)

| Item | Detail |
|------|--------|
| **Status** | **PASS** — first successful LIVE Free → Pro Monthly subscription |
| **Signoff** | [S7_OPS_STRIPE_032_LIVE_FREE_PRO_MONTHLY_E2E_SIGNOFF.md](./S7_OPS_STRIPE_032_LIVE_FREE_PRO_MONTHLY_E2E_SIGNOFF.md) |
| **Amount** | $9.99/month Pro Monthly |
| **Transport** | `Stripe.createFetchHttpClient()` on Cloudflare Workers (`lib/stripe/server.ts`) |
| **Fetch git commit** | `f11ee975e3e5b0dea8340da36e92c17574ee7532` |
| **Worker version (Fetch deploy)** | `fc20ff12-a30f-463d-ab28-dd78455ab486` |
| **Validated** | Checkout transport · LIVE payment · LIVE webhook signature (corrected) · subscription sync · Pro entitlement · Billing Center Active |
| **Not complete** | Pro→Power, interval changes, Downgrade to Free / end-of-period, other billing-policy transitions |

Root causes resolved during this path (documented in signoff):

1. **Stripe HTTP transport** — OpenNext/Worker defaulted to NodeHttpClient; fixed with explicit FetchHttpClient  
2. **LIVE webhook signature** — Production `STRIPE_WEBHOOK_SECRET` mismatched active LIVE endpoint; secret corrected (value never documented)

### Clerk Production cutover (S7-OPS-CLERK-015)

| Item | Detail |
|------|--------|
| **Status** | **Complete** — production browser publishable key is Clerk Production (`pk_live_`) |
| **Production** | `https://immifin.com` → Clerk **Production** instance |
| **Localhost / dev tunnel** | `localhost` and `https://dev.immifin.com` remain Clerk **Development** (`pk_test_` via `.env.local`) |
| **Production webhook** | `https://immifin.com/api/webhooks/clerk` (subscribed: `user.created`, `user.updated`, `user.deleted`) |
| **Deploy commit** | `25852ece664c31238a42c32e590fa547bc8219b8` (clean tree; unrelated Sprint 8 / BLP WIP not deployed) |
| **Worker version** | `5a186320-4976-4740-a58d-dbfc6c364b53` |

### Prior product validation (v0.5.1)

| Item | Detail |
|------|--------|
| **Bulletin** | August 2026 Visa Bulletin updated in Google Sheets |
| **Admin Force Sync** | Successfully imported approximately 60 records; August bulletin appeared in production |
| **Defect** | One-day timezone display shift on some cutoff dates (parse path only; Sheets remained correct) |
| **Fix** | **P1-HOTFIX-001** — shared civil-date utility (`lib/dates/civilDate.ts`) for Visa Bulletin and Visa Stamping |
| **Verification** | Signed-in production visual verification; values matched Google Sheets |
| **Release** | **v0.5.1** production verified — see [RELEASE_NOTES_v0.5.1.md](./RELEASE_NOTES_v0.5.1.md) |
| **Commit** | `9b4b8ad4842e511a24d75bbcc6b46b7ee39c6a60` |

---

## Current Release Status

| Area | Status |
|------|--------|
| **Current production version** | **v0.5.1** on `https://immifin.com` — LIVE Free → Pro Monthly E2E **PASS**; H-1B Official Wage Platform **LIVE**; Sprint 7A SEO **Production-complete**; Movement Tracker semantics **LIVE** |
| **Live Worker / commit** | `0911cbb3-bae8-463a-99cd-a547f12b67f5` / `1105bfc2ec29f7bcf42d1aaec2767c9f41d4f0b9` |
| **Target next commercial release** | **v0.5.0** matrix — Free→Pro Monthly LIVE signed off; remaining transitions pending |
| **Active program** | **IMMIFIN Beta Launch Program** — Preparing Invite-only Beta |
| **Sprint 8** | **FROZEN** — Engineering Complete through S8-IIP-011 |
| **Persistent cache** | **S7A-PERF-003 CLOSED** — R2 + D1 + DO queue + cache interception **validated in Production** |
| **Public HIT latency** | **S7A-PERF-004 CLOSED** — typical warm HIT is **accepted**; **PERF-005 is not authorized** |
| **Custom Worker + Chicago crons + AbuseGate** | **Production LIVE.** Rollback **post-v2 only** (retain `DOQueueHandler` v1 and `AbuseGate` v2). |
| **Stripe status** | **Partial LIVE validation** — Free→Pro PASS; Pro→Power **technical** PASS; billing confirmation UX backlog (S7-BILLING-UX-001); other transitions pending |
| **Production readiness (commercial)** | **Partial** — first LIVE activation validated; do not treat full matrix as complete |
| **Public Launch** | **Not Approved** |

---

## Completed Platform Areas

| Area | Summary |
|------|---------|
| **Authentication** | Clerk sign-in/up, protected routes, session handling — **Production instance active on `immifin.com`** (S7-OPS-CLERK-015); localhost/dev tunnel remain Development |
| **Profiles / onboarding** | Account, immigration profile, contact preferences |
| **Visa Bulletin / stamping** | Current, history, movement, wait map |
| **Dashboards / calculators** | My Immifin, journey surfaces, GC/citizenship/H-1B tools |
| **Notifications** | Resend platform — production validated |
| **Stripe commercial path** | Checkout, webhooks, Billing Center — LIVE Free→Pro PASS; LIVE Pro→Power **technical** PASS ([033 signoff](./S7_OPS_STRIPE_033_LIVE_PRO_POWER_MONTHLY_E2E_SIGNOFF.md)); **S7-BILLING-UX-001** pending; Dev tools: **BLP-BILL-FIX-001 / REV1** + **BLP-BILL-DEV-001** + **BLP-BILL-DEV-FIX-002** |
| **Intelligence S8-IIP-001 … 010** | Full foundation through readiness audit |
| **Intelligence S8-IIP-011** | Controlled-beta allowlist + ops + drafted legal — **COMPLETE WITH OPEN PRE-ENABLE ACTIONS** |
| **Sprint 8 freeze / handoff** | S8-IIP-012 documentation governance |
| **Beta Launch Program foundation** | BLP-001 — [BETA_LAUNCH_PROGRAM.md](./BETA_LAUNCH_PROGRAM.md) |
| **OpenNext persistent cache** | Production R2 incremental cache, D1 tag cache, Durable Object revalidation queue; public HTML/RSC HIT proven (S7A-PERF-003) |
| **H-1B Official Wage Platform** | Production LIVE — HUD 2026 Q2 ACTIVE, OFLC 2026-27 ACTIVE, official APIs + server-side estimate, AbuseGate v2 (SEC-IP-PROD-011) |
| **Sprint 7A public / admin / ops** | DS2 homepage + hero playbook; Contact / Share Feedback / What Users Say; Admin Feedback + Data Refresh; daily Chicago sheet sync Worker; SEO sitemap includes `/about/what-users-say`; unused diagnostic routes removed |

For Sprint 7 detail, see [SPRINT_7_HANDOFF.md](./SPRINT_7_HANDOFF.md). Cache operations: [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md). Sprint 7A closeout: [SPRINT_RELEASE_CHECKLIST.md](./SPRINT_RELEASE_CHECKLIST.md).

---

## Production persistent cache (S7A-PERF-003 / PERF-004)

| Field | Production value |
|-------|------------------|
| **Worker** | `immifin` |
| **Serving version** | `0911cbb3-bae8-463a-99cd-a547f12b67f5` (100% traffic; S7A-MVT-004) |
| **Git / `origin/main`** | `1105bfc2ec29f7bcf42d1aaec2767c9f41d4f0b9` |
| **Architecture** | R2 incremental cache + D1 next-mode tag cache + Durable Object revalidation queue + `enableCacheInterception=true` |
| **R2** | `immifin-prod-opennext-inc-cache` (validated: 31 objects, ~1.44 MB) |
| **D1** | `immifin-prod-opennext-tag-cache` (`revalidations` + `_cf_KV`) |
| **Durable Object** | `NEXT_CACHE_DO_QUEUE` → `DOQueueHandler` (migration **v1**) and `ABUSE_GATE` → `AbuseGate` (migration **v2**). Both remain. Rollback is **post-v2 only**. |
| **PERF-003** | **CLOSED** — public HTML/RSC persistent HIT, R2 persistence, D1 `revalidateTag`, auth boundaries, no observed user-specific PII in shared cache, no Worker 1102 |
| **PERF-004** | **CLOSED** — typical Worker HIT **~100–130 ms**; Clerk signed-out middleware **~1–5 ms** (not the TTFB bottleneck); current latency **acceptable** |
| **PERF-005** | **Not authorized.** Do not implement Workers Cache for HTML, CDN-in-front-of-Clerk, middleware bypass, or `withRegionalCache` without a new approved workstream. |

---

## Near-Term Priorities

1. Execute Beta Launch Program epics starting when PO authorizes (do not auto-start Epic 1 from BLP-001 alone).  
2. If 008E is accepted: **controlled commit/packaging** of S7-BILLING-UX-002 through 008D only (exclude unrelated Sprint 8 / Intelligence WIP). Do not deploy Production until a dedicated deploy story.  
3. Continue remaining Stripe **LIVE** matrix (interval changes, Downgrade to Free / end-of-period in LIVE).  
4. Prepare invite-only IMMIFIN beta cohort and support readiness.  
5. Enable Intelligence only after Pre-Beta Enablement Gate + PO approval.  
6. Collect real-user feedback before new feature sprints.  
7. **H-1B Official Wage Platform is Production LIVE** (SEC-IP-PROD-011). Do **not** treat the current H-1B page as the final Immigration visual design. Visual redesign remains deferred. Sprint 7A SEO is already Production-complete. Premium Visa Bulletin **account-level** entitlement smoke remains **PENDING**.

Do **not** begin Sprint 9 automatically. Do **not** deactivate Production HUD/OFLC during a Worker rollback.

---

## Supabase Production cutover (S7A-SUPABASE-PROD-CUTOVER) — CLOSED

The Dev → Production Supabase cutover is **complete**. Isolation is proven. The previous live-site-on-Dev blocker is **closed**.

| Field | Value |
|-------|-------|
| **Source commit** | `9eee4f8a38ae67bb9cf651db383a164d7790483c` |
| **Live Worker** | `immifin` / `0911cbb3-bae8-463a-99cd-a547f12b67f5` (current). Isolation proof used Worker `25c7449e-a287-4c0a-ac41-d319d40499ba` (SEC-IP-PROD-011). |
| **`immifin.com`** | Production Supabase **`pmkx...ysdv`** (`immifin production`) |
| **localhost / `dev.immifin.com`** | Dev Supabase **`vnhn...toxs`** (`immifin Dev`) via `.env.local` |
| **Supabase CLI link (this repo)** | **Dev `vnhn...toxs` only.** Do not relink the working repository to Production. |
| **Write freeze** | Production `IMMIFIN_WRITE_FREEZE` **disabled**. Local flag **absent**. |
| **Isolation proof** | Authenticated live Admin page load updated Production `profiles.last_seen_at`. Corresponding Dev `last_seen_at` unchanged. |
| **Dev data** | Retained intact for rollback. Do not delete or archive Dev. |
| **Schema** | **001–021** applied on Dev and Production. Production holds active HUD 2026 Q2 and OFLC 2026-27 All Industries data. |

Verified operational row counts at cutover close (exact `count(*)`):

| Table | Count |
|-------|-------|
| `profiles` | 5 |
| `immigration_profiles` | 5 |
| `subscriptions` | 5 |
| `stripe_webhook_events` | 16 |
| `user_feedback` | 2 |
| `notification_campaigns` | 2 |
| `admin_audit_log` | 21 |
| `admin_role_changes` | 1 |

**H-1B Official Wage Platform (Production LIVE — SEC-IP-PROD-011):**

- **Status:** Production LIVE on `https://immifin.com`. Platform first went live from commit `6b7bf1dafa3ca20d19981c7af8030bed74a34e07`, Worker `25c7449e-a287-4c0a-ac41-d319d40499ba` (2026-09-24T02:41:31.034Z). Current serving Worker is `0911cbb3-bae8-463a-99cd-a547f12b67f5` from `1105bfc2ec29f7bcf42d1aaec2767c9f41d4f0b9`. The H-1B Wage product is frozen unless a real defect is found.
- **HUD-USPS 2026 Q2:** ACTIVE (1 version; 54,570 crosswalk rows; 39,484 unique ZIPs; 3,234 unique county FIPS; 11,379 multi-county ZIPs). `county_fips_names` is empty by design; V1 runtime does not depend on it.
- **OFLC All Industries 2026-27:** ACTIVE (1 dataset; 2026-07-01–2027-06-30; BLS May 2025 OEWS; 2018 SOC; 848 occupations; 530 areas; 3,275 localities; 449,440 wages). Labels: blank 410,620 / Annual Wage 32,299 / High Wage 5,866 / No Leveled Wage 655.
- Runtime selects **ACTIVE** HUD and **ACTIVE** All Industries OFLC. Dataset UUIDs are not hardcoded.
- Official APIs live: occupations, worksite geography, official wage, official estimate. Public responses omit `area_code`, `geo_level`, mapping internals, and `matchScore`. The estimate API accepts only user inputs and re-resolves geography/wages server-side.
- Proprietary estimator logic remains server-side. Public Intelligence Boundary: explain the result; do not publish the recipe.
- **AbuseGate:** LIVE. Binding `ABUSE_GATE`, class `AbuseGate`, migration **v2**. Secret name `ABUSE_IDENTITY_SECRET` is PRESENT. `IMMIFIN_ABUSE_GATE_ENABLED` is UNSET (enabled). Fail-open. Do not document the secret value.
- **Smoke (SEC-IP-PROD-011):** public home, pricing, login/signup, Wage Estimator, committed Lottery calculator, official H-1B APIs, AbuseGate normal path, cache HIT, and no observed 1102. HUD/OFLC stayed active. Authenticated product paths were not fully smoke-tested (no approved Production test accounts).
- **Premium Visa Bulletin APIs:** server-side `requireCapability` is **DEPLOYED**. Production account-level Free/Pro/Power entitlement smoke is **PENDING**.
- Visual redesign remains deferred until the Immigration-wide redesign after the completed Sprint 7A SEO workstream.

**H-1B Lottery Odds (H1BLOTTERY-CLOSE-003 + `60919d8`):**

- Approved DHS modeled estimates shipped in `89732c9` with SEC-IP-PROD-011: I 15.29%, II 30.58%, III 45.87%, IV 61.16%; random baseline 29.59%. Master's Yes does not change the estimate.
- Lottery on-page SEO is **Production-complete** (`60919d8e64bcefd47bca1ab9ec80d1034a75b0f0` — `feat(h1b): add lottery odds SEO content`). Server-rendered FY2027 wage-weighted explanation, static DHS table, master’s exemption copy, Wage Estimator link, and FAQ sit below the calculator. Calculator logic and modeled-selection methodology are frozen.

**Visa Stamping Wait Times (`5b69891` + `7ef0032`):**

- Trust/source clarification is **Production-complete** (`5b698914e033b88d574c4e3e4617d958b6e3915f` — `feat(visa): clarify stamping wait-time source`).
- On-page SEO is **Production-complete** (`7ef0032466c0bfe51f9d281051521bc4e68a33d5` — `feat(visa): add visa wait-times SEO content`). Not local, uncommitted, or awaiting release.
- For H-1B, IMMIFIN displays the Department of State's published petition-based H, L, O, P, Q appointment wait estimate.

**Green Card Wait Time (`baf7a05`):**

- On-page SEO is **Production-complete** (`baf7a05243937f5590d8adf7ff1a95f32ae8e9f6` — `feat(green-card): add wait-time SEO content`).
- The user supplies Employment Category, Country of Chargeability, and Priority Date. The server loads the current published Final Action Date and reports **current status**, not a prediction of when a Green Card will be approved. There is no user-entered cutoff field.

**Movement Tracker semantic correction (`1105bfc`):**

- **Production-complete** (`1105bfc2ec29f7bcf42d1aaec2767c9f41d4f0b9` — `fix(visa-bulletin): correct movement status semantics`). Worker `0911cbb3-bae8-463a-99cd-a547f12b67f5` (100%). Validated on Production.
- **Unavailable** is the Visa Bulletin cell value. **No Change** is the movement when two consecutive cells are both Unavailable (`U → U`). This is resolved, not an open modeling issue.
- Dated cutoff or Current → Unavailable is **Became Unavailable**. Email Became Current → ADVANCED and empty previous cell → C are unchanged.
- Production Aug-26 → Sep-26 FAD: 0 Advanced / 0 Retrogressed / 15 No Change / 0 Current. EB-2 India FAD Unavailable → Unavailable → No Change → —. DFF EB-2 India Jan 15, 2015 → Jan 15, 2015 → No Change → —. That 0/0/15/0 result is valid official no-movement, not a loader defect.
- No graph and no arbitrary month picker. Updates Only hides No Change rows; Show All includes them. FAD and DFF remain separate. Implementation frozen unless a real defect is found.

Architecture and operator rules: [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) · [ENGINEERING_PLAYBOOK.md](./ENGINEERING_PLAYBOOK.md) · [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md) · [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md).

---

## Known Gaps / Deferred

Intentionally deferred: Customer Portal payment-method/invoice sessions; multi-turn Intelligence; durable AI rate limits; Insurance / Finance platform build-out; Commercial Management Platform catalog publishing.

**Sprint 7A post-go-live (not blockers):** H-1B estimator `aria-selected` lint; `useFavorites` exhaustive-deps; Admin Feedback year-count N+1 counts; WUS 24-hour cache persistence verification after Production deploy; Contact Clerk-ready field gate; unused `ContactOfficeCard` / `getPublishedUserFeedback()`; optional `og:image`.

**Deferred UX (observed during LIVE activation wait UI):** “Contact IMMIFIN Support” (and equivalents) should hyperlink to the Contact Us email/contact section — track separately; not part of Stripe signoff implementation.

**Billing UX progress:** **S7-BILLING-UX-002–008D** code complete. **S7-BILLING-UX-008E** full Stripe **TEST** lifecycle **PASS** ([signoff](./S7_BILLING_UX_008_FULL_STRIPE_TEST_E2E_SIGNOFF.md)): Free → Pro Monthly → Power Monthly ($9.97 TEST) → Pro scheduled → scheduled Pro replaced with Free at period end. Final TEST fixture: **Power now / Free on Sep 25, 2026**. **TEST E2E validated. Production Worker unchanged until controlled deploy.**

---

## Quick Links

| Item | Value |
|------|--------|
| **Repository branch (local release)** | `release/s7a-go-live` (`2334374`) — not tracking a remote; not pushed |
| **GitHub `main` / live commit** | `4028d0a2f9e5c45a244e3b8abcc0010e19b9e996` |
| **Production Worker / version** | `immifin` / `1e9782c6-695c-41a7-8afa-a28803470e1a` |
| **Production URL** | `https://immifin.com` → Production Supabase `pmkx...ysdv` |
| **Localhost / CLI Supabase** | Dev `vnhn...toxs` — do not relink this repo to Production |
| **Dev tunnel (typical)** | `https://dev.immifin.com` |
| **Billing Center** | `/account/billing` |
| **Intelligence** | `/intelligence` (Power + beta allowlist; not publicly enabled) |
| **Beta program** | [BETA_LAUNCH_PROGRAM.md](./BETA_LAUNCH_PROGRAM.md) |
| **Verify suite (Intelligence)** | `scripts/verify-s8-iip-*.mjs` |
| **Verify (BLP-001)** | `scripts/verify-blp-001-beta-launch-program.mjs` |
| **Verify (BLP-BILL-FIX-001)** | `scripts/verify-blp-bill-fix-001-billing-center-actions.mjs` |
| **Verify (BLP-BILL-DEV-001)** | `scripts/verify-blp-bill-dev-001-dedicated-test-user.mjs` |
| **Verify (BLP-BILL-DEV-FIX-002)** | `scripts/verify-blp-bill-dev-fix-002-dev-entitlement-authority.mjs` |

---

## Revision History

| Version | Date | Task | Description |
|---------|------|------|-------------|
| Prior | 2026-07-14 | DOC-EOD / mid-Sprint 7 | Operational snapshot at ~88% backend narrative |
| Prior | 2026-07-20 | S7-DOC-003 | Concise operational snapshot aligned with Sprint 7 as-built handoff |
| Prior | 2026-07-25 | S8-IIP-010 | Intelligence readiness audit — CONDITIONAL GO |
| Prior | 2026-07-25 | PO freeze (interim) | Incorrectly framed S8-IIP-011 as deferred-only |
| Prior | 2026-07-25 | S8-IIP-012 | Sprint 8 FROZEN; S8-IIP-011 COMPLETE WITH OPEN PRE-ENABLE ACTIONS; handoff |
| Prior | 2026-07-25 | BLP-001 | IMMIFIN Beta Launch Program Phase 1; Controlled Beta recommendation; Public Launch Not Approved |
| Prior | 2026-08-10 | BLP-BILL-FIX-001 | Billing Center entitlement vs Stripe billing action alignment |
| Current | 2026-12-13 | FIN-ARCH-002 | Established canonical `FINANCE_PLATFORM_ARCHITECTURE.md` (reusable Finance foundation & Calculator #2+ integration playbook) and `FINANCE_CALCULATOR_01_DESIGN.md` (Production `2026.5` as-built spec); synchronized `FINANCE_PRODUCT_DESIGN.md` and added supersession/closure banners to legacy docs. |
| Prior | 2026-12-13 | FIN-01-RELEASE-020 | Finance Calculator #1 (`2026.5`, `45/51` jurisdictions), Admin Tax Rules Management, Universal Disclaimer V1.2, migrations `024–037`, and Next.js `16.5.1` / OpenNext `1.21.0` closed in Production (`8181cdb` / Worker `34bec3c8`); Founder PROD Finance acceptance `3/3 PASS` (`AZ`, `TX`, `WI`); authenticated Immigration/Billing PROD checks retained as outstanding. |
| Prior | 2026-10-17 | NOTIF-DS2-CLOSE-039 | Notification Delivery Details and recovery documentation closure; Production baseline/Worker updated; real tracked-campaign operational validation retained as follow-up. |
| Prior | 2026-08-10 | BLP-BILL-FIX-001-REV1 | Pricing Current Plan + Dev override aligned with Billing Center |
| Prior | 2026-08-10 | BLP-BILL-DEV-001 | Dev Subscription Mode restricted to dedicated local test user |
| Prior | 2026-08-10 | BLP-BILL-DEV-FIX-002 | Dev entitlement overrides historical canceled Stripe for designated test user |
| Prior | 2026-08-23 | S7-OPS-CLERK-015 | Clerk Production cutover on `immifin.com` (`pk_live_` build); localhost/dev remain Development; production webhook active |
| Prior | 2026-08-24 | S7-OPS-STRIPE-032 | LIVE Free → Pro Monthly E2E **PASS**; FetchHttpClient transport + LIVE webhook secret correction documented |
| Prior | 2026-08-24 | S7-OPS-STRIPE-034 | Pro→Power **technical** PASS; customer upgrade UX enhancement required; **S7-BILLING-UX-001** backlog |
| Prior | 2026-08-29 | S7A-PERF-CLOSE | PERF-003/004 closed; Production persistent cache and accepted HIT latency recorded |
| Prior | 2026-09-06 | S7A-LANDING-DS2-BASELINE-001 | Landing Page V7 is the approved source. V2 is the locked exact copy. V3 is the Design System 2.0 working copy. |
| Prior | 2026-09-10 | S7A-DS2-BILLING-FINAL-001 | Billing & Plan Option A locked: current-plan digital card + Billing Details; Free/Pro/Power identities only |
| Prior | 2026-09-15 | S7A-RELEASE-MERGE-010 | origin/main persistent-cache/SEO reconciled into Sprint 7A go-live release |
| Prior | 2026-09-15 | S7A-RELEASE-CLOSEOUT-011 | Final Sprint 7A as-built closeout; push/deploy still pending Product Owner approval |
| Local | 2026-09-18 | S7A-SEO-VB-DYNAMIC-005 | Parent dashboard + `/api/visa-bulletin` login-required; 15 public search pages; sitemap 29. Not committed. |
| Prior | 2026-09-20 | S7A-SUPABASE-PROD-CUTOVER-CLOSE-001 | `immifin.com` on Production Supabase `pmkx...ysdv`; localhost + CLI remain Dev `vnhn...toxs` |
| Prior | 2026-09-22 | H1BWAGE-CHECKPOINT-019 | Official H-1B wage platform functionally approved on **local Dev**; 021 on Dev only; Production 021 unapplied; visual redesign deferred until after SCO/SEO |
| Prior | 2026-09-22 | H1BWAGE-V2-021 | Approved V2 estimator promoted to canonical `/immigration/h1b-wage-level-estimator`; temporary V2 removed; **local Dev** only; not Production-deployed |
| Prior | 2026-09-22 | H1BWAGE-CLOSE-023 | H-1B Wage Level Estimator functionally closed on localhost; four-column hourly table; local checkpoint only; later superseded by Production deploy |
| Prior | 2026-09-24 | SEC-IP-PROD-012 | H-1B Official Wage Platform Production LIVE; HUD 2026 Q2 + OFLC 2026-27 ACTIVE; AbuseGate + DO v2 live; post-v2 rollback baseline; premium VB account-level smoke PENDING |
| **Current** | **2026-09-26** | **S7A-DOC-001** | Sprint 7A SEO sequence Production-complete (GC Wait, H-1B Wage, Lottery, Visa Stamping); Movement Tracker `U → U` = No Change Production-complete; baseline `1105bfc` / Worker `0911cbb3` |
