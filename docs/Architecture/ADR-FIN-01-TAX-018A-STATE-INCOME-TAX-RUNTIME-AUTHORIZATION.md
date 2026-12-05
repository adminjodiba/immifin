# FIN-01-TAX-018A — State income tax runtime authorization

**Baseline** `0f97aa0`. **Scope** Runtime framework implementation. State-income-tax release approval remains pending.

## Decision

The published authorization provider resolves V2 state-income decisions by exact jurisdiction. It requires an explicit `APPROVED_FOR_PRODUCTION` recommendation, production-use authorization and a complete reviewer attestation. The approval binds the tax year, canonical ruleset ID, version and SHA-256. The evidence artifact ID, path and SHA-256 must match the jurisdiction’s evidence rule, and the artifact ID and SHA-256 must also match the registry packet. Duplicate or overlapping legacy and V2 decisions for the same jurisdiction fail closed.

The runtime separately requires a unique packet for the selected jurisdiction, the exact publication binding, identical evidence SHA-256, matching tax year, and both packet authorization flags. A missing or denied V2 packet produces no state-income authorization through legacy rules. The V2 adapter computes the digest from the canonical payload, using the same canonical hash as the existing ruleset service.

The alternative of sending V2 decisions through the legacy pending-jurisdiction or flat-rate resolver would make a historical component decision or the retained flat-rate packet stand in for an approval of the selected ruleset. Those resolvers remain scoped to the legacy path and retain their existing evidence and acceptance semantics. The V2 path therefore supports per-jurisdiction artifacts, including the flat-rate, CA/KS and nationwide packets, without using the legacy flat-rate hash. Local-income and employer-paid exclusion lookups still use the legacy decision array.

## Publication boundary

The committed register retains 18 pending-review taxing jurisdictions, 24 taxing jurisdictions without state-income decisions, and nine no-income-tax jurisdictions with legacy pending decisions. All 51 remain unauthorized. An approved, immutable publication record and authenticated reviewer evidence for the exact V2 ruleset are future inputs to the framework. The approval record must be produced through a governed publication process before activating any jurisdiction. Federal and FICA calculations, California SDI/PFL, historical rulesets and inactive candidate `2026.3` retain their existing behavior.
