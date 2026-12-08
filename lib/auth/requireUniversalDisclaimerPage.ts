import "server-only";

import { redirect } from "next/navigation";
import { isAuthError, isLegalDisclaimerRequiredError } from "@/lib/auth/errors";
import { assertUniversalDisclaimerAccepted, requireAuthenticatedSession } from "@/lib/auth/requireUser";
import { buildDisclaimerRedirectHref } from "@/lib/legal/universalDisclaimer";

/**
 * Server Component gate for protected pages and workspace layouts.
 *
 * Ensures every authenticated Clerk session has acknowledged the active
 * Universal Disclaimer before rendering any protected UI.
 */
export async function requireUniversalDisclaimerForPage(nextPath?: string): Promise<void> {
  try {
    const session = await requireAuthenticatedSession();
    await assertUniversalDisclaimerAccepted(session);
  } catch (error: unknown) {
    if (isLegalDisclaimerRequiredError(error)) {
      redirect(buildDisclaimerRedirectHref(nextPath));
    }
    if (isAuthError(error) && error.status === 401) {
      redirect("/login");
    }
    throw error;
  }
}
