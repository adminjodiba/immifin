# IMMIFIN Engineering Playbook

## 1. Document Information

| Field | Value |
|-------|-------|
| **Title** | IMMIFIN Engineering Playbook |
| **Purpose** | This document defines how software is planned, implemented, reviewed, tested, documented, and released for the Immifin platform. |
| **Last Updated** | 2026-11-28 |
| **Owner** | Technical Architecture (CTO) |

---


## ENG-STD-002 - Approved Governance Amendment

Effective: 2026-11-28
Status: Founder Approved
Canonical standard: Repository-root AGENTS.md v2.0

This amendment applies to all IMMIFIN AI coding agents,
including Antigravity Gemini and OpenAI Codex.

The Founder has approved:

1. Consolidated session initialization using AGENTS.md
   instead of repeated mandatory document loading.
2. Short incremental prompts for routine tasks instead
   of full metadata and master templates.
3. Risk-based testing, preserving mandatory integration,
   security, evidence and release validation.
4. Restart only the authorized development server when
   necessary.
5. Workspace-specific ports instead of hardcoded 3000.
6. Autonomous continuation within approved scope,
   stopping at mandatory approval gates.
7. AGENTS.md as the canonical permanent instruction
   source for all coding agents.

Load relevant workstream design and checkpoint context
at session initialization. Reuse retained context.
Reload essential instructions after context loss,
compaction, changes or agent handoff.

Detailed architecture, commercial, design, security,
documentation and release procedures remain binding
where applicable.

Where legacy workflow instructions conflict with this
amendment, ENG-STD-002 takes precedence only within
the expressly approved scope.

No other existing safeguards are waived.

---

## 2. Engineering Philosophy

Guiding principles for all Immifin engineering work:

- **Build for the long term.** Favor maintainable solutions over quick fixes that create future rework.
- **Simplicity over unnecessary complexity.** Solve the current problem with the smallest correct design.
- **Security by design.** Auth, secrets, and data access are considered at architecture time, not after deployment.
- **Documentation is part of the product.** Undocumented infrastructure and decisions are incomplete work.
- **Automate repetitive work.** Prefer scripts, CI/CD, and repeatable deploys over manual dashboard steps.
- **Production stability is more important than development speed.** A delayed release beats a broken `immifin.com`.

---

## 3. Team Roles & Responsibilities

| Role | Responsibilities |
|------|------------------|
| **Founder & CEO (Samar)** | Product vision; business priorities; sprint approval; final acceptance; production approval |
| **Technical Architect / CTO (ChatGPT)** | Architecture; sprint planning; technical reviews; security reviews; documentation reviews; release approval; risk management |
| **Senior Software Engineer (Cursor)** | Implement approved work; stay within approved scope; create migrations; refactor code; fix bugs; never exceed task boundaries |

---

## 4. Engineering Workflow

**Development Workflow v2.0** is the official process for all feature work (effective 2026-06-30). See [§8 Git & Development Workflow v2.0](#8-git--development-workflow-v20) for the full rule set.

```mermaid
flowchart TD

Idea

Inspect

Architecture

CursorImplementation["Cursor Implementation"]

LocalhostTest["Localhost Test"]

UserApproval["User Approval"]

BuildGate["npm run build"]

Documentation

MergeMain["Merge to main"]

Production

Idea --> Inspect
Inspect --> Architecture
Architecture --> CursorImplementation
CursorImplementation --> LocalhostTest
LocalhostTest --> UserApproval
UserApproval --> BuildGate
BuildGate --> Documentation
Documentation --> MergeMain
MergeMain --> Production
```

### Stage descriptions

| Stage | Purpose |
|-------|---------|
| **Idea** | Problem or feature is identified; scope and business value are clarified. |
| **Inspect** | Read relevant code, docs, and prior decisions **before** writing code. |
| **Architecture** | Technical approach, data model, security, and integration points are explained and agreed **before** implementation. |
| **Cursor Implementation** | Approved work is implemented on a **feature branch** within task boundaries. |
| **Localhost Test** | Verify behavior on `http://localhost:3000`; use `dev.immifin.com` when webhooks or auth callbacks are involved. |
| **User Approval** | Founder confirms localhost behavior meets acceptance criteria. |
| **Build gate** | `npm run build` must pass before merge or push to `main`. |
| **Documentation** | Status, decisions, and playbook updates when architecture or workflow changes. |
| **Merge to main** | Feature branch merged after gates pass; `main` triggers production deploy. |
| **Production** | Deployment to `immifin.com` via Cloudflare Workers (OpenNext); verify after deploy. |

---

## 5. Sprint Lifecycle

```
Sprint Planning
        ↓
Inspect & Architecture Review
        ↓
Feature Branch
        ↓
Implementation
        ↓
Localhost Testing
        ↓
User Approval
        ↓
npm run build
        ↓
Documentation Update
        ↓
Merge to main
        ↓
Production Deployment
```

| Phase | Purpose |
|-------|---------|
| **Sprint Planning** | Select backlog items, define scope, and secure sprint approval from the Founder. |
| **Inspect & Architecture Review** | Read existing code and docs; confirm design, migrations, APIs, and security **before** coding. |
| **Feature Branch** | Create a branch from `main` for all feature work; do not develop features directly on `main`. |
| **Implementation** | Build the approved features in Cursor; stay within scope. |
| **Localhost Testing** | Verify acceptance criteria on `http://localhost:3000`; verify tunnel + webhooks when auth/profile sync is in scope. |
| **User Approval** | Founder confirms localhost behavior before commit/merge. |
| **Build gate** | Run `npm run build`; fix failures before merge or push. |
| **Documentation Update** | Update project status, decisions, and architecture docs when applicable. |
| **Merge to main** | Merge the feature branch after all gates pass; obtain production approval when required. |
| **Production Deployment** | Cloudflare Builds: `npx @opennextjs/cloudflare build` then `npx wrangler deploy`; verify at `immifin.com`. |

---

## 6. Documentation Standards

Every sprint must update the following documents **when applicable**:

| Document | When to update |
|----------|----------------|
| [PROJECT_STATUS.md](./PROJECT_STATUS.md) | Every sprint — phase, completed work, next steps |
| [SPRINT_BACKLOG.md](./SPRINT_BACKLOG.md) | Every sprint — priorities and backlog state |
| [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md) | When architecture or conventions change |
| [PROJECT_DECISIONS.md](./PROJECT_DECISIONS.md) | When engineering or workflow decisions change |
| [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | When infrastructure, domains, or deployment changes |
| [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) | When local dev, tunnel, or webhook workflow changes |
| [CHANGELOG.md](./CHANGELOG.md) | Per-release change log |
| [RELEASE_NOTES_v0.4.1.md](./RELEASE_NOTES_v0.4.1.md) | v0.4.1 foundation milestone release notes |
| [BUSINESS_MODEL.md](./BUSINESS_MODEL.md) | Subscription tiers and capabilities — source of truth for feature gating |

**Documentation is part of the Definition of Done.** A task is not complete until the relevant docs reflect the change.

---

## 7. Architecture Review Process

Every significant feature requires the following sequence:

1. **Inspect** — Read relevant files, docs, and prior decisions before changing code.
2. **Problem definition** — What are we solving and for whom?
3. **Architecture review** — Explain how it fits the stack (Next.js, Clerk, Supabase, Cloudflare) **before** implementation.
4. **Implementation plan** — Files, migrations, APIs, and test plan.
5. **Implementation** — Code written only after steps 1–4 are approved; work happens on a **feature branch**.
6. **Localhost testing** — Verification on `http://localhost:3000` against acceptance criteria.
7. **User approval** — Founder confirms localhost behavior before commit/merge.
8. **Build gate** — `npm run build` passes before merge or push to `main`.
9. **Documentation** — Status, decisions, and architecture updates when applicable.
10. **Approval** — Technical Architect and Founder sign-off as required before merge to `main`.

**No major feature begins with code. Inspect and explain architecture first.**

### Cursor task standard (ENG-STD-001)

All Cursor stories inherit the master execution standard:

[ENGINEERING_FRAMEWORK/IMMIFIN_CURSOR_TASK_TEMPLATE.md](./ENGINEERING_FRAMEWORK/IMMIFIN_CURSOR_TASK_TEMPLATE.md)

Hierarchy: **Master template → specialized template → story prompt**. Story prompts must not weaken the master standard. Prefer Mode A (repository reference). Use Mode B (full copy) for high-risk or production-ops prompts.

Preserve pre-existing worktree changes. For runtime/code changes: stop IMMIFIN dev services before edits, restart for localhost validation, and verify the Cloudflare development tunnel when the story requires it. Do not silently waive a required `dev.immifin.com` gate. Do not misreport intentional process stops as crashes. **Product Owner review precedes commit/push** unless the story explicitly authorizes Git/release actions.

---

## 8. Git & Development Workflow v2.0

**Effective:** 2026-06-30  
**Replaces:** direct-to-`main` feature development (temporary practice during early stabilization).

### Official workflow

```
Feature branch (from main)
        ↓
Inspect → Architecture explanation
        ↓
Implementation
        ↓
Localhost test
        ↓
User approval
        ↓
npm run build
        ↓
Commit on feature branch
        ↓
Merge to main
        ↓
Production (auto-deploy from main)
```

Pushing to `main` still triggers production deployment on Cloudflare Workers (OpenNext via `npx @opennextjs/cloudflare build` + `npx wrangler deploy`). Feature work must reach `main` only through the gates below.

### Development Workflow v2.0 — rules

| # | Rule |
|---|------|
| 1 | **Use feature branches** for all new work (`feature/<short-description>` or equivalent). |
| 2 | **Do not work directly on `main`** for feature development. `main` is for merged, gated work only. |
| 3 | **Inspect before coding** — read relevant code, docs, and decisions before making changes. |
| 4 | **Explain architecture before implementation** — agree on approach before writing code. |
| 5 | **Test localhost before commit** — verify on `http://localhost:3000`. |
| 6 | **User approval required** after localhost verification and before merge/push to `main`. |
| 7 | **`npm run build` must pass** before merge or push to `main`. |
| 8 | **Never combine infrastructure and feature work** in the same branch or session when avoidable. |
| 9 | **Keep the repository clean** before ending a session (no stray uncommitted work without intent; resolve or stash deliberately). |
| 10 | **Update docs** when architecture or workflow changes (`PROJECT_STATUS.md`, `PROJECT_DECISIONS.md`, `ENGINEERING_PLAYBOOK.md`, etc.). |

### Step-by-step (release path)

1. Create a feature branch from `main`
2. Inspect existing code and docs
3. Explain architecture and get approval
4. Implement on the feature branch
5. Test on localhost (`npm run dev` or `npm run dev:local` when Clerk webhooks are needed)
6. Obtain user approval after localhost verification
7. Run `npm run build` and fix any failures
8. Commit on the feature branch with a descriptive message
9. Update applicable documentation
10. Merge to `main` (after approval)
11. Cloudflare automatically deploys
12. Verify production at `immifin.com`

Optional: test `dev.immifin.com` before merging when tunnel access is available (`npm run dev:local`).

See [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) for local dev and tunnel setup.

See [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md) and [DEPLOYMENT.md](./DEPLOYMENT.md).

### Emergency / hotfix exception

Critical production fixes may use a short-lived `hotfix/<description>` branch with the same localhost → approval → build gates. Do not skip user approval or `npm run build` unless the Founder explicitly approves an emergency exception and documents it in `PROJECT_DECISIONS.md`.

---

## 9. Release Gates

A release must satisfy **all gates** before merge to `main` and production deploy:

| Gate | Requirement |
|------|-------------|
| **1. Inspected & architecture explained** | Relevant code reviewed; approach agreed before implementation |
| **2. Architecture approved** | Design reviewed for stack fit, security, and scope |
| **3. Localhost tested** | Behavior verified on `http://localhost:3000` |
| **3b. Tunnel & webhooks verified** | When auth/webhook/profile code changed: `dev.immifin.com` healthy; Clerk webhook deliveries return **200** |
| **4. User approved** | Founder confirms localhost meets acceptance criteria |
| **5. Build passed** | `npm run build` succeeds with no errors |
| **6. Documentation updated** | Applicable docs reflect the change |
| **7. Production approved** | Founder grants production release approval when required |

See [DEVELOPER_SETUP.md § Release checklist](./DEVELOPER_SETUP.md#release-checklist) for the full pre-push smoke test list.

---

## 10. Engineering Rules

- **Use feature branches** for new work; do not develop features directly on `main`.
- **Inspect before coding**; explain architecture before implementation.
- **Never commit without localhost verification** and user approval when merging to `main`.
- **Never push or merge to `main` without a passing `npm run build`.**
- **Never combine infrastructure and feature work** in the same branch when avoidable.
- **Never commit immediately after coding** without review, testing, documentation, and release gates.
- **Never skip documentation.** Update applicable docs as part of Definition of Done.
- **Never commit secrets.** No `.env.local`, API keys, or credentials in git.
- **`IMMIFIN_WRITE_FREEZE` is a controlled Production write-freeze capability.** Normal state is **off / disabled**. It blocks application Supabase mutations and returns 503 on verified Clerk/Stripe webhooks so providers retry. Enable only during an explicitly approved maintenance or cutover window. Sequence: enable → deploy runtime config → prove freeze → maintain → verify Production → disable → prove writes resumed. Do not use casually. Do not store the Production value in git.
- **Never relink this repository's Supabase CLI to Production.** The working repo stays linked to Dev `vnhn...toxs`. Production work uses an explicit Production-targeted operator procedure (`--project-ref` / isolated workdir), never a casual `supabase link` to `pmkx...ysdv`.
- **Never apply Production migrations from a casual Dev-linked `db push`.** **DEV APPLY** = test/verify on `vnhn...toxs`. **PRODUCTION APPLY** = separately approved controlled operation targeting `pmkx...ysdv`. A local migration file is not authorization to apply it to Production. **021 is currently unapplied on both databases**; next eligible apply is Dev only.
- **Keep the repository clean** before ending a session.
- **Infrastructure changes require `SYSTEM_ARCHITECTURE.md` updates.**
- **Architectural decisions require `TECHNICAL_DECISIONS.md` and/or `PROJECT_DECISIONS.md` updates.**
- **Workflow changes require `ENGINEERING_PLAYBOOK.md` and/or `DEVELOPER_SETUP.md` updates.**
- **Sprint completion requires `PROJECT_STATUS.md` updates.**
- **Debugging infrastructure longer than 15 minutes** requires updating `SYSTEM_ARCHITECTURE.md` with findings before continuing.

### Mandatory Cloudflare tunnel workflow

When work involves **Clerk, authentication, webhooks, user lifecycle, profile synchronization, email OTP, contact onboarding**, or any story that requires **`https://dev.immifin.com`** (including SEO/sitemap localhost-via-tunnel checks), the developer **must** keep the development tunnel healthy. Procedure: [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) (daily workflow + **Development tunnel recovery**).

If Clerk webhooks or `https://dev.immifin.com` return **530 / 1033**, the named tunnel likely has **no active connector** — not an application, Clerk, Production, DNS, or cache defect. Validate localhost and the tunnel independently first. Do not change IMMIFIN application code or Production configuration because of this condition.

A Windows **Cloudflared** service status of **Running** is **not** tunnel-health evidence. The current explicit DNS + HTTP/2 manual start is a **development-environment workaround**; the Windows service persistence issue remains infrastructure cleanup.

#### Cursor: when a task requires the development tunnel

Whenever a Cursor task requires the Cloudflare development tunnel for localhost validation, Cursor **must**:

1. Check whether `https://dev.immifin.com` is healthy.
2. If the hostname is unavailable or returns **530**, use the documented known-good startup in [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) (**Development tunnel recovery**).
3. Stop the Windows **Cloudflared** service if it is occupying the connector (`Stop-Service Cloudflared` in Administrator PowerShell).
4. Ask the developer to supply/use the tunnel token **only on their machine**.
5. **Never** request that the token be pasted into Cursor/chat. **Never** print or echo the real token in a completion report.
6. Execute or instruct execution of the canonical command with **explicit Cloudflare DNS resolvers** and **HTTP/2**, using the placeholder `<CLOUDFLARE_TUNNEL_TOKEN>` in any written example.
7. Verify the development hostname returns the expected HTTP response (`curl.exe -I https://dev.immifin.com` → **200**; sitemap work also `https://dev.immifin.com/sitemap.xml` → **200**, `Content-Type: application/xml`).
8. Only then proceed with the development/release validation gate.

Do **not** silently waive the development-tunnel validation requirement.

Implementation instructions from the Technical Architect (ChatGPT) for auth/webhook areas **must** include this reminder. This is mandatory for IMMIFIN.

---

## 11. Decision Making Principles

- **Measure before optimizing.** Profile and observe before changing architecture for performance.
- **Prefer evidence over assumptions.** Use logs, builds, and production checks over guesses.
- **Minimize technical debt.** Pay down debt when touching related code; avoid new shortcuts without a plan.
- **Build reusable components.** Extend existing libs and patterns in `lib/` and `components/`.
- **Prefer configuration over duplication.** Use env vars and shared config files instead of hardcoded copies.
- **Keep business logic centralized.** SQL RPCs, auth helpers, and domain logic live in defined layers — not scattered in UI.
- **Make small, incremental changes.** Prefer focused PRs and commits over large unreviewable diffs.

---

## 12. Never Do Again

Hard-won rules from the 2026-06-27 infrastructure and Visa Bulletin work:

- **Do not convert large Server Components into Client Components.**
- **Do not mix server-side data fetching and client UI state in the same module.**
- **Do not hardcode production secrets into source code.**
- **Do not modify deployment configuration while simultaneously changing application features.**
- **Always verify localhost before pushing.**
- **Always verify `dev.immifin.com` (tunnel healthy) before webhook, auth, or other tunnel-required validation — and before production when those areas changed.** HTTP **530** is a missing connector until proven otherwise; do not waive the gate. Service **Running** is not health.
- **Always verify production immediately after Cloudflare deployment.**
- **Use the Movement Tracker architecture as the reference implementation** for future interactive Visa Bulletin features.

---

## 13. Lessons Learned (2026-06-27)

### Server vs Client Components

- **Do not convert large Server Components into Client Components** for small interactive UI (e.g. a toggle). This caused webpack / RSC manifest errors on Windows dev and destabilized localhost.
- **Do not mix server data-fetching and client UI in the same module.** Example: `lib/visaBulletinData.ts` contains both `getVisaBulletinData()` (server fetch with `next.revalidate`) and display formatters. Client imports of that module pull server-only code into the client bundle.

### Preferred patterns

| Pattern | When to use |
|---------|-------------|
| **Small Client Component** | Toggle, button state, local UI interactivity — parent stays a Server Component |
| **Movement Tracker architecture** | Client shell + SWR + API route — reference for Visa Bulletin Dashboard enhancement |
| **Clear `.next` + restart dev** | After any Server ↔ Client boundary change on Windows |

---

## 14. Lessons Learned (2026-07-01) — Tunnel offline vs application bug

### Clerk `user.deleted` appeared to fail

**Reported:** Deleting a user in Clerk did not set `profiles.status = 'deleted'` in Supabase.

**Assumed cause:** Webhook handler or `soft_delete_profile_by_clerk_id` RPC defect.

**Actual cause:** Cloudflare development tunnel was **offline**. Clerk could not POST to `https://dev.immifin.com/api/webhooks/clerk`.

**Symptom:** Cloudflare HTTP **530**, Error **1033**.

**Resolution:** Restore a healthy development tunnel per [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) (including **Development tunnel recovery** if `dev.immifin.com` is 530 / the Windows service is Running with no connector). Confirm Clerk Message Attempts return **200**; then re-test or replay webhook.

**Rule:** Verify infrastructure before debugging application logic. Documented in [DEVELOPER_SETUP.md § Lessons learned](./DEVELOPER_SETUP.md#lessons-learned).

---

## 15. Long-Term Engineering Goals

- [ ] Preview deployments (per feature branch)
- [ ] CI/CD (automated `npm run build` on PR)
- [ ] Automated testing
- [ ] Monitoring
- [ ] Performance dashboards
- [ ] Security audits
- [ ] Infrastructure automation
- [ ] Code coverage
- [ ] Release tagging
- [ ] Observability

---

## 17. v0.4.1 Foundation Milestone

**Sprint 4 (S4-005)** completes the IMMIFIN platform foundation at **v0.4.1**. This is the stable baseline before **Design System 2.0**.

### What v0.4.1 establishes

| Area | Location / pattern |
|------|-------------------|
| **Subscription tiers** | `lib/subscription/tiers.ts` |
| **Capability authorization** | `lib/subscription/capabilities.ts` — always use `hasCapability` / `canAccess*` |
| **My Immifin workspace** | Top nav dropdown; `/dashboard`, `/user-profile` |
| **Premium Feature Discovery** | `components/common/PremiumFeaturePreview.tsx` |
| **Embedded profile gates** | `ProFeatureGate`, `ProFeatureLockedState` |
| **Dev tier testing** | `?devTier=`, DevTierSwitcher — development only |
| **Business source of truth** | [BUSINESS_MODEL.md](./BUSINESS_MODEL.md) |

See [RELEASE_NOTES_v0.4.1.md](./RELEASE_NOTES_v0.4.1.md) and [CURRENT_PROJECT_STATE.md](./CURRENT_PROJECT_STATE.md).

### Implementing new premium features

1. Add capability to `lib/subscription/capabilities.ts` and [BUSINESS_MODEL.md §12](./BUSINESS_MODEL.md#12-subscription-capability-architecture).
2. Define feature-specific benefit group and `infoState` copy in the page.
3. Wrap the real page with `PremiumFeaturePreview` — **never** build duplicate preview layouts or screenshots.
4. For embedded sections (profile tabs), use `ProFeatureGate`.
5. All upgrade CTAs point to `/pricing`.

### Documentation-first rule (v0.4.1+)

Architecture, subscription, and UX decisions are documented **before or alongside** implementation. [BUSINESS_MODEL.md](./BUSINESS_MODEL.md) is the source of truth for feature gating. Product principles in [PRODUCT_VISION.md §21](./PRODUCT_VISION.md#21-product-principles-v041) govern premium UX.

---

## 19. Roadmap Revision Procedure

When strategic sprint sequencing changes:

| Rule | Behavior |
|------|----------|
| **Do not silently rewrite history** | Completed sprints remain documented as completed |
| **Create a new roadmap version** | e.g. [ROADMAP_v2.md](./ROADMAP_v2.md) when sequencing changes |
| **Explain why** | Document the reason for the revision (e.g. v0.4.1 foundation maturity) |
| **Preserve completed work** | Sprint 1–4 history is immutable |
| **Shift planned work transparently** | Previously planned sprints move forward — nothing removed |
| **Cross-reference** | Update [CURRENT_PROJECT_STATE.md](./CURRENT_PROJECT_STATE.md) and create handoff docs |
| **Living strategy** | The roadmap is a living product strategy, not a fixed contract |

Sprint 5 revision example: Design System 2.0 inserted; feature sprints shifted to Sprints 6–10. See [ROADMAP_v2.md](./ROADMAP_v2.md) and [SPRINT_5_HANDOFF.md](./SPRINT_5_HANDOFF.md).

---

## 21. Deployment Best Practices

Follow this sequence for every production release:

| Step | Action |
|------|--------|
| 1 | **Localhost first** — verify on `http://localhost:3000` |
| 2 | **Verify tunnel** — when auth/webhooks changed: `https://dev.immifin.com` healthy |
| 3 | **Verify GitHub commit** — correct branch, message, and files staged |
| 4 | **Verify Cloudflare build** — Dashboard → Deployments completes without error |
| 5 | **Verify production** — smoke test `https://immifin.com` immediately after deploy |
| 6 | **Verify feature gate** — test tier-specific behavior (Free / Pro / Power) when subscription work changed |

After changing **Build Variables** (`NEXT_PUBLIC_*`): always trigger a full rebuild — runtime-only changes are insufficient.

See [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md).

---

## 22. Cloudflare Lessons Learned (2026-07-05)

### `NEXT_PUBLIC_*` variables

- Evaluated at **build time**, not Worker runtime
- Inlined into client JavaScript bundles
- Affect prerendered HTML (`x-nextjs-prerender: 1`)

### Build variables vs runtime variables

| Type | Cloudflare location | When to use |
|------|---------------------|-------------|
| **Build Variables** | Settings → Build → Build variables and secrets (Production / `main` trigger) | `NEXT_PUBLIC_*`, anything affecting client UI |
| **Runtime Variables / Secrets** | Settings → Variables and Secrets | Server secrets, API keys |

`NEXT_PUBLIC_SUPABASE_URL` is **both** a Production Build variable and a Production runtime secret. Changing the Build value requires a same-commit **Retry build** (or a later `main` push). `SUPABASE_SERVICE_ROLE_KEY` is runtime only. Current deployed code requires the Production **legacy `service_role` JWT**, not `sb_secret_`. Production Supabase is `pmkx...ysdv`. Localhost stays on Dev `vnhn...toxs`.

### OpenNext deployment

- Cloudflare Builds: `npx @opennextjs/cloudflare build` then `npx wrangler deploy` (Wrangler 4.105.0 OpenNext path, including cache population)
- Local helper: `npm run deploy` = `opennextjs-cloudflare build` + `opennextjs-cloudflare deploy`
- Plain `npm run build` is **not** sufficient for Workers
- Do **not** restore dashboard `echo done` as the Production deploy command

### Wrangler deployment

- Inspect deployments: `npx wrangler deployments list --name immifin`
- Secrets: `npx wrangler versions secret put VARIABLE_NAME`
- Rollback via Cloudflare Dashboard → Deployments

### Incident reference

Production showed Coming Soon on `/pricing` while localhost showed Development Subscription Mode. Root cause: `NEXT_PUBLIC_DEV_SUBSCRIPTION_MODE` missing from Build Variables. See [deployment/DEPLOYMENT_TROUBLESHOOTING.md](./deployment/DEPLOYMENT_TROUBLESHOOTING.md).

---

## 23. Revision History

| Version | Date | Description |
|---------|------|-------------|
| v1.0 | 2026-06-23 | Initial Engineering Playbook created. |
| v1.1 | 2026-06-27 | OpenNext deployment workflow, lessons learned, CHANGELOG reference. |
| v1.2 | 2026-06-27 | Never Do Again section; official deployment workflow finalized. |
| v2.0 | 2026-06-30 | **Development Workflow v2.0** — feature branches, inspect-first, localhost + user approval, build gate, no infra/feature mixing, clean repo policy. |
| v2.1 | 2026-07-01 | Mandatory Cloudflare tunnel + Clerk webhook workflow; release gate 3b; tunnel-offline incident documented; [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) expanded. |
| v2.2 | 2026-07-04 | v0.4.1 foundation milestone; Premium Feature Discovery implementation guide; documentation-first rule (S4-005.15). |
| v2.3 | 2026-07-04 | Roadmap revision procedure; Sprint 5 handoff references (S4-005.16). |
| v2.4 | 2026-07-05 | Deployment best practices; Cloudflare Build vs Runtime variables (S5-ENG-004). |
| v2.5 | 2026-07-10 | Link AI Engineering Framework (`docs/ENGINEERING_FRAMEWORK/`) — S6-DOC-008 |
| v2.6 | 2026-07-25 | Master Cursor Task Template hierarchy (ENG-STD-001); Product Owner review before commit/push by default |
| v2.6.1 | 2026-08-29 | S7A-PERF-CLOSE — Cloudflare Builds pipeline is `opennextjs-cloudflare build` + `wrangler deploy`. |
| v2.7 | 2026-08-29 | Cloudflare development-tunnel recovery (S7A-SEO-003A-DOC); Cursor must not waive `dev.immifin.com` gates; token never in chat |
| v2.8 | 2026-09-15 | S7A-RELEASE-CLOSEOUT-011 — Sprint 7A go-live documentation closeout; push/deploy remain Product Owner gated |
| v2.9 | 2026-09-20 | S7A-SUPABASE-PROD-CUTOVER-CLOSE-001 — Production Supabase split, write-freeze runbook, Dev vs Production migration rule |

---

## Related documentation

| Document | Contents |
|----------|----------|
| [ENGINEERING_FRAMEWORK/IMMIFIN_CURSOR_TASK_TEMPLATE.md](./ENGINEERING_FRAMEWORK/IMMIFIN_CURSOR_TASK_TEMPLATE.md) | **Master Cursor task template** — mandatory universal execution baseline |
| [ENGINEERING_FRAMEWORK/README.md](./ENGINEERING_FRAMEWORK/README.md) | **AI Engineering Framework** — specialized task templates and agent guidelines |
| [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) | Local dev, tunnel, webhooks, release checklist |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Build commands and Cloudflare configuration (summary) |
| [deployment/CLOUDFLARE_DEPLOYMENT.md](./deployment/CLOUDFLARE_DEPLOYMENT.md) | Full Cloudflare deployment guide |
| [deployment/DEPLOYMENT_TROUBLESHOOTING.md](./deployment/DEPLOYMENT_TROUBLESHOOTING.md) | Build variable troubleshooting |
| [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | Infrastructure and deployment |
| [PROJECT_STATUS.md](./PROJECT_STATUS.md) | Current phase and sprint |
| [SPRINT_BACKLOG.md](./SPRINT_BACKLOG.md) | Backlog and priorities |
| [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md) | Architecture decisions |
| [PRODUCT_VISION.md](./PRODUCT_VISION.md) | Product vision and Design System 2.0 scope |
| [RELEASE_NOTES_v0.4.1.md](./RELEASE_NOTES_v0.4.1.md) | v0.4.1 foundation release notes |
| [ROADMAP_v2.md](./ROADMAP_v2.md) | Revised sprint roadmap |
| [SPRINT_5_HANDOFF.md](./SPRINT_5_HANDOFF.md) | Sprint 5 handoff — start here |
| [V0_4_1_FOUNDATION_SIGNOFF.md](./V0_4_1_FOUNDATION_SIGNOFF.md) | v0.4.1 formal sign-off |
