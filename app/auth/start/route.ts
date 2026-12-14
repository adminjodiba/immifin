import { NextRequest, NextResponse } from "next/server";
import {
  POST_LOGIN_START_PATH,
  buildStartPageAccessContext,
  readStartPagePreference,
  resolveAuthorizedStartPageHref,
} from "@/lib/account/startPage";
import { isLegalDisclaimerRequiredError } from "@/lib/auth/errors";
import {
  assertUniversalDisclaimerAccepted,
  requireAuthenticatedSession,
} from "@/lib/auth/requireUser";
import { buildDisclaimerRedirectHref } from "@/lib/legal/universalDisclaimer";
import { ONBOARDING_CONTACT_PATH } from "@/lib/onboarding/routes";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectTo(request: NextRequest, path: string): NextResponse {
  const safePath = path === POST_LOGIN_START_PATH ? "/" : path;
  return NextResponse.redirect(new URL(safePath, request.url));
}

export async function GET(request: NextRequest) {
  try {
    const session = await requireAuthenticatedSession({ skipClerkUserFetch: true });
    const { profileWithRelations } = session;

    let targetPath: string;
    if (!profileWithRelations.profile.phone_number?.trim()) {
      targetPath = ONBOARDING_CONTACT_PATH;
    } else {
      const { tier } = resolveSubscriptionEntitlement({
        profile: profileWithRelations.profile,
        subscription: profileWithRelations.subscription,
        clerkUserId: profileWithRelations.profile.clerk_user_id,
        internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
      });
      const context = buildStartPageAccessContext({
        tier,
        role: profileWithRelations.profile.role,
      });
      const stored = readStartPagePreference(profileWithRelations.immigrationProfile?.preferences);
      targetPath = resolveAuthorizedStartPageHref(stored, context);
    }

    try {
      await assertUniversalDisclaimerAccepted(session);
    } catch (disclaimerError: unknown) {
      if (isLegalDisclaimerRequiredError(disclaimerError)) {
        return redirectTo(request, buildDisclaimerRedirectHref(targetPath));
      }
      throw disclaimerError;
    }

    return redirectTo(request, targetPath);
  } catch {
    return redirectTo(request, "/");
  }
}
