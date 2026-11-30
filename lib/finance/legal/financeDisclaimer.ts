/**
 * FIN-01-LEGAL-001 — Version-Controlled Finance Disclaimer & Terms of Use Contract.
 *
 * Pure, runtime-portable domain module (safe for Next.js Server Components,
 * Client Components, and Cloudflare Workers). Performs zero I/O or DB writes.
 *
 * Legal wording is Draft v1.0.0 pending Founder/legal final sign-off before
 * production UI wiring and Supabase persistence activation.
 */

export const FINANCE_DISCLAIMER_VERSION = "finance-disclaimer-v1.0.0" as const;
export const FINANCE_DISCLAIMER_EFFECTIVE_DATE = "2026-11-30" as const;
export const FINANCE_DISCLAIMER_TERMS_PATH = "/terms" as const;
export const FINANCE_DISCLAIMER_STORAGE_KEY = "immifin:finance-disclaimer-acceptance:v1" as const;

export interface FinanceDisclaimerClause {
  readonly id: string;
  readonly heading: string;
  readonly body: string;
}

export interface FinanceDisclaimerDocument {
  readonly version: string;
  readonly effectiveDate: string;
  readonly status: "DRAFT_PENDING_FOUNDER_LEGAL_APPROVAL" | "APPROVED";
  readonly title: string;
  readonly summary: string;
  readonly termsPath: string;
  readonly clauses: readonly FinanceDisclaimerClause[];
}

export interface FinanceDisclaimerAcceptanceRecord {
  readonly version: string;
  readonly contentSha256: string;
  readonly acceptedAtIso: string;
}

export type FinanceSurfaceKind = "public_calculator" | "authenticated_finance";

export type FinanceDisclaimerGateState =
  | Readonly<{ status: "ACCEPTED"; version: string; contentSha256: string }>
  | Readonly<{
      status: "REQUIRED";
      surface: FinanceSurfaceKind;
      reason: "NOT_ACCEPTED" | "VERSION_OUTDATED" | "CONTENT_HASH_MISMATCH";
      canPersistAcceptance: boolean;
      writeFreezeBlocked: boolean;
      requiredVersion: string;
      requiredContentSha256: string;
    }>;

export const FINANCE_DISCLAIMER_DOCUMENT: FinanceDisclaimerDocument = Object.freeze({
  version: FINANCE_DISCLAIMER_VERSION,
  effectiveDate: FINANCE_DISCLAIMER_EFFECTIVE_DATE,
  status: "DRAFT_PENDING_FOUNDER_LEGAL_APPROVAL",
  title: "IMMIFIN Finance Disclaimer & Terms of Use",
  summary:
    "Please review and accept these Finance estimation disclosures and IMMIFIN's Terms of Use before using IMMIFIN Finance calculators.",
  termsPath: FINANCE_DISCLAIMER_TERMS_PATH,
  clauses: Object.freeze([
    Object.freeze({
      id: "educational-estimates-only",
      heading: "Informational & Educational Estimates Only",
      body: "IMMIFIN Finance calculators provide automated estimates for informational and educational planning purposes only. They do not constitute tax, legal, accounting, payroll, or financial advice and do not create a CPA, attorney, or fiduciary relationship.",
    }),
    Object.freeze({
      id: "annual-liability-vs-withholding",
      heading: "Estimated Annual Tax Liability vs. Paycheck Withholding",
      body: "Results model simplified annual tax estimates under stated household assumptions (such as full-year resident W-2 employment) and do not represent employer payroll withholding calculations, exact paycheck amounts, or tax-return preparation.",
    }),
    Object.freeze({
      id: "partial-coverage-never-zero",
      heading: "Partial Estimates & Unavailable Tax Components",
      body: "Where a state income tax, local or municipal tax, credit, phaseout, or employee payroll program is outside supported scope or unavailable, IMMIFIN labels it as unavailable and never substitutes zero. Partial totals exclude unavailable components.",
    }),
    Object.freeze({
      id: "independent-verification",
      heading: "Independent Verification & Terms of Use",
      body: "Tax laws, thresholds, and agency guidance change. You are solely responsible for verifying results against official IRS and state revenue publications or a qualified professional. By continuing, you also agree to the IMMIFIN Terms of Use (/terms).",
    }),
  ]),
});

function sortCanonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortCanonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortCanonicalValue(item)]),
    );
  }
  return value;
}

export function serializeCanonicalFinanceDisclaimer(
  doc: FinanceDisclaimerDocument = FINANCE_DISCLAIMER_DOCUMENT,
): string {
  return JSON.stringify(sortCanonicalValue(doc));
}

export async function computeFinanceDisclaimerSha256(
  doc: FinanceDisclaimerDocument = FINANCE_DISCLAIMER_DOCUMENT,
): Promise<string> {
  const bytes = new TextEncoder().encode(serializeCanonicalFinanceDisclaimer(doc));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Pinned canonical SHA-256 of FINANCE_DISCLAIMER_DOCUMENT (`finance-disclaimer-v1.0.0`).
 * Verified by `financeDisclaimer.test.ts` so any modification to legal copy requires
 * intentional version/hash review.
 */
export const FINANCE_DISCLAIMER_CANONICAL_SHA256 =
  "bd935dae42c5623f6027b16db4b89aa11c235ed80dae52046c1b46a3ddb0190d" as const;

export function isFinanceDisclaimerAcceptanceCurrent(
  record: FinanceDisclaimerAcceptanceRecord | null | undefined,
  requiredVersion: string = FINANCE_DISCLAIMER_VERSION,
  requiredContentSha256: string = FINANCE_DISCLAIMER_CANONICAL_SHA256,
): boolean {
  if (!record) return false;
  return record.version === requiredVersion && record.contentSha256 === requiredContentSha256;
}

export function resolveFinanceDisclaimerGateState(input: Readonly<{
  surface: FinanceSurfaceKind;
  acceptance: FinanceDisclaimerAcceptanceRecord | null | undefined;
  writeFreezeActive?: boolean;
  requiredVersion?: string;
  requiredContentSha256?: string;
}>): FinanceDisclaimerGateState {
  const requiredVersion = input.requiredVersion ?? FINANCE_DISCLAIMER_VERSION;
  const requiredContentSha256 = input.requiredContentSha256 ?? FINANCE_DISCLAIMER_CANONICAL_SHA256;

  if (isFinanceDisclaimerAcceptanceCurrent(input.acceptance, requiredVersion, requiredContentSha256)) {
    return {
      status: "ACCEPTED",
      version: requiredVersion,
      contentSha256: requiredContentSha256,
    };
  }

  const reason = !input.acceptance
    ? "NOT_ACCEPTED"
    : input.acceptance.version !== requiredVersion
      ? "VERSION_OUTDATED"
      : "CONTENT_HASH_MISMATCH";

  // Public calculator uses client localStorage (no DB write). Authenticated Finance
  // persists server-authoritative acceptance to Supabase and must fail safe during write-freeze.
  const writeFreezeBlocked = input.surface === "authenticated_finance" && Boolean(input.writeFreezeActive);

  return {
    status: "REQUIRED",
    surface: input.surface,
    reason,
    canPersistAcceptance: !writeFreezeBlocked,
    writeFreezeBlocked,
    requiredVersion,
    requiredContentSha256,
  };
}
