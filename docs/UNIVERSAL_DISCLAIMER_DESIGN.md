# IMMIFIN-LEGAL-001 — Universal Disclaimer & Mandatory Session Acknowledgement

**Status:** Migration `034` applied and verified in Supabase DEV (`vnhnagsuhisymougtoxs`, remote version `20261208191533`, live session enforcement active in DEV); upgraded to **`V1.2`** with **`IMMIFIN-LEGAL-002`, `002A`, `002B`, and `002C` formally CLOSED & FROZEN** following Founder localhost acceptance (`002/002A/002B`: `6/6` functional tests; `002C`: visual desktop landscape acceptance at 100% browser zoom; commits `8f406c5`, `293a39e`, `35476ed`, `a520fe6`); Supabase PROD remains untouched pending separate Founder release authorization.  
**Active Version:** `V1.2` (supersedes `V1.1` and `V1.0`, preserving all historical records)  
**Canonical SHA-256 (`V1.2`):** `333e6ccd14b43e14cbb364e5e1e60a83647dff865f816e34b6bee263dda89509`  
**Prior Canonical SHA-256 (`V1.1`, preserved in audit history):** `f69d2a215dbbbb23b62d6f22152cbffebca243c959fca6cd5900a8df6b6a9f3c`  
**Prior Canonical SHA-256 (`V1.0`, preserved in audit history):** `d71238b6f575ebd75f2c850e6d8e90340c46c9127722474e2e9d55cd9e3f210c`  
**Domain Contract:** [universalDisclaimer.ts](../lib/legal/universalDisclaimer.ts)

---

## 1. Objective & Scope

IMMIFIN requires every authenticated user (Free, Pro, Power, and Admin — both existing and newly registered) to review and acknowledge the platform-wide Immigration Disclaimer, Finance Disclaimer, and Limitation of Liability after **every new authenticated Clerk login session** before accessing protected IMMIFIN pages or APIs.

Public landing pages, SEO content, and public calculators remain accessible without login. Under `IMMIFIN-LEGAL-002`, the separate Finance disclaimer pop-up modal (`FinanceDisclaimerGate`) was retired and relocated to permanent, non-blocking Finance disclosures at the bottom of `/finance`, making the Universal Disclaimer (`V1.2`) the single mandatory legal and Terms of Use acceptance mechanism.

---

## 2. Approved Legal Copy (`V1.2`)

- **Immigration Disclaimer:** Informational and educational purposes only; no legal or immigration advice; independent verification required.
- **Finance Disclaimer:** Informational and educational purposes only; no financial, tax, or investment advice; independent verification required.
- **Life Disclaimer (`IMMIFIN-LEGAL-001F`):** Life-related information, lifestyle insights, personal development guidance, astrological interpretations, predictions, and projections for informational, educational, and entertainment purposes only; interpretive in nature with no guarantee of future events/outcomes; no medical, psychological, or other professional advice; independent judgment and qualified professional guidance required.
- **Limitation of Liability (displayed in bold red text — both heading and paragraph):** Users are solely responsible for decisions/actions; maximum-extent limitation of liability covering financial loss, damages, expenses, adverse immigration, personal, health or lifestyle consequences, or other losses for IMMIFIN and its owners, operators, affiliates, and service providers.
- **Terms of Use Acknowledgement (`IMMIFIN-LEGAL-002` / `002A` / `002B` / `002C`):** `"By clicking Accept & Continue, you acknowledge that you have read and understood this disclaimer and agree to the IMMIFIN Terms of Use."` — included inside `UNIVERSAL_DISCLAIMER_DOCUMENT.termsAcknowledgement` (with `termsPath: "/terms"` and `termsLastUpdated: "2025-06-22"`) so it is bound directly into `UNIVERSAL_DISCLAIMER_CANONICAL_SHA256`. Under `IMMIFIN-LEGAL-002C`, desktop viewports (`> 960px`) use a landscape container (`max-width: 1280px`, `max-height: calc(100dvh - 1.8rem)`) displaying Immigration, Finance, and Life disclaimers in three equal columns above full-width Limitation of Liability and Terms of Use acknowledgement, with a pinned action footer (`Decline & Logout` and `Accept & Continue`) visible without page scrolling at `1366×768`, `1440×900`, and `1920×1080` (and scrollable body on shorter viewports); mobile (`<= 960px`) stacks into a single column. Clicking `"Terms of Use"` opens the read-only in-page [TermsOfUseModal.tsx](../components/legal/TermsOfUseModal.tsx) (`max-width: 850px`, `max-height: 85vh` desktop, near-full-screen mobile, fixed header/footer, scrollable content, `Escape`, focus trap/scroll-preserving restoration `preventScroll: true`, body scroll lock, zero acceptance mutations) backed by the single canonical [termsOfService.ts](../lib/legal/termsOfService.ts) + [TermsOfServiceContent.tsx](../components/legal/TermsOfServiceContent.tsx) shared with public `/terms` and reused inside [FinanceDisclosuresSection.tsx](../components/finance/FinanceDisclosuresSection.tsx) via [TermsOfUseModalTrigger.tsx](../components/legal/TermsOfUseModalTrigger.tsx).
  - **Acceptance & outstanding pre-production checks:** Founder confirmed `6/6` primary functional acceptance tests passed on localhost (distinct from automated validation: `425/425` regression + `22/22` targeted legal suite, `tsc --noEmit` `0` errors, scoped `next lint` `0` errors/warnings). Outstanding pre-production checks tracked prior to public release: (1) manual mobile responsiveness and keyboard accessibility verification; (2) Terms of Service content modernization; (3) exact Terms content-hash audit limitation (`app/terms/page.tsx` is static JSX without an independent DB content-hash snapshot beyond `termsLastUpdated: "2025-06-22"` hashed into `V1.2`, so future edits to `/terms` must intentionally update `UNIVERSAL_DISCLAIMER_TERMS_LAST_UPDATED` and bump the Universal Disclaimer version); and (4) qualified legal review when feasible.

Any modification to the text or version requires an intentional update to `UNIVERSAL_DISCLAIMER_VERSION` and `UNIVERSAL_DISCLAIMER_CANONICAL_SHA256` (enforced by [universalDisclaimer.test.ts](../lib/legal/universalDisclaimer.test.ts)), which automatically requires a fresh acknowledgement across all active sessions.

---

## 3. Server-Side Enforcement Architecture

1. **Lightweight Clerk-Only Middleware:** [middleware.ts](../middleware.ts) performs zero Supabase lookups. `/api/legal/disclaimer(.*)` is allowlisted in [publicRoutes.ts](../lib/auth/publicRoutes.ts) so unauthenticated API calls receive clean JSON `401` from the route handler. `/disclaimer` remains Clerk-protected.
2. **Centralized API & Auth Gate (`requireUser` / `requireAdmin` / `requireCapability`):**
   - `requireAuthenticatedSession()` in [requireUser.ts](../lib/auth/requireUser.ts) validates Clerk `userId` and `sessionId` plus active profile status without checking disclaimer status. It is restricted strictly to `/api/legal/disclaimer`, `/disclaimer`, and `/auth/start`.
   - `requireUser()` calls `requireAuthenticatedSession()` and then `assertUniversalDisclaimerAccepted()`, throwing `LegalDisclaimerRequiredError` (HTTP `403`, `code: "LEGAL_DISCLAIMER_REQUIRED"`, `disclaimerVersion`, `redirectTo: "/disclaimer"`). Because `requireAdmin()` and `requireCapability()` both call `requireUser()`, all protected API routes and admin checks automatically enforce session acknowledgement.
3. **Protected Page & Layout Enforcement:**
   - [requireUniversalDisclaimerPage.ts](../lib/auth/requireUniversalDisclaimerPage.ts) enforces session acknowledgement server-side and redirects unacknowledged authenticated sessions to `/disclaimer?next=<encodedPath>`.
   - Mounted in [app/(my-immifin-workspace)/layout.tsx](../app/(my-immifin-workspace)/layout.tsx), [app/finance/layout.tsx](../app/finance/layout.tsx), [app/auth/start/route.ts](../app/auth/start/route.ts), and protected Immigration/Onboarding pages.
4. **Unapplied Migration Safety Boundary:**
   - In `NODE_ENV === "production"`, enforcement always fails closed.
   - In non-production while migration `034` awaits Founder authorization, missing-schema lookups return `migrationPending: true` so existing DEV workflows are not broken, while [app/dev/universal-disclaimer-preview/page.tsx](../app/dev/universal-disclaimer-preview/page.tsx) (strictly `NODE_ENV === "development"`, zero DB writes) enables full interactive Founder acceptance testing.

---

## 4. Immutable Audit History (Migration `034`)

- **Migration:** [20261208120000_034_universal_legal_session_acceptances.sql](../supabase/migrations/20261208120000_034_universal_legal_session_acceptances.sql)
- **Table:** `public.legal_session_acceptances` (`id`, `profile_id`, `clerk_user_id`, `clerk_session_id`, `disclaimer_version`, `content_sha256`, `acceptance_status = 'ACCEPTED'`, `accepted_at`).
- **Idempotency & Multi-Session History:** `UNIQUE (profile_id, clerk_session_id, disclaimer_version, content_sha256)` ensures each new Clerk login session (and each disclaimer version bump) appends a new historical row, while repeated submissions within the same session and version are idempotent.
- **Immutability & RLS:** Append-only `BEFORE UPDATE OR DELETE OR TRUNCATE` trigger (`LEGAL_SESSION_ACCEPTANCE_IMMUTABLE`), `ENABLE ROW LEVEL SECURITY`, zero direct table grants, and `SECURITY DEFINER` RPCs granted exclusively to `service_role`.
- **Write Freeze:** `record_universal_legal_session_acceptance` is registered in `MUTATING_SUPABASE_RPCS` in [writeFreeze.ts](../lib/platform/writeFreeze.ts).
- **Historical Preservation:** Existing `public.finance_legal_acceptances` (migration `030`) and its records remain completely untouched.

---

## 5. UI & Multi-Tab Behavior

- [UniversalDisclaimerScreen.tsx](../components/legal/UniversalDisclaimerScreen.tsx) renders version `V1.0`, separate Immigration and Finance sections, bold red Limitation of Liability (heading and body), and **exactly two action buttons** (`Acknowledge & Continue` and `Decline & Logout`) with no checkbox, no close button, no skip option, and no decline confirmation dialog.
- Header and footer are hidden on `/disclaimer` via [SiteShell.tsx](../components/SiteShell.tsx).
- Cross-tab synchronization uses `BroadcastChannel` (`immifin-universal-disclaimer-v1`) with a `localStorage` event fallback so accepting or declining in one tab synchronizes sibling tabs immediately.
- If acknowledgement persistence fails or logout fails, protected access remains blocked with an accessible `role="alert"` error message.

---

## 6. Founder Acceptance & Pre-Migration Validation Closure (`IMMIFIN-LEGAL-001A`)

### 6.1 Founder Isolated Preview Acceptance (7/7 PASS — Desktop Visual Design Locked)
All seven isolated DEV preview acceptance scenarios (`/dev/universal-disclaimer-preview`, zero DB writes) passed Founder acceptance:
1. **Desktop visual layout & branding:** Approved and locked (Immigration & Finance separate sections, version badge `V1.0`, exact two buttons, no checkbox/close/skip).
2. **Limitation of Liability emphasis:** Entire heading and paragraph rendered in bold red (`#b91c1c`, font-weight `700`) with WCAG AA+ contrast.
3. **New Login Session (`V1.0`):** Acknowledgement required, persistence grants access, same-session refresh/navigation does not re-prompt.
4. **Version Bump (`V1.1`):** Version change immediately requires fresh acknowledgement and appends a new historical record.
5. **Persistence Failure:** Failed save keeps protected access blocked with accessible `role="alert"` error and creates no acceptance record.
6. **Decline & Logout:** Immediately terminates session and redirects to `/` with no extra confirmation dialog.
7. **Logout Failure:** Failed logout keeps protected access blocked with error banner and creates no acceptance record.

### 6.2 Security Audit & Regression Validation
- **Protected Route & API Audit:** Audited all 57 API routes under `app/api/` and all protected pages. Closed two bypass gaps discovered during audit: added `await requireUser()` + `dynamic = "force-dynamic"` to [app/api/visa-bulletin/route.ts](../app/api/visa-bulletin/route.ts) and `await requireUniversalDisclaimerForPage("/insurance")` to [app/insurance/page.tsx](../app/insurance/page.tsx). Confirmed zero redirect loops and full public calculator accessibility (`9/9` public routes `200 OK`).
- **Full Platform Regression Suite (`105/105` test files, `0` failures):**
  - 99 `react-server` test files: `724/724` PASS.
  - 6 React-rendering test files (`VisaBulletinPublicAnswer`, `AdminMonthlyUpdateCampaignDeliveryDetails`, `monthly-immigration-update-preview`, `monthly-update-failed-recipient-recovery`, `monthly-update-original-send`, `visaBulletinPublicPage`): `50/50` PASS.
- **Disposable PostgreSQL `17.6` Validation (`universalDisclaimer.database.test.sql`):** `DISPOSABLE_PG_034_TEST_PASS` (exit code `0`) across `030` + `034` coexistence, RLS + 0 direct policies, `anon`/`authenticated`/`service_role` boundaries, idempotent repeat, multi-session & version-bump appends, and `UPDATE`/`DELETE`/`TRUNCATE` immutability enforcement.
- **Supabase DEV Readiness (`vnhnagsuhisymougtoxs`, read-only verified):** PostgreSQL `17.11`, `31` applied migrations, `public.profiles` and `pgcrypto` present, `public.finance_legal_acceptances` preserved untouched (`2` rows), zero collisions (`legal_session_acceptances` and both RPCs absent). **Ready for separate Founder authorization to apply migration `034` in DEV.**

---

## 7. Supabase DEV Migration `034` Applied & Verified (`IMMIFIN-LEGAL-001B`)

- **Target:** Supabase DEV (`vnhnagsuhisymougtoxs` — `immifin Dev`, PostgreSQL `17.11.0.003`).
- **Migration applied:** `034_universal_legal_session_acceptances` at remote version `20261208191533` (`32` total DEV migrations applied).
- **Post-migration security verification:** `relrowsecurity = true`, `0` direct policies, `legal_session_acceptances_append_only` trigger active, direct table `SELECT` denied for `anon`/`authenticated`/`service_role`, `EXECUTE` on `record_universal_legal_session_acceptance` and `get_universal_legal_session_acceptance` granted exclusively to `service_role`.
- **Before/after data integrity (100% preserved):** `legal_session_acceptances = 0` (empty, zero fabricated rows), `finance_legal_acceptances = 2`, `finance_tax_rulesets = 1`, `calculator_saved_scenarios = 5`, `calculator_saved_scenario_revisions = 1`, `finance_tax_ruleset_jurisdiction_reviews = 0`.
- **Supabase PROD:** Completely untouched (migration `034` unapplied in PROD).

---

## 8. Final Regression, Security Audit & Workstream Closure (`IMMIFIN-LEGAL-001K`)

**Workstream Status:** **CLOSED & FROZEN** (design and functionality locked after Founder live DEV acceptance; ready to resume Finance Calculator #1).

### 8.1 Verification Evidence Matrix
- **Automated Verification (PASS):**
  - Complete platform regression suite: **`769/769` PASS across `106/106` test files, `0` failures** (`719/719` across 100 `react-server` files + `50/50` across 6 React-rendering files).
  - TypeScript (`npx tsc --noEmit`): **PASS (`0` errors)**.
  - Full ESLint (`npm run lint`): **PASS (`0` errors; `0` warnings in legal/auth files)**.
  - Local production build (`npm run build` / `next build`): **PASS (`BUILD_EXIT=0`, `101/101` static pages generated, `90.4 kB` Clerk-only middleware)**.
  - Read-only Supabase DEV verification (`vnhnagsuhisymougtoxs`): `4` rows in `public.legal_session_acceptances` (`3` historical `V1.0` `d71238b6f575…` preserved + `1` `V1.1` `f69d2a215dbb…` persisted), `0` duplicate groups, `0` rows for declined sessions, and `2` historical `public.finance_legal_acceptances` rows preserved untouched.
- **Founder-Confirmed Live Browser Behavior (PASS):**
  - `V1.1` visual design (Immigration, Finance, Life sections; bold red Limitation of Liability; compact desktop/mobile layout; no checkbox/close/skip).
  - `Acknowledge & Continue` persistence and responsiveness (no `"Saving..."` delay/timeout).
  - Same-session refresh stability and multi-tab consistency in Chrome.
  - Fresh-login mandatory acknowledgement enforcement.
  - Standard Clerk `Decline & Logout` behavior and responsiveness (`IMMIFIN-LEGAL-001J`).
- **Documented Limitations & Unverified Assumptions:**
  - **Stateless Clerk JWT residual window:** Clerk's default stateless `__session` JWT TTL is ≤ 60 seconds (exact Clerk Dashboard JWT template TTL was not directly queried via Clerk API). For declined sessions, no acceptance row or cache entry exists, so even a replayed pre-expiration JWT is blocked (`403 LEGAL_DISCLAIMER_REQUIRED`). For previously accepted sessions that log out, any out-of-band copied JWT is bounded strictly by Clerk's stateless JWT `exp`, identical to normal IMMIFIN logout.
  - **60-second `activeProfileIdCache` TTL:** Disabling a user's `profiles.status` takes up to 60 seconds to be observed by `requireLightweightSession()` (`requireUser()` checks fresh profile status on API calls).
  - **Cloudflare Workers isolate cache scope & OpenNext bundle:** In-memory `globalThis` caches are per-isolate and degrade cleanly to Postgres RPC on cache miss with zero staleness (immutable rows). Local `npm run build` passed; `opennextjs-cloudflare build` and Supabase PROD migration `034` remain separate pre-release gates.

