# FIN-01-TAX-004A/004D — Texas 2026 Official Tax Evidence

## Scope

Texas-only evidence collection for the nationwide 2026 tax-engine foundation. This directory does **not** add tax calculation rules, change the canonical federal packet, alter any protected calculator, publish a ruleset, or authorize runtime integration.

## Artifacts

- `texas-2026-source-retrieval.json` records each source, retrieval outcome, retained file path, and SHA-256 hash.
- `texas-2026-tax-evidence-packet.json` records the component-by-component coverage conclusion and acceptance recommendation.
- `texas-2026-component-acceptance-record.json` separates acceptance-ready component conclusions from unresolved components and records the required, not-yet-obtained reviewer attestation.
- `sources/` contains raw official responses only where retrieval succeeded.

## Review outcome

| Component | Coverage | Amount | Result |
|---|---|---:|---|
| Texas state individual income tax | `NOT_APPLICABLE` | `null` | Article VIII, Section 24-a prohibits a tax on individual net incomes. |
| Texas unemployment tax deduction | Employer-paid exclusion | `null` | TWC says unemployment benefits are funded by employer taxes and may not be deducted from employee paychecks. |
| Texas state employee payroll tax, complete coverage | `UNAVAILABLE` | `null` | UI is employer-paid; ordinary private benefits are voluntary, and TWC identifies withholding/FICA as payroll taxes. However, public-employer and retirement-system-specific obligations require facts outside the current W-2 input contract. |
| Texas local individual income tax | `NOT_APPLICABLE` pending reviewer attestation | `null` | The official Comptroller API returns current, non-superseded memorandum 9610803L stating that Texas and its political subdivisions impose no individual income tax. |
| Texas local employee payroll tax | `UNAVAILABLE` | `null` | Statewide sources do not establish an exhaustive county/city/special-district payroll-levy conclusion. |

## Locked partial-result behavior

Federal income tax, Social Security, Medicare, and Additional Medicare remain independently calculable from approved federal rules. Texas state and local individual income-tax components may be represented as `NOT_APPLICABLE` only after reviewer attestation of the documented conclusions. Required unresolved employee-payroll components remain `null`, preserve explicit reasons, keep known-tax take-home/savings available, suppress complete totals, and require the eventual red partial-tax warning.

## 004D statewide payroll research result

The retained 2026 TWC materials distinguish federal withholding/FICA payroll taxes from Texas unemployment tax, which is employer-paid. They also identify ordinary health and retirement benefits as not legally required and plan-dependent. This does not resolve the complete statewide component because Texas public-employer and retirement-system-specific obligations may require employer-class and membership facts that the current W-2 input contract does not collect. No state payroll amount is inferred as zero.

The statewide sources reviewed do not establish an exhaustive absence of local county/city/special-district employee payroll levies. Local employee payroll coverage therefore remains `UNAVAILABLE`; this is not a county-by-county search result and is not a zero-tax conclusion.

## Retrieval limitation

The Comptroller Field Guide PDF returned HTTP 403 in the local retrieval attempt. No file or hash is claimed for that document. The official Comptroller STAR API was subsequently retrieved directly and its retained JSON response includes memorandum 9610803L's content, date, current status, and non-superseded status. The memorandum still requires reviewer attestation before runtime use.