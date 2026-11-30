import { createHash } from "node:crypto";
import { TAX_ENGINE_2026_YEAR, US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "./contracts";

/** Research progress is intentionally distinct from runtime TaxDataAvailability. */
export type JurisdictionResearchStatus = "RESEARCHED" | "NOT_RESEARCHED";
export type EvidenceRegistryComponent = "stateIndividualIncomeTax" | "localIndividualIncomeTax" | "stateEmployeePayrollPrograms" | "localEmployeePayrollPrograms" | "employerPaidExclusions" | "employmentApplicability";
export type EvidenceRegistryCoverage = "NOT_APPLICABLE_PENDING_REVIEW" | "UNAVAILABLE" | "RESEARCHED_PENDING_REVIEW" | "NOT_RESEARCHED";

export type EvidenceReference = Readonly<{
  sourceId: string;
  officialUrl: string;
  retainedPath: string | null;
  sha256: string | null;
  effectivePeriod: string;
}>;

export type EvidenceArtifactReference = Readonly<{
  id: string;
  path: string;
  sha256: string;
}>;

/** Preserves a prior component decision when a registry is consolidated later. */
export type PriorAcceptanceLineage = Readonly<{
  acceptanceRecord: EvidenceArtifactReference;
  evidencePacket: EvidenceArtifactReference;
  componentDecision: string;
  status: "ACCEPTANCE_READY_PENDING_REVIEWER_ATTESTATION";
  intentionalDowngrade: Readonly<{ reason: string }> | null;
}>;

export type EvidenceRegistryComponentRecord = Readonly<{
  component: EvidenceRegistryComponent;
  coverage: EvidenceRegistryCoverage;
  finding: string;
  requiredInputFacts: readonly string[];
  evidence: readonly EvidenceReference[];
  priorAcceptanceLineage?: PriorAcceptanceLineage;
  unresolved: Readonly<{
    missingFact: string;
    sourcesExamined: readonly string[];
    alternativesAttempted: readonly string[];
    affectsOrdinaryW2Calculation: boolean;
    recommendedNextAction: string;
  }> | null;
}>;

export type ReviewerDecisionRegister = Readonly<{
  schemaVersion: 1;
  registerId: string;
  taxYear: typeof TAX_ENGINE_2026_YEAR;
  decisions: readonly Readonly<{
    jurisdiction: StateOrDistrictCode;
    component: EvidenceRegistryComponent;
    recommendation: "PENDING_REVIEW_ONLY";
    evidencePacket: EvidenceArtifactReference;
    acceptanceRecord: EvidenceArtifactReference | null;
    reviewerAttestation: Readonly<{ required: true; attested: false }>;
    productionUseAuthorized: false;
  }>[];
  programDecisions?: readonly Readonly<{
    jurisdiction: StateOrDistrictCode;
    programId: string;
    recommendation: "PENDING_REVIEW_ONLY";
    evidenceArtifact: EvidenceArtifactReference;
    reviewerDecisionId: string;
    reviewerAttestation: Readonly<{ required: true; attested: false }>;
    productionUseAuthorized: false;
  }>[];
  stateIncomeTaxDecisions?: readonly Readonly<{
    jurisdiction: StateOrDistrictCode;
    recommendation: "PENDING_REVIEW_ONLY";
    evidenceArtifact: EvidenceArtifactReference;
    reviewerAttestation: Readonly<{ required: true; attested: false }>;
    productionUseAuthorized: false;
  }>[];
}>;

export type NationwideJurisdictionEvidenceRegistryRecord = Readonly<{
  jurisdiction: StateOrDistrictCode;
  researchStatus: JurisdictionResearchStatus;
  effectiveTaxYear: typeof TAX_ENGINE_2026_YEAR;
  evidencePacket: Readonly<{ id: string; sha256: string; reviewerAttested: false }> | null;
  components: readonly EvidenceRegistryComponentRecord[];
}>;

export type NationwideJurisdictionEvidenceRegistry = Readonly<{
  schemaVersion: 1;
  registryId: string;
  taxYear: typeof TAX_ENGINE_2026_YEAR;
  runtimeCoverageBoundary: "RESEARCH_STATUS_IS_NOT_RUNTIME_TAX_COVERAGE";
  records: readonly NationwideJurisdictionEvidenceRegistryRecord[];
  payrollProgramEvidence?: readonly Readonly<{
    jurisdiction: StateOrDistrictCode;
    programId: string;
    evidenceArtifact: EvidenceArtifactReference;
    reviewerDecisionId: string;
    implementationReadiness: "PENDING_REVIEW_ONLY";
    runtimeAuthorization: "NOT_AUTHORIZED";
  }>[];
  stateIncomeTaxEvidence?: readonly Readonly<{
    jurisdiction: StateOrDistrictCode;
    evidenceArtifact: EvidenceArtifactReference;
    implementationReadiness: "PENDING_REVIEW_ONLY";
    runtimeAuthorization: "NOT_AUTHORIZED";
    calculationCompleteness?: Readonly<{
      rateOrBracketModel: "IMPLEMENTED" | "UNAVAILABLE";
      taxableIncomeDerivation: "IMPLEMENTED" | "PARTIAL" | "UNAVAILABLE";
      taxBeforeCredits: "CALCULABLE" | "PARTIAL" | "UNAVAILABLE";
      supportedAnnualLiability: "CALCULABLE" | "PARTIAL" | "UNAVAILABLE";
      creditsAndPhaseouts: "IMPLEMENTED" | "PARTIAL" | "UNAVAILABLE";
      standardW2EstimationProfile: "IMPLEMENTED" | "PARTIAL" | "UNAVAILABLE";
      localTaxCoverage: "UNAVAILABLE";
      employeePayrollCoverage: "UNAVAILABLE";
    }>;
  }>[];
}>;

type ValidationResult = Readonly<{ ok: true }> | Readonly<{ ok: false; errors: readonly string[] }>;
const COMPONENTS: readonly EvidenceRegistryComponent[] = ["stateIndividualIncomeTax", "localIndividualIncomeTax", "stateEmployeePayrollPrograms", "localEmployeePayrollPrograms", "employerPaidExclusions", "employmentApplicability"];
const SHA_256 = /^[a-f0-9]{64}$/;

export function canonicalEvidenceJsonSha256(value: unknown): string {
  const canonicalize = (item: unknown): unknown => Array.isArray(item)
    ? item.map(canonicalize)
    : item && typeof item === "object"
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, canonicalize(child)]))
      : item;
  return createHash("sha256").update(JSON.stringify(canonicalize(value)), "utf8").digest("hex");
}

/** Validates research artifacts only; it deliberately cannot authorize runtime tax calculation. */
export function validateNationwideJurisdictionEvidenceRegistry(value: unknown): ValidationResult {
  const errors: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, errors: ["Registry must be an object."] };
  const registry = value as Partial<NationwideJurisdictionEvidenceRegistry>;
  if (registry.schemaVersion !== 1 || registry.taxYear !== TAX_ENGINE_2026_YEAR || registry.runtimeCoverageBoundary !== "RESEARCH_STATUS_IS_NOT_RUNTIME_TAX_COVERAGE") errors.push("Registry metadata is invalid.");
  if (!Array.isArray(registry.records) || registry.records.length !== US_STATE_AND_DC_CODES.length) return { ok: false, errors: [...errors, "Registry must include exactly all 50 states plus DC."] };
  const seen = new Set<string>();
  registry.records.forEach((record, index) => {
    const prefix = `records[${index}]`;
    if (!(US_STATE_AND_DC_CODES as readonly string[]).includes(record.jurisdiction)) errors.push(`${prefix}.jurisdiction is invalid.`);
    if (seen.has(record.jurisdiction)) errors.push(`${prefix}.jurisdiction is duplicated.`);
    seen.add(record.jurisdiction);
    if (record.effectiveTaxYear !== TAX_ENGINE_2026_YEAR) errors.push(`${prefix}.effectiveTaxYear must be 2026.`);
    if (record.researchStatus === "NOT_RESEARCHED") {
      if (record.evidencePacket !== null || record.components.some((component: EvidenceRegistryComponentRecord) => component.coverage !== "NOT_RESEARCHED")) errors.push(`${prefix} not-researched entries must not carry packets or component conclusions.`);
    } else {
      if (!record.evidencePacket || record.evidencePacket.reviewerAttested !== false || !SHA_256.test(record.evidencePacket.sha256)) errors.push(`${prefix} researched entry requires an unattested, hash-bound packet.`);
      if (record.components.length !== COMPONENTS.length || COMPONENTS.some((component) => !record.components.some((candidate: EvidenceRegistryComponentRecord) => candidate.component === component))) errors.push(`${prefix} must cover each registry component exactly once.`);
    }
    record.components.forEach((component: EvidenceRegistryComponentRecord) => {
      if (!COMPONENTS.includes(component.component)) errors.push(`${prefix} has an unsupported component.`);
      component.evidence.forEach((evidence: EvidenceReference) => {
        if (!evidence.officialUrl.startsWith("https://")) errors.push(`${prefix}.${component.component} has a non-HTTPS official URL.`);
        if ((evidence.retainedPath === null) !== (evidence.sha256 === null) || (evidence.sha256 !== null && !SHA_256.test(evidence.sha256))) errors.push(`${prefix}.${component.component} has an invalid retained-evidence/hash pair.`);
      });
      const lineage = component.priorAcceptanceLineage;
      if (lineage) {
        if (![lineage.acceptanceRecord, lineage.evidencePacket].every((artifact) => SHA_256.test(artifact.sha256) && artifact.path.trim() !== "" && artifact.id.trim() !== "")) errors.push(`${prefix}.${component.component} has invalid prior-acceptance lineage.`);
        if (lineage.status === "ACCEPTANCE_READY_PENDING_REVIEWER_ATTESTATION" && component.coverage !== "NOT_APPLICABLE_PENDING_REVIEW" && (!lineage.intentionalDowngrade || !lineage.intentionalDowngrade.reason.trim())) errors.push(`${prefix}.${component.component} silently regressed a prior acceptance-ready finding without a documented downgrade reason.`);
      }
      if (component.coverage === "UNAVAILABLE" && !component.unresolved) errors.push(`${prefix}.${component.component} requires a documented unresolved work plan.`);
    });
  });
  US_STATE_AND_DC_CODES.forEach((code) => { if (!seen.has(code)) errors.push(`Missing ${code}.`); });
  const programs = registry.payrollProgramEvidence ?? [];
  const programKeys = new Set<string>();
  programs.forEach((program, index) => {
    const key = `${program.jurisdiction}:${program.programId}`;
    if (programKeys.has(key)) errors.push(`payrollProgramEvidence[${index}] duplicates ${key}.`);
    programKeys.add(key);
    if (!(US_STATE_AND_DC_CODES as readonly string[]).includes(program.jurisdiction) || !program.programId.trim() || !program.reviewerDecisionId.trim() || program.implementationReadiness !== "PENDING_REVIEW_ONLY" || program.runtimeAuthorization !== "NOT_AUTHORIZED" || !SHA_256.test(program.evidenceArtifact.sha256) || !program.evidenceArtifact.path.trim() || !program.evidenceArtifact.id.trim()) errors.push(`payrollProgramEvidence[${index}] is invalid.`);
  });
  const stateRules = registry.stateIncomeTaxEvidence ?? [];
  const stateRuleKeys = new Set<string>();
  stateRules.forEach((rule, index) => {
    if (stateRuleKeys.has(rule.jurisdiction)) errors.push(`stateIncomeTaxEvidence[${index}] duplicates ${rule.jurisdiction}.`);
    stateRuleKeys.add(rule.jurisdiction);
    if (!(US_STATE_AND_DC_CODES as readonly string[]).includes(rule.jurisdiction) || rule.implementationReadiness !== "PENDING_REVIEW_ONLY" || rule.runtimeAuthorization !== "NOT_AUTHORIZED" || !SHA_256.test(rule.evidenceArtifact.sha256) || !rule.evidenceArtifact.path.trim() || !rule.evidenceArtifact.id.trim()) errors.push(`stateIncomeTaxEvidence[${index}] is invalid.`);
    const completeness = rule.calculationCompleteness;
    if (completeness && (!["IMPLEMENTED", "UNAVAILABLE"].includes(completeness.rateOrBracketModel) || !["IMPLEMENTED", "PARTIAL", "UNAVAILABLE"].includes(completeness.taxableIncomeDerivation) || !["CALCULABLE", "PARTIAL", "UNAVAILABLE"].includes(completeness.taxBeforeCredits) || !["CALCULABLE", "PARTIAL", "UNAVAILABLE"].includes(completeness.supportedAnnualLiability) || !["IMPLEMENTED", "PARTIAL", "UNAVAILABLE"].includes(completeness.creditsAndPhaseouts) || !["IMPLEMENTED", "PARTIAL", "UNAVAILABLE"].includes(completeness.standardW2EstimationProfile) || completeness.localTaxCoverage !== "UNAVAILABLE" || completeness.employeePayrollCoverage !== "UNAVAILABLE")) errors.push(`stateIncomeTaxEvidence[${index}] has an invalid calculation completeness matrix.`);
  });
  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Ensures research artifacts carry every decision needed for later external review; it cannot authorize runtime use. */
export function validateReviewerDecisionRegister(registryValue: unknown, registerValue: unknown): ValidationResult {
  const registryResult = validateNationwideJurisdictionEvidenceRegistry(registryValue);
  if (!registryResult.ok) return registryResult;
  if (!registerValue || typeof registerValue !== "object" || Array.isArray(registerValue)) return { ok: false, errors: ["Reviewer decision register must be an object."] };
  const register = registerValue as Partial<ReviewerDecisionRegister>;
  const errors: string[] = [];
  if (register.schemaVersion !== 1 || register.taxYear !== TAX_ENGINE_2026_YEAR || !Array.isArray(register.decisions)) return { ok: false, errors: ["Reviewer decision register metadata is invalid."] };
  const registry = registryValue as NationwideJurisdictionEvidenceRegistry;
  const ready = registry.records.flatMap((record) => record.components.filter((component) => component.coverage === "NOT_APPLICABLE_PENDING_REVIEW").map((component) => ({ jurisdiction: record.jurisdiction, component })));
  const seen = new Set<string>();
  register.decisions.forEach((decision, index) => {
    const key = `${decision.jurisdiction}:${decision.component}`;
    if (seen.has(key)) errors.push(`decisions[${index}] duplicates ${key}.`);
    seen.add(key);
    const record = registry.records.find((candidate) => candidate.jurisdiction === decision.jurisdiction);
    const component = record?.components.find((candidate) => candidate.component === decision.component);
    if (!component || component.coverage !== "NOT_APPLICABLE_PENDING_REVIEW") errors.push(`decisions[${index}] does not correspond to an acceptance-ready registry component.`);
    if (record && (decision.evidencePacket.id !== record.evidencePacket?.id || decision.evidencePacket.sha256 !== record.evidencePacket?.sha256)) {
      errors.push(`decisions[${index}] evidence packet does not match the registry's current packet identity and hash.`);
    }
    const lineage = component?.priorAcceptanceLineage;
    if (lineage) {
      if (decision.evidencePacket.id !== lineage.evidencePacket.id || decision.evidencePacket.path !== lineage.evidencePacket.path || decision.evidencePacket.sha256 !== lineage.evidencePacket.sha256) {
        errors.push(`decisions[${index}] evidence packet does not match the component's prior acceptance lineage.`);
      }
      if (!decision.acceptanceRecord || decision.acceptanceRecord.id !== lineage.acceptanceRecord.id || decision.acceptanceRecord.path !== lineage.acceptanceRecord.path || decision.acceptanceRecord.sha256 !== lineage.acceptanceRecord.sha256) {
        errors.push(`decisions[${index}] acceptance record does not match the component's prior acceptance lineage.`);
      }
    }
    if (decision.reviewerAttestation.attested !== false || decision.productionUseAuthorized !== false) errors.push(`decisions[${index}] must remain unattested and non-production.`);
    if (!SHA_256.test(decision.evidencePacket.sha256)) errors.push(`decisions[${index}] has an invalid evidence-packet hash.`);
    if (decision.acceptanceRecord && !SHA_256.test(decision.acceptanceRecord.sha256)) errors.push(`decisions[${index}] has an invalid acceptance-record hash.`);
  });
  ready.forEach(({ jurisdiction, component }) => { if (!seen.has(`${jurisdiction}:${component.component}`)) errors.push(`Missing reviewer decision for ${jurisdiction}:${component.component}.`); });
  const programs = registry.payrollProgramEvidence ?? [];
  const programSeen = new Set<string>();
  (register.programDecisions ?? []).forEach((decision, index) => {
    const key = `${decision.jurisdiction}:${decision.programId}`;
    if (programSeen.has(key)) errors.push(`programDecisions[${index}] duplicates ${key}.`);
    programSeen.add(key);
    const program = programs.find((candidate) => candidate.jurisdiction === decision.jurisdiction && candidate.programId === decision.programId);
    if (!program || decision.recommendation !== "PENDING_REVIEW_ONLY" || decision.reviewerDecisionId !== program.reviewerDecisionId || decision.evidenceArtifact.id !== program.evidenceArtifact.id || decision.evidenceArtifact.path !== program.evidenceArtifact.path || decision.evidenceArtifact.sha256 !== program.evidenceArtifact.sha256 || decision.reviewerAttestation.attested !== false || decision.productionUseAuthorized !== false) errors.push(`programDecisions[${index}] is not a current, unattested pending-review decision for a registry payroll program.`);
  });
  programs.forEach((program) => { if (!programSeen.has(`${program.jurisdiction}:${program.programId}`)) errors.push(`Missing program reviewer decision for ${program.jurisdiction}:${program.programId}.`); });
  const stateRules = registry.stateIncomeTaxEvidence ?? [];
  const stateRuleSeen = new Set<string>();
  (register.stateIncomeTaxDecisions ?? []).forEach((decision, index) => {
    if (stateRuleSeen.has(decision.jurisdiction)) errors.push(`stateIncomeTaxDecisions[${index}] duplicates ${decision.jurisdiction}.`);
    stateRuleSeen.add(decision.jurisdiction);
    const rule = stateRules.find((candidate) => candidate.jurisdiction === decision.jurisdiction);
    if (!rule || decision.recommendation !== "PENDING_REVIEW_ONLY" || decision.evidenceArtifact.id !== rule.evidenceArtifact.id || decision.evidenceArtifact.path !== rule.evidenceArtifact.path || decision.evidenceArtifact.sha256 !== rule.evidenceArtifact.sha256 || decision.reviewerAttestation.attested !== false || decision.productionUseAuthorized !== false) errors.push(`stateIncomeTaxDecisions[${index}] is not a current, unattested pending-review state-income-tax decision.`);
  });
  stateRules.forEach((rule) => { if (!stateRuleSeen.has(rule.jurisdiction)) errors.push(`Missing state-income-tax reviewer decision for ${rule.jurisdiction}.`); });
  return errors.length ? { ok: false, errors } : { ok: true };
}