# IMMIFIN Admin Dashboard

| Field | Value |
|-------|-------|
| **Last updated** | 2026-12-15 (`IMM-ADMIN-001` CLOSED — `DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED` on `0f5f048` / Worker `#213`; DS2 is the sole canonical Admin interface) |
| **Canonical landing route** | `/admin/overview` (`ADMIN_DASHBOARD_OVERVIEW_PATH`) |
| **Compatibility redirect** | `/admin` — authenticated server-side redirect (`requireAdminPage()`) → `/admin/overview` (preserves bookmarks & direct URLs) |
| **DS2 Data Refresh Center** | `/admin/data-refresh` — shared `AdminDataRefreshCenter` |
| **DS2 Tax Rules Management** | `/admin/tax-rules` — annual tax rulesets & verification history |
| **DS2 Subscription Test Accounts** | `/admin/subscription-test-accounts` — internal production subscription testing authorization |
| **User Feedback Review** | `/admin/feedback` — live moderation (Public Review, Private Review, Feedback Pool) |
| **DS2 Notifications** | `/admin/notifications` — canonical DS2 Notification Control Center (includes collapsible 6-category Excluded Recipients Breakdown, centered individual/bulk confirmation modal, delivery details, and guarded retry) |
| **Sprint / Tasks** | Sprint 5 (MVP) through Sprint 7A, `SUB-01-001`, `IMM-VB-TEST-001`, `IMM-VB-UI-001`, `IMM-ADMIN-001` |

---

## Purpose

Internal admin workspace for the solo founder / `profiles.role = admin` users. MVP focuses on **dataset freshness visibility**, refresh instructions, and **Data Refresh** force-sync for Visa Stamping + Visa Bulletin sheets.

Page chrome: top-right **Close** (returns home) — no “Back to Home” link.

---

## Access control

| Layer | Behavior |
|-------|----------|
| **Role** | Supabase `profiles.role = 'admin'` (not a subscription tier) |
| **Bootstrap** | Manual SQL — `set_profile_role()` after first Clerk signup ([auth/PHASE1.md](./auth/PHASE1.md)) |
| **Middleware** | Clerk sign-in required (`/admin` removed from public routes) |
| **Page** | `requireAdmin()` in `app/admin/page.tsx` — non-admin → redirect `/` |
| **Navigation** | **My Immifin → Admin Dashboard** (expandable) — visible only when `/api/account/me` returns `role: admin` (`useIsAdminRole`) |
| **API routes** | Existing `/api/admin/*` routes use `requireAdmin()` |

---

## MVP features (shipped)

### Data Refresh Center

| File | Role |
|------|------|
| `app/admin/page.tsx` | Authenticated compatibility redirect (`requireAdminPage(ADMIN_DASHBOARD_OVERVIEW_PATH)` → `/admin/overview`) |
| `app/admin/[section]/page.tsx` | Canonical DS2 Admin Dashboard router (`/admin/overview`, `/admin/data-refresh`, `/admin/notifications`, `/admin/feedback`, `/admin/tax-rules`, `/admin/subscription-test-accounts`, etc.) |
| `components/admin/AdminDataRefreshCenter.tsx` | Shared Data Refresh Center presentation |
| `lib/data/dataFreshness.ts` | Dataset catalog, status logic, refresh hints |

Tracked datasets:

1. Occupation (SOC/O*NET)
2. DOL prevailing wage
3. H-1B lottery odds assumptions
4. Visa stamping wait times — monthly State Department refresh steps + **Data Refresh** button (`/api/admin/refresh-visa-stamping`)
5. Visa Bulletin — monthly sheet update steps + **Data Refresh** button (`/api/admin/refresh-visa-bulletin`)

Each card shows version, last updated, next recommended refresh, urgency, **How to refresh** summary, and collapsible step list.

**Visa stamping wait times** and **Visa Bulletin** include an on-card **Data Refresh** button that force-refreshes the Google Sheets cache after the sheet tabs are updated. Archive month remains a separate admin action and is **not** triggered by Data Refresh.

Status bands: **Current**, **Due soon** (≤30 days), **Overdue**.

### Notifications (DS2 Admin Console)

`/admin/notifications` is the operational monthly notification workspace. Campaign state is data-driven from the current Visa Bulletin and the existing summary API — no month is hardcoded. Campaign details stay visible. For an unsent bulletin the administrator works on this page: **Review Audience → Generate Update → Preview → Confirm & Send**. Generate/preview reuse `POST /api/admin/notifications/send-monthly-immigration-update` (`action: preview`). Step 3 shows **Preview Summary** plus **Actual Email Preview** — the production Monthly Immigration Update mapper and template, rendered read-only (sandboxed iframe). Preview does not send email, write campaigns, or write audit logs. Confirm & Send reuses `AdminMonthlyUpdateConfirmModal` and `POST /api/admin/notifications/monthly-immigration-updates/send`. After a successful send, or when the current bulletin is already sent, the UI shows the completed state and does not offer a duplicate bulk send. There is no second Control Center and no navigation to legacy `/admin` for this workflow. Production deployed and verified. Release commit `2e229f215c25c86104578768662d5f4f3788e58d`.

| File | Role |
|------|------|
| `app/admin/[section]/page.tsx` | DS2 Admin Dashboard submenu router (`/admin/notifications`) |
| `components/admin/AdminDashboardNotificationsPane.tsx` | Approved DS2 page chrome |
| `components/admin/AdminNotifyUserGroup.tsx` | Canonical DS2 bulk workflow using existing summary/preview/send/delivery-details/retry APIs, displaying separate **Actual Pro**, **Actual Power**, **Internal Test**, **Total Eligible**, and **Excluded** counts plus collapsible 6-category Excluded Recipients Breakdown |
| `components/admin/AdminNotifyIndividualUser.tsx` | Canonical DS2 individual lookup/preview/send using existing single-user API and shared centered `AdminMonthlyUpdateConfirmModal` |
| `components/admin/AdminMonthlyUpdateControlCenter.tsx` | **Legacy (retained, no longer rendered on `/admin`; eligible for future cleanup after production acceptance)** |
| `components/admin/AdminSendMonthlyImmigrationUpdateForm.tsx` | **Legacy (retained, no longer rendered on `/admin`; eligible for future cleanup after production acceptance)** |

Development-only `AdminNotificationTestForm` and `AdminMonthlyImmigrationReportPreview` (and existing DEV testing APIs such as `/api/admin/notifications/test-email`) are **retained in source as legacy/DEV-only artifacts** and are **not** exposed on DS2 routes. Obsolete transitional navigation (`"Go to current admin tools"` link in `AdminDashboardOverviewMock.tsx`) has been removed, and Admin start-page personalization (`lib/account/startPage.ts`) resolves directly to `/admin/overview`.

**Production follow-up (not in this task):** `/admin/notifications` “Bulletin Refreshed” still uses the latest `admin_audit_log` row with `action = force_sync_visa_bulletin` when present. That is a global last-manual-refresh timestamp, not a publication/refresh time associated with the current bulletin month. Do not change Data Refresh architecture or scheduled-sync behavior until a separate task after the Notifications workflow is validated.

### Future Maintenance (placeholder list)

Planned on-page — not implemented in MVP:

- Email reminder notifications
- DOL wage import button
- Lottery assumptions editor
- Visa Bulletin refresh logs

**Daily scheduled Google Sheet refresh** is implemented on `release/s7a-go-live` (custom Worker, 12:01 AM America/Chicago, DST-safe 05:01/06:01 UTC crons, secret-protected `/api/internal/daily-sheet-sync`). It is **not Production-live** until the next deploy. See [CURRENT_PROJECT_STATE.md](./CURRENT_PROJECT_STATE.md).

---

## Admin subscription testing

Admins can switch **Free / Pro / Power** without Stripe even when `NEXT_PUBLIC_DEV_SUBSCRIPTION_MODE` is unset:

| File | Role |
|------|------|
| `lib/subscription/devSubscriptionAccess.ts` | `canUseDevSubscriptionTools(userId)` — dedicated local test user only |
| `lib/hooks/useCanUseDevSubscriptionTools.ts` | Client UI gate |
| `app/api/account/subscription/route.ts` | PATCH allowed for admin or dev mode |

**UI:** Manage Profile → Subscription, `/pricing`, `/account` Development Subscription panel.

Admins use **persisted Supabase plan** (not the floating DevTierSwitcher localStorage override).

---

## Parked for Sprint 6 (S6-ADM-001)

See [SPRINT_6_HANDOFF.md](./SPRINT_6_HANDOFF.md):

- **Force Sync** visa bulletin — **partially shipped** as Admin **Data Refresh** (`POST /api/admin/refresh-visa-bulletin`); richer status panel / archive UI still pending
- **Manual archive month** UI for history sheet
- `admin_audit_log` entries for sync/archive actions

---

## Related documentation

| Document | Role |
|----------|------|
| [SPRINT_5_SIGNOFF.md](./SPRINT_5_SIGNOFF.md) | Sprint 5 complete |
| [SPRINT_5_HANDOFF.md](./SPRINT_5_HANDOFF.md) | Sprint 5 admin MVP deliverable |
| [SPRINT_6_HANDOFF.md](./SPRINT_6_HANDOFF.md) | Force sync + archive + Resend email specification |
| [auth/PHASE1.md](./auth/PHASE1.md) | Admin role bootstrap |
| [CALCULATORS.md](./CALCULATORS.md) | Calculator datasets monitored in refresh center |
