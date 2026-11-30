import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { hashCanonicalTaxRuleset } from "./canonical";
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
});