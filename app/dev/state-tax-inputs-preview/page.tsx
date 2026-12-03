import { notFound } from "next/navigation";
import { DevStateTaxInputsPreviewClient } from "@/components/finance/DevStateTaxInputsPreviewClient";
import { PROVISIONAL_2026_STATE_PARAMETER_PACKETS } from "@/lib/finance/taxEngine2026/provisionalStateParameterPackets2026";

export const dynamic = "force-dynamic";

/**
 * Isolated DEV-only Founder UI acceptance harness for FIN-01-TAX-014C.
 * Strictly inaccessible outside `NODE_ENV === "development"`, never authorizes
 * runtime state tax calculation, and never computes or exposes unauthorized
 * tax results.
 */
export default function DevStateTaxInputsPreviewPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  return (
    <DevStateTaxInputsPreviewClient
      provisionalPackets={PROVISIONAL_2026_STATE_PARAMETER_PACKETS}
    />
  );
}
