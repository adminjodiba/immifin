import reviewerDecisionRegister from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json";
import type { LocalTaxCoverage, OfficialTaxSourceProvenance, StateOrDistrictCode, StateWageIncomeTaxRule, TaxComponentResult } from "./contracts";

export type PendingJurisdictionRuleComponent = "stateIndividualIncomeTax" | "localIndividualIncomeTax" | "employerPaidExclusions";
export type PendingJurisdictionRuleAuthorization = Readonly<{
  reviewerAttested: true;
  reviewerId: string;
  jurisdiction: StateOrDistrictCode;
  component: PendingJurisdictionRuleComponent;
  evidencePacketSha256: string;
  acceptanceRecordSha256: string | null;
}>;
export type PendingJurisdictionNoIncomeTaxDefinition = Readonly<{
  stateCode: StateOrDistrictCode;
  component: "stateIndividualIncomeTax" | "localIndividualIncomeTax";
  source: OfficialTaxSourceProvenance;
  pendingAcceptance: true;
}>;
export type PendingEmployerPaidExclusionDefinition = Readonly<{
  stateCode: StateOrDistrictCode;
  component: "employerPaidExclusions";
  source: OfficialTaxSourceProvenance;
  pendingAcceptance: true;
}>;

type Decision = (typeof reviewerDecisionRegister.decisions)[number];
/** Immutable SHA-256 of the canonical retained decision register. Kept browser-safe for calculator runtime validation. */
export const canonicalPendingJurisdictionDecisionRegisterSha256 = (): string => "7f9ab34c29362e16deb3a84648e47cf636a260047cd9763d8290b9d575c2c0f6";

function source(stateCode: StateOrDistrictCode, component: PendingJurisdictionRuleComponent): OfficialTaxSourceProvenance {
  const decision = decisionFor(stateCode, component);
  return {
    authority: "IMMIFIN retained official-source research",
    title: `${stateCode} 2026 pending-review ${component}`,
    citation: `Pending reviewer decision bound to ${decision.evidencePacket.id}.`,
    url: null,
    publishedDate: null,
    accessedDate: null,
    version: `FIN-01-TAX-005C:${decision.evidencePacket.sha256}`,
  };
}
function decisionFor(stateCode: StateOrDistrictCode, component: PendingJurisdictionRuleComponent): Decision {
  const decision = reviewerDecisionRegister.decisions.find((candidate) => candidate.jurisdiction === stateCode && candidate.component === component);
  if (!decision) throw new Error(`No pending reviewer decision exists for ${stateCode}:${component}.`);
  return decision;
}
function authorizationReason(authorization: PendingJurisdictionRuleAuthorization | null | undefined): string | null {
  if (!authorization) return "Pending jurisdiction rules require an explicit external reviewer authorization.";
  if (!authorization.reviewerId.trim()) return "Reviewer identity is required for pending jurisdiction-rule authorization.";
  const decision = decisionFor(authorization.jurisdiction, authorization.component);
  if (authorization.evidencePacketSha256 !== decision.evidencePacket.sha256) return "Pending jurisdiction authorization is stale because its evidence-packet hash does not match the consolidated reviewer decision.";
  if (authorization.acceptanceRecordSha256 !== (decision.acceptanceRecord?.sha256 ?? null)) return "Pending jurisdiction authorization is stale because its acceptance-record hash does not match the consolidated reviewer decision.";
  return null;
}

function noIncome(stateCode: StateOrDistrictCode, component: "stateIndividualIncomeTax" | "localIndividualIncomeTax"): PendingJurisdictionNoIncomeTaxDefinition {
  return { stateCode, component, source: source(stateCode, component), pendingAcceptance: true };
}
function employerPaid(stateCode: StateOrDistrictCode): PendingEmployerPaidExclusionDefinition {
  return { stateCode, component: "employerPaidExclusions", source: source(stateCode, "employerPaidExclusions"), pendingAcceptance: true };
}

export const PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS = ["AK", "TX", "FL", "NV", "NH", "SD", "TN", "WA", "WY"].map((stateCode) => noIncome(stateCode as StateOrDistrictCode, "stateIndividualIncomeTax")) as readonly PendingJurisdictionNoIncomeTaxDefinition[];
export const PENDING_LOCAL_INCOME_TAX_DEFINITIONS = ["TX", "WA", "WY"].map((stateCode) => noIncome(stateCode as StateOrDistrictCode, "localIndividualIncomeTax")) as readonly PendingJurisdictionNoIncomeTaxDefinition[];
export const PENDING_EMPLOYER_PAID_EXCLUSIONS = ["TX", "FL", "TN"].map((stateCode) => employerPaid(stateCode as StateOrDistrictCode)) as readonly PendingEmployerPaidExclusionDefinition[];

/** Does not activate runtime rules: callers must supply a current external authorization for this exact component. */
export function resolvePendingStateNoIncomeTaxRule(definition: PendingJurisdictionNoIncomeTaxDefinition, authorization: PendingJurisdictionRuleAuthorization | null | undefined): StateWageIncomeTaxRule | null {
  if (definition.component !== "stateIndividualIncomeTax" || authorization?.jurisdiction !== definition.stateCode || authorization?.component !== definition.component || authorizationReason(authorization)) return null;
  return { stateCode: definition.stateCode, model: "none", availability: "VERIFIED", calculationScope: "household", requiredFacts: [], adjustments: [], credits: [], source: definition.source };
}

/** Statewide local no-income conclusions deliberately need no ZIP/city/county fact. */
export function resolvePendingLocalNoIncomeTaxCoverage(definition: PendingJurisdictionNoIncomeTaxDefinition, authorization: PendingJurisdictionRuleAuthorization | null | undefined): LocalTaxCoverage | null {
  if (definition.component !== "localIndividualIncomeTax" || authorization?.jurisdiction !== definition.stateCode || authorization?.component !== definition.component || authorizationReason(authorization)) return null;
  return { availability: "NOT_APPLICABLE", resolutionStatus: "RESOLVED", jurisdiction: null, unavailableReason: null, source: definition.source };
}

export function resolvePendingEmployerPaidExclusion(definition: PendingEmployerPaidExclusionDefinition, authorization: PendingJurisdictionRuleAuthorization | null | undefined): TaxComponentResult | null {
  if (authorization?.jurisdiction !== definition.stateCode || authorization?.component !== definition.component || authorizationReason(authorization)) return null;
  return { id: "stateEmployeePayrollTax", availability: "NOT_APPLICABLE", annualCents: null, requiredForCompleteTotals: false, missingReason: null, source: definition.source, coverageEvidence: null };
}