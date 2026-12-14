# IMMIFIN Internal Production Subscription Testing Architecture

| Field | Value |
| --- | --- |
| **Document** | Canonical Subscription Testing Architecture & Operations Runbook |
| **Task ID** | `SUB-01-001` |
| **Workstream** | Subscription Management |
| **Status** | **DEV Migration `038` Applied & Validated (`vnhnagsuhisymougtoxs`) — Ready for Founder Localhost Acceptance; PROD Untouched** |
| **Date** | 2026-12-13 |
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

Prepared additive migration: `supabase/migrations/20261214090000_038_internal_subscription_testing.sql` (SHA-256 `41006c305f769f2f194f80a7fb9b6d857b7af138babc38f73836fff835486190`). **Applied & verified in Supabase DEV (`vnhnagsuhisymougtoxs`, version `20261214032622`, `36` total DEV migrations); NOT applied in Production (`pmkxbxrejvybagqcysdv`).**

- **Tables:**
  - `public.internal_subscription_test_accounts` — unique `profile_id` and `clerk_user_id`, constrained `authorization_status` (`enabled` \| `disabled` \| `revoked`) and `testing_tier` (`free` \| `pro` \| `power`).
  - `public.internal_subscription_test_audit_logs` — append-only ledger protected by `internal_subscription_test_audit_logs_append_only` trigger blocking `UPDATE`, `DELETE`, and `TRUNCATE`.
- **Fail-closed RLS & RPCs:** Direct table privileges are revoked from `public`, `anon`, `authenticated`, and `service_role`. All access flows exclusively through `SECURITY DEFINER` (`set search_path = ''`) RPCs granted only to `service_role`.
- **Write-freeze integration:** Both mutating RPCs (`admin_set_internal_subscription_test_authorization`, `tester_set_internal_subscription_testing_tier`) are registered in `MUTATING_SUPABASE_RPCS` (`lib/platform/writeFreeze.ts`).
- **Finance Saved Scenarios:** Existing Calculator #1 quotas (`Free: 0`, `Pro: 5`, `Power: 20`), deterministic ordering (`COALESCE(updated_at, created_at) DESC, id DESC`), downgrade retention (no deletion), and historical tax ruleset provenance remain untouched.

---

## 7. Production Activation Procedure (Execute Only After Founder Authorization)

1. **Pre-migration backup:** Capture a fresh manual logical backup of Supabase PROD (`pmkxbxrejvybagqcysdv`) before applying migration `038`.
2. **Apply migration `038` to Supabase PROD:** Execute `supabase/migrations/20261214090000_038_internal_subscription_testing.sql` via the approved migration workflow and verify both tables, RLS, trigger, and `5` RPCs exist with `0` rows.
3. **Deploy application code:** Merge the Founder-approved branch into `main` and push to `origin/main` to trigger Cloudflare Workers auto-deployment; verify active Worker version and unauthenticated smoke checks.
4. **Verify unauthorized baseline:** Confirm a normal user does not see `Subscription Testing` in My Immifin and receives HTTP `403` from `GET/PATCH /api/account/subscription-testing` and `GET /api/admin/subscription-test-accounts`.

---

## 8. Production Test Account Transition Procedure (Post-Deployment, Founder-Executed)

1. Sign in to Production as an authorized IMMIFIN Administrator and navigate to **Admin Dashboard → Subscription Test Accounts** (`/admin/subscription-test-accounts`).
2. Search for the dedicated production test account, verify its immutable Clerk user ID and actual billing tier (`Power`), and click **Authorize for Subscription Testing**.
3. Sign in as the dedicated production test account, verify **Subscription Testing** appears in My Immifin, and validate `Free`, `Pro`, and `Power` transitions across Immigration, Finance Calculator #1 (including saved scenario quotas), `/pricing`, and `/account/billing` (confirming billing isolation).
4. **Only after** validating internal subscription testing end-to-end in Production: if the Founder decides to stop the recurring `$19` Stripe subscription on that test account, temporarily **Disable** testing authorization (or cancel directly in the Stripe Dashboard so Stripe's webhook syncs the actual subscription to `Free` at period end), then re-enable testing authorization. Never delete payment history or Stripe customer records.

---

## 9. Rollback Procedure

- **Immediate operational rollback (no deploy required):** In **Admin Dashboard → Subscription Test Accounts**, click **Disable** or **Revoke** on the test account. Effective entitlements immediately revert to the actual billing-managed subscription and normal Stripe behavior is restored.
- **Application rollback:** Roll back the Cloudflare Worker to the previous known-good production version (`34bec3c8-6fa1-4ca9-8ef1-ed99f973a21e` / commit `8181cdb`). Because migration `038` is strictly additive and does not alter existing tables, the prior Worker version continues operating normally with zero data loss.
