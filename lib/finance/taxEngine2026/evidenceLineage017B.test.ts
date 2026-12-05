import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { canonicalEvidenceJsonSha256, validateNationwideJurisdictionEvidenceRegistry, validateReviewerDecisionRegister } from "./evidenceRegistry";
import { PROVISIONAL_2026_STATE_PARAMETER_PACKETS } from "./provisionalStateParameterPackets2026";

/**
 * FIN-01-TAX-017B — evidence registry / V2 packet / reviewer-decision lineage reconciliation.
 * Evidence-governance only: asserts no attestation, no runtime authorization, no formula change.
 */
const root = process.cwd();
const json = <T>(p: string): T => JSON.parse(readFileSync(resolve(root, p), "utf8")) as T;
const DIR = "scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/";
const registry = json<{
  records: Array<{
    jurisdiction: string;
    evidencePacket: { id: string; sha256: string; reviewerAttested: boolean } | null;
    components: Array<{ component: string; coverage: string; evidence: Array<{ retainedPath: string | null; sha256: string | null }> }>;
  }>;
  stateIncomeTaxEvidence: Array<{ jurisdiction: string; evidenceArtifact: { id: string; path: string; sha256: string }; implementationReadiness: string; runtimeAuthorization: string }>;
}>(`${DIR}registry.json`);
const register = json<{
  stateIncomeTaxDecisions: Array<{ jurisdiction: string; recommendation: string; evidenceArtifact: { id: string; path: string; sha256: string }; reviewerAttestation: { attested: boolean }; productionUseAuthorized: boolean }>;
}>(`${DIR}reviewer-decision-register.json`);
const flatRate = json<{
  artifactId: string;
  jurisdictions: Array<{ stateCode: string; status: string; sources: Array<{ path: string; sha256: string }> }>;
}>("scripts/research/artifacts/flat-rate-state-income-tax-2026/flat-rate-state-income-tax-evidence-2026.json");

const LINEAGE_STATES = ["AZ", "GA", "IA", "ID", "IL", "LA", "MS", "NC", "OH", "PA"] as const;
const WAVE2 = ["AR", "CA", "CT", "DE", "KS", "ME", "MN", "MT", "NE", "NJ"] as const;
const fileSha = (p: string) => createHash("sha256").update(readFileSync(resolve(root, p))).digest("hex");
const rec = (s: string) => registry.records.find((r) => r.jurisdiction === s)!;
const v2 = (s: string) => PROVISIONAL_2026_STATE_PARAMETER_PACKETS.find((p) => p.stateCode === s)!;

describe("FIN-01-TAX-017B evidence registry and packet-lineage reconciliation", () => {
  it("keeps registry and reviewer register structurally valid", () => {
    assert.deepEqual(validateNationwideJurisdictionEvidenceRegistry(registry), { ok: true });
    assert.deepEqual(validateReviewerDecisionRegister(registry, json(`${DIR}reviewer-decision-register.json`)), { ok: true });
  });

  it("binds registry records, V2 packets and decision-register entries for AZ/GA/IA/ID/IL/LA/MS/NC/OH/PA to the exact current packet content", () => {
    const hash = canonicalEvidenceJsonSha256(flatRate);
    for (const state of LINEAGE_STATES) {
      const record = rec(state);
      assert.equal(record.evidencePacket?.id, flatRate.artifactId, `${state} registry packet id`);
      assert.equal(record.evidencePacket?.sha256, hash, `${state} registry packet hash`);
      assert.equal(record.evidencePacket?.reviewerAttested, false);
      assert.equal(v2(state).evidencePacketSha256, hash, `${state} V2 packet hash`);
    }
    for (const state of ["AZ", "GA", "IA", "IL", "LA", "MS", "NC", "PA"]) {
      const rule = registry.stateIncomeTaxEvidence.find((r) => r.jurisdiction === state)!;
      const decision = register.stateIncomeTaxDecisions.find((r) => r.jurisdiction === state)!;
      assert.deepEqual(rule.evidenceArtifact, { id: flatRate.artifactId, path: rule.evidenceArtifact.path, sha256: hash });
      assert.deepEqual(decision.evidenceArtifact, rule.evidenceArtifact);
    }
  });

  it("binds every retained source named by the packet to the registry component with matching bytes", () => {
    for (const state of LINEAGE_STATES) {
      const packetState = flatRate.jurisdictions.find((j) => j.stateCode === state)!;
      const component = rec(state).components.find((c) => c.component === "stateIndividualIncomeTax")!;
      for (const source of packetState.sources) {
        assert.ok(existsSync(resolve(root, source.path)), `${state} retained file exists: ${source.path}`);
        assert.equal(fileSha(source.path), source.sha256, `${state} packet source bytes ${source.path}`);
        const bound = component.evidence.find((e) => e.retainedPath === source.path);
        assert.ok(bound, `${state} registry component binds ${source.path}`);
        assert.equal(bound!.sha256, source.sha256);
      }
      for (const evidence of component.evidence) {
        assert.equal(fileSha(evidence.retainedPath!), evidence.sha256, `${state} registry evidence bytes ${evidence.retainedPath}`);
      }
    }
  });

  it("has zero registry-versus-V2-packet hash mismatches across all 51 jurisdictions (WI remains null because it is NOT_RESEARCHED)", () => {
    const mismatches = registry.records.filter((r) => (r.evidencePacket?.sha256 ?? null) !== (v2(r.jurisdiction).evidencePacketSha256 ?? null)).map((r) => r.jurisdiction);
    assert.deepEqual(mismatches, []);
    assert.equal(registry.records.length, 51);
    assert.equal(registry.records.filter((r) => r.evidencePacket === null).map((r) => r.jurisdiction).join(","), "WI");
  });

  it("resolves the Illinois evidence-status contradiction between the packet and the V2 BOUNDED_FULL_LIABILITY packet", () => {
    assert.equal(flatRate.jurisdictions.find((j) => j.stateCode === "IL")!.status, "IMPLEMENTED_PENDING_REVIEW");
    assert.equal(v2("IL").authorityStatus, "BOUNDED_FULL_LIABILITY");
  });

  it("does not mark incomplete evidence complete: ID/OH/LA retain unresolved blockers and remain UNAVAILABLE in the packet where applicable", () => {
    for (const state of ["ID", "OH"]) {
      assert.equal(flatRate.jurisdictions.find((j) => j.stateCode === state)!.status, "RESEARCHED_UNAVAILABLE");
      const component = rec(state).components.find((c) => c.component === "stateIndividualIncomeTax") as unknown as { unresolved: { missingFact: string } | null };
      assert.ok(component.unresolved && /2026/.test(component.unresolved.missingFact));
    }
    const la = registry.stateIncomeTaxEvidence.find((r) => r.jurisdiction === "LA")!;
    assert.equal(la.runtimeAuthorization, "NOT_AUTHORIZED");
  });

  it("prepares Wave 2 (AR, CA, CT, DE, KS, ME, MN, MT, NE, NJ) as pending-review only with byte-verified packet lineage", () => {
    for (const state of WAVE2) {
      const rule = registry.stateIncomeTaxEvidence.find((r) => r.jurisdiction === state);
      const decision = register.stateIncomeTaxDecisions.find((r) => r.jurisdiction === state);
      assert.ok(rule && decision, `${state} rule and decision exist`);
      assert.equal(rule!.implementationReadiness, "PENDING_REVIEW_ONLY");
      assert.equal(rule!.runtimeAuthorization, "NOT_AUTHORIZED");
      assert.equal(decision!.recommendation, "PENDING_REVIEW_ONLY");
      assert.equal(decision!.reviewerAttestation.attested, false);
      assert.equal(decision!.productionUseAuthorized, false);
      assert.deepEqual(decision!.evidenceArtifact, rule!.evidenceArtifact);
      assert.equal(canonicalEvidenceJsonSha256(json(rule!.evidenceArtifact.path)), rule!.evidenceArtifact.sha256);
      assert.equal(rec(state).evidencePacket?.sha256, rule!.evidenceArtifact.sha256);
      assert.equal(rec(state).evidencePacket?.id, rule!.evidenceArtifact.id);
      assert.equal(v2(state).evidencePacketSha256, rule!.evidenceArtifact.sha256);
      const component = rec(state).components.find((c) => c.component === "stateIndividualIncomeTax")!;
      assert.ok(component.evidence.length > 0);
      for (const e of component.evidence) assert.equal(fileSha(e.retainedPath!), e.sha256);
    }
  });

  it("grants no attestation or runtime authorization anywhere in the state-income-tax register", () => {
    for (const d of register.stateIncomeTaxDecisions) {
      assert.equal(d.reviewerAttestation.attested, false);
      assert.equal(d.productionUseAuthorized, false);
    }
    for (const p of PROVISIONAL_2026_STATE_PARAMETER_PACKETS) {
      assert.equal(p.runtimeAuthorization, "NOT_AUTHORIZED");
      assert.equal(p.reviewerAttested, false);
    }
  });
});
