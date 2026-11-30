import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import payrollProgramEvidence from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/payroll-program-evidence-2026.json";
import type { EmployeePayrollProgram } from "./payrollPrograms";
import { FUTURE_UNRESOLVED_EMPLOYEE_PAYROLL_PROGRAMS, PENDING_2026_EMPLOYEE_PAYROLL_PROGRAMS, aggregateIndependentPayrollPrograms, currentPayrollProgramEvidenceArtifactSha256, evaluateEmployeePayrollProgram, resolvePendingEmployeePayrollProgram } from "./payrollPrograms";

const cents = (value: number) => value as MoneyCents;
const source = { authority: "Synthetic", title: "Synthetic", citation: "Synthetic", url: null, publishedDate: null, accessedDate: null, version: "test" } as const;
const input = (facts: Record<string, string | number | boolean> = {}) => ({ taxYear: 2026 as const, filingStatus: "single" as const, geography: { residenceStateCode: "WA" as const }, earners: [{ id: "one", annualW2WagesCents: cents(15_000_000), stateSpecificFacts: { "synthetic-program:coveredWagesCents": 15_000_000, ...facts } }, { id: "two", annualW2WagesCents: cents(8_000_000), stateSpecificFacts: { "synthetic-program:coveredWagesCents": 8_000_000, ...facts } }] });
const program = (overrides: Partial<EmployeePayrollProgram> = {}): EmployeePayrollProgram => ({
  id: "synthetic-program",
  stateCode: "WA",
  independentCoverageStatus: "VERIFIED",
  contributionAllocation: { employeeRateBasisPoints: 100, employerRateBasisPoints: 0, employerMayPayEmployeeShare: false },
  wageBaseCents: cents(10_000_000),
  coveredWageDefinition: "Synthetic W-2 wages",
  requiredFacts: [],
  applicability: { exemptionFactKey: "exempt", employmentApplicabilityFactKey: "covered" },
  effectiveTaxYear: 2026,
  evidenceReferences: [source],
  unavailableReason: null,
  ...overrides,
});

const actual = (id: string) => {
  const resolved = resolvePendingEmployeePayrollProgram(id, { reviewerAttested: true, reviewerId: "synthetic-external-reviewer", programId: id, taxYear: 2026, evidenceArtifactSha256: currentPayrollProgramEvidenceArtifactSha256() });
  assert.ok(resolved);
  return resolved;
};
const programInput = (state: "AK" | "WA", earners: readonly Record<string, string | number | boolean>[]) => ({ taxYear: 2026 as const, filingStatus: "single" as const, geography: { residenceStateCode: state }, earners: earners.map((stateSpecificFacts, index) => ({ id: `earner-${index}`, annualW2WagesCents: cents(30_000_000), stateSpecificFacts })) });

describe("independent employee payroll programs", () => {
  it("applies per-earner wage caps across multiple earners", () => {
    const result = evaluateEmployeePayrollProgram(program(), input({ exempt: false, covered: true }));
    assert.equal(result.annualCents, cents(180_000));
  });

  it("supports uncapped contributions and an employer-paid employee-share adjustment", () => {
    const uncapped = evaluateEmployeePayrollProgram(program({ wageBaseCents: null, applicability: { exemptionFactKey: null, employmentApplicabilityFactKey: "covered" } }), input({ covered: true }));
    assert.equal(uncapped.annualCents, cents(230_000));
    const paid = evaluateEmployeePayrollProgram(program({ contributionAllocation: { employeeRateBasisPoints: 100, employerRateBasisPoints: 0, employerMayPayEmployeeShare: true } }), input({ exempt: false, covered: true, "synthetic-program:employerPaysEmployeeShare": true }));
    assert.equal(paid.annualCents, cents(0));
  });

  it("retains independent known contributions when a different program is unresolved", () => {
    const known = evaluateEmployeePayrollProgram(program(), input({ exempt: false, covered: true }));
    const unresolved = evaluateEmployeePayrollProgram(program({ id: "unresolved", independentCoverageStatus: "UNAVAILABLE", contributionAllocation: { employeeRateBasisPoints: null, employerRateBasisPoints: null, employerMayPayEmployeeShare: false }, unavailableReason: "Pending evidence" }), input({ exempt: false, covered: true }));
    const aggregate = aggregateIndependentPayrollPrograms([known, unresolved]);
    assert.equal(aggregate.knownAnnualCents, cents(180_000));
    assert.equal(aggregate.unresolved.length, 1);
  });

  it("requires exemption and employment applicability facts rather than assuming coverage", () => {
    assert.match(evaluateEmployeePayrollProgram(program(), input({ covered: true })).missingReason ?? "", /exemption fact/);
    assert.match(evaluateEmployeePayrollProgram(program(), input({ exempt: false })).missingReason ?? "", /employment applicability/);
  });

  it("keeps Alaska UI, Washington Paid Leave, and WA Cares as unavailable future contracts with no activated rates", () => {
    assert.deepEqual(FUTURE_UNRESOLVED_EMPLOYEE_PAYROLL_PROGRAMS.map((program) => program.id), ["AK-employee-unemployment-insurance", "WA-paid-leave", "WA-cares"]);
    for (const future of FUTURE_UNRESOLVED_EMPLOYEE_PAYROLL_PROGRAMS) {
      assert.equal(future.independentCoverageStatus, "UNAVAILABLE");
      assert.equal(future.contributionAllocation.employeeRateBasisPoints, null);
      assert.equal(evaluateEmployeePayrollProgram(future, input()).availability, "UNAVAILABLE");
    }
  });

  it("requires a current explicit reviewer authorization before pending actual program definitions resolve", () => {
    assert.equal(resolvePendingEmployeePayrollProgram("AK-employee-unemployment-insurance-2026", undefined), null);
    assert.equal(resolvePendingEmployeePayrollProgram("AK-employee-unemployment-insurance-2026", { reviewerAttested: true, reviewerId: "external", programId: "AK-employee-unemployment-insurance-2026", taxYear: 2026, evidenceArtifactSha256: "0".repeat(64) }), null);
    assert.equal(resolvePendingEmployeePayrollProgram("AK-employee-unemployment-insurance-2026", { reviewerAttested: true, reviewerId: "external", programId: "AK-employee-unemployment-insurance-2026", taxYear: 2025 as 2026, evidenceArtifactSha256: currentPayrollProgramEvidenceArtifactSha256() }), null);
    assert.equal(PENDING_2026_EMPLOYEE_PAYROLL_PROGRAMS.length, 3);
  });

  it("binds every actual program record to retained official-source bytes and an unattested pending-review decision", () => {
    for (const evidence of payrollProgramEvidence.programs.flatMap((program) => program.evidence)) {
      const bytes = readFileSync(resolve(process.cwd(), evidence.path));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), evidence.sha256);
    }
    for (const decision of payrollProgramEvidence.reviewerDecisions) {
      assert.equal(decision.reviewerAttestation.attested, false);
      assert.equal(decision.productionUseAuthorized, false);
    }
  });

  it("calculates Alaska UI independently per covered earner with its 2026 cap", () => {
    const alaska = actual("AK-employee-unemployment-insurance-2026");
    const facts = (wages: number) => ({ "AK-employee-unemployment-insurance-2026:coveredWagesCents": wages, "AK-employee-unemployment-insurance-2026:ordinaryCoveredEmployment": true, "AK-employee-unemployment-insurance-2026:exempt": false });
    assert.equal(evaluateEmployeePayrollProgram(alaska, programInput("AK", [facts(0)])).annualCents, cents(0));
    assert.equal(evaluateEmployeePayrollProgram(alaska, programInput("AK", [facts(2_500_000)])).annualCents, cents(12_500));
    assert.equal(evaluateEmployeePayrollProgram(alaska, programInput("AK", [facts(5_420_000)])).annualCents, cents(27_100));
    assert.equal(evaluateEmployeePayrollProgram(alaska, programInput("AK", [facts(10_000_000)])).annualCents, cents(27_100));
    assert.equal(evaluateEmployeePayrollProgram(alaska, programInput("AK", [facts(10_000_000), facts(10_000_000)])).annualCents, cents(54_200));
  });

  it("calculates Washington Paid Leave annual employee estimates with cap, covered wages, and employer absorption", () => {
    const paidLeave = actual("WA-paid-leave-2026");
    const facts = (wages: number, employerPays = false) => ({ "WA-paid-leave-2026:coveredWagesCents": wages, "WA-paid-leave-2026:ordinaryCoveredEmployment": true, "WA-paid-leave-2026:exempt": false, "WA-paid-leave-2026:employerPaysEmployeeShare": employerPays });
    assert.equal(evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [facts(10_000_000)])).annualCents, cents(80_716));
    assert.equal(evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [facts(18_450_000)])).annualCents, cents(148_921));
    assert.equal(evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [facts(25_000_000)])).annualCents, cents(148_921));
    assert.equal(evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [{ ...facts(10_000_000), "WA-paid-leave-2026:employerPaidEmployeeShareCents": 20_000 }])).annualCents, cents(60_716));
    assert.equal(evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [facts(10_000_000, true)])).annualCents, cents(0));
    assert.equal(evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [{ "WA-paid-leave-2026:coveredWagesCents": 9_000_000, "WA-paid-leave-2026:ordinaryCoveredEmployment": true, "WA-paid-leave-2026:exempt": false }])).annualCents, cents(72_644));
    assert.match(evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [{ "WA-paid-leave-2026:coveredWagesCents": 10_000_000, "WA-paid-leave-2026:exempt": false }])).missingReason ?? "", /employment applicability/);
  });

  it("calculates uncapped WA Cares, keeps exemption status independent, and aggregates without suppressing known programs", () => {
    const cares = actual("WA-cares-2026");
    const paidLeave = actual("WA-paid-leave-2026");
    const caresFacts = (wages: number, exempt: boolean) => ({ "WA-cares-2026:coveredWagesCents": wages, "WA-cares-2026:ordinaryCoveredEmployment": true, "WA-cares-2026:effectiveExemption": exempt });
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [caresFacts(10_000_000, false)])).annualCents, cents(58_000));
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [caresFacts(20_000_000, false)])).annualCents, cents(116_000));
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [caresFacts(20_000_000, true)])).annualCents, cents(0));
    assert.match(evaluateEmployeePayrollProgram(cares, programInput("WA", [{ "WA-cares-2026:coveredWagesCents": 10_000_000, "WA-cares-2026:ordinaryCoveredEmployment": true }])).missingReason ?? "", /exemption fact/);
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [caresFacts(10_000_000, false), caresFacts(20_000_000, true)])).annualCents, cents(58_000));
    const paid = evaluateEmployeePayrollProgram(paidLeave, programInput("WA", [{ "WA-paid-leave-2026:coveredWagesCents": 10_000_000, "WA-paid-leave-2026:ordinaryCoveredEmployment": true, "WA-paid-leave-2026:exempt": false, "WA-paid-leave-2026:employerPaysEmployeeShare": false }]));
    const care = evaluateEmployeePayrollProgram(cares, programInput("WA", [caresFacts(10_000_000, false)]));
    const aggregate = aggregateIndependentPayrollPrograms([paid, care, { id: "unresolved", availability: "UNAVAILABLE", annualCents: null, missingReason: "Other coverage unresolved" }]);
    assert.equal(aggregate.knownAnnualCents, cents(138_716));
    assert.equal(aggregate.unresolved.length, 1);
  });

  it("requires actual contribution-period covered wages for partial-year exemptions without annual-wage proration", () => {
    const cares = actual("WA-cares-2026");
    const facts = (status: string, periodWages?: number) => ({
      "WA-cares-2026:coveredWagesCents": 10_000_000,
      "WA-cares-2026:ordinaryCoveredEmployment": true,
      "WA-cares-2026:effectiveExemption": false,
      "WA-cares-2026:exemptionStatus": status,
      ...(periodWages === undefined ? {} : { "WA-cares-2026:contributionPeriodCoveredWagesCents": periodWages }),
    });
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [facts("FULL_YEAR_EXEMPT")])).annualCents, cents(0));
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [facts("NOT_EXEMPT")])).annualCents, cents(58_000));
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [facts("PARTIAL_YEAR_EXEMPT", 4_000_000)])).annualCents, cents(23_200));
    assert.match(evaluateEmployeePayrollProgram(cares, programInput("WA", [facts("PARTIAL_YEAR_EXEMPT")])).missingReason ?? "", /contribution-period covered-wage/);
    assert.match(evaluateEmployeePayrollProgram(cares, programInput("WA", [facts("UNKNOWN")])).missingReason ?? "", /invalid or unknown/);
    assert.equal(evaluateEmployeePayrollProgram(cares, programInput("WA", [facts("NOT_EXEMPT"), facts("FULL_YEAR_EXEMPT")])).annualCents, cents(58_000));
  });
});