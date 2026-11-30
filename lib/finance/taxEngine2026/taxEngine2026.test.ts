import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { US_STATE_AND_DC_CODES, type EmployeeStatePayrollTaxRule, type OfficialTaxSourceProvenance, type StateWageIncomeTaxRule, type TaxComponentResult } from "./contracts";
import { aggregateTaxCoverage } from "./coverage";
import { determineCoverageEligibility } from "./evidence";
import { evaluateStateWageIncomeTax } from "./stateIncomeTaxEvaluator";
import { evaluateEmployeeStatePayrollTax } from "./statePayrollTaxEvaluator";
import { validateNationwideTaxEngine2026Ruleset, validateRequiredTaxEngineInputs } from "./validate";

const cents = (value: number) => value as MoneyCents;
const source: OfficialTaxSourceProvenance = { authority: "Test authority", title: "Test source", citation: "Test citation", url: null, publishedDate: null, accessedDate: null, version: "test-1" };
type RulesetDraft = {
  id: string;
  version: string;
  taxYear: number;
  effectiveStart: string;
  effectiveEnd: string;
  sources: readonly OfficialTaxSourceProvenance[];
  employeeStatePayrollTaxRules: unknown[];
  localTaxCoverageByState: Record<string, unknown>;
  stateWageIncomeTaxRules: unknown[];
};
const baseRuleset = (): RulesetDraft => ({ id: "nationwide-2026-contract-test", version: "1", taxYear: 2026, effectiveStart: "2026-01-01", effectiveEnd: "2026-12-31", sources: [source], employeeStatePayrollTaxRules: [], localTaxCoverageByState: {}, stateWageIncomeTaxRules: [] });
const evidence = { ruleAppliesToTaxYear: true, requiredFactsAvailable: true, previouslyVerifiedRetentionPolicy: null } as const;
const component = (id: TaxComponentResult["id"], availability: TaxComponentResult["availability"], annualCents: MoneyCents | null, requiredForCompleteTotals = true, missingReason: string | null = null): TaxComponentResult => ({ id, availability, annualCents, requiredForCompleteTotals, missingReason, source, coverageEvidence: availability === "UNAVAILABLE" ? null : evidence });
const input = (earners = [{ id: "one", annualW2WagesCents: cents(1_000_000) }]) => ({ taxYear: 2026 as const, filingStatus: "single" as const, earners, geography: { residenceStateCode: "CA" as const } });
const incomeRule = (overrides: Partial<StateWageIncomeTaxRule> = {}): StateWageIncomeTaxRule => ({ stateCode: "CA", model: "flat", availability: "VERIFIED", rateBasisPoints: 1000, calculationScope: "household", requiredFacts: [], adjustments: [], credits: [], source, ...overrides } as StateWageIncomeTaxRule);
const payrollRule = (overrides: Partial<EmployeeStatePayrollTaxRule> = {}): EmployeeStatePayrollTaxRule => ({ id: "synthetic-payroll", stateCode: "CA", employeePaid: true, calculationScope: "perEarner", availability: "VERIFIED", rateBasisPoints: 1000, wageBaseCents: cents(100_000), requiredFacts: [], unavailableReason: null, source, ...overrides });

describe("Nationwide 2026 tax-engine contracts", () => {
  it("defines exactly all 50 state codes plus DC", () => {
    assert.equal(US_STATE_AND_DC_CODES.length, 51);
    assert.equal(new Set(US_STATE_AND_DC_CODES).size, 51);
    assert.ok(US_STATE_AND_DC_CODES.includes("DC"));
  });

  it("validates no-tax, flat, and progressive state models without embedding tax data", () => {
    const ruleset = baseRuleset();
    ruleset.stateWageIncomeTaxRules = [
      { stateCode: "TX", model: "none", availability: "VERIFIED", calculationScope: "household", requiredFacts: [], adjustments: [], credits: [], source },
      { stateCode: "CO", model: "flat", availability: "VERIFIED", rateBasisPoints: 1, calculationScope: "household", requiredFacts: [], adjustments: [], credits: [], source },
      { stateCode: "NY", model: "progressive", availability: "PREVIOUSLY_VERIFIED", bracketsByStatus: { single: [{ upToCents: null, rateBasisPoints: 1 }] }, calculationScope: "household", requiredFacts: [], adjustments: [], credits: [], source },
    ];
    const result = validateNationwideTaxEngine2026Ruleset(ruleset);
    assert.equal(result.ok, true, result.ok ? "" : JSON.stringify(result.errors));
  });

  it("rejects model-incompatible data and missing declared facts", () => {
    const invalidRule = baseRuleset();
    invalidRule.stateWageIncomeTaxRules = [{ stateCode: "CA", model: "flat", availability: "VERIFIED", calculationScope: "household", requiredFacts: [], adjustments: [], credits: [], source }];
    assert.equal(validateNationwideTaxEngine2026Ruleset(invalidRule).ok, false);
    const input = { taxYear: 2026 as const, filingStatus: "single" as const, earners: [{ id: "one", annualW2WagesCents: cents(10_000) }], geography: { residenceStateCode: "CA" as const } };
    const result = validateRequiredTaxEngineInputs(input, [{ key: "city", scope: "geography" }, { key: "employerPlan", scope: "earner" }]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.errors.length, 2);
  });

  it("checks each earner when a per-earner state fact is required", () => {
    const input = { taxYear: 2026 as const, filingStatus: "marriedFilingJointly" as const, earners: [{ id: "one", annualW2WagesCents: cents(10_000), stateSpecificFacts: { plan: true } }, { id: "two", annualW2WagesCents: cents(20_000) }], geography: { residenceStateCode: "WA" as const } };
    const result = validateRequiredTaxEngineInputs(input, [{ key: "plan", scope: "earner" }]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.errors[0]!.path, /earners\[1\]/);
  });

  it("keeps verified zero distinct from unavailable and preserves known-tax results with local coverage unavailable", () => {
    const result = aggregateTaxCoverage({ annualHouseholdIncomeCents: cents(10_000_000), annualHousingCents: cents(2_400_000), annualLivingExpensesCents: cents(1_200_000), components: [
      component("federalIncomeTax", "VERIFIED", cents(1_000_000)),
      component("stateIncomeTax", "VERIFIED", cents(200_000)),
      component("stateEmployeePayrollTax", "VERIFIED", cents(0)),
      component("localIncomeTax", "UNAVAILABLE", null, true, "ZIP resolves to multiple local jurisdictions."),
      component("localEmployeePayrollTax", "NOT_APPLICABLE", null),
    ] });
    assert.equal(result.knownTaxSubtotalCents, cents(1_200_000));
    assert.equal(result.annualKnownTaxTakeHomeCents, cents(8_800_000));
    assert.equal(result.annualKnownTaxSavingsCents, cents(5_200_000));
    assert.equal(result.completeTotalsEligible, false);
    assert.equal(result.annualCompleteTakeHomeCents, null);
    assert.deepEqual(result.missingComponents, [{ id: "localIncomeTax", reason: "ZIP resolves to multiple local jurisdictions." }]);
  });

  it("enforces PREVIOUSLY_VERIFIED retention-policy eligibility without promoting it to verified", () => {
    assert.equal(determineCoverageEligibility("PREVIOUSLY_VERIFIED", evidence).eligible, false);
    const authorized = { ...evidence, previouslyVerifiedRetentionPolicy: { policyId: "retention-2026", documentReference: "synthetic-policy", authorizedTaxYear: 2026 as const, authorizesUse: true } };
    assert.deepEqual(determineCoverageEligibility("PREVIOUSLY_VERIFIED", authorized), { eligible: true, reason: null });
    const result = aggregateTaxCoverage({ annualHouseholdIncomeCents: cents(100_000), components: [component("federalIncomeTax", "PREVIOUSLY_VERIFIED", cents(10_000))] });
    assert.equal(result.knownTaxSubtotalCents, 0);
    assert.equal(result.completeTotalsEligible, false);
    assert.match(result.missingComponents[0]!.reason, /retention policy/);
  });
});

describe("Nationwide 2026 synthetic state evaluators", () => {
  it("calculates a flat state tax with supported deductions, exemptions, and credits", () => {
    const rule = incomeRule({ adjustments: [{ id: "synthetic-deduction", kind: "deduction", requiredFactKeys: [], source }, { id: "synthetic-exemption", kind: "exemption", requiredFactKeys: [], source }], credits: [{ id: "synthetic-credit", requiredFactKeys: [], source }] });
    const result = evaluateStateWageIncomeTax(rule, { ...input(), deductions: [{ id: "synthetic-deduction", amountCents: cents(100_000) }], exemptions: [{ id: "synthetic-exemption", amountCents: cents(50_000) }], credits: [{ id: "synthetic-credit", amountCents: cents(20_000) }] });
    assert.equal(result.availability, "VERIFIED");
    assert.equal(result.taxableIncomeCents, cents(850_000));
    assert.equal(result.grossTaxCents, cents(85_000));
    assert.equal(result.creditCents, cents(20_000));
    assert.equal(result.annualCents, cents(65_000));
  });

  it("calculates progressive bracket boundaries and reports a missing filing-status schedule", () => {
    const rule = incomeRule({ model: "progressive", bracketsByStatus: { single: [{ upToCents: cents(100_000), rateBasisPoints: 1000 }, { upToCents: null, rateBasisPoints: 2000 }] } } as Partial<StateWageIncomeTaxRule>);
    const result = evaluateStateWageIncomeTax(rule, input([{ id: "one", annualW2WagesCents: cents(150_000) }]));
    assert.equal(result.annualCents, cents(20_000));
    const missingStatus = evaluateStateWageIncomeTax(rule, { ...input(), filingStatus: "headOfHousehold" });
    assert.equal(missingStatus.availability, "UNAVAILABLE");
    assert.match(missingStatus.missingReason ?? "", /filing status/);
  });

  it("returns a neutral no-income-tax component and explicit missing-fact and unavailable-model results", () => {
    assert.equal(evaluateStateWageIncomeTax(incomeRule({ model: "none", availability: "VERIFIED" } as Partial<StateWageIncomeTaxRule>), input()).availability, "NOT_APPLICABLE");
    const required = incomeRule({ requiredFacts: [{ key: "syntheticFact", scope: "household", description: "Synthetic test fact" }] });
    const missing = evaluateStateWageIncomeTax(required, input());
    assert.equal(missing.annualCents, null);
    assert.match(missing.missingReason ?? "", /Required state-specific fact/);
    const unavailable = incomeRule({ model: "requiresAdditionalInputs", availability: "UNAVAILABLE", unavailableReason: "Synthetic additional facts required" } as Partial<StateWageIncomeTaxRule>);
    assert.equal(evaluateStateWageIncomeTax(unavailable, input()).availability, "UNAVAILABLE");
  });

  it("uses per-earner wage bases and supports household-level payroll calculations", () => {
    const earners = [{ id: "one", annualW2WagesCents: cents(150_000) }, { id: "two", annualW2WagesCents: cents(150_000) }];
    assert.equal(evaluateEmployeeStatePayrollTax(payrollRule(), input(earners)).annualCents, cents(20_000));
    assert.equal(evaluateEmployeeStatePayrollTax(payrollRule({ calculationScope: "household" }), input(earners)).annualCents, cents(10_000));
  });

  it("does not deduct unsupported or employer-paid payroll rules", () => {
    const employerPaid = evaluateEmployeeStatePayrollTax(payrollRule({ employeePaid: false }), input());
    assert.equal(employerPaid.availability, "UNAVAILABLE");
    assert.match(employerPaid.missingReason ?? "", /employee-paid/);
    const missingFact = evaluateEmployeeStatePayrollTax(payrollRule({ requiredFacts: [{ key: "plan", scope: "earner", description: "Synthetic plan" }] }), input());
    assert.equal(missingFact.annualCents, null);
    const unavailable = evaluateEmployeeStatePayrollTax(payrollRule({ availability: "UNAVAILABLE", rateBasisPoints: null, unavailableReason: "Synthetic payroll condition unsupported" }), input());
    assert.equal(unavailable.availability, "UNAVAILABLE");
  });
});