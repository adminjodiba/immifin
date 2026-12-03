import { dollarsToCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
export {
  parseExplicitNonNegativeIntegerInput,
  parseExplicitNonNegativeMoneyCentsInput,
  parseExplicitTriStateBooleanInput,
  parseStateSpecificInputBundleStructure,
  type ExplicitParsedInput,
  type ParsedStateSpecificInputBundleResult,
  type TriStateBooleanInput,
} from "@/lib/finance/taxInputs/validation";

const ZERO = 0 as MoneyCents;

function normalizedMoney(raw: string): MoneyCents | null {
  const normalized = raw.replace(/,/g, "").trim();
  if (!normalized) return null;
  const result = dollarsToCents(normalized);
  return result.status === "ok" && result.value >= 0 ? result.value : null;
}

/** Required calculator money field: blank and invalid values are both invalid. */
export function parseRequiredNonNegativeMoney(raw: string): MoneyCents | null {
  return normalizedMoney(raw);
}

/** Optional calculator money field: blank is an intentional zero; malformed or negative input remains invalid. */
export function parseOptionalNonNegativeMoney(raw: string): MoneyCents | null {
  return raw.replace(/,/g, "").trim() ? normalizedMoney(raw) : ZERO;
}