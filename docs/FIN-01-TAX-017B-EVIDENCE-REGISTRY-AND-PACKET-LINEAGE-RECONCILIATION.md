# FIN-01-TAX-017B — Evidence Registry and Packet-Lineage Reconciliation

**Task ID:** `FIN-01-TAX-017B`
**Date:** 2026-12-05
**Baseline:** `02efcf1` (`feature/finance-calculator-1-tax-engine-2026`)
**Mode:** Evidence-governance only. No tax research, tax-formula change, calculator UI change, runtime authorization, database mutation, ruleset publication, attestation, or remote Git operation.

---

## 1. Summary

All eight lineage discrepancies from `FIN-01-TAX-017A` (`AZ, GA, IA, IL, LA, MS, NC, PA`) were individually assessed and **all eight are corrected**. Every correction binds to existing retained artifacts whose bytes were re-hashed during this task. Nothing is newly marked evidence-complete, because the missing items (2026 final forms, statutory captures) cannot be derived from existing artifacts.

| Metric | Before (`02efcf1`) | After (`017B`) |
| --- | ---: | ---: |
| Registry-vs-V2-packet hash mismatches (51 jurisdictions) | 8 jurisdiction-level lineage splits (`v5`/`v6`/`v7` vs `v8`) | **0** (asserted for all 51; `WI` is `null` on both sides) |
| Jurisdictions on the single canonical flat-rate packet (`v9`) | 0 | **10** (`AZ, GA, IA, ID, IL, LA, MS, NC, OH, PA`) |
| Registry `stateIndividualIncomeTax` components with retained evidence bound | 35 | **44** (+9: `AZ, GA, IA, ID, IL, LA, MS, NC, OH`) |
| `stateIncomeTaxEvidence[]` / `stateIncomeTaxDecisions[]` entries | 7 / 7 | **18 / 18** (+`AZ` and the 10 Wave 2 states) |
| Evidence-complete states carrying a pending-review decision entry | 9 / 19 (no-income-tax only) | **19 / 19** |
| `IL` status contradiction | open | **resolved** |
| Evidence complete — ready for independent review | 19 / 51 | **19 / 51** (unchanged; no unsupported promotion) |
| Evidence incomplete | 32 / 51 | **32 / 51** |
| Engineering discrepancy (registry/binding lineage) | 8 / 51 | **0 / 51** |
| Reviewer attestations | 0 / 51 | **0 / 51** |
| Runtime-authorized state income tax | 0 / 51 | **0 / 51** |
| Registry `RESEARCHED` | 50 / 51 | **50 / 51** (`WI` still `NOT_RESEARCHED`) |

### Updated mutually exclusive partition (sum = 51)

| Classification | Count | Jurisdictions |
| --- | ---: | --- |
| Evidence complete — ready for independent review | **19** | `AK, AR, CA, CT, DE, FL, KS, ME, MN, MT, NE, NH, NJ, NV, SD, TN, TX, WA, WY` |
| Evidence incomplete + External publication or access blocker | **22** | `AL, CO, HI, IN, KY, MA, MD, MI, MO, ND, NM, NY, OK, OR, PA, RI, SC, UT, VA, VT, WI, WV` |
| Evidence incomplete only (lineage now clean) | **10** | `AZ, DC, GA, IA, ID, IL, LA, MS, NC, OH` |
| Evidence incomplete + Engineering discrepancy | **0** | none |
| **Total** | **51** | |

---

## 2. Method and canonical lineage

- `registry.json` hashes are `canonicalEvidenceJsonSha256` (sorted-key JSON), not raw-file hashes. Every hash written here was recomputed with that function.
- The flat-rate artifact had already been revised in the working tree (artifact id `FIN-01-TAX-017B-state-income-tax-evidence-v9`, `supersedesArtifactId: ...-008B-...-v8`). That uncommitted work was **preserved and adopted**, after re-verifying that all 34 source entries exist and match their SHA-256 values (0 mismatches).
- The prior `v8` content is preserved byte-for-byte at `flat-rate-state-income-tax-2026/superseded/FIN-01-TAX-008B-state-income-tax-evidence-v8.json` (canonical hash `6ad331f9…8b15`, verified). `v7` was already archived under `superseded/`.
- **Canonical `v9` packet SHA-256:** `a437ca6f93a7f7720bde424b892e6b3f37b868c4d89abaf1ecf49b513de7a0d0`.
- Bound consistently in four places: `registry.json` `records[].evidencePacket`, `registry.json` `stateIncomeTaxEvidence[]`, `reviewer-decision-register.json` `stateIncomeTaxDecisions[]`, and the V2 packets in `provisionalStateParameterPackets2026.ts`.
- `flatRateStateIncomeTax2026.ts` held a hard-coded copy of the old `v8` hash (`currentFlatRateStateIncomeTaxEvidenceSha256`). It was updated to the `v9` hash, since otherwise the existing pending-review resolver and the existing isolated-fixture tests that bind to it (7 failed until it was updated) reject the reconciled register. This is a one-constant evidence binding, not a formula or authorization change.

## 3. Individual assessment: the eight lineage discrepancies

Checkpoint 1 = first five jurisdictions processed; checkpoint 2 = next five (see §6).

| State | Before (registry / V2 packet) | After | Retained evidence bound | Remaining (documented, not fabricated) |
| --- | --- | --- | --- | --- |
| **AZ** | `008A v7` (`3d55c4cd…`), 0 evidence entries | `v9`; **new** pending-review rule + decision | 6: `az-2026-140es.pdf`, `az-43-1041.html`, `az-43-1073-01.html`, `az-hb4168.pdf`, `az-hb4168-summary.html`, `irs-rp-25-32.pdf` | Final dated 2026 Form 140 instructions (credit scope); attestation |
| **GA** | `007F v6` (`d3bf2088…`) vs register `v8` | `v9` | 3: HB 463 notice, tax updates, NFC withholding | O.C.G.A. §§ 48-7-20/27; 2026 Form 500 instructions |
| **IA** | `007F v5` (`67c7dd8c…`) vs register `v8`; `ia-2026-1040es.pdf` unbound | `v9` | 3: `ia-2026-rate.html`, `ia-2026-1040es.pdf`, `009D ia-2026-rate.html` | 2026 Form IA 1040 instructions; Iowa EITC statute; `2026.3` federal ruleset |
| **IL** | `008A v7` (`3d55c4cd…`) vs register `v8`; v8 said `RESEARCHED_UNAVAILABLE` | `v9`, status `IMPLEMENTED_PENDING_REVIEW` | 3: IL-1040 instructions, EIC instructions (vendor draft), personal-exemption page | Final non-draft Schedule IL-E/EIC instructions; attestation |
| **LA** | `007F v5` vs register `v8` | `v9` | 2: LDR individual-tax page, `la-2026-individual-forms.html` | **LDR RIB 26-019 not on disk** (only withholding RIB 26-005 is); La. R.S. 47:32/47:294; 2026 IT-540 |
| **MS** | `008A v7` (`d3bf2088…`) vs register `v8` | `v9` | 3: general information, Form 89-700, stale-4.4% FAQ (kept as conflicting) | Miss. Code §§ 27-7-5/17/21; 2026 Form 80-105 |
| **NC** | `007F v5` vs register `v8` | `v9` | 1: tax-rate-schedule page | N.C.G.S. §§ 105-153.5/153.7; 2026 D-400 instructions |
| **PA** | `007F v5` vs register `v8` | `v9` | 4 (already bound; unchanged) | Enrolled WPTC statute; 72 P.S. §§ 7302–7304; dated 2026 PA-40/SP/WPTC forms; `2026.3` publication |

**Illinois contradiction:** the `v8` artifact still carried the pre-profile `RESEARCHED_UNAVAILABLE` status while the V2 packet and the registry component describe the implemented `BOUNDED_FULL_LIABILITY` Standard W-2 profile. `v9` records `IMPLEMENTED_PENDING_REVIEW` with the profile's exclusions (EITC, property-tax credit, Schedule M, allocation) stated. No evidence-completeness claim is made.

## 4. Binding of existing retained evidence for `AZ, IA, ID, OH`

| State | Action | Outcome |
| --- | --- | --- |
| **AZ** | Bound the six `FIN-01-TAX-009C` / flat-rate captures; moved from `v7` to `v9` | Reconciled; still incomplete |
| **IA** | Bound previously unbound `009D` `ia-2026-1040es.pdf` and `009D` rate page | Reconciled; still incomplete |
| **ID** | Bound `009D id-rate-schedule.html` (5.3%) and the 2025 baseline PDF (labelled non-final); moved from legacy `007A v1` to `v9` | Evidence bound; **still incomplete** (no § 63-3024 or 2026 Form 40). Status stays `RESEARCHED_UNAVAILABLE` |
| **OH** | Bound `FIN-01-TAX-014` `oh-annual-tax-rates.html` and `oh-whats-new.html`; moved from `007A v1` to `v9` | Evidence bound; **still incomplete** (no H.B. 96/R.C. 5747.02, no 2026 IT 1040). Status stays `RESEARCHED_UNAVAILABLE` |

The component `unresolved` blocks for `AZ`, `ID`, `OH` were rewritten so they no longer claim that no bytes are retained.

Binding the already-retained sources for `GA, IL, LA, MS, NC` (not named in requirement 2) was done so that each registry packet's evidence list matches its packet content exactly (requirement 5).

## 5. Wave 2 pending-review decision packages

`AR, CA, CT, DE, KS, ME, MN, MT, NE, NJ` each received a `stateIncomeTaxEvidence[]` rule and a matching `stateIncomeTaxDecisions[]` entry.

- Status on every entry: `recommendation: PENDING_REVIEW_ONLY`, `reviewerAttestation: {required: true, attested: false}`, `productionUseAuthorized: false`, `implementationReadiness: PENDING_REVIEW_ONLY`, `runtimeAuthorization: NOT_AUTHORIZED`. No `reviewerId`, `reviewedAt`, or acceptance record exists.
- Artifact bindings (canonical hashes verified against file content and against each record and V2 packet):
  - `AR, CT, DE, ME, MN, MT, NE, NJ` → `FIN-01-TAX-014-nationwide-24-jurisdictions-evidence-v2` (`fb10050c…015d`).
  - `CA, KS` → `FIN-01-TAX-012-ca-ks-reconciled-evidence-v1` (`d43e4d4a…86af`).
- All retained evidence bytes (2–7 files per state) were re-hashed and match.
- `calculationCompleteness` for these states follows the existing `BOUNDED_TAX_BEFORE_CREDITS` packet scope: rate model implemented, taxable-income derivation partial, tax-before-credits calculable, supported annual liability / credits unavailable, local and payroll unavailable.
- Reviewer notes carried forward from `017A` (not changed): `AR` whole-dollar table variance; `NJ` $0.50 Table B offset; `MN` confirm the Nov 2026 M1 PDF is final; optional 2026 form corroboration for `CT, DE, KS, MT`.

## 6. Checkpoints

| Checkpoint | Jurisdictions processed | Result |
| --- | --- | --- |
| 1 | `AZ, GA, IA, IL, LA` | 5 reconciled; registry and register persisted |
| 2 | `MS, NC, PA, ID, OH` | 5 reconciled; persisted |
| 3 | `AR, CA, CT, DE, KS` | 5 Wave 2 entries prepared; persisted |
| 4 | `ME, MN, MT, NE, NJ` | 5 Wave 2 entries prepared; persisted |

No jurisdiction hit a blocking error. `registryId` is now `FIN-01-TAX-017B-nationwide-jurisdiction-evidence-registry-v11` and `registerId` is `FIN-01-TAX-017B-reviewer-decision-register-v9`. The register was previously PowerShell-serialized (4-space, double-space colons); it is now standard 2-space JSON with CRLF preserved, so its diff is large but content-equivalent apart from the stated changes.

## 7. Unresolved blockers (not reconcilable from existing evidence)

- **Missing authority, local capture possible (`017C`):** `LA` RIB 26-019; `DC` D.C. Law 26-189 and 2026 D-40; `OH` H.B. 96 and 2026 IT 1040; statutes and 2026 forms for `AZ, GA, IA, ID, IL, MS, NC`; `PA` WPTC statute and dated 2026 forms.
- **Access blocked (`017D`):** `WI, MO, RI, IN, MI, UT, CO, KY`. `CO, IN, KY, MI, UT` remain on legacy `007A v1` with no retained bytes for `IN, MI`.
- **Calendar-gated (`017E`):** `SC` dependent exemption and final 2026 forms for 12 other states.
- **Attestation:** 0 of 51; none fabricated.
- **Federal:** `2026.3` EITC candidate remains inactive; required before `PA, IN, IA, MI` can compute final liability.

---

## 8. Runtime authorization lookup — exact changes for the next engineering task (not implemented here)

Current behavior: `publishedTrustedTaxAuthorizationProvider` reads only `reviewer-decision-register.json` `decisions[]`, so every taxing state resolves `authorizationFor(state, "stateIndividualIncomeTax") → null` and fails closed. `trustedRuntimeTaxEngine.ts` (line ~51) additionally requires `v2Packet.evidencePacketSha256 === stateAuthorization.evidencePacketSha256`. After `017B` that equality holds for all 18 states with decisions.

Required changes (suggested task `FIN-01-TAX-018A`, High risk, needs Founder approval for the runtime change):

1. **`lib/finance/takeHomePay/publishedTrustedTaxAuthorization.ts`**
   - Extend `ImmutablePublishedAuthorizationSource` with optional `stateIncomeTaxDecisions: readonly { jurisdiction; recommendation; evidenceArtifact: {id, path, sha256}; reviewerAttestation: {required: true; attested: boolean; reviewerId?; reviewedAt?}; productionUseAuthorized: boolean }[]`.
   - In `authorizationFor`, handle `component === "stateIndividualIncomeTax"` by first checking `decisions[]` (no-income-tax states, unchanged), then `stateIncomeTaxDecisions[]` by jurisdiction only. Apply the identical gate: `productionUseAuthorized`, `attested`, non-empty `reviewerId`, parseable `reviewedAt`; else `null`.
   - Return `evidencePacketSha256 = decision.evidenceArtifact.sha256` and `acceptanceRecordSha256 = null` (state-income decisions carry no acceptance record).
   - Never synthesize attestation, never fall back to `decisions[]` semantics for `localIndividualIncomeTax` or `employerPaidExclusions`.
2. **Cross-check the decision against `registry.json`.** `stateIncomeTaxDecisions[].evidenceArtifact` must equal `registry.stateIncomeTaxEvidence[]` (id, path, sha256), and that hash must equal `registry.records[].evidencePacket.sha256` and the V2 packet's `evidencePacketSha256`. `validateReviewerDecisionRegister` already checks the first pair; add the record-vs-rule and V2-packet comparison (the `017B` tests assert it today).
3. **`lib/finance/taxEngine2026/flatRateStateIncomeTax2026.ts`.** Remove the single global hash `currentFlatRateStateIncomeTaxEvidenceSha256()` and the fixed `artifactPath`, which only fit the eight flat-rate states. Validate per decision against `decision.evidenceArtifact` so batch4/batch5 states are not rejected. Keep `acceptanceRecordSha256 === null`.
4. **`lib/finance/taxEngine2026/pendingJurisdictionRules.ts`.** `authorizationReason` only consults `decisions[]`. Decide explicitly (ADR) whether taxing states route through this function or through the V2 double gate only.
5. **Tests.** Add provider tests: unattested/`reviewerId`-less/`reviewedAt`-invalid entries return `null`; hash mismatch fails the V2 gate; a synthetic attested fixture authorizes only the targeted state; every shipped entry still returns `null`.
6. **Pre-conditions (not code):** genuine external attestations, a published V2 ruleset (`2026.3` or successor) whose packets carry `reviewerAttested: true` and `runtimeAuthorization: AUTHORIZED`, and Founder authorization. 24 of 42 taxing states (`AL, CO, DC, HI, ID, IN, KY, MA, MD, MI, MO, ND, NM, NY, OH, OK, OR, RI, SC, UT, VA, VT, WI, WV`) still have no `stateIncomeTaxDecisions[]` entry.

## 9. Recommended next task

**`FIN-01-TAX-017C` — non-blocked 2026 statutory and official-capture closure** for `LA, DC, OH, AZ, GA, IA, ID, IL, MS, NC` (and `PA` statutes). The lineage is now clean, so each capture can be bound to `v9` without further reconciliation. In parallel, the Founder can start external reviewer engagement for Wave 1 (`FIN-01-RELEASE-008A`) and Wave 2 (this task's pending-review entries), and obtain `WI` / WAF-blocked captures from a clean network (`017D`).

## 10. Restrictions verification

- Tax formulas: unchanged. Only hash constants were changed in `provisionalStateParameterPackets2026.ts` and `flatRateStateIncomeTax2026.ts`.
- Calculator UI: unchanged.
- Immutable rulesets: `2026.1` (`271bfb6f…`) and `2026.2` (`b513e875…`) digests re-asserted by the existing immutability test; `2026.3` remains an inactive candidate; no publication or activation.
- Reviewer decisions / attestations / runtime authorization: none created (`attested: false` everywhere; `NOT_AUTHORIZED` everywhere).
- Database, remote push, merge, deployment: none. External research: none.
