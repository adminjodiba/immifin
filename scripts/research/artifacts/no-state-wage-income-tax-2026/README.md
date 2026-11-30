# FIN-01-TAX-005A — Eight no-state-wage-income-tax jurisdictions

## Scope and non-authorization

Official-source research for Alaska, Florida, Nevada, New Hampshire, South Dakota, Tennessee, Washington, and Wyoming for tax year 2026. These artifacts do not add runtime rules, publish canonical tax data, calculate a tax, or constitute reviewer approval. Every packet has `reviewerAttestation.attested: false`.

## Component semantics

- `NOT_APPLICABLE` means a retained official source supports a narrow legal inapplicability conclusion; it is not a calculated zero.
- `UNAVAILABLE` means the amount stays `null`. It must not be replaced with zero.
- `PREVIOUSLY_RESEARCHED_REQUIRING_VERIFICATION` means an official source was identified but its raw bytes could not be retained in this research pass.
- Known federal/verified component results remain available; complete totals remain suppressed for required unresolved components. Future V4 presentation must retain the red partial-coverage warning.

## Important comparison result

All eight are researched as no ordinary state wage-income-tax jurisdictions, subject to the packet-specific evidence status. That categorization is **not** a claim that every employee payroll component is absent. Alaska has employee UI contribution research; Washington has employee Paid Leave and WA Cares premiums. Local employee-payroll coverage is not inferred from no-income-tax status.

## Artifact layout

- `source-retrieval.json` lists official URLs, retained paths, hashes, and raw-retrieval failures.
- `packets/<state>.json` contains an independent four-component evidence assessment.
- `comparison-matrix.json` is the consolidated cross-state matrix.
- `sources/` contains retained raw official responses only.