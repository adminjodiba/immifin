import "server-only";

import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { hashCanonicalTaxRuleset } from "./canonical";
import {
  ADMIN_TAX_RULES_UPLOAD_MAX_BYTES,
  AdminTaxRulesUploadError,
  hashUploadedTaxRulesetFile,
} from "./adminTaxRulesUploadPreview";
import type { CanonicalTaxRuleset } from "./types";
import { validateCanonicalTaxRuleset } from "./validate";

export const ADMIN_TAX_RULES_IMPORT_FILE_FIELD = "file";
export const ADMIN_TAX_RULES_IMPORT_HASH_FIELD = "approvedCanonicalSha256";

export class AdminTaxRulesCandidateImportError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code:
      | "INVALID_IMPORT_REQUEST"
      | "IMPORT_PREVIEW_STALE"
      | "IMPORT_DUPLICATE"
      | "IMPORT_RPC_NOT_DEPLOYED"
      | "IMPORT_FAILED",
  ) {
    super(message);
    this.name = "AdminTaxRulesCandidateImportError";
  }
}

export function isAdminTaxRulesCandidateImportError(error: unknown): error is AdminTaxRulesCandidateImportError {
  return error instanceof AdminTaxRulesCandidateImportError;
}

type ImportRpcRow = {
  id: string;
  status: string;
  ruleset_key: string;
  canonical_ruleset_id: string;
  tax_year: number;
  version: string;
  canonical_sha256: string;
  source_sha256: string;
};

type RpcError = { code?: string | null; message?: string | null; details?: string | null };

function cleanFilename(value: string): string {
  const filename = value.replace(/[\\/]/g, "").trim();
  return filename.slice(0, 180) || "tax-ruleset.json";
}

function isJsonFile(file: File): boolean {
  return file.name.toLowerCase().endsWith(".json") && (!file.type || file.type === "application/json" || file.type === "text/json");
}

function isSha256(value: string): boolean {
  return /^[a-f0-9]{64}$/.test(value);
}

function isMissingImportRpc(error: RpcError): boolean {
  const text = `${error.code ?? ""} ${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return error.code === "PGRST202" ||
    (text.includes("could not find the function") && text.includes("import_finance_tax_ruleset")) ||
    (text.includes("function") && text.includes("does not exist") && text.includes("import_finance_tax_ruleset"));
}

export function mapCandidateImportRpcError(error: RpcError): never {
  if (error.code === "23505" || `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase().includes("finance_tax_rulesets_identity_version_unique")) {
    throw new AdminTaxRulesCandidateImportError(
      "A ruleset with this ruleset key, tax year, and version already exists. Immutable candidates cannot be overwritten.",
      409,
      "IMPORT_DUPLICATE",
    );
  }
  if (isMissingImportRpc(error)) {
    throw new AdminTaxRulesCandidateImportError(
      "Database import contract not deployed. Apply the approved migration 025 contract to DEV before importing candidates.",
      503,
      "IMPORT_RPC_NOT_DEPLOYED",
    );
  }
  throw new AdminTaxRulesCandidateImportError("Unable to import the tax-rules candidate.", 500, "IMPORT_FAILED");
}

export function prepareCandidateImport(input: {
  filename: string;
  bytes: Uint8Array;
  approvedCanonicalSha256: string;
}): {
  ruleset: CanonicalTaxRuleset;
  sourceFilename: string;
  sourceSha256: string;
  canonicalSha256: string;
  validationReport: Record<string, unknown>;
} {
  if (input.bytes.byteLength === 0) {
    throw new AdminTaxRulesCandidateImportError("The uploaded JSON file is empty.", 400, "INVALID_IMPORT_REQUEST");
  }
  if (input.bytes.byteLength > ADMIN_TAX_RULES_UPLOAD_MAX_BYTES) {
    throw new AdminTaxRulesCandidateImportError("The uploaded JSON file exceeds the 1 MiB limit.", 413, "INVALID_IMPORT_REQUEST");
  }
  const approvedHash = input.approvedCanonicalSha256.trim().toLowerCase();
  if (!isSha256(approvedHash)) {
    throw new AdminTaxRulesCandidateImportError("A valid approved preview hash is required for import.", 400, "INVALID_IMPORT_REQUEST");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input.bytes));
  } catch {
    throw new AdminTaxRulesCandidateImportError("The uploaded JSON file is no longer valid UTF-8 JSON. Re-upload and preview it before importing.", 409, "IMPORT_PREVIEW_STALE");
  }
  const validation = validateCanonicalTaxRuleset(parsed);
  if (!validation.ok) {
    throw new AdminTaxRulesCandidateImportError("The uploaded packet no longer passes structural validation. Re-upload and preview it before importing.", 409, "IMPORT_PREVIEW_STALE");
  }
  const canonicalSha256 = hashCanonicalTaxRuleset(validation.value);
  if (canonicalSha256 !== approvedHash) {
    throw new AdminTaxRulesCandidateImportError("The uploaded packet does not match the approved preview. Re-upload and validate the unchanged file before importing.", 409, "IMPORT_PREVIEW_STALE");
  }
  const sourceSha256 = hashUploadedTaxRulesetFile(input.bytes);
  return {
    ruleset: validation.value,
    sourceFilename: cleanFilename(input.filename),
    sourceSha256,
    canonicalSha256,
    validationReport: {
      structuralValidation: {
        status: "passed",
        validator: "validateCanonicalTaxRuleset",
        canonicalSha256,
      },
    },
  };
}

export async function importAdminTaxRulesCandidate(input: {
  filename: string;
  bytes: Uint8Array;
  approvedCanonicalSha256: string;
  importedByClerkUserId: string;
}): Promise<{
  candidateId: string;
  status: "imported";
  rulesetKey: string;
  canonicalRulesetId: string;
  taxYear: number;
  version: string;
  canonicalSha256: string;
  sourceSha256: string;
}> {
  const prepared = prepareCandidateImport(input);
  const { data, error } = await getSupabaseAdminClient()
    .rpc("import_finance_tax_ruleset", {
      p_ruleset_key: prepared.ruleset.rulesetKey,
      p_canonical_ruleset_id: prepared.ruleset.id,
      p_tax_year: prepared.ruleset.taxYear,
      p_version: prepared.ruleset.version,
      p_schema_version: prepared.ruleset.schemaVersion,
      p_canonical_payload: prepared.ruleset,
      p_canonical_sha256: prepared.canonicalSha256,
      p_source_references: prepared.ruleset.sources,
      p_source_filename: prepared.sourceFilename,
      p_source_sha256: prepared.sourceSha256,
      p_validation_report: prepared.validationReport,
      p_imported_by_clerk_user_id: input.importedByClerkUserId,
    })
    .single();
  if (error) mapCandidateImportRpcError(error);
  const row = data as ImportRpcRow;
  if (!row || row.status !== "imported") {
    throw new AdminTaxRulesCandidateImportError("The database did not return an imported candidate.", 500, "IMPORT_FAILED");
  }
  return {
    candidateId: row.id,
    status: "imported",
    rulesetKey: row.ruleset_key,
    canonicalRulesetId: row.canonical_ruleset_id,
    taxYear: row.tax_year,
    version: row.version,
    canonicalSha256: row.canonical_sha256,
    sourceSha256: row.source_sha256,
  };
}

export async function importAdminTaxRulesCandidateUpload(request: Request, importedByClerkUserId: string) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > ADMIN_TAX_RULES_UPLOAD_MAX_BYTES + 32 * 1024) {
    throw new AdminTaxRulesCandidateImportError("The import request exceeds the allowed size.", 413, "INVALID_IMPORT_REQUEST");
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw new AdminTaxRulesCandidateImportError("Request body must be multipart form data.", 400, "INVALID_IMPORT_REQUEST");
  }
  const files = formData.getAll(ADMIN_TAX_RULES_IMPORT_FILE_FIELD);
  if (files.length !== 1 || !(files[0] instanceof File)) {
    throw new AdminTaxRulesCandidateImportError("Import exactly one JSON file.", 400, "INVALID_IMPORT_REQUEST");
  }
  const file = files[0];
  if (!isJsonFile(file)) {
    throw new AdminTaxRulesCandidateImportError("Import requires a single .json file with a JSON content type.", 415, "INVALID_IMPORT_REQUEST");
  }
  return importAdminTaxRulesCandidate({
    filename: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
    approvedCanonicalSha256: String(formData.get(ADMIN_TAX_RULES_IMPORT_HASH_FIELD) ?? ""),
    importedByClerkUserId,
  });
}