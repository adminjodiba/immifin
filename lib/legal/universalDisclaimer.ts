/**
 * IMMIFIN-LEGAL-001 — Universal Disclaimer & Mandatory Session Acknowledgement.
 *
 * Pure, runtime-portable domain contract (safe for Server Components, Client
 * Components, and Cloudflare Workers). Performs zero I/O or DB writes.
 */

export const UNIVERSAL_DISCLAIMER_VERSION = "V1.2" as const;
export const UNIVERSAL_DISCLAIMER_TERMS_PATH = "/terms" as const;
export const UNIVERSAL_DISCLAIMER_TERMS_LAST_UPDATED = "2025-06-22" as const;
export const UNIVERSAL_DISCLAIMER_PATH = "/disclaimer" as const;
export const UNIVERSAL_DISCLAIMER_API_PATH = "/api/legal/disclaimer" as const;
export const UNIVERSAL_DISCLAIMER_BROADCAST_CHANNEL = "immifin-universal-disclaimer-v1" as const;
export const UNIVERSAL_DISCLAIMER_SYNC_STORAGE_KEY = "immifin:universal-disclaimer-sync:v1" as const;

export interface UniversalDisclaimerSection {
  readonly id: string;
  readonly heading: string;
  readonly body: string;
}

export interface UniversalDisclaimerDocument {
  readonly version: string;
  readonly title: string;
  readonly sections: readonly UniversalDisclaimerSection[];
  readonly limitationOfLiability: Readonly<{
    heading: string;
    body: string;
  }>;
  readonly termsAcknowledgement: Readonly<{
    text: string;
    termsPath: string;
    termsLastUpdated: string;
  }>;
}

export interface UniversalDisclaimerAcceptanceRecord {
  readonly id: string;
  readonly profileId: string;
  readonly clerkUserId: string;
  readonly clerkSessionId: string;
  readonly version: string;
  readonly contentSha256: string;
  readonly acceptanceStatus: "ACCEPTED";
  readonly acceptedAtIso: string;
}

export type UniversalDisclaimerGateState =
  | Readonly<{
      status: "ACCEPTED";
      version: string;
      contentSha256: string;
      clerkSessionId: string;
      acceptedAtIso: string;
    }>
  | Readonly<{
      status: "REQUIRED";
      reason: "NOT_ACCEPTED" | "VERSION_OUTDATED" | "CONTENT_HASH_MISMATCH" | "SESSION_MISMATCH";
      canPersistAcceptance: boolean;
      writeFreezeBlocked: boolean;
      requiredVersion: string;
      requiredContentSha256: string;
    }>;

export const UNIVERSAL_DISCLAIMER_DOCUMENT: UniversalDisclaimerDocument = Object.freeze({
  version: UNIVERSAL_DISCLAIMER_VERSION,
  title: "IMMIFIN Platform Disclaimer & Limitation of Liability",
  sections: Object.freeze([
    Object.freeze({
      id: "immigration-disclaimer",
      heading: "Immigration Disclaimer",
      body: "IMMIFIN provides immigration-related information, priority dates, eligibility dates, processing times, visa probabilities and projections for informational and educational purposes only. Information may be inaccurate, incomplete, outdated or subject to change. IMMIFIN does not provide legal or immigration advice. Users must independently verify all information before taking any action.",
    }),
    Object.freeze({
      id: "finance-disclaimer",
      heading: "Finance Disclaimer",
      body: "IMMIFIN provides financial calculations, tax estimates, take-home pay, savings projections and other financial information for informational and educational purposes only. Results may contain inaccuracies, omissions or outdated information and do not constitute financial, tax or investment advice. Users must independently verify all calculations before making financial decisions.",
    }),
    Object.freeze({
      id: "life-disclaimer",
      heading: "Life Disclaimer",
      body: "IMMIFIN may provide life-related information, lifestyle insights, personal development guidance, astrological interpretations, predictions and projections for informational, educational and entertainment purposes only. Such information is interpretive in nature, may be inaccurate or incomplete, and does not guarantee any future event or outcome. IMMIFIN does not provide medical, psychological or other professional advice. Users must exercise independent judgment and seek qualified professional guidance before making significant personal, health or lifestyle decisions.",
    }),
  ]),
  limitationOfLiability: Object.freeze({
    heading: "Limitation of Liability",
    body: "Users are solely responsible for any decisions or actions taken based on information provided by IMMIFIN. To the maximum extent permitted by applicable law, IMMIFIN and its owners, operators, affiliates and service providers shall not be liable for any financial loss, damages, expenses, adverse immigration, personal, health or lifestyle consequences, or other losses arising from reliance upon or use of the platform's information, estimates, calculations or projections.",
  }),
  termsAcknowledgement: Object.freeze({
    text: "By clicking Accept & Continue, you acknowledge that you have read and understood this disclaimer and agree to the IMMIFIN Terms of Use.",
    termsPath: UNIVERSAL_DISCLAIMER_TERMS_PATH,
    termsLastUpdated: UNIVERSAL_DISCLAIMER_TERMS_LAST_UPDATED,
  }),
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

export function serializeCanonicalUniversalDisclaimer(
  doc: UniversalDisclaimerDocument = UNIVERSAL_DISCLAIMER_DOCUMENT,
): string {
  return JSON.stringify(sortCanonicalValue(doc));
}

export async function computeUniversalDisclaimerSha256(
  doc: UniversalDisclaimerDocument = UNIVERSAL_DISCLAIMER_DOCUMENT,
): Promise<string> {
  const bytes = new TextEncoder().encode(serializeCanonicalUniversalDisclaimer(doc));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Pinned canonical SHA-256 of UNIVERSAL_DISCLAIMER_DOCUMENT (`V1.2`).
 * Verified by `universalDisclaimer.test.ts` so any modification to legal copy
 * requires an intentional version and hash update.
 */
export const UNIVERSAL_DISCLAIMER_CANONICAL_SHA256 =
  "333e6ccd14b43e14cbb364e5e1e60a83647dff865f816e34b6bee263dda89509" as const;

export function isUniversalDisclaimerAcceptanceCurrent(
  record: UniversalDisclaimerAcceptanceRecord | null | undefined,
  clerkSessionId: string,
  requiredVersion: string = UNIVERSAL_DISCLAIMER_VERSION,
  requiredContentSha256: string = UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
): boolean {
  if (!record || !clerkSessionId.trim()) return false;
  return (
    record.acceptanceStatus === "ACCEPTED" &&
    record.clerkSessionId === clerkSessionId &&
    record.version === requiredVersion &&
    record.contentSha256 === requiredContentSha256
  );
}

export function resolveUniversalDisclaimerGateState(input: Readonly<{
  clerkSessionId: string;
  acceptance: UniversalDisclaimerAcceptanceRecord | null | undefined;
  writeFreezeActive?: boolean;
  requiredVersion?: string;
  requiredContentSha256?: string;
}>): UniversalDisclaimerGateState {
  const requiredVersion = input.requiredVersion ?? UNIVERSAL_DISCLAIMER_VERSION;
  const requiredContentSha256 = input.requiredContentSha256 ?? UNIVERSAL_DISCLAIMER_CANONICAL_SHA256;

  if (
    isUniversalDisclaimerAcceptanceCurrent(
      input.acceptance,
      input.clerkSessionId,
      requiredVersion,
      requiredContentSha256,
    )
  ) {
    return {
      status: "ACCEPTED",
      version: requiredVersion,
      contentSha256: requiredContentSha256,
      clerkSessionId: input.clerkSessionId,
      acceptedAtIso: input.acceptance!.acceptedAtIso,
    };
  }

  const reason = !input.acceptance
    ? "NOT_ACCEPTED"
    : input.acceptance.clerkSessionId !== input.clerkSessionId
      ? "SESSION_MISMATCH"
      : input.acceptance.version !== requiredVersion
        ? "VERSION_OUTDATED"
        : "CONTENT_HASH_MISMATCH";

  const writeFreezeBlocked = Boolean(input.writeFreezeActive);

  return {
    status: "REQUIRED",
    reason,
    canPersistAcceptance: !writeFreezeBlocked,
    writeFreezeBlocked,
    requiredVersion,
    requiredContentSha256,
  };
}

/**
 * Sanitizes post-acknowledgement redirect targets to prevent open redirects
 * and redirect loops back into auth or disclaimer routes.
 */
export function sanitizeDisclaimerNextPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/auth/start";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/auth/start";
  }
  const pathname = trimmed.split("?")[0]?.split("#")[0] ?? trimmed;
  if (
    pathname === UNIVERSAL_DISCLAIMER_PATH ||
    pathname.startsWith(`${UNIVERSAL_DISCLAIMER_PATH}/`) ||
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/signup" ||
    pathname.startsWith("/signup/")
  ) {
    return "/auth/start";
  }
  return trimmed;
}

export function buildDisclaimerRedirectHref(nextPath?: string | null): string {
  const safeNext = sanitizeDisclaimerNextPath(nextPath);
  if (safeNext === "/auth/start") {
    return UNIVERSAL_DISCLAIMER_PATH;
  }
  return `${UNIVERSAL_DISCLAIMER_PATH}?next=${encodeURIComponent(safeNext)}`;
}
