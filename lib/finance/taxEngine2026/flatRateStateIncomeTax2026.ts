import evidenceArtifact from "@/scripts/research/artifacts/flat-rate-state-income-tax-2026/flat-rate-state-income-tax-evidence-2026.json";
import reviewerDecisionRegister from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json";
import type { PendingJurisdictionRuleAuthorization } from "./pendingJurisdictionRules";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { OfficialTaxSourceProvenance, StateOrDistrictCode, StateWageIncomeTaxRule } from "./contracts";

type ImplementedState = "GA" | "IA" | "IL" | "IN" | "LA" | "MS" | "NC" | "PA";
/** Immutable SHA-256 of the retained flat-rate evidence artifact; browser-safe runtime authorization validation. */
export const currentFlatRateStateIncomeTaxEvidenceSha256 = () => "a437ca6f93a7f7720bde424b892e6b3f37b868c4d89abaf1ecf49b513de7a0d0";
const artifactPath = "scripts/research/artifacts/flat-rate-state-income-tax-2026/flat-rate-state-income-tax-evidence-2026.json";
const source = (stateCode: ImplementedState): OfficialTaxSourceProvenance => ({ authority: "IMMIFIN retained official-source research", title: `${stateCode} 2026 annual individual income-tax rule`, citation: `Pending reviewer decision bound to ${evidenceArtifact.artifactId}.`, url: null, publishedDate: null, accessedDate: null, version: `FIN-01-TAX-008A:${currentFlatRateStateIncomeTaxEvidenceSha256()}` });
const base = (stateCode: ImplementedState, sourceRecord: OfficialTaxSourceProvenance): Omit<StateWageIncomeTaxRule, "model" | "availability" | "rateBasisPoints" | "bracketsByStatus"> => ({ stateCode, calculationScope: "household", requiredFacts: [{ key: `${stateCode}-2026-taxableIncomeCents`, scope: "household", description: `Explicit ${stateCode} annual taxable/base income under retained official return rules` }, { key: `${stateCode}-2026-residency`, scope: "household", description: `Supported ${stateCode} residency scenario` }], taxableIncomeFactKey: `${stateCode}-2026-taxableIncomeCents`, supportedHouseholdFact: { key: `${stateCode}-2026-residency`, values: ["FULL_YEAR_RESIDENT"] }, adjustments: [], credits: [], source: sourceRecord });
export const PENDING_FLAT_RATE_STATE_INCOME_TAX_2026: readonly StateWageIncomeTaxRule[] = [
  { ...base("GA", source("GA")), model: "flat", availability: "VERIFIED", rateBasisPoints: 499 },
  { ...base("IA", source("IA")), model: "flat", availability: "VERIFIED", rateBasisPoints: 380 },
  { ...base("IL", source("IL")), model: "flat", availability: "VERIFIED", rateBasisPoints: 495 },
  { ...base("IN", source("IN")), model: "flat", availability: "VERIFIED", rateBasisPoints: 295 },
  { ...base("LA", source("LA")), model: "flat", availability: "VERIFIED", rateBasisPoints: 300 },
  { ...base("MS", source("MS")), model: "progressive", availability: "VERIFIED", bracketsByStatus: { single: [{ upToCents: 1_000_000 as MoneyCents, rateBasisPoints: 0 }, { upToCents: null, rateBasisPoints: 400 }] } },
  { ...base("NC", source("NC")), model: "flat", availability: "VERIFIED", rateBasisPoints: 399 },
  { ...base("PA", source("PA")), model: "flat", availability: "VERIFIED", rateBasisPoints: 307 },
];

/** Pending-review definition resolution only; it never authorizes runtime use or production calculation. */
export function resolvePendingFlatRateStateIncomeTax2026(stateCode: StateOrDistrictCode, authorization: PendingJurisdictionRuleAuthorization | null | undefined): StateWageIncomeTaxRule | null {
  const decision = reviewerDecisionRegister.stateIncomeTaxDecisions?.find((candidate) => candidate.jurisdiction === stateCode);
  if (!authorization || !decision || authorization.jurisdiction !== stateCode || authorization.component !== "stateIndividualIncomeTax" || !authorization.reviewerId.trim() || authorization.evidencePacketSha256 !== currentFlatRateStateIncomeTaxEvidenceSha256() || authorization.evidencePacketSha256 !== decision.evidenceArtifact.sha256 || authorization.acceptanceRecordSha256 !== null || decision.evidenceArtifact.path !== artifactPath) return null;
  return PENDING_FLAT_RATE_STATE_INCOME_TAX_2026.find((rule) => rule.stateCode === stateCode) ?? null;
}