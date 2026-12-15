import { redirect } from "next/navigation";
import { isAuthError, isLegalDisclaimerRequiredError } from "@/lib/auth/errors";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import {
  buildDisclaimerRedirectHref,
  UNIVERSAL_DISCLAIMER_PATH,
} from "@/lib/legal/universalDisclaimer";

/** Shared server gate for Admin Dashboard routes. Preserves requireAdmin() fail-closed enforcement. */
export async function requireAdminPage(nextPath?: string): Promise<void> {
  try {
    await requireAdmin();
  } catch (error: unknown) {
    if (isLegalDisclaimerRequiredError(error)) {
      redirect(nextPath ? buildDisclaimerRedirectHref(nextPath) : UNIVERSAL_DISCLAIMER_PATH);
    }

    if (isAuthError(error)) {
      if (error.status === 401) {
        redirect("/login");
      }

      redirect("/");
    }

    throw error;
  }
}
