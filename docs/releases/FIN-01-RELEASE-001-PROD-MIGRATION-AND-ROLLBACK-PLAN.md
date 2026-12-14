# FIN-01-RELEASE-001 — Calculator #1 & Admin Tax Rules Production Migration and Rollback Plan

**Date:** 2026-12-13  
**Release Scope:** IMMIFIN Finance Calculator #1 (`Take-Home Pay & Savings`) + Admin Tax Rules Management / Data Refresh Center + Universal Disclaimer V1.2  
**Branch:** `feature/finance-calculator-1-tax-engine-2026` (canonical repo `C:\Projects\immifin`)  
**Policy Standard:** Founder-approved educational financial estimation standard (`AGENTS.md` v2.3 / `FIN-01-RELEASE-002`)  
**Status:** **CLOSED — PRODUCTION DEPLOYED, PUBLISHED & FOUNDER ACCEPTED (`FIN-01-RELEASE-020`, 2026-12-13)**

---

## 1. Consolidated Release Candidate (`2026.5`)

- **Canonical Ruleset ID:** `us-federal-w2-2026-v5-release-candidate`
- **Ruleset Key / Version / Schema:** `us-w2-income-payroll` / `2026.5` / `schemaVersion: 2`
- **Candidate JSON:** `scripts/research/artifacts/release-candidates/2026/us-federal-w2-2026.5-release-candidate.json`
  - `canonicalSha256`: `ad401796312d4d5f8e2bedfb0be54679e37c67ed9c1e329fef9ca1ebac8c32f3`
  - `sourceSha256`: `12e05a64f0f646236361d87e03c7102667a95600d69421a90a0bf9aea0f898fb`
- **Committed Technical Verification Bundle:** `scripts/research/artifacts/technical-verification-bundles/2026/release-2026.5-45-jurisdictions-technical-verification-bundle.json`
  - `bundleSha256`: `21981eae6d1682bdbefd36b718bac1af71014460bab673e8a6f7e4a092b5264e`
  - Registered in `lib/finance/taxRules/committedTechnicalVerificationBundles.ts` (`RELEASE_2026_V5_BUNDLE_REFERENCE`)
  - **540/540 W-2 benchmarks passed** across 45 jurisdictions (12 per state across Single, MFJ, HOH, MFS, including PA MFS Schedule SP fail-closed check)
- **Official-Source Verification Artifact:** `scripts/research/artifacts/official-source-verifications/2026/us-federal-w2-2026.5-release-official-source-verification.json`
  - `evidenceSha256`: `833a0f82dc35799ed327b10c196a8d9290f1b0d6d2be1fcc9d8f2d9b97c51ca7` (`16` reviewed sources, `findings: []`)
- **Jurisdiction Coverage & Explicit Isolation:**
  - **45 Authorized (`TECHNICAL_FOUNDER_VERIFIED`, `reviewerAttested: false`):**
    - `9` Wave 1 no-wage-income-tax (`NOT_APPLICABLE` / `$0`): `AK, FL, NH, NV, SD, TN, TX, WA, WY`
    - `36` Taxing jurisdictions (`VERIFIED` with retained on-disk canonical SHA-256 evidence): `AL, AR, AZ, CA, CT, DC, DE, GA, HI, IA, ID, IL, KS, LA, MA, MD, ME, MN, MO, MS, MT, NC, ND, NE, NJ, NM, NY, OH, OK, OR, PA, RI, SC, VA, VT, WV`
    - Preserves `GA` `< $20,000` AGI low-income credit fail-closed guard, `IL` federal/expanded EITC ceiling fail-closed guard (`$62,974` non-MFJ / `$70,244` MFJ) + `$250k/$500k` exemption cliff, and `PA` MFS Schedule SP fail-closed guard.
  - **6 Isolated (`NOT_AUTHORIZED` / `UNAVAILABLE`, never coerced to `$0`):**
    - `CO, IN, KY, MI, UT` (registry references superseded `007A` hash)
    - `WI` (no retained evidence packet)
  - **Unsupported Components (disclosed, never coerced to `$0`):** Local/municipal wage income taxes, unmodeled state employee payroll programs (e.g., AK SUI, WA PFML / WA Cares), non-wage income, itemized deductions, and specialized credits.

---

## 2. Phase A — DEV Publication Gate (COMPLETE — Founder Accepted 2026-12-13)

- **Supabase DEV (`vnhnagsuhisymougtoxs`):** `2026.5` (`5730d7e6-c6e5-4f97-97f2-1d1490784cee`) **published** at `2026-12-13T22:03:17.295492+00:00`; official-source verification `8548a440-903c-47b3-8350-867b44c72d9c` (`passed`); `45/51` jurisdictions approved (`90` review events total); `6/51` unsupported jurisdictions (`CO, IN, KY, MI, UT, WI`) untouched (`UNAVAILABLE`); prior `2026.4` atomically `archived`.
- **Founder DEV Acceptance:** **3/3 PASS (`AZ`, `TX`, `WI`)**; Admin verification, 45 approvals, and publication **PASS**.

Original DEV gate checklist (completed):

Supabase DEV (`vnhnagsuhisymougtoxs`) already has migrations `024–037` applied and `2026.4` (`9/51` Wave 1) published.

1. Start/confirm `http://localhost:3000` is running.
2. Sign in as Founder Admin and open **Admin → Data Refresh Center → Tax Rules Management**.
3. **Import Candidate:** Upload `scripts/research/artifacts/release-candidates/2026/us-federal-w2-2026.5-release-candidate.json` and confirm exact `canonicalSha256` (`ad401796...`) and `sourceSha256` (`12e05a64...`).
4. **Submit Official-Source Verification:** Attach/submit `scripts/research/artifacts/official-source-verifications/2026/us-federal-w2-2026.5-release-official-source-verification.json` (`derivedStatus: passed`).
5. **Approve 45 Jurisdictions (Atomic Bulk Technical Approval):** Select all 45 jurisdictions under `TECHNICAL_FOUNDER_VERIFIED` bound to `RELEASE_2026_V5_BUNDLE_REFERENCE` (`21981eae...`). Confirm all 45 commit atomically and the 6 isolated jurisdictions (`CO, IN, KY, MI, UT, WI`) remain unapproved.
6. **Publish `2026.5` in DEV:** Publish `2026.5` (atomically archiving `2026.4`).
7. **DEV Smoke Acceptance:**
   - Wave 1 state (`TX`, `$100k`, Single): `NOT_APPLICABLE` / `$0`.
   - Taxing state (`CA`, `GA`, `IL`, `NY`, `$100k`, Single, full-year resident = Yes): `VERIFIED` state income tax calculated.
   - Safeguard checks (`GA` `$18k`, `IL` `$50k`): fail-closed `UNAVAILABLE`.
   - Isolated state (`WI` or `CO`): `UNAVAILABLE` (never `$0`), partial-estimate disclosure visible.
   - Immigration routes (`/calculators`, `/calculators/citizenship-eligibility`, `/calculators/green-card-wait-time`): unaffected.

---

## 3. Phase B — Exact PROD Migration Plan (Requires Explicit Founder PROD Authorization)

### Pre-Flight Operational Check — COMPLETE (`FIN-01-RELEASE-010` / `012` / `013`, verified 2026-12-13)
- **PROD Availability:** `immifin production` (`pmkxbxrejvybagqcysdv`) confirmed `ACTIVE_HEALTHY`.
- **PROD Backup:** Verified pre-migration backup created at `C:\IMMIFIN-Recovery\prod-backup-20261213-170314` (`8,558,566` bytes, SHA-256 & inventory verified).
- **PROD Migrations (`024–037`):** All `14` forward-only additive migrations verified exact SHA-256, applied atomically over baseline `023`, and registered in `supabase_migrations.schema_migrations`.
  - Post-migration verification: `technical_verifier_ready = true`, `professional_verifier_ready = false`, `verifier_ready = true`; `existing_profiles = 5`, `existing_subscriptions = 5`; all `7` new Finance/Legal tables exist (`0` rows).
- **Git Merge Readiness:** `origin/main` (`e48ee1a`) and local `main` (`f47497f`) are strict ancestors of `feature/finance-calculator-1-tax-engine-2026` (fast-forward mergeable; `wrangler.jsonc`, `open-next.config.ts`, `cloudflare/custom-worker.ts` unchanged).

### Exact Ordered PROD Database Migrations (`14` Forward-Only Additive Migrations)
All 14 migrations are additive to Finance & Legal tables/functions and **do not alter or drop any existing Immigration, Billing, Profile, or Notification tables**:

1. `20261101090000_024_calculator_saved_scenarios.sql`
2. `20261102090000_025_finance_tax_rulesets.sql`
3. `20261103090000_026_finance_tax_ruleset_published_resolver.sql`
4. `20261104090000_027_finance_tax_ruleset_source_verification_gate.sql`
5. `20261105090000_028_finance_tax_ruleset_admin_read_contract.sql`
6. `20261130090000_029_saved_scenario_tax_ruleset_binding.sql`
7. `20261130100000_030_finance_legal_acceptances.sql`
8. `20261201090000_031_saved_scenario_version_updates.sql`
9. `20261205090000_032_finance_tax_ruleset_jurisdiction_reviews.sql`
10. `20261206090000_033_finance_tax_ruleset_governed_publication.sql`
11. `20261208120000_034_universal_legal_session_acceptances.sql`
12. `20261209090000_035_finance_tax_ruleset_tiered_approval_governance.sql`
13. `20261210090000_036_finance_tax_ruleset_activate_technical_verifier.sql`
14. `20261210100000_037_finance_tax_ruleset_mode_aware_publication.sql`

### PROD Application Deployment & Governed Ruleset Activation — COMPLETE (`FIN-01-RELEASE-017/018/019/020`, 2026-12-13)
- **Git & Cloudflare Build:** Fast-forward merged & pushed `8181cdb` (`Next.js 16.5.1` + `@opennextjs/cloudflare@1.21.0`) to `origin/main`; Cloudflare Git Build `42102c9a-2b9d-47b8-8fdf-c2f7b4c0bdd1` **SUCCESS**; Production Worker `immifin` version `34bec3c8-6fa1-4ca9-8ef1-ed99f973a21e` active at `100%`; public/unauthenticated route smoke **`16/16 PASS`**.
- **PROD `2026.5` Publication:**
  - Candidate ID: `a18894d6-bd3f-4823-be70-0aea2b59bb15` (`canonicalSha256 = ad401796…`, `sourceSha256 = 12e05a64…`)
  - Official-source verification ID: `a2418eb8-59bc-49f8-abe2-5b99b49c51a9` (`passed`, canonical Postgres `evidence_sha256 = 4aa51e0c…`)
  - `45/51` eligible jurisdictions moved to `PENDING` via governed RPC, atomically bulk-approved under `TECHNICAL_FOUNDER_VERIFIED` (`bundleSha256 = 21981eae…`), and **published in Production** (`CO, IN, KY, MI, UT, WI` untouched / `UNAVAILABLE`).
- **Founder PROD Finance Acceptance (`3/3 PASS`):** `AZ` `$77,082.50`, `TX` `$79,180`, `WI` `$79,180` (state/local unavailable even with full-year residency confirmed).
- **Outstanding / Retained Items:** Authenticated Immigration & Billing PROD checks remain **NOT RUN / outstanding** unless separately verified; `6/51` isolated states, unmodeled local/payroll components, `professional_verifier_ready = false`, transient `TX` display watch item, mobile/keyboard accessibility sweep, Terms modernization/hash audit, and Supabase `free`-tier backup limitation remain documented and deferred.

Original deployment checklist (completed for Finance release):
1. **Commit & Merge to `main` (Founder-authorized Git gate):** Merge `feature/finance-calculator-1-tax-engine-2026` into `main` and push to GitHub (`origin/main`), triggering the approved GitHub `main` → Cloudflare Workers production deployment.
2. **Verify Cloudflare Deployment:** Confirm build green and live production HTTP 200 on `/`, `/calculators`, `/calculators/citizenship-eligibility`, `/calculators/green-card-wait-time`, `/calculators/take-home-pay-savings`, and `/terms`.
3. **Governed PROD Ruleset Publication (`2026.5`):** Sign in to Production Admin → Data Refresh Center → Tax Rules Management and execute the identical governed sequence as Phase A:
   - Import `us-federal-w2-2026.5-release-candidate.json`
   - Submit `us-federal-w2-2026.5-release-official-source-verification.json`
   - Bulk-approve the 45 jurisdictions under `TECHNICAL_FOUNDER_VERIFIED` (`RELEASE_2026_V5_BUNDLE_REFERENCE`)
   - Publish `2026.5`
4. **PROD Smoke Tests:**
   - Verify Immigration calculators, Visa Bulletin / Movement Tracker, Auth (Clerk), Billing, and Universal Disclaimer V1.2.
   - Verify Calculator #1 on PROD: Wave 1 (`TX`), Taxing (`CA`, `GA`, `IL`, `NY`), Safeguards (`GA $18k`, `IL $50k`), Isolated (`WI`, `CO`), and Saved Scenarios (Pro/Power).

---

## 4. Exact Rollback Plan

### Scenario 1 — Tax Ruleset Issue Only (No App/Schema Defect)
- **Action:** In Production Admin → Tax Rules Management, revoke affected jurisdiction(s) or publish a clean fallback ruleset (e.g., `2026.4` Wave 1 only, or fail-closed candidate).
- **Impact:** Immediate (< 1 min), zero downtime, zero code deploy required; fail-closed engine guarantees unaffected components remain accurate and revoked states immediately display `UNAVAILABLE` (never `$0`).

### Scenario 2 — Application / UI / Worker Runtime Defect
- **Action:** Roll back Cloudflare Workers production deployment to the immediately preceding production version (`origin/main` `e48ee1a`) via Cloudflare Dashboard **Workers & Pages → Deployments → Rollback** (or revert the merge commit on `main` and push).
- **Impact:** Immediate (< 2 min). Because migrations `024–037` are strictly additive to new Finance/Legal tables, the previous production application (`e48ee1a`) continues operating normally against Supabase PROD with zero schema incompatibility and zero Immigration impact.

### Scenario 3 — Database Migration Failure Mid-Apply
- **Action:** Stop immediately before merging/deploying application code to `main`. Because migrations `024–037` are applied before switching production traffic and do not modify existing Immigration/Billing/Notification tables, production remains unaffected. Diagnose the failing migration on a disposable Postgres instance or Supabase branch before retrying; never run destructive `DROP TABLE` commands on production without explicit Founder sign-off.
