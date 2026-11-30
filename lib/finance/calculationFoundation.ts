/**
 * Pure, deterministic primitives shared by future Finance calculators.
 *
 * Monetary values are represented as safe integer US cents. Decimal inputs are
 * parsed as text (or a finite, non-exponential number converted to text), so
 * calculations never accumulate floating-point dollar values. When a value has
 * more precision than cents, it rounds half away from zero at the documented
 * cents boundary.
 */

export const FINANCE_CALCULATION_ENGINE_VERSION = "finance-foundation-v1";

declare const moneyCentsBrand: unique symbol;

export type MoneyCents = number & {
  readonly [moneyCentsBrand]: "MoneyCents";
};

export type DecimalInput = string | number;

export type CalculationIssueCode =
  | "invalid-type"
  | "invalid-number"
  | "invalid-decimal"
  | "out-of-range"
  | "unsafe-integer"
  | "overflow"
  | "unsupported";

export type CalculationIssue = {
  readonly code: CalculationIssueCode;
  readonly field: string;
  readonly message: string;
};

export type CalculationWarning = {
  readonly code: string;
  readonly message: string;
};

export type CalculationRulesetProvenance = {
  readonly rulesetId: string;
  readonly source: string;
  readonly version: string;
};

export type CalculationMetadata = {
  readonly engineVersion: string;
  readonly ruleset: CalculationRulesetProvenance;
};

/** A normalized calculator input paired with explicit calculation provenance. */
export type CalculationRequest<TInput> = {
  readonly input: TInput;
  readonly metadata: CalculationMetadata;
};

export type CalculationSuccess<T> = {
  readonly status: "ok";
  readonly value: T;
  readonly metadata: CalculationMetadata;
  readonly warnings: readonly CalculationWarning[];
};

export type CalculationFailureStatus = "invalid" | "unavailable" | "unsupported";

export type CalculationFailure = {
  readonly status: CalculationFailureStatus;
  readonly value: null;
  readonly metadata: CalculationMetadata | null;
  readonly errors: readonly CalculationIssue[];
  readonly warnings: readonly CalculationWarning[];
};

export type CalculationResult<T> = CalculationSuccess<T> | CalculationFailure;

export type NumericValidationOptions = {
  readonly field: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly integer?: boolean;
};

const SAFE_INTEGER_MAX = Number.MAX_SAFE_INTEGER;
/** Supports retained statutory contribution allocations such as WA Paid Leave's 0.00807159 employee share. */
const MAX_SUPPORTED_SCALING_DECIMALS = 8;
const DECIMAL_PATTERN = /^([+-]?)(\d+)(?:\.(\d+))?$/;

function invalid<T>(issue: CalculationIssue): CalculationResult<T> {
  return {
    status: "invalid",
    value: null,
    metadata: null,
    errors: [issue],
    warnings: [],
  };
}

function issue(code: CalculationIssueCode, field: string, message: string): CalculationIssue {
  return { code, field, message };
}

function toSafeMoneyCents(value: number, field: string): CalculationResult<MoneyCents> {
  if (!Number.isSafeInteger(value) || Math.abs(value) > SAFE_INTEGER_MAX) {
    return invalid(issue("overflow", field, "Value exceeds the supported safe-integer cent range."));
  }

  return {
    status: "ok",
    value: Number(value) as MoneyCents,
    metadata: placeholderMetadata(),
    warnings: [],
  };
}

function placeholderMetadata(): CalculationMetadata {
  return {
    engineVersion: FINANCE_CALCULATION_ENGINE_VERSION,
    ruleset: {
      rulesetId: "foundation-only",
      source: "IMMIFIN Finance Calculation Foundation",
      version: FINANCE_CALCULATION_ENGINE_VERSION,
    },
  };
}

function decimalText(value: DecimalInput, field: string): CalculationResult<string> {
  if (typeof value === "string") {
    if (value.length === 0 || value !== value.trim()) {
      return invalid(issue("invalid-decimal", field, "Decimal input must be a non-empty, unpadded decimal string."));
    }

    return success(value);
  }

  if (!Number.isFinite(value)) {
    return invalid(issue("invalid-number", field, "Numeric input must be finite."));
  }

  const text = String(value);
  if (/[eE]/.test(text)) {
    return invalid(issue("invalid-decimal", field, "Exponential numeric notation is not supported."));
  }

  return success(text);
}

type ParsedDecimal = {
  readonly sign: 1 | -1;
  readonly whole: number;
  readonly fraction: string;
};

function parseDecimal(value: DecimalInput, field: string): CalculationResult<ParsedDecimal> {
  const text = decimalText(value, field);
  if (text.status !== "ok") {
    return text;
  }

  const match = DECIMAL_PATTERN.exec(text.value);
  if (!match) {
    return invalid(issue("invalid-decimal", field, "Input must use plain decimal notation."));
  }

  const whole = Number(match[2]);
  if (!Number.isSafeInteger(whole)) {
    return invalid(issue("out-of-range", field, "Whole-number portion exceeds the supported safe-integer range."));
  }

  return success({ sign: match[1] === "-" ? -1 : 1, whole, fraction: match[3] ?? "" });
}

function success<T>(value: T): CalculationSuccess<T> {
  return {
    status: "ok",
    value,
    metadata: placeholderMetadata(),
    warnings: [],
  };
}

function decimalAsFraction(value: DecimalInput, field: string): CalculationResult<{
  sign: 1 | -1;
  whole: number;
  numerator: number;
  denominator: number;
}> {
  const parsed = parseDecimal(value, field);
  if (parsed.status !== "ok") {
    return parsed;
  }

  if (parsed.value.fraction.length > MAX_SUPPORTED_SCALING_DECIMALS) {
    return invalid(
      issue(
        "out-of-range",
        field,
        `Scaling supports at most ${MAX_SUPPORTED_SCALING_DECIMALS} decimal places.`,
      ),
    );
  }

  const denominator = 10 ** parsed.value.fraction.length;
  const numerator = parsed.value.fraction.length === 0 ? 0 : Number(parsed.value.fraction);

  return success({
    sign: parsed.value.sign,
    whole: parsed.value.whole,
    numerator,
    denominator,
  });
}

function safeIntegerProduct(left: number, right: number, field: string): CalculationResult<number> {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) {
    return invalid(issue("unsafe-integer", field, "Operands must be safe integers."));
  }

  const product = left * right;
  if (!Number.isSafeInteger(product)) {
    return invalid(issue("overflow", field, "Operation exceeds the supported safe-integer range."));
  }

  return success(product);
}

/** Validates a presentation-agnostic numeric input without supplying defaults. */
export function validateFiniteNumber(
  value: unknown,
  options: NumericValidationOptions,
): CalculationResult<number> {
  if (typeof value !== "number") {
    return invalid(issue("invalid-type", options.field, "Value must be a number."));
  }

  if (!Number.isFinite(value)) {
    return invalid(issue("invalid-number", options.field, "Value must be finite."));
  }

  if (options.integer && !Number.isSafeInteger(value)) {
    return invalid(issue("unsafe-integer", options.field, "Value must be a safe integer."));
  }

  if (options.minimum !== undefined && value < options.minimum) {
    return invalid(issue("out-of-range", options.field, `Value must be at least ${options.minimum}.`));
  }

  if (options.maximum !== undefined && value > options.maximum) {
    return invalid(issue("out-of-range", options.field, `Value must be at most ${options.maximum}.`));
  }

  return success(value);
}

/**
 * Converts plain decimal US dollars to integer cents. Values beyond two decimal
 * places round half away from zero: 1.005 -> 101 cents and -1.005 -> -101 cents.
 */
export function dollarsToCents(value: DecimalInput, field = "amount"): CalculationResult<MoneyCents> {
  const parsed = parseDecimal(value, field);
  if (parsed.status !== "ok") {
    return parsed;
  }

  const firstTwo = `${parsed.value.fraction}00`.slice(0, 2);
  const thirdDigit = `${parsed.value.fraction}000`.charAt(2);
  const roundedFraction = Number(firstTwo) + (thirdDigit >= "5" ? 1 : 0);
  const wholeCents = safeIntegerProduct(parsed.value.whole, 100, field);
  if (wholeCents.status !== "ok") {
    return wholeCents;
  }
  const cents = parsed.value.sign * (wholeCents.value + roundedFraction);

  return toSafeMoneyCents(cents, field);
}

/** Converts validated integer cents back to a fixed two-decimal dollar string. */
export function centsToDollars(cents: MoneyCents): CalculationResult<string> {
  if (!Number.isSafeInteger(cents)) {
    return invalid(issue("unsafe-integer", "cents", "Cents must be a safe integer."));
  }

  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const dollars = Math.floor(absolute / 100);
  const remainder = String(absolute % 100).padStart(2, "0");

  return success(`${negative ? "-" : ""}${dollars}.${remainder}`);
}

/** Adds safe integer cents and rejects overflow instead of losing precision. */
export function addCents(...amounts: readonly MoneyCents[]): CalculationResult<MoneyCents> {
  let total = 0;

  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount)) {
      return invalid(issue("unsafe-integer", "amounts", "Every amount must be a safe integer cent value."));
    }
    total += amount;
    if (!Number.isSafeInteger(total)) {
      return invalid(issue("overflow", "amounts", "Operation exceeds the supported safe-integer range."));
    }
  }

  return toSafeMoneyCents(total, "amounts");
}

/** Subtracts safe integer cents and rejects overflow instead of losing precision. */
export function subtractCents(
  minuend: MoneyCents,
  subtrahend: MoneyCents,
): CalculationResult<MoneyCents> {
  return addCents(minuend, (-subtrahend) as MoneyCents);
}

/**
 * Scales cents by a plain decimal multiplier without floating-point arithmetic.
 * Fractional cents round half away from zero at the final cent boundary.
 */
export function scaleCents(
  amount: MoneyCents,
  multiplier: DecimalInput,
  field = "multiplier",
): CalculationResult<MoneyCents> {
  if (!Number.isSafeInteger(amount)) {
    return invalid(issue("unsafe-integer", "amount", "Amount must be a safe integer cent value."));
  }

  const parsedMultiplier = decimalAsFraction(multiplier, field);
  if (parsedMultiplier.status !== "ok") {
    return parsedMultiplier;
  }

  const amountSign = amount < 0 ? -1 : 1;
  const absoluteAmount = Math.abs(amount);
  const whole = safeIntegerProduct(absoluteAmount, parsedMultiplier.value.whole, field);
  if (whole.status !== "ok") {
    return whole;
  }

  const quotient = Math.floor(absoluteAmount / parsedMultiplier.value.denominator);
  const remainder = absoluteAmount % parsedMultiplier.value.denominator;
  const wholeFraction = safeIntegerProduct(quotient, parsedMultiplier.value.numerator, field);
  if (wholeFraction.status !== "ok") {
    return wholeFraction;
  }
  const remainderProduct = remainder * parsedMultiplier.value.numerator;
  const fractionalCents =
    wholeFraction.value + Math.floor(remainderProduct / parsedMultiplier.value.denominator);
  const roundedFractionalCents =
    (remainderProduct % parsedMultiplier.value.denominator) * 2 >= parsedMultiplier.value.denominator
      ? fractionalCents + 1
      : fractionalCents;

  if (!Number.isSafeInteger(roundedFractionalCents)) {
    return invalid(issue("overflow", field, "Operation exceeds the supported safe-integer range."));
  }

  const total = whole.value + roundedFractionalCents;
  return toSafeMoneyCents(amountSign * parsedMultiplier.value.sign * total, field);
}

export function createCalculationMetadata(
  ruleset: CalculationRulesetProvenance,
): CalculationMetadata {
  return {
    engineVersion: FINANCE_CALCULATION_ENGINE_VERSION,
    ruleset,
  };
}

export function calculationSuccess<T>(
  value: T,
  metadata: CalculationMetadata,
  warnings: readonly CalculationWarning[] = [],
): CalculationSuccess<T> {
  return { status: "ok", value, metadata, warnings };
}

export function unavailableCalculation(
  error: CalculationIssue,
  metadata: CalculationMetadata,
  warnings: readonly CalculationWarning[] = [],
): CalculationFailure {
  return { status: "unavailable", value: null, metadata, errors: [error], warnings };
}

export function unsupportedCalculation(
  field: string,
  message: string,
  metadata: CalculationMetadata | null = null,
): CalculationFailure {
  return {
    status: "unsupported",
    value: null,
    metadata,
    errors: [issue("unsupported", field, message)],
    warnings: [],
  };
}
