import type { MoneyCents } from "@/lib/finance/calculationFoundation";

export type TakeHomePayDisplayPeriod = "yearly" | "monthly";

/** Converts a canonical annual cent amount for display only. */
export function displayPeriodAmount(annualCents: MoneyCents, period: TakeHomePayDisplayPeriod): MoneyCents {
  return (period === "yearly" ? annualCents : Math.round(annualCents / 12)) as MoneyCents;
}