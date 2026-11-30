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