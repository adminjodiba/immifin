import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { canonicalEvidenceJsonSha256, validateNationwideJurisdictionEvidenceRegistry, validateReviewerDecisionRegister } from "./evidenceRegistry";

const root = process.cwd();
const artifact = <T>(relativePath: string): T => JSON.parse(readFileSync(resolve(root, relativePath), "utf8")) as T;
const registry = artifact<unknown>("scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json");
const decisions = artifact<{ decisions: readonly { jurisdiction: string; component: string; evidencePacket: { path: string; sha256: string }; acceptanceRecord: { path: string; sha256: string } | null; reviewerAttestation: { attested: boolean } }[] }>("scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json");
const flatRatePacket = artifact<{ jurisdictions: readonly { stateCode: string; sources: readonly { path: string; sha256: string }[] }[] }>("scripts/research/artifacts/flat-rate-state-income-tax-2026/flat-rate-state-income-tax-evidence-2026.json");
const batch5Packet = artifact<{
  packetId: string;
  runtimeAuthorization: string;
  reviewerAttested: boolean;
  jurisdictions: readonly { stateCode: string; sources: readonly { sourceId: string; officialUrl: string; retainedPath: string; sha256: string }[] }[];
}>("scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/batch5-24-jurisdictions-evidence-2026.json");
type RegistryComponentFixture = {
  component: string;
  coverage: string;
  priorAcceptanceLineage?: {
    acceptanceRecord: { path: string; sha256: string };
    evidencePacket: { path: string; sha256: string };
    intentionalDowngrade: { reason: string } | null;
  };
  unresolved?: {
    missingFact: string;
    sourcesExamined: string[];
    alternativesAttempted: string[];
    affectsOrdinaryW2Calculation: boolean;
    recommendedNextAction: string;
  } | null;
};
type RegistryFixture = {
  runtimeCoverageBoundary: string;
  records: Array<{
    jurisdiction: string;
    researchStatus: string;
    evidencePacket: { id: string; sha256: string; reviewerAttested: boolean } | null;
    components: RegistryComponentFixture[];
  }>;
};

describe("nationwide jurisdiction evidence registry", () => {
  it("contains all state/DC research records and never conflates research progress with runtime coverage", () => {
    assert.deepEqual(validateNationwideJurisdictionEvidenceRegistry(registry), { ok: true });
    const typed = registry as RegistryFixture;
    assert.equal(typed.runtimeCoverageBoundary, "RESEARCH_STATUS_IS_NOT_RUNTIME_TAX_COVERAGE");
    const notResearchedCodes = typed.records.filter((record) => record.researchStatus === "NOT_RESEARCHED").map((record) => record.jurisdiction).sort();
    assert.deepEqual(notResearchedCodes, ["WI"]);
    const batch5Sha = canonicalEvidenceJsonSha256(batch5Packet);
    assert.equal(batch5Packet.runtimeAuthorization, "NOT_AUTHORIZED");
    assert.equal(batch5Packet.reviewerAttested, false);
    for (const jurisdiction of ["CA", "KS", "AL", "AR", "CT", "DC", "DE", "HI", "MA", "MD", "ME", "MN", "MO", "MT", "ND", "NE", "NJ", "NM", "NY", "OK", "OR", "RI", "SC", "VA", "VT", "WV"] as const) {
      const record = typed.records.find((candidate) => candidate.jurisdiction === jurisdiction);
      assert.equal(record?.researchStatus, "RESEARCHED", `${jurisdiction} must be RESEARCHED`);
      assert.equal(record?.evidencePacket?.reviewerAttested, false, `${jurisdiction} must remain unattested`);
      const stateComponent = record?.components.find((component) => component.component === "stateIndividualIncomeTax");
      assert.equal(stateComponent?.coverage, "RESEARCHED_PENDING_REVIEW", `${jurisdiction} must be RESEARCHED_PENDING_REVIEW`);
      if (jurisdiction !== "CA" && jurisdiction !== "KS") {
        assert.equal(record?.evidencePacket?.id, batch5Packet.packetId);
        assert.equal(record?.evidencePacket?.sha256, batch5Sha);
      }
    }
  });

  it("binds every acceptance-ready decision to the current unattested packet content", () => {
    assert.ok(decisions.decisions.length > 0);
    assert.deepEqual(validateReviewerDecisionRegister(registry, decisions), { ok: true });
    assert.ok(decisions.decisions.some((decision) => decision.jurisdiction === "AK" && decision.component === "stateIndividualIncomeTax"));
    decisions.decisions.forEach((decision) => {
      assert.equal(decision.reviewerAttestation.attested, false);
      assert.equal(canonicalEvidenceJsonSha256(artifact<unknown>(decision.evidencePacket.path)), decision.evidencePacket.sha256);
      if (decision.acceptanceRecord) assert.equal(canonicalEvidenceJsonSha256(artifact<unknown>(decision.acceptanceRecord.path)), decision.acceptanceRecord.sha256);
    });
  });

  it("validates every retained flat-rate official source file against its packet SHA-256, including Pennsylvania", () => {
    flatRatePacket.jurisdictions.flatMap((jurisdiction) => jurisdiction.sources.map((source) => ({ stateCode: jurisdiction.stateCode, ...source }))).forEach((source) => {
      const bytes = readFileSync(resolve(root, source.path));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), source.sha256, `${source.stateCode}:${source.path}`);
    });
  });

  it("validates every FIN-01-TAX-014 retained official source file against its packet SHA-256 across all 24 bound jurisdictions", () => {
    const allSources = batch5Packet.jurisdictions.flatMap((jurisdiction) =>
      jurisdiction.sources.map((source) => ({ stateCode: jurisdiction.stateCode, ...source })),
    );
    assert.equal(batch5Packet.jurisdictions.length, 24);
    assert.equal(allSources.length, 62);
    allSources.forEach((source) => {
      const bytes = readFileSync(resolve(root, source.retainedPath));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), source.sha256, `${source.stateCode}:${source.retainedPath}`);
    });
  });

  it("preserves Texas 004D acceptance-ready components with exact original artifact lineage", () => {
    const typed = registry as RegistryFixture;
    const texas = typed.records.find((record) => record.jurisdiction === "TX");
    assert.ok(texas);
    for (const componentName of ["stateIndividualIncomeTax", "localIndividualIncomeTax", "employerPaidExclusions"]) {
      const component: RegistryComponentFixture | undefined = texas.components.find((candidate) => candidate.component === componentName);
      assert.equal(component?.coverage, "NOT_APPLICABLE_PENDING_REVIEW");
      assert.ok(component?.priorAcceptanceLineage);
      assert.equal(canonicalEvidenceJsonSha256(artifact<unknown>(component!.priorAcceptanceLineage!.acceptanceRecord.path)), component!.priorAcceptanceLineage!.acceptanceRecord.sha256);
      assert.equal(canonicalEvidenceJsonSha256(artifact<unknown>(component!.priorAcceptanceLineage!.evidencePacket.path)), component!.priorAcceptanceLineage!.evidencePacket.sha256);
      assert.ok(decisions.decisions.some((decision) => decision.jurisdiction === "TX" && decision.component === componentName));
    }
  });

  it("rejects silent acceptance-ready downgrades and cannot turn research status into runtime authorization", () => {
    const modified = structuredClone(registry) as RegistryFixture;
    const texas = modified.records.find((record) => record.jurisdiction === "TX")!;
    texas.components.find((component) => component.component === "localIndividualIncomeTax")!.coverage = "UNAVAILABLE";
    const result = validateNationwideJurisdictionEvidenceRegistry(modified);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.errors.some((error) => /silently regressed/.test(error)));
    assert.equal((registry as RegistryFixture).runtimeCoverageBoundary, "RESEARCH_STATUS_IS_NOT_RUNTIME_TAX_COVERAGE");
  });

  it("permits an intentional prior-acceptance downgrade only with a documented reason", () => {
    const modified = structuredClone(registry) as RegistryFixture;
    const texas = modified.records.find((record) => record.jurisdiction === "TX")!;
    const component = texas.components.find((candidate) => candidate.component === "localIndividualIncomeTax")!;
    component.coverage = "UNAVAILABLE";
    component.priorAcceptanceLineage!.intentionalDowngrade = { reason: "Synthetic test downgrade: source was superseded." };
    component.unresolved = {
      missingFact: "Synthetic test evidence review.",
      sourcesExamined: ["Synthetic test fixture"],
      alternativesAttempted: ["Synthetic test fixture"],
      affectsOrdinaryW2Calculation: true,
      recommendedNextAction: "Resolve the synthetic review.",
    };
    assert.deepEqual(validateNationwideJurisdictionEvidenceRegistry(modified), { ok: true });
  });

  it("rejects missing reviewer decisions and packet or acceptance-record hash drift", () => {
    const missing = structuredClone(decisions);
    missing.decisions = missing.decisions.filter((decision) => !(decision.jurisdiction === "TX" && decision.component === "stateIndividualIncomeTax"));
    const missingResult = validateReviewerDecisionRegister(registry, missing);
    assert.equal(missingResult.ok, false);
    if (!missingResult.ok) assert.ok(missingResult.errors.some((error) => /Missing reviewer decision/.test(error)));

    const stale = structuredClone(decisions);
    const texasDecision = stale.decisions.find((decision) => decision.jurisdiction === "TX" && decision.component === "stateIndividualIncomeTax")!;
    texasDecision.evidencePacket.sha256 = "0".repeat(64);
    texasDecision.acceptanceRecord!.sha256 = "1".repeat(64);
    const staleResult = validateReviewerDecisionRegister(registry, stale);
    assert.equal(staleResult.ok, false);
    if (!staleResult.ok) {
      assert.ok(staleResult.errors.some((error) => /current packet identity and hash/.test(error)));
      assert.ok(staleResult.errors.some((error) => /prior acceptance lineage/.test(error)));
    }
  });

  it("synchronizes three independent pending-review payroll programs without resolving statewide payroll completeness", () => {
    const typed = registry as RegistryFixture & { payrollProgramEvidence?: Array<{ jurisdiction: string; programId: string; implementationReadiness: string; runtimeAuthorization: string; evidenceArtifact: { path: string; sha256: string } }> };
    assert.deepEqual(typed.payrollProgramEvidence?.map((program) => program.programId), ["AK-employee-unemployment-insurance-2026", "WA-paid-leave-2026", "WA-cares-2026"]);
    typed.payrollProgramEvidence?.forEach((program) => {
      assert.equal(program.implementationReadiness, "PENDING_REVIEW_ONLY");
      assert.equal(program.runtimeAuthorization, "NOT_AUTHORIZED");
      assert.equal(canonicalEvidenceJsonSha256(artifact<unknown>(program.evidenceArtifact.path)), program.evidenceArtifact.sha256);
    });
    const alaska = typed.records.find((record) => record.jurisdiction === "AK")!;
    const washington = typed.records.find((record) => record.jurisdiction === "WA")!;
    assert.equal(alaska.components.find((component) => component.component === "stateEmployeePayrollPrograms")?.coverage, "UNAVAILABLE");
    assert.equal(washington.components.find((component) => component.component === "stateEmployeePayrollPrograms")?.coverage, "UNAVAILABLE");
  });

  it("upgrades Alaska only to an unattested state-income exclusion candidate and retains unavailable payroll/local components", () => {
    const typed = registry as RegistryFixture;
    const alaska = typed.records.find((record) => record.jurisdiction === "AK")!;
    assert.equal(alaska.components.find((component) => component.component === "stateIndividualIncomeTax")?.coverage, "NOT_APPLICABLE_PENDING_REVIEW");
    assert.equal(alaska.components.find((component) => component.component === "stateEmployeePayrollPrograms")?.coverage, "UNAVAILABLE");
    assert.equal(alaska.components.find((component) => component.component === "localIndividualIncomeTax")?.coverage, "UNAVAILABLE");
    assert.equal(alaska.components.find((component) => component.component === "localEmployeePayrollPrograms")?.coverage, "UNAVAILABLE");
  });

  it("keeps bounded Standard W-2 state-liability readiness independent from unresolved local and payroll coverage", () => {
    const typed = registry as RegistryFixture & { stateIncomeTaxEvidence?: Array<{ jurisdiction: string; implementationReadiness: string; runtimeAuthorization: string; evidenceArtifact: { path: string; sha256: string }; calculationCompleteness?: { rateOrBracketModel: string; taxableIncomeDerivation: string; taxBeforeCredits: string; supportedAnnualLiability: string; creditsAndPhaseouts: string; standardW2EstimationProfile: string; localTaxCoverage: string; employeePayrollCoverage: string } }> };
    assert.deepEqual(typed.stateIncomeTaxEvidence?.map((rule) => rule.jurisdiction), ["AR", "AZ", "CA", "CT", "DE", "GA", "IA", "IL", "KS", "LA", "ME", "MN", "MS", "MT", "NC", "NE", "NJ", "PA"]);
    typed.stateIncomeTaxEvidence?.forEach((rule) => {
      assert.equal(rule.implementationReadiness, "PENDING_REVIEW_ONLY");
      assert.equal(rule.runtimeAuthorization, "NOT_AUTHORIZED");
      assert.equal(canonicalEvidenceJsonSha256(artifact<unknown>(rule.evidenceArtifact.path)), rule.evidenceArtifact.sha256);
      assert.equal(rule.calculationCompleteness?.localTaxCoverage, "UNAVAILABLE");
      assert.equal(rule.calculationCompleteness?.employeePayrollCoverage, "UNAVAILABLE");
    });
    const byState = (state: string) => typed.stateIncomeTaxEvidence?.find((rule) => rule.jurisdiction === state)?.calculationCompleteness;
    assert.equal(byState("GA")?.supportedAnnualLiability, "CALCULABLE");
    assert.equal(byState("GA")?.standardW2EstimationProfile, "IMPLEMENTED");
    assert.equal(byState("NC")?.creditsAndPhaseouts, "IMPLEMENTED");
    assert.equal(byState("NC")?.supportedAnnualLiability, "CALCULABLE");
    assert.equal(byState("IL")?.supportedAnnualLiability, "CALCULABLE");
    assert.equal(byState("IL")?.standardW2EstimationProfile, "IMPLEMENTED");
    assert.equal(byState("PA")?.taxableIncomeDerivation, "IMPLEMENTED");
    assert.equal(byState("PA")?.supportedAnnualLiability, "CALCULABLE");
    assert.equal(byState("PA")?.creditsAndPhaseouts, "PARTIAL");
    assert.equal(byState("MS")?.supportedAnnualLiability, "PARTIAL");
    assert.equal(byState("MS")?.standardW2EstimationProfile, "PARTIAL");
    assert.equal(byState("IA")?.supportedAnnualLiability, "UNAVAILABLE");
    assert.equal(byState("LA")?.standardW2EstimationProfile, "UNAVAILABLE");
    for (const jurisdiction of ["AZ", "CO", "GA", "ID", "IL", "IN", "IA", "KY", "LA", "MI", "MS", "NC", "OH", "PA", "UT"]) {
      const record = typed.records.find((candidate) => candidate.jurisdiction === jurisdiction)!;
      assert.equal(record.researchStatus, "RESEARCHED");
      assert.equal(record.components.find((component) => component.component === "localIndividualIncomeTax")?.coverage, "UNAVAILABLE");
      assert.equal(record.components.find((component) => component.component === "stateEmployeePayrollPrograms")?.coverage, "UNAVAILABLE");
    }
  });
});