import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import type { AnnualStateIncomeTaxParameterPacket } from "@/lib/finance/taxRules/types";
import type { SubscriptionTier } from "@/lib/subscription/tiers";
import {
  getStateSpecificInputCatalogEntry,
  type StateSpecificInputCatalogEntry,
} from "./catalog";
import type {
  StateSpecificInputDeclaration,
  StateSpecificInputKey,
  StateSpecificInputMaxBoundRef,
  StateSpecificInputRequirementMode,
  StateSpecificInputScope,
} from "./types";
import { isStateSpecificInputConditionMet } from "./validation";

const TIER_RANK: Readonly<Record<SubscriptionTier, number>> = {
  free: 0,
  pro: 1,
  power: 2,
};

function tierSatisfies(
  userTier: SubscriptionTier,
  requiredTier: SubscriptionTier,
): boolean {
  return TIER_RANK[userTier] >= TIER_RANK[requiredTier];
}

export type ResolveApplicableStateInputsParams = Readonly<{
  packets: readonly AnnualStateIncomeTaxParameterPacket[];
  /** Supports single-state calculators and multi-state comparisons (deduplicated union). */
  stateCodes: readonly string[];
  taxYear: number;
  filingStatus?: FilingStatus;
  qualifyingDependentCount?: number;
  qualifyingChildCount?: number;
  earnerCount?: number;
  /** Current user tier; preserves Free/Pro/Power entitlement boundaries without hiding incomplete-state disclosures. */
  userEntitlementTier?: SubscriptionTier;
  /**
   * Default `false`: live calculators only surface inputs for runtime-authorized,
   * reviewer-attested, hash-bound packets. Admin Preview and unit tests may pass
   * `true` to inspect provisional declarations.
   */
  includeUnauthorizedPackets?: boolean;
}>;

export type ResolvedStateSpecificInputField = Readonly<{
  key: StateSpecificInputKey;
  scope: StateSpecificInputScope;
  applicableStateCodes: readonly string[];
  requirementMode: StateSpecificInputRequirementMode;
  maxBoundRef?: StateSpecificInputMaxBoundRef;
  mutuallyExclusiveWith: readonly StateSpecificInputKey[];
  reconfirmOnTaxYearChange: boolean;
  /** For `scope === "earner"`, number of earner slots to render (`1` or `2`). */
  earnerSlotCount: number;
  /** True when the field is required/applicable for the selected state(s) but gated above `userEntitlementTier`. */
  blockedByEntitlement: boolean;
  catalog: StateSpecificInputCatalogEntry;
}>;

export type ResolvedApplicableStateInputs = Readonly<{
  fields: readonly ResolvedStateSpecificInputField[];
  inlineHouseholdDependentFields: readonly ResolvedStateSpecificInputField[];
  advancedTaxDetailsFields: readonly ResolvedStateSpecificInputField[];
  /**
   * True when at least one `REQUIRED_FOR_CALCULATION` input is blocked by the
   * user's current subscription tier — callers must NOT present the state
   * calculation as complete.
   */
  hasEntitlementGatedRequiredInputs: boolean;
  entitlementBlockedKeys: readonly StateSpecificInputKey[];
}>;

function isPacketRuntimeEligible(packet: AnnualStateIncomeTaxParameterPacket): boolean {
  return (
    packet.runtimeAuthorization === "AUTHORIZED" &&
    packet.reviewerAttested === true &&
    packet.evidencePacketSha256 !== null
  );
}

/**
 * Pure, reusable applicability resolver for single-state calculators and
 * multi-state comparisons. Evaluates ruleset `requiredInputs` declarations
 * dynamically against the selected state(s), tax year, and household context.
 */
export function resolveApplicableStateInputs(
  params: ResolveApplicableStateInputsParams,
): ResolvedApplicableStateInputs {
  const normalizedCodes = Array.from(
    new Set(params.stateCodes.map((code) => code.trim().toUpperCase()).filter(Boolean)),
  );
  if (normalizedCodes.length === 0) {
    return {
      fields: [],
      inlineHouseholdDependentFields: [],
      advancedTaxDetailsFields: [],
      hasEntitlementGatedRequiredInputs: false,
      entitlementBlockedKeys: [],
    };
  }

  const includeUnauthorized = params.includeUnauthorizedPackets === true;
  const earnerSlotCount = Math.max(1, params.earnerCount ?? 1);
  const context = {
    filingStatus: params.filingStatus,
    qualifyingDependentCount: params.qualifyingDependentCount,
    qualifyingChildCount: params.qualifyingChildCount,
  };

  type Accumulator = {
    key: StateSpecificInputKey;
    scope: StateSpecificInputScope;
    applicableStateCodes: string[];
    requirementMode: StateSpecificInputRequirementMode;
    maxBoundRef?: StateSpecificInputMaxBoundRef;
    mutuallyExclusiveWith: Set<StateSpecificInputKey>;
    reconfirmOnTaxYearChange: boolean;
  };

  const merged = new Map<string, Accumulator>();

  for (const stateCode of normalizedCodes) {
    const packet = params.packets.find(
      (candidate) => candidate.stateCode === stateCode && candidate.taxYear === params.taxYear,
    );
    if (!packet) continue;
    if (!includeUnauthorized && !isPacketRuntimeEligible(packet)) continue;

    for (const decl of (packet.requiredInputs ?? []) as readonly StateSpecificInputDeclaration[]) {
      if (!isStateSpecificInputConditionMet(decl.requiredWhen, context)) continue;

      const compositeId = `${decl.scope}:${decl.key}`;
      const existing = merged.get(compositeId);
      if (!existing) {
        merged.set(compositeId, {
          key: decl.key,
          scope: decl.scope,
          applicableStateCodes: [stateCode],
          requirementMode: decl.requirementMode,
          maxBoundRef: decl.maxBoundRef,
          mutuallyExclusiveWith: new Set(decl.mutuallyExclusiveWith ?? []),
          reconfirmOnTaxYearChange: decl.reconfirmOnTaxYearChange,
        });
      } else {
        if (!existing.applicableStateCodes.includes(stateCode)) {
          existing.applicableStateCodes.push(stateCode);
        }
        if (decl.requirementMode === "REQUIRED_FOR_CALCULATION") {
          existing.requirementMode = "REQUIRED_FOR_CALCULATION";
        }
        if (decl.reconfirmOnTaxYearChange) {
          existing.reconfirmOnTaxYearChange = true;
        }
        if (!existing.maxBoundRef && decl.maxBoundRef) {
          existing.maxBoundRef = decl.maxBoundRef;
        }
        for (const exclusive of decl.mutuallyExclusiveWith ?? []) {
          existing.mutuallyExclusiveWith.add(exclusive);
        }
      }
    }
  }

  const fields: ResolvedStateSpecificInputField[] = Array.from(merged.values()).map((entry) => {
    const catalog = getStateSpecificInputCatalogEntry(entry.key);
    const blockedByEntitlement =
      params.userEntitlementTier !== undefined &&
      !tierSatisfies(params.userEntitlementTier, catalog.requiredEntitlement);
    return {
      key: entry.key,
      scope: entry.scope,
      applicableStateCodes: entry.applicableStateCodes,
      requirementMode: entry.requirementMode,
      ...(entry.maxBoundRef ? { maxBoundRef: entry.maxBoundRef } : {}),
      mutuallyExclusiveWith: Array.from(entry.mutuallyExclusiveWith),
      reconfirmOnTaxYearChange: entry.reconfirmOnTaxYearChange,
      earnerSlotCount: entry.scope === "earner" ? earnerSlotCount : 1,
      blockedByEntitlement,
      catalog,
    };
  });

  const entitlementBlockedKeys = fields
    .filter((field) => field.blockedByEntitlement && field.requirementMode === "REQUIRED_FOR_CALCULATION")
    .map((field) => field.key);

  return {
    fields,
    inlineHouseholdDependentFields: fields.filter(
      (field) => field.catalog.displayGroup === "inlineHouseholdDependents",
    ),
    advancedTaxDetailsFields: fields.filter(
      (field) => field.catalog.displayGroup === "advancedTaxDetails",
    ),
    hasEntitlementGatedRequiredInputs: entitlementBlockedKeys.length > 0,
    entitlementBlockedKeys,
  };
}
