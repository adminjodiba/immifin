import { addCents, scaleCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { createHash } from "node:crypto";
import payrollProgramEvidence from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/payroll-program-evidence-2026.json";
import type { OfficialTaxSourceProvenance, RequiredFact, StateOrDistrictCode, TaxDataAvailability, TaxEngine2026Input } from "./contracts";

/** A program is independently covered: one unresolved program cannot erase another's known result. */
export type PayrollProgramCoverageStatus = "VERIFIED" | "PREVIOUSLY_VERIFIED" | "UNAVAILABLE";
export type PayrollProgramContributionAllocation = Readonly<{
  employeeRateBasisPoints: number | null;
  /** Exact employee multiplier for annual estimates when an allocation creates more than four decimal places. */
  employeeRateDecimal?: string | null;
  employerRateBasisPoints: number | null;
  employerMayPayEmployeeShare: boolean;
}>;
export type PayrollProgramApplicability = Readonly<{
  exemptionFactKey: string | null;
  employmentApplicabilityFactKey: string | null;
}>;

export type EmployeePayrollProgram = Readonly<{
  id: string;
  stateCode: StateOrDistrictCode;
  /** Independent program-level coverage; this is never inferred from a state-wide conclusion. */
  independentCoverageStatus: PayrollProgramCoverageStatus;
  contributionAllocation: PayrollProgramContributionAllocation;
  /** Per-earner ceiling; null explicitly means this program is uncapped. */
  wageBaseCents: MoneyCents | null;
  coveredWageDefinition: string;
  requiredFacts: readonly RequiredFact[];
  applicability: PayrollProgramApplicability;
  effectiveTaxYear: 2026;
  evidenceReferences: readonly OfficialTaxSourceProvenance[];
  unavailableReason: string | null;
}>;
export type PayrollProgramEvaluation = Readonly<{ id: string; availability: TaxDataAvailability; annualCents: MoneyCents | null; missingReason: string | null }>;
export type PendingPayrollProgramAuthorization = Readonly<{ reviewerAttested: true; reviewerId: string; programId: string; taxYear: 2026; evidenceArtifactSha256: string }>;
type ExemptionStatus = "FULL_YEAR_EXEMPT" | "NOT_EXEMPT" | "PARTIAL_YEAR_EXEMPT";
const ZERO = 0 as MoneyCents;
const add = (left: MoneyCents, right: MoneyCents): MoneyCents => { const result = addCents(left, right); if (result.status !== "ok") throw new Error("Payroll-program total exceeded supported money range."); return result.value; };

const canonicalize = (value: unknown): unknown => Array.isArray(value) ? value.map(canonicalize) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonicalize(item)])) : value;
export const currentPayrollProgramEvidenceArtifactSha256 = (): string => createHash("sha256").update(JSON.stringify(canonicalize(payrollProgramEvidence)), "utf8").digest("hex");

/** Standalone annual estimator only; callers supply covered wages explicitly, never infer them from all W-2 wages. */
export function evaluateEmployeePayrollProgram(program: EmployeePayrollProgram, input: TaxEngine2026Input): PayrollProgramEvaluation {
  if (program.independentCoverageStatus !== "VERIFIED" || program.contributionAllocation.employeeRateBasisPoints === null) return { id: program.id, availability: "UNAVAILABLE", annualCents: null, missingReason: program.unavailableReason ?? "Payroll program is not accepted for calculation." };
  for (const earner of input.earners) {
    const facts = earner.stateSpecificFacts ?? {};
    const coveredWageKey = `${program.id}:coveredWagesCents`;
    if (!Number.isSafeInteger(facts[coveredWageKey]) || (facts[coveredWageKey] as number) < 0) return { id: program.id, availability: "UNAVAILABLE", annualCents: null, missingReason: `Required covered-wage fact '${coveredWageKey}' is missing or invalid.` };
    const exemptionStatus = facts[`${program.id}:exemptionStatus`];
    if (exemptionStatus !== undefined && exemptionStatus !== "FULL_YEAR_EXEMPT" && exemptionStatus !== "NOT_EXEMPT" && exemptionStatus !== "PARTIAL_YEAR_EXEMPT") return { id: program.id, availability: "UNAVAILABLE", annualCents: null, missingReason: `Exemption status '${program.id}:exemptionStatus' is invalid or unknown.` };
    if (program.applicability.exemptionFactKey && exemptionStatus === undefined && facts[program.applicability.exemptionFactKey] === undefined) return { id: program.id, availability: "UNAVAILABLE", annualCents: null, missingReason: `Required exemption fact '${program.applicability.exemptionFactKey}' is missing.` };
    if (exemptionStatus === "PARTIAL_YEAR_EXEMPT") {
      const contributionPeriodWageKey = `${program.id}:contributionPeriodCoveredWagesCents`;
      if (!Number.isSafeInteger(facts[contributionPeriodWageKey]) || (facts[contributionPeriodWageKey] as number) < 0) return { id: program.id, availability: "UNAVAILABLE", annualCents: null, missingReason: `Partial-year exemption requires explicit contribution-period covered-wage fact '${contributionPeriodWageKey}'; annual wages are not prorated.` };
    }
    if (program.applicability.employmentApplicabilityFactKey && facts[program.applicability.employmentApplicabilityFactKey] !== true) return { id: program.id, availability: "UNAVAILABLE", annualCents: null, missingReason: `Required employment applicability fact '${program.applicability.employmentApplicabilityFactKey}' is missing or false.` };
  }
  let total = ZERO;
  for (const earner of input.earners) {
    const facts = earner.stateSpecificFacts ?? {};
    const exemptionStatus = facts[`${program.id}:exemptionStatus`] as ExemptionStatus | undefined;
    if (exemptionStatus === "FULL_YEAR_EXEMPT" || (exemptionStatus === undefined && program.applicability.exemptionFactKey && facts[program.applicability.exemptionFactKey] === true)) continue;
    const coveredWages = (exemptionStatus === "PARTIAL_YEAR_EXEMPT" ? facts[`${program.id}:contributionPeriodCoveredWagesCents`] : facts[`${program.id}:coveredWagesCents`]) as MoneyCents;
    const wages = program.wageBaseCents === null ? coveredWages : Math.min(coveredWages, program.wageBaseCents) as MoneyCents;
    const multiplier = program.contributionAllocation.employeeRateDecimal ?? (program.contributionAllocation.employeeRateBasisPoints / 10_000).toFixed(4);
    const result = scaleCents(wages, multiplier, `${program.id}-employee-rate`);
    if (result.status !== "ok") throw new Error("Payroll-program calculation failed.");
    const employerPaidKey = `${program.id}:employerPaidEmployeeShareCents`;
    const employerPaidFact = facts[employerPaidKey];
    if (employerPaidFact !== undefined && (!program.contributionAllocation.employerMayPayEmployeeShare || !Number.isSafeInteger(employerPaidFact) || (employerPaidFact as number) < 0 || (employerPaidFact as number) > result.value)) return { id: program.id, availability: "UNAVAILABLE", annualCents: null, missingReason: `Employer-paid employee-share fact '${employerPaidKey}' is invalid.` };
    const employerPaidCents = facts[`${program.id}:employerPaysEmployeeShare`] === true ? result.value : (employerPaidFact ?? 0) as MoneyCents;
    total = add(total, (result.value - employerPaidCents) as MoneyCents);
  }
  return { id: program.id, availability: "VERIFIED", annualCents: total, missingReason: null };
}
/** Independently supported programs aggregate without being blocked by an unrelated unresolved program. */
export function aggregateIndependentPayrollPrograms(results: readonly PayrollProgramEvaluation[]): Readonly<{ knownAnnualCents: MoneyCents; unresolved: readonly PayrollProgramEvaluation[] }> {
  return { knownAnnualCents: results.filter((result) => result.availability === "VERIFIED" && result.annualCents !== null).reduce((total, result) => add(total, result.annualCents!), ZERO), unresolved: results.filter((result) => result.availability !== "VERIFIED") };
}

const futureProgramEvidence: OfficialTaxSourceProvenance = {
  authority: "Pending retained official-source research",
  title: "Program-level evidence pending acceptance",
  citation: "No rate or calculation activation is authorized by this placeholder.",
  url: null,
  publishedDate: null,
  accessedDate: null,
  version: "FIN-01-TAX-005C-pending",
};

/** Future-compatible contracts only. These program rates and calculations remain unavailable. */
export const FUTURE_UNRESOLVED_EMPLOYEE_PAYROLL_PROGRAMS: readonly EmployeePayrollProgram[] = [
  "AK-employee-unemployment-insurance",
  "WA-paid-leave",
  "WA-cares",
].map((id) => ({
  id,
  stateCode: id.startsWith("AK-") ? "AK" : "WA",
  independentCoverageStatus: "UNAVAILABLE",
  contributionAllocation: { employeeRateBasisPoints: null, employerRateBasisPoints: null, employerMayPayEmployeeShare: false },
  wageBaseCents: null,
  coveredWageDefinition: "Pending accepted program-specific covered-wage definition.",
  requiredFacts: [],
  applicability: { exemptionFactKey: null, employmentApplicabilityFactKey: null },
  effectiveTaxYear: 2026,
  evidenceReferences: [futureProgramEvidence],
  unavailableReason: "Program evidence, rates, applicability, and calculation requirements remain pending acceptance.",
}));

const evidenceSource = (title: string, citation: string, version: string): OfficialTaxSourceProvenance => ({ authority: "Retained official-source evidence", title, citation, url: null, publishedDate: null, accessedDate: null, version });
const pendingProgram = (id: string): EmployeePayrollProgram | undefined => {
  const artifact = payrollProgramEvidence.programs.find((program) => program.programId === id);
  if (!artifact) return undefined;
  if (id === "AK-employee-unemployment-insurance-2026") return { id, stateCode: "AK", independentCoverageStatus: "VERIFIED", contributionAllocation: { employeeRateBasisPoints: 50, employeeRateDecimal: "0.005", employerRateBasisPoints: null, employerMayPayEmployeeShare: false }, wageBaseCents: 5_420_000 as MoneyCents, coveredWageDefinition: "Declared Alaska Employment Security Tax covered wages for this earner.", requiredFacts: [], applicability: { exemptionFactKey: `${id}:exempt`, employmentApplicabilityFactKey: `${id}:ordinaryCoveredEmployment` }, effectiveTaxYear: 2026, evidenceReferences: [evidenceSource("Alaska 2026 UI rates", "0.50% employee rate; $54,200 base.", artifact.evidence[0]!.sha256)], unavailableReason: null };
  if (id === "WA-paid-leave-2026") return { id, stateCode: "WA", independentCoverageStatus: "VERIFIED", contributionAllocation: { employeeRateBasisPoints: 80.7159, employeeRateDecimal: "0.00807159", employerRateBasisPoints: 32.2841, employerMayPayEmployeeShare: true }, wageBaseCents: 18_450_000 as MoneyCents, coveredWageDefinition: "Declared Washington Paid Leave gross wages excluding tips for this earner.", requiredFacts: [], applicability: { exemptionFactKey: `${id}:exempt`, employmentApplicabilityFactKey: `${id}:ordinaryCoveredEmployment` }, effectiveTaxYear: 2026, evidenceReferences: [evidenceSource("Washington Paid Leave 2026 premium", "1.13% total; 71.43% employee allocation; $184,500 cap.", artifact.evidence[1]!.sha256)], unavailableReason: null };
  return { id, stateCode: "WA", independentCoverageStatus: "VERIFIED", contributionAllocation: { employeeRateBasisPoints: 58, employeeRateDecimal: "0.0058", employerRateBasisPoints: null, employerMayPayEmployeeShare: true }, wageBaseCents: null, coveredWageDefinition: "Declared WA Cares gross wages excluding tips for this earner.", requiredFacts: [], applicability: { exemptionFactKey: `${id}:effectiveExemption`, employmentApplicabilityFactKey: `${id}:ordinaryCoveredEmployment` }, effectiveTaxYear: 2026, evidenceReferences: [evidenceSource("WA Cares employer role", "0.58% employee premium on gross wages excluding tips; no cap.", artifact.evidence[0]!.sha256)], unavailableReason: null };
};

export const PENDING_2026_EMPLOYEE_PAYROLL_PROGRAMS = ["AK-employee-unemployment-insurance-2026", "WA-paid-leave-2026", "WA-cares-2026"].map((id) => pendingProgram(id)!) as readonly EmployeePayrollProgram[];

/** Pending-review definition resolution only; it is not production authorization or calculator integration. */
export function resolvePendingEmployeePayrollProgram(programId: string, authorization: PendingPayrollProgramAuthorization | null | undefined): EmployeePayrollProgram | null {
  if (!authorization || !authorization.reviewerId.trim() || authorization.programId !== programId || authorization.taxYear !== 2026 || authorization.evidenceArtifactSha256 !== currentPayrollProgramEvidenceArtifactSha256()) return null;
  return PENDING_2026_EMPLOYEE_PAYROLL_PROGRAMS.find((program) => program.id === programId) ?? null;
}