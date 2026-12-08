import { redirect } from "next/navigation";
import { UniversalDisclaimerScreen } from "@/components/legal/UniversalDisclaimerScreen";
import { isAuthError } from "@/lib/auth/errors";
import { requireLightweightSession } from "@/lib/auth/requireUser";
import {
  isUniversalDisclaimerAcceptanceCurrent,
  sanitizeDisclaimerNextPath,
} from "@/lib/legal/universalDisclaimer";
import { getUniversalDisclaimerSessionAcceptance } from "@/lib/legal/universalDisclaimerService";
import { createMetadata } from "@/lib/metadata";
import { isWriteFreezeEnabled } from "@/lib/platform/writeFreeze";

export const dynamic = "force-dynamic";

export const metadata = {
  ...createMetadata({
    title: "Platform Disclaimer Acknowledgement",
    description: "Review and acknowledge IMMIFIN's Immigration and Finance disclaimers to continue.",
    path: "/disclaimer",
  }),
  robots: {
    index: false,
    follow: false,
  },
};

type DisclaimerPageProps = Readonly<{
  searchParams: Promise<{ next?: string | string[] }>;
}>;

export default async function UniversalDisclaimerPage({ searchParams }: DisclaimerPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const safeNext = sanitizeDisclaimerNextPath(rawNext);

  let session;
  try {
    session = await requireLightweightSession();
  } catch (error: unknown) {
    if (isAuthError(error) && error.status === 401) {
      redirect("/login");
    }
    redirect("/");
  }

  const { acceptance, migrationPending } = await getUniversalDisclaimerSessionAcceptance({
    profileId: session.profileId,
    clerkUserId: session.clerkUserId,
    clerkSessionId: session.clerkSessionId,
  });

  if (isUniversalDisclaimerAcceptanceCurrent(acceptance, session.clerkSessionId)) {
    redirect(safeNext);
  }

  return (
    <UniversalDisclaimerScreen
      sessionId={session.clerkSessionId}
      nextPath={safeNext}
      migrationPending={migrationPending}
      writeFreezeActive={isWriteFreezeEnabled()}
    />
  );
}
