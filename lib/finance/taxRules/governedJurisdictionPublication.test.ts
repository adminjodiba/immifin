import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import registry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import { calculateSavedScenarioComparison } from "@/lib/finance/takeHomePay/comparison";
import { validateTakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import { hashCanonicalTaxRuleset } from "./canonical";
import { evaluateGovernedJurisdictionSnapshot } from "./governedJurisdictionPublication";
import { mapPublicationRpcError } from "./adminTaxRulesPublication";
import { toTakeHomePayTaxRuleset } from "./toTakeHomePayRuleset";

const inactive = prepareInactive2026V3EitcCandidateRuleset().ruleset;
const synthetic = {
  ...inactive,
  id: "synthetic-governed-ruleset", version: "fixture-2026.90",
  stateIncomeTaxRulesets: inactive.stateIncomeTaxRulesets.map((packet) => packet.stateCode === "GA"
    ? { ...packet, reviewerAttested: true, runtimeAuthorization: "AUTHORIZED" as const } : packet),
};
const binding = { databaseId: "synthetic-db-id", ruleset: synthetic, canonicalSha256: hashCanonicalTaxRuleset(synthetic) };
const evidence = registry.stateIncomeTaxEvidence.find(({ jurisdiction }) => jurisdiction === "GA")!.evidenceArtifact;
const approval = {
  jurisdiction: "GA", tax_ruleset_id: binding.databaseId, tax_year: 2026, decision: "APPROVED",
  canonical_ruleset_id: synthetic.id, ruleset_version: synthetic.version, canonical_sha256: binding.canonicalSha256,
  evidence_artifact_id: evidence.id, evidence_artifact_path: evidence.path, evidence_sha256: evidence.sha256,
  independent_reviewer_id: "synthetic-reviewer", recorded_by_clerk_user_id: "synthetic-recorder",
  reviewer_decided_at: "2026-12-05T12:00:00Z", recorded_at: "2026-12-05T12:01:00Z",
  reviewer_proof_reference: "fixtures/synthetic-proof", reviewer_proof_sha256: "a".repeat(64),
};
const pending = { jurisdiction: "NC", decision: "PENDING" };
const approvedSnapshot = { verifierReady: true, decisions: [approval, pending] };
const runtimeRuleset = toTakeHomePayTaxRuleset(synthetic);
const input = (stateCode: string) => ({
  taxYear: 2026, filingStatus: "single" as const, stateCode, fullYearResidentConfirmed: true,
  earner1AnnualW2IncomeCents: 10_000_000, earner2AnnualW2IncomeCents: null,
  monthlyHousingCents: 0, monthlyLivingExpensesCents: 0,
  expenseBreakdownCents: { food: 0, transportation: 0, utilities: 0, childcare: 0, healthcare: 0, other: 0 },
});

function calculate(state: string, snapshot: Parameters<typeof evaluateGovernedJurisdictionSnapshot>[1]) {
  const checked = evaluateGovernedJurisdictionSnapshot(binding, snapshot);
  const result = validateTakeHomePaySavingsScenarioInput(input(state), {
    ...binding, ruleset: runtimeRuleset, authorizationProvider: checked.provider,
  }, { tier: "pro" });
  if (!result.ok) assert.fail(result.error);
  return result.result.value;
}

test("accepts partial publication in an isolated fixture and authorizes only the approved packet", () => {
  assert.equal(evaluateGovernedJurisdictionSnapshot(binding, approvedSnapshot).publicationError, null);
  assert.equal(calculate("GA", approvedSnapshot).stateIncomeTaxCents, 424_150);
  assert.equal(calculate("NC", approvedSnapshot).stateIncomeTaxCents, null);
  assert.equal(calculate("CA", approvedSnapshot).stateIncomeTaxCents, null);
  assert.equal(calculate("CA", approvedSnapshot).stateEmployeePayrollTaxCents, 130_000);
});

test("fails closed on missing, pending, rejected, revoked, conflicting, malformed or mismatched approval", () => {
  for (const decisions of [
    [], [{ ...approval, decision: "PENDING" }], [{ ...approval, decision: "REJECTED" }],
    [{ ...approval, decision: "REVOKED" }], [approval, approval],
    [{ ...approval, canonical_sha256: "b".repeat(64) }],
    [{ ...approval, ruleset_version: "different-version" }],
    [{ ...approval, tax_year: 2027 }],
    [{ ...approval, tax_ruleset_id: "wrong-id" }],
    [{ ...approval, evidence_sha256: "c".repeat(64) }],
    [{ ...approval, evidence_artifact_path: "wrong-path" }],
    [{ ...approval, reviewer_proof_sha256: "" }],
    [{ ...approval, independent_reviewer_id: approval.recorded_by_clerk_user_id }],
  ]) {
    const snapshot = { verifierReady: true, decisions };
    assert.equal(evaluateGovernedJurisdictionSnapshot(binding, snapshot).publicationError, "APPROVAL_MISMATCH");
    assert.equal(calculate("GA", snapshot).stateIncomeTaxCents, null);
  }
  assert.equal(evaluateGovernedJurisdictionSnapshot(binding, null).publicationError, "CONTRACT_UNAVAILABLE");
  const down = { ...approvedSnapshot, verifierReady: false };
  assert.equal(evaluateGovernedJurisdictionSnapshot(binding, down).publicationError, "VERIFIER_UNAVAILABLE");
  assert.equal(calculate("GA", down).stateIncomeTaxCents, null);
  const extra = { ...approvedSnapshot, decisions: [...approvedSnapshot.decisions, { jurisdiction: "CA", decision: "APPROVED" }] };
  assert.equal(evaluateGovernedJurisdictionSnapshot(binding, extra).publicationError, "APPROVAL_MISMATCH");
});

test("subsequent evaluation and saved comparisons apply revocation without substituting historical rules", () => {
  const revoked = { verifierReady: true, decisions: [{ ...approval, decision: "REVOKED" }] };
  const before = calculate("GA", approvedSnapshot);
  const after = calculate("GA", revoked);
  assert.equal(after.stateIncomeTaxCents, null);
  assert.equal(after.federalIncomeTaxCents, before.federalIncomeTaxCents);
  assert.equal(after.socialSecurityTaxCents, before.socialSecurityTaxCents);
  assert.equal(after.medicareTaxCents, before.medicareTaxCents);

  const scenarios = ["first", "second"].map((id) => ({
    id, name: id, taxRulesetId: binding.databaseId, input: input("GA"),
    calculation: { rulesetId: synthetic.id, rulesetVersion: synthetic.version, taxYear: 2026 },
  }));
  const rulesets = new Map(scenarios.map(({ id }) => [id, runtimeRuleset]));
  const provider = evaluateGovernedJurisdictionSnapshot(binding, revoked).provider;
  const comparison = calculateSavedScenarioComparison(scenarios, rulesets, new Map(scenarios.map(({ id }) => [id, provider])));
  for (const scenario of comparison.scenarios) {
    assert.equal(scenario.rulesetVersion, synthetic.version);
    assert.equal(scenario.result.stateIncomeTaxCents, null);
  }
});

test("stages the database guard on the existing publication transaction without enabling the verifier", () => {
  const migration = readFileSync(new URL("../../../supabase/migrations/20261206090000_033_finance_tax_ruleset_governed_publication.sql", import.meta.url), "utf8");
  assert.match(migration, /select false;/);
  assert.match(migration, /before update of status on public.finance_tax_rulesets/);
  assert.match(migration, /successor.supersedes_id = review.id/);
  assert.match(migration, /head ->> 'decision' = 'APPROVED'/);
  assert.throws(() => mapPublicationRpcError({ message: "FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH" }), { status: 409 });
  assert.throws(() => mapPublicationRpcError({ message: "FINANCE_JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE" }), { status: 503 });
});

test("enforces server-side calculate API security, stale-response protection, and migration 033 SQL fixture", () => {
  const calculateRoute = readFileSync(new URL("../../../app/api/finance/take-home-pay-savings/calculate/route.ts", import.meta.url), "utf8");
  assert.match(calculateRoute, /await requireUser\(\)/);
  assert.match(calculateRoute, /resolveSubscriptionEntitlement/);
  assert.match(calculateRoute, /canAccessFinanceTakeHomePayDetails/);
  assert.match(calculateRoute, /key !== "input" && key !== "rulesetSha256" && key !== "scenarioId"/);
  assert.match(calculateRoute, /"Cache-Control": "private, no-store"/);

  const calculatorUi = readFileSync(new URL("../../../components/finance/TakeHomePaySavingsCalculator.tsx", import.meta.url), "utf8");
  assert.match(calculatorUi, /new AbortController\(\)/);
  assert.match(calculatorUi, /serverCalculation\?\.request === calculationRequest/);
  assert.match(calculatorUi, /NO_TRUSTED_TAX_AUTHORIZATION/);

  const sqlFixture = readFileSync(new URL("./governedPublication.database.test.sql", import.meta.url), "utf8");
  assert.match(sqlFixture, /FINANCE_JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE/);
  assert.match(sqlFixture, /FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH/);
  assert.match(sqlFixture, /RowExclusiveLock/);
  assert.match(sqlFixture, /JURISDICTION_REVIEW_STALE_HEAD/);
  assert.match(sqlFixture, /rollback;/);
});
