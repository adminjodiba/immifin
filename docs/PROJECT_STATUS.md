# Immifin — Project Status

**Last updated:** 2026-07-20  
**Version:** v0.4.2 + Notification Platform v1.0 on production; Sprint 7 commercial + UX polish in repo  
**Latest production commit:** `6f1df7e` — Notification Platform v1.0  
**Development workflow:** v2.1 (see [ENGINEERING_PLAYBOOK.md](./ENGINEERING_PLAYBOOK.md))

> **Authoritative status:** [CURRENT_PROJECT_STATE.md](./CURRENT_PROJECT_STATE.md) supersedes this document for current production state.  
> **Sprint 5 sign-off:** [SPRINT_5_SIGNOFF.md](./SPRINT_5_SIGNOFF.md)  
> **Sprint 6 handoff:** [SPRINT_6_HANDOFF.md](./SPRINT_6_HANDOFF.md) — planned vs completed  
> **Sprint 7 handoff:** [SPRINT_7_HANDOFF.md](./SPRINT_7_HANDOFF.md) — **Stripe Subscription Platform (current)** — includes shared My Immifin menu, guest login modal over Home, menu-sweep label fix  
> **Notification Platform v1.0:** [NOTIFICATION_PLATFORM_SIGNOFF.md](./NOTIFICATION_PLATFORM_SIGNOFF.md) — **Production Validated**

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
| 🔄 Finance Calculator #1 & 2026 Tax Engine (Consolidated locally) | Consolidated into `C:\Projects\immifin` on `feature/finance-calculator-1-tax-engine-2026` (2026-11-29). Completed locally & DEV-validated (2026-12-01/02): amended `IMMIFIN-GUARD` scoped host execution + `AGENTS.md` v2.2 Autonomous Execution Standard (`b22dc11`) + incremental commits (`327045b`–`d54a0de`); Founder browser acceptance PASS for Finance disclaimer display/acceptance/persistence and DEV Pro entitlement restoration under `npm run dev`; `FIN-01-ARCH-001` (`CanonicalTaxRuleset` v2 full Admin/DB/runtime lifecycle, all 51/51 externalized annual state parameter packets + reusable `annualStateTaxEvaluator.ts` behind double fail-closed authorization gate with `0/51` runtime activation, fail-closed saved-scenario ruleset binding); **Saved Scenarios, Quota Management & Active Save Workflow CLOSED (Founder UI + DEV DB accepted 2026-12-02)** — **"Tax Rules Have Been Updated"** 3-option modal (`Recalculate & Save`), **"Save Updated Scenario"** modal, server-authoritative `PUT` replacement, server-level Free (`0`)/Pro (`5`)/Power (`20`) quotas (`5a51578`) sorted by `COALESCE(updated_at, created_at) DESC, id DESC`, downgrade retention & disclaimer, `LAST UPDATE DATE` display (`2cfc396`), active-scenario tracking on create/load/update (`d54a0de`), live DEV transactional E2E (`DEV_QUOTA_E2E_ALL_PASS`), targeted tests (`55/55`, `36/36` PASS), and Founder UI acceptance PASS (current DEV state: Pro active, `5` retained scenarios with `Baseline 2026` updated to `2026.2` rev `2` during Founder testing and rev `1` archived; `0` disposable rows); DEV migrations `029`, `030`, and `031` applied in `vnhnagsuhisymougtoxs` (`29` DEV-applied: `001–021, 024–031`; `022–023` untouched); `FIN-01-TAX-014` (`50/51` `RESEARCHED`; `WI`/`SC` blockers preserved). **Next pending Calculator #1 tasks:** Admin Tax Rules Management V2 upload/validation/preview acceptance (`/admin/tax-rules`), then `FIN-01-TAX-014` (`WI`/`SC` resolution + 51-jurisdiction reviewer attestation) and pre-production release gates. Not pushed, not deployed, PROD DB untouched. |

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
| [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md) | Deployment guide |
