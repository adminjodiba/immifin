/**
 * IMMIFIN-LEGAL-002A — Canonical Terms of Service content source.
 *
 * Single source of truth shared by the public `/terms` page and the in-page
 * read-only Terms of Use modal launched from Universal Disclaimer V1.2.
 * Pure, runtime-portable module (safe for Server Components, Client Components,
 * and Cloudflare Workers).
 */

export const TERMS_OF_SERVICE_PATH = "/terms" as const;
export const TERMS_OF_SERVICE_TITLE = "Terms of Service" as const;
export const TERMS_OF_SERVICE_LAST_UPDATED_ISO = "2025-06-22" as const;
export const TERMS_OF_SERVICE_LAST_UPDATED_LABEL = "Last updated: June 22, 2025" as const;
export const TERMS_OF_SERVICE_CONTACT_EMAIL = "info@immifin.com" as const;

export interface TermsOfServiceSection {
  readonly id: string;
  readonly heading: string;
  readonly body: string;
  readonly note?: string;
  readonly contactEmail?: string;
}

export interface TermsOfServiceDocument {
  readonly title: string;
  readonly lastUpdatedIso: string;
  readonly lastUpdatedLabel: string;
  readonly path: string;
  readonly sections: readonly TermsOfServiceSection[];
}

export const TERMS_OF_SERVICE_DOCUMENT: TermsOfServiceDocument = Object.freeze({
  title: TERMS_OF_SERVICE_TITLE,
  lastUpdatedIso: TERMS_OF_SERVICE_LAST_UPDATED_ISO,
  lastUpdatedLabel: TERMS_OF_SERVICE_LAST_UPDATED_LABEL,
  path: TERMS_OF_SERVICE_PATH,
  sections: Object.freeze([
    Object.freeze({
      id: "acceptance-of-terms",
      heading: "Acceptance of Terms",
      body: "By accessing and using Immifin, you agree to be bound by these Terms of Service. If you do not agree, please do not use our website.",
    }),
    Object.freeze({
      id: "educational-purpose",
      heading: "Educational Purpose",
      body: "Immifin provides general information about immigration and finance topics. Our content and calculators are for educational purposes only and do not constitute legal, tax, or financial advice. Always consult qualified professionals for your specific situation.",
    }),
    Object.freeze({
      id: "accuracy-of-information",
      heading: "Accuracy of Information",
      body: "While we strive to keep our content accurate and up to date, immigration laws and financial regulations change frequently. We make no warranties about the completeness or accuracy of any information on this site.",
    }),
    Object.freeze({
      id: "immifin-intelligence",
      heading: "IMMIFIN Intelligence",
      body: "IMMIFIN Intelligence provides informational explanations only. It does not provide legal advice, determine immigration eligibility, predict outcomes, create an attorney-client relationship, or guarantee any immigration result. Outputs may be incomplete or incorrect. Verify important decisions with official sources or a qualified professional. Access may be limited to an invite-only controlled beta.",
      note: "Status: proposed wording for controlled beta — pending Product Owner / legal approval before broader enablement.",
    }),
    Object.freeze({
      id: "intellectual-property",
      heading: "Intellectual Property",
      body: "All content on Immifin, including text, graphics, and logos, is owned by Immifin and protected by applicable intellectual property laws. You may not reproduce or distribute our content without permission.",
    }),
    Object.freeze({
      id: "limitation-of-liability",
      heading: "Limitation of Liability",
      body: "Immifin shall not be liable for any damages arising from your use of this website or reliance on its content. Use of our calculators and guides is at your own risk.",
    }),
    Object.freeze({
      id: "changes-to-terms",
      heading: "Changes to Terms",
      body: "We may update these terms at any time. Continued use of the website after changes constitutes acceptance of the updated terms.",
    }),
    Object.freeze({
      id: "contact",
      heading: "Contact",
      body: "Questions about these terms? Reach us at ",
      contactEmail: TERMS_OF_SERVICE_CONTACT_EMAIL,
    }),
  ]),
});
