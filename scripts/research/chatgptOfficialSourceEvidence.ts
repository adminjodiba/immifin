export const CHATGPT_OFFICIAL_SOURCE_EVIDENCE_SCHEMA_VERSION = 1;

export type EvidenceAcceptanceStatus = "PASS" | "NEEDS_LOCAL_VERIFICATION" | "BLOCKED";
export type EvidenceDisposition = "AFFECTS_MODEL" | "NO_MODEL_IMPACT" | "UNRESOLVED";
export type SourceEvidenceKind = "EXTERNALLY_REVIEWED" | "LOCALLY_RETRIEVED_HASH_VERIFIED";

export type ChatGptOfficialSourceEvidenceRegister = Readonly<{
  schemaVersion: typeof CHATGPT_OFFICIAL_SOURCE_EVIDENCE_SCHEMA_VERSION;
  registerId: string;
  rulesetKey: "us-w2-income-payroll";
  taxYear: number;
  acceptanceStatus: EvidenceAcceptanceStatus;
  researchLimitations: readonly string[];
  sources: readonly OfficialSourceEvidence[];
  findings: readonly EvidenceFinding[];
}>;

export type OfficialSourceEvidence = Readonly<{
  sourceId: string;
  authority: string;
  title: string;
  officialUrl: string;
  publicationDate: string;
  evidenceKind: SourceEvidenceKind;
  externallyReviewed: null | Readonly<{
    suppliedBy: "ChatGPT";
    reviewedAt: string;
  }>;
  locallyRetrieved: null | Readonly<{
    retrievedAt: string;
    finalUrl: string;
    httpStatus: 200;
    contentSha256: string;
    localArtifactPath: string;
  }>;
  limitations: readonly string[];
}>;

export type EvidenceFinding = Readonly<{
  findingId: string;
  sourceId: string;
  officialIdentifiers: readonly string[];
  disposition: EvidenceDisposition;
  summary: string;
  limitations: readonly string[];
}>;

export class ChatGptOfficialSourceEvidenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatGptOfficialSourceEvidenceError";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actualKeys = Object.keys(value);
  return actualKeys.length === keys.length && actualKeys.every((key) => keys.includes(key));
}

function nonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isOfficialHttpUrl(value: unknown): value is string {
  if (!nonBlankString(value)) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isTaxYear(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 2000;
}

function stringList(value: unknown, label: string, required: boolean): readonly string[] {
  if (!Array.isArray(value) || (required && value.length === 0) || !value.every(nonBlankString)) {
    throw new ChatGptOfficialSourceEvidenceError(`${label} must be ${required ? "a non-empty" : "an"} array of non-blank strings.`);
  }
  return value;
}

function validateSource(value: unknown): OfficialSourceEvidence {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ["sourceId", "authority", "title", "officialUrl", "publicationDate", "evidenceKind", "externallyReviewed", "locallyRetrieved", "limitations"])) {
    throw new ChatGptOfficialSourceEvidenceError("Each source must use the exact evidence-source structure.");
  }
  if (!nonBlankString(value.sourceId) || !nonBlankString(value.authority) || !nonBlankString(value.title) || !isOfficialHttpUrl(value.officialUrl) || !isIsoDate(value.publicationDate)) {
    throw new ChatGptOfficialSourceEvidenceError("Each source requires an identifier, authority, title, HTTPS official URL, and publication date.");
  }
  if (value.evidenceKind !== "EXTERNALLY_REVIEWED" && value.evidenceKind !== "LOCALLY_RETRIEVED_HASH_VERIFIED") {
    throw new ChatGptOfficialSourceEvidenceError("Each source must declare a supported evidence kind.");
  }
  const limitations = stringList(value.limitations, "Source limitations", value.evidenceKind === "EXTERNALLY_REVIEWED");

  if (value.evidenceKind === "EXTERNALLY_REVIEWED") {
    if (!isPlainObject(value.externallyReviewed) || !hasOnlyKeys(value.externallyReviewed, ["suppliedBy", "reviewedAt"]) || value.externallyReviewed.suppliedBy !== "ChatGPT" || !isIsoTimestamp(value.externallyReviewed.reviewedAt) || value.locallyRetrieved !== null) {
      throw new ChatGptOfficialSourceEvidenceError("Externally reviewed evidence requires ChatGPT review metadata, limitations, and no local retrieval/hash assertion.");
    }
  } else if (!isPlainObject(value.locallyRetrieved) || !hasOnlyKeys(value.locallyRetrieved, ["retrievedAt", "finalUrl", "httpStatus", "contentSha256", "localArtifactPath"]) || !isIsoTimestamp(value.locallyRetrieved.retrievedAt) || !isOfficialHttpUrl(value.locallyRetrieved.finalUrl) || value.locallyRetrieved.httpStatus !== 200 || !isSha256(value.locallyRetrieved.contentSha256) || !nonBlankString(value.locallyRetrieved.localArtifactPath) || value.externallyReviewed !== null) {
    throw new ChatGptOfficialSourceEvidenceError("Locally retrieved evidence requires a successful retrieval, final URL, SHA-256, local artifact path, and no external-review assertion.");
  }

  return value as OfficialSourceEvidence;
}

function validateFinding(value: unknown, sourceIds: ReadonlySet<string>): EvidenceFinding {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ["findingId", "sourceId", "officialIdentifiers", "disposition", "summary", "limitations"]) || !nonBlankString(value.findingId) || !nonBlankString(value.sourceId) || !sourceIds.has(value.sourceId) || !nonBlankString(value.summary) || (value.disposition !== "AFFECTS_MODEL" && value.disposition !== "NO_MODEL_IMPACT" && value.disposition !== "UNRESOLVED")) {
    throw new ChatGptOfficialSourceEvidenceError("Each finding requires a unique identifier, attributed source, supported disposition, and summary.");
  }
  const officialIdentifiers = stringList(value.officialIdentifiers, "Official identifiers", true);
  if (new Set(officialIdentifiers).size !== officialIdentifiers.length) throw new ChatGptOfficialSourceEvidenceError("Official identifiers within a finding must be unique.");
  return { ...value, officialIdentifiers, limitations: stringList(value.limitations, "Finding limitations", false) } as EvidenceFinding;
}

export function validateChatGptOfficialSourceEvidenceRegister(value: unknown): ChatGptOfficialSourceEvidenceRegister {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ["schemaVersion", "registerId", "rulesetKey", "taxYear", "acceptanceStatus", "researchLimitations", "sources", "findings"])) {
    throw new ChatGptOfficialSourceEvidenceError("Evidence register must use the exact versioned structure.");
  }
  if (value.schemaVersion !== CHATGPT_OFFICIAL_SOURCE_EVIDENCE_SCHEMA_VERSION || !nonBlankString(value.registerId) || value.rulesetKey !== "us-w2-income-payroll" || !isTaxYear(value.taxYear) || (value.acceptanceStatus !== "PASS" && value.acceptanceStatus !== "NEEDS_LOCAL_VERIFICATION" && value.acceptanceStatus !== "BLOCKED")) {
    throw new ChatGptOfficialSourceEvidenceError("Evidence register identity, scope, version, or acceptance status is invalid.");
  }
  const researchLimitations = stringList(value.researchLimitations, "Research limitations", true);
  if (!Array.isArray(value.sources) || value.sources.length === 0) throw new ChatGptOfficialSourceEvidenceError("Evidence register requires at least one source.");
  const sources = value.sources.map(validateSource);
  const sourceIds = new Set(sources.map((source) => source.sourceId));
  if (sourceIds.size !== sources.length) throw new ChatGptOfficialSourceEvidenceError("Source identifiers must be unique.");
  if (!Array.isArray(value.findings) || value.findings.length === 0) throw new ChatGptOfficialSourceEvidenceError("Evidence register requires at least one finding.");
  const findings = value.findings.map((finding) => validateFinding(finding, sourceIds));
  if (new Set(findings.map((finding) => finding.findingId)).size !== findings.length) throw new ChatGptOfficialSourceEvidenceError("Finding identifiers must be unique.");

  const hasOnlyVerifiedLocalSources = sources.every((source) => source.evidenceKind === "LOCALLY_RETRIEVED_HASH_VERIFIED");
  const hasUnresolvedFinding = findings.some((finding) => finding.disposition === "UNRESOLVED");
  if (value.acceptanceStatus === "PASS" && (!hasOnlyVerifiedLocalSources || hasUnresolvedFinding)) {
    throw new ChatGptOfficialSourceEvidenceError("PASS requires locally retrieved, hash-verified evidence for every source and no unresolved findings.");
  }
  if (value.acceptanceStatus === "NEEDS_LOCAL_VERIFICATION" && hasOnlyVerifiedLocalSources && !hasUnresolvedFinding) {
    throw new ChatGptOfficialSourceEvidenceError("NEEDS_LOCAL_VERIFICATION is unsupported when all sources are locally retrieved/hash-verified and no finding is unresolved.");
  }
  return {
    schemaVersion: CHATGPT_OFFICIAL_SOURCE_EVIDENCE_SCHEMA_VERSION,
    registerId: value.registerId,
    rulesetKey: "us-w2-income-payroll",
    taxYear: value.taxYear,
    acceptanceStatus: value.acceptanceStatus,
    researchLimitations,
    sources,
    findings,
  };
}