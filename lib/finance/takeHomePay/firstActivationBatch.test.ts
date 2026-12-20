import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { calculateTakeHomePayWithTrustedAuthorizationProvider } from "./calculate";
import { createTrustedPublishedTaxAuthorizationProvider } from "./publishedTrustedTaxAuthorization";
import { summarizeStateLocalTaxes } from "./taxSummary";

const packetSha = {
  AK: "25bda5d0b977c1b672e697cfefe18872816f4ba5a2e48d154c50216402abb13e",
  FL: "2589a2207df6c443bea2b1ea142fa8aad91e5876fd101f74e6c586e335ade0de",
  NV: "2a2acc1a485a5e367254b0a676391becdce5b01c92fb359068e4d68524c5ef3a",
  NH: "0d0e2e08ee3362771019cc46695b48670aff0345d8ee1ecf3fe8306ff5e0d4e7",
  SD: "18784bd153bba85d4f54ccfb4c4b8d2e66d0631ffda42947aa3214090401d566",
  TN: "6be3089645a0c9e677ed55da2a6338a15f22830245637cd6028ede518286e98f",
  TX: "5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b",
  WA: "064bb301d69e18981e47ce02c4a98db485c352e17e14afe3ee0a79ef07b33dc2",
  WY: "2329074512f074b00dafbd0713d5580daa5343ab630290973c7ffc46fa155d27",
} as const;
const texasAcceptanceSha = "54456857b7615bc75a1af56d3843a2a8138e09ede10c17ef4f43460db22eac83";
const states = Object.keys(packetSha) as Array<keyof typeof packetSha>;
const localExclusionStates = new Set(["TX", "WA", "WY"]);
const cents = (value: number) => value as MoneyCents;

const futureApprovedFirstBatchProvider = createTrustedPublishedTaxAuthorizationProvider({
  taxYear: 2026,
  decisions: states.flatMap((jurisdiction) => [
    {
      jurisdiction,
      component: "stateIndividualIncomeTax" as const,
      evidencePacket: { sha256: packetSha[jurisdiction] },
      acceptanceRecord: jurisdiction === "TX" ? { sha256: texasAcceptanceSha } : null,
      reviewerAttestation: { required: true as const, attested: true as const, reviewerId: "isolated-future-publication-fixture", reviewedAt: "2026-11-26T12:00:00.000Z" },
      productionUseAuthorized: true as const,
    },
    ...(localExclusionStates.has(jurisdiction) ? [{
      jurisdiction,
      component: "localIndividualIncomeTax" as const,
      evidencePacket: { sha256: packetSha[jurisdiction] },
      acceptanceRecord: jurisdiction === "TX" ? { sha256: texasAcceptanceSha } : null,
      reviewerAttestation: { required: true as const, attested: true as const, reviewerId: "isolated-future-publication-fixture", reviewedAt: "2026-11-26T12:00:00.000Z" },
      productionUseAuthorized: true as const,
    }] : []),
  ]),
});

describe("first state-income exclusion activation batch — isolated future-publication acceptance", () => {
  for (const scenario of [
    { name: "Single $100,000", filingStatus: "single" as const, primary: 10_000_000, second: undefined },
    { name: "MFJ two $180,000 earners", filingStatus: "marriedFilingJointly" as const, primary: 18_000_000, second: 18_000_000 },
    { name: "Single $1,000,000", filingStatus: "single" as const, primary: 100_000_000, second: undefined },
  ]) {
    it(`preserves partial known-tax savings for every proposed exclusion at ${scenario.name}`, () => {
      for (const stateCode of states) {
        const result = calculateTakeHomePayWithTrustedAuthorizationProvider({
          taxYear: 2026,
          filingStatus: scenario.filingStatus,
          stateCode,
          earner1AnnualW2IncomeCents: cents(scenario.primary),
          earner2AnnualW2IncomeCents: scenario.second === undefined ? undefined : cents(scenario.second),
          monthlyHousingCents: cents(0),
          monthlyLivingExpensesCents: cents(0),
        }, futureApprovedFirstBatchProvider);
        assert.equal(result.status, "ok", stateCode);
        if (result.status !== "ok") continue;
        const value = result.value;
        assert.equal(value.taxComponentAvailability.stateIncomeTax.availability, "NOT_APPLICABLE", stateCode);
        assert.equal(value.stateIncomeTaxCents, null, stateCode);
        assert.equal(value.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE", stateCode);
        const expectedStatePayroll = stateCode === "AK" || stateCode === "WA" ? "UNAVAILABLE" : "NOT_APPLICABLE";
        assert.equal(value.taxComponentAvailability.stateEmployeePayrollTax.availability, expectedStatePayroll, stateCode);
        assert.equal(value.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE", stateCode);
        assert.equal(value.completeTotalsAvailable, expectedStatePayroll === "NOT_APPLICABLE", stateCode);
        assert.notEqual(value.annualKnownTaxTakeHomeCents, null, stateCode);
        assert.equal(value.annualKnownTaxSavingsCents, value.annualKnownTaxTakeHomeCents, stateCode);
        const summary = summarizeStateLocalTaxes([
          { availability: value.taxComponentAvailability.stateIncomeTax.availability, annualCents: value.stateIncomeTaxCents },
          { availability: value.taxComponentAvailability.stateEmployeePayrollTax.availability, annualCents: value.stateEmployeePayrollTaxCents },
          { availability: value.taxComponentAvailability.localIncomeTax.availability, annualCents: value.localIncomeTaxCents },
          { availability: value.taxComponentAvailability.localEmployeePayrollTax.availability, annualCents: value.localEmployeePayrollTaxCents },
        ]);
        assert.equal(summary.annualKnownComponentsCents, 0, stateCode);
        assert.equal(summary.hasUnavailableComponents, expectedStatePayroll === "UNAVAILABLE", stateCode);
      }
    });
  }
});