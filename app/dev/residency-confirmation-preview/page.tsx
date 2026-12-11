import { notFound } from "next/navigation";
import { DevResidencyConfirmationPreviewClient } from "@/components/finance/DevResidencyConfirmationPreviewClient";
import { prepareInactive2026V4Wave1CandidateRuleset } from "@/lib/finance/taxRules/candidate2026Wave1";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";

export const dynamic = "force-dynamic";

/**
 * Isolated DEV-only Founder UI acceptance harness for FIN-01-TAX-018C.2B.
 * Strictly inaccessible outside `NODE_ENV === "development"`.
 * Never modifies database authorization, published rulesets, or live calculation permissions.
 */
export default function DevResidencyConfirmationPreviewPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  const base = toTakeHomePayTaxRuleset(prepareInactive2026V4Wave1CandidateRuleset().ruleset);
  // Synthetic in-memory preview ruleset ONLY: marks AZ & NC as AUTHORIZED purely to
  // demonstrate the taxing-state residency prompt & collapse-jump UX. Omitting
  // canonicalSha256 guarantees zero server calculation API calls or DB contact.
  const syntheticPreviewRuleset = {
    ...base,
    canonicalSha256: undefined,
    version: "2026.4-dev-preview",
    stateIncomeTaxRulesets: base.stateIncomeTaxRulesets?.map((packet) =>
      packet.stateCode === "AZ" || packet.stateCode === "NC"
        ? {
            ...packet,
            runtimeAuthorization: "AUTHORIZED" as const,
            authorizationMode: "TECHNICAL_FOUNDER_VERIFIED" as const,
            reviewerAttested: false,
          }
        : packet,
    ),
  };

  return <DevResidencyConfirmationPreviewClient syntheticRuleset={syntheticPreviewRuleset} />;
}
