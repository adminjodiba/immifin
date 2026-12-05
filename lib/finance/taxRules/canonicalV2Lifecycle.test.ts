import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  calculateTakeHomePay,
  calculateTakeHomePayWithTrustedAuthorizationProvider,
} from "@/lib/finance/takeHomePay/calculate";
import { createSyntheticV2StateAuthorizationProvider } from "@/lib/finance/takeHomePay/stateIncomeTaxAuthorization.fixture";
import {
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
  createCanonicalTaxRulesetV2,
} from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import { US_STATE_AND_DC_CODES } from "@/lib/finance/taxEngine2026/contracts";
import {
  ADMIN_TAX_RULES_UPLOAD_MAX_BYTES,
  previewTaxRulesetJson,
} from "./adminTaxRulesUploadPreview";
import { prepareCandidateImport } from "./adminTaxRulesCandidateImport";
import {
  deriveOfficialSourceVerificationStatus,
  hashOfficialSourceEvidenceReport,
  validateOfficialSourceEvidenceReport,
} from "./adminTaxRulesSourceVerification";
import { hashCanonicalTaxRuleset } from "./canonical";
import { reviewed2026TaxRulesetImport } from "./reviewed2026Seed";
import { toTakeHomePayTaxRuleset } from "./toTakeHomePayRuleset";
import {
  TAX_RULESET_SCHEMA_VERSION_V2,
  type AnnualStateIncomeTaxParameterPacket,
  type CanonicalTaxRulesetV2,
} from "./types";
import { validateCanonicalTaxRuleset } from "./validate";

const cents = (value: number) => value as MoneyCents;

function build2026V2Ruleset(): CanonicalTaxRulesetV2 {
  const seed = reviewed2026TaxRulesetImport();
  assert.equal(seed.ruleset.schemaVersion, 1);
  return createCanonicalTaxRulesetV2(
    {
      ...seed.ruleset,
      id: "us-w2-income-payroll-2026-v2",
      version: "2026.2-v2",
    },
    PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
  );
}

function buildSynthetic2027V2Ruleset(): CanonicalTaxRulesetV2 {
  const base2026 = build2026V2Ruleset();
  const packets2027: AnnualStateIncomeTaxParameterPacket[] = base2026.stateIncomeTaxRulesets.map(
    (packet) => {
      if (packet.stateCode === "IL") {
        // Synthetic 2027 CPI-indexed exemption ($3,000 instead of 2026 $2,925)
        return {
          ...packet,
          taxYear: 2027,
          dependentExemptionCents: cents(300_000),
          personalExemptionByStatus: {
            single: cents(300_000),
            marriedFilingJointly: cents(600_000),
            marriedFilingSeparately: cents(300_000),
            headOfHousehold: cents(300_000),
          },
        };
      }
      return {
        ...packet,
        taxYear: 2027,
      };
    },
  );
  return {
    ...base2026,
    id: "us-w2-income-payroll-2027-v2",
    taxYear: 2027,
    version: "2027.1-v2",
    effectiveStart: "2027-01-01",
    effectiveEnd: "2027-12-31",
    stateIncomeTaxRulesets: packets2027,
  };
}

describe("FIN-01-ARCH-001 — Complete CanonicalTaxRuleset V2 Lifecycle & Runtime Evaluator Integration", () => {
  it("validates, previews, prepares immutable import, and verifies a full 51-jurisdiction V2 JSON packet within upload limits", async () => {
    const v2Ruleset = build2026V2Ruleset();
    assert.equal(v2Ruleset.schemaVersion, TAX_RULESET_SCHEMA_VERSION_V2);
    assert.equal(v2Ruleset.stateIncomeTaxRulesets.length, 51);

    const coveredCodes = new Set(v2Ruleset.stateIncomeTaxRulesets.map((p) => p.stateCode));
    for (const code of US_STATE_AND_DC_CODES) {
      assert.equal(coveredCodes.has(code), true, `Missing 2026 V2 parameter packet for ${code}`);
    }

    // All 51 provisional packets must remain strictly unattested and NOT_AUTHORIZED.
    for (const packet of v2Ruleset.stateIncomeTaxRulesets) {
      assert.equal(packet.runtimeAuthorization, "NOT_AUTHORIZED", `${packet.stateCode} must remain NOT_AUTHORIZED`);
      assert.equal(packet.reviewerAttested, false, `${packet.stateCode} must remain unattested`);
    }

    const bytes = new TextEncoder().encode(JSON.stringify(v2Ruleset, null, 2));
    assert.equal(
      bytes.byteLength < ADMIN_TAX_RULES_UPLOAD_MAX_BYTES,
      true,
      `51-jurisdiction V2 JSON (${bytes.byteLength} bytes) must fit comfortably within 1 MiB admin upload limit`,
    );

    // 1. Admin Upload Preview & Structural Validation
    const preview = await previewTaxRulesetJson({
      filename: "us-w2-income-payroll-2026-v2.json",
      bytes,
      includeComparison: false,
    });
    assert.equal(preview.valid, true, `Expected valid V2 preview; errors: ${JSON.stringify(preview.errors)}`);
    assert.equal(preview.ruleset?.schemaVersion, 2);
    assert.equal(preview.canonicalSha256, hashCanonicalTaxRuleset(v2Ruleset));

    // 2. Immutable Candidate Import Preparation (exact canonical SHA-256 verification)
    const prepared = prepareCandidateImport({
      filename: "us-w2-income-payroll-2026-v2.json",
      bytes,
      approvedCanonicalSha256: preview.canonicalSha256!,
    });
    assert.equal(prepared.ruleset.schemaVersion, 2);
    assert.equal(prepared.canonicalSha256, preview.canonicalSha256);

    // Tampered hash must be rejected fail-closed
    assert.throws(
      () =>
        prepareCandidateImport({
          filename: "us-w2-income-payroll-2026-v2.json",
          bytes,
          approvedCanonicalSha256: "0".repeat(64),
        }),
      /does not match the approved preview/i,
    );

    // 3. Official-Source Verification Evidence Contract
    const evidence = validateOfficialSourceEvidenceReport({
      summary: "Verified 2026 CanonicalTaxRuleset V2 federal/payroll parameters and 51 provisional NOT_AUTHORIZED state packets.",
      methodology: "Cross-checked federal Rev. Proc. 2025-32 and verified zero unauthorized state activations.",
      reviewedSources: v2Ruleset.sources.map((s) => ({
        authority: s.authority,
        title: s.title,
        citation: s.citation,
        url: s.url,
        publishedDate: s.publishedDate,
      })),
      findings: [],
    });
    assert.equal(deriveOfficialSourceVerificationStatus(evidence), "passed");
    assert.match(hashOfficialSourceEvidenceReport(evidence), /^[0-9a-f]{64}$/);

    // 4. Runtime Resolution (`toTakeHomePayTaxRuleset`) preserves all 51 V2 state packets
    const runtimeRuleset = toTakeHomePayTaxRuleset(prepared.ruleset);
    assert.equal(runtimeRuleset.year, 2026);
    assert.equal(runtimeRuleset.stateIncomeTaxRulesets?.length, 51);
  });

  it("retains fail-closed state-tax authorization gates when a V2 ruleset is resolved at runtime", () => {
    const v2Ruleset = build2026V2Ruleset();
    const runtimeRuleset = toTakeHomePayTaxRuleset(v2Ruleset);

    // Normal runtime (publishedTrustedTaxAuthorizationProvider) keeps ALL 51 state income taxes UNAVAILABLE
    const defaultResult = calculateTakeHomePay(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "IL",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: cents(100_000_00),
      },
      { rulesetOverride: runtimeRuleset },
    );
    assert.equal(defaultResult.status, "ok");
    if (defaultResult.status !== "ok") return;
    assert.equal(defaultResult.value.stateIncomeTaxCents, null);
    assert.equal(defaultResult.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");

    // Even if a trusted provider authorizes IL, a V2 packet marked NOT_AUTHORIZED still fails closed
    const providerAuthorizingIl = createSyntheticV2StateAuthorizationProvider(runtimeRuleset, ["IL"]);
    const blockedByPacketGate = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "IL",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: cents(100_000_00),
      },
      providerAuthorizingIl,
      runtimeRuleset,
    );
    assert.equal(blockedByPacketGate.status, "ok");
    if (blockedByPacketGate.status !== "ok") return;
    assert.equal(blockedByPacketGate.value.stateIncomeTaxCents, null);
    assert.equal(blockedByPacketGate.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
  });

  it("evaluates double-authorized 2026 and synthetic 2027 V2 rulesets through the reusable annual evaluator without code changes and without cross-year leakage", () => {
    const synthetic2027 = buildSynthetic2027V2Ruleset();
    // Promote only IL, TX, SC, AZ in this isolated test fixture (never in production data)
    const authorized2027V2: CanonicalTaxRulesetV2 = {
      ...synthetic2027,
      stateIncomeTaxRulesets: synthetic2027.stateIncomeTaxRulesets.map((packet) =>
        packet.stateCode === "IL" || packet.stateCode === "TX" || packet.stateCode === "SC" || packet.stateCode === "AZ"
          ? { ...packet, runtimeAuthorization: "AUTHORIZED" as const, reviewerAttested: true }
          : packet,
      ),
    };
    const validation = validateCanonicalTaxRuleset(authorized2027V2);
    assert.equal(validation.ok, true, "Attested 2027 V2 fixture must validate structurally");
    if (!validation.ok) return;

    const runtime2027 = toTakeHomePayTaxRuleset(validation.value);
    const fixtureProvider = createSyntheticV2StateAuthorizationProvider(runtime2027, ["IL", "TX", "SC", "AZ"]);

    const ilInput = {
      taxYear: 2027, filingStatus: "single", stateCode: "IL",
      fullYearResidentConfirmed: true, earner1AnnualW2IncomeCents: cents(100_000_00),
    } as const;
    for (const blockedRuleset of [
      // Same identity with a changed canonical payload must have a different digest.
      toTakeHomePayTaxRuleset(synthetic2027),
      { ...runtime2027, canonicalSha256: undefined },
      { ...runtime2027, stateIncomeTaxRulesets: [] },
      {
        ...runtime2027,
        stateIncomeTaxRulesets: runtime2027.stateIncomeTaxRulesets?.map((packet) =>
          packet.stateCode === "IL" ? { ...packet, evidencePacketSha256: "f".repeat(64) } : packet),
      },
    ]) {
      const blocked = calculateTakeHomePayWithTrustedAuthorizationProvider(ilInput, fixtureProvider, blockedRuleset);
      assert.equal(blocked.status, "ok");
      if (blocked.status === "ok") assert.equal(blocked.value.stateIncomeTaxCents, null);
    }
    for (const jurisdiction of ["IL", "TX"] as const) {
      const historical = calculateTakeHomePayWithTrustedAuthorizationProvider(
        { ...ilInput, stateCode: jurisdiction, taxYear: 2026 }, fixtureProvider,
      );
      const unchanged = calculateTakeHomePay({ ...ilInput, stateCode: jurisdiction, taxYear: 2026 });
      assert.deepEqual(historical, unchanged);
    }

    // IL 2027 uses the 2027 $3,000 personal exemption: ($100,000 - $3,000) * 4.95% = $4,801.50
    const il2027 = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2027,
        filingStatus: "single",
        stateCode: "IL",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: cents(100_000_00),
      },
      fixtureProvider,
      runtime2027,
    );
    assert.equal(il2027.status, "ok");
    if (il2027.status !== "ok") return;
    assert.equal(il2027.value.stateIncomeTaxCents, 4_801_50);
    assert.equal(il2027.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED");

    // TX 2027 evaluates as NOT_APPLICABLE ($0)
    const tx2027 = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2027,
        filingStatus: "single",
        stateCode: "TX",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: cents(100_000_00),
      },
      fixtureProvider,
      runtime2027,
    );
    assert.equal(tx2027.status, "ok");
    if (tx2027.status !== "ok") return;
    assert.equal(tx2027.value.stateIncomeTaxCents, 0);
    assert.equal(tx2027.value.taxComponentAvailability.stateIncomeTax.availability, "NOT_APPLICABLE");

    // SC 2027 preserves statutory dependent fail-closed guard even when authorized
    const sc2027WithDep = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2027,
        filingStatus: "single",
        stateCode: "SC",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: cents(100_000_00),
        qualifyingChildrenUnder17: 1,
      },
      fixtureProvider,
      runtime2027,
    );
    assert.equal(sc2027WithDep.status, "ok");
    if (sc2027WithDep.status !== "ok") return;
    assert.equal(sc2027WithDep.value.stateIncomeTaxCents, null);
    assert.equal(sc2027WithDep.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");

    // AZ 2027 (synthetic double-authorized test fixture only): applies nonrefundable dependent credit from existing Calculator #1 age-bucket inputs
    const az2027Mixed = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2027,
        filingStatus: "marriedFilingJointly",
        stateCode: "AZ",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: cents(150_000_00),
        qualifyingChildrenUnder17: 2,
        otherQualifyingDependents: 1,
        dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
      },
      fixtureProvider,
      runtime2027,
    );
    assert.equal(az2027Mixed.status, "ok");
    if (az2027Mixed.status !== "ok") return;
    // ($150,000 - $32,200) * 2.5% = $2,945.00 - (2 * $125 + 1 * $25 = $275.00) = $2,670.00
    assert.equal(az2027Mixed.value.stateIncomeTaxCents, 2_670_00);
    assert.equal(az2027Mixed.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED");

    // CA 2027 does NOT silently reuse 2026 CA SDI/PFL 1.3% rate
    const ca2027 = calculateTakeHomePayWithTrustedAuthorizationProvider(
      {
        taxYear: 2027,
        filingStatus: "single",
        stateCode: "CA",
        fullYearResidentConfirmed: true,
        earner1AnnualW2IncomeCents: cents(100_000_00),
      },
      fixtureProvider,
      runtime2027,
    );
    assert.equal(ca2027.status, "ok");
    if (ca2027.status !== "ok") return;
    assert.equal(ca2027.value.stateEmployeePayrollTaxCents, null);
    assert.equal(ca2027.value.taxComponentAvailability.stateEmployeePayrollTax.availability, "UNAVAILABLE");
  });
});
