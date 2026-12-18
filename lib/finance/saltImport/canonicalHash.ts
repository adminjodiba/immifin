import { createHash } from "node:crypto";

export function sha256Hex(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

function sortJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonKeys);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortJsonKeys((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalJsonSha256(value: unknown): string {
  return sha256Hex(JSON.stringify(sortJsonKeys(value)));
}

/**
 * Deterministic integer division rounded half away from zero:
 * computes round((numerator / denominator) * 1_000_000) using BigInt
 * so rates in parts-per-million never suffer floating-point drift.
 */
export function computeRatePpm(numerator: bigint, denominator: bigint): number {
  if (denominator <= BigInt(0) || numerator < BigInt(0)) {
    throw new RangeError("Rate ppm requires non-negative numerator and positive denominator");
  }
  const scaled = numerator * BigInt(1_000_000);
  const quotient = scaled / denominator;
  const remainder = scaled % denominator;
  const rounded = remainder * BigInt(2) >= denominator ? quotient + BigInt(1) : quotient;
  const asNumber = Number(rounded);
  if (!Number.isSafeInteger(asNumber) || asNumber > 250_000) {
    throw new RangeError(`Computed rate ppm out of supported bounds: ${rounded.toString()}`);
  }
  return asNumber;
}

/**
 * Converts a decimal rate string (e.g. "0.0825" or "8.25%" when mode='percent')
 * into exact integer parts-per-million (82500).
 */
export function parseDecimalRateToPpm(raw: string, mode: "decimal" | "percent" = "decimal"): number {
  const cleaned = raw.trim().replace(/%$/, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new RangeError(`Invalid rate string: "${raw}"`);
  }
  const [wholePart, fracPart = ""] = cleaned.split(".");
  const scaleDigits = mode === "percent" ? 4 : 6;
  const paddedFrac = (fracPart + "0".repeat(scaleDigits + 1)).slice(0, scaleDigits + 1);
  const mainFrac = paddedFrac.slice(0, scaleDigits);
  const roundDigit = Number(paddedFrac[scaleDigits]);
  const base = Number(wholePart) * 10 ** scaleDigits + Number(mainFrac);
  const ppm = roundDigit >= 5 ? base + 1 : base;
  if (!Number.isSafeInteger(ppm) || ppm < 0 || ppm > 250_000) {
    throw new RangeError(`Rate ppm out of supported bounds: ${ppm}`);
  }
  return ppm;
}
