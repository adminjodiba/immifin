# Changelog

All notable changes to the Immifin platform are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates use ISO 8601.

---

## [Unreleased]

### Changed - Engineering Governance

- **IMM-VB-PROD-INV-002 — Visa Bulletin Movement Tracker Production Investigation Formally Closed (`NO DEFECT CONFIRMED — EXPECTED BEHAVIOR`, 2026-12-20)** - Completed read-only Production investigation of December 2026 Movement Tracker counts (`Advanced: 0`, `Retrogressed: 0`, `No Change: 15`, `Current: 0`, `No movement changes for this comparison.`) and confirmed expected behavior based on official U.S. Department of State data (zero official movement across all `15/15` supported `EB-1`/`EB-2`/`EB-3` combinations for both Final Action Dates and Dates for Filing; `EB-4`/`EB-5` outside sheet scope; distinct Nov/Dec Google Sheets CSV imports and `540/540` clean `VisaBulletinHistory` rows verified; `C → C = no-change` and `updates-only` semantics intact; live PROD public SSR parity confirmed). Recorded explicit verification limitations (Cloudflare `HTTP 403` bot check on direct `travel.state.gov`, unauthenticated `404` / `NOT RUN` authenticated PROD API, and `IMMIFIN-GUARD` on PROD Supabase) and logged **`IMM-VB-UX-002`** as a deferred usability enhancement (`Current` → `Became Current` KPI label, contextual all-no-change empty-state message, preserved calculation/filter semantics, and regression tests + monthly sheet integrity checks upon authorization). Previously closed Visa Bulletin workstreams remain closed. Documentation only; see `docs/releases/IMM-VB-PROD-INV-002-CLOSURE-REPORT.md`.

- **IMM-MAP-PROD-DEFECT-001 — Visa Stamping Wait Map Basemap Migration to OpenFreeMap Formally Closed (`DEVELOPMENT COMPLETE — PRODUCTION ACCEPTED`, 2026-12-20)** - Replaced deprecated unauthenticated CARTO raster tiles (`basemaps.cartocdn.com`) in `components/visa/VisaStampingLeafletMap.tsx` with free, commercial-safe, zero-key OpenFreeMap vector tiles (`https://tiles.openfreemap.org/styles/liberty`) via `maplibre-gl`, `@maplibre/maplibre-gl-leaflet`, and static worker `public/maplibre-gl-worker.js`. Deployed to Production on `origin/main` `6e50f66`, Cloudflare Worker Version **`#216`** (`6871dda2-1b7d-40eb-977e-81617233f6ee`, deployment `48de0d02-af1f-499a-9104-0ab086d42203` at `100%`; rollback checkpoint `#215` `fe8356c4-d223-4f13-a915-fe5f7d2ae62f` / `b29b61a`). Verified actual rendered Production maps on both `/immigration/visa-stamping-wait-map` and `/immigration-v4/visa-stamping-wait-map` (`5/5` markers, tooltips, popups, zoom controls, attribution, `66` OpenFreeMap HTTP `200`, `0` CARTO, `0` console/page errors), Calculators #1/#2 operational on `2026.6`, and Calculator #3 strictly isolated (`404`). Founder Production acceptance confirmed (`2026-12-20`).

- **IMM-FIN-PROD-DEFECT-001 & IMM-FIN-PROD-DEFECT-002 — Shared 51-Jurisdiction Tax Applicability & Canonical Ruleset `2026.6` Federal Dependent Credits Formally Closed (`DEVELOPMENT COMPLETE — PRODUCTION ACCEPTED`, 2026-12-20)** - Deployed isolated Finance hotfix from `hotfix/imm-fin-prod-defect-001-002` to `origin/main` `b29b61a` (Cloudflare Worker Version **`#215`**, `fe8356c4-d223-4f13-a915-fe5f7d2ae62f`, deployment `c33b1af1-1eb4-495d-b999-e00331b5454b` at `100%`; rollback checkpoint `#214` `1138b75a-5f16-43ab-b4ae-6858f649dd36` / `f3cf13b`). Centralized verified 51-jurisdiction tax applicability in `lib/finance/taxEngine2026/jurisdictionApplicability.ts` (`34` confirmed `NOT_APPLICABLE` for state employee payroll, local income, and local employee payroll; CA SDI `VERIFIED`; remaining jurisdictions fail-closed `UNAVAILABLE`), fixed `localIncomeTaxCents` synchronization in Calculator #1, deduplicated Calculator #2 and Calculator #3 overrides, and restored canonical 2026 federal nonrefundable Child Tax Credit (`$2,200`) and Credit for Other Dependents (`$500`) + phaseouts via immutable V2 ruleset **`2026.6`** (`7eeccebf-1e9d-497f-90fa-d9211138abb8`, `canonicalSha256 = a76327db60492704bc0ee65b30576541fce070d5a2c9326722ef48e0910b280e`, official-source `verificationId = 12090820-1870-4dee-ad4c-e96e6be97b0d`, `45/45` jurisdictions approved via committed Technical Verification Bundle SHA-256 `8d307149c58a1e5d48175ccefa012b31fd5c640f554533f3484fe0f545b2b1ef`, published `2026-12-20T15:32:50Z`). Preserved immutable PROD `2026.5` (`archived`, SHA `ad401796...`, no silent fallback), Calculator #3 isolation (`/calculators/salary-location-comparison` & `/finance/salary-location-comparison` HTTP `404`), and `IMMIFIN-GUARD` compliance. Completed Pro-tier rendered Production UAT via sanctioned Subscription Testing Management (exact Founder TX ZIP `77433` MFJ `$100K + $10K` 2-child reproduction `$97,145.00` annual / `$8,095.42` monthly take-home, eligibility modes, `WI`/`PA` fail-closed, Calc #2 TX Harris County, temporary `2026.6` save/load/delete cleanup, and full testing-state restoration). Recorded accepted non-blocking limitation that historical `2026.5` saved-scenario loading passed DEV and automated tests but was not exercised in the PROD UI due to `0` pre-existing `2026.5` scenarios on the test account. See `docs/releases/IMM-FIN-PROD-DEFECT-001-002-CLOSURE-REPORT.md`.

- **FIN-CALC-02 — Finance Calculator #2 (State & Local Tax) Formally Closed (`DEVELOPMENT COMPLETE — PRODUCTION ACCEPTED`, 2026-12-18)** - Fast-forward merged and pushed `f3cf13b` (`f3cf13bc70b5b17c06616e7b8255ff866e4ce86c`) to `origin/main`; Cloudflare Git Build `fa7fe5de-a618-47f5-b354-c92a57ba1089` **`success`** (`npx @opennextjs/cloudflare build` → `npx wrangler deploy`, `NEXT_PUBLIC_DEV_SUBSCRIPTION_MODE = "false"`), Worker Version **`#214`** (`1138b75a-5f16-43ab-b4ae-6858f649dd36`, deployment `61aae080-30b8-4b39-8963-13b76b321378` at `100%`, `33` bindings preserved). Automated unauthenticated PROD health smoke **`15/15 PASS`** (`8/8` public HTTP `200`, `5/5` protected fail-closed `404`/`401`, `2/2` live PROD Calculator #2 APIs HTTP `200` with exact DEV parity hashes). Founder Production UAT and Calculator #1 regression formally accepted (`2026-12-18`). Recorded untested/not independently verified PROD boundaries (Public UI entitlement verification, maximum saved-location/scenario quota enforcement, Calculator #1 saved-scenario write lifecycle, authenticated Immigration/live Stripe billing, Dec 24 cancellation lifecycle, Jan 2027 Internal Test notification, Power AI gated by platform Intelligence flag), preserved V1 data coverage limitations (`6/51` isolated states, deferred H2 property-tax districts/exemptions, fail-closed uncovered local jurisdictions, ZCTA county fallback), and logged interactive Admin Data Refresh Center SALT upload/import/publish (`app/api/admin/salt-datasets/**`) as a separate pending enhancement requiring Founder approval.

- **FIN-CALC-02-RELEASE — Finance Calculator #2 PROD Migrations `039–041` & SALT Dataset Ingestion Verified PASS (2026-12-18)** - Recorded Founder-executed Supabase PROD (`pmkxbxrejvybagqcysdv`) database preparation: pre-migration backup verified (`8,768,155` bytes, `6/6` core tables) and additive migrations `039–041` committed atomically (`20261217140000`, `3/3` registered, `6/6` RLS-enabled tables, `2026-12-17`); added Founder-executable PostgreSQL/`psql` SALT ingestion & parity verification CLI (`scripts/finance/salt-import/loadSaltDatasetsTarget.ts`), verified DEV SHA-256 parity manifest (`verifiedSaltParityManifest.ts`), synthetic-credential unit tests (`6/6 PASS`), and runbook (`docs/releases/FIN-CALC-02-PROD-DATASET-INGESTION-RUNBOOK.md`). Founder executed governed PROD SALT dataset ingestion and parity verification via PostgreSQL (`3,144` counties / `51` states, `8/8` SALT dataset versions: `4` published / `4` archived / `0` imported, `100%` DEV hash parity, baseline unchanged, shell credentials cleared). Ready for Founder merge, push, and Cloudflare deployment authorization.

- **FIN-CALC-02-001 through FIN-CALC-02-008-A — Finance Calculator #2 (State & Local Tax) DEV Complete, Founder UAT Accepted & Frozen Pending Production Release (2026-12-17)** - Implemented Calculator #2 (`state-local-tax`) on `feature/finance-calculator-2-state-local-tax` under the Founder-approved free-first data strategy: prepared additive migrations `039`–`041` (applied in DEV `vnhnagsuhisymougtoxs` only), ingested nationwide Census Gazetteer (`3,144` counties), ACS 5-Year County Property Tax (`2022–2024`, `3,136` verified), ACS 5-Year ZCTA Property Tax (`2022–2024`, `20,512` verified in `2024` with fail-closed 35% MOE/sample gates and explicit county fallback), Sales Tax (`51` states + `15` metro counties), and Local Income Tax (`34` no-local states + `36` verified schedules), registered all 5 datasets in Admin Data Refresh Center, aligned full-width DS 2.0 landscape workspace, inline Saved Locations table (`0/5/20` per-calculator quota, 40-char validation, automatic Load + reused `FinanceRulesetUpdateLoadDialog`), wide Two-Location Comparison modal, separate full-width IMMIFIN Intelligence card, compact legal footer verified against Universal Disclaimer V1.2, and teal contextual ZIP-area guidance. Integrated regression `68/68 PASS`, Calculator #1 isolation verified (`calc1Untouched: true`); PROD untouched pending release authorization.

- **IMM-VB-RECOVERY-001, IMM-VB-INV-001, IMM-VB-TEST-001, IMM-VB-UI-001 & IMM-ADMIN-001 — Formally Closed (`DEVELOPMENT COMPLETE — PRODUCTION ACCEPTED`, 2026-12-15)** - Founder completed authenticated Production verification on `origin/main` `0f5f048` / Cloudflare Worker Version `#213` (`49d6e5b2-c359-459c-91d4-25f15c8918ab` at `100%`, `110/110` automated tests PASS): legacy `/admin` → `/admin/overview` redirect, canonical DS2 Admin navigation, Data Refresh Center access, separate Actual Pro/Actual Power/Internal Test/Total Eligible/Excluded classifications + 6-category Excluded Recipients Breakdown, centered confirmation modals, and intact December 2026 campaign evidence (`Provider Accepted: 1`; `Failed/Skipped/Unknown/Retryable: 0`; `Original audience: 1 eligible, 4 excluded`; duplicate-send protection active). Recorded non-blocking January 2027 operational follow-up to activate internal Power testing after paid subscription expiry, validate Internal Test classification in the next monthly campaign, and verify email receipt without a paid Stripe subscription.

- **IMM-ADMIN-001, IMM-VB-TEST-001 & IMM-VB-UI-001 — Coordinated Admin DS2 Consolidation & Notification Improvements (2026-12-15, DEV Accepted · Production Release)** - Added collapsible 6-category Excluded Recipients Breakdown to DS2 `/admin/notifications` (`AdminNotifyUserGroup.tsx`), retired legacy `/admin` to an authenticated `requireAdminPage()` redirect to canonical `/admin/overview`, removed obsolete transitional link from `AdminDashboardOverviewMock.tsx`, updated Admin start-page preference destination (`lib/account/startPage.ts`) to `/admin/overview` (preserving saved preferences and retained legacy source files), extended monthly notification eligibility to include active authorized internal Pro/Power subscription test accounts as a separate **Internal Test** classification alongside **Actual Pro** and **Actual Power** (`Total Eligible = Actual Pro + Actual Power + Internal Test`, actual paid precedence, deduplicated, zero DB migrations, known internal-only campaign month-lock limitation documented), and replaced native browser confirm dialogs on individual Monthly Update sends with the centered IMMIFIN `AdminMonthlyUpdateConfirmModal`. Automated tests `110/110 PASS`; Founder DEV functional & visual acceptance PASS.

- **SUB-01-007 — Subscription Management Workstream Formally Closed (2026-12-14)** - Formally closed `SUB-01-001` through `SUB-01-006A` (`DEVELOPMENT COMPLETE — PRODUCTION ACCEPTED` on Worker `b32e5e7d-e63b-450c-8297-bc9986cb99f4` / `origin/main` `e6e3df9`). Founder verified `immifin.free.test+prod@gmail.com` reauthorization, `Power → Free → Pro → Power` switching with unchanged actual `Power` subscription and `4`-transaction Stripe history, scheduled cancellation for `2026-12-24` (no next invoice), first-attempt `customer.subscription.updated` sync, and DEV/PROD `invoice.paid` webhook configuration. Recorded non-blocking Dec 24, 2026 (after 9:47:27 AM Houston time) operational lifecycle verification, `canceled_at` request-timestamp semantics, `0` PROD saved-scenario baseline note, and unverified live `invoice.paid` renewal delivery note. Finance Calculator #2 development may resume independently.

- **SUB-01-006A — Durable Billing Synchronization Correction Deployed & Founder-Accepted in Production (2026-12-14)** - Fast-forward merged & pushed `ba783ad..e6e3df9` to `origin/main` (Cloudflare Git Build `d4c9b774-878e-4eaa-8cc5-dcaa604afcf2` `success`, deployment `e489c75f-b69b-4ccc-acac-b271604366b1`, Worker `b32e5e7d-e63b-450c-8297-bc9986cb99f4` at `100%`, `11/11` PROD smoke PASS, zero DB migrations). LIVE Stripe webhook (`/api/webhooks/stripe`) updated to all `5` events including `invoice.paid`. Founder verified live period `Nov 24 – Dec 24, 2026` in PROD Billing Center and scheduled customer cancellation to Free effective `2026-12-24` (Stripe LIVE confirmed `Active Power`, `Cancels Dec 24, 2026`, no next invoice). Automatic webhook transition to `Free` on `2026-12-24` tracked as remaining lifecycle verification.

- **SUB-01-005 — Production Subscription Testing Activation & Founder Acceptance Closed (2026-12-14)** - Founder completed all `6/6` Production UAT checkpoints on `https://immifin.com` (Worker `a91705ee-8e86-4f48-97a3-b280b62ab52c`): unauthorized sidebar/redirect/`403` API checks, PROD Admin authorization of `immifin.free.test+prod@gmail.com`, independent `Free`/`Pro`/`Power` overrides over actual `Power`, Finance saved scenario quotas (`0/5/20`), Immigration entitlement switching, Billing Center separation & isolation, logout/login persistence, and `6` verified Admin audit events. Recorded Billing Center stale-period observation (`2026-11-24`) for Stripe Dashboard reconciliation under `SUB-01-006` prior to cancellation authorization.

- **SUB-01-004 — Production Application Deployment Closed (2026-12-14)** - Fast-forward merged `8181cdb..ba783ad` to `main` and pushed to `origin/main` (preserving `ccda859` & `eb31a76`); Cloudflare Git Build `829ae47a-3d55-448c-8c98-8031d8eece97` **`success`**, deployment `ffdff3ec-8e03-4ac9-bb39-d0144ba3017e`, active Worker `a91705ee-8e86-4f48-97a3-b280b62ab52c` at `100%`; targeted unauthenticated PROD smoke checks `13/13 PASS` (`7/7` public HTTP `200`, `6/6` protected/admin/testing fail-closed HTTP `404`, legacy Dev Subscription Mode confirmed disabled).

- **SUB-01-003 — Production Database Backup & Migration `038` Closed (2026-12-14)** - Founder-executed pre-migration PROD backup and atomic migration `038` (`20261214090000_038_internal_subscription_testing.sql`, SHA-256 `41006c305f769f2f...`) verified PASS on Supabase PROD (`pmkxbxrejvybagqcysdv`): migration registered, both tables created with RLS enabled and direct privileges revoked, all `5` `SECURITY DEFINER` RPCs (`search_path = ""`) granted exclusively to `service_role`, append-only audit trigger enabled, `0/0` initial rows, and existing `5` profiles / `5` subscriptions / `2026.5` published tax ruleset preserved intact.

- **SUB-01-002 — Production Release Preparation & SUB-01-001 DEV Closure (2026-12-14)** - Formally closed `SUB-01-001` DEV implementation following Founder UAT (`13/13` checkpoints PASS, including Pricing integration and in-app Revoke/Disable/Cancel confirmation modal `db315cb` with legacy Dev Subscription Mode disabled on localhost); prepared complete Production release execution plan, safe `$19` paid test-account Stripe transition procedure, and rollback runbook in [SUBSCRIPTION_TESTING_ARCHITECTURE.md](./docs/SUBSCRIPTION_TESTING_ARCHITECTURE.md). Branch `feature/sub-01-001-internal-subscription-testing` is fast-forward ready over `origin/main` (`8181cdb`). Pending Founder Production release authorization; no PROD changes, remote push, or Stripe mutations performed.

- **SUB-01-001 — Internal Production Subscription Testing (2026-12-13)** - Implemented billing-isolated internal subscription testing on `feature/sub-01-001-internal-subscription-testing`: additive migration `038` (`internal_subscription_test_accounts` + append-only `internal_subscription_test_audit_logs` with fail-closed RLS and `SECURITY DEFINER` RPCs) applied and validated exclusively in Supabase DEV (`vnhnagsuhisymougtoxs`, version `20261214032622`), centralized bidirectional entitlement resolution (`resolveSubscriptionEntitlement.ts`), server- and client-side Stripe billing isolation across all `4` Stripe API routes + `/pricing` + `/account/billing`, Admin Portal `Subscription Test Accounts` (`/admin/subscription-test-accounts`), tester-only `Subscription Testing` (`/account/subscription-testing`), and canonical architecture/runbook [SUBSCRIPTION_TESTING_ARCHITECTURE.md](./SUBSCRIPTION_TESTING_ARCHITECTURE.md). PROD untouched; no remote push or production deployment.

- **FIN-ARCH-002 — Canonical Finance Architecture & Calculator #1 As-Built Design (2026-12-13)** - Created canonical [FINANCE_PLATFORM_ARCHITECTURE.md](./docs/FINANCE_PLATFORM_ARCHITECTURE.md) (shared Finance foundation & mandatory Calculator #2+ integration playbook) and [FINANCE_CALCULATOR_01_DESIGN.md](./docs/FINANCE_CALCULATOR_01_DESIGN.md) (Production `2026.5` as-built specification); updated [FINANCE_PRODUCT_DESIGN.md](./docs/FINANCE_PRODUCT_DESIGN.md) and added non-destructive supersession/closure banners to legacy Finance/Legal docs. Documentation-only local commit.

- **FIN-01-RELEASE-020 — Finance Calculator #1 & Admin Tax Rules Production Release Closure (2026-12-13)** - Deployed Next.js `16.5.1` / `@opennextjs/cloudflare@1.21.0` + Finance Calculator #1 + Admin Tax Rules Management + Universal Disclaimer V1.2 to Production (`origin/main` `8181cdb`, Cloudflare build `42102c9a`, Worker `34bec3c8` at `100%`, `16/16` unauthenticated route smoke PASS). Applied & verified PROD migrations `024–037` over pre-migration backup (`C:\IMMIFIN-Recovery\prod-backup-20261213-170314`). Published PROD ruleset `2026.5` (`a18894d6-bd3f-4823-be70-0aea2b59bb15`, verification `a2418eb8-59bc-49f8-abe2-5b99b49c51a9`, `45/51` verified jurisdictions under `TECHNICAL_FOUNDER_VERIFIED`, `6/51` isolated `CO, IN, KY, MI, UT, WI` fail-closed `UNAVAILABLE`). Founder PROD Finance acceptance `3/3 PASS` (`AZ` `$77,082.50`, `TX` `$79,180`, `WI` `$79,180` unavailable); authenticated Immigration/Billing PROD checks and known limitations retained as tracked follow-ups.

- **FIN-01-RELEASE-002 & AGENTS.md v2.3 (2026-12-13)** - Founder-approved Finance release policy correction updates `AGENTS.md` §16 to state that IMMIFIN Finance is an educational estimator (not CPA-grade tax preparation software), removes mandatory nationwide authorization and exhaustive tax coverage as production release gates while requiring clear disclosure of unsupported components, and preserves existing verified models, governance, security, data integrity, and explicit Founder production approval. Also records Founder runtime acceptance of `FIN-01-TAX-018C.2C` (`3/3 PASS`, transient `TX` display issue retained). Documentation-only local commit; not pushed or deployed.

- **Single-Repository Consolidation & AGENTS.md v2.1 (2026-11-29)** - Founder-approved Phase 2 & Phase 3 consolidation restores `C:\Projects\immifin` as the single canonical repository with Git feature-branch development (`feature/finance-calculator-1-tax-engine-2026`), reconciles `main` with `origin/main` while preserving unrelated MAIN work on local `preservation/*` refs, selectively integrates Finance Calculator #1 / 2026 tax engine / Admin Tax Rules / migrations 024–028, pins `tsx` and `supabase` devDependencies, and documents the validated Antigravity Windows Request Review + `PreToolUse` guard workflow. Local consolidation only; not pushed or deployed.

- **ENG-STD-002 (2026-11-28)** - Founder-approved
  AGENTS.md v2.0 establishes provider-independent
  permanent engineering instructions, consolidated
  session initialization, incremental prompts,
  risk-based validation and controlled agent handoff.
  Existing workspace, security, evidence and release
  safeguards remain binding.
  Documentation-only change; not deployed.


### Added

- **H-1B calculators (Sprint 5)** — Wage Level Estimator and Lottery Odds Calculator with SOC occupation search, DS 2.0 layout, and cross-tool CTAs ([CALCULATORS.md](./docs/CALCULATORS.md))
- **Admin Dashboard MVP** — `/admin` Data Refresh Center, role-gated My Immifin nav, `requireAdmin()` protection ([ADMIN_DASHBOARD.md](./docs/ADMIN_DASHBOARD.md))
- **Admin subscription testing** — admins can activate Free/Pro/Power without `NEXT_PUBLIC_DEV_SUBSCRIPTION_MODE`
- **Unified Manage Profile hub** — `/user-profile` with Immigration, Green Card, Contact, and Notifications tabs
- **Calculator navigation standard** — close (X) button to `/calculators`; project rule `.cursor/rules/calculator-navigation.mdc`

### Changed

- H-1B and existing calculator pages — DS 2.0 workspace layout; removed “Back to Immigration Tools” header links
- `/admin` — no longer a public route; requires Clerk sign-in + admin role

### Planned

- Admin Force Sync + manual archive UI (S6-ADM-001)
- Visa Bulletin Dashboard — Dates for Filing (see v0.2.0 known issue)

---

## Version 0.2.0 — Infrastructure Stabilization Release

**Date:** 2026-06-27  
**Milestone:** Infrastructure Stabilization Release  
**Production commit:** `123bbdb`

### Summary

First stable production baseline on Cloudflare Workers with OpenNext, completed authentication header UX, and full engineering documentation.

### Added

- OpenNext migration (`open-next.config.ts`, `wrangler.jsonc`)
- Cloudflare deployment stabilized (`npm run deploy` / `echo done`)
- GitHub deployment pipeline completed
- Authentication completed (Clerk login, signup, webhook sync)
- Header personalization completed (avatar, time-based greeting)
- Engineering documentation completed (`DEPLOYMENT.md`, `CHANGELOG.md`, playbook updates)

### Known Issue

**Visa Bulletin Dashboard** still supports only **Final Action Dates**. Movement Tracker already supports both Final Action Dates and Dates for Filing.

### Next Sprint

Implement **Dates for Filing** on the Visa Bulletin Dashboard using the same architecture as **Visa Bulletin Movement Tracker** (small Client Component + API route + SWR).

---

## 2026-06-27 (detailed)

### Added

- **Cloudflare OpenNext deployment configuration** (`123bbdb`)
  - `open-next.config.ts`
  - `wrangler.jsonc`
  - `npm run deploy` and `npm run preview` scripts
  - `@opennextjs/cloudflare` and `wrangler` dev dependencies
  - `.open-next/` and `.wrangler/` gitignore entries
- **Header authentication UI (Sprint 2)**
  - Signed-out Login / Sign Up links
  - Signed-in Clerk UserButton with rounded-square avatar
  - Time-based personalized greeting (`Good Morning/Afternoon/Evening` + first name)
- **Engineering documentation**
  - `docs/SYSTEM_ARCHITECTURE.md`, `docs/ENGINEERING_PLAYBOOK.md`, `docs/VISION.md`, `docs/CTO_LOG.md`

### Changed

- Production hosting migrated from ad-hoc Cloudflare Pages builds to **OpenNext + Cloudflare Workers**
- Cloudflare production build command set to `npm run deploy` (deploy command: `echo done`)

### Fixed

- Production deployment pipeline restored after OpenNext configuration
- Header auth on production verified (Clerk login, signup, avatar, greeting)

### Known issues

- **Visa Bulletin Dashboard** displays Final Action Dates only. Movement Tracker already supports both Final Action Dates and Dates for Filing; dashboard must be enhanced to match.

### Lessons learned

- Do not convert large Server Components into Client Components for small UI interactions.
- Avoid mixing server data-fetching and client UI in the same module (e.g. `lib/visaBulletinData.ts`).
- Prefer small Client Components or patterns already proven in the app (Movement Tracker architecture).

---

## 2026-06-25 — Sprint 1

### Added

- Clerk authentication foundation (signup, login, middleware)
- Supabase profile sync via Clerk webhooks (`user.created`, `user.updated`, `user.deleted`)
- Supabase migrations: profiles, immigration_profiles, subscriptions, admin_audit_log
- Cloudflare Tunnel dev access at `dev.immifin.com`

---

## Earlier

- Visa Bulletin Dashboard, Movement Tracker, History charts
- Green Card Wait Time and Citizenship Eligibility calculators
- Next.js 15 App Router site structure
