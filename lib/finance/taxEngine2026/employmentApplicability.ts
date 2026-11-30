import type { EmploymentApplicabilityRequiredFact, TaxComponentApplicability, TaxComponentResult, TaxEmploymentApplicabilityPolicy, W2EmploymentApplicabilityInput, W2EmploymentClassification } from "./contracts";

const UNKNOWN_EMPLOYMENT: W2EmploymentApplicabilityInput = { classification: "OTHER_OR_UNKNOWN" };

/** Omitted employment data remains unknown; callers must never infer private-sector employment. */
export function employmentInputOrUnknown(employment: W2EmploymentApplicabilityInput | undefined): W2EmploymentApplicabilityInput {
  return employment ?? UNKNOWN_EMPLOYMENT;
}

function requiredFactErrors(employment: W2EmploymentApplicabilityInput, requiredFacts: readonly EmploymentApplicabilityRequiredFact[]): readonly string[] {
  return requiredFacts.flatMap((fact) => {
    const facts = fact.scope === "employer" ? employment.facts?.employerFacts : employment.facts?.planFacts;
    return facts?.[fact.key] === undefined ? [`${fact.description} is required.`] : [];
  });
}

/**
 * Evaluates employment scenario only. Evidence completeness and tax calculation
 * remain independently governed by the component's existing coverage fields.
 */
export function evaluateTaxEmploymentApplicability(policy: TaxEmploymentApplicabilityPolicy, employmentInput: W2EmploymentApplicabilityInput | undefined): TaxComponentApplicability {
  const employment = employmentInputOrUnknown(employmentInput);
  const classification = employment.classification;
  if (classification === "OTHER_OR_UNKNOWN") {
    return { status: "APPLICABILITY_UNRESOLVED", employmentClassification: classification, reason: policy.unresolvedUnknownEmploymentReason };
  }
  if (!policy.supportedEmploymentClassifications.includes(classification)) {
    return { status: "OUTSIDE_SUPPORTED_SCOPE", employmentClassification: classification, reason: policy.outOfScopeReason };
  }
  if (policy.legallyNotApplicableEmploymentClassifications.includes(classification)) {
    return { status: "LEGALLY_NOT_APPLICABLE", employmentClassification: classification, reason: null };
  }
  const errors = requiredFactErrors(employment, policy.requiredFactsByEmploymentClassification?.[classification] ?? []);
  if (errors.length) return { status: "APPLICABLE_MISSING_REQUIRED_INPUTS", employmentClassification: classification, reason: errors.join(" ") };
  return { status: "APPLICABLE_CALCULABLE", employmentClassification: classification, reason: null };
}

/** Adds applicability context without altering coverage status or inventing a zero amount. */
export function withTaxEmploymentApplicability(component: TaxComponentResult, applicability: TaxComponentApplicability): TaxComponentResult {
  return { ...component, applicability };
}

export function isLegallyInapplicable(applicability: TaxComponentApplicability | undefined): boolean {
  return applicability?.status === "LEGALLY_NOT_APPLICABLE";
}

export function isApplicabilityCalculable(applicability: TaxComponentApplicability | undefined): boolean {
  return applicability === undefined || applicability.status === "APPLICABLE_CALCULABLE";
}

export function employmentClassificationsFor(earners: readonly Readonly<{ employment?: W2EmploymentApplicabilityInput }>[]): readonly W2EmploymentClassification[] {
  return earners.map((earner) => employmentInputOrUnknown(earner.employment).classification);
}