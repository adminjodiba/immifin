import { redirect } from "next/navigation";
import { ContactOnboardingGuard } from "@/components/onboarding/ContactOnboardingGuard";
import { SubscriptionTestingPanel } from "@/components/subscription/SubscriptionTestingPanel";
import { isAuthError, isLegalDisclaimerRequiredError } from "@/lib/auth/errors";
import { requireUser } from "@/lib/auth/requireUser";
import { UNIVERSAL_DISCLAIMER_PATH } from "@/lib/legal/universalDisclaimer";
import { createMetadata } from "@/lib/metadata";
import { resolveProfileSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const dynamic = "force-dynamic";

export const metadata = {
  ...createMetadata({
    title: "Subscription Testing",
    description: "Internal subscription tier testing for authorized accounts.",
    path: "/account/subscription-testing",
  }),
  robots: { index: false, follow: false },
};

export default async function SubscriptionTestingPage() {
  let profileWithRelations;
  try {
    profileWithRelations = await requireUser();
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

  const entitlement = resolveProfileSubscriptionEntitlement(profileWithRelations);

  if (
    !entitlement.internalSubscriptionTestingActive ||
    !entitlement.internalSubscriptionTestingTier
  ) {
    redirect("/account/billing");
  }

  return (
    <ContactOnboardingGuard>
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <SubscriptionTestingPanel
          initialActualTier={entitlement.actualTier}
          initialTestingTier={entitlement.internalSubscriptionTestingTier}
        />
      </div>
    </ContactOnboardingGuard>
  );
}
