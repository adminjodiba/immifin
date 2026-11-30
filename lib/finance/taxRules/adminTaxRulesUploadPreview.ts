import "server-only";

import { createHash } from "node:crypto";
import { FILING_STATUSES } from "@/lib/finance/takeHomePay/types";
import { getAdminTaxRuleset, listAdminTaxRulesets } from "./adminTaxRules";
import { hashCanonicalTaxRuleset } from "./canonical";
import type {
  AdminTaxRulesUploadComparison,
  AdminTaxRulesUploadPreview,
  AdminTaxRulesUploadPreviewError,
} from "./adminTaxRulesTypes";
import type { CanonicalTaxRuleset } from "./types";
import { validateCanonicalTaxRuleset } from "./validate";

export const ADMIN_TAX_RULES_UPLOAD_MAX_BYTES = 1024 * 1024;
export const ADMIN_TAX_RULES_UPLOAD_FIELD = "file";

export class AdminTaxRulesUploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: "INVALID_UPLOAD" | "UPLOAD_TOO_LARGE",
  ) {
    super(message);
    this.name = "AdminTaxRulesUploadError";
  }
}

export function isAdminTaxRulesUploadError(error: unknown): error is AdminTaxRulesUploadError {
  return error instanceof AdminTaxRulesUploadError;
}

export function hashUploadedTaxRulesetFile(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function cleanFilename(value: string): string {
  const filename = value.replace(/[\\/]/g, "").trim();
  return filename.slice(0, 180) || "tax-ruleset.json";
}

function isJsonFile(file: File): boolean {
  return file.name.toLowerCase().endsWith(".json") && (!file.type || file.type === "application/json" || file.type === "text/json");
}

function unavailableComparison(message: string): AdminTaxRulesUploadComparison {
  return {
    available: false,
    message,
    priorRuleset: null,
    standardDeductionChanges: [],
    bracketChanges: [],
    payrollParameterChanges: [],
    stateCoverage: { added: [], removed: [], sourceReferencesChanged: false },
  };
}

function compareRulesets(candidate: CanonicalTaxRuleset, prior: CanonicalTaxRuleset, priorMetadata: { id: string; taxYear: number; version: string; status: string }): AdminTaxRulesUploadComparison {
  const standardDeductionChanges = FILING_STATUSES.flatMap((filingStatus) => {
    const priorCents = prior.federalIncomeTax.standardDeductionByStatus[filingStatus];
    const candidateCents = candidate.federalIncomeTax.standardDeductionByStatus[filingStatus];
    return priorCents === candidateCents ? [] : [{ filingStatus, priorCents, candidateCents }];
  });
  const bracketChanges = FILING_STATUSES.filter((filingStatus) =>
    JSON.stringify(prior.federalIncomeTax.bracketsByStatus[filingStatus]) !== JSON.stringify(candidate.federalIncomeTax.bracketsByStatus[filingStatus]),
  );
  const payrollParameterChanges = ([
    ["Social Security rate (basis points)", prior.payrollTax.socialSecurityRateBasisPoints, candidate.payrollTax.socialSecurityRateBasisPoints],
    ["Social Security wage base (cents)", prior.payrollTax.socialSecurityWageBaseCents, candidate.payrollTax.socialSecurityWageBaseCents],
    ["Medicare rate (basis points)", prior.payrollTax.medicareRateBasisPoints, candidate.payrollTax.medicareRateBasisPoints],
    ["Additional Medicare rate (basis points)", prior.payrollTax.additionalMedicareRateBasisPoints, candidate.payrollTax.additionalMedicareRateBasisPoints],
  ] as const).flatMap(([parameter, priorValue, candidateValue]) => priorValue === candidateValue ? [] : [{ parameter, priorValue, candidateValue }]);
  const priorStates = new Set(prior.supportedStateWageTaxTreatments.map((item) => item.stateCode));
  const candidateStates = new Set(candidate.supportedStateWageTaxTreatments.map((item) => item.stateCode));

  return {
    available: true,
    message: null,
    priorRuleset: priorMetadata,
    standardDeductionChanges,
    bracketChanges,
    payrollParameterChanges,
    stateCoverage: {
      added: [...candidateStates].filter((stateCode) => !priorStates.has(stateCode)).sort(),
      removed: [...priorStates].filter((stateCode) => !candidateStates.has(stateCode)).sort(),
      sourceReferencesChanged: JSON.stringify(candidate.sources) !== JSON.stringify(prior.sources),
    },
  };
}

async function loadComparison(candidate: CanonicalTaxRuleset): Promise<AdminTaxRulesUploadComparison> {
  try {
    const { items } = await listAdminTaxRulesets({
      rulesetKey: candidate.rulesetKey,
      taxYear: undefined,
      status: "published",
      limit: 100,
      offset: 0,
    });
    const priorMetadata = items
      .filter((item) => item.taxYear < candidate.taxYear)
      .sort((left, right) => right.taxYear - left.taxYear)[0];
    if (!priorMetadata) return unavailableComparison("No earlier published ruleset is available for comparison.");
    const priorDetail = await getAdminTaxRuleset(priorMetadata.id);
    if (!priorDetail) return unavailableComparison("The earlier published ruleset could not be loaded for comparison.");
    const validation = validateCanonicalTaxRuleset(priorDetail.canonicalPayload);
    if (!validation.ok) return unavailableComparison("The earlier published ruleset is not structurally valid for comparison.");
    return compareRulesets(candidate, validation.value, priorMetadata);
  } catch {
    return unavailableComparison("Comparison is unavailable until the Admin tax-rules read contract is deployed and an earlier published ruleset is available.");
  }
}

export async function previewTaxRulesetJson(input: { filename: string; bytes: Uint8Array; includeComparison?: boolean }): Promise<AdminTaxRulesUploadPreview> {
  const filename = cleanFilename(input.filename);
  if (input.bytes.byteLength === 0) {
    throw new AdminTaxRulesUploadError("The uploaded JSON file is empty.", 400, "INVALID_UPLOAD");
  }
  if (input.bytes.byteLength > ADMIN_TAX_RULES_UPLOAD_MAX_BYTES) {
    throw new AdminTaxRulesUploadError("The uploaded JSON file exceeds the 1 MiB limit.", 413, "UPLOAD_TOO_LARGE");
  }
  const uploadedSourceSha256 = hashUploadedTaxRulesetFile(input.bytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input.bytes));
  } catch {
    return {
      valid: false,
      filename,
      sourceSha256: uploadedSourceSha256,
      canonicalSha256: null,
      errors: [{ path: "$", message: "File must contain valid UTF-8 JSON." }],
      ruleset: null,
      comparison: null,
      officialSourceVerification: { status: "not_verified", message: "Structural validation does not verify official sources." },
    };
  }
  const validation = validateCanonicalTaxRuleset(parsed);
  if (!validation.ok) {
    return {
      valid: false,
      filename,
      sourceSha256: uploadedSourceSha256,
      canonicalSha256: null,
      errors: validation.errors,
      ruleset: null,
      comparison: null,
      officialSourceVerification: { status: "not_verified", message: "Structural validation does not verify official sources." },
    };
  }
  return {
    valid: true,
    filename,
    sourceSha256: uploadedSourceSha256,
    canonicalSha256: hashCanonicalTaxRuleset(validation.value),
    errors: [],
    ruleset: validation.value,
    comparison: input.includeComparison === false
      ? unavailableComparison("Comparison was not requested.")
      : await loadComparison(validation.value),
    officialSourceVerification: { status: "not_verified", message: "Structurally valid. Official-source verification has not been recorded or passed." },
  };
}

export async function previewAdminTaxRulesUpload(request: Request): Promise<AdminTaxRulesUploadPreview> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > ADMIN_TAX_RULES_UPLOAD_MAX_BYTES + 32 * 1024) {
    throw new AdminTaxRulesUploadError("The upload request exceeds the allowed size.", 413, "UPLOAD_TOO_LARGE");
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw new AdminTaxRulesUploadError("Request body must be multipart form data.", 400, "INVALID_UPLOAD");
  }
  const files = formData.getAll(ADMIN_TAX_RULES_UPLOAD_FIELD);
  if (files.length !== 1 || !(files[0] instanceof File)) {
    throw new AdminTaxRulesUploadError("Upload exactly one JSON file.", 400, "INVALID_UPLOAD");
  }
  const file = files[0];
  if (!isJsonFile(file)) {
    throw new AdminTaxRulesUploadError("Upload a single .json file with a JSON content type.", 415, "INVALID_UPLOAD");
  }
  if (file.size > ADMIN_TAX_RULES_UPLOAD_MAX_BYTES) {
    throw new AdminTaxRulesUploadError("The uploaded JSON file exceeds the 1 MiB limit.", 413, "UPLOAD_TOO_LARGE");
  }
  return previewTaxRulesetJson({ filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
}

export function formatUploadPreviewErrors(errors: readonly AdminTaxRulesUploadPreviewError[]): readonly AdminTaxRulesUploadPreviewError[] {
  return errors;
}