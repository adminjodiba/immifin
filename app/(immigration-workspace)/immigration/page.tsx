import { ImmigrationWorkspaceHomeBody } from "@/components/immigration/ImmigrationWorkspaceHomeBody";
import { IMMIGRATION_WORKSPACE_PRODUCTION_DESTINATIONS } from "@/components/immigration/ImmigrationWorkspaceDestinations";
import { requireUniversalDisclaimerForPage } from "@/lib/auth/requireUniversalDisclaimerPage";
import { createMetadata } from "@/lib/metadata";

export const metadata = createMetadata({
  title: "Immigration",
  description:
    "Expert immigration guides for visas, green cards, OPT, citizenship, and life in America.",
  path: "/immigration",
});

export default async function ImmigrationPage() {
  await requireUniversalDisclaimerForPage("/immigration");
  return <ImmigrationWorkspaceHomeBody destinations={IMMIGRATION_WORKSPACE_PRODUCTION_DESTINATIONS} />;
}
