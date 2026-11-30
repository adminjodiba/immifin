# IMMIFIN - DEV-ARCH-002

## AI Development Architecture and Operating Workflow

Version: 1.1
Date: 2026-11-28
Status: Approved design; implementation validation pending

## 1. Objective

Replace Cline with Google Antigravity as the primary
development environment while retaining OpenAI Codex
as an independently authenticated backup coding agent.

Use existing paid subscriptions without additional
API charges or paid usage unless explicitly approved.

## 2. Physical and Virtual Environment

- Physical host: Apple Silicon Mac
- Virtualization: VMware Fusion
- Guest OS: Windows 11 Pro ARM64
- Primary IDE: Antigravity Windows ARM64
- Terminal: Windows PowerShell
- Node.js: v22.23.1 x64 under Windows emulation
- npm: 10.9.8
- Git: 2.55.0.windows.5
- Cloudflared: 2026.8.2

Preserve the existing working toolchain.
Do not change Node.js architecture or reinstall
project dependencies without a demonstrated need.

## 3. AI Architecture

Apple Silicon Mac
  -> VMware Fusion
    -> Windows 11 ARM64
      -> Antigravity IDE
        -> Native Gemini agent (Google AI Pro)
        -> Integrated PowerShell terminal
          -> OpenAI Codex CLI (ChatGPT subscription)
        -> Existing IMMIFIN workspace

Gemini is the primary coding agent.
Codex CLI is the backup coding agent.
ChatGPT provides planning, research, prompts and review.

Google and OpenAI subscriptions remain independent.
Codex CLI does not consume Google AI Pro quota.
Antigravity native agents do not consume ChatGPT quota.
Subscription quotas cannot be pooled.

Actual installation, authentication and runtime
compatibility must be verified before final acceptance.

## 4. Agent Switching Protocol

Only one coding agent may modify a workspace at a time.

When switching agents:
1. Stop the current agent's execution.
2. Preserve its current working files.
3. Record the task ID and implementation checkpoint.
4. Record completed and outstanding validation.
5. Start the replacement agent in the same workspace.
6. Resume from the checkpoint without restarting work.

Do not run simultaneous modifying agents.
Do not assume conversation history transfers automatically.
Use retained checkpoint documents for context transfer.

## 5. Workspace Protection

Main repository:
C:\Projects\immifin

Protected Finance V1:
C:\Temp\immifin-finance-sprint-01

Protected Finance V2:
C:\Temp\immifin-finance-calculator-v2

Protected Finance V3:
C:\Temp\immifin-finance-calculator-v3

Frozen nationwide tax engine:
C:\Temp\immifin-finance-tax-engine-2026

Active Finance V4:
C:\Temp\immifin-finance-calculator-v4

Do not modify protected or frozen workspaces.
Do not create V5 as part of this migration.
Do not stop or restart protected workspace servers.

Reserved development ports:
- V3: 3200
- Frozen tax engine: 3300
- V4: 3400

## 6. Infrastructure Safeguards

Retain existing Supabase, Clerk and Cloudflare setup.
Maintain separate DEV and PROD configurations.
Preserve IMMIFIN_WRITE_FREEZE=true in V4.
Do not expose credentials in prompts or logs.
No unauthorized database writes.
No unauthorized commit, push or deployment.
No production changes during IDE migration.

## 7. AI Usage Efficiency

Use short, surgical delta prompts.
Read only directly relevant files and sections.
Reuse retained research and validation evidence.
Do not repeat successful tests without relevant changes.
Use targeted tests for incremental modifications.
Run full regression at meaningful integration or
release gates, or when cross-cutting risk requires it.
Avoid repeated repository inventories and broad reads.
Never compromise correctness or security to save quota.

Disable additional paid AI usage where configurable.
Do not purchase API credits without approval.

## 8. Recovery Checkpoint

Recovery directory:
C:\IMMIFIN-Recovery\Pre-Antigravity-20261128-191005

Preferred Cline storage recovery copy:
Cline-User-Storage-Clean

Recovery verification:
- Main repository: 55692 files verified
- Finance V4: 54640 of 54642 files verified
- Clean Cline user storage: 19 files verified
- Cline VS Code storage: 2 files verified
- No missing files or confirmed hash mismatches

Exceptions:
- v4-dev-3400.stderr.log
- v4-dev-3400.stdout.log

Both exceptions were locked server logs.

A complete powered-off VMware VM package was also
manually copied and confirmed by the owner.
VM restore testing has not been performed.
Full Cline conversation recovery has not been tested.
Protect recovery copies from unauthorized access.

## 9. Active Development Handoff

Task: FIN-01-TAX-011

Workspace:
C:\Temp\immifin-finance-calculator-v4

Git HEAD:
af6cef1142c0bf58dd4dbf2b52535809a8153aed

Uncommitted Git status entries: 58

Checkpoint document:
FIN-01-TAX-011-normalization-checkpoint-2026-11-28.md

Checkpoint backup SHA256 comparison: PASS

Resume from the existing normalization checkpoint.
Review actual implementation and validation status.
Do not repeat completed nationwide tax research.
Do not repeat successful validation unnecessarily.

Nationwide release requirement:
All 50 states plus Washington DC must be supported
for the approved standard W-2 estimation profile.

Existing authorization, evidence, write-freeze and
production release gates remain unchanged.

## 10. Migration Acceptance Criteria

- Antigravity ARM64 installs and launches.
- Google AI Pro authentication succeeds.
- Existing Windows toolchain works inside Antigravity.
- Codex CLI installs and authenticates independently.
- Both agents can access the intended V4 workspace.
- Common engineering rules are enforced.
- Existing application runs without infrastructure changes.
- FIN-01-TAX-011 resumes from its preserved checkpoint.

Cline remains available for recovery until the new
development architecture passes acceptance testing.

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

### Permanent Instruction Architecture

Canonical master:
C:\Projects\immifin\AGENTS.md

Authorized active Finance copy:
C:\Temp\immifin-finance-calculator-v4\AGENTS.md

Both copies were synchronized and SHA256 verified.

Version: 2.0
Size: 18514 bytes
SHA256:
14917E9FA2A1253ACE8C62458919572A1051C5FC8E3D2B212FB7FC05E43D56A2

The original v1.0 copies were preserved and verified:
C:\IMMIFIN-Recovery\ENG-STD-002-20261128-221048

Instruction hierarchy:
- Permanent constitution: AGENTS.md.
- Relevant workstream design and checkpoint.
- Incremental task-specific instructions.

Gemini and Codex use the same canonical standard.
Only one modifying agent may operate at a time.

Native Antigravity persistent instruction configuration,
session retention and actual agent execution remain
pending validation.

Codex installation and ChatGPT authentication passed.
Codex coding execution remains pending.

Backup restoration has not been tested.

---

## Single-Repository Consolidation & Antigravity Windows Operating Baseline (2026-11-29)

Status: Founder Approved — Phase 2 & Phase 3 Consolidated Locally (not pushed or deployed)

1. **Restored single-repository architecture:** `C:\Projects\immifin` is restored as the single canonical active repository using feature-level Git branches. Active Finance development lives on `feature/finance-calculator-1-tax-engine-2026` inside `C:\Projects\immifin`. Do not create additional physical application workspaces (e.g. `V5`).
2. **Legacy isolated workspaces:** `C:\Temp\immifin-finance-calculator-v4` is now frozen/read-only and retained intact until explicit Founder retirement approval. Prior legacy workspaces (`sprint-01`, `v2`, `v3`, `tax-engine-2026`) remain protected and unmodified.
3. **Preservation baseline:** Both repositories' Git history and relevant working-tree overlays were preserved and SHA256-verified in `C:\Projects\immifin-consolidation-checkpoints\phase2-20261129-164257`, alongside local preservation refs in MAIN (`preservation/main-pre-consolidation-20261129`, `preservation/origin-main-baseline-20261129`, `preservation/v4-baseline-20261129`, `preservation/main-wip-20261129`, and `preservation/main-reconciled-20261129`).
4. **Validated Antigravity Windows operating mode:** Project `immifin` operates natively in **Request Review** mode (per-command approval, workspace-scoped file access, no Windows ACL/integrity hacks, no `BypassSandbox: true`, no broad permanent command allowlists), paired with the live `PreToolUse` security guard (`~/.gemini/config/hooks.json` → `immifin-pretool-guard.mjs`).
5. **PreToolUse guard relocation gate:** The live `PreToolUse` guard remains at `C:\Temp\immifin-finance-calculator-v4\.agents\hooks\immifin-pretool-guard.mjs` during consolidation and MUST be relocated to a permanent non-Temp path before any future retirement of V4.
