import Link from "next/link";
import { FINANCE_PASSIVE_DISCLOSURES } from "@/lib/finance/legal/financeDisclaimer";
import styles from "./FinanceDisclosuresSection.module.css";

function renderClauseBody(body: string, termsPath: string) {
  const linkLabel = "Terms of Use";
  const index = body.lastIndexOf(linkLabel);
  if (index === -1) {
    return body;
  }
  return (
    <>
      {body.slice(0, index)}
      <Link href={termsPath} className={styles.termsLink}>
        {linkLabel}
      </Link>
      {body.slice(index + linkLabel.length)}
    </>
  );
}

/**
 * IMMIFIN-LEGAL-002 — Permanent, non-blocking Finance legal disclosure section
 * displayed at the bottom of the Finance landing page (`/finance`) immediately
 * above the common site footer.
 */
export function FinanceDisclosuresSection() {
  return (
    <section
      className={styles.section}
      aria-labelledby="finance-disclosures-heading"
    >
      <div className={styles.inner}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Legal Disclosures</p>
          <h2 id="finance-disclosures-heading" className={styles.heading}>
            {FINANCE_PASSIVE_DISCLOSURES.heading}
          </h2>
        </header>

        <div className={styles.grid}>
          {FINANCE_PASSIVE_DISCLOSURES.clauses.map((clause) => (
            <article key={clause.id} className={styles.clause}>
              <h3 className={styles.clauseHeading}>{clause.heading}</h3>
              <p className={styles.clauseBody}>
                {renderClauseBody(clause.body, FINANCE_PASSIVE_DISCLOSURES.termsPath)}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
