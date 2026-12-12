import type { AnnualStateIncomeTaxParameterPacket } from "@/lib/finance/taxRules/types";
import { PROVISIONAL_2026_STATE_PARAMETER_PACKETS } from "./provisionalStateParameterPackets2026";

/**
 * FIN-01-TAX-018C.2C — Non-mutating, non-authorizing Wave 2A safeguarded
 * Georgia (GA) and Illinois (IL) 2026 V2 parameter packets.
 *
 * Governance & immutability boundaries:
 * - Preserves `PROVISIONAL_2026_STATE_PARAMETER_PACKETS`, inactive `2026.3`,
 *   and published DEV ruleset `2026.4` (`canonicalSha256 = 284f0abd...`) strictly
 *   unchanged.
 * - Keeps `runtimeAuthorization: "NOT_AUTHORIZED"` and `reviewerAttested: false`
 *   on every returned packet; never authorizes runtime calculation.
 * - Reuses existing `annualStateTaxEvaluator.ts` parameterized safeguards
 *   (`lowIncomeCreditFailClosedBelowAgiCents` for GA; `FEDERAL_EITC` dependency
 *   for IL) and retained `FIN-01-TAX-017B-state-income-tax-evidence-v9` lineage.
 */

export const GA_2026_LOW_INCOME_CREDIT_AGI_CEILING_CENTS = 2_000_000;

export const GA_2026_LOW_INCOME_CREDIT_MISSING_FACT_KEY =
  "GA-2026-lowIncomeCreditEligibilityAndAmount" as const;

export const IL_2026_EITC_MISSING_FACT_KEY =
  "IL-2026-federalAndExpandedEitcEligibilityAndAmount" as const;

export function applyWave2aGeorgiaAndIllinoisSafeguards(
  packets: readonly AnnualStateIncomeTaxParameterPacket[],
): AnnualStateIncomeTaxParameterPacket[] {
  return packets.map((packet) => {
    if (packet.stateCode === "GA" && packet.taxYear === 2026) {
      return {
        ...packet,
        runtimeAuthorization: "NOT_AUTHORIZED",
        reviewerAttested: false,
        stateSpecificParameters: {
          ...packet.stateSpecificParameters,
          lowIncomeCreditFailClosedBelowAgiCents: GA_2026_LOW_INCOME_CREDIT_AGI_CEILING_CENTS,
          lowIncomeCreditFailClosedMissingFactKey: GA_2026_LOW_INCOME_CREDIT_MISSING_FACT_KEY,
          lowIncomeCreditFailClosedReason:
            "Georgia's low-income tax credit applies below $20,000 federal AGI (O.C.G.A. § 48-7-40 / Form 500) and is not modeled. Tax before credits is retained and final Georgia liability fails closed below $20,000 federal AGI.",
        },
        sourceReference: {
          ...packet.sourceReference,
          notes:
            "FIN-01-TAX-018C.2C safeguarded V2 packet: 4.99% flat rate, $15k/$30k std ded, $5k dependent deduction; fails closed below $20,000 federal AGI for low-income credit. Act 465 overtime/cash-tip relief (up to $1,750) remains outside aggregate W-2 base scope and enrolled Act 465 text remains an open evidence follow-up (FIN-01-TAX-017C).",
        },
      };
    }

    if (packet.stateCode === "IL" && packet.taxYear === 2026) {
      return {
        ...packet,
        runtimeAuthorization: "NOT_AUTHORIZED",
        reviewerAttested: false,
        federalCreditDependencies: [
          {
            credit: "FEDERAL_EITC",
            stateCreditName: "Illinois Earned Income Credit (including Expanded EIC)",
            missingFactKey: IL_2026_EITC_MISSING_FACT_KEY,
            failClosedReason:
              "Illinois Earned Income Credit (20% of federal EITC under 35 ILCS 5/212, including Expanded EIC for eligible childless/ITIN filers) is refundable and material below the 2026 federal EITC completed-phaseout ceiling ($62,974 non-MFJ / $70,244 MFJ). Tax before credits is retained and final Illinois liability fails closed.",
          },
        ],
        sourceReference: {
          ...packet.sourceReference,
          notes:
            "FIN-01-TAX-018C.2C safeguarded V2 packet: 4.95% flat rate, $2,925 personal/dependent exemption eliminated above $250k non-MFJ / $500k MFJ AGI; fails closed below 2026 federal EITC completed-phaseout ceiling for Illinois EIC / Expanded EIC. Final non-vendor-draft 2026 Schedule IL-E/EIC instructions remain an open agency publication item (FIN-01-TAX-017C).",
        },
      };
    }

    return packet;
  });
}

export const WAVE2A_SAFEGUARDED_2026_STATE_PARAMETER_PACKETS: readonly AnnualStateIncomeTaxParameterPacket[] =
  Object.freeze(applyWave2aGeorgiaAndIllinoisSafeguards(PROVISIONAL_2026_STATE_PARAMETER_PACKETS));
