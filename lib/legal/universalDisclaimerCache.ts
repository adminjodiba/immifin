import "server-only";

import {
  UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
  UNIVERSAL_DISCLAIMER_VERSION,
  type UniversalDisclaimerAcceptanceRecord,
} from "@/lib/legal/universalDisclaimer";

/**
 * IMMIFIN-LEGAL-001E — Bounded in-memory server caches for immutable session
 * acceptances and active profile IDs.
 *
 * Security invariants:
 * - `public.legal_session_acceptances` is append-only and immutable (migration 034).
 *   An accepted `(clerkUserId, clerkSessionId, version, contentSha256)` record can
 *   never be modified or un-accepted in the database.
 * - New login sessions always have a brand-new `clerkSessionId` -> guaranteed cache miss.
 * - Disclaimer version or content-hash changes -> guaranteed cache miss.
 * - Failed persistence or decline never populates the cache; decline explicitly invalidates.
 * - Logged-out/revoked sessions are rejected by Clerk `auth()` before cache lookup.
 */

const MAX_CACHE_ENTRIES = 500;
const ACCEPTANCE_TTL_MS = 5 * 60 * 1000;
const ACTIVE_PROFILE_TTL_MS = 60 * 1000;

type CacheEntry<T> = Readonly<{
  value: T;
  expiresAtMs: number;
}>;

type UniversalDisclaimerGlobalCaches = {
  acceptanceCache: Map<string, CacheEntry<UniversalDisclaimerAcceptanceRecord>>;
  activeProfileIdCache: Map<string, CacheEntry<string>>;
};

const globalStore = globalThis as typeof globalThis & {
  __immifinUniversalDisclaimerCaches?: UniversalDisclaimerGlobalCaches;
};

const caches: UniversalDisclaimerGlobalCaches =
  globalStore.__immifinUniversalDisclaimerCaches ??
  (globalStore.__immifinUniversalDisclaimerCaches = {
    acceptanceCache: new Map<string, CacheEntry<UniversalDisclaimerAcceptanceRecord>>(),
    activeProfileIdCache: new Map<string, CacheEntry<string>>(),
  });

const acceptanceCache = caches.acceptanceCache;
const activeProfileIdCache = caches.activeProfileIdCache;

function makeAcceptanceKey(
  clerkUserId: string,
  clerkSessionId: string,
  version: string,
  contentSha256: string,
): string {
  return `${clerkUserId}:${clerkSessionId}:${version}:${contentSha256}`;
}

function pruneIfOversized<T>(map: Map<string, CacheEntry<T>>, nowMs: number): void {
  if (map.size < MAX_CACHE_ENTRIES) return;
  for (const [key, entry] of map) {
    if (entry.expiresAtMs <= nowMs) {
      map.delete(key);
    }
  }
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
}

export function getCachedUniversalDisclaimerAcceptance(
  input: Readonly<{
    clerkUserId: string;
    clerkSessionId: string;
    version?: string;
    contentSha256?: string;
  }>,
  nowMs: number = Date.now(),
): UniversalDisclaimerAcceptanceRecord | null {
  const version = input.version ?? UNIVERSAL_DISCLAIMER_VERSION;
  const contentSha256 = input.contentSha256 ?? UNIVERSAL_DISCLAIMER_CANONICAL_SHA256;
  const key = makeAcceptanceKey(input.clerkUserId, input.clerkSessionId, version, contentSha256);
  const entry = acceptanceCache.get(key);
  if (!entry) return null;
  if (entry.expiresAtMs <= nowMs) {
    acceptanceCache.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedUniversalDisclaimerAcceptance(
  record: UniversalDisclaimerAcceptanceRecord,
  nowMs: number = Date.now(),
): void {
  if (record.acceptanceStatus !== "ACCEPTED") return;
  pruneIfOversized(acceptanceCache, nowMs);
  const key = makeAcceptanceKey(
    record.clerkUserId,
    record.clerkSessionId,
    record.version,
    record.contentSha256,
  );
  acceptanceCache.set(key, {
    value: record,
    expiresAtMs: nowMs + ACCEPTANCE_TTL_MS,
  });
}

export function invalidateCachedUniversalDisclaimerAcceptance(
  clerkUserId: string,
  clerkSessionId: string,
): void {
  const prefix = `${clerkUserId}:${clerkSessionId}:`;
  for (const key of acceptanceCache.keys()) {
    if (key.startsWith(prefix)) {
      acceptanceCache.delete(key);
    }
  }
}

export function getCachedActiveProfileId(
  clerkUserId: string,
  nowMs: number = Date.now(),
): string | null {
  const entry = activeProfileIdCache.get(clerkUserId);
  if (!entry) return null;
  if (entry.expiresAtMs <= nowMs) {
    activeProfileIdCache.delete(clerkUserId);
    return null;
  }
  return entry.value;
}

export function setCachedActiveProfileId(
  clerkUserId: string,
  profileId: string,
  nowMs: number = Date.now(),
): void {
  pruneIfOversized(activeProfileIdCache, nowMs);
  activeProfileIdCache.set(clerkUserId, {
    value: profileId,
    expiresAtMs: nowMs + ACTIVE_PROFILE_TTL_MS,
  });
}

export function invalidateCachedActiveProfileId(clerkUserId: string): void {
  activeProfileIdCache.delete(clerkUserId);
}

export function clearUniversalDisclaimerCachesForTests(): void {
  acceptanceCache.clear();
  activeProfileIdCache.clear();
}
