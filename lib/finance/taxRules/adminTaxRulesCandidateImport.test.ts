import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { hashCanonicalTaxRuleset } from "./canonical";
import {
  AdminTaxRulesCandidateImportError,
  mapCandidateImportRpcError,
  prepareCandidateImport,
} from "./adminTaxRulesCandidateImport";
import { validateCanonicalTaxRuleset } from "./validate";

const packetPath = new URL("./packets/us-w2-income-payroll-2026.json", import.meta.url);

describe("Admin tax-rules immutable candidate import", () => {
  it("independently revalidates the original packet and prepares only an imported candidate payload", async () => {
    const bytes = new Uint8Array(await readFile(packetPath));
    const packet = JSON.parse(await readFile(packetPath, "utf8"));
    const validation = validateCanonicalTaxRuleset(packet);
    assert.equal(validation.ok, true);
    const prepared = prepareCandidateImport({
      filename: "reviewed-2026.json",
      bytes,
      approvedCanonicalSha256: hashCanonicalTaxRuleset(validation.value!),
    });
    assert.equal(prepared.ruleset.taxYear, 2026);
    assert.match(prepared.sourceSha256, /^[a-f0-9]{64}$/);
    assert.equal(prepared.validationReport.structuralValidation instanceof Object, true);
    assert.equal((prepared.validationReport.structuralValidation as { status: string }).status, "passed");
  });

  it("rejects a file whose canonical hash no longer matches the approved preview", async () => {
    const raw = JSON.parse(await readFile(packetPath, "utf8")) as { version: string };
    const original = JSON.parse(await readFile(packetPath, "utf8"));
    const originalValidation = validateCanonicalTaxRuleset(original);
    assert.equal(originalValidation.ok, true);
    raw.version = "2026.2";
    assert.throws(
      () => prepareCandidateImport({
        filename: "changed.json",
        bytes: new TextEncoder().encode(JSON.stringify(raw)),
        approvedCanonicalSha256: hashCanonicalTaxRuleset(originalValidation.value!),
      }),
      (error: unknown) => error instanceof AdminTaxRulesCandidateImportError && error.code === "IMPORT_PREVIEW_STALE",
    );
  });

  it("rejects invalid packets even if the caller presents a hash", async () => {
    const raw = JSON.parse(await readFile(packetPath, "utf8")) as { rulesetKey: string };
    raw.rulesetKey = "invalid";
    assert.throws(
      () => prepareCandidateImport({
        filename: "invalid.json",
        bytes: new TextEncoder().encode(JSON.stringify(raw)),
        approvedCanonicalSha256: "a".repeat(64),
      }),
      (error: unknown) => error instanceof AdminTaxRulesCandidateImportError && error.code === "IMPORT_PREVIEW_STALE",
    );
  });

  it("maps duplicate and missing import RPC failures safely", () => {
    assert.throws(
      () => mapCandidateImportRpcError({ code: "23505", message: "duplicate key" }),
      (error: unknown) => error instanceof AdminTaxRulesCandidateImportError && error.code === "IMPORT_DUPLICATE" && error.status === 409,
    );
    assert.throws(
      () => mapCandidateImportRpcError({ code: "PGRST202", message: "Could not find the function" }),
      (error: unknown) => error instanceof AdminTaxRulesCandidateImportError && error.code === "IMPORT_RPC_NOT_DEPLOYED" && error.status === 503,
    );
  });
});