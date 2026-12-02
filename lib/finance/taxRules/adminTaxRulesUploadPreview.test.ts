import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import {
  PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
  createCanonicalTaxRulesetV2,
} from "@/lib/finance/taxEngine2026/annualStateTaxEvaluator";
import { summarizeV2Jurisdictions } from "./adminTaxRulesTypes";
import { hashCanonicalTaxRuleset } from "./canonical";
import { reviewed2026TaxRulesetImport } from "./reviewed2026Seed";
import {
  ADMIN_TAX_RULES_UPLOAD_MAX_BYTES,
  AdminTaxRulesUploadError,
  previewTaxRulesetJson,
} from "./adminTaxRulesUploadPreview";
import { validateCanonicalTaxRuleset } from "./validate";

const packetPath = new URL("./packets/us-w2-income-payroll-2026.json", import.meta.url);

describe("Admin tax-rules JSON upload preview", () => {
  it("validates the canonical packet and calculates independent source/canonical hashes", async () => {
    const bytes = new Uint8Array(await readFile(packetPath));
    const preview = await previewTaxRulesetJson({ filename: "2026.json", bytes, includeComparison: false });
    assert.equal(preview.valid, true);
    assert.equal(preview.errors.length, 0);
    assert.match(preview.sourceSha256, /^[a-f0-9]{64}$/);
    assert.match(preview.canonicalSha256 ?? "", /^[a-f0-9]{64}$/);
    assert.equal(preview.officialSourceVerification.status, "not_verified");
    assert.equal(preview.comparison?.available, false);
    assert.equal(preview.canonicalSha256, hashCanonicalTaxRuleset(preview.ruleset!));
  });

  it("returns field-specific errors for a malformed ruleset packet", async () => {
    const raw = JSON.parse(await readFile(packetPath, "utf8")) as Record<string, unknown>;
    raw.rulesetKey = "unsupported-ruleset";
    const preview = await previewTaxRulesetJson({ filename: "bad.json", bytes: new TextEncoder().encode(JSON.stringify(raw)), includeComparison: false });
    assert.equal(preview.valid, false);
    assert.ok(preview.errors.some((error) => error.path === "$.rulesetKey"));
    assert.equal(preview.canonicalSha256, null);
  });

  it("rejects malformed JSON and over-limit uploads safely", async () => {
    const malformed = await previewTaxRulesetJson({ filename: "bad.json", bytes: new TextEncoder().encode("{bad"), includeComparison: false });
    assert.equal(malformed.valid, false);
    assert.equal(malformed.errors[0]?.path, "$");
    await assert.rejects(
      () => previewTaxRulesetJson({ filename: "large.json", bytes: new Uint8Array(ADMIN_TAX_RULES_UPLOAD_MAX_BYTES + 1), includeComparison: false }),
      AdminTaxRulesUploadError,
    );
  });

  it("keeps existing canonical validation as the authority", async () => {
    const raw = JSON.parse(await readFile(packetPath, "utf8")) as { federalIncomeTax: { bracketsByStatus: { single: Array<{ upToCents: number | null }> } } };
    raw.federalIncomeTax.bracketsByStatus.single[0]!.upToCents = null;
    const validation = validateCanonicalTaxRuleset(raw);
    assert.equal(validation.ok, false);
  });

  it("summarizes V2 jurisdictions dynamically while returning null for V1 and preserving V1 preview separation in AdminTaxRulesManagement", async () => {
    const v1Seed = reviewed2026TaxRulesetImport();
    assert.equal(v1Seed.ruleset.schemaVersion, 1);
    assert.equal(summarizeV2Jurisdictions(v1Seed.ruleset), null);
    assert.equal(summarizeV2Jurisdictions(null), null);

    // Unattested / unauthorized 51-jurisdiction V2 packet
    const v2Base = createCanonicalTaxRulesetV2(
      { ...v1Seed.ruleset, id: "us-w2-income-payroll-2026-v2-summary", version: "2026.2-v2" },
      PROVISIONAL_2026_STATE_PARAMETER_PACKETS,
    );
    const preview = await previewTaxRulesetJson({
      filename: "2026-v2.json",
      bytes: new TextEncoder().encode(JSON.stringify(v2Base)),
      includeComparison: false,
    });
    assert.equal(preview.valid, true);
    assert.deepEqual(summarizeV2Jurisdictions(preview.ruleset), {
      structurallyValidatedCount: 51,
      reviewerAttestedCount: 0,
      runtimeAuthorizedCount: 0,
    });

    // Dynamic counts with mixed attested & runtime-authorized states
    const mixedPackets = v2Base.stateIncomeTaxRulesets.map((packet, idx) =>
      idx === 0
        ? {
            ...packet,
            reviewerAttested: true,
            runtimeAuthorization: "AUTHORIZED" as const,
            evidencePacketSha256: "a".repeat(64),
          }
        : idx === 1
          ? {
              ...packet,
              reviewerAttested: true,
              runtimeAuthorization: "NOT_AUTHORIZED" as const,
              evidencePacketSha256: "b".repeat(64),
            }
          : packet,
    );
    assert.deepEqual(
      summarizeV2Jurisdictions({ ...v2Base, stateIncomeTaxRulesets: mixedPackets }),
      {
        structurallyValidatedCount: 51,
        reviewerAttestedCount: 2,
        runtimeAuthorizedCount: 1,
      },
    );

    // UI contract: separates V1 legacy treatments from V2 summary and displays all 3 dynamic labels & distinction copy
    const uiSource = readFileSync(resolve("components/admin/AdminTaxRulesManagement.tsx"), "utf8");
    assert.ok(uiSource.includes("summarizeV2Jurisdictions(uploadPreview.ruleset)"));
    assert.ok(uiSource.includes('data-testid="v2-jurisdiction-summary"'));
    assert.ok(uiSource.includes("Structurally validated jurisdictions"));
    assert.ok(uiSource.includes("Reviewer-attested jurisdictions"));
    assert.ok(uiSource.includes("Runtime-authorized jurisdictions"));
    assert.ok(uiSource.includes("Supported state coverage (V1 legacy wage-tax treatments)"));
    assert.ok(uiSource.includes("It does not establish official-source verification, external reviewer attestation, or runtime calculator authorization."));
  });
});