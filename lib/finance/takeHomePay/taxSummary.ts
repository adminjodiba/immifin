import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { TaxDataAvailability } from "./types";

export type StateLocalTaxComponent = Readonly<{
  readonly availability: TaxDataAvailability;
  readonly annualCents: MoneyCents | null;
}>;

export type StateLocalTaxSummary = Readonly<{
  readonly annualKnownComponentsCents: MoneyCents;
  readonly hasUnavailableComponents: boolean;
}>;

const ZERO = 0 as MoneyCents;

/** Presentation-only subtotal: UNAVAILABLE components are omitted, never converted to zero. */
export function summarizeStateLocalTaxes(components: readonly StateLocalTaxComponent[]): StateLocalTaxSummary {
  let annualKnownComponentsCents = ZERO;
  let hasUnavailableComponents = false;

  for (const component of components) {
    if (component.availability === "UNAVAILABLE") {
      hasUnavailableComponents = true;
      continue;
    }
    if (component.availability === "NOT_APPLICABLE") continue;
    if (component.annualCents === null) {
      hasUnavailableComponents = true;
      continue;
    }
    annualKnownComponentsCents = (annualKnownComponentsCents + component.annualCents) as MoneyCents;
  }

  return { annualKnownComponentsCents, hasUnavailableComponents };
}