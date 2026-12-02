# FIN-01-007 — Take-Home Pay & Savings Saved Scenarios

| Field | Value |
|---|---|
| Status | Approved product design; FIN-01-007B persistence corrections prepared for migration review |
| Date | 2026-11-01 |
| Scope | Saved Scenarios for Finance Calculator #1 only |
| Excludes | Power AI Insights, What-if AI, Personalized Suggestions, AI drawer, and AI endpoints |

## Locked entitlement and behavior rules

| User surface | Saved scenarios |
|---|---:|
| Visitor | Not available |
| Free | Not available |
| Pro | Maximum 5 per user per calculator |
| Power | Maximum 20 per user per calculator |

Limits are server-authoritative. Client tier state never grants access. A scenario belongs to exactly one profile and calculator. Names are unique per profile and calculator after trimming surrounding whitespace, collapsing internal whitespace for display, and case-insensitive normalization. The same normalized name is allowed for another calculator or another user.

Saved scenarios are ordered by immutable original `created_at` descending (newest first); renaming never changes that order. The lifecycle is Save New Scenario, name, list, load, rename, and confirmed delete. Dates are displayed from `created_at`.

## Persistence and deterministic calculation contract

`calculator_saved_scenarios` stores only validated calculator inputs and calculation provenance (`schemaVersion`, Finance engine version, ruleset ID/version). It never stores outputs as authoritative values. Every save validates inputs through the approved deterministic Take-Home Pay engine. Every load validates the stored input again and applies it to the calculator; the client recalculates with the current approved deterministic engine.

## Reviewed schema, concurrency, and security model

Prepared migration: `supabase/migrations/20261101090000_024_calculator_saved_scenarios.sql`.

- `profile_id` references `profiles(id)` with cascade deletion.
- `calculator_key` partitions calculator data.
- `name` is canonicalized by PostgreSQL on insert and rename: surrounding ASCII whitespace (space, tab, CR, LF, form feed, vertical tab) is trimmed and repeated internal instances are collapsed to one space while retaining the readable casing supplied by the user. Application validation uses the identical expression, but PostgreSQL remains authoritative.
- `normalized_name` is a PostgreSQL generated stored column derived from `name`. It uses the same canonical whitespace form and lowercase comparison key; it is not independently writable by the application or browser.
- `(profile_id, calculator_key, normalized_name)` is unique, so create and rename reject case-insensitive or whitespace-normalized duplicates with a clear `409` duplicate-name response.
- `(profile_id, calculator_key, created_at desc, id desc)` indexes list ordering.
- `created_at` is protected by a database trigger and cannot change after insert. The normal `updated_at` trigger remains active, so rename/update timestamps continue to function without changing the list order.
- RLS is enabled with no direct client policies, matching the existing server/service-role data-access model.
- Application routes call `requireUser()` through `requireCapability("accessFinanceTakeHomePayScenarioPlanning")`, resolve the existing Dev-aware entitlement, and derive the profile ID from the authenticated Clerk session. Every read/update/delete includes that profile ID and calculator key in its filter.
- The route resolves the authoritative Pro/Power entitlement and supplies only the corresponding server-derived limit (Pro `5`, Power `20`) to `create_calculator_saved_scenario`. The browser supplies neither a tier nor a quota.
- `create_calculator_saved_scenario` takes a transaction-scoped PostgreSQL advisory lock keyed by `(profile_id, calculator_key)`, then counts and inserts in the same RPC transaction. Concurrent saves with different names for the same profile/calculator therefore cannot exceed the applicable quota.
- RPC execution is revoked from `PUBLIC`, `anon`, and `authenticated`, and granted only to `service_role`. No new client-facing RLS policy or subscription/entitlement mutation is introduced.

## Approved layout behavior

For Pro, the right column contains **Your Saved Scenarios** with **Go Further with Power** anchored beneath it. For Power, the bottom card says **Ask IMMIFIN AI** but contains no AI action, drawer, endpoint, or generated insight. The scenario card fills the available height above the bottom card. Its heading and Save New Scenario action remain visible; the list scrolls internally rather than expanding the card or moving the footer/bottom card. Mobile applies a bounded list height with internal scrolling. Empty state is intentional and actionable.

## Approval boundary

The migration file is prepared for review only. It must not be executed against any database without separate Product Owner approval.

### Remaining integration approval and test boundary

The FIN-01-007B source and migration contracts include focused tests for the Pro fifth/sixth and Power twentieth/twenty-first atomic boundaries, name normalization/rename uniqueness, immutable creation time, and RPC privilege grants. Those source-level tests do **not** substitute for real PostgreSQL integration tests. The following remain pending until the Product Owner approves and the migration is applied in an approved non-production environment:

1. Run simultaneous service-role RPC calls with four existing Pro scenarios and verify exactly one of two saves succeeds.
2. Run simultaneous service-role RPC calls with nineteen existing Power scenarios and verify exactly one of two saves succeeds.
3. Verify database rejection for case-only and whitespace-only create/rename duplicates.
4. Verify direct `created_at` mutation fails while a normal rename updates `updated_at` only.
5. Verify the RPC is denied for `anon`, `authenticated`, and `PUBLIC`, and succeeds only through the trusted service-role server client.

Power AI remains deferred and no AI action, endpoint, or persistence is part of this work.

---

## 2026-12-02 Approved Amendment — Saved-Scenario Quota Simplification, `LAST UPDATE DATE` & Active Save Workflow (**CLOSED — Founder UI & DEV Accepted**)

Supersedes the original 2026-11-01 `created_at`-only list ordering and date display rules above while preserving immutable `created_at`, unique normalized names, deterministic server-side recomputation, and advisory-lock concurrency protection.

### Approved Checkpoints (`feature/finance-calculator-1-tax-engine-2026`)
- **`b22dc11`:** Recorded Founder-approved permanent Autonomous Execution Standard in `AGENTS.md` v2.2 (Section 20).
- **`5a51578`:** Server-level plan quotas (**Free: `0`**, **Pro: `5`**, **Power: `20`**), deterministic `COALESCE(updated_at, created_at) DESC, id DESC` sorting, downgrade retention (no deletion or archiving), automatic restoration on upgrade, post-delete exposure of the next eligible retained scenario, total-retained Save New gating (`totalRetainedCount < limit`) backed by PostgreSQL `pg_advisory_xact_lock`, per-scenario accessible quota enforcement (`403` on hidden retained IDs across `GET`/`PUT`/`PATCH`/`DELETE`), and centralized downgrade disclaimers (`lib/subscription/dataRetention.ts`, Billing Center `PlanChangeConfirmationDialog.tsx`, and `DevelopmentSubscriptionPanel.tsx`).
- **`2cfc396`:** Replaced Saved Scenarios heading `Creation Date` with `Last Update Date` (`LAST UPDATE DATE`) and bound row date display to `getSavedScenarioActivityTimestamp(scenario)` (`COALESCE(updated_at, created_at)`).
- **`d54a0de`:** Fixed active-scenario lifecycle tracking (`ActiveScenarioBinding`) so newly created, direct-loaded (including Option 3 `Recalculate & Save`), updated (`PUT`), and saved-as-new scenarios remain active and open **Save Updated Scenario** (**Update Existing Scenario** or **Save as New Scenario**) on subsequent **Save** clicks, while **Rename** updates active metadata and **Delete** / **Reset all** clear active binding.

### Validation & Final DEV State (`immifin Dev` / `vnhnagsuhisymougtoxs`, Verified 2026-12-02)
- **Live DEV Transactional E2E (`Power → Pro → Free → Pro → Power`):** **PASS** (`DEV_QUOTA_E2E_ALL_PASS` self-rolling-back verification of retention, sorting, update-to-top, read-only Load timestamps, delete-exposes-next, and Save New blocking).
- **Automated Regression Suite:** **55/55 PASS** (quota/contract/version/comparison/dialog suites), **27/27 PASS** (`LAST UPDATE DATE`), **36/36 PASS** (active-scenario Save workflow); scoped ESLint **0 errors**; TypeScript (`tsc --noEmit --incremental false`) **0 errors**.
- **Founder Browser UI Acceptance (`http://localhost:3000`):** **PASS** — quota management, `LAST UPDATE DATE`, downgrade disclaimer, and Save workflow approved and closed.
- **Current Verified DEV Account State (`1f5f496e-bf28-41af-baba-3f0c44b514b0`):**
  - Subscription: **Pro** (`profiles.plan = 'pro'`, `subscriptions = { plan: 'pro', status: 'active' }`).
  - Retained scenarios: **`5` active** (`0` disposable `[DEV-TEST]` rows):
    1. **`Baseline 2026`** — **updated during Founder testing** (`id: 88c0ef6c-9cea-4206-99ba-6f865d6567bb`, preserved `logical_scenario_id: ec4a59c3-c2b7-4efc-83a3-aa80056a9699`, `revision_number: 2`, `ruleset_version: 2026.2`, `updated_at: 2026-12-02T19:10:29.861069Z`; original `2026.1` rev `1` archived as `4d024ef4-a396-4dc4-add9-4dc1ad30d673`).
    2. `Alaska` (`a746ca9c-...`, `2026.1`, rev `1`, unchanged).
    3. `California` (`4d4f3248-...`, `2026.1`, rev `1`, unchanged).
    4. `Naveda` (`338b0c23-...`, `2026.1`, rev `1`, unchanged).
    5. `samar samar samar samar samar samar sama` (`29f66e5b-...`, `2026.1`, rev `1`, unchanged).