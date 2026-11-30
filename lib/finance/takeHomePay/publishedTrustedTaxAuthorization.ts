import reviewerDecisionRegister from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import type { PendingJurisdictionRuleAuthorization, PendingJurisdictionRuleComponent } from "@/lib/finance/taxEngine2026/pendingJurisdictionRules";
import type { TrustedTaxAuthorizationProvider } from "./trustedRuntimeTaxEngine";

type PublishedJurisdictionDecision = Readonly<{
  jurisdiction: StateOrDistrictCode;
  component: PendingJurisdictionRuleComponent;
  evidencePacket: Readonly<{ sha256: string }>;
  acceptanceRecord?: Readonly<{ sha256: string }> | null;
  reviewerAttestation: Readonly<{ required: true; attested: boolean; reviewerId?: string; reviewedAt?: string }>;
  productionUseAuthorized: boolean;
}>;

type ImmutablePublishedAuthorizationSource = Readonly<{
  taxYear: 2026;
  decisions: readonly PublishedJurisdictionDecision[];
}>;

/** Converts only a complete immutable publication record into runtime authorization. */
export function createTrustedPublishedTaxAuthorizationProvider(source: ImmutablePublishedAuthorizationSource): TrustedTaxAuthorizationProvider {
  return {
    authorizationFor: (jurisdiction, component) => {
      const decision = source.decisions.find((candidate) => candidate.jurisdiction === jurisdiction && candidate.component === component);
      if (!decision || !decision.productionUseAuthorized || !decision.reviewerAttestation.attested) return null;
      const reviewerId = decision.reviewerAttestation.reviewerId?.trim();
      const reviewedAt = decision.reviewerAttestation.reviewedAt?.trim();
      if (!reviewerId || !reviewedAt || Number.isNaN(Date.parse(reviewedAt))) return null;
      return {
        reviewerAttested: true,
        reviewerId,
        jurisdiction: decision.jurisdiction,
        component: decision.component,
        evidencePacketSha256: decision.evidencePacket.sha256,
        acceptanceRecordSha256: decision.acceptanceRecord?.sha256 ?? null,
      } satisfies PendingJurisdictionRuleAuthorization;
    },
  };
}

/**
 * Normal runtime source: bundled retained publication data, never customer
 * input, request data, tests, or environment configuration. The component
 * resolvers independently validate current evidence and acceptance hashes.
 */
export const publishedTrustedTaxAuthorizationProvider = createTrustedPublishedTaxAuthorizationProvider(
  reviewerDecisionRegister as ImmutablePublishedAuthorizationSource,
);