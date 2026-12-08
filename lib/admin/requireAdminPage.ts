import { redirect } from "next/navigation";
import { isAuthError, isLegalDisclaimerRequiredError } from "@/lib/auth/errors";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { UNIVERSAL_DISCLAIMER_PATH } from "@/lib/legal/universalDisclaimer";

/** Shared server gate for Admin Dashboard mock routes. Does not change requireAdmin(). */
export async function requireAdminPage(): Promise<void> {
  try {
    await requireAdmin();
  } catch (error: unknown) {
    if (isLegalDisclaimerRequiredError(error)) {
      redirect(UNIVERSAL_DISCLAIMER_PATH);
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
