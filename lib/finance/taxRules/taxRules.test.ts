import assert from "node:assert/strict";
import { describe, it } from "node:test";
import packet from "./packets/us-w2-income-payroll-2026.json";
import { hashCanonicalTaxRuleset, serializeCanonicalTaxRuleset } from "./canonical";
import { toTakeHomePayTaxRuleset } from "./toTakeHomePayRuleset";
import { TAX_RULESET_SCHEMA_VERSION_V2, type CanonicalTaxRulesetV1 } from "./types";
import { validateCanonicalTaxRuleset } from "./validate";
import { TAX_YEAR_2026_RULESET } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import {
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
  createCanonicalTaxRulesetV2,
} from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";

function valid() {
  const result = validateCanonicalTaxRuleset(packet);
  assert.equal(result.ok, true, result.ok ? "" : JSON.stringify(result.errors));
  if (!result.ok) throw new Error("Expected valid ruleset packet.");
  return result.value;
}

function invalid(mutator: (draft: Record<string, unknown>) => void) {
  const draft = structuredClone(packet) as Record<string, unknown>;
  mutator(draft);
  const result = validateCanonicalTaxRuleset(draft);
  assert.equal(result.ok, false);
  return result.ok ? [] : result.errors;
}

describe("canonical annual tax rules", () => {
  it("accepts the canonical 2026 packet", () => {
    const ruleset = valid();
    assert.equal(ruleset.taxYear, 2026);
    assert.equal(ruleset.id, "us-federal-w2-2026-v1");
    assert.equal(ruleset.supportedStateWageTaxTreatments.length, 9);
  });

  it("rejects unsupported or missing fields and invalid year/date identity", () => {
    assert.match(invalid((draft) => { draft.extra = true; })[0]?.message ?? "", /Unsupported/);
    assert.match(invalid((draft) => { delete draft.version; })[0]?.message ?? "", /Required/);
    assert.match(invalid((draft) => { draft.schemaVersion = 99; })[0]?.message ?? "", /Only schema/);
    assert.match(invalid((draft) => { draft.taxYear = 1999; })[0]?.message ?? "", /tax year/);
    assert.match(invalid((draft) => { draft.effectiveEnd = "2027-01-01"; })[0]?.message ?? "", /Effective dates/);
  });

  it("rejects missing filing statuses, unsafe money, invalid rates, and incomplete payroll", () => {
    assert.match(invalid((draft) => { delete ((draft.federalIncomeTax as Record<string, unknown>).standardDeductionByStatus as Record<string, unknown>).single; })[0]?.message ?? "", /Required/);
    assert.match(invalid((draft) => { (draft.payrollTax as Record<string, unknown>).socialSecurityWageBaseCents = -1; })[0]?.message ?? "", /non-negative safe integer/);
    assert.match(invalid((draft) => { (draft.payrollTax as Record<string, unknown>).socialSecurityWageBaseCents = Number.MAX_SAFE_INTEGER + 1; })[0]?.message ?? "", /non-negative safe integer/);
    assert.match(invalid((draft) => { (draft.payrollTax as Record<string, unknown>).medicareRateBasisPoints = 10_001; })[0]?.message ?? "", /basis points/);
    assert.match(invalid((draft) => { delete (draft.payrollTax as Record<string, unknown>).medicareRateBasisPoints; })[0]?.message ?? "", /Required/);
  });

  it("rejects invalid brackets, unsupported state representations, and missing sources", () => {
    assert.match(invalid((draft) => { const brackets = ((draft.federalIncomeTax as Record<string, unknown>).bracketsByStatus as Record<string, Array<Record<string, unknown>>>).single; brackets[1].upToCents = 1; })[0]?.message ?? "", /strictly increasing/);
    assert.match(invalid((draft) => { ((draft.federalIncomeTax as Record<string, unknown>).bracketsByStatus as Record<string, Array<Record<string, unknown>>>).single.pop(); })[0]?.message ?? "", /open-ended/);
    assert.match(invalid((draft) => { (draft.supportedStateWageTaxTreatments as Array<Record<string, unknown>>)[0].individualWageIncomeTax = "flat"; })[0]?.message ?? "", /Only the explicit/);
    assert.match(invalid((draft) => { draft.sources = []; })[0]?.message ?? "", /official source/);
  });

  it("serializes and hashes validated packets deterministically", () => {
    const ruleset = valid();
    assert.equal(serializeCanonicalTaxRuleset(ruleset), serializeCanonicalTaxRuleset(structuredClone(ruleset)));
    assert.equal(hashCanonicalTaxRuleset(ruleset), hashCanonicalTaxRuleset(structuredClone(ruleset)));
    assert.match(hashCanonicalTaxRuleset(ruleset), /^[a-f0-9]{64}$/);
  });

  it("converts exactly into the existing 2026 calculator ruleset", () => {
    assert.deepEqual(toTakeHomePayTaxRuleset(valid()), TAX_YEAR_2026_RULESET);
  });

  it("supports additive CanonicalTaxRuleset v2 with externalized state parameters while preserving v1 compatibility (FIN-01-ARCH-001)", () => {
    const v1 = valid() as CanonicalTaxRulesetV1;
    const v2Candidate = createCanonicalTaxRulesetV2(v1, PROVISIONAL_2026_STATE_PARAMETER_PACKETS);
    const result = validateCanonicalTaxRuleset(v2Candidate);
    assert.equal(result.ok, true, result.ok ? "" : JSON.stringify(result.errors));
    if (!result.ok) throw new Error("Expected valid v2 ruleset.");
    assert.equal(result.value.schemaVersion, TAX_RULESET_SCHEMA_VERSION_V2);
    assert.equal(result.value.stateIncomeTaxRulesets.length, PROVISIONAL_2026_STATE_PARAMETER_PACKETS.length);
    const convertedV2 = toTakeHomePayTaxRuleset(result.value);
    const { stateIncomeTaxRulesets, canonicalSha256, ...convertedFederalPayroll } = convertedV2;
    assert.deepEqual(convertedFederalPayroll, TAX_YEAR_2026_RULESET);
    assert.deepEqual(stateIncomeTaxRulesets, result.value.stateIncomeTaxRulesets);
    assert.equal(canonicalSha256, hashCanonicalTaxRuleset(result.value));
    assert.equal(hashCanonicalTaxRuleset(result.value), hashCanonicalTaxRuleset(structuredClone(result.value)));

    // v2 without stateIncomeTaxRulesets is rejected
    const missingStateField = { ...structuredClone(v1), schemaVersion: 2 };
    const missingRes = validateCanonicalTaxRuleset(missingStateField);
    assert.equal(missingRes.ok, false);

    // v1 with unexpected stateIncomeTaxRulesets is rejected
    const pollutedV1 = { ...structuredClone(v1), stateIncomeTaxRulesets: PROVISIONAL_2026_STATE_PARAMETER_PACKETS };
    const pollutedRes = validateCanonicalTaxRuleset(pollutedV1);
    assert.equal(pollutedRes.ok, false);

    // Cross-year state packet inside 2026 parent ruleset is rejected
    const crossYear = createCanonicalTaxRulesetV2(v1, [
      { ...PROVISIONAL_2026_STATE_PARAMETER_PACKETS[0], taxYear: 2027 },
    ]);
    const crossYearRes = validateCanonicalTaxRuleset(crossYear);
    assert.equal(crossYearRes.ok, false);
    if (!crossYearRes.ok) {
      assert.ok(crossYearRes.errors.some((e) => /must match parent ruleset taxYear/.test(e.message)));
    }

    // Unattested state rule cannot be marked runtime-authorized
    const unattestedAuth = createCanonicalTaxRulesetV2(v1, [
      { ...PROVISIONAL_2026_STATE_PARAMETER_PACKETS[0], reviewerAttested: false, runtimeAuthorization: "AUTHORIZED" },
    ]);
    const unattestedRes = validateCanonicalTaxRuleset(unattestedAuth);
    assert.equal(unattestedRes.ok, false);
    if (!unattestedRes.ok) {
      assert.ok(unattestedRes.errors.some((e) => /Unattested state rules cannot be runtime-authorized/.test(e.message)));
    }
  });
});
