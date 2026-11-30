# FIN-01-RELEASE-008A First Activation — Reviewer Instructions

## Scope

This package requests a component-level decision for exactly 12 legally established 2026 income-tax exclusions:

1. AK state individual income tax
2. FL state individual income tax
3. NV state individual income tax
4. NH state individual income tax
5. SD state individual income tax
6. TN state individual income tax
7. TX state individual income tax
8. WA state individual income tax
9. WY state individual income tax
10. TX local individual income tax
11. WA local individual income tax
12. WY local individual income tax

Every requested decision is `NOT_APPLICABLE` for the exact ordinary 2026 W-2 scope represented by its current evidence packet. No state employee payroll, local employee payroll, or unlisted local-income component is included.

## Required reviewer information for each approved component

The designated reviewer must provide all of the following through the approved external publication process:

- reviewer ID: a non-empty, attributable identity;
- reviewed-at timestamp: valid ISO-8601 timestamp;
- explicit decision: approve or decline the exact jurisdiction/component;
- attestation that the current evidence-packet hash and any required acceptance-record hash were reviewed;
- explicit production-use authorization.

The immutable publication record must set both `reviewerAttested: true` and `productionUseAuthorized: true` only after that genuine review. It must carry the exact current hashes from `reviewer-decision-register.json`. The existing provider and resolver independently reject missing metadata or hash drift.

## No approval by implication

- Approval of a state-income exclusion does not approve state employee payroll.
- Approval of a local-income exclusion does not approve local employee payroll.
- Approval of one jurisdiction does not approve another jurisdiction.
- Alaska UI, Washington Paid Leave, and Washington Cares are not in this batch.

## Publication result after genuine approval

After immutable publication, the existing normal runtime provider may authorize only the exact approved `stateIndividualIncomeTax` and `localIndividualIncomeTax` components. Unresolved payroll/local components remain unavailable, complete totals remain unavailable, and known-zero components contribute `$0.00` to the known state/local subtotal.