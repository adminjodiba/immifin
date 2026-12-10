import { Fragment } from "react";
import { TERMS_OF_SERVICE_DOCUMENT } from "@/lib/legal/termsOfService";

type TermsOfServiceContentProps = {
  className?: string;
  headingLevel?: "h2" | "h3";
};

/**
 * Shared read-only renderer for the canonical IMMIFIN Terms of Service document.
 * Reused by both `/terms` and the in-page `TermsOfUseModal` so legal text is
 * never duplicated.
 */
export function TermsOfServiceContent({
  className = "ds2-public-prose",
  headingLevel = "h2",
}: TermsOfServiceContentProps) {
  const Heading = headingLevel;

  return (
    <article className={className}>
      {TERMS_OF_SERVICE_DOCUMENT.sections.map((section) => (
        <Fragment key={section.id}>
          <Heading>{section.heading}</Heading>
          <p>
            {section.body}
            {section.contactEmail ? (
              <>
                <a href={`mailto:${section.contactEmail}`}>{section.contactEmail}</a>.
              </>
            ) : null}
          </p>
          {section.note ? <p className="ds2-public-prose-note">{section.note}</p> : null}
        </Fragment>
      ))}
    </article>
  );
}
