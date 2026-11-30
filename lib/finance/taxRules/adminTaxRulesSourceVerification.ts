import "server-only";

import { createHash } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { assertAdminTaxRulesetId, getAdminTaxRuleset } from "./adminTaxRules";

export type OfficialSourceEvidenceReport = Readonly<{
  summary: string;
  methodology: string;
  reviewedSources: readonly Readonly<{
    authority: string;
    title: string;
    citation: string;
    url: string | null;
    publishedDate: string | null;
  }>[];
  findings: readonly Readonly<{
    code: string;
    severity: "adverse" | "blocking";
    summary: string;
  }>[];
}>;

type VerificationRpcRow = {
  id: string;
  tax_ruleset_id: string;
  canonical_sha256: string;
  source_sha256: string;
  verification_status: "passed" | "failed";
  verification_scope: "official_source";
  evidence_sha256: string;
  verified_at: string;
};

type RpcError = { code?: string | null; message?: string | null; details?: string | null };

export class AdminTaxRulesSourceVerificationError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code:
      | "INVALID_VERIFICATION_REQUEST"
      | "INVALID_EVIDENCE"
      | "RULESET_NOT_FOUND"
      | "RULESET_NOT_ELIGIBLE"
      | "RULESET_HASH_MISMATCH"
      | "VERIFICATION_DUPLICATE"
      | "VERIFICATION_ALREADY_APPROVED"
      | "VERIFICATION_RPC_NOT_DEPLOYED"
      | "DATABASE_READ_CONTRACT_NOT_DEPLOYED"
      | "VERIFICATION_FAILED",
  ) {
    super(message);
    this.name = "AdminTaxRulesSourceVerificationError";
  }
}

export function isAdminTaxRulesSourceVerificationError(error: unknown): error is AdminTaxRulesSourceVerificationError {
  return error instanceof AdminTaxRulesSourceVerificationError;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => keys.includes(key));
}

function nonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export function validateOfficialSourceEvidenceReport(value: unknown): OfficialSourceEvidenceReport {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ["summary", "methodology", "reviewedSources", "findings"])) {
    throw new AdminTaxRulesSourceVerificationError("Evidence must contain exactly summary, methodology, reviewedSources, and findings.", 400, "INVALID_EVIDENCE");
  }
  if (!nonBlankString(value.summary) || !nonBlankString(value.methodology)) {
    throw new AdminTaxRulesSourceVerificationError("Evidence summary and methodology are required.", 400, "INVALID_EVIDENCE");
  }
  if (!Array.isArray(value.reviewedSources) || value.reviewedSources.length === 0) {
    throw new AdminTaxRulesSourceVerificationError("Evidence must include at least one reviewed official source.", 400, "INVALID_EVIDENCE");
  }
  const reviewedSources = value.reviewedSources.map((source) => {
    if (!isPlainObject(source) || !hasOnlyKeys(source, ["authority", "title", "citation", "url", "publishedDate"]) ||
      !nonBlankString(source.authority) || !nonBlankString(source.title) || !nonBlankString(source.citation) ||
      !nullableString(source.url) || !nullableString(source.publishedDate)) {
      throw new AdminTaxRulesSourceVerificationError("Each reviewed source must contain exactly authority, title, citation, url, and publishedDate.", 400, "INVALID_EVIDENCE");
    }
    return { authority: source.authority.trim(), title: source.title.trim(), citation: source.citation.trim(), url: source.url, publishedDate: source.publishedDate };
  });
  if (!Array.isArray(value.findings)) {
    throw new AdminTaxRulesSourceVerificationError("Evidence findings must be an array.", 400, "INVALID_EVIDENCE");
  }
  const findings = value.findings.map((finding) => {
    if (!isPlainObject(finding) || !hasOnlyKeys(finding, ["code", "severity", "summary"]) ||
      !nonBlankString(finding.code) || !nonBlankString(finding.summary) ||
      (finding.severity !== "adverse" && finding.severity !== "blocking")) {
      throw new AdminTaxRulesSourceVerificationError("Each finding must contain exactly code, severity (adverse or blocking), and summary.", 400, "INVALID_EVIDENCE");
    }
    const severity: "adverse" | "blocking" = finding.severity;
    return { code: finding.code.trim(), severity, summary: finding.summary.trim() };
  });
  return { summary: value.summary.trim(), methodology: value.methodology.trim(), reviewedSources, findings };
}

export function deriveOfficialSourceVerificationStatus(evidence: OfficialSourceEvidenceReport): "passed" | "failed" {
  return evidence.findings.length === 0 ? "passed" : "failed";
}

// PostgreSQL jsonb::text canonicalizes object key order and renders separators with spaces.
// This evidence schema contains only JSON strings, nulls, arrays, and objects, so this mirrors
// migration 027's `encode(digest(p_evidence_report::text, 'sha256'), 'hex')` contract.
function serializePostgresJsonb(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(serializePostgresJsonb).join(", ")}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort((left, right) => left.length - right.length || (left < right ? -1 : left > right ? 1 : 0))
      .map((key) => `${JSON.stringify(key)}: ${serializePostgresJsonb(value[key])}`)
      .join(", ")}}`;
  }
  throw new AdminTaxRulesSourceVerificationError("Evidence contains an unsupported value.", 400, "INVALID_EVIDENCE");
}

export function hashOfficialSourceEvidenceReport(evidence: OfficialSourceEvidenceReport): string {
  return createHash("sha256").update(serializePostgresJsonb(evidence), "utf8").digest("hex");
}

function isMissingVerificationRpc(error: RpcError): boolean {
  const text = `${error.code ?? ""} ${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return error.code === "PGRST202" || (text.includes("could not find the function") && text.includes("record_finance_tax_ruleset_source_verification"));
}

export function mapSourceVerificationRpcError(error: RpcError): never {
  const text = `${error.message ?? ""} ${error.details ?? ""}`;
  if (isMissingVerificationRpc(error)) throw new AdminTaxRulesSourceVerificationError("Database source-verification contract is not deployed.", 503, "VERIFICATION_RPC_NOT_DEPLOYED");
  if (text.includes("DUPLICATE_EVIDENCE") || error.code === "23505") throw new AdminTaxRulesSourceVerificationError("This immutable evidence record already exists for the candidate.", 409, "VERIFICATION_DUPLICATE");
  if (text.includes("ALREADY_APPROVED")) throw new AdminTaxRulesSourceVerificationError("The current official-source verification already passed and cannot be overwritten.", 409, "VERIFICATION_ALREADY_APPROVED");
  if (text.includes("RULESET_HASH_MISMATCH")) throw new AdminTaxRulesSourceVerificationError("The candidate hashes no longer match this verification request. Reload the candidate and review again.", 409, "RULESET_HASH_MISMATCH");
  if (text.includes("RULESET_NOT_IMPORTABLE")) throw new AdminTaxRulesSourceVerificationError("Only an imported, unpublished candidate can receive official-source verification evidence.", 409, "RULESET_NOT_ELIGIBLE");
  if (text.includes("RULESET_NOT_FOUND")) throw new AdminTaxRulesSourceVerificationError("Tax ruleset not found.", 404, "RULESET_NOT_FOUND");
  if (text.includes("INVALID_EVIDENCE") || text.includes("INVALID_INPUT") || text.includes("INVALID_HASH") || text.includes("EVIDENCE_HASH_MISMATCH")) throw new AdminTaxRulesSourceVerificationError("Verification evidence did not satisfy the immutable evidence contract.", 400, "INVALID_EVIDENCE");
  throw new AdminTaxRulesSourceVerificationError("Unable to record official-source verification evidence.", 500, "VERIFICATION_FAILED");
}

export async function recordAdminTaxRulesetSourceVerification(input: { rulesetId: string; evidenceReport: unknown; reviewerAttested: unknown; verifiedByClerkUserId: string }) {
  if (input.reviewerAttested !== true) {
    throw new AdminTaxRulesSourceVerificationError(
      "Reviewer attestation is required before recording official-source verification evidence.",
      400,
      "INVALID_VERIFICATION_REQUEST",
    );
  }
  const rulesetId = assertAdminTaxRulesetId(input.rulesetId);
  const evidenceReport = validateOfficialSourceEvidenceReport(input.evidenceReport);
  const ruleset = await getAdminTaxRuleset(rulesetId);
  if (!ruleset) throw new AdminTaxRulesSourceVerificationError("Tax ruleset not found.", 404, "RULESET_NOT_FOUND");
  if (ruleset.status !== "imported") throw new AdminTaxRulesSourceVerificationError("Only an imported, unpublished candidate can receive official-source verification evidence.", 409, "RULESET_NOT_ELIGIBLE");
  const verificationStatus = deriveOfficialSourceVerificationStatus(evidenceReport);
  const evidenceSha256 = hashOfficialSourceEvidenceReport(evidenceReport);
  const { data, error } = await getSupabaseAdminClient().rpc("record_finance_tax_ruleset_source_verification", {
    p_tax_ruleset_id: ruleset.id,
    p_canonical_sha256: ruleset.canonicalSha256,
    p_source_sha256: ruleset.sourceSha256,
    p_verification_status: verificationStatus,
    p_verification_scope: "official_source",
    p_evidence_report: evidenceReport,
    p_evidence_sha256: evidenceSha256,
    p_verified_by_clerk_user_id: input.verifiedByClerkUserId,
  }).single();
  if (error) mapSourceVerificationRpcError(error);
  const row = data as VerificationRpcRow | null;
  if (!row || row.tax_ruleset_id !== ruleset.id || row.canonical_sha256 !== ruleset.canonicalSha256 || row.source_sha256 !== ruleset.sourceSha256 || row.verification_status !== verificationStatus || row.verification_scope !== "official_source" || row.evidence_sha256 !== evidenceSha256) {
    throw new AdminTaxRulesSourceVerificationError("The database did not return a matching immutable verification record.", 500, "VERIFICATION_FAILED");
  }
  return { verificationId: row.id, verificationStatus: row.verification_status, evidenceSha256: row.evidence_sha256, verifiedAt: row.verified_at };
}