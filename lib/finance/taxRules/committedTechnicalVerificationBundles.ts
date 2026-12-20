import "server-only";

import wave1Bundle2026V4 from "@/scripts/research/artifacts/technical-verification-bundles/2026/wave1-no-income-tax-2026.4-technical-verification-bundle.json";
import releaseBundle2026V5 from "@/scripts/research/artifacts/technical-verification-bundles/2026/release-2026.5-45-jurisdictions-technical-verification-bundle.json";
import releaseBundle2026V6 from "@/scripts/research/artifacts/technical-verification-bundles/2026/release-2026.6-45-jurisdictions-technical-verification-bundle.json";
import type { TechnicalVerificationBundle } from "./technicalVerificationBundleTypes";

export const WAVE1_2026_V4_BUNDLE_REFERENCE =
  "scripts/research/artifacts/technical-verification-bundles/2026/wave1-no-income-tax-2026.4-technical-verification-bundle.json" as const;

export const RELEASE_2026_V5_BUNDLE_REFERENCE =
  "scripts/research/artifacts/technical-verification-bundles/2026/release-2026.5-45-jurisdictions-technical-verification-bundle.json" as const;

export const RELEASE_2026_V6_BUNDLE_REFERENCE =
  "scripts/research/artifacts/technical-verification-bundles/2026/release-2026.6-45-jurisdictions-technical-verification-bundle.json" as const;

/**
 * Server-only registry of version-controlled, committed Technical Verification
 * Bundle artifacts (ADR-FIN-01-TAX-018A §2; FIN-01-TAX-018B.3E.1).
 *
 * Security boundary:
 * - An administrator cannot fabricate benchmark, regression, or second-pass
 *   verification claims at runtime by constructing arbitrary JSON and
 *   calculating a matching SHA-256.
 * - Server-side preflight and approval MUST resolve `verificationBundleReference`
 *   to an immutable artifact committed into this registry and recompute its
 *   canonical SHA-256 on the server.
 * - Registered bundles remain inactive until explicitly imported, approved via
 *   `requireAdmin()`, and published through governed DEV/PROD release gates.
 */
const COMMITTED_TECHNICAL_VERIFICATION_BUNDLES: Readonly<
  Record<string, TechnicalVerificationBundle>
> = Object.freeze({
  [WAVE1_2026_V4_BUNDLE_REFERENCE]:
    wave1Bundle2026V4 as unknown as TechnicalVerificationBundle,
  [RELEASE_2026_V5_BUNDLE_REFERENCE]:
    releaseBundle2026V5 as unknown as TechnicalVerificationBundle,
  [RELEASE_2026_V6_BUNDLE_REFERENCE]:
    releaseBundle2026V6 as unknown as TechnicalVerificationBundle,
});

export function getCommittedTechnicalVerificationBundle(
  reference: string,
): TechnicalVerificationBundle | null {
  const normalized = reference.trim();
  if (!normalized || !Object.prototype.hasOwnProperty.call(COMMITTED_TECHNICAL_VERIFICATION_BUNDLES, normalized)) {
    return null;
  }
  return COMMITTED_TECHNICAL_VERIFICATION_BUNDLES[normalized] ?? null;
}

export function listCommittedTechnicalVerificationBundleReferences(): readonly string[] {
  return Object.keys(COMMITTED_TECHNICAL_VERIFICATION_BUNDLES);
}
