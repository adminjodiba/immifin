import { notFound } from "next/navigation";
import { UniversalDisclaimerPreviewClient } from "@/components/dev/UniversalDisclaimerPreviewClient";

export const dynamic = "force-dynamic";

export default function UniversalDisclaimerDevPreviewPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  return <UniversalDisclaimerPreviewClient />;
}
