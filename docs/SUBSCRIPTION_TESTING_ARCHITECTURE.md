# IMMIFIN Internal Production Subscription Testing Architecture

| Field | Value |
| --- | --- |
| **Document** | Canonical Subscription Testing Architecture & Operations Runbook |
| **Task ID** | `SUB-01-001`–`007` (**CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED**) |
| **Workstream** | Subscription Management (Formally Closed) |
| **Status** | **DEVELOPMENT COMPLETE — PRODUCTION ACCEPTED (`e6e3df9`, Worker `b32e5e7d-e63b-450c-8297-bc9986cb99f4` at `100%`)** |
| **Date** | 2026-12-14 |
| **Risk Classification** | High — Subscription authorization and billing isolation |
| **Owner** | Technical Architecture / Founder |

**Related:** [BILLING_ARCHITECTURE.md](./BILLING_ARCHITECTURE.md) · [STRIPE_SUBSCRIPTION_PLATFORM_DESIGN.md](./STRIPE_SUBSCRIPTION_PLATFORM_DESIGN.md) · [CURRENT_PROJECT_STATE.md](./CURRENT_PROJECT_STATE.md) · [PROJECT_STATUS.md](./PROJECT_STATUS.md)

---

## 1. Purpose & Operational Model

IMMIFIN supports three live subscription tiers (`Free`, `Pro`, `Power`). Internal Production Subscription Testing enables the Founder to authorize a dedicated registered test account (intended operational model: one dedicated production test account) to switch directly between `Free`, `Pro`, and `Power` entitlements across Immigration and Finance without initiating Stripe checkout, payment processing, subscription mutations, or recurring credit card charges.

Unlike non-production Development Subscription Mode (`ADR-007`), Internal Production Subscription Testing:

- Operates cleanly in Production without enabling unrestricted dev simulation.
- Keeps **Actual billing-managed subscription** records (`profiles.plan`, `subscriptions.*`, Stripe records) strictly separate and untouched.
- Enforces **bidirectional overrides** (e.g., Actual `Power` → Testing `Free`/`Pro`; Actual `Free` → Testing `Pro`/`Power`).
- Persists authorization and testing tier server-side in Supabase with fail-closed RLS and an append-only immutable audit ledger.

---

## 2. Subscription Resolution Architecture

All server-side and client-side entitlement consumers continue to use IMMIFIN's single centralized entitlement engine (`lib/subscription/resolveSubscriptionEntitlement.ts` + `lib/subscription/capabilities.ts`). No parallel entitlement engine exists.

> **Monthly Notification Integration Note (`IMM-VB-TEST-001`, 2026-12-15 — does not reopen `SUB-01`):** Monthly Immigration Update audience resolution (`lib/notifications/monthly-update-audience.ts`) reuses `public.internal_subscription_test_accounts` via `list_internal_subscription_test_accounts` / `get_internal_subscription_test_account_by_clerk_id` and `resolveActiveInternalSubscriptionTestingTier()` so active authorized internal Pro/Power test accounts receive monthly updates without a paid Stripe subscription. Actual paid subscriptions take precedence for dual-qualified accounts, and internal test accounts are reported under a separate **Internal Test** count (never inflating Actual Pro/Power subscriber counts or altering Stripe/billing records).

### Three-Layer Model

| Layer | Source of Truth | Purpose |
| --- | --- | --- |
| **Actual Subscription** | `getEffectivePlan(profile, subscription)` | Billing-managed subscription synced from Stripe webhooks (`profiles.plan` / `subscriptions.*`). |
| **Testing Subscription** | `public.internal_subscription_test_accounts` | Server-persisted override tier (`free` \| `pro` \| `power`) for an explicitly authorized account. |
| **Effective Subscription** | `resolveSubscriptionEntitlement(...)` / `resolveProfileSubscriptionEntitlement(...)` | Authoritative tier enforced across Immigration, Finance, saved scenario quotas, UI gates, and direct APIs. |

### Resolution Priority

1. **Valid, active, and authorized internal testing subscription** — ONLY when `authorization_status === "enabled"`, `clerk_user_id === profile.clerk_user_id`, `profile_id === profile.id`, and `testing_tier ∈ {free, pro, power}`.
2. **Non-production Development Subscription Mode** (unchanged; always `false` in `NODE_ENV === "production"`).
3. **Existing actual subscription resolution** (`getEffectivePlan(profile, subscription)`).

When testing authorization is **disabled** or **revoked**, resolution immediately reverts to step 2/3 (actual subscription) with zero stale cache retention (`Cache-Control: private, no-store, max-age=0, must-revalidate`).

---

## 3. Administrator Authorization Lifecycle

Managed in **Admin Dashboard → Subscription Test Accounts** (`/admin/subscription-test-accounts`), protected server-side by `requireAdmin()` (`isAdminRole(profiles.role)`).

| Action | Trigger | State Transition | Testing Tier Behavior | Audit Action |
| --- | --- | --- | --- | --- |
| **Authorize** | `POST /api/admin/subscription-test-accounts` (`{ profileId }`) | `none` / `revoked` / `disabled` → `enabled` | Defaults to `free` for new or previously `revoked` accounts; retains valid tier if re-enabling from `disabled`. | `authorized` (or `enabled`) |
| **Disable** | `PATCH /api/admin/subscription-test-accounts/[profileId]` (`{ action: "disable" }`) | `enabled` → `disabled` | Retains persisted `testing_tier` for potential re-enable; effective entitlements immediately revert to actual subscription. | `disabled` |
| **Enable** | `PATCH /api/admin/subscription-test-accounts/[profileId]` (`{ action: "enable" }`) | `disabled` / `revoked` → `enabled` | Retains valid `testing_tier` from `disabled`; resets to `free` from `revoked`. | `enabled` |
| **Revoke** | `PATCH /api/admin/subscription-test-accounts/[profileId]` (`{ action: "revoke" }`) | `enabled` / `disabled` → `revoked` | Resets `testing_tier` to `free`; effective entitlements immediately revert to actual subscription. | `revoked` |

- **No hardcoded emails:** No production test account email is hardcoded in SQL, TypeScript, or environment config, and no account is auto-authorized during DEV implementation.
- **Immutable identity:** Authorization is keyed strictly to `profiles.id` and immutable `profiles.clerk_user_id`. Email is used solely for search and display.

---

## 4. Testing Tier Persistence & Tester Self-Service

Authorized testers with `authorization_status === "enabled"` see **Subscription Testing** (`/account/subscription-testing`) in the My Immifin workspace navigation. Unauthorized users do not see the menu item and are redirected server-side if they visit the URL directly.

- **Self-service API:** `GET` / `PATCH /api/account/subscription-testing` (strictly requires `requireUser()` + active testing authorization on every request; `PATCH` accepts only `{ tier: "free" | "pro" | "power" }` and operates exclusively on the authenticated user's own immutable identity).
- **Persistence:** Stored in `public.internal_subscription_test_accounts.testing_tier` via `tester_set_internal_subscription_testing_tier(...)` RPC, persisting across browser sessions until the tester switches tiers or an admin disables/revokes authorization.
- **Immediate refresh:** `SubscriptionTierProvider.updateInternalTestingTier()` updates client context, dispatches `immifin:subscriptionTier`, and calls `router.refresh()` so client and server surfaces update without logout/login.
- **Excluded controls:** No "Reset to Actual Subscription", "Exit Testing Mode", or tester-facing override removal controls are exposed.

---

## 5. Stripe Billing Isolation

Testing tier switches NEVER invoke Stripe. In addition, while `internalSubscriptionTestingActive === true`:

1. **Server-side hard blocks (`lib/subscription/billingIsolation.ts`, HTTP `409 Conflict`):**
   - `POST /api/stripe/checkout`
   - `POST /api/stripe/subscription/change`
   - `POST /api/stripe/subscription/preview`
   - `POST /api/stripe/billing-portal/payment-method`
2. **Read path isolation (`GET /api/account/subscription`):**
   - Skips live Stripe subscription-schedule retrieve calls while testing is active; returns accurate DB-synced actual billing metadata (`actualTier`, `actualPlan`, `billing.*`).
3. **Client-side isolation (`PricingPlans.tsx`, `BillingCenter.tsx`):**
   - Simulated upgrade prompts on `/pricing` cannot trigger Stripe Checkout; CTAs route to `/account/subscription-testing`.
   - `/account/billing` displays the **Actual billing-managed subscription** separately from the **Effective testing tier** and disables all Stripe billing actions while testing is active.
4. **Customer preservation:** Normal customers (and disabled/revoked test accounts) follow the exact existing Stripe billing behavior untouched.

---

## 6. Database Schema & Security Controls (Migration `038`)

Prepared additive migration: `supabase/migrations/20261214090000_038_internal_subscription_testing.sql` (SHA-256 `41006c305f769f2f194f80a7fb9b6d857b7af138babc38f73836fff835486190`). **Applied & verified in Supabase DEV (`vnhnagsuhisymougtoxs`, version `20261214032622`, `36` total DEV migrations) AND Founder-executed & verified in Supabase PROD (`pmkxbxrejvybagqcysdv`, `SUB-01-003` CLOSED: pre-migration manual backup verified, migration `038` registered atomically, RLS enabled, direct table privileges revoked, all `5` `SECURITY DEFINER` RPCs with `search_path = ""` granted strictly to `service_role`, audit trigger enabled, `0/0` initial rows, existing `5` profiles / `5` subscriptions / `2026.5` published tax ruleset preserved intact).**

- **Tables:**
  - `public.internal_subscription_test_accounts` — unique `profile_id` and `clerk_user_id`, constrained `authorization_status` (`enabled` \| `disabled` \| `revoked`) and `testing_tier` (`free` \| `pro` \| `power`).
  - `public.internal_subscription_test_audit_logs` — append-only ledger protected by `internal_subscription_test_audit_logs_append_only` trigger blocking `UPDATE`, `DELETE`, and `TRUNCATE`.
- **Fail-closed RLS & RPCs:** Direct table privileges are revoked from `public`, `anon`, `authenticated`, and `service_role`. All access flows exclusively through `SECURITY DEFINER` (`set search_path = ''`) RPCs granted only to `service_role`.
- **Write-freeze integration:** Both mutating RPCs (`admin_set_internal_subscription_test_authorization`, `tester_set_internal_subscription_testing_tier`) are registered in `MUTATING_SUPABASE_RPCS` (`lib/platform/writeFreeze.ts`).
- **Finance Saved Scenarios:** Existing Calculator #1 quotas (`Free: 0`, `Pro: 5`, `Power: 20`), deterministic ordering (`COALESCE(updated_at, created_at) DESC, id DESC`), downgrade retention (no deletion), and historical tax ruleset provenance remain untouched.

---

## 7. Production Release Execution Plan (`SUB-01-002` — Pending Founder Authorization)

**Release Baseline:**
- **Production baseline (`origin/main` / `main`):** `8181cdb` (`FIN-01-RELEASE-016` / `020`), active Cloudflare Worker `34bec3c8-6fa1-4ca9-8ef1-ed99f973a21e` (`100%`), PROD Supabase `pmkxbxrejvybagqcysdv` at migration baseline `037`.
- **Release candidate branch:** `feature/sub-01-001-internal-subscription-testing` (strict fast-forward descendant of `8181cdb` preserving `ccda859`, `eb31a76`, `8419d9c`, `c2ccd45`, `db315cb`; zero diff on `wrangler.jsonc`, `open-next.config.ts`, `cloudflare/custom-worker.ts`).
- **DEV UAT Closure:** All `13/13` Founder UAT checkpoints **PASS** on `http://localhost:3000` with `IMMIFIN_ENABLE_DEVELOPMENT_SUBSCRIPTION_MODE=false`, including Pricing page integration and the application-native Revoke/Disable/Cancel confirmation modal (`db315cb`).
- **Legacy Development Subscription Mode:** Hard-disabled in Production (`NODE_ENV === "production"` guard in `devSubscriptionMode.ts` and `devSubscriptionAccess.ts`) and kept disabled on localhost; underlying code preserved untouched.

### Step-by-Step Production Execution Sequence (Do NOT execute without Founder authorization)

1. **Pre-Migration PROD Database Backup (Mandatory — Free Tier):**
   - Confirm Supabase PROD (`pmkxbxrejvybagqcysdv`) is active (`ACTIVE_HEALTHY`).
   - Capture a fresh manual logical backup (`pg_dump` / recovery archive under `C:\IMMIFIN-Recovery\prod-backup-<timestamp>`, verifying byte size & SHA-256) since the Supabase org is on `free` tier without automated daily backups/PITR.
2. **Apply & Verify Migration `038` in Supabase PROD (Founder-Executed Atomic `psql`):**
   - Verify exact SHA-256 of `supabase/migrations/20261214090000_038_internal_subscription_testing.sql` (`41006c305f769f2f194f80a7fb9b6d857b7af138babc38f73836fff835486190`).
   - Execute migration `038` atomically in a single transaction against PROD `pmkxbxrejvybagqcysdv` and register `20261214090000` / `038_internal_subscription_testing` in `supabase_migrations.schema_migrations` (following `FIN-01-RELEASE-012/012A` precedent; agent MCP access to PROD is intentionally blocked by `IMMIFIN-GUARD`).
   - Post-migration read-only verification: confirm both tables (`internal_subscription_test_accounts`, `internal_subscription_test_audit_logs`) exist with `0` rows, `rls_enabled = true`, direct privileges revoked from `anon/authenticated/service_role`, all `5` `SECURITY DEFINER` (`search_path = ""`) RPCs granted strictly to `service_role`, trigger `internal_subscription_test_audit_logs_append_only` enabled (`O`), and existing `profiles`/`subscriptions` counts intact.
3. **Git Fast-Forward Merge, Remote Push & Cloudflare Deployment:**
   - Fast-forward merge `feature/sub-01-001-internal-subscription-testing` into local `main` and push `main` to `origin/main` (preserving `ccda859`, `eb31a76`, and all `SUB-01-001` commits).
   - Monitor Cloudflare Git Auto-Build to `success` and verify the new Production Worker version is active at `100%`.
   - Run unauthenticated Production route smoke checks (`/`, `/pricing`, `/calculators/take-home-pay-savings`, `/admin/subscription-test-accounts` protected, `/account/subscription-testing` protected).
4. **Production Security, Billing Isolation & Unauthorized Baseline Verification:**
   - Confirm a normal non-test account does **not** see `Subscription Testing` in My Immifin, receives HTTP `403` from `GET/PATCH /api/account/subscription-testing` and `GET /api/admin/subscription-test-accounts`, and retains normal Stripe billing behavior.
   - Confirm `devSubscriptionMode: false` in `GET /api/account/subscription` (legacy Development Subscription Mode hard-disabled in Production).
5. **Authorize Production Test Account (`immifin.free.test+prod@gmail.com`) & PROD UAT:**
   - Sign in to Production as an authorized Administrator → **Admin Dashboard → Subscription Test Accounts** (`/admin/subscription-test-accounts`).
   - Search for `immifin.free.test+prod@gmail.com`, verify its immutable Clerk user ID and actual billing tier (`Power`), and click **Authorize for Subscription Testing** (defaults to `Free`).
   - Sign in as `immifin.free.test+prod@gmail.com`, verify **Subscription Testing** appears in My Immifin, and validate `Free`, `Pro`, and `Power` switching across Immigration (`/dashboard`, Visa Bulletin History/Movement), Finance Calculator #1 (`/finance/take-home-pay-savings`, saved scenario quotas `0/5/20`), `/pricing`, and `/account/billing` (confirming amber isolation banner, accurate actual `Power` billing display, and blocked Stripe actions).
   - Confirm audit history in `/admin/subscription-test-accounts` records all admin and tester transitions.
6. **Outstanding Authenticated Immigration & Billing PROD Smoke Checks (Carried from `FIN-01-RELEASE-020`):**
   - While validating authenticated Production sessions, complete the outstanding authenticated Immigration Dashboard, Visa Bulletin private views, Saved Profile, and Billing Center read/display smoke checks so they can be closed alongside `SUB-01-002`.

---

## 8. Safe Transition Procedure for Existing Paid `$19` Recurring Production Test Subscription

> **Important Billing Isolation Constraint:** While internal subscription testing authorization is `enabled` on `immifin.free.test+prod@gmail.com`, IMMIFIN's Billing Center disables Stripe actions and `POST /api/stripe/subscription/change` rejects cancellation with HTTP `409 Conflict` by design. Do **not** cancel the paid subscription until Step 5 above (PROD internal testing validation) passes.

1. **Prerequisite:** Complete Step 5 above and confirm `Free` / `Pro` / `Power` internal testing and billing isolation work cleanly in Production on `immifin.free.test+prod@gmail.com`.
2. **Cancel the Existing `$19` Recurring Stripe Subscription (Choose One Authorized Path):**
   - **Recommended — Option A (Direct Stripe Dashboard Cancellation, Zero Testing Interruption):**
     1. In the live **Stripe Dashboard**, locate the active `$19` Power subscription for `immifin.free.test+prod@gmail.com`.
     2. Choose **Cancel subscription → At end of current billing period** (do not issue an automatic refund; do not delete the customer or payment records).
     3. Stripe delivers `customer.subscription.updated` (`cancel_at_period_end = true`) to IMMIFIN's webhook endpoint immediately, and `customer.subscription.deleted` (`stripe_status = "canceled"`) at period end — syncing IMMIFIN's actual subscription record cleanly while internal subscription testing remains enabled and uninterrupted.
   - **Alternative — Option B (In-App Billing Center Cancellation):**
     1. As Admin in PROD `/admin/subscription-test-accounts`, click **Disable** on `immifin.free.test+prod@gmail.com` (confirms via in-app modal; retains stored testing tier).
     2. Sign in as `immifin.free.test+prod@gmail.com` → `/account/billing` → schedule cancellation to Free at period end (normal Stripe cancel-at-period-end flow).
     3. Immediately return to PROD `/admin/subscription-test-accounts` as Admin and click **Enable** on `immifin.free.test+prod@gmail.com` (restores internal testing and billing isolation).
3. **Post-Cancellation Verification:**
   - **Stripe Dashboard:** Confirm subscription shows `Cancels at period end` (and `Canceled` once period ends) with no further recurring charges scheduled.
   - **Actual Subscription in IMMIFIN:** Confirm `/account/billing` shows `Ends` / `Auto-renew: Off` immediately, and transitions to **Actual Subscription Tier: `Free`** once the period-end `customer.subscription.deleted` webhook is processed.
   - **Internal Subscription Testing Continuity:** Confirm `immifin.free.test+prod@gmail.com` remains `Enabled` in `/admin/subscription-test-accounts` and continues switching freely between `Free`, `Pro`, and `Power` in `/account/subscription-testing` with `Actual Subscription Tier = Free` and zero Stripe transactions.

---

## 9. Rollback Procedure

- **Immediate operational rollback (no deploy required):** In PROD **Admin Dashboard → Subscription Test Accounts**, click **Disable** or **Revoke** on `immifin.free.test+prod@gmail.com` (confirmed via in-app modal). Effective entitlements immediately revert to the actual billing-managed subscription and normal Stripe behavior is restored.
- **Application rollback:** Roll back the Cloudflare Worker to the previous known-good production version (`a91705ee-8e86-4f48-97a3-b280b62ab52c` / commit `ba783ad`, or `34bec3c8-6fa1-4ca9-8ef1-ed99f973a21e` / commit `8181cdb`). Because migration `038` is strictly additive and does not alter existing tables, prior Worker versions continue operating normally with zero data loss.

---

## 10. Formal Workstream Closure & Remaining Operational Verification (`SUB-01-007`)

**Status: DEVELOPMENT COMPLETE — PRODUCTION ACCEPTED (`2026-12-14`).**

- **Production Baseline:** `origin/main` `e6e3df9` · Cloudflare Worker `b32e5e7d-e63b-450c-8297-bc9986cb99f4` (`100%`) · Supabase PROD `pmkxbxrejvybagqcysdv` migration `038` active · DEV & PROD Stripe `/api/webhooks/stripe` endpoints configured with all `5` events including `invoice.paid`.
- **Founder Production Acceptance (`immifin.free.test+prod@gmail.com`):** Verified reauthorization, `Power → Free → Pro → Power` switching with unchanged actual `Power` subscription, scheduled Stripe cancellation for `2026-12-24` with no next invoice, unchanged Stripe payment history (`4` transactions, `0` additional charges), `customer.subscription.updated` completion on first attempt, Supabase PROD sync, and `SUB-01-006A` billing period synchronization.
- **As-Built Behavioral & Evidence Notes:**
  - **`canceled_at` timestamp:** In scheduled cancellations (`cancel_at_period_end = true`), Stripe populates `canceled_at` with the cancellation *request* timestamp. Code evidence (`isTerminalCanceledSubscription` / `resolvePlanForStripeBillingSync` / `getEffectivePlan` in `lib/account/plan.ts`, and `liveStripeTerminalCanceled` in `app/api/account/subscription/route.ts`) confirms paid access terminates strictly on `stripe_status === "canceled"` / `status === "canceled"` — never on `canceled_at` alone.
  - **PROD saved scenarios baseline:** Production saved-scenario count on `immifin.free.test+prod@gmail.com` was `0`; non-destructive scenario retention was verified in DEV (`5` retained scenarios on `immifin.free.test@gmail.com`) and cannot be independently established in PROD without a prior non-zero baseline.
  - **`invoice.paid` live delivery:** Handler passed automated pipeline validation (`32/32 PASS`) and both DEV & PROD endpoints now listen for `invoice.paid`; live renewal-event delivery remains unverified until an actual paid renewal executes.
- **Outstanding Operational Lifecycle Verification (Not a Development Blocker):**
  - **Scheduled Window:** **December 24, 2026, after 9:47:27 AM Houston time (`America/Chicago`)**.
  - **Verify:** (1) Stripe subscription automatically transitions to `canceled`; (2) `customer.subscription.deleted` webhook processes cleanly; (3) actual subscription tier transitions to `Free`; (4) Internal Subscription Testing remains `Enabled`; (5) `Free`, `Pro`, and `Power` switching continues with zero billing transactions; (6) no additional recurring charge occurs.
