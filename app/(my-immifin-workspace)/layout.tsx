import type { ReactNode } from "react";
import { Ds2MyImmifinWorkspaceShell } from "@/components/ds2/Ds2MyImmifinWorkspaceShell";
import { requireUniversalDisclaimerForPage } from "@/lib/auth/requireUniversalDisclaimerPage";

/** URL-transparent shared frame for the authenticated My IMMIFIN destinations. */
export default async function MyImmifinWorkspaceLayout({ children }: { children: ReactNode }) {
  await requireUniversalDisclaimerForPage();
  return <Ds2MyImmifinWorkspaceShell>{children}</Ds2MyImmifinWorkspaceShell>;
}