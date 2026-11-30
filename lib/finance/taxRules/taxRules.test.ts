import assert from "node:assert/strict";
import { describe, it } from "node:test";
import packet from "./packets/us-w2-income-payroll-2026.json";
import { hashCanonicalTaxRuleset, serializeCanonicalTaxRuleset } from "./canonical";
import { toTakeHomePayTaxRuleset } from "./toTakeHomePayRuleset";
import { validateCanonicalTaxRuleset } from "./validate";
import { TAX_YEAR_2026_RULESET } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";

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
    assert.match(invalid((draft) => { draft.schemaVersion = 2; })[0]?.message ?? "", /Only schema/);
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
});