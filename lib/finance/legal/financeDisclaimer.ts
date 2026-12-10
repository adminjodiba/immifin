/**
 * FIN-01-LEGAL-001 — Version-Controlled Finance Disclaimer & Terms of Use Contract.
 *
 * Pure, runtime-portable domain module (safe for Next.js Server Components,
 * Client Components, and Cloudflare Workers). Performs zero I/O or DB writes.
 *
 * Founder Decision (2026-12-01):
 * - Revised four-clause wording (`finance-disclaimer-v1.0.0`) and canonical SHA-256
 *   (`df7388c5ea0f5a483764efa234fa3f11f31ddd688404fbbebb7a2d37eff79e96`) are
 *   approved for DEV implementation (`FINANCE_DISCLAIMER_RELEASE_GATE === "APPROVED_FOR_DEV_IMPLEMENTATION"`).
 * - Public production release remains separately gated.
 */

export const FINANCE_DISCLAIMER_VERSION = "finance-disclaimer-v1.0.0" as const;
export const FINANCE_DISCLAIMER_EFFECTIVE_DATE = "2026-11-30" as const;
export const FINANCE_DISCLAIMER_TERMS_PATH = "/terms" as const;
export const FINANCE_DISCLAIMER_STORAGE_KEY = "immifin:finance-disclaimer-acceptance:v1" as const;

export type FinanceDisclaimerReleaseGate =
  | "DRAFT_INACTIVE"
  | "APPROVED_FOR_DEV_IMPLEMENTATION"
  | "APPROVED_FOR_PUBLIC_PRODUCTION"
  | "RETIRED_SUPERSEDED_BY_UNIVERSAL_DISCLAIMER";

/**
 * Governance gate: IMMIFIN-LEGAL-002 retired the separate Finance disclaimer
 * modal in favor of the Universal Disclaimer (V1.2, including Terms of Use
 * consent) and permanent passive Finance disclosures on `/finance`.
 * Preserves `FINANCE_DISCLAIMER_DOCUMENT` and `FINANCE_DISCLAIMER_CANONICAL_SHA256`
 * untouched for historical `finance_legal_acceptances` audit verification.
 */
export const FINANCE_DISCLAIMER_RELEASE_GATE: FinanceDisclaimerReleaseGate =
  "RETIRED_SUPERSEDED_BY_UNIVERSAL_DISCLAIMER";

export const FINANCE_DISCLAIMER_COVERED_CALCULATORS = Object.freeze([
  "Take-Home Pay & Savings Calculator",
  "State & Local Tax Calculator",
  "Salary & Location Comparison",
  "Home Affordability Calculator",
  "Mortgage Calculator",
  "Rent vs. Buy Calculator",
  "Cost of Living Comparison",
  "Savings Goal Calculator",
  "Net Worth Tracker",
] as const);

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
  readonly coveredCalculators: readonly string[];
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
    "Please review and accept these Finance disclosures and IMMIFIN's Terms of Use before using any IMMIFIN Finance calculator or planning tool.",
  termsPath: FINANCE_DISCLAIMER_TERMS_PATH,
  coveredCalculators: FINANCE_DISCLAIMER_COVERED_CALCULATORS,
  clauses: Object.freeze([
    Object.freeze({
      id: "informational-estimates-only",
      heading: "Informational & Educational Planning Only — Scope Across All Nine Finance Tools",
      body: "IMMIFIN Finance tools—including the Take-Home Pay & Savings Calculator, State & Local Tax Calculator, Salary & Location Comparison, Home Affordability Calculator, Mortgage Calculator, Rent vs. Buy Calculator, Cost of Living Comparison, Savings Goal Calculator, and Net Worth Tracker—provide automated, simplified estimates for general informational and educational planning only. They do not constitute tax, legal, accounting, payroll, mortgage, lending, real-estate, investment, or financial advice, and do not create a CPA, attorney, advisor, broker, or fiduciary relationship.",
    }),
    Object.freeze({
      id: "inaccuracies-omissions-outdated-no-guarantee",
      heading: "Estimation Inaccuracies, Omissions, Outdated Information & No Guarantee",
      body: "All outputs rely on simplified models, user-supplied assumptions, and reference tax, housing, cost-of-living, or financial data that may contain estimation inaccuracies, material omissions, or outdated information as statutes, tax rules, interest rates, local ordinances, and market conditions change. IMMIFIN makes no representation, warranty, or guarantee of accuracy, completeness, currency, reliability, or suitability for your individual circumstances or any particular purpose.",
    }),
    Object.freeze({
      id: "tax-liability-withholding-and-partial-coverage",
      heading: "Estimated Annual Tax Liability vs. Withholding & Partial Coverage",
      body: "Tax-related results model simplified annual tax estimates under stated household assumptions (such as full-year resident W-2 employment) and do not represent employer payroll withholding calculations, exact paycheck amounts, or tax-return preparation. Wherever a state income tax, local or municipal tax, credit, deduction, phaseout, or employee payroll program is outside supported scope or unavailable, IMMIFIN marks it as unavailable, never substitutes zero, and excludes it from partial totals.",
    }),
    Object.freeze({
      id: "broader-financial-decisions-and-verification",
      heading: "Broader Financial Decisions, Independent Verification & Terms of Use",
      body: "Do not rely solely on IMMIFIN Finance estimates when making broader financial decisions—including job or relocation offers, tax planning or filing, home purchases, mortgage or refinancing commitments, rent-versus-buy choices, household budgeting, savings plans, or net-worth management. You remain solely responsible for independently verifying all figures with official government authorities, lenders, or qualified tax, legal, and financial professionals. By continuing, you also agree to the IMMIFIN Terms of Use (/terms).",
    }),
  ]),
});

export const FINANCE_PASSIVE_DISCLOSURES = Object.freeze({
  heading: "Important Finance Disclosures & Terms of Use",
  termsPath: FINANCE_DISCLAIMER_TERMS_PATH,
  clauses: Object.freeze([
    FINANCE_DISCLAIMER_DOCUMENT.clauses[0],
    FINANCE_DISCLAIMER_DOCUMENT.clauses[1],
    FINANCE_DISCLAIMER_DOCUMENT.clauses[2],
    Object.freeze({
      id: FINANCE_DISCLAIMER_DOCUMENT.clauses[3].id,
      heading: FINANCE_DISCLAIMER_DOCUMENT.clauses[3].heading,
      body: FINANCE_DISCLAIMER_DOCUMENT.clauses[3].body.replace(
        "By continuing, you also agree to the IMMIFIN Terms of Use (/terms).",
        "Use of IMMIFIN Finance tools is subject to the IMMIFIN Terms of Use.",
      ),
    }),
  ]),
});

/**
 * Runtime activation guard: returns `true` when the Founder release gate is
 * approved for DEV implementation or public production release. Preserves
 * `FINANCE_DISCLAIMER_DOCUMENT` unchanged so the canonical SHA-256 hash remains
 * identical to the Founder-approved digest (`df7388c5...`).
 */
export function isFinanceDisclaimerActive(
  releaseGate: FinanceDisclaimerReleaseGate = FINANCE_DISCLAIMER_RELEASE_GATE,
): boolean {
  return (
    releaseGate === "APPROVED_FOR_DEV_IMPLEMENTATION" ||
    releaseGate === "APPROVED_FOR_PUBLIC_PRODUCTION"
  );
}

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
  "df7388c5ea0f5a483764efa234fa3f11f31ddd688404fbbebb7a2d37eff79e96" as const;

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
