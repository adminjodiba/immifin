# FIN-01-TAX-018A — State income tax runtime authorization

**Baseline** `0f97aa0`. **Scope** Runtime framework implementation. State-income-tax release approval remains pending.

## Decision

The published authorization provider resolves V2 state-income decisions by exact jurisdiction. It requires an explicit `APPROVED_FOR_PRODUCTION` recommendation, production-use authorization and a complete reviewer attestation. The approval binds the tax year, canonical ruleset ID, version and SHA-256. The evidence artifact ID, path and SHA-256 must match the jurisdiction’s evidence rule, and the artifact ID and SHA-256 must also match the registry packet. Duplicate or overlapping legacy and V2 decisions for the same jurisdiction fail closed.

The runtime separately requires a unique packet for the selected jurisdiction, the exact publication binding, identical evidence SHA-256, matching tax year, and both packet authorization flags. A missing or denied V2 packet produces no state-income authorization through legacy rules. The V2 adapter computes the digest from the canonical payload, using the same canonical hash as the existing ruleset service.

The alternative of sending V2 decisions through the legacy pending-jurisdiction or flat-rate resolver would make a historical component decision or the retained flat-rate packet stand in for an approval of the selected ruleset. Those resolvers remain scoped to the legacy path and retain their existing evidence and acceptance semantics. The V2 path therefore supports per-jurisdiction artifacts, including the flat-rate, CA/KS and nationwide packets, without using the legacy flat-rate hash. Local-income and employer-paid exclusion lookups still use the legacy decision array.

## Publication boundary

The committed register retains 18 pending-review taxing jurisdictions, 24 taxing jurisdictions without state-income decisions, and nine no-income-tax jurisdictions with legacy pending decisions. All 51 remain unauthorized. An approved, immutable publication record and authenticated reviewer evidence for the exact V2 ruleset are future inputs to the framework. The approval record must be produced through a governed publication process before activating any jurisdiction. Federal and FICA calculations, California SDI/PFL, historical rulesets and inactive candidate `2026.3` retain their existing behavior.

## FIN-01-TAX-018B.2B — Persistence and secure intake

The approved 018B.2A design adds a separate append-only jurisdiction history keyed by immutable ruleset row and jurisdiction. Each event carries the ruleset year, version, canonical digest, and evidence artifact identity, path and digest. Intake validates the existing canonical V2 payload and retained research lineage, and derives the administrator recorder from the authenticated Clerk session. The database rechecks the canonical digest and exact jurisdiction packet under a ruleset row lock, checks the expected predecessor, and enforces one root and one successor. RLS, restricted RPC privileges, revoked table grants and a mutation trigger protect the history. The append RPC participates in the existing write freeze.

Migration `032` models pending, approved, rejected and revoked events. Until an independent reviewer roster and proof verification mechanism are approved, the intake service and append RPC both reject every approval request. The administrator can record a pending request or an administrative rejection, which conveys no independent reviewer attestation. Revocation targets an approved chain head and retains its stored evidence lineage even if the research registry has moved on. Reviewers and recorders have separate fields. The service and database admit no caller-supplied reviewer proof through this contract.

The migration is authored and unapplied. The service uses the committed per-jurisdiction evidence bindings. Preparing the additional pending entries, enabling a verified approval writer, enforcing approvals at publication and consuming them from the governed runtime remain separate work. The existing official-source verification and publication RPCs are unchanged. Use the transactional SQL fixture only after a separately authorized migration apply to a disposable test database.

## FIN-01-TAX-018B.2C — Governed publication and runtime

Migration `033` adds a restricted current-head snapshot RPC and a V2 publication trigger. Existing official-source verification remains mandatory. The Admin service also preflights the exact requested jurisdiction set against the registry. The database trigger rechecks the set and matching approval identities under the candidate row lock that migration `032` uses for appends and revocations. A failed check rolls back publication and any archive operation in that transaction. The database verifier readiness contract returns false until the independent verifier and approval writer are approved and implemented.

Authenticated Finance sessions can load the published V2 ruleset through the existing resolver. Governed calculations validate entitlement and input on the server, resolve the exact active or saved historical version, and read current review heads per request. The client receives calculation results without reviewer records or authorization tokens. Browser previews keep state income tax unavailable while a governed request is pending or unavailable. Current revocations remove state authorization on subsequent calls without mutating a historical ruleset or a saved scenario. Saved-scenario writes and comparisons use the same governed provider. The public calculator retains its embedded ruleset path.

Migrations `032` and `033` are unapplied. Synthetic application validation covers partial authorization, fail-closed rejection/revocation, saved-scenario comparisons, calculate API security, and debounced stale-response protection (`382/382` Finance + write-freeze tests PASS). The transactional SQL regression fixture (`lib/finance/taxRules/governedPublication.database.test.sql`) covers privilege restrictions, publication rejection/rollback, partial authorization, row locking, and revocation ordering, and requires a separately authorized disposable database with migrations `032` and `033` applied. No jurisdiction or new ruleset has been activated.

## FIN-01-TAX-018B.2D / 018B.2D.1 — Admin V2 jurisdiction review and publication readiness UI

The Admin Tax Rules Management V2 interface now exposes a read-only readiness endpoint (`GET /api/admin/tax-rules/[rulesetId]/jurisdiction-reviews/readiness`, `requireAdmin()`, `Cache-Control: no-store`) and a V2 governance panel inside `AdminTaxRulesManagement.tsx`. The UI separates Gate 1 (candidate-level official-source verification, migration `027`) from Gate 2 (per-jurisdiction independent reviewer approval, migrations `032`/`033`), shows exact publication blockers before publication, lists all 51 jurisdictions with evidence lineage, decision status, provenance, requested vs actual runtime authorization, expandable append-only history, and secure `PENDING`/`REJECTED`/`REVOKED` intake controls. Approval submission stays disabled until an approved independent verifier exists. When migrations `032`/`033` are unapplied, the endpoint reports `migrations_unavailable` and the panel degrades gracefully—displaying explicit migrations-unavailable copy for both decision history and reviewer provenance—without breaking existing Admin V2 upload, preview, import, verification, or historical workflows. An isolated DEV-only synthetic preview (`/dev/admin-v2-jurisdiction-review-preview`, strictly gated to `NODE_ENV === "development"`, with server-only cryptographic fixture construction in `adminV2JurisdictionPreviewFixture.ts`) supports Founder UI acceptance without database writes or runtime authorization. Founder UI acceptance of all five stages is complete for synthetic UI behavior and live Admin V2 visual inspection.

## FIN-01-TAX-018B.2F — Disposable PostgreSQL 17.6 integration validation

Migrations `032` and `033` were validated against an isolated disposable PostgreSQL `17.6` instance (`127.0.0.1:54399`, matching Supabase DEV `17.6.1.127`) across both the minimal prerequisite chain (`024, 025, 027, 032, 033`) and full Finance chain (`024–033`) with `ON_ERROR_STOP=1`. Both extended SQL regression fixtures (`jurisdictionReviews.database.test.sql`, `governedPublication.database.test.sql`) and the two-session concurrency harness (`scripts/finance/test-governed-publication-concurrency.mjs`) passed with zero defects in migrations `032` and `033`, confirming append-only `UPDATE`/`DELETE`/`TRUNCATE` enforcement, duplicate-root and competing-successor uniqueness, exact canonical/evidence SHA-256 and `reviewerAttested` checks, atomic publication rollback, RLS and `SET LOCAL ROLE anon/authenticated/service_role` enforcement, immutable payload preservation, and bidirectional two-session `FOR UPDATE` row-lock serialization between publication and revocation. Supabase DEV and PROD remain untouched; migrations `032` and `033` remain unapplied in DEV/PROD pending separate Founder authorization.

## FIN-01-TAX-018B.2H — Supabase DEV migrations 032/033 applied

Migrations `032` (`20261208150356`) and `033` (`20261208150513`) are now applied and verified exclusively on Supabase DEV (`vnhnagsuhisymougtoxs`, `31` applied migrations total), with `0` rows in `public.finance_tax_ruleset_jurisdiction_reviews`, `relrowsecurity = true`, `0` direct policies, `finance_jurisdiction_reviews_append_only` and `finance_tax_rulesets_governed_jurisdiction_publication` triggers active, exact `service_role`-only RPC grants, and `finance_jurisdiction_review_verifier_ready() = false`. Existing DEV baseline data (`1` imported `2026.1` ruleset, `1` verification, `5` saved scenarios / `1` bound, `1` revision, `2` legal acceptances) is unchanged. Supabase PROD remains untouched; independent reviewer verification remains disabled; `0/51` jurisdictions are runtime-authorized; candidate `2026.3` remains inactive.

## FIN-01-TAX-018B.3A.1 / 018B.3A.2 — Locked Two-Tier Tax Ruleset Release Governance

**Status:** Founder-approved and locked (documentation-only lock at baseline `aac9b79`). No schema migrations, runtime activation, or Calculator #1 UI changes are executed under `018B.3A.2`.

### 1. Two Separate, Truthful Authorization Modes
- **`TECHNICAL_FOUNDER_VERIFIED` (Tier 1 — Pre-Revenue Launch Mode, \$0 additional cost):** Evidence-driven official-source research, deterministic automated calculation benchmarks, internal second-pass technical cross-verification, and explicit administrator publication authorization. At the database constraint level, `independent_reviewer_id` **must remain `NULL`** so technical/Founder verification can never be misrepresented as independent professional tax certification.
- **`INDEPENDENT_PROFESSIONAL_ATTESTED` (Tier 2 — Future Post-Revenue Mode):** Retains full forward compatibility with paid external CPA/EA/tax attorney review and cryptographic attestation (`independent_reviewer_id IS NOT NULL AND independent_reviewer_id <> recorded_by_clerk_user_id`), preserving existing migration `032` separation-of-duties semantics without mutating historical Tier 1 records.

### 2. Mandatory Technical Verification Bundle Validation (Never Hash-Only)
- A caller-supplied SHA-256 hash alone **must never** authorize a jurisdiction.
- Server-side intake must load the actual committed Technical Verification Bundle artifact, recompute its canonical SHA-256, and verify exact equality against the submitted digest.
- Every bundle must bind:
  - Exact immutable ruleset (`taxYear`, `canonicalRulesetId`, `rulesetVersion`, `canonicalSha256`).
  - Exact jurisdiction code (`stateCode`).
  - Exact retained official-source evidence lineage (`evidenceArtifact.id`, `evidenceArtifact.path`, `evidenceArtifact.sha256` matching both the V2 packet and evidence registry).
  - Exact implementation revision (`gitCommitSha`).
  - Passing deterministic benchmark results, automated regression test results (`0` formula/parity defects), and explicit second-pass technical cross-verification results.
- Any fabricated, incomplete, stale, or mismatched bundle must fail closed and be rejected.

### 3. Separate Activation Controls & Migration Numbering
- Migration **`034`** is permanently assigned to Universal Disclaimer (`20261208120000_034_universal_legal_session_acceptances.sql`) and must not be reused.
- **Migration `035`** (future `FIN-01-TAX-018B.3B`) introduces `approval_mode`, Technical Verification Bundle columns/constraints, and the restricted Founder-verified approval RPC while leaving **both** authorization modes disabled (`technical_verifier_ready = false`, `professional_verifier_ready = false`).
- **Migration `036`** (future `FIN-01-TAX-018B.3D`, separately Founder-authorized) activates **only** `TECHNICAL_FOUNDER_VERIFIED` (`technical_verifier_ready = true`).
- `INDEPENDENT_PROFESSIONAL_ATTESTED` (`professional_verifier_ready`) remains **`false`** until its dedicated external reviewer roster and cryptographic attestation infrastructure are separately implemented and authorized.

### 4. Single-Administrator Architecture Preserved
- Reuse the existing `requireAdmin()` gate (`profiles.role = 'admin'`). The existing IMMIFIN administrator is the authorized publication authority.
- Do **not** introduce a separate Founder role, additional RBAC hierarchy, or new administrator permission structure.
- Preserve server-side evidence validation, `service_role`-only restricted RPC access, `IMMIFIN_WRITE_FREEZE`, `FOR UPDATE` row-lock serialization, append-only audit history, revocation (`REVOKED`), and fail-closed runtime authorization.

### 5. Locked Terminology (Documented for Future Use; Zero Calculator #1 UI Changes Here)
- **Customer-facing wording (locked):**
  > `"Tax estimates are based on our research of official government sources and reflect our understanding of applicable tax rules to the best of our knowledge."`
- **Internal Admin provenance label (locked):** `Technical Verification — Founder Authorized`.
- Neither customer-facing nor internal copy may imply independent professional CPA/EA/attorney certification under Tier 1.

### 6. Nationwide Production Release Objective & Locked Implementation Sequence
- **Wave 1 (9 no-income-tax states):** `AK, FL, NH, NV, SD, TN, TX, WA, WY` (evidence complete).
- **Wave 2 (10 evidence-ready taxing states):** `AR, CA, CT, DE, KS, ME, MN, MT, NE, NJ` (evidence complete).
- **Remaining 32 jurisdictions:** Preserve documented outstanding evidence requirements (`FIN-01-TAX-017D/E`) without repeatedly attempting blocked sources; unsupported or evidence-incomplete jurisdictions remain excluded (`Unavailable`, never `$0`).
- **Locked Implementation Sequence:**
  1. `FIN-01-TAX-018B.3B`: Author migration `035` (both modes disabled), Technical Verification Bundle generator & content-verifying server validator, runtime/service/readiness updates, disposable PostgreSQL `17.6` + full regression validation.
  2. `FIN-01-TAX-018B.3C`: Admin V2 Technical Verification approval controls (`requireAdmin()`, `Technical Verification — Founder Authorized` provenance badge, full bundle content validation preflight) + Founder localhost acceptance.
  3. `FIN-01-TAX-018B.3D`: Separately authorized DEV apply of migration `035` + activation migration `036` (activating **only** `TECHNICAL_FOUNDER_VERIFIED` in DEV) + Wave 1 (9) & Wave 2 (10) DEV end-to-end validation.
  4. `FIN-01-TAX-017D/E` & Release Gates: Complete remaining 32 jurisdictions, generate full 51-jurisdiction Technical Verification Bundle, and complete mandatory production release gates (`AGENTS.md §12`).

## FIN-01-TAX-018B.3B — Technical Verification & Governance Infrastructure Implemented

Authored forward-only migration `035` (`supabase/migrations/20261209090000_035_finance_tax_ruleset_tiered_approval_governance.sql`, unapplied in DEV/PROD), deterministic Technical Verification Bundle contract & content validator (`lib/finance/taxRules/technicalVerificationBundle.ts`), CLI bundle generator (`scripts/finance/generate-technical-verification-bundle.mjs`), and two-tier governance integration across `adminTaxRulesJurisdictionReviews.ts`, `governedJurisdictionPublication.ts`, `publishedTrustedTaxAuthorization.ts`, `adminV2JurisdictionReadiness.ts`, and `writeFreeze.ts`. Both authorization modes remain disabled (`finance_jurisdiction_review_technical_verifier_ready() = false`, `finance_jurisdiction_review_professional_verifier_ready() = false`). Validated on disposable PostgreSQL `17.6` (`tieredGovernance.database.test.sql` PASS, exit code `0`), complete Finance + write-freeze regression suite (`391/391` PASS across `57` files), `tsc --noEmit` (`0` errors), and scoped `next lint` (`0` errors/warnings). **Security boundaries & limitations:** Postgres validates full bundle payload structure, lineage bindings, and non-null `verification_bundle_sha256` format, while exact canonical SHA-256 recomputation over the bundle payload runs in the trusted server-only validator (`validateTechnicalVerificationBundleForJurisdiction`) using `requireAdmin()` and is independently re-verifiable offline from stored `verification_bundle_payload` JSONB. No jurisdiction is runtime-authorized; DEV and PROD remain untouched.

## FIN-01-TAX-018B.3C — Admin V2 Technical Verification Approval Controls Implemented

Extended the existing Admin Tax Rules Management V2 review panel (`AdminTaxRulesV2JurisdictionReviewPanel.tsx`) and readiness evaluator (`adminV2JurisdictionReadiness.ts`) without creating a separate admin module. Added browser-safe bundle contract types/constants (`technicalVerificationBundleTypes.ts`) and two `requireAdmin()` API endpoints under the existing jurisdiction-reviews namespace: read-only `POST /api/admin/tax-rules/[rulesetId]/jurisdiction-reviews/technical-approval/preflight` (validating actual Technical Verification Bundle JSON contents, canonical SHA-256, ruleset binding, evidence lineage, benchmarks, regression suite, and second-pass cross-check with zero DB writes) and write-freeze-protected `POST /api/admin/tax-rules/[rulesetId]/jurisdiction-reviews/technical-approval` (supporting individual and evidence-ready bulk subsets, pre-validating every selected jurisdiction before invoking `record_technical_finance_jurisdiction_approval`). The UI displays separate Tier 1 (`Technical Verification — Founder Authorized`) and Tier 2 (`Independent Professional Attested`, disabled) readiness states, jurisdiction-level verification metadata and limitations, and keeps approval controls disabled whenever migrations are unavailable, technical authorization is disabled, any gate fails, or bundle contents fail validation. Extended `/dev/admin-v2-jurisdiction-review-preview` with 7 isolated synthetic scenarios covering the full lifecycle in browser memory. Validated with `394/394` Finance + write-freeze tests PASS (`58` files), `tsc --noEmit` (`0` errors), scoped `next lint` (`0` errors/warnings), and localhost `http://localhost:3000` HTTP `200` (`/dev/admin-v2-jurisdiction-review-preview` protected by Clerk `auth.protect()` for signed-in Founder acceptance). Migration `035` remains unapplied; migration `036` is not authored; `0/51` jurisdictions are runtime-authorized; DEV and PROD remain untouched.
