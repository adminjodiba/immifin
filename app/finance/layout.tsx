import type { ReactNode } from "react";
import { requireUniversalDisclaimerForPage } from "@/lib/auth/requireUniversalDisclaimerPage";

export default async function FinanceLayout({ children }: { children: ReactNode }) {
  await requireUniversalDisclaimerForPage("/finance");
  return <>{children}</>;
}
