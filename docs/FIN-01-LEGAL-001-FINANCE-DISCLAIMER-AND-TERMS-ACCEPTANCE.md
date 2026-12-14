# FIN-01-LEGAL-001 — Mandatory Finance Disclaimer & Terms of Use Acceptance

> **Retirement & Supersession Notice (`IMMIFIN-LEGAL-002` / `FIN-ARCH-002`, 2026-12-13):** The separate Finance pop-up disclaimer modal (`FinanceDisclaimerGate`) described below has been **retired** (`POST /api/finance/legal/disclaimer` returns HTTP `410`). Authenticated legal acceptance is now enforced by **Universal Disclaimer `V1.2`** (migration `034`), and Finance disclosures render permanently via `FinanceDisclosuresSection` + shared `TermsOfUseModal`. Historical `finance_legal_acceptances` records (`030`) remain preserved read-only. See [UNIVERSAL_DISCLAIMER_DESIGN.md](./UNIVERSAL_DISCLAIMER_DESIGN.md) and [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md).

**Task ID:** `FIN-01-LEGAL-001`  
**Date:** 2026-12-01  
**Status:** Approved for DEV Implementation (`FINANCE_DISCLAIMER_RELEASE_GATE === "APPROVED_FOR_DEV_IMPLEMENTATION"`, `isFinanceDisclaimerActive() === true`, Canonical SHA-256 `df7388c5ea0f5a483764efa234fa3f11f31ddd688404fbbebb7a2d37eff79e96` Preserved); Migration `030` Applied & Validated in DEV (`vnhnagsuhisymougtoxs`); **Public Production Release & PROD Migration Remain Separately Gated**  
**Repository / Branch:** `C:\Projects\immifin` on `feature/finance-calculator-1-tax-engine-2026`  
**Related Governance:** `docs/PROJECT_STATUS.md`, `AGENTS.md` §§6, 9, 12, 16, `app/terms/page.tsx`

---

## 1. Objective & Approved Scope

IMMIFIN's Finance module provides tax, payroll, and take-home-pay estimation tools that carry higher legal and user-expectation sensitivity than general immigration timeline estimators. Per `docs/PROJECT_STATUS.md` (`FIN-01-LEGAL-001`), before production release of Finance Calculator #1 with nationwide state-income-tax estimation:

1. On initial entry into Finance surfaces (both Public and Authenticated), users must be presented with a **version-controlled Finance Disclaimer & Terms of Use acceptance**.
2. Acceptance must bind to both the **document version** (`FINANCE_DISCLAIMER_VERSION`) and the **cryptographic SHA-256 hash** of the canonical disclaimer text so any material legal update automatically requires fresh acceptance.
3. Implementation must preserve:
   - Calculator #1's approved IMMIFIN Design System 2.0 layout (no redesign),
   - Public SEO crawlability on `/calculators/take-home-pay-savings`,
   - Lightweight Clerk-auth-only `middleware.ts` (zero Supabase queries in middleware),
   - `IMMIFIN_WRITE_FREEZE=true` operational safety, and
   - All Finance truthfulness safeguards (`AGENTS.md` §16: estimated annual tax liability vs paycheck withholding, unavailable tax components never displayed as `$0`, partial-estimate disclosures preserved).

---

## 2. Canonical Versioned Legal Contract (`lib/finance/legal/financeDisclaimer.ts`)

> **Founder / Legal Review Gate:** The v1.0.0 text encoded in `lib/finance/legal/financeDisclaimer.ts` is **Draft v1.0.0 pending final Founder/legal wording sign-off**. Any text revision before release requires updating `FINANCE_DISCLAIMER_DOCUMENT` and its pinned `FINANCE_DISCLAIMER_CANONICAL_SHA256` (and bumping `FINANCE_DISCLAIMER_VERSION` for post-launch revisions).

### Required Substantive Disclosures (Revised Draft `finance-disclaimer-v1.0.0`, SHA-256 `df7388c5ea0f5a483764efa234fa3f11f31ddd688404fbbebb7a2d37eff79e96`)
1. **Informational & Educational Planning Only — Scope Across All Nine Finance Tools:** Covers all nine approved Finance V1 tools (Take-Home Pay & Savings Calculator, State & Local Tax Calculator, Salary & Location Comparison, Home Affordability Calculator, Mortgage Calculator, Rent vs. Buy Calculator, Cost of Living Comparison, Savings Goal Calculator, and Net Worth Tracker). Outputs are automated, simplified estimates for general informational and educational planning only; they do not constitute tax, legal, accounting, payroll, mortgage, lending, real-estate, investment, or financial advice and create no CPA, attorney, advisor, broker, or fiduciary relationship.
2. **Estimation Inaccuracies, Omissions, Outdated Information & No Guarantee:** Explicitly discloses that models, assumptions, and reference tax, housing, cost-of-living, or financial data may contain estimation inaccuracies, material omissions, or outdated information as statutes, tax rules, interest rates, local ordinances, and market conditions change. IMMIFIN makes no representation, warranty, or guarantee of accuracy, completeness, currency, reliability, or suitability for individual circumstances or any particular purpose.
3. **Estimated Annual Tax Liability vs. Withholding & Partial Coverage:** Tax-related results model simplified annual tax estimates under stated assumptions (such as full-year resident W-2 employment) rather than employer payroll withholding, exact paycheck amounts, or tax-return preparation. Unavailable state/local taxes, credits, deductions, phaseouts, or payroll programs are explicitly marked unavailable, never substituted with `$0`, and excluded from partial totals.
4. **Broader Financial Decisions, Independent Verification & Terms of Use:** Users must not rely solely on IMMIFIN Finance estimates for broader financial decisions (job/relocation offers, tax planning or filing, home purchases, mortgage/refinancing commitments, rent-vs-buy choices, household budgeting, savings plans, or net-worth management) and remain solely responsible for independent verification with official authorities, lenders, or qualified professionals. Continuing also confirms agreement to IMMIFIN's [Terms of Use](/terms).

> **Runtime Activation Gate (DEV Active / Production Separately Gated — 2026-12-01):** Founder approved the revised four-clause wording and preserved canonical SHA-256 (`df7388c5ea0f5a483764efa234fa3f11f31ddd688404fbbebb7a2d37eff79e96`) for DEV implementation (`FINANCE_DISCLAIMER_RELEASE_GATE = "APPROVED_FOR_DEV_IMPLEMENTATION"`, `isFinanceDisclaimerActive() === true`). Public production release remains separately gated (`FINANCE_DISCLAIMER_RELEASE_GATE !== "APPROVED_FOR_PUBLIC_PRODUCTION"`). `/api/finance/legal/disclaimer(.*)` is allowed through Clerk middleware so unauthenticated API calls reach `requireUser()` and return JSON `401`; `/finance` and `/finance/take-home-pay-savings` remain protected in middleware. Every Finance route (`/calculators/take-home-pay-savings`, `/finance`, `/finance/take-home-pay-savings`) mounts `FinanceDisclaimerGate` directly, covering direct URLs, navigation menus, and Favorites entries. Migration `030` (`030_finance_legal_acceptances`) was applied and verified in DEV (`vnhnagsuhisymougtoxs`) on 2026-12-01 (persistence, idempotency, immutable UPDATE rejection, version-based reacceptance, user isolation, RLS enabled, `service_role`-only execution).

---

## 3. Dual-Surface Entry & Persistence Architecture (Implementation Blueprint)

| Surface | Routes | Persistence Mechanism | SEO & Middleware Guarantees | Write-Freeze (`IMMIFIN_WRITE_FREEZE=true`) Behavior |
| --- | --- | --- | --- | --- |
| **Public Finance Calculator** | `/calculators/take-home-pay-savings` | Versioned browser `localStorage` key (`immifin:finance-disclaimer-acceptance:v1`) storing `{ version, contentSha256, acceptedAtIso }` | Page SSR HTML renders full crawlable calculator content and metadata; non-blocking client acknowledgment overlay/gate triggers on initial interaction or first client visit without redirecting bots or calling Supabase. | Unaffected (client-local storage only; zero DB writes). |
| **Authenticated Finance Workspace** | `/finance`, `/finance/take-home-pay-savings`, future `/finance/*` | Server-authoritative append-only Supabase table `public.finance_legal_acceptances` linked to `profiles.id` | Checked strictly inside authenticated Finance Server Components and Finance API handlers — **never** inside `middleware.ts`. | Read-only check succeeds; if user has not yet accepted while `IMMIFIN_WRITE_FREEZE=true`, return explicit `503` / read-only maintenance state (`write_freeze_active`) instead of bypassing acceptance or attempting a DB write. |

### Proposed Database Schema (Blueprint Only — NOT Created or Applied Without Separate Migration Authorization)

```sql
-- Proposed future migration (requires explicit DEV & PROD migration authorization):
CREATE TABLE public.finance_legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  disclaimer_version text NOT NULL,
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  terms_path text NOT NULL DEFAULT '/terms',
  surface text NOT NULL CHECK (surface IN ('public_calculator', 'authenticated_finance')),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, disclaimer_version, content_sha256)
);
```

- Append-only audit model: users never overwrite prior version acceptances; bumping `FINANCE_DISCLAIMER_VERSION` or modifying clause text (changing `content_sha256`) automatically invalidates prior acceptance checks via `isFinanceDisclaimerAcceptanceCurrent()`.
- RLS enabled (`profile_id` scoped); server routes write via existing server-only service pattern (`getSupabaseAdminClient()` after Clerk + profile verification) and respect `IMMIFIN_WRITE_FREEZE`.

---

## 4. Delivered in This Checkpoint vs. Deferred Pre-Release Gates

### Delivered & Verified Locally
- This architecture and legal-acceptance specification (`docs/FIN-01-LEGAL-001-FINANCE-DISCLAIMER-AND-TERMS-ACCEPTANCE.md`).
- Pure, runtime-portable domain module `lib/finance/legal/financeDisclaimer.ts` (client-, Edge/Workers-, and server-safe; zero `node:crypto` client dependency) providing:
  - `FINANCE_DISCLAIMER_VERSION`, `FINANCE_DISCLAIMER_EFFECTIVE_DATE`, `FINANCE_DISCLAIMER_STORAGE_KEY`,
  - `FINANCE_DISCLAIMER_DOCUMENT` & pinned `FINANCE_DISCLAIMER_CANONICAL_SHA256`,
  - `serializeCanonicalFinanceDisclaimer()`, `computeFinanceDisclaimerSha256()`,
  - `isFinanceDisclaimerAcceptanceCurrent()`, `resolveFinanceDisclaimerGateState()`.
- Unit tests in `lib/finance/legal/financeDisclaimer.test.ts` verifying deterministic SHA-256 parity (`Web Crypto` vs `node:crypto`), version/hash drift invalidation, visitor vs authenticated member gate resolution, and `IMMIFIN_WRITE_FREEZE` fail-closed handling.

### Deferred Pending Explicit Founder Authorization
1. **Founder / Legal Wording Approval:** Final sign-off on `FINANCE_DISCLAIMER_DOCUMENT` wording.
2. **Migration Authorization (DEV & PROD separately):** Creating and applying the `finance_legal_acceptances` Supabase migration.
3. **UI Component & API Wiring:** Adding the lightweight client acknowledgment modal/gate on `/calculators/take-home-pay-savings` and server-verified acceptance gate on `/finance/*` (preserving Calculator #1 layout with zero redesign).
