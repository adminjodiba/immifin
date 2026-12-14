# IMMIFIN Annual Tax Rules Administration Design

> **Supersession Notice (`FIN-ARCH-002`, 2026-12-13):** This V1 (`025–027`) operating design is preserved as historical baseline documentation. For the implemented **V2 schema, two-tier jurisdiction governance (`032–037`), committed technical verification bundles, and Production `2026.5` (`45/51`) baseline**, see [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md), [FIN-01-ARCH-001](./Architecture/FIN-01-ARCH-001-ANNUAL-TAX-RULES-ARCHITECTURE-REVIEW.md), and [ADR-FIN-01-TAX-018A](./Architecture/ADR-FIN-01-TAX-018A-STATE-INCOME-TAX-RUNTIME-AUTHORIZATION.md).

| Field | Value |
|---|---|
| **Document** | Annual Tax Rules Administration Design |
| **Task** | FIN-01-009A |
| **Status** | **Design and operating procedure — Admin UI/server workflow implementation is planned, not authorized by this document alone** |
| **Date** | 2026-11-03 |
| **Scope** | Annual W-2 federal income/payroll tax rules administration and official-source evidence workflow |
| **Related product authority** | [`FINANCE_PRODUCT_DESIGN.md`](./FINANCE_PRODUCT_DESIGN.md) and [`FIN-01-006_TAKE_HOME_PAY_SAVINGS_PROPOSED_ADDENDUM.md`](./FIN-01-006_TAKE_HOME_PAY_SAVINGS_PROPOSED_ADDENDUM.md) |
| **Related persistence/provenance design** | [`FIN-01-007_SAVED_SCENARIOS.md`](./FIN-01-007_SAVED_SCENARIOS.md) and migrations `025`–`027` |

> **Purpose.** This is the permanent source-of-truth operating design for how IMMIFIN administrators collect, prepare, upload, validate, verify, approve, publish, and retain annual tax rules. It governs an annual rules process; it does not alter an immutable packet, approve a tax value, create an Admin UI, execute a migration, record evidence, or publish a ruleset.

> **Source rule.** Government publications are the source of tax values. They do not provide a ready-made IMMIFIN JSON file. IMMIFIN must prepare a canonical annual JSON packet from government publications, retain its cited sources, validate it structurally, and independently verify it before publication.

---

## 1. Authority, scope, and non-goals

### 1.1 Scope

This design applies to the `us-w2-income-payroll` ruleset used by the Take-Home Pay & Savings calculator for annual federal income-tax and payroll-tax assumptions, plus the supported state **individual W-2 wage-income-tax** treatments.

The annual packet includes:

- Federal standard deductions and progressive brackets for `single`, `marriedFilingJointly`, `marriedFilingSeparately`, and `headOfHousehold`.
- Employee Social Security, regular Medicare, and Additional Medicare parameters.
- A limited supported-state registry where the current canonical schema represents `individualWageIncomeTax: "none"`.
- Effective dates, packet identity/version, official-source references, and canonical/source hashes.

### 1.2 Out of scope

This document does not make the calculator a complete tax return or payroll system. Unless a later approved schema/design expands scope, it excludes:

- Credits, itemized deductions, AMT, self-employment tax, non-W-2 earnings, and retirement/HSA/payroll benefit deductions.
- State tax calculation where the packet schema does not model a state tax formula.
- Local tax, paid-leave, workers' compensation, unemployment-insurance, employer payroll taxes, garnishments, or benefit premiums.
- Legal, payroll, or tax advice.

### 1.3 Income tax is not every payroll deduction

The state treatment in this ruleset answers only: **does the state impose an individual income tax on ordinary W-2 wage income that this V1 ruleset models?**

It must not treat employer unemployment insurance, workers' compensation, paid leave, business excise taxes, employer reporting obligations, or local payroll assessments as employee state income-tax withholding. For example, a state unemployment-tax portal may describe employer registration, wage reports, rates, and payments; that is not itself evidence of an employee state wage-income tax.

---

## 2. Status: implemented contracts versus planned administration

### 2.1 Implemented/reviewed code and migration contracts

The following contracts exist in the worktree and define the required future Admin integration shape. Their presence does not mean a migration has been executed or an Admin page exists.

| Capability / contract | Current contract |
|---|---|
| Canonical packet schema | `lib/finance/taxRules/types.ts` defines `CanonicalTaxRuleset`, the fixed four filing statuses, integer cents, basis points, source references, and state wage-tax treatment entries. |
| Structural validation | `lib/finance/taxRules/validate.ts` rejects unknown/missing fields, invalid dates/identities, malformed sources, non-integer cents/rates, malformed brackets, and unsupported state treatment shapes. |
| Canonical hash | `lib/finance/taxRules/canonical.ts` deterministically sorts object keys and hashes the canonical serialized payload. |
| Existing 2026 packet | `lib/finance/taxRules/packets/us-w2-income-payroll-2026.json` is the immutable source packet under review; its values must not be edited to repair a citation. |
| Import/resolution service | `lib/finance/taxRules/taxRulesetService.ts` uses service-role RPCs for import, published resolution, historical resolution, publication, archival, and provenance backfill. |
| Immutable ruleset storage | Migration `025` defines `public.finance_tax_rulesets`, immutable canonical/source fields, hash checks, lifecycle constraints, historical lookup, and service-role-only controlled RPCs. |
| Published resolver | Migration `026` resolves zero-or-one `published` annual ruleset row by ruleset key and tax year. |
| Evidence/publication gate | Migration `027` defines append-only official-source verification evidence, exact report shape, evidence hashing, and a publication gate requiring current passed evidence matching both immutable hashes. |
| Saved Scenario provenance | Migration `025` and FIN-01-007 preserve/associate Take-Home Pay Saved Scenarios with tax-rule provenance; historical records must stay reproducible. |

### 2.2 Planned functionality — not implemented by this document

The following are required future capabilities, but are not created or authorized here:

- An Admin navigation entry, Admin page, server routes/actions, upload form, preview, comparison view, evidence editor, and explicit publish confirmation.
- A production-ready authorization boundary around the future UI that calls the privileged ruleset RPCs only after server-side administrator authorization.
- A generalized upload/import path. The current service import is specifically named `importReviewed2026TaxRuleset` and is seed-oriented; a future annual Admin workflow must not simply reuse a hard-coded 2026 import path as its final design.
- A user-facing calculator integration that resolves and consumes published database rules by year.
- Full official-state-source coverage for the supported no-income-tax-state set.
- AI-assisted collection. Any AI use remains optional and cannot publish or approve a ruleset.

---

## 3. Required annual workflow

The operating sequence is mandatory. No stage may be silently skipped, and no unresolved item may be converted into a passed approval.

```text
Government sources
  → annual JSON preparation
  → Admin upload
  → structural validation
  → year-over-year comparison
  → import
  → official-source verification
  → explicit publication
  → calculator consumption
```

### 3.1 Government-source collection

An administrator/reviewer starts with primary government publications for the target year. Capture the authority, title, exact section/table/citation, official URL, publication date when available, retrieval date, and a value-by-value extraction worksheet.

The worksheet must distinguish:

1. **Value authority:** the government publication that supplies the numeric/legal tax value.
2. **Packet representation:** the conversion of dollars to integer cents and percentages to integer basis points.
3. **Evidence authority:** the reviewed official source reference included in the verification report.

Third-party tax sites, calculators, search snippets, or AI summaries may be used only to help locate a primary source. They are not authoritative evidence for approval.

### 3.2 Annual JSON preparation

Prepare a new packet with a unique canonical ruleset ID/version and a target-year effective period. Do not edit a previously imported/published packet in place. This same immutability requirement extends equally to **embedded application rulesets** (`lib/finance/takeHomePay/rulesets/`) once exposed to users or referenced by any saved scenario (e.g., `2026.1` and `2026.2`): never mutate an exposed or scenario-referenced embedded ruleset's payload or provenance in place — introduce new or revised parameters only on a newly identified inactive candidate version (e.g., `2026.3`) and require explicitly bound, tax-year-compatible ruleset provenance at evaluation time with zero implicit fallback to the latest embedded ruleset.

The packet must conform exactly to `CanonicalTaxRuleset`:

- `schemaVersion: 1` unless a separately approved schema migration changes it.
- `rulesetKey: "us-w2-income-payroll"`.
- A valid `id`, `taxYear`, `version`, `effectiveStart`, and `effectiveEnd` contained within that tax year.
- `sources` entries with `authority`, `title`, `citation`, `url`, `publishedDate`, and `notes`.
- Dollar amounts represented in **integer cents** and rates represented in **integer basis points**.
- Every one of the four filing statuses represented for deductions, brackets, and Additional Medicare thresholds.
- Exactly one open-ended top bracket (`upToCents: null`) at the end of each bracket list.
- State entries only where the canonical schema supports the treatment and the annual source documentation is adequate.

The preparer must calculate both:

- the deterministic canonical payload SHA-256; and
- the uploaded source-file SHA-256.

The file’s supplied `sources` are packet metadata. They do not by themselves constitute passed official-source verification.

### 3.3 Admin upload and structural validation

The future Admin workflow accepts a JSON file as untrusted input, parses it without executing it, runs the same canonical structural validator, and presents all validation failures by JSON path.

Structural validation is a necessary but insufficient gate. A structurally valid packet may still contain incorrect values, stale sources, unsupported state claims, or misleading citations.

On validation failure:

- Do not import.
- Do not create a published candidate.
- Show safe, actionable errors without exposing service-role keys, raw database diagnostics, or another user's data.
- Preserve no partially imported payload.

### 3.4 Year-over-year comparison

Before import, compare the candidate against the currently published ruleset for the preceding available tax year and any existing candidate for the same key/year.

The preview must show, at minimum:

- identity, tax year, version, effective period, schema version, canonical/source hashes;
- deductions by filing status;
- each bracket boundary and rate by filing status;
- payroll rates, wage base, and Additional Medicare thresholds;
- supported-state additions/removals/changed source references;
- source/citation changes; and
- lifecycle/history implications if a published version exists.

The comparison is a review aid, not an authorization to infer unchanged values. Every candidate-year value still requires its own official source support.

### 3.5 Import

Only a server-side, authorized Admin operation may call the controlled `import_finance_tax_ruleset(...)` RPC. The database stores immutable packet/source fields and begins the candidate in `imported` status.

Import must reject duplicates by the database identity constraint `(ruleset_key, tax_year, version)`. A duplicate response must identify the conflict safely and offer a history/compare route; it must never overwrite an existing immutable payload.

### 3.6 Official-source verification

After import, an authorized reviewer conducts a source-to-value audit against primary government sources. Verification is separate from structural validation.

Migration `027` requires evidence that:

- is append-only;
- is bound to the imported ruleset's exact `canonical_sha256` and `source_sha256`;
- has `verification_scope = "official_source"`;
- has status `passed` only when findings are empty; and
- has status `failed` when findings are present.

The exact `evidence_report` JSONB object has **four and only four** top-level keys:

```json
{
  "summary": "string",
  "methodology": "string",
  "reviewedSources": [
    {
      "authority": "string",
      "title": "string",
      "citation": "string",
      "url": "string or null",
      "publishedDate": "string or null"
    }
  ],
  "findings": [
    {
      "code": "string",
      "severity": "adverse or blocking",
      "summary": "string"
    }
  ]
}
```

The reviewer-recorded evidence SHA-256 must equal PostgreSQL's `encode(extensions.digest(evidence_report::text, 'sha256'), 'hex')`. Reviewer attribution is the authenticated administrator's Clerk user ID recorded in the controlled verification operation. Authorization and attribution record who performed the action; they do not claim that a particular person personally reviewed a source unless the evidence/audit record says so.

### 3.7 Explicit publication

Publication is a separate confirmation step, never an import side effect.

The future Admin screen must require an explicit confirmation that shows the candidate tax year/version, hashes, official-source verification status, and the publication effect. The server must then authorize the administrator and invoke `publish_finance_tax_ruleset(...)`.

The database publication gate permits publication only when the candidate:

1. is still `imported`;
2. has a current official-source verification with status `passed`; and
3. has evidence hashes matching the candidate's exact immutable canonical and source hashes.

For one ruleset key/tax year, publication archives the previous published row atomically and records archival/publication actors and timestamps. It must never silently select a different candidate or silently fall back to packet defaults.

### 3.8 Calculator consumption

The calculator may consume only the published annual ruleset resolved by `resolve_published_finance_tax_ruleset(rulesetKey, taxYear)` through a server-controlled path.

If no published ruleset exists, the result must be explicit (`unavailable`, `unsupported`, or another approved calculation-foundation status). It must not calculate with a guessed zero tax, a stale packet, an imported-but-unpublished candidate, or a silently substituted year.

The resolved canonical ruleset is adapted by `toTakeHomePayTaxRuleset`, preserving ruleset ID/version/source provenance. Results and Saved Scenarios must retain the exact ruleset identity/version used.

---

## 4. Exact 2026 source-collection procedure

This section is a reproducible procedure for the existing 2026 packet. It does not retroactively replace its immutable source note or claim that the outstanding state evidence is complete.

### 4.1 Federal income-tax brackets and standard deductions

1. Retrieve IRS **Internal Revenue Bulletin 2025-45**, which includes **Revenue Procedure 2025-32** (dated November 3, 2025):
   - `https://www.irs.gov/irb/2025-45_IRB`
2. Record the exact mapping below. Do not use the packet's legacy section references of `§4.01` and `§4.14` for these values.
   - Single: §3.01, Table 1.
   - Married Filing Jointly: §3.01, Table 2.
   - Married Filing Separately: §3.01, Table 3.
   - Head of Household: §3.01, Table 4.
   - Basic standard deductions: §4.06(1).
3. Transcribe each table boundary in dollars, convert it to cents, and encode rates in basis points.
4. Check every value against a year-over-year comparison; confirm that the final bracket is open-ended.

#### 2026 verified federal values

| Filing status | 10% through | 12% through | 22% through | 24% through | 32% through | 35% through | 37% over | Standard deduction |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Single | $12,400 | $50,400 | $105,700 | $201,775 | $256,225 | $640,600 | $640,600 | $16,100 |
| Married Filing Jointly | $24,800 | $100,800 | $211,400 | $403,550 | $512,450 | $768,700 | $768,700 | $32,200 |
| Married Filing Separately | $12,400 | $50,400 | $105,700 | $201,775 | $256,225 | $384,350 | $384,350 | $16,100 |
| Head of Household | $17,700 | $67,450 | $105,700 | $201,750 | $256,200 | $640,600 | $640,600 | $24,150 |

The “37% over” column is the preceding threshold; it is encoded as the final bracket with `upToCents: null` and `rateBasisPoints: 3700`.

### 4.2 Social Security and regular Medicare

Collect and retain both an SSA source, where accessible, and the current IRS operational source used for calculator support.

1. Use the SSA Office of the Chief Actuary contribution-and-benefit-base material for the 2026 Social Security taxable maximum. Start at:
   - `https://www.ssa.gov/oact/cola/cbb.html`
2. Cross-check current payroll withholding guidance at IRS Topic No. 751:
   - `https://www.irs.gov/taxtopics/tc751`
3. Record that the 2026 employee Social Security rate is **6.2%** (`620` basis points) and the wage base is **$184,500** (`18,450,000` cents).
4. Record that the regular employee Medicare rate is **1.45%** (`145` basis points) and that regular Medicare has no wage-base limit.

### 4.3 Additional Medicare Tax

1. Retrieve the IRS Form 8959 instructions:
   - `https://www.irs.gov/instructions/i8959`
2. Record the Additional Medicare Tax rate of **0.9%** (`90` basis points).
3. Record the taxpayer filing-status thresholds:

| Filing status | Additional Medicare threshold |
|---|---:|
| Single | $200,000 |
| Married Filing Jointly | $250,000 |
| Married Filing Separately | $125,000 |
| Head of Household | $200,000 |

4. Separately retain the withholding rule from IRS Topic No. 751: an employer begins withholding the 0.9% Additional Medicare Tax on wages above **$200,000** paid to an individual employee in the calendar year, without regard to that employee's filing status. Employer withholding mechanics must not be confused with the taxpayer filing-status thresholds used for liability calculation.

### 4.4 State W-2 wage-income-tax treatment

For each state, the reviewer must obtain a current official state agency or state statutory source that directly supports the narrow claim about individual ordinary W-2 wage income. Capture an official URL, title, citation, publication/update date where shown, retrieval date, and any limitation.

Required state set: **AK, FL, NV, NH, SD, TN, TX, WA, WY**.

| State | 2026 packet treatment | 2026 independent-source status | Collection instruction |
|---|---|---|---|
| AK | `none` | **Pending verification** | Obtain a direct Alaska state tax/revenue or statutory authority for individual wage-income treatment. Do not rely only on a list of state tax programs. |
| FL | `none` | **Pending verification** | Obtain a direct Florida state tax/revenue or statutory authority for individual wage-income treatment. Separate reemployment/employer taxes from individual income tax. |
| NV | `none` | **Pending verification** | Obtain a direct Nevada Department of Taxation or statutory authority for individual wage-income treatment. Do not infer solely from the department's tax-type menu. |
| NH | `none` | **Pending verification** | Obtain current New Hampshire DRA authority distinguishing wage income from any interest/dividends tax treatment and confirming target-year applicability. |
| SD | `none` | **Pending verification** | Obtain a direct South Dakota DOR or statutory authority for individual wage-income treatment, rather than merely a general tax listing. |
| TN | `none` | **Pending verification** | Obtain current Tennessee Department of Revenue or statutory authority confirming the treatment after the Hall income-tax repeal; separate employer unemployment obligations. |
| TX | `none` | **Pending verification** | Obtain a direct Texas Comptroller or statutory authority for individual wage-income treatment; business/franchise taxes are not individual wage-income tax. |
| WA | `none` | **Verified for 2026** | Use Washington DOR: `https://dor.wa.gov/taxes-rates/income-tax`. Record that Washington does not currently have an individual income tax. The announced new 9.9% tax begins January 1, 2028, so it is not a 2026 W-2 wage-income-tax value. |
| WY | `none` | **Pending verification** | Obtain a direct Wyoming tax/statutory authority for individual wage-income treatment. The Wyoming DWS employer UI page (`https://dws.wyo.gov/dws-division/unemployment-insurance/employers/`) documents employer unemployment-tax administration and is not, by itself, full individual-income-tax evidence. |

**2026 audit constraint.** FIN-01-008H1 found the federal values above and Washington treatment independently supported, but the eight other states—AK, FL, NV, NH, SD, TN, TX, and WY—still lacked complete independent primary-source documentation in the audit evidence. They remain pending. A future reviewer must either complete those state records or record blocking findings and leave verification failed. No source should be invented and no full approval should be claimed while they remain unresolved.

---

## 5. Admin design requirements

### 5.1 Admin-only navigation and server authorization

The future Finance Tax Rules area is visible only within the protected Admin experience. Hiding a navigation item is not authorization.

Every read or state-changing server operation must:

1. establish the authenticated Clerk user on the server;
2. use the existing server-side `requireAdmin()` authorization convention;
3. derive the administrator identity from the authenticated session, never a browser-supplied Clerk ID;
4. use the server-only Supabase service-role client only after authorization; and
5. maintain an audit trail appropriate to the action.

Direct browser access to service-role credentials, tables, or ruleset RPCs is prohibited. Migrations `025`–`027` revoke direct table/RPC access from browser roles and reserve controlled ruleset operations for `service_role`.

### 5.2 Upload, validation, and preview

The Admin page must provide:

- JSON file selection/drop zone with size/type safeguards;
- a non-persistent structural validation preview;
- a readable identity/hash/source summary;
- JSON-path errors for rejected input;
- a year-over-year differences view before import;
- a clear distinction between **structurally valid** and **officially verified**; and
- no implicit submission on file selection.

The UI must not make a packet look approved because it parses successfully. It must identify source verification as incomplete/failed until an evidence record meeting migration `027` exists and passes.

### 5.3 Lifecycle, history, and duplicate handling

The lifecycle presented in Admin must match migrations `025`–`027` exactly:

| Status | Meaning | Admin behavior |
|---|---|---|
| `imported` | Immutable candidate successfully structurally imported; not yet published | Show compare, source-verification state, and publish eligibility. |
| `published` | Current consumable ruleset for the key/year | Show immutable details, evidence, publication metadata, and historical links. |
| `archived` | Former published version superseded by a later publication | Show read-only provenance and successor relationship. |
| `failed` | Unresolved lifecycle state permitted by migration constraints | Show safe failure context and prohibit publication. |

Duplicate identity/version errors must be explicit. The system must not overwrite canonical payloads, source references, hashes, or evidence. Correction means preparing/importing a new version or recording a new append-only verification determination where migration rules permit it.

### 5.4 Official-source evidence and reviewer attribution

The verification screen must show:

- the exact candidate identity and both immutable hashes;
- source-to-value audit rows, including official URL, authority, citation, publication date where verifiable, expected value, packet value, and PASS/FAIL;
- adverse and blocking findings;
- the exact four-key evidence JSONB preview;
- the database-generated evidence SHA-256;
- verification status (`passed` or `failed`); and
- the authenticated reviewer Clerk user ID and timestamp recorded by the controlled operation.

Reviewers must be able to record a failed determination with adverse/blocking findings. The screen must not pressure reviewers to remove a finding merely to enable publication.

### 5.5 Explicit publication confirmation and safe errors

The publish action must be a separate confirmation dialog/action. It must state that publishing makes this candidate the calculator-consumable ruleset for its key/year and archives the previously published one for that key/year, if any.

Publication errors must be safe and actionable. In particular, surface the semantic condition without disclosing secrets:

- missing official-source verification;
- failed, superseded, or hash-mismatched verification;
- ruleset not found/not imported;
- duplicate identity/version;
- authorization failure; or
- transient server/database failure.

There is no silent fallback to another ruleset, hard-coded 2026 values, a previous year, or a draft file.

### 5.6 Saved Scenario provenance preservation

Historical Saved Scenarios must remain tied to their original tax context. Future Admin actions must not rewrite a scenario merely because a new annual ruleset is published.

The system must preserve:

- scenario input tax year;
- deterministic calculation provenance (`rulesetId`, `rulesetVersion`);
- the scenario's `tax_ruleset_id` association where established; and
- the ability to resolve historical ruleset records for reproducibility.

The migration-025 provenance backfill is exact-match only: unmatched scenarios remain unmatched for review. The Admin workflow must never relabel or silently backfill an unmatched scenario using a merely similar annual rule.

---

## 6. Implementation phases

### Phase A — Admin page and secure server-side workflows

**Goal:** Build the administrator-only annual-rules operating surface without changing calculator consumption behavior until the relevant ruleset is explicitly published.

Required work:

- Admin navigation and server authorization.
- JSON upload, same-validator structural preview, hashes, and year-over-year comparison.
- Controlled import, history display, official-source evidence editor/validator, failed-evidence support, and explicit publish confirmation.
- Server-side mapping to migrations `025`–`027` RPCs, including safe error translation and Admin audit events.
- Tests for authorization, malformed uploads, duplicate handling, immutable history, failed evidence, hash mismatch, and denied publication.

**Exit gate:** Product Owner approval, migration/environment approval where applicable, and end-to-end non-production verification that a passed evidence record—not UI state—enables publication.

### Phase B — Calculator integration with published annual rules

**Goal:** Make the deterministic calculator resolve only the published ruleset for the requested year and preserve provenance in results/Saved Scenarios.

Required work:

- Server-side published ruleset resolution by key/year.
- Explicit unavailable/unsupported behavior when no published annual rule exists.
- Conversion using `toTakeHomePayTaxRuleset` and retention of exact provenance.
- Deterministic fixtures at every filing-status, bracket, deduction, wage-base, and Additional Medicare boundary.
- Historical scenario resolution/recalculation policy that preserves the original ruleset context.

**Exit gate:** Approved deterministic calculation and provenance tests, security review, and product approval for calculator behavior.

### Phase C — Optional AI-assisted annual source collection

**Goal:** Reduce administrative research effort without transferring authority to AI.

AI may assist with locating government pages, extracting candidate tables into a worksheet, detecting year-over-year differences, and preparing a reviewer checklist. It may not:

- manufacture citations, values, publication dates, or evidence;
- mark a source reviewed;
- sign or attribute a human review;
- record evidence; or
- import/publish a ruleset.

Every AI-derived candidate remains untrusted until a human administrator independently checks the underlying primary government publication, enters/approves the evidence, and passes the same migration-027 gate.

---

## 7. Approval gates and operating checklist

### 7.1 Annual preparation checklist

- [ ] Target tax year and effective dates are correct.
- [ ] New immutable ID/version prepared; no old packet is edited in place.
- [ ] All source-reference fields are complete and cite primary government authorities.
- [ ] Dollar values use integer cents; rates use integer basis points.
- [ ] All four filing statuses are present for deductions, brackets, and Additional Medicare thresholds.
- [ ] Every bracket list ends in exactly one open-ended bracket.
- [ ] State treatment evidence is direct, current, and distinguishes income tax from other employer/payroll obligations.
- [ ] Structural validation passes.
- [ ] Year-over-year review is completed.

### 7.2 Verification checklist

- [ ] Candidate canonical/source hashes match the imported ruleset.
- [ ] Every audited value has an official source-to-value comparison.
- [ ] Source publications, citations, URLs, and dates are captured when verifiable.
- [ ] Every discrepancy is recorded as adverse or blocking; no finding is suppressed.
- [ ] Evidence report has exactly the four migration-027 keys.
- [ ] Evidence SHA-256 is generated using PostgreSQL `extensions.digest(report::text, 'sha256')`.
- [ ] The authorized reviewer attribution is derived server-side.
- [ ] Verification is `passed` only with zero findings; otherwise it is `failed`.

### 7.3 Publication checklist

- [ ] Candidate status is `imported`.
- [ ] Current official-source verification is `passed`.
- [ ] Verification hashes match the candidate hashes.
- [ ] Administrator has reviewed the year/version/hash impact and explicitly confirmed publication.
- [ ] Publication result and resulting archived predecessor, if any, are visible in history.
- [ ] Calculator/Saved Scenario integration release is separately approved where not yet implemented.

---

## 8. 2026 known limitations and decision record

1. The existing 2026 immutable packet source note cites Rev. Proc. 2025-32 / IRB 2025-45 with incorrect internal sections for brackets/deductions. The corrected mapping is §3.01 Tables 1–4 for bracket schedules and §4.06(1) for basic standard deductions. Do not mutate the immutable packet merely to repair that note.
2. FIN-01-008H1 independently verified the listed 2026 federal parameters and Washington's 2026 individual-income-tax treatment.
3. AK, FL, NV, NH, SD, TN, TX, and WY remain **pending independent state-primary-source verification** for the narrow W-2 wage-income-tax claim. This is a blocking issue for a fully passed 2026 official-source verification.
4. FIN-01-008H1 could not complete database-side validation/evidence hashing because the DEV service-role read-only request lacked required `finance_tax_rulesets` table privileges. That environment/privilege condition must be corrected before an actual evidence record can be truthfully validated and recorded.
5. An active administrator authorization record confirms role/status only. It must never be represented as proof that the person personally reviewed or approved a tax audit.

---

## 9. References

### IMMIFIN contracts

- `lib/finance/taxRules/packets/us-w2-income-payroll-2026.json`
- `lib/finance/taxRules/types.ts`
- `lib/finance/taxRules/validate.ts`
- `lib/finance/taxRules/canonical.ts`
- `lib/finance/taxRules/taxRulesetService.ts`
- `lib/finance/taxRules/toTakeHomePayRuleset.ts`
- `supabase/migrations/20261102090000_025_finance_tax_rulesets.sql`
- `supabase/migrations/20261103090000_026_finance_tax_ruleset_published_resolver.sql`
- `supabase/migrations/20261104090000_027_finance_tax_ruleset_source_verification_gate.sql`
- `docs/FIN-01-006_TAKE_HOME_PAY_SAVINGS_PROPOSED_ADDENDUM.md`
- `docs/FIN-01-007_SAVED_SCENARIOS.md`

### Government sources for 2026 collection

- IRS Internal Revenue Bulletin 2025-45 / Rev. Proc. 2025-32: `https://www.irs.gov/irb/2025-45_IRB`
- IRS Topic No. 751 — Social Security and Medicare withholding rates: `https://www.irs.gov/taxtopics/tc751`
- IRS Instructions for Form 8959 — Additional Medicare Tax: `https://www.irs.gov/instructions/i8959`
- SSA Contribution and Benefit Base: `https://www.ssa.gov/oact/cola/cbb.html`
- Washington Department of Revenue — Income tax: `https://dor.wa.gov/taxes-rates/income-tax`
- Wyoming Department of Workforce Services — Unemployment Insurance Employers (employer-UI distinction only; not sufficient individual-income-tax proof): `https://dws.wyo.gov/dws-division/unemployment-insurance/employers/`

---

## 10. Next implementation checkpoint

**Checkpoint: FIN-01-009B — Admin annual tax-rules workflow implementation approval.**

Before implementation begins, Product Owner/technical approval must explicitly authorize Phase A and resolve:

1. the final Admin route/navigation placement and Admin audit-event contract;
2. server-side `requireAdmin()` authorization and service-role invocation design for each controlled RPC;
3. the generalized annual upload/import API replacing the current 2026 seed-specific import path;
4. a non-production database/migration plan and a read-only validation path that can execute the migration-027 evidence validation and database-side SHA-256 calculation;
5. completion or explicit deferral/removal of the eight pending state treatment claims; and
6. the test plan for import, verification, publication, archival, and Saved Scenario provenance.

No Admin UI, API, database change, evidence recording, publication, calculator integration, commit, push, merge, or Production action is authorized by this document.