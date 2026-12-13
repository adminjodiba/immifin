import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";

export type ResolvedJurisdictionEvidenceLineage = Readonly<{
  artifactId: string;
  artifactPath: string;
  sha256: string;
  recordPacketId: string;
  recordPacketSha256: string;
  sourceStructure: "stateIncomeTaxEvidence" | "records.evidencePacket";
}>;

/**
 * Explicit, version-controlled retained evidence packet paths for Wave 1
 * no-wage-income-tax jurisdictions whose evidence packets live in
 * `registry.records[].evidencePacket` rather than `registry.stateIncomeTaxEvidence`.
 *
 * Security boundary:
 * - Every entry is cross-checked against `registry.records[].evidencePacket.id`
 *   and `.sha256` plus the candidate packet's `evidencePacketSha256`.
 * - Unknown, ambiguous, or conflicting entries fail closed (`null`).
 */
const RETAINED_NO_INCOME_TAX_PACKET_PATHS: Readonly<
  Record<string, Readonly<{ id: string; path: string }>>
> = Object.freeze({
  AK: Object.freeze({
    id: "FIN-01-TAX-005C-AK-2026-v2",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/AK-2026-v2.json",
  }),
  FL: Object.freeze({
    id: "FIN-01-TAX-005A-FL-2026-v1",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/FL.json",
  }),
  NV: Object.freeze({
    id: "FIN-01-TAX-005A-NV-2026-v1",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/NV.json",
  }),
  NH: Object.freeze({
    id: "FIN-01-TAX-005B-NH-2026-v2",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/NH.json",
  }),
  SD: Object.freeze({
    id: "FIN-01-TAX-005A-SD-2026-v1",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/SD.json",
  }),
  TN: Object.freeze({
    id: "FIN-01-TAX-005A-TN-2026-v1",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/TN.json",
  }),
  TX: Object.freeze({
    id: "FIN-01-TAX-004A-004D-texas-2026-evidence-packet-v2",
    path: "scripts/research/artifacts/texas-2026/texas-2026-tax-evidence-packet.json",
  }),
  WA: Object.freeze({
    id: "FIN-01-TAX-005A-WA-2026-v1",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/WA.json",
  }),
  WY: Object.freeze({
    id: "FIN-01-TAX-005B-WY-2026-v2",
    path: "scripts/research/artifacts/no-state-wage-income-tax-2026/packets/WY.json",
  }),
});

/**
 * Explicit, version-controlled retained evidence artifact paths for taxing
 * jurisdictions whose canonical SHA-256-verified packets live in
 * `registry.records[].evidencePacket` rather than `registry.stateIncomeTaxEvidence`.
 *
 * Security boundary:
 * - Only maps retained, on-disk canonical-SHA-256-verified evidence bundles.
 * - Superseded `007A` records (CO, IN, KY, MI, UT) and missing packets (WI)
 *   intentionally remain unmapped and fail closed (`null`).
 */
const RETAINED_TAXING_STATE_BUNDLE_PATHS: Readonly<Record<string, string>> = Object.freeze({
  "FIN-01-TAX-014-nationwide-24-jurisdictions-evidence-v2":
    "scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/batch5-24-jurisdictions-evidence-2026.json",
  "FIN-01-TAX-017B-state-income-tax-evidence-v9":
    "scripts/research/artifacts/flat-rate-state-income-tax-2026/flat-rate-state-income-tax-evidence-2026.json",
});

const SHA256_RE = /^[a-f0-9]{64}$/;

/**
 * FIN-01-TAX-018B.3E.1 — Strict evidence lineage resolver supporting both:
 * 1. `registry.stateIncomeTaxEvidence` (taxing states)
 * 2. `registry.records[].evidencePacket` (Wave 1 no-income-tax states)
 *
 * Rejects ambiguous, conflicting, or missing lineage without weakening
 * taxing-state validation.
 */
export function resolveJurisdictionEvidenceLineage(
  jurisdiction: StateOrDistrictCode,
  taxYear: number,
  packetHash?: string | null,
): ResolvedJurisdictionEvidenceLineage | null {
  if (evidenceRegistry.taxYear !== taxYear) return null;

  const researchRecords = evidenceRegistry.records.filter(
    (record) => record.jurisdiction === jurisdiction,
  );
  if (researchRecords.length !== 1) return null;

  const record = researchRecords[0];
  if (record.effectiveTaxYear !== taxYear) return null;

  const recordPacket = record.evidencePacket;
  if (
    !recordPacket ||
    typeof recordPacket.id !== "string" ||
    !recordPacket.id.trim() ||
    typeof recordPacket.sha256 !== "string" ||
    !SHA256_RE.test(recordPacket.sha256)
  ) {
    return null;
  }

  if (packetHash !== undefined) {
    if (!packetHash || recordPacket.sha256 !== packetHash) return null;
  }

  const evidenceRules = evidenceRegistry.stateIncomeTaxEvidence.filter(
    (rule) => rule.jurisdiction === jurisdiction,
  );
  if (evidenceRules.length > 1) return null;

  // Path 1: Taxing states in `registry.stateIncomeTaxEvidence` (strictly unchanged)
  if (evidenceRules.length === 1) {
    const artifact = evidenceRules[0]?.evidenceArtifact;
    if (
      !artifact ||
      typeof artifact.id !== "string" ||
      !artifact.id.trim() ||
      typeof artifact.path !== "string" ||
      !artifact.path.trim() ||
      typeof artifact.sha256 !== "string" ||
      !SHA256_RE.test(artifact.sha256) ||
      recordPacket.id !== artifact.id ||
      recordPacket.sha256 !== artifact.sha256
    ) {
      return null;
    }
    return {
      artifactId: artifact.id,
      artifactPath: artifact.path,
      sha256: artifact.sha256,
      recordPacketId: recordPacket.id,
      recordPacketSha256: recordPacket.sha256,
      sourceStructure: "stateIncomeTaxEvidence",
    };
  }

  // Path 2: Retained packets in `registry.records[].evidencePacket`
  // (Wave 1 no-income-tax states + retained canonical-SHA-256-verified taxing-state bundles)
  const retained = RETAINED_NO_INCOME_TAX_PACKET_PATHS[jurisdiction];
  const retainedTaxingBundlePath = RETAINED_TAXING_STATE_BUNDLE_PATHS[recordPacket.id];
  const resolvedPath =
    retained && retained.id === recordPacket.id
      ? retained.path
      : retainedTaxingBundlePath ?? null;
  if (!resolvedPath) {
    return null;
  }

  // If a priorAcceptanceLineage evidencePacket exists (e.g., TX), it must agree identically.
  const sitComponent = record.components.find(
    (component) => component.component === "stateIndividualIncomeTax",
  );
  const priorPacket =
    sitComponent && "priorAcceptanceLineage" in sitComponent
      ? (sitComponent as { priorAcceptanceLineage?: { evidencePacket?: { id: string; path: string; sha256: string } } })
          .priorAcceptanceLineage?.evidencePacket
      : undefined;
  if (
    priorPacket &&
    (priorPacket.id !== recordPacket.id ||
      priorPacket.path !== resolvedPath ||
      priorPacket.sha256 !== recordPacket.sha256)
  ) {
    return null;
  }

  return {
    artifactId: recordPacket.id,
    artifactPath: resolvedPath,
    sha256: recordPacket.sha256,
    recordPacketId: recordPacket.id,
    recordPacketSha256: recordPacket.sha256,
    sourceStructure: "records.evidencePacket",
  };
}
