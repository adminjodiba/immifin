import { TAX_ENGINE_2026_YEAR, type TaxComponentCoverageEvidence, type TaxDataAvailability } from "./contracts";

export type CoverageEligibility = Readonly<{
  eligible: boolean;
  reason: string | null;
}>;

/**
 * Applies the retention policy at use time. PREVIOUSLY_VERIFIED evidence is
 * not equivalent to VERIFIED evidence and must carry a documented 2026 authorization.
 */
export function determineCoverageEligibility(availability: TaxDataAvailability, evidence: TaxComponentCoverageEvidence | null): CoverageEligibility {
  if (availability === "NOT_APPLICABLE") return { eligible: true, reason: null };
  if (availability === "UNAVAILABLE") return { eligible: false, reason: "Tax component is unavailable." };
  if (!evidence) return { eligible: false, reason: "Coverage evidence is required to establish tax-year applicability and required facts." };
  if (!evidence.ruleAppliesToTaxYear) return { eligible: false, reason: "The rule is not established as applicable to tax year 2026." };
  if (!evidence.requiredFactsAvailable) return { eligible: false, reason: "Required facts are unavailable for this tax component." };
  if (availability === "VERIFIED") return { eligible: true, reason: null };
  const policy = evidence.previouslyVerifiedRetentionPolicy;
  if (!policy) return { eligible: false, reason: "PREVIOUSLY_VERIFIED evidence requires a documented retention policy authorizing tax year 2026." };
  if (!policy.authorizesUse || policy.authorizedTaxYear !== TAX_ENGINE_2026_YEAR || policy.documentReference.trim() === "" || policy.policyId.trim() === "") {
    return { eligible: false, reason: "The documented retention policy does not authorize use of prior evidence for tax year 2026." };
  }
  return { eligible: true, reason: null };
}