import { createHash } from "node:crypto";
import acceptanceRecord from "@/scripts/research/artifacts/texas-2026/texas-2026-component-acceptance-record.json";
import evidencePacket from "@/scripts/research/artifacts/texas-2026/texas-2026-tax-evidence-packet.json";
import type { EmployeeStatePayrollTaxRule, LocalTaxCoverage, OfficialTaxSourceProvenance, StateWageIncomeTaxRule, TaxComponentCoverageEvidence, TaxComponentResult } from "../contracts";

export const TEXAS_2026_ACCEPTANCE_RECORD_ID = "FIN-01-TAX-004B-004D-texas-component-acceptance-v2";
export const TEXAS_2026_EVIDENCE_PACKET_ID = "FIN-01-TAX-004A-004D-texas-2026-evidence-packet-v2";

export type Texas2026AcceptanceAuthorization = Readonly<{
  reviewerAttested: true;
  reviewerId: string;
  acceptanceRecordId: string;
  evidencePacketId: string;
  acceptanceRecordSha256: string;
  evidencePacketSha256: string;
}>;

export type Texas2026ProductionEligibility = Readonly<{
  eligible: boolean;
  reason: string | null;
  currentAcceptanceRecordSha256: string;
  currentEvidencePacketSha256: string;
}>;

export type Texas2026RulesForUse = Readonly<{
  stateIncomeTaxRule: StateWageIncomeTaxRule;
  localIncomeTax: TaxComponentResult;
  unemploymentEmployeeDeduction: TaxComponentResult;
  stateEmployeePayrollTax: TaxComponentResult;
  localEmployeePayrollTax: TaxComponentResult;
  pendingAcceptance: true;
}>;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonicalize(item)]));
  }
  return value;
}

/** Changes whenever the imported acceptance record content changes. */
export function currentTexas2026AcceptanceRecordSha256(): string {
  return createHash("sha256").update(JSON.stringify(canonicalize(acceptanceRecord)), "utf8").digest("hex");
}

/** Changes whenever the imported evidence packet content changes. */
export function currentTexas2026EvidencePacketSha256(): string {
  return createHash("sha256").update(JSON.stringify(canonicalize(evidencePacket)), "utf8").digest("hex");
}

const evidence: TaxComponentCoverageEvidence = {
  ruleAppliesToTaxYear: true,
  requiredFactsAvailable: true,
  previouslyVerifiedRetentionPolicy: null,
};

const constitutionSource: OfficialTaxSourceProvenance = {
  authority: "Texas Constitution and Statutes",
  title: "The Texas Constitution, Article VIII — Taxation and Revenue",
  citation: "Article VIII, Section 24-a: the legislature may not impose a tax on the net incomes of individuals.",
  url: "https://statutes.capitol.texas.gov/Docs/CN/htm/CN.8.htm",
  publishedDate: null,
  accessedDate: null,
  version: "FIN-01-TAX-004A",
};

const starSource: OfficialTaxSourceProvenance = {
  authority: "Texas Comptroller of Public Accounts",
  title: "STAR 9610803L",
  citation: "Current, non-superseded Comptroller memorandum: Texas and its political subdivisions impose no income tax on individual income.",
  url: "https://api.comptroller.texas.gov/star/v1/view/9610803L",
  publishedDate: "1996-10-01",
  accessedDate: null,
  version: "FIN-01-TAX-004B",
};

const twcSource: OfficialTaxSourceProvenance = {
  authority: "Texas Workforce Commission",
  title: "Unemployment Benefit Services Frequently Asked Questions",
  citation: "Unemployment benefits are funded by employer taxes; employers may not deduct unemployment-benefit taxes from employee paychecks.",
  url: "https://apps.twc.texas.gov/UBS/prfaq.do",
  publishedDate: null,
  accessedDate: null,
  version: "FIN-01-TAX-004A",
};

const pendingReason = "Texas 2026 component definition is pending required reviewer attestation for its exact evidence record.";
const unresolvedStatePayrollReason = "Texas statewide employee-paid payroll-tax coverage is unresolved. The employer-paid unemployment exclusion, federal-tax examples, and voluntary-benefit guidance do not establish a zero employee payroll amount; public-employer and retirement-system-specific facts are unsupported.";
const unresolvedLocalPayrollReason = "Texas local employee payroll-tax coverage is unresolved. Statewide income-tax and payroll-deduction sources do not establish an exhaustive county, city, school-district, or other local payroll-levy conclusion.";

/** Evidence-backed definition for synthetic/test use; production use is separately gated. */
export const TEXAS_2026_PENDING_STATE_INCOME_TAX_RULE: StateWageIncomeTaxRule = {
  stateCode: "TX",
  model: "none",
  availability: "NOT_APPLICABLE",
  calculationScope: "household",
  requiredFacts: [],
  adjustments: [],
  credits: [],
  source: constitutionSource,
};

export const TEXAS_2026_PENDING_LOCAL_INCOME_TAX: TaxComponentResult = {
  id: "localIncomeTax",
  availability: "NOT_APPLICABLE",
  annualCents: null,
  requiredForCompleteTotals: true,
  missingReason: null,
  source: starSource,
  coverageEvidence: evidence,
};

/** Texas unemployment tax is employer-paid and is not an employee take-home deduction. */
export const TEXAS_2026_PENDING_UNEMPLOYMENT_EMPLOYER_PAID_EXCLUSION: TaxComponentResult = {
  id: "stateEmployeePayrollTax",
  availability: "NOT_APPLICABLE",
  annualCents: null,
  requiredForCompleteTotals: false,
  missingReason: null,
  source: twcSource,
  coverageEvidence: evidence,
};

export const TEXAS_2026_PENDING_STATE_EMPLOYEE_PAYROLL_TAX: TaxComponentResult = {
  id: "stateEmployeePayrollTax",
  availability: "UNAVAILABLE",
  annualCents: null,
  requiredForCompleteTotals: true,
  missingReason: unresolvedStatePayrollReason,
  source: twcSource,
  coverageEvidence: null,
};

export const TEXAS_2026_PENDING_LOCAL_EMPLOYEE_PAYROLL_TAX: TaxComponentResult = {
  id: "localEmployeePayrollTax",
  availability: "UNAVAILABLE",
  annualCents: null,
  requiredForCompleteTotals: true,
  missingReason: unresolvedLocalPayrollReason,
  source: null,
  coverageEvidence: null,
};

/** A schema-compatible unresolved placeholder; it is deliberately not a zero-rate tax rule. */
export const TEXAS_2026_PENDING_STATE_EMPLOYEE_PAYROLL_RULE: EmployeeStatePayrollTaxRule = {
  id: "tx-state-employee-payroll-2026-unresolved",
  stateCode: "TX",
  employeePaid: false,
  calculationScope: "perEarner",
  availability: "UNAVAILABLE",
  rateBasisPoints: null,
  wageBaseCents: null,
  requiredFacts: [],
  unavailableReason: unresolvedStatePayrollReason,
  source: twcSource,
};

export const TEXAS_2026_LOCAL_INCOME_TAX_COVERAGE: LocalTaxCoverage = {
  availability: "NOT_APPLICABLE",
  resolutionStatus: "RESOLVED",
  jurisdiction: null,
  unavailableReason: null,
  source: starSource,
};

export const TEXAS_2026_LOCAL_EMPLOYEE_PAYROLL_TAX_COVERAGE: LocalTaxCoverage = {
  availability: "UNAVAILABLE",
  resolutionStatus: "UNAVAILABLE",
  jurisdiction: null,
  unavailableReason: unresolvedLocalPayrollReason,
  source: null,
};

export const TEXAS_2026_PENDING_RULES: Texas2026RulesForUse = {
  stateIncomeTaxRule: TEXAS_2026_PENDING_STATE_INCOME_TAX_RULE,
  localIncomeTax: TEXAS_2026_PENDING_LOCAL_INCOME_TAX,
  unemploymentEmployeeDeduction: TEXAS_2026_PENDING_UNEMPLOYMENT_EMPLOYER_PAID_EXCLUSION,
  stateEmployeePayrollTax: TEXAS_2026_PENDING_STATE_EMPLOYEE_PAYROLL_TAX,
  localEmployeePayrollTax: TEXAS_2026_PENDING_LOCAL_EMPLOYEE_PAYROLL_TAX,
  pendingAcceptance: true,
};

/**
 * The evidence file remains unattested. This function accepts only an externally
 * supplied authorization that is bound to the exact current record and packet.
 */
export function determineTexas2026ProductionEligibility(authorization: Texas2026AcceptanceAuthorization | null | undefined): Texas2026ProductionEligibility {
  const currentAcceptanceRecordSha256 = currentTexas2026AcceptanceRecordSha256();
  const currentEvidencePacketSha256 = currentTexas2026EvidencePacketSha256();
  if (!authorization) return { eligible: false, reason: "Texas 2026 rules require an explicit reviewer attestation authorization.", currentAcceptanceRecordSha256, currentEvidencePacketSha256 };
  if (!authorization.reviewerId.trim()) return { eligible: false, reason: "Reviewer identity is required for Texas 2026 authorization.", currentAcceptanceRecordSha256, currentEvidencePacketSha256 };
  if (authorization.acceptanceRecordId !== TEXAS_2026_ACCEPTANCE_RECORD_ID || authorization.evidencePacketId !== TEXAS_2026_EVIDENCE_PACKET_ID) {
    return { eligible: false, reason: "Texas authorization does not identify the required acceptance record and evidence packet.", currentAcceptanceRecordSha256, currentEvidencePacketSha256 };
  }
  if (authorization.acceptanceRecordSha256 !== currentAcceptanceRecordSha256) {
    return { eligible: false, reason: "Texas authorization is stale because it does not match the current acceptance-record content hash.", currentAcceptanceRecordSha256, currentEvidencePacketSha256 };
  }
  if (authorization.evidencePacketSha256 !== currentEvidencePacketSha256) {
    return { eligible: false, reason: "Texas authorization is stale because it does not match the current evidence-packet content hash.", currentAcceptanceRecordSha256, currentEvidencePacketSha256 };
  }
  return { eligible: true, reason: null, currentAcceptanceRecordSha256, currentEvidencePacketSha256 };
}

/** Production callers receive no rule definitions until an external authorization passes exact-evidence gating. */
export function resolveTexas2026RulesForProduction(authorization: Texas2026AcceptanceAuthorization | null | undefined): Readonly<{ eligible: boolean; reason: string | null; rules: Texas2026RulesForUse | null }> {
  const eligibility = determineTexas2026ProductionEligibility(authorization);
  return eligibility.eligible
    ? { eligible: true, reason: null, rules: TEXAS_2026_PENDING_RULES }
    : { eligible: false, reason: eligibility.reason ?? pendingReason, rules: null };
}

export const TEXAS_2026_EVIDENCE_PACKET_REFERENCE = evidencePacket.packetId;