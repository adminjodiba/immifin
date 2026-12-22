/**
 * Capability-based product access.
 *
 * Billing will later assign a tier. Product code should consume capabilities
 * via hasCapability / canAccess* helpers — not scattered `tier === "pro"` checks.
 *
 * See docs/BUSINESS_MODEL.md §12 Subscription Capability Architecture.
 */

import type { SubscriptionTier } from "@/lib/subscription/tiers";

export const SUBSCRIPTION_CAPABILITIES = [
  "accessPersonalDashboard",
  "accessSaveImmigrationProfile",
  "accessPriorityDateTracking",
  "accessAI",
  "accessMultipleProfiles",
  "accessEmailAlerts",
  "accessNotifications",
  "accessVisaHistory",
  "accessMovementTracker",
  "accessAutoCalculatorPopulation",
  "accessFavorites",
  "accessFinanceTakeHomePayDetails",
  "accessFinanceTakeHomePayScenarioPlanning",
  "accessFinanceStateLocalTaxPrecision",
  "accessFinanceStateLocalTaxComparison",
  "accessFinanceSalaryLocationDetails",
  "accessFinanceSalaryLocationScenarios",
] as const;

export type SubscriptionCapability = (typeof SUBSCRIPTION_CAPABILITIES)[number];

/** Shared capability identifiers for server and client enforcement. */
export const CAPABILITY = {
  personalDashboard: "accessPersonalDashboard",
  saveImmigrationProfile: "accessSaveImmigrationProfile",
  priorityDateTracking: "accessPriorityDateTracking",
  ai: "accessAI",
  multipleProfiles: "accessMultipleProfiles",
  emailAlerts: "accessEmailAlerts",
  notifications: "accessNotifications",
  visaHistory: "accessVisaHistory",
  movementTracker: "accessMovementTracker",
  autoCalculatorPopulation: "accessAutoCalculatorPopulation",
  favorites: "accessFavorites",
  financeTakeHomePayDetails: "accessFinanceTakeHomePayDetails",
  financeTakeHomePayScenarioPlanning: "accessFinanceTakeHomePayScenarioPlanning",
  financeStateLocalTaxPrecision: "accessFinanceStateLocalTaxPrecision",
  financeStateLocalTaxComparison: "accessFinanceStateLocalTaxComparison",
  financeSalaryLocationDetails: "accessFinanceSalaryLocationDetails",
  financeSalaryLocationScenarios: "accessFinanceSalaryLocationScenarios",
} as const satisfies Record<string, SubscriptionCapability>;

export type TierCapabilities = Record<SubscriptionCapability, boolean>;

/**
 * Official Free / Pro / Power capability map.
 * Future tiers (Business, Enterprise) will extend this map when introduced.
 */
const CAPABILITIES_BY_TIER: Record<SubscriptionTier, TierCapabilities> = {
  free: {
    accessPersonalDashboard: false,
    accessSaveImmigrationProfile: false,
    accessPriorityDateTracking: false,
    accessAI: false,
    accessMultipleProfiles: false,
    accessEmailAlerts: false,
    accessNotifications: false,
    accessVisaHistory: false,
    accessMovementTracker: false,
    accessAutoCalculatorPopulation: false,
    accessFavorites: false,
    accessFinanceTakeHomePayDetails: false,
    accessFinanceTakeHomePayScenarioPlanning: false,
    accessFinanceStateLocalTaxPrecision: false,
    accessFinanceStateLocalTaxComparison: false,
    accessFinanceSalaryLocationDetails: false,
    accessFinanceSalaryLocationScenarios: false,
  },
  pro: {
    accessPersonalDashboard: true,
    accessSaveImmigrationProfile: true,
    accessPriorityDateTracking: true,
    accessAI: false,
    accessMultipleProfiles: false,
    accessEmailAlerts: true,
    accessNotifications: true,
    accessVisaHistory: true,
    accessMovementTracker: true,
    accessAutoCalculatorPopulation: true,
    accessFavorites: true,
    accessFinanceTakeHomePayDetails: true,
    accessFinanceTakeHomePayScenarioPlanning: true,
    accessFinanceStateLocalTaxPrecision: true,
    accessFinanceStateLocalTaxComparison: true,
    accessFinanceSalaryLocationDetails: true,
    accessFinanceSalaryLocationScenarios: true,
  },
  power: {
    accessPersonalDashboard: true,
    accessSaveImmigrationProfile: true,
    accessPriorityDateTracking: true,
    accessAI: true,
    accessMultipleProfiles: true,
    accessEmailAlerts: true,
    accessNotifications: true,
    accessVisaHistory: true,
    accessMovementTracker: true,
    accessAutoCalculatorPopulation: true,
    accessFavorites: true,
    accessFinanceTakeHomePayDetails: true,
    accessFinanceTakeHomePayScenarioPlanning: true,
    accessFinanceStateLocalTaxPrecision: true,
    accessFinanceStateLocalTaxComparison: true,
    accessFinanceSalaryLocationDetails: true,
    accessFinanceSalaryLocationScenarios: true,
  },
};

export function getCapabilitiesForTier(tier: SubscriptionTier): TierCapabilities {
  return CAPABILITIES_BY_TIER[tier];
}

export function hasCapability(
  tier: SubscriptionTier,
  capability: SubscriptionCapability,
): boolean {
  return CAPABILITIES_BY_TIER[tier][capability];
}

export function canAccessPersonalDashboard(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessPersonalDashboard");
}

/**
 * Historical Pro capability for immigration-profile persistence.
 * My Profile Immigration / Green Card data entry is available to all signed-in
 * users and is not gated by this helper. Premium consumption of that data
 * (dashboard, tracking, calculator autofill) uses other capabilities.
 */
export function canAccessSaveImmigrationProfile(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessSaveImmigrationProfile");
}

export function canAccessPriorityDateTracking(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessPriorityDateTracking");
}

export function canAccessAI(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessAI");
}

export function canAccessMultipleProfiles(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessMultipleProfiles");
}

export function canAccessEmailAlerts(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessEmailAlerts");
}

/**
 * Historical Pro capability for notification preference UI.
 * My Profile Notifications preference storage is available to all signed-in
 * users. Automated email delivery remains `accessEmailAlerts`.
 */
export function canAccessNotifications(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessNotifications");
}

export function canAccessVisaHistory(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessVisaHistory");
}

export function canAccessMovementTracker(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessMovementTracker");
}

export function canAccessAutoCalculatorPopulation(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessAutoCalculatorPopulation");
}

export function canAccessFavorites(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessFavorites");
}

/** Pro household and detailed-expense inputs for the Take-Home Pay calculator. */
export function canAccessFinanceTakeHomePayDetails(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessFinanceTakeHomePayDetails");
}

/** Pro ZIP/city precision, combined sales-tax rate, historical trends, and saved locations for State & Local Tax. */
export function canAccessFinanceStateLocalTaxPrecision(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessFinanceStateLocalTaxPrecision");
}

/** Pro two-location tax-only comparison for State & Local Tax. */
export function canAccessFinanceStateLocalTaxComparison(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessFinanceStateLocalTaxComparison");
}

/** Pro household, spouse income, housing modes, and detailed expenses for Salary & Location Comparison. */
export function canAccessFinanceSalaryLocationDetails(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessFinanceSalaryLocationDetails");
}

/** Pro saved scenarios for Salary & Location Comparison (0/5/20 per-calculator quota). */
export function canAccessFinanceSalaryLocationScenarios(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessFinanceSalaryLocationScenarios");
}

/**
 * Pro entitlement reserved for approved Take-Home Pay scenario work.
 * No persistence is implemented until the Finance scenario model and RLS are approved.
 */
export function canAccessFinanceTakeHomePayScenarioPlanning(tier: SubscriptionTier): boolean {
  return hasCapability(tier, "accessFinanceTakeHomePayScenarioPlanning");
}
