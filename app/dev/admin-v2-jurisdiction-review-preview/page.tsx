import { notFound } from "next/navigation";
import { DevAdminV2JurisdictionPreviewClient } from "@/components/admin/DevAdminV2JurisdictionPreviewClient";
import { buildDevAdminV2PreviewScenarios } from "@/lib/finance/taxRules/adminV2JurisdictionPreviewFixture";

export const dynamic = "force-dynamic";

/**
 * Isolated DEV-only Founder UI acceptance harness for FIN-01-TAX-018B.2D.
 * Strictly inaccessible outside `NODE_ENV === "development"`. Never mutates the
 * database, never records real reviewer approvals, and never authorizes runtime
 * state income tax calculation.
 */
export default function DevAdminV2JurisdictionReviewPreviewPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  const scenarios = buildDevAdminV2PreviewScenarios();
  return <DevAdminV2JurisdictionPreviewClient scenarios={scenarios} />;
}
