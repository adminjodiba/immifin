import { Ds2PublicPageShell } from "@/components/ds2/Ds2PublicPageShell";
import { TermsOfServiceContent } from "@/components/legal/TermsOfServiceContent";
import { TERMS_OF_SERVICE_DOCUMENT } from "@/lib/legal/termsOfService";
import { createMetadata } from "@/lib/metadata";

export const metadata = createMetadata({
  title: TERMS_OF_SERVICE_DOCUMENT.title,
  description: "Immifin terms of service — the rules and guidelines for using our website and tools.",
  path: TERMS_OF_SERVICE_DOCUMENT.path,
});

export default function TermsPage() {
  return (
    <Ds2PublicPageShell
      eyebrow="Legal"
      title={TERMS_OF_SERVICE_DOCUMENT.title}
      description={TERMS_OF_SERVICE_DOCUMENT.lastUpdatedLabel}
      layout="reading"
    >
      <TermsOfServiceContent />
    </Ds2PublicPageShell>
  );
}
