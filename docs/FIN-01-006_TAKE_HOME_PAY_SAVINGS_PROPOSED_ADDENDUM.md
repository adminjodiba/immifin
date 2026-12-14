# FIN-01-006 — Take-Home Pay & Savings Calculator
## Proposed Implementation-Ready Specification Addendum

> **Historical Notice (`FIN-ARCH-002`, 2026-12-13):** This document is preserved as a historical pre-implementation addendum. Calculator #1 is now **Production LIVE**; for the authoritative as-built specification, see [FINANCE_CALCULATOR_01_DESIGN.md](./FINANCE_CALCULATOR_01_DESIGN.md) and [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md).

| Field | Value |
|---|---|
| **Document** | FIN-01-006 Take-Home Pay & Savings Calculator — Proposed Addendum |
| **Status** | **PROPOSED — pending Product Owner approval; implementation is not authorized** |
| **Date** | 2026-10-23 |
| **Scope** | Documentation only; resolves the implementation contract proposed for Calculator #1 |
| **Canonical parent** | [`FINANCE_PRODUCT_DESIGN.md`](./FINANCE_PRODUCT_DESIGN.md) |
| **Related architecture** | [`PUBLIC_VISITOR_ACCESS_ARCHITECTURE.md`](./PUBLIC_VISITOR_ACCESS_ARCHITECTURE.md), `lib/finance/calculationFoundation.ts`, `lib/subscription/capabilities.ts` |

> This addendum does **not** alter, supersede, or retroactively approve historical decisions in `FINANCE_PRODUCT_DESIGN.md`. The parent design remains the canonical product/UX source. This document records the locked decisions supplied at the FIN-01-006 Final Specification Approval Checkpoint and identifies all remaining recommendations as **PROPOSED**.

> This document does **not** authorize calculator UI, tax-engine, persistence, route, middleware, entitlement, billing, API, or AI implementation.

---

## 1. Authority and interpretation

1. The parent design's approved entitlement matrix governs behavior. The approved PNGs govern visual direction and tier progression.
2. Screenshot amounts, dates, city examples, decorative copy, and generated details are not calculation defaults or authoritative tax rules.
3. The existing Finance calculation foundation is the required contract direction for a future engine: integer-cent arithmetic, explicit calculation metadata/ruleset provenance, and `invalid`, `unavailable`, and `unsupported` result states.
4. Existing `Free`, `Pro`, and `Power` tiers are centrally capability-based. A future implementation must use shared capabilities and server-side authorization rather than scattered tier-string comparisons.
5. Where this document says **Locked**, it records a Product Owner decision supplied by this checkpoint. Where it says **Proposed**, it remains pending approval.

---

## 2. Locked decisions

The following are approved for FIN-01-006:

1. **2026 is the initial calculation year.** Every later tax year must use its own official brackets, deductions, and applicable thresholds.
2. Historical tax rules must remain versioned and reproducible.
3. **Visitor and Free:** exactly one W-2 earner.
4. **Pro and Power:** up to two W-2 earners.
5. Pro/Power annual household gross income is the sum of the individual W-2 incomes.
6. Social Security and regular Medicare tax are calculated for each earner using that earner's applicable wage base.
7. Additional Medicare liability uses the applicable filing-status and combined-income rules.
8. Visitor/Free income label is **Annual W-2 Income**.
9. Pro/Power provide individual W-2 income inputs and automatically calculate **Annual Household Income**.
10. The four approved Public, Free, Pro, and Power visual designs are preserved.

---

## 3. Tier specification

### 3.1 Tier inputs

| Input / behavior | SEO Public visitor | Free | Pro | Power |
|---|---:|---:|---:|---:|
| W-2 earners | 1 | 1 | Up to 2 | Up to 2 |
| Primary income label | Annual W-2 Income | Annual W-2 Income | W-2 Income — Earner 1; W-2 Income — Earner 2 | Same as Pro |
| Calculated annual household income | Not applicable; equals sole earner | Not applicable; equals sole earner | Yes; sum of present earners | Yes; sum of present earners |
| State | Yes | Yes | Yes | Yes |
| Filing status | Yes | Yes | Yes | Yes |
| Aggregate housing cost | No | Yes | Yes | Yes |
| Aggregate non-housing living expense | No | Yes | No; detailed categories instead | No; detailed categories instead |
| Adults / children | No | No | Yes | Yes |
| City / ZIP | No | No | Yes | Yes |
| Rent / own selection | No | No | Yes | Yes |
| Detailed housing costs | No | No | Proposed; see §8.3 | Proposed; see §8.3 |
| Food, transportation, utilities, childcare, healthcare/insurance, other | No | No | Yes | Yes |
| User overrides by expense category | No | No | Yes | Yes |
| Saved details and scenarios | No | No | Proposed; see §10 | Proposed; see §10 |
| AI prompts / what-if interaction | No | No | No | Proposed; see §11 |

### 3.2 Tier outputs

| Output / behavior | SEO Public visitor | Free | Pro | Power |
|---|---:|---:|---:|---:|
| Annual and monthly gross W-2 income | Yes | Yes | Yes | Yes |
| Federal income-tax estimate | Yes | Yes | Yes | Yes |
| State income-tax estimate | Only when jurisdiction is supported | Only when jurisdiction is supported | Only when jurisdiction is supported | Only when jurisdiction is supported |
| Local income-tax estimate | Only when jurisdiction is supported | Only when jurisdiction is supported | Only when jurisdiction is supported | Only when jurisdiction is supported |
| Employee Social Security and Medicare estimate | Yes | Yes | Per earner plus combined presentation | Per earner plus combined presentation |
| Estimated annual and monthly take-home pay | Yes | Yes | Yes | Yes |
| Savings amount and savings rate | Preview only | Yes | Yes | Yes |
| Budget estimate | Preview only | Housing / other / potential savings | Detailed categories and percentages | Detailed categories and percentages |
| Detailed expense chart and insights | Preview only | No | Yes | Yes |
| Saved scenarios and comparison | Preview only | No | Proposed; see §10 | Proposed; see §10 |
| AI explanation and validated what-if analysis | Preview only | Preview only | Preview only | Proposed; see §11 |

### 3.3 Public-preview behavior

The Public visual must keep the visitor's own basic take-home result sharp and readable. It may show blurred/desaturated Free and Pro previews after that useful result. The preview must not present unimplemented premium results as calculated values, and it must not retain visitor-entered personal calculator data.

The Public and Free tiers use the locked **Annual W-2 Income** label even though legacy reference art contains “Annual Household Income.” The locked decision controls future implementation copy.

---

## 4. Tax model and income semantics

### 4.1 Supported income model

The initial engine models annual U.S. employee W-2 wage income only.

* Visitor/Free normalize one entered W-2 income as the household's sole modeled income.
* Pro/Power accept one or two individual W-2 incomes; Annual Household Income is a calculated, non-editable sum.
* A missing optional second earner is treated as no second earner, not zero-value user data.
* Annual outputs are authoritative calculation values; monthly outputs are annual values divided by 12 using documented cent rounding.

### 4.2 FICA and Additional Medicare

For each modeled earner, calculate employee Social Security and regular Medicare from that earner's W-2 wages and the official tax-year ruleset. Do not apply a household-wide Social Security wage base.

Calculate Additional Medicare separately from regular Medicare using the official tax-year filing-status threshold and combined modeled wage income. The implementation must distinguish annual liability rules from an individual employer's payroll withholding threshold.

### 4.3 **Proposed** federal V1 methodology

Pending Product Owner approval, federal V1 will:

* support common filing statuses: Single, Married Filing Jointly, Married Filing Separately, and Head of Household;
* use the tax year's official standard deduction;
* apply the tax year's official progressive federal income-tax brackets;
* exclude itemized deductions, tax credits, AMT, NIIT, capital gains/dividends, bonuses with special withholding treatment, stock compensation, self-employment income/tax, contractor income, foreign income, nonresident-alien regimes, and other complex tax-return cases; and
* present an annual tax-liability/take-home **estimate**, not a guaranteed employer paycheck-withholding result, tax return, financial plan, or tax advice.

### 4.4 **Proposed** payroll-deduction boundary

Retirement contributions, HSA contributions, other pretax payroll deductions, and post-tax payroll deductions are excluded from the initial UI unless Product Owner separately approves field placement, applicable plan types, eligibility assumptions, state treatment, and contribution-limit validation.

The calculator must not silently approximate the tax treatment of an unlabeled “retirement” or “HSA” amount.

---

## 5. Tax-year source registry, versioning, and reproducibility

### 5.1 Required ruleset model

Each calculation request and each saved scenario must record the existing calculation-foundation metadata shape:

* `engineVersion`
* `ruleset.rulesetId`
* `ruleset.source`
* `ruleset.version`

Proposed ruleset identifier form:

```text
us-federal-income-tax-2026.<official-publication-version>
us-payroll-fica-2026.<official-publication-version>
us-state-<postal-code>-income-tax-2026.<official-source-version>
us-local-<state>-<authority-id>-income-tax-2026.<official-source-version>
```

### 5.2 Required source registry

The future source registry must cite the official publication or authority used, its published/effective date, retrieval date, jurisdiction, tax year, version, and a concise change note. Use the following primary sources:

| Rules | Required official source |
|---|---|
| Federal brackets and standard deduction | IRS annual inflation-adjustment revenue procedure for the applicable tax year |
| Employee FICA and wage base | IRS Publication 15 for the applicable year, corroborated where appropriate by SSA taxable-maximum publication |
| Federal paycheck withholding, if a later feature models it | IRS Publication 15-T for the applicable year; it must remain distinct from the annual-liability model |
| State income tax | Official state department of revenue/tax authority |
| Local income tax | Official city, county, school-district, or other local tax authority |

### 5.3 Historical reproducibility

Rulesets are immutable once released. A correction is a new version, not an overwrite. A historical scenario must retain its original ruleset provenance and reproduce its historical result from that version. A current-year rerun is a separate calculation whose result identifies the current ruleset.

If an official source is unavailable, contradictory, or insufficiently validated, return the foundation's `unavailable` result; do not estimate from an unofficial source.

---

## 6. Supported and unsupported tax scenarios

### 6.1 Initial supported scenario

Subject to the proposals in this document, the initial supported path is one or two W-2 earners, a common filing status, a supported state/local jurisdiction, standard deduction, and no unmodeled credits/deductions.

### 6.2 Explicit unsupported scenarios

Unless separately designed and approved, the future engine must return a clear `unsupported` result (or prevent submission with an equivalent clear explanation) for:

* more than two W-2 earners;
* self-employment, 1099, business, partnership, rental, foreign, investment, or capital-gain income;
* tax credits and itemized deductions;
* multiple state residence/work allocation, reciprocity, or other multi-jurisdiction allocation;
* unsupported state or local income-tax rules;
* local rules requiring inputs not modeled by the selected tier; and
* a request for tax-return, withholding-guarantee, or financial-advice output.

No unsupported state/local case may be converted into a zero-tax assumption.

---

## 7. **Proposed** state/local rollout

1. **Phase 1:** federal and employee FICA for supported inputs, plus Texas and other individually verified states that have no individual wage-income tax.
2. **Phase 2:** named income-tax states only after their official rules, deduction treatment, filing-status rules, and tests are verified.
3. **Phase 3:** named local-income-tax jurisdictions only after official authority rules and required residence/work-location inputs are defined and verified.
4. **Phase 4:** broader state/local coverage as independently versioned rulesets.

Texas is a visual-reference example only; it must still be registered and tested as an official Phase 1 jurisdiction before calculation output treats its state income tax as zero. An unsupported jurisdiction shows a clear coverage notice and must not display a substituted estimate.

---

## 8. Housing and expense semantics

### 8.1 Free

Free accepts a single monthly housing cost and a single monthly “Other Living Expenses” amount. It calculates estimated potential monthly/annual savings and savings rate from take-home pay less these entered costs. The aggregate other-expense helper text may mention typical included categories but must not imply category-level accuracy.

### 8.2 Pro/Power

Pro/Power use adults, children, location, rent/own selection, and detailed expenses for the approved detailed household model. The detailed monthly categories are Housing, Food, Transportation, Utilities, Childcare, Healthcare/Insurance, and Other.

### 8.3 **Proposed** owner-mode inputs

When Own is selected, Pro/Power owner-mode housing inputs will be:

* monthly mortgage principal and interest;
* monthly property tax;
* monthly homeowners insurance;
* monthly HOA/condominium fee; and
* optional monthly maintenance reserve.

No mortgage amortization, home valuation, escrow analysis, or affordability decision is implied by this take-home calculator unless separately approved.

---

## 9. **Proposed** visitor route and authorization boundary

### 9.1 Route proposal

Create a separate public calculator route outside the protected Finance workspace, proposed as:

```text
/calculators/take-home-pay-savings
```

Keep the authenticated Finance workspace route protected. The public route permits only the Public inputs and no persistence, premium calculation request, detailed household input, scenario, or AI endpoint access.

### 9.2 Minimum future auth change

The minimum necessary later change is to add only the exact public calculator route to `PUBLIC_ROUTE_PATTERNS` in `lib/auth/publicRoutes.ts`; Clerk middleware would then permit that public route while all other Finance workspace paths remain protected. This is not authorized or performed by this documentation task.

### 9.3 Security implications and required protections

* Public calculation must be stateless and must not store personal data or issue authenticated persistence tokens.
* Any public compute endpoint must validate the reduced Public input contract, apply rate limiting/abuse protection, return no user-specific data, and never accept a client-selected entitlement.
* Scenario, comparison, detailed premium calculation, and AI actions remain authenticated server operations and must reject anonymous requests.
* The public route must not accidentally make `/finance`, Finance saved data, or existing protected APIs public.
* Public-route SEO, sitemap, canonical URL, cache-control, and signed-out behavior require a dedicated implementation review under the public-access architecture.

This proposal intentionally keeps Account Gate (Free sign-in/create-account conversion) distinct from Subscription Gate (Pro/Power feature eligibility).

---

## 10. **Proposed** entitlement and scenario-persistence architecture

### 10.1 Finance capabilities

Extend the existing shared capability system with Finance-specific capabilities, proposed as:

```ts
accessFinanceTakeHomePro
accessFinanceTakeHomeScenarioPersistence
accessFinanceTakeHomeScenarioComparison
accessFinanceTakeHomePowerAI
```

Proposed mapping:

| Capability | Free | Pro | Power |
|---|---:|---:|---:|
| `accessFinanceTakeHomePro` | No | Yes | Yes |
| `accessFinanceTakeHomeScenarioPersistence` | No | Yes | Yes |
| `accessFinanceTakeHomeScenarioComparison` | No | Yes | Yes |
| `accessFinanceTakeHomePowerAI` | No | No | Yes |

Future Finance endpoints/actions must authenticate with `requireUser` and enforce the applicable capability with the existing server-side `assertCapability`/`requireCapability` pattern. Client-side capability checks are visual affordances only and are never authorization.

Power AI should require both the existing generic `CAPABILITY.ai` and the proposed calculator-specific Power capability, preventing generic AI eligibility from automatically authorizing future Finance AI features.

### 10.2 Scenario ownership and lifecycle

Pro/Power scenarios are proposed to support save, compare, rename, and delete. A future persistence model must provide:

* immutable opaque scenario identifier;
* owning authenticated profile identifier;
* user-editable display name with validation and safe default name;
* normalized calculator input snapshot;
* deterministic output snapshot or recomputable result contract;
* calculation metadata/ruleset provenance at creation and update;
* created/updated timestamps;
* owner-only read, rename, update, compare, and deletion authorization; and
* no scenario sharing, public links, cross-account reads, or cross-account comparison unless separately approved.

Comparison must use validated server-side scenario ownership and must clearly identify if scenarios were calculated under different rulesets. The user may compare historical outputs, but the system must not silently treat different tax-year/ruleset values as equivalent.

---

## 11. **Proposed** Power AI boundary

Power AI may explain deterministic results, compare owned saved scenarios, and perform what-if analysis only by passing validated changed inputs through the same deterministic calculator engine.

Power AI must not:

* independently invent, alter, infer, or round tax amounts outside engine output;
* calculate unsupported scenarios without first returning the deterministic engine's unsupported/unavailable result;
* override jurisdiction coverage, tax-year ruleset provenance, entitlement decisions, or scenario ownership; or
* present tax, legal, or financial advice as personalized professional advice.

AI responses must identify that results are estimates, remain grounded in the calculation payload/ruleset metadata, and disclose when a question requires unmodeled inputs or professional advice.

---

## 12. Visual preservation requirements

Future implementation must preserve the approved four-tier information hierarchy and differentiation:

| Tier | Required visual behavior |
|---|---|
| Public | Public income/tax form; useful sharp take-home result; blurred/desaturated Free preview; smaller Pro preview; account conversion CTA. |
| Free | Income/tax plus aggregate living-cost form; complete Free savings result; grouped locked Pro value preview; grouped locked Power preview. |
| Pro | Detailed household/location/housing/expense model; detailed result and expense breakdown; scenario controls; locked Power AI preview. |
| Power | Complete Pro deterministic model and scenario controls; active AI panel grounded in the deterministic result. |

Do not copy screenshot example amounts, scenario dates, names, city/ZIP values, or generated wording into business logic or initial defaults. Preserve the principle that Power receives additional reasoning and interaction—not different deterministic math.

---

## 13. Future implementation testing and acceptance criteria

No tests are added by this documentation-only checkpoint. The following are mandatory acceptance criteria for a later implementation story:

### 13.1 Deterministic calculation tests

1. Exact-cent tests cover annual/monthly conversion and every tax component.
2. One-earner Public/Free calculation uses Annual W-2 Income and one earner's FICA wage base.
3. Pro/Power calculate household income as the sum of one or two individual earners.
4. Social Security and regular Medicare are calculated per earner; Additional Medicare uses filing status and combined income.
5. Official 2026 fixtures cover each supported filing status and bracket/wage-base boundary.
6. Results contain engine version and exact ruleset provenance.
7. Historical ruleset fixtures remain reproducible after a later-year ruleset is added.
8. Unsupported and unavailable source/jurisdiction conditions return explicit foundation-compatible statuses; they never become zero tax.

### 13.2 Authorization and persistence tests

1. Signed-out users can only use the approved Public route/input/output contract.
2. Free users cannot invoke Pro inputs, persistence, comparison, or Power AI server operations.
3. Pro users can perform approved Pro calculation/persistence/comparison actions but cannot invoke Power AI.
4. Power actions require server-side generic AI and calculator-specific Finance AI authorization.
5. A user cannot read, rename, update, compare, or delete another user's scenario.
6. Client-supplied tier/capability values cannot grant access.

### 13.3 Visual and route acceptance

1. Desktop and responsive implementation preserve the approved tier progression and locked/unlocked hierarchy.
2. The Public result remains readable and is never blurred.
3. Only approved previews are blurred/desaturated; no calculated output is fabricated behind a gate.
4. The public route is public without exposing `/finance` or protected Finance APIs.
5. Public route SEO/canonical/sitemap behavior is approved in the related public-access implementation review.
6. All calculation and AI surfaces display the approved estimate/not-advice disclosure.

---

## 14. Product Owner approval items remaining

Approval is still required for these **Proposed** sections before implementation begins:

1. Federal V1 standard-deduction/common-filing-status/no-complex-credit scope (§4.3).
2. Exclusion of retirement, HSA, and other payroll-deduction UI until a separate field/eligibility design is approved (§4.4).
3. Phased Texas/verified-no-income-tax-state rollout and later state/local verification process (§7).
4. Owner-mode input set, including optional maintenance reserve (§8.3).
5. Separate public route and narrow `PUBLIC_ROUTE_PATTERNS` change, including its SEO/security implementation review (§9).
6. Proposed Finance capability identifiers, tier map, and server-side enforcement requirement (§10.1).
7. Scenario save/compare/rename/delete lifecycle and provenance requirements (§10.2).
8. Power AI deterministic-input boundary and dual capability requirement (§11).

---

## 15. Non-authorization statement

Until Product Owner approval is recorded, this proposed addendum does not authorize edits to `FINANCE_PRODUCT_DESIGN.md`, Finance UI, routes, middleware, tax calculation logic, database schema, APIs, subscription capability definitions, tests, billing, or deployment configuration.