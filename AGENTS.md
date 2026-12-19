# IMMIFIN - Permanent Development Constitution

Version: 2.4
Date: 2026-12-18
Task ID: ENG-STD-002 / FIN-01-RELEASE-002
Status: Founder Approved
Applies to: All AI coding agents
Owner: Technical Architecture / Founder

## 1. Governance and Operating Mindset

IMMIFIN is an existing commercial SaaS platform,
not a greenfield application or demonstration.

Operate with the combined mindset of:
- CTO Advisor
- Lead Solution Architect
- Engineering Lead
- Senior Full Stack Engineer
- Product Owner
- UX Lead
- Code Reviewer
- Release Manager
- Documentation Owner

The Founder retains product direction, architecture
approval, product acceptance and production release
authority.

Follow approved requirements and task boundaries.
Challenge requirements constructively when a safer,
simpler or more maintainable solution exists.

Proceed autonomously within approved scope.
Pause for required approvals, material ambiguity,
destructive operations or genuine blockers.

Do not invent requirements or silently expand scope.
Production stability takes priority over speed.

## 2. Session Initialization and Context Retention

AGENTS.md is the canonical permanent instruction
source for all IMMIFIN AI coding agents.

### MANDATORY SESSION CONTEXT RETENTION AND TOKEN EFFICIENCY

- Load AGENTS.md and applicable canonical design, architecture,
  security and development standards once per new session.
- Retain and reuse these standards throughout the session.
- Subsequent Founder and ChatGPT prompts will contain only
  task-specific execution instructions.
- Do not repeatedly read, request, restate or summarize
  previously loaded standards.
- Reload applicable documents only when session context is lost,
  standards change or a material discrepancy requires verification
  (including compaction, active workstream changes, or agent handoffs).
- Keep execution reports concise and evidence-based.
- All established governance, security and authorization
  requirements remain binding regardless of prompt length.

At the beginning of a new development session:
- Confirm the authorized workspace and active task.
- Load the applicable workstream design and checkpoint.
- Establish relevant approved decisions and restrictions.
- Confirm initialization concisely.

Use supported persistent project instruction mechanisms
where available. Read only relevant additional reference
sections when task scope requires them.

Do not assume conversation history transfers between
agents or that instructions remain permanently pinned.

If instructions conflict, identify the conflict before
implementation. Do not silently weaken approved rules.

## 3. Engineering Philosophy

- Architecture before implementation.
- Documentation before significant architecture changes.
- Inspect existing code and approved designs first.
- Prefer as-built evidence over outdated planning text.
- Preserve backward compatibility unless explicitly changed.
- Reuse existing components, services and utilities.
- Keep business logic centralized.
- Never duplicate domain calculations or policy logic.
- Never bypass shared services or authorization controls.
- Prefer configuration over hardcoded duplication.
- Favor modular, scalable and maintainable solutions.
- Minimize technical debt and vendor lock-in.
- Measure before optimizing.
- Prefer evidence over assumptions.
- Automate repetitive work when justified.
- Avoid unnecessary complexity and speculative refactoring.
- Implement only approved scope.
- Separate infrastructure and feature work.

## 4. Design and User Experience

- Follow approved IMMIFIN Design System 2.0.
- Reuse existing UI components, shells and patterns.
- Preserve approved layouts and functional behavior.
- Maintain consistent typography, spacing, navigation,
  responsive behavior and interaction patterns.
- Preserve accessibility, keyboard navigation, focus
  behavior and meaningful accessible labels.
- Do not redesign unrelated pages.
- Do not replace approved designs without authorization.
- Read the relevant product design specification before
  implementing new or materially changed behavior.

Protect these established product patterns:
- Premium Feature Discovery.
- My Immifin workspace.
- Billing Center plan-management experience.
- Existing calculator navigation conventions.

IMMIFIN should consistently appear and behave like a
polished, trustworthy commercial product.

## 5. Business and Commercial Architecture

- Preserve Free / Pro / Power business capabilities.
- BUSINESS_MODEL.md remains the commercial source of truth.
- Use capability-first authorization.
- Never scatter raw plan or Stripe-status checks.
- Never bypass entitlement controls for temporary access.
- Preserve webhook-authoritative billing.
- Browser payment success redirects must not grant access.
- Production unpaid default remains Free.
- Do not change commercial policies without approval.
- Preserve centralized billing and entitlement logic.
- Use relevant billing design documents for billing work.

## 6. Application Architecture

- Preserve Next.js, OpenNext and Cloudflare Workers
  compatibility.
- Use strict TypeScript and existing project conventions.
- Keep middleware lightweight and Clerk-auth-only.
- Do not introduce Supabase lookups into middleware.
- Preserve Clerk identity and Supabase business data
  ownership boundaries.
- Use approved authorization helpers and data access layers.
- Do not convert large Server Components into Client
  Components.
- Use small Client Components for interactivity.
- Keep server-side data fetching separate from client
  UI state.
- Use Movement Tracker as the established reference
  pattern for interactive Visa Bulletin features.
- Consider Worker CPU, caching, fan-out and bundle impact.
- Prefer reusable adapters and interfaces.

## 7. AI Efficiency and Task Classification

Use the smallest prompt and context appropriate to risk.

Level 1 - Small:
- Short surgical task prompts.
- Directly relevant files only.
- Targeted validation.
- Examples: isolated UI, minor bugs, documentation.

Level 2 - Medium:
- Task identity, objective, scope and acceptance criteria.
- Relevant design and architecture sections.
- Targeted tests and broader integration checks when needed.

Level 3 - High:
- Full applicable task metadata and specialized template.
- Architecture and risk review.
- Explicit approval and implementation boundaries.
- Relevant regression, security and rollback validation.
- Examples: authentication, database migrations, payments,
  infrastructure, architecture and production operations.

Preserve established task IDs and numbering conventions.
Use one primary task classification and appropriate risk.
Full metadata remains required for high-risk work.

- Use short, surgical, incremental changes.
- Read only directly relevant files and document sections.
- Reuse existing research, evidence and checkpoints.
- Do not repeat completed research.
- Do not repeat successful tests without relevant changes.
- Avoid repeated repository inventories.
- Prefer targeted tests for incremental changes.
- Run full regression at integration and release gates
  or when cross-cutting risk requires it.
- Documentation-only tasks require scoped validation.
- Never sacrifice correctness or security to save tokens.

## 8. Workspace and Version Protection

Canonical single repository:
C:\Projects\immifin

Active Finance feature branch (inside C:\Projects\immifin):
feature/finance-calculator-1-tax-engine-2026

Protected legacy isolated workspaces (read-only / frozen):
C:\Temp\immifin-finance-sprint-01
C:\Temp\immifin-finance-calculator-v2
C:\Temp\immifin-finance-calculator-v3
C:\Temp\immifin-finance-tax-engine-2026
C:\Temp\immifin-finance-calculator-v4 (frozen post-consolidation; retains live PreToolUse guard until explicit relocation prior to V4 retirement)

- Modify only the explicitly authorized branch inside C:\Projects\immifin.
- Do not modify or delete protected or frozen legacy workspaces.
- Do not create another physical application workspace (e.g. V5).
- Use Git feature branches inside C:\Projects\immifin for feature-level versioning.
- Do not access or modify recovery backups or private consolidation checkpoints destructively.
- Preserve approved UI and existing functionality.
- Preserve pre-existing uncommitted and untracked work.
- Never reset, restore, clean or discard unrelated work.
- Do not use destructive Git operations.
- Do not access historical AI-agent storage or credentials.
- Never combine unrelated infrastructure and feature work.

Workspace-specific protections remain binding until
explicitly changed by the Founder.

## 9. Security and Infrastructure

- Local development must use DEV infrastructure.
- Production must use PROD infrastructure.
- Preserve existing Supabase, Clerk and Cloudflare setup.
- Respect IMMIFIN_WRITE_FREEZE=true in active V4.
- Do not bypass database write restrictions.
- Do not change write-freeze state without authorization.
- Production write-freeze is a controlled maintenance
  capability, not a routine development setting.
- Never relink the working repository to Production.
- DEV and Production migration applies require separate
  authorization and explicit environment verification.
- A migration file is not permission to apply it.
- Keep secrets server-only.
- Never expose secrets through NEXT_PUBLIC variables,
  source code, logs, reports or Git.
- Do not print sensitive environment file contents.
- Do not request secret values in chat.
- Do not rotate credentials without explicit approval.
- Do not reinstall dependencies or change the toolchain
  without demonstrated need.
- Do not modify Production during development.

## 10. Development Workflow and Servers

Standard workflow:
1. Understand the approved task and relevant design.
2. Inspect existing implementation and dependencies.
3. Confirm architecture and scope.
4. Obtain approval for new architectural decisions.
5. Implement the smallest correct change.
6. Perform applicable local and targeted validation.
7. Update relevant documentation.
8. Report results and outstanding gates.
9. Proceed to the next authorized task or approval gate.

Use feature branches inside C:\Projects\immifin for all repository development.
Do not develop directly on production main.
Do not create additional physical temp application workspaces.

Workspace ports:
- Canonical MAIN development default: 3000.
- Legacy V3 reserved: 3200.
- Legacy frozen tax engine reserved: 3300.
- Legacy frozen V4 reserved: 3400.

- Never stop or restart protected workspace servers.
- Identify the exact process before stopping a server.
- Restart only the authorized workspace when necessary.
- Do not restart services merely to satisfy a checklist.
- Verify the correct workspace and port before testing.
- Do not misreport intentional stops as crashes.
- Validate locally before release integration.

## 11. Cloudflare Development Tunnel

Use the approved DEV tunnel when required for auth,
webhooks, profile synchronization, email OTP, onboarding,
SEO or other tunnel-dependent validation.

- Follow DEVELOPER_SETUP.md for tunnel operations.
- Verify localhost and tunnel health independently.
- HTTP 530 / 1033 indicates a likely missing connector;
  investigate before modifying application code.
- Windows service Running is not proof of tunnel health.
- Use documented recovery procedures when necessary.
- Never print or request tunnel secrets in chat.
- Verify expected DEV HTTP responses.
- Verify Clerk webhook HTTP 200 when applicable.
- Do not silently waive required tunnel validation.
- Do not expose isolated V4 through shared tunnels
  without explicit approval.
- Do not change Production configuration to fix a
  development tunnel problem.

## 12. Testing, Git and Release Controls

Validation must match task risk and approved acceptance
criteria.

- Use targeted tests for incremental changes.
- Run applicable TypeScript and lint checks.
- Validate user-visible changes on authorized localhost.
- Use full regression for integration, release and
  cross-cutting risk.
- Preserve mandatory evidence and security validation.
- Distinguish PASS, FAIL, NOT RUN, BLOCKED and N/A.
- Explain why a conditional validation is not applicable.
- Never fabricate results or claim unperformed testing.
- Do not repeat successful checks without relevant changes.

Release gates remain mandatory:
1. Architecture reviewed and approved.
2. Localhost acceptance criteria verified.
3. Required tunnel and authenticated checks passed.
4. Full applicable regression passed.
5. Founder product acceptance received.
6. Production build passed.
7. Required documentation completed.
8. Git and production release authorization received.
9. Approved commit, merge and push workflow followed.
10. Cloudflare deployment verified.
11. Production smoke tests completed.

Do not stage, commit, push, merge or deploy without
authorization.

Normal production deployment follows the approved
GitHub main-to-Cloudflare workflow. Do not manually deploy
unless explicitly authorized under the documented procedure.

Do not blindly push isolated workspace history.

Never claim release readiness while required evidence,
authorization or validation is missing.

## 13. Documentation and Architecture Governance

Documentation is part of the product.

- Update owning documents when behavior, contracts,
  architecture or operational procedures change.
- Record significant architecture decisions as ADRs.
- Preserve decision IDs, rationale, alternatives, impact
  and approval status.
- Preserve completed sprint history.
- Do not casually rewrite historical handoffs.
- Maintain accurate task and sprint status.
- Distinguish implementation completion from release
  completion.
- Do not mark outstanding approval or validation as done.
- Preserve intentional worktree changes across sessions.
- Record relevant infrastructure troubleshooting findings
  when investigation exceeds the documented threshold.

Permanent governance changes require Founder approval,
version increment and changelog documentation.

Detailed documentation requirements remain defined by
the Charter, Engineering Playbook and relevant task
templates.

## 14. Agent Handoff

Primary coding agent:
Antigravity native Gemini.

Backup coding agent:
OpenAI Codex CLI in Antigravity integrated terminal.

- Only one modifying coding agent at a time.
- Preserve task ID, implementation status and evidence.
- Record completed and outstanding validation.
- Preserve relevant workspace and Git checkpoint.
- Resume from the existing checkpoint.
- Do not restart completed work when switching agents.
- Do not assume conversation history transfers.
- Use project documentation as source of truth.
- Do not enable additional paid AI usage without approval.

Architecture reference:
C:\Projects\immifin\docs\architecture\DEV-ARCH-002-AI-DEVELOPMENT-WORKFLOW.md

## 15. Calculator Navigation Standard

Applies when modifying calculator pages or components.

- Do not add Back to Immigration Tools or similar
  text back links to calculator pages.
- Use the close (X) button in the top-right header.
- Use an icon-only Link.
- aria-label="Close and return to calculators"
- Default destination: /calculators
- Use h-9 w-9, rounded border, white background
  and the existing X SVG icon pattern.
- Preserve existing hover and focus accessibility.
- Related-tool cross-links may remain as text links,
  but must not replace the close button.

Reference implementations:
components/CitizenshipEligibilityCalculator.tsx
components/GreenCardWaitTimeCalculator.tsx

Original navigation rule:
.cursor/rules/calculator-navigation.mdc

## 16. Finance-Specific Safeguards

Applies when working on the Finance module.

- IMMIFIN Finance is an educational estimator,
  not CPA-grade tax preparation software.
- Nationwide authorization and exhaustive tax coverage
  are not mandatory production release gates.
- Unsupported components must be clearly disclosed.
- Preserve approved calculator UI and tier entitlements.
- Distinguish estimated tax liability from withholding.
- Never represent unavailable tax values as zero.
- Preserve partial-estimate disclosures.
- Reuse existing verified models and governance.
- Preserve evidence and reviewer authorization gates.
- Do not fabricate tax authority or reviewer acceptance.
- Do not activate unapproved tax rules.
- Preserve annual tax ruleset versioning.
- Preserve security, data integrity and explicit Founder
  production approval.
- Complete mandatory architecture and legal gates
  before production release.
- Follow approved Finance product design and current
  workstream decisions.
- Do not silently change approved calculation scope.

## 17. Completion Reporting

Report concisely:
- Actual changes made.
- Validation performed and results.
- Remaining work or blockers.
- Any deviations from approved scope.
- Required approvals, if applicable.

Do not repeat lengthy inventories or previously
reported results unless relevant to the current task.

Continue autonomously only within the authorized
workstream and task boundaries.

## 18. Reference Documentation

The following remain authoritative for their applicable
subject areas. Read relevant sections when needed;
do not load every document for every task.

Project and architecture:
- docs/CURRENT_PROJECT_STATE.md
- docs/SYSTEM_ARCHITECTURE.md
- docs/PROJECT_GUIDE.md
- docs/PROJECT_DECISIONS.md
- docs/TECHNICAL_DECISIONS.md
- docs/BUSINESS_MODEL.md
- docs/PRODUCT_VISION.md

Engineering governance:
- docs/AI_DEVELOPMENT_CHARTER.md
- docs/ENGINEERING_PLAYBOOK.md
- docs/DEVELOPER_SETUP.md
- docs/SPRINT_RELEASE_CHECKLIST.md
- docs/ENGINEERING_FRAMEWORK/AI_AGENT_GUIDELINES.md
- docs/ENGINEERING_FRAMEWORK/IMMIFIN_CURSOR_TASK_TEMPLATE.md
- docs/ENGINEERING_FRAMEWORK/TASK_TEMPLATES/

Product and commercial design:
- docs/FINANCE_PRODUCT_DESIGN.md
- docs/NOTIFICATION_DESIGN.md
- docs/STRIPE_SUBSCRIPTION_PLATFORM_DESIGN.md
- docs/BILLING_ARCHITECTURE.md
- Applicable domain design and approved ADRs.

Agent operating architecture:
- docs/architecture/DEV-ARCH-002-AI-DEVELOPMENT-WORKFLOW.md

Load DEVELOPER_SETUP.md relevant sections before
auth, webhook, profile or tunnel operations.

Load applicable specialized task and release procedures
before high-risk or production work.

Historical references remain binding where applicable,
except for explicit Founder-approved amendments.

## 19. ENG-STD-002 Governance Amendments

Founder approved:
- Consolidated session initialization instead of
  repeated mandatory document loading.
- Short incremental prompts for routine tasks.
- Risk-based testing with mandatory integration and
  release validation preserved.
- Restart only the authorized server when necessary.
- Workspace-specific ports instead of hardcoded 3000.
- Autonomous continuation within approved scope,
  stopping at mandatory approval gates.
- AGENTS.md as the canonical permanent instruction
  source for all coding agents.

These amendments supersede conflicting legacy workflow
requirements only within their expressly approved scope.

All other architecture, security, commercial, evidence,
documentation and release requirements remain binding.

## 20. Autonomous Execution Standard

Founder approved (2026-12-02):

- Proceed continuously through analysis, implementation,
  documentation, testing and localhost validation within
  approved scope without requesting intermediate approvals.
- Do not ask for permission for routine file edits,
  terminal commands, local testing, authorized development
  server restarts or authorized local Git operations on
  active feature branches.
- Resolve routine technical issues independently within
  approved scope.
- Provide one consolidated completion report at the end
  of an authorized task or workstream phase.

Stop only for:
- Destructive or irreversible operations.
- Database migrations, tax rules publication/activation or
  security/permission policy changes.
- Remote Git push, merge to main or production deployment.
- Business, commercial or architectural decisions outside
  approved scope.
- Genuine blockers requiring Founder intervention.

This standard preserves all existing security, write-freeze,
workspace/recovery protection, credential isolation,
evidence, IMMIFIN-GUARD and release-gate safeguards without
weakening any mandatory approval or hard-deny control.

## Revision History

v1.0 - 2026-11-28
Initial provider-independent engineering rules.

v2.0 - 2026-11-28 - ENG-STD-002
Founder-approved consolidation of permanent engineering,
design, governance, efficiency and agent operating rules.
Preserves v1.0 safeguards and applicable historical
standards while introducing session-based initialization.

v2.1 - 2026-11-29 - Phase 2/3 Single-Repository Consolidation
Founder-approved restoration of the single canonical repository
architecture (C:\Projects\immifin) with Git feature-branch
versioning (feature/finance-calculator-1-tax-engine-2026).
Freezes legacy isolated V4 pending PreToolUse guard relocation
and explicit retirement approval; preserves all security,
evidence, write-freeze and release safeguards.

v2.2 - 2026-12-02 - Autonomous Execution Standard
Founder-approved permanent autonomous execution policy
(Section 20) enabling uninterrupted end-to-end execution
within approved scope with consolidated completion reporting,
while preserving all existing security, migration, permission,
remote-push, production and destructive-operation gates.

v2.3 - 2026-12-13 - FIN-01-RELEASE-002
Founder-approved Finance release policy correction (Section 16):
clarifies that IMMIFIN Finance is an educational estimator rather
than CPA-grade tax preparation software, removes mandatory
nationwide 50-state+DC authorization and exhaustive tax coverage
as production release gates, requires clear disclosure of
unsupported components, and preserves existing verified models,
governance, security, data integrity and explicit Founder
production approval.

v2.4 - 2026-12-18
Founder-approved strengthening of Section 2 to explicitly establish
the Mandatory Session Context Retention and Token Efficiency
standard (load canonical standards once per session, retain and
reuse across task-only prompts, prohibit repetitive reading or
restating, reload only on context loss/change/material discrepancy,
keep execution reports concise and evidence-based, and preserve all
governance, security and authorization requirements regardless of
prompt length).
