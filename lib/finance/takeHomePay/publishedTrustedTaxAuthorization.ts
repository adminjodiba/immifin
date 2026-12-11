import reviewerDecisionRegister from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json";
import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { resolveJurisdictionEvidenceLineage } from "@/lib/finance/taxRules/jurisdictionEvidenceLineage";
import type { EvidenceArtifactReference } from "@/lib/finance/taxEngine2026/evidenceRegistry";
import type { PendingJurisdictionRuleAuthorization, PendingJurisdictionRuleComponent } from "@/lib/finance/taxEngine2026/pendingJurisdictionRules";
import { matchesStateIncomeTaxPublication, type StateIncomeTaxPublicationBinding, type TrustedTaxAuthorizationProvider } from "./trustedRuntimeTaxEngine";

type ReviewerAttestation = Readonly<{ required: true; attested: boolean; reviewerId?: string; reviewedAt?: string }>;

type PublishedJurisdictionDecision = Readonly<{
  jurisdiction: StateOrDistrictCode;
  component: PendingJurisdictionRuleComponent;
  evidencePacket: Readonly<{ sha256: string }>;
  acceptanceRecord?: Readonly<{ sha256: string }> | null;
  reviewerAttestation: ReviewerAttestation;
  productionUseAuthorized: boolean;
  recommendation?: string;
}>;

type TechnicalVerificationProvenance = Readonly<{
  verified: true;
  verifiedAt: string;
  bundleReference: string;
  bundleSha256: string;
}>;

type PublishedStateIncomeTaxDecision = Readonly<{
  jurisdiction: StateOrDistrictCode;
  recommendation: string;
  evidenceArtifact: EvidenceArtifactReference;
  publication?: StateIncomeTaxPublicationBinding;
  approvalMode?: "TECHNICAL_FOUNDER_VERIFIED" | "INDEPENDENT_PROFESSIONAL_ATTESTED";
  technicalVerification?: TechnicalVerificationProvenance;
  reviewerAttestation: ReviewerAttestation;
  productionUseAuthorized: boolean;
}>;

type ImmutablePublishedAuthorizationSource = Readonly<{
  taxYear: number;
  decisions: readonly PublishedJurisdictionDecision[];
  stateIncomeTaxDecisions?: readonly PublishedStateIncomeTaxDecision[];
}>;

type StateIncomeTaxEvidenceLineage = Readonly<{
  taxYear: number;
  records: readonly Readonly<{
    jurisdiction: string;
    effectiveTaxYear: number;
    evidencePacket: Readonly<{ id: string; sha256: string }> | null;
  }>[];
  stateIncomeTaxEvidence?: readonly Readonly<{ jurisdiction: string; evidenceArtifact: EvidenceArtifactReference }>[];
}>;

function nonblank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function authorizedReviewerId(decision: PublishedJurisdictionDecision | PublishedStateIncomeTaxDecision): string | null {
  const attestation = decision.reviewerAttestation;
  if (decision.productionUseAuthorized !== true || attestation?.required !== true || attestation.attested !== true ||
      !nonblank(attestation.reviewerId) || !nonblank(attestation.reviewedAt) ||
      Number.isNaN(Date.parse(attestation.reviewedAt))) return null;
  return attestation.reviewerId.trim();
}

/** Converts only a complete immutable publication record into runtime authorization. */
export function createTrustedPublishedTaxAuthorizationProvider(
  source: ImmutablePublishedAuthorizationSource,
  lineage?: StateIncomeTaxEvidenceLineage,
): TrustedTaxAuthorizationProvider {
  return {
    authorizationFor: (jurisdiction, component, selectedPublication) => {
      if (!Array.isArray(source.decisions)) return null;
      const legacy = source.decisions.filter((candidate) => candidate?.jurisdiction === jurisdiction && candidate.component === component);
      if (component === "stateIndividualIncomeTax") {
        if (source.stateIncomeTaxDecisions !== undefined && !Array.isArray(source.stateIncomeTaxDecisions)) return null;
        const scoped = source.stateIncomeTaxDecisions?.filter((candidate) => candidate?.jurisdiction === jurisdiction) ?? [];
        if (scoped.length > 1 || (scoped.length && legacy.length)) return null;
        if (scoped.length === 1) {
          const decision = scoped[0];
          const { publication, evidenceArtifact } = decision;
          if (decision.recommendation !== "APPROVED_FOR_PRODUCTION" ||
              !selectedPublication || !publication || !Number.isSafeInteger(publication.taxYear) ||
              publication.taxYear < 1 || !nonblank(publication.rulesetId) ||
              !nonblank(publication.rulesetVersion) || !isSha256(publication.rulesetSha256) ||
              source.taxYear !== publication.taxYear || !lineage || lineage.taxYear !== publication.taxYear ||
              !matchesStateIncomeTaxPublication(publication, selectedPublication) ||
              !nonblank(evidenceArtifact?.id) || !nonblank(evidenceArtifact.path) ||
              !isSha256(evidenceArtifact.sha256)) return null;
          if (!Array.isArray(lineage.records) || !Array.isArray(lineage.stateIncomeTaxEvidence)) return null;
          const records = lineage.records.filter((record) => record?.jurisdiction === jurisdiction);
          const rules = lineage.stateIncomeTaxEvidence.filter((rule) => rule?.jurisdiction === jurisdiction);
          const record = records[0];
          const evidence = rules[0]?.evidenceArtifact;
          if (records.length !== 1 || rules.length > 1 || record.effectiveTaxYear !== publication.taxYear ||
              record.evidencePacket?.id !== evidenceArtifact.id || record.evidencePacket.sha256 !== evidenceArtifact.sha256) return null;
          if (rules.length === 1) {
            if (evidence?.id !== evidenceArtifact.id || evidence.path !== evidenceArtifact.path ||
                evidence.sha256 !== evidenceArtifact.sha256) return null;
          } else {
            const resolved = resolveJurisdictionEvidenceLineage(jurisdiction, publication.taxYear, evidenceArtifact.sha256);
            if (!resolved || resolved.artifactId !== evidenceArtifact.id ||
                resolved.artifactPath !== evidenceArtifact.path || resolved.sha256 !== evidenceArtifact.sha256) return null;
          }
          if (decision.approvalMode === "TECHNICAL_FOUNDER_VERIFIED") {
            const tv = decision.technicalVerification;
            if (
              decision.productionUseAuthorized !== true ||
              decision.reviewerAttestation?.attested !== false ||
              decision.reviewerAttestation?.reviewerId != null ||
              !tv ||
              tv.verified !== true ||
              !nonblank(tv.bundleReference) ||
              !isSha256(tv.bundleSha256) ||
              !nonblank(tv.verifiedAt) ||
              Number.isNaN(Date.parse(tv.verifiedAt))
            ) {
              return null;
            }
            return {
              // Internal runtime authorization signal only (never surfaced as external CPA/EA attestation).
              reviewerAttested: true,
              reviewerId: `technical-founder-verified:${tv.bundleSha256.slice(0, 12)}`,
              approvalMode: "TECHNICAL_FOUNDER_VERIFIED" as const,
              jurisdiction,
              component,
              evidencePacketSha256: evidenceArtifact.sha256,
              acceptanceRecordSha256: tv.bundleSha256,
              publication,
            };
          }
          if (
            decision.approvalMode !== undefined &&
            decision.approvalMode !== "INDEPENDENT_PROFESSIONAL_ATTESTED"
          ) {
            return null;
          }
          const reviewerId = authorizedReviewerId(decision);
          if (!reviewerId) return null;
          return {
            reviewerAttested: true,
            reviewerId,
            ...(decision.approvalMode === "INDEPENDENT_PROFESSIONAL_ATTESTED"
              ? { approvalMode: "INDEPENDENT_PROFESSIONAL_ATTESTED" as const }
              : {}),
            jurisdiction,
            component,
            evidencePacketSha256: evidenceArtifact.sha256,
            acceptanceRecordSha256: null,
            publication,
          };
        }
      }

      const decision = legacy[0];
      if (legacy.length !== 1 || (selectedPublication && source.taxYear !== selectedPublication.taxYear) ||
          (decision.recommendation !== undefined && decision.recommendation !== "APPROVED_FOR_PRODUCTION") ||
          !isSha256(decision.evidencePacket?.sha256) ||
          (decision.acceptanceRecord != null && !isSha256(decision.acceptanceRecord.sha256))) return null;
      const reviewerId = authorizedReviewerId(decision);
      if (!reviewerId) return null;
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
  evidenceRegistry,
);
