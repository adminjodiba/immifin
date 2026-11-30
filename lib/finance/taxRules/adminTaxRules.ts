import "server-only";

import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ADMIN_TAX_RULES_DEFAULT_PAGE_SIZE,
  ADMIN_TAX_RULES_MAX_PAGE_SIZE,
  type AdminTaxRulesPagination,
  type AdminTaxRulesetDetail,
  type AdminTaxRulesetListItem,
  type AdminTaxRulesetVerification,
  type AdminTaxRulesetVerificationSummary,
} from "./adminTaxRulesTypes";

export { ADMIN_TAX_RULES_DEFAULT_PAGE_SIZE, ADMIN_TAX_RULES_MAX_PAGE_SIZE };

export class AdminTaxRulesError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: "DATABASE_READ_CONTRACT_NOT_DEPLOYED" | "INVALID_REQUEST" | "NOT_FOUND" | "TAX_RULES_READ_FAILED",
  ) {
    super(message);
    this.name = "AdminTaxRulesError";
  }
}

export function isAdminTaxRulesError(error: unknown): error is AdminTaxRulesError {
  return error instanceof AdminTaxRulesError;
}

type RpcError = { code?: string | null; message?: string | null; details?: string | null };

type RulesetListRow = {
  id: string;
  ruleset_key: string;
  canonical_ruleset_id: string;
  tax_year: number;
  version: string;
  schema_version: number;
  status: string;
  canonical_sha256: string;
  source_sha256: string;
  source_filename: string;
  imported_at: string;
  imported_by_clerk_user_id: string | null;
  published_at: string | null;
  published_by_clerk_user_id: string | null;
  archived_at: string | null;
  archived_by_clerk_user_id: string | null;
  superseded_by_ruleset_id: string | null;
  current_verification_status: string | null;
  current_verification_at: string | null;
  current_verification_evidence_sha256: string | null;
  current_verification_by_clerk_user_id: string | null;
};

type RulesetDetailRow = Omit<RulesetListRow, "current_verification_status" | "current_verification_at" | "current_verification_evidence_sha256" | "current_verification_by_clerk_user_id"> & {
  canonical_payload: unknown;
  source_references: unknown;
  validation_report: unknown;
};

type VerificationRow = {
  id: string;
  tax_ruleset_id: string;
  canonical_sha256: string;
  source_sha256: string;
  verification_status: string;
  verification_scope: string;
  evidence_report: unknown;
  evidence_sha256: string;
  supersedes_verification_id: string | null;
  verified_at: string;
  verified_by_clerk_user_id: string | null;
  is_current: boolean;
};

type CurrentVerificationRow = Omit<VerificationRow, "evidence_report" | "supersedes_verification_id" | "is_current">;

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function optionalTrimmed(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

function parseInteger(value: string | null, fallback: number, min: number, max: number, label: string): number {
  if (value === null || value.trim() === "") return fallback;
  if (!/^\d+$/.test(value)) {
    throw new AdminTaxRulesError(`${label} must be a whole number.`, 400, "INVALID_REQUEST");
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new AdminTaxRulesError(`${label} must be between ${min} and ${max}.`, 400, "INVALID_REQUEST");
  }
  return parsed;
}

export function parseAdminTaxRulesListInput(params: URLSearchParams) {
  const taxYearRaw = params.get("taxYear");
  return {
    rulesetKey: optionalTrimmed(params.get("rulesetKey")),
    taxYear: taxYearRaw === null || taxYearRaw.trim() === "" ? undefined : parseInteger(taxYearRaw, 0, 1900, 3000, "taxYear"),
    status: optionalTrimmed(params.get("status")),
    limit: parseInteger(params.get("limit"), ADMIN_TAX_RULES_DEFAULT_PAGE_SIZE, 1, ADMIN_TAX_RULES_MAX_PAGE_SIZE, "limit"),
    offset: parseInteger(params.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER, "offset"),
  };
}

export function parseAdminTaxRulesVerificationListInput(params: URLSearchParams) {
  return {
    limit: parseInteger(params.get("limit"), ADMIN_TAX_RULES_DEFAULT_PAGE_SIZE, 1, ADMIN_TAX_RULES_MAX_PAGE_SIZE, "limit"),
    offset: parseInteger(params.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER, "offset"),
  };
}

export function assertAdminTaxRulesetId(value: string): string {
  if (!isUuid(value)) {
    throw new AdminTaxRulesError("rulesetId must be a UUID.", 400, "INVALID_REQUEST");
  }
  return value;
}

export function isMissingAdminTaxRulesReadContract(error: RpcError | null | undefined): boolean {
  if (!error) return false;
  const text = `${error.code ?? ""} ${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return error.code === "PGRST202" ||
    (text.includes("could not find the function") && text.includes("finance_tax_ruleset")) ||
    (text.includes("function") && text.includes("does not exist") && text.includes("finance_tax_ruleset"));
}

function throwForRpcError(error: RpcError, operation: string): never {
  if (isMissingAdminTaxRulesReadContract(error)) {
    throw new AdminTaxRulesError(
      "Database read contract not deployed. Apply approved migration 028 to DEV before using Tax Rules Management.",
      503,
      "DATABASE_READ_CONTRACT_NOT_DEPLOYED",
    );
  }
  throw new AdminTaxRulesError(`Unable to ${operation}.`, 500, "TAX_RULES_READ_FAILED");
}

function toVerificationSummary(row: CurrentVerificationRow | null): AdminTaxRulesetVerificationSummary | null {
  if (!row) return null;
  return {
    id: row.id,
    verificationStatus: row.verification_status,
    verificationScope: row.verification_scope,
    evidenceSha256: row.evidence_sha256,
    verifiedAt: row.verified_at,
    verifiedByClerkUserId: row.verified_by_clerk_user_id,
  };
}

export function mapAdminTaxRulesetListItem(row: RulesetListRow): AdminTaxRulesetListItem {
  const currentVerification = row.current_verification_status && row.current_verification_at && row.current_verification_evidence_sha256
    ? {
        verificationStatus: row.current_verification_status,
        evidenceSha256: row.current_verification_evidence_sha256,
        verifiedAt: row.current_verification_at,
        verifiedByClerkUserId: row.current_verification_by_clerk_user_id,
      }
    : null;

  return {
    id: row.id,
    rulesetKey: row.ruleset_key,
    canonicalRulesetId: row.canonical_ruleset_id,
    taxYear: row.tax_year,
    version: row.version,
    schemaVersion: row.schema_version,
    status: row.status,
    canonicalSha256: row.canonical_sha256,
    sourceSha256: row.source_sha256,
    sourceFilename: row.source_filename,
    importedAt: row.imported_at,
    importedByClerkUserId: row.imported_by_clerk_user_id,
    publishedAt: row.published_at,
    publishedByClerkUserId: row.published_by_clerk_user_id,
    archivedAt: row.archived_at,
    archivedByClerkUserId: row.archived_by_clerk_user_id,
    supersededByRulesetId: row.superseded_by_ruleset_id,
    currentVerification,
  };
}

export function mapAdminTaxRulesetDetail(row: RulesetDetailRow): AdminTaxRulesetDetail {
  return {
    id: row.id,
    rulesetKey: row.ruleset_key,
    canonicalRulesetId: row.canonical_ruleset_id,
    taxYear: row.tax_year,
    version: row.version,
    schemaVersion: row.schema_version,
    status: row.status,
    canonicalPayload: row.canonical_payload,
    canonicalSha256: row.canonical_sha256,
    sourceReferences: row.source_references,
    sourceFilename: row.source_filename,
    sourceSha256: row.source_sha256,
    validationReport: row.validation_report,
    importedAt: row.imported_at,
    importedByClerkUserId: row.imported_by_clerk_user_id,
    publishedAt: row.published_at,
    publishedByClerkUserId: row.published_by_clerk_user_id,
    archivedAt: row.archived_at,
    archivedByClerkUserId: row.archived_by_clerk_user_id,
    supersededByRulesetId: row.superseded_by_ruleset_id,
  };
}

export function mapAdminTaxRulesetVerification(row: VerificationRow): AdminTaxRulesetVerification {
  return {
    id: row.id,
    taxRulesetId: row.tax_ruleset_id,
    canonicalSha256: row.canonical_sha256,
    sourceSha256: row.source_sha256,
    verificationStatus: row.verification_status,
    verificationScope: row.verification_scope,
    evidenceReport: row.evidence_report,
    evidenceSha256: row.evidence_sha256,
    supersedesVerificationId: row.supersedes_verification_id,
    verifiedAt: row.verified_at,
    verifiedByClerkUserId: row.verified_by_clerk_user_id,
    isCurrent: row.is_current,
  };
}

export async function listAdminTaxRulesets(input: ReturnType<typeof parseAdminTaxRulesListInput>): Promise<{
  items: AdminTaxRulesetListItem[];
  pagination: AdminTaxRulesPagination;
}> {
  const { data, error } = await getSupabaseAdminClient().rpc("list_finance_tax_rulesets_for_admin", {
    p_ruleset_key: input.rulesetKey ?? null,
    p_tax_year: input.taxYear ?? null,
    p_status: input.status ?? null,
    p_limit: input.limit,
    p_offset: input.offset,
  });
  if (error) throwForRpcError(error, "load tax rulesets");
  const items = ((data ?? []) as RulesetListRow[]).map(mapAdminTaxRulesetListItem);
  return { items, pagination: { limit: input.limit, offset: input.offset, hasMore: items.length === input.limit } };
}

export async function getAdminTaxRuleset(rulesetId: string): Promise<AdminTaxRulesetDetail | null> {
  const { data, error } = await getSupabaseAdminClient()
    .rpc("get_finance_tax_ruleset_for_admin", { p_ruleset_id: rulesetId })
    .maybeSingle();
  if (error) throwForRpcError(error, "load tax ruleset details");
  return data ? mapAdminTaxRulesetDetail(data as RulesetDetailRow) : null;
}

export async function listAdminTaxRulesetVerifications(
  rulesetId: string,
  input: ReturnType<typeof parseAdminTaxRulesVerificationListInput>,
): Promise<{ items: AdminTaxRulesetVerification[]; pagination: AdminTaxRulesPagination; current: AdminTaxRulesetVerificationSummary | null }> {
  const supabase = getSupabaseAdminClient();
  const [{ data, error }, currentResult] = await Promise.all([
    supabase.rpc("list_finance_tax_ruleset_source_verifications_for_admin", {
      p_tax_ruleset_id: rulesetId,
      p_limit: input.limit,
      p_offset: input.offset,
    }),
    supabase.rpc("get_current_finance_tax_ruleset_source_verification_for_admin", { p_tax_ruleset_id: rulesetId }).maybeSingle(),
  ]);
  if (error) throwForRpcError(error, "load verification history");
  if (currentResult.error) throwForRpcError(currentResult.error, "load current verification");
  const items = ((data ?? []) as VerificationRow[]).map(mapAdminTaxRulesetVerification);
  return {
    items,
    pagination: { limit: input.limit, offset: input.offset, hasMore: items.length === input.limit },
    current: toVerificationSummary(currentResult.data as CurrentVerificationRow | null),
  };
}