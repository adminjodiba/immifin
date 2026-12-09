import "server-only";

import type { TechnicalVerificationBundle } from "./technicalVerificationBundleTypes";

/**
 * Server-only registry of version-controlled, committed Technical Verification
 * Bundle artifacts (ADR-FIN-01-TAX-018A §2).
 *
 * Security boundary:
 * - An administrator cannot fabricate benchmark, regression, or second-pass
 *   verification claims at runtime by constructing arbitrary JSON and
 *   calculating a matching SHA-256.
 * - Server-side preflight and approval MUST resolve `verificationBundleReference`
 *   to an immutable artifact committed into this registry and recompute its
 *   canonical SHA-256 on the server.
 * - Currently empty (`0` committed activation bundles) while migration 035 is
 *   unapplied and `0/51` jurisdictions are runtime-authorized. Future Wave 1 /
 *   Wave 2 / 51-jurisdiction bundles are committed via version-controlled
 *   repository review and statically imported here for Cloudflare Workers &
 *   Node.js parity without arbitrary filesystem reads.
 */
const COMMITTED_TECHNICAL_VERIFICATION_BUNDLES: Readonly<
  Record<string, TechnicalVerificationBundle>
> = Object.freeze({});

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
