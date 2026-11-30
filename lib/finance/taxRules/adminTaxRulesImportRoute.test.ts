import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const routePath = new URL("../../../app/api/admin/tax-rules/import/route.ts", import.meta.url);
const servicePath = new URL("./adminTaxRulesCandidateImport.ts", import.meta.url);
const componentPath = new URL("../../../components/admin/AdminTaxRulesManagement.tsx", import.meta.url);

describe("Admin tax-rules candidate import route", () => {
  it("authorizes server-side before import processing and derives the actor from the session", async () => {
    const source = await readFile(routePath, "utf8");
    const authorization = source.indexOf("const actor = await requireAdmin()");
    const importCall = source.indexOf("importAdminTaxRulesCandidateUpload(request, actor.profile.clerk_user_id)");
    assert.ok(authorization >= 0);
    assert.ok(importCall >= 0);
    assert.ok(authorization < importCall);
  });

  it("uses only the immutable import RPC and has no automatic publish, archive, or verification action", async () => {
    const source = await readFile(servicePath, "utf8");
    assert.ok(source.includes('.rpc("import_finance_tax_ruleset"'));
    assert.equal(source.includes('.rpc("publish_finance_tax_ruleset"'), false);
    assert.equal(source.includes('.rpc("archive_finance_tax_ruleset"'), false);
    assert.equal(source.includes('.rpc("record_finance_tax_ruleset'), false);
    assert.equal(source.includes(".from("), false);
  });

  it("returns a safe generic error without database diagnostics", async () => {
    const source = await readFile(routePath, "utf8");
    assert.ok(source.includes('errorCode: "IMPORT_FAILED"'));
    assert.ok(source.includes('errorMessage: "Unable to import the tax-rules candidate."'));
    assert.equal(source.includes("errorMessage: error instanceof Error ? error.message"), false);
  });

  it("refreshes the immutable candidate list rather than retrying or overwriting on a duplicate", async () => {
    const source = await readFile(componentPath, "utf8");
    const duplicateHandling = source.indexOf('payload.errorCode === "IMPORT_DUPLICATE"');
    const refresh = source.indexOf("await loadList()", duplicateHandling);
    assert.ok(duplicateHandling >= 0);
    assert.ok(refresh > duplicateHandling);
    assert.ok(source.includes("already exists. The ruleset list has been refreshed"));
  });
});