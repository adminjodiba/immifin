import type { TakeHomePayDisplayPeriod } from "./displayPeriod";

export type TakeHomePayInsightExpense = {
  readonly label: string;
  readonly value: number;
};

export type TakeHomePayInsights = {
  readonly title: string;
  readonly items: readonly string[];
};

type InsightInput = {
  readonly annualHouseholdIncomeCents: number;
  readonly annualTakeHomeCents: number;
  readonly monthlyTakeHomeCents: number;
  readonly savingsRateBasisPoints: number;
  readonly monthlyHousingCents: number;
  readonly expenses: readonly TakeHomePayInsightExpense[];
  readonly displayPeriod: TakeHomePayDisplayPeriod;
};

function formatCurrency(value: number): string {
  const negative = value < 0;
  const absolute = Math.abs(value);
  const dollars = Math.floor(absolute / 100).toLocaleString("en-US");
  const cents = String(absolute % 100).padStart(2, "0");
  return `${negative ? "-" : ""}$${dollars}.${cents}`;
}

function roundedPercent(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 100) : null;
}

function savingsRateMessage(label: string, annualHouseholdIncomeCents: number, savingsRateBasisPoints: number): string {
  if (annualHouseholdIncomeCents <= 0) {
    return `${label} savings rate is unavailable because household income is $0.`;
  }

  return `${label} savings rate is ${Math.round(savingsRateBasisPoints / 100)}%.`;
}

function expenseMessage(expenses: readonly TakeHomePayInsightExpense[], displayPeriod: TakeHomePayDisplayPeriod): string {
  const total = expenses.reduce((sum, expense) => sum + expense.value, 0);
  const largest = expenses.reduce<TakeHomePayInsightExpense | null>(
    (current, expense) => (!current || expense.value > current.value ? expense : current),
    null,
  );

  if (!largest || largest.value <= 0 || total <= 0) {
    return `Your entered ${displayPeriod} expenses total $0.00.`;
  }

  const amount = displayPeriod === "yearly" ? largest.value * 12 : largest.value;
  return `Your largest entered ${displayPeriod} expense is ${largest.label} (${formatCurrency(amount)}).`;
}

function housingMessage(label: string, monthlyHousingCents: number, monthlyTakeHomeCents: number): string {
  const housingShare = roundedPercent(monthlyHousingCents, monthlyTakeHomeCents);
  if (housingShare === null) {
    return `Housing share is unavailable because ${label.toLowerCase()} take-home is $0 or less.`;
  }

  return `Your housing cost is ${housingShare}% of your ${label.toLowerCase()} take-home pay.`;
}

export function buildCompleteTaxInsights(input: InsightInput): TakeHomePayInsights {
  const takeHomeShare = roundedPercent(input.annualTakeHomeCents, input.annualHouseholdIncomeCents);

  return {
    title: "Key insights",
    items: [
      takeHomeShare === null
        ? "After-tax take-home share is unavailable because household income is $0."
        : `You keep about ${takeHomeShare}% of your income after taxes.`,
      housingMessage("after-tax", input.monthlyHousingCents, input.monthlyTakeHomeCents),
      savingsRateMessage("Your potential", input.annualHouseholdIncomeCents, input.savingsRateBasisPoints),
    ],
  };
}

export function buildKnownTaxInsights(input: InsightInput): TakeHomePayInsights {
  return {
    title: "Known-tax insights",
    items: [
      housingMessage("known-tax", input.monthlyHousingCents, input.monthlyTakeHomeCents),
      savingsRateMessage("Your known-tax", input.annualHouseholdIncomeCents, input.savingsRateBasisPoints),
      expenseMessage(input.expenses, input.displayPeriod),
    ],
  };
}