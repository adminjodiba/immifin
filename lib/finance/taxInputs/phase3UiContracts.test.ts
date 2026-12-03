import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { PROVISIONAL_2026_STATE_PARAMETER_PACKETS } from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import {
  draftToStateSpecificInputBundle,
  EMPTY_STATE_SPECIFIC_INPUT_DRAFT,
  hasPopulatedStateSpecificDraft,
  resolveApplicableStateInputs,
  stateSpecificInputBundleToDraft,
  stateSpecificInputFieldErrorKey,
  stripTimeSensitiveInputsOnTaxYearChange,
} from "@/lib/finance/taxInputs";

const dollars = (amount: number): MoneyCents => Math.round(amount * 100) as MoneyCents;

describe("FIN-01-TAX-014C — State-Specific Tax Input Framework (Phase 3 UI & Preview Contracts)", () => {
  it("preserves explicit blank vs zero vs Yes/No semantics across draft-to-bundle round-trips", () => {
    const resolvedSc = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["SC"],
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      qualifyingDependentCount: 2,
      qualifyingChildCount: 2,
      userEntitlementTier: "pro",
      includeUnauthorizedPackets: true,
    });

    // Blank draft -> undefined bundle + missingRequiredKeys includes dependentUnderSixCount
    const blankResult = draftToStateSpecificInputBundle(
      EMPTY_STATE_SPECIFIC_INPUT_DRAFT,
      resolvedSc.fields,
      { taxYear: 2026, qualifyingDependentCount: 2, qualifyingChildCount: 2 },
    );
    assert.equal(blankResult.ok, true);
    assert.equal(blankResult.bundle, undefined);
    assert.deepEqual(blankResult.missingRequiredKeys, ["dependentUnderSixCount"]);
    assert.equal(blankResult.hasMissingAdvancedRequired, false);

    // Explicit "0" -> bundle carries dependentUnderSixCount: 0, missingRequiredKeys empty
    const zeroResult = draftToStateSpecificInputBundle(
      { household: { dependentUnderSixCount: "0" }, earners: [] },
      resolvedSc.fields,
      { taxYear: 2026, qualifyingDependentCount: 2, qualifyingChildCount: 2 },
    );
    assert.equal(zeroResult.ok, true);
    assert.deepEqual(zeroResult.bundle, {
      household: { dependentUnderSixCount: 0 },
      confirmedForTaxYear: 2026,
    });
    assert.deepEqual(zeroResult.missingRequiredKeys, []);
    assert.equal(hasPopulatedStateSpecificDraft({ household: { dependentUnderSixCount: "0" }, earners: [] }), true);

    // Round-trip back to draft preserves "0"
    const roundTrip = stateSpecificInputBundleToDraft(zeroResult.bundle);
    assert.equal(roundTrip.household.dependentUnderSixCount, "0");

    // Out-of-bounds (> 2 dependents) produces field-specific validation error
    const outOfBounds = draftToStateSpecificInputBundle(
      { household: { dependentUnderSixCount: "3" }, earners: [] },
      resolvedSc.fields,
      { taxYear: 2026, qualifyingDependentCount: 2, qualifyingChildCount: 2 },
    );
    assert.equal(outOfBounds.ok, false);
    assert.ok(outOfBounds.errorsByFieldKey[stateSpecificInputFieldErrorKey("dependentUnderSixCount")]);
  });

  it("triggers automatic Advanced Tax Details expansion only when required advanced inputs are missing", () => {
    const nySingle = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["NY"],
      taxYear: 2026,
      filingStatus: "single",
      qualifyingDependentCount: 0,
      userEntitlementTier: "pro",
      includeUnauthorizedPackets: true,
    });
    assert.equal(nySingle.advancedTaxDetailsFields.length, 1);

    // UNKNOWN -> auto-expand triggered, bundle stays undefined (never false)
    const unknownParsed = draftToStateSpecificInputBundle(
      { household: { taxpayerCanBeClaimedAsDependent: "UNKNOWN" }, earners: [] },
      nySingle.fields,
      { taxYear: 2026 },
    );
    assert.equal(unknownParsed.ok, true);
    assert.equal(unknownParsed.bundle, undefined);
    assert.equal(unknownParsed.hasMissingAdvancedRequired, true);
    assert.equal(
      hasPopulatedStateSpecificDraft({ household: { taxpayerCanBeClaimedAsDependent: "UNKNOWN" }, earners: [] }),
      false,
    );

    // Explicit NO -> false in bundle, auto-expand cleared
    const explicitNo = draftToStateSpecificInputBundle(
      { household: { taxpayerCanBeClaimedAsDependent: "NO" }, earners: [] },
      nySingle.fields,
      { taxYear: 2026 },
    );
    assert.equal(explicitNo.ok, true);
    assert.deepEqual(explicitNo.bundle, {
      household: { taxpayerCanBeClaimedAsDependent: false },
      confirmedForTaxYear: 2026,
    });
    assert.equal(explicitNo.hasMissingAdvancedRequired, false);

    // Explicit YES -> true in bundle, round-trips back to "YES"
    const explicitYes = draftToStateSpecificInputBundle(
      { household: { taxpayerCanBeClaimedAsDependent: "YES" }, earners: [] },
      nySingle.fields,
      { taxYear: 2026 },
    );
    assert.equal(explicitYes.ok, true);
    assert.equal(explicitYes.bundle?.household?.taxpayerCanBeClaimedAsDependent, true);
    assert.equal(
      stateSpecificInputBundleToDraft(explicitYes.bundle).household.taxpayerCanBeClaimedAsDependent,
      "YES",
    );
  });

  it("enforces PA per-earner Box 16 vs pre-tax health mutual exclusion, wage bounds, and multi-state deduplication", () => {
    const multi = resolveApplicableStateInputs({
      packets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
      stateCodes: ["TX", "SC", "IN", "PA", "NY", "WI"],
      taxYear: 2026,
      filingStatus: "single",
      qualifyingDependentCount: 2,
      qualifyingChildCount: 2,
      earnerCount: 2,
      userEntitlementTier: "pro",
      includeUnauthorizedPackets: true,
    });

    // Valid dual-earner PA + SC + IN + NY/WI draft
    const validMulti = draftToStateSpecificInputBundle(
      {
        household: {
          dependentUnderSixCount: "1",
          firstTimeAdditionalDependentChildCount: "0",
          taxpayerCanBeClaimedAsDependent: "NO",
        },
        earners: [
          { paW2Box16CompensationCents: "94,000.00" },
          { paSupportedPreTaxHealthDeductionsCents: "3,000.00" },
        ],
      },
      multi.fields,
      {
        taxYear: 2026,
        qualifyingDependentCount: 2,
        qualifyingChildCount: 2,
        earnerWagesCents: [dollars(100_000), dollars(60_000)],
      },
    );
    assert.equal(validMulti.ok, true);
    assert.equal(validMulti.bundle?.earners?.[0]?.paW2Box16CompensationCents, dollars(94_000));
    assert.equal(validMulti.bundle?.earners?.[1]?.paSupportedPreTaxHealthDeductionsCents, dollars(3_000));

    // Rollover to 2027 strips time-sensitive facts and produces empty draft for reconfirmation
    const packets2027 = PROVISIONAL_2026_STATE_PARAMETER_PACKETS.map((p) => ({ ...p, taxYear: 2027 }));
    const rolled = stripTimeSensitiveInputsOnTaxYearChange(packets2027, 2027, validMulti.bundle);
    assert.ok(rolled.clearedKeys.includes("dependentUnderSixCount"));
    assert.ok(rolled.clearedKeys.includes("firstTimeAdditionalDependentChildCount"));
    assert.ok(rolled.clearedKeys.includes("taxpayerCanBeClaimedAsDependent"));
    assert.ok(rolled.clearedKeys.includes("paW2Box16CompensationCents"));
    assert.ok(rolled.clearedKeys.includes("paSupportedPreTaxHealthDeductionsCents"));
    assert.deepEqual(stateSpecificInputBundleToDraft(rolled.bundle), EMPTY_STATE_SPECIFIC_INPUT_DRAFT);

    // Conflict on Earner 1 (both Box 16 and pre-tax health) fails with field error
    const conflict = draftToStateSpecificInputBundle(
      {
        household: {
          dependentUnderSixCount: "0",
          firstTimeAdditionalDependentChildCount: "0",
          taxpayerCanBeClaimedAsDependent: "NO",
        },
        earners: [
          {
            paW2Box16CompensationCents: "94000",
            paSupportedPreTaxHealthDeductionsCents: "2000",
          },
        ],
      },
      multi.fields,
      {
        taxYear: 2026,
        qualifyingDependentCount: 2,
        qualifyingChildCount: 2,
        earnerWagesCents: [dollars(100_000), dollars(60_000)],
      },
    );
    assert.equal(conflict.ok, false);
    assert.ok(conflict.errorsByFieldKey[stateSpecificInputFieldErrorKey("paW2Box16CompensationCents", 0)]);
  });

  it("enforces zero hardcoded state logic in StateSpecificTaxInputs, unauthorized hiding in Calculator #1, and DEV-only isolation for preview harness", () => {
    const root = process.cwd();
    const sharedComponent = readFileSync(
      resolve(root, "components/finance/StateSpecificTaxInputs.tsx"),
      "utf8",
    );
    assert.equal(/["'](SC|IN|PA|NY|TX|WI)["']/.test(sharedComponent), false);

    const calcSource = readFileSync(
      resolve(root, "components/finance/TakeHomePaySavingsCalculator.tsx"),
      "utf8",
    );
    assert.ok(calcSource.includes("includeUnauthorizedPackets: false"));
    assert.ok(calcSource.includes("StateSpecificTaxInputs"));
    assert.ok(calcSource.includes("parsedStateInputs.hasMissingAdvancedRequired"));
    assert.ok(calcSource.includes("stripTimeSensitiveInputsOnTaxYearChange"));

    const previewPage = readFileSync(
      resolve(root, "app/dev/state-tax-inputs-preview/page.tsx"),
      "utf8",
    );
    assert.ok(previewPage.includes('process.env.NODE_ENV !== "development"'));
    assert.ok(previewPage.includes("notFound()"));

    const previewClient = readFileSync(
      resolve(root, "components/finance/DevStateTaxInputsPreviewClient.tsx"),
      "utf8",
    );
    assert.equal(previewClient.includes("evaluateAnnualStateIncomeTaxFromPacket"), false);
    assert.equal(previewClient.includes("calculateTakeHomePay"), false);
  });
});
