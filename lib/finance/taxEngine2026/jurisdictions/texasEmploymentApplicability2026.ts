import type { TaxComponentApplicability, W2EmploymentApplicabilityInput } from "../contracts";
import { employmentInputOrUnknown } from "../employmentApplicability";

const unresolvedPrivateReason = "Texas evidence excludes employer-paid unemployment and ordinary voluntary benefits, but does not yet establish exhaustive statewide employee-payroll coverage for ordinary private-sector W-2 employment.";
const unresolvedFederalReason = "Texas evidence does not establish complete employee-payroll treatment for federal-government W-2 employment.";
const publicFactReason = "State/local government employment requires employer and retirement-system or mandatory-plan facts before Texas employee-payroll applicability can be assessed.";
const unresolvedPublicReason = "Texas public-employer or retirement-system-specific employee-payroll treatment remains unverified after the supplied employment facts are considered.";
const unknownReason = "Employment classification is unknown; Texas employee-payroll applicability cannot qualify for a private-sector exemption by omission.";

/**
 * Scenario analysis for the still-UNAVAILABLE Texas statewide employee-payroll component.
 * It does not change the Texas evidence packet, component coverage, or production acceptance gate.
 */
export function evaluateTexas2026StateEmployeePayrollApplicability(employmentInput: W2EmploymentApplicabilityInput | undefined): TaxComponentApplicability {
  const employment = employmentInputOrUnknown(employmentInput);
  switch (employment.classification) {
    case "PRIVATE_SECTOR_W2":
      return { status: "APPLICABILITY_UNRESOLVED", employmentClassification: employment.classification, reason: unresolvedPrivateReason };
    case "FEDERAL_GOVERNMENT_W2":
      return { status: "APPLICABILITY_UNRESOLVED", employmentClassification: employment.classification, reason: unresolvedFederalReason };
    case "STATE_OR_LOCAL_GOVERNMENT_W2": {
      const employerType = employment.facts?.employerFacts?.publicEmployerType;
      const retirementMembership = employment.facts?.planFacts?.retirementSystemMembership;
      const mandatoryContributionPlan = employment.facts?.planFacts?.mandatoryEmployeeContributionPlan;
      if (employerType === undefined || retirementMembership === undefined || mandatoryContributionPlan === undefined) {
        return { status: "APPLICABLE_MISSING_REQUIRED_INPUTS", employmentClassification: employment.classification, reason: publicFactReason };
      }
      return { status: "APPLICABILITY_UNRESOLVED", employmentClassification: employment.classification, reason: unresolvedPublicReason };
    }
    case "OTHER_OR_UNKNOWN":
      return { status: "APPLICABILITY_UNRESOLVED", employmentClassification: employment.classification, reason: unknownReason };
  }
}