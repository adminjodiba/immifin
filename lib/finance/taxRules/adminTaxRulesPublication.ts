import "server-only";

import { assertAdminTaxRulesetId, getAdminTaxRuleset, listAdminTaxRulesetVerifications, parseAdminTaxRulesVerificationListInput } from "./adminTaxRules";
import { validateOfficialSourceEvidenceReport } from "./adminTaxRulesSourceVerification";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { evaluateGovernedJurisdictionSnapshot, readGovernedJurisdictionSnapshot } from "./governedJurisdictionPublication";
import { validateCanonicalTaxRuleset } from "./validate";

type RpcError = { code?: string | null; message?: string | null; details?: string | null };

type PublishedRulesetRow = {
  id: string;
  ruleset_key: string;
  canonical_ruleset_id: string;
  tax_year: number;
  version: string;
  status: "published";
  canonical_sha256: string;
  source_sha256: string;
  published_at: string;
};

export class AdminTaxRulesPublicationError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code:
      | "INVALID_PUBLICATION_REQUEST"
      | "RULESET_NOT_FOUND"
      | "PUBLICATION_NOT_ELIGIBLE"
      | "VERIFICATION_REQUIRED"
      | "VERIFICATION_STALE"
      | "RULESET_ALREADY_PUBLISHED"
      | "PUBLICATION_CONFLICT"
      | "PUBLICATION_RPC_NOT_DEPLOYED"
      | "JURISDICTION_REVIEW_CONTRACT_UNAVAILABLE"
      | "JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE"
      | "JURISDICTION_REVIEW_APPROVAL_MISMATCH"
      | "PUBLICATION_FAILED",
  ) {
    super(message);
    this.name = "AdminTaxRulesPublicationError";
  }
}

export function isAdminTaxRulesPublicationError(error: unknown): error is AdminTaxRulesPublicationError {
  return error instanceof AdminTaxRulesPublicationError;
}

function isMissingPublicationRpc(error: RpcError): boolean {
  const text = `${error.code ?? ""} ${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return error.code === "PGRST202" || (text.includes("could not find the function") && text.includes("publish_finance_tax_ruleset"));
}

export function mapPublicationRpcError(error: RpcError): never {
  const text = `${error.message ?? ""} ${error.details ?? ""}`;
  if (isMissingPublicationRpc(error)) throw new AdminTaxRulesPublicationError("Database publication contract is not deployed.", 503, "PUBLICATION_RPC_NOT_DEPLOYED");
  if (text.includes("FINANCE_JURISDICTION_REVIEW_CONTRACT_UNAVAILABLE")) throw new AdminTaxRulesPublicationError("Jurisdiction review contract is unavailable.", 503, "JURISDICTION_REVIEW_CONTRACT_UNAVAILABLE");
  if (text.includes("FINANCE_JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE")) throw new AdminTaxRulesPublicationError("Independent reviewer verification is unavailable.", 503, "JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE");
  if (text.includes("FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH")) throw new AdminTaxRulesPublicationError("The requested runtime scope does not match current independent approvals.", 409, "JURISDICTION_REVIEW_APPROVAL_MISMATCH");
  if (text.includes("OFFICIAL_SOURCE_VERIFICATION_REQUIRED")) throw new AdminTaxRulesPublicationError("A current passed official-source verification is required before publication.", 409, "VERIFICATION_REQUIRED");
  if (text.includes("OFFICIAL_SOURCE_VERIFICATION_UNRESOLVED")) throw new AdminTaxRulesPublicationError("The current official-source verification no longer matches the immutable candidate hashes.", 409, "VERIFICATION_STALE");
  if (text.includes("only imported rulesets may be published")) throw new AdminTaxRulesPublicationError("This ruleset is no longer an eligible unpublished candidate. Reload the ruleset list.", 409, "PUBLICATION_CONFLICT");
  if (text.includes("ruleset not found")) throw new AdminTaxRulesPublicationError("Tax ruleset not found.", 404, "RULESET_NOT_FOUND");
  if (error.code === "23505" || text.toLowerCase().includes("duplicate") || text.toLowerCase().includes("concurrent")) throw new AdminTaxRulesPublicationError("Publication conflicted with another lifecycle operation. Reload the ruleset list before trying again.", 409, "PUBLICATION_CONFLICT");
  throw new AdminTaxRulesPublicationError("Unable to publish the tax ruleset.", 500, "PUBLICATION_FAILED");
}

export async function assertAdminTaxRulesetPublicationEligible(rulesetId: string) {
  const id = assertAdminTaxRulesetId(rulesetId);
  const ruleset = await getAdminTaxRuleset(id);
  if (!ruleset) throw new AdminTaxRulesPublicationError("Tax ruleset not found.", 404, "RULESET_NOT_FOUND");
  if (ruleset.status === "published") throw new AdminTaxRulesPublicationError("This ruleset is already published.", 409, "RULESET_ALREADY_PUBLISHED");
  if (ruleset.status !== "imported") throw new AdminTaxRulesPublicationError("Only an imported, unpublished candidate may be published.", 409, "PUBLICATION_NOT_ELIGIBLE");
  const verifications = await listAdminTaxRulesetVerifications(id, parseAdminTaxRulesVerificationListInput(new URLSearchParams("limit=100")));
  const current = verifications.items.find((item) => item.isCurrent && item.verificationScope === "official_source");
  if (!current || current.verificationStatus !== "passed") throw new AdminTaxRulesPublicationError("A current passed official-source verification is required before publication.", 409, "VERIFICATION_REQUIRED");
  if (current.canonicalSha256 !== ruleset.canonicalSha256 || current.sourceSha256 !== ruleset.sourceSha256) throw new AdminTaxRulesPublicationError("The current official-source verification does not match this immutable candidate's hashes.", 409, "VERIFICATION_STALE");
  const evidence = validateOfficialSourceEvidenceReport(current.evidenceReport);
  if (evidence.findings.length > 0) throw new AdminTaxRulesPublicationError("Publication is blocked because the current verification contains adverse or blocking findings.", 409, "VERIFICATION_STALE");
  if (ruleset.schemaVersion === 2) {
    const checked = validateCanonicalTaxRuleset(ruleset.canonicalPayload);
    if (!checked.ok || checked.value.schemaVersion !== 2 || checked.value.id !== ruleset.canonicalRulesetId ||
        checked.value.taxYear !== ruleset.taxYear || checked.value.version !== ruleset.version) {
      mapPublicationRpcError({ message: "FINANCE_JURISDICTION_REVIEW_CONTRACT_UNAVAILABLE" });
    }
    const snapshot = await readGovernedJurisdictionSnapshot(id).catch(() => null);
    const { publicationError } = evaluateGovernedJurisdictionSnapshot({
      databaseId: id, canonicalSha256: ruleset.canonicalSha256, ruleset: checked.value,
    }, snapshot);
    if (publicationError) mapPublicationRpcError({ message: `FINANCE_JURISDICTION_REVIEW_${publicationError}` });
  }
  return ruleset;
}

export async function publishAdminTaxRuleset(input: { rulesetId: string; publishedByClerkUserId: string }) {
  const ruleset = await assertAdminTaxRulesetPublicationEligible(input.rulesetId);
  const { data, error } = await getSupabaseAdminClient().rpc("publish_finance_tax_ruleset", {
    p_ruleset_id: ruleset.id,
    p_published_by_clerk_user_id: input.publishedByClerkUserId,
  }).single();
  if (error) mapPublicationRpcError(error);
  const row = data as PublishedRulesetRow | null;
  if (!row || row.id !== ruleset.id || row.status !== "published" || row.canonical_sha256 !== ruleset.canonicalSha256 || row.source_sha256 !== ruleset.sourceSha256) {
    throw new AdminTaxRulesPublicationError("The database did not return the expected published immutable ruleset.", 500, "PUBLICATION_FAILED");
  }
  return { rulesetId: row.id, status: row.status, rulesetKey: row.ruleset_key, canonicalRulesetId: row.canonical_ruleset_id, taxYear: row.tax_year, version: row.version, publishedAt: row.published_at };
}
