import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const routePath = new URL("../../../app/api/admin/tax-rules/[rulesetId]/publish/route.ts", import.meta.url);
const servicePath = new URL("./adminTaxRulesPublication.ts", import.meta.url);
const componentPath = new URL("../../../components/admin/AdminTaxRulesManagement.tsx", import.meta.url);

describe("Admin tax-rules publication route", () => {
  it("authorizes before server-side publication eligibility processing and derives the actor from the session", async () => {
    const source = await readFile(routePath, "utf8");
    const authorization = source.indexOf("const actor = await requireAdmin()");
    const publish = source.indexOf("publishedByClerkUserId: actor.profile.clerk_user_id");
    assert.ok(authorization >= 0);
    assert.ok(publish > authorization);
  });

  it("rechecks candidate, current verification, immutable hashes, and findings before only the migration-027 publication RPC", async () => {
    const source = await readFile(servicePath, "utf8");
    assert.ok(source.includes("assertAdminTaxRulesetPublicationEligible"));
    assert.ok(source.includes("getAdminTaxRuleset(id)"));
    assert.ok(source.includes("listAdminTaxRulesetVerifications"));
    assert.ok(source.includes("current.canonicalSha256 !== ruleset.canonicalSha256"));
    assert.ok(source.includes("current.sourceSha256 !== ruleset.sourceSha256"));
    assert.ok(source.includes("evidence.findings.length > 0"));
    assert.ok(source.includes('.rpc("publish_finance_tax_ruleset"'));
    assert.equal(source.includes('.rpc("import_finance_tax_ruleset"'), false);
    assert.equal(source.includes('.rpc("record_finance_tax_ruleset_source_verification"'), false);
    assert.equal(source.includes(".from("), false);
  });

  it("requires a controlled confirmation and describes calculator impact and replacement behavior", async () => {
    const source = await readFile(componentPath, "utf8");
    assert.ok(source.includes("Publish tax ruleset?"));
    assert.ok(source.includes("Confirm Publish Ruleset"));
    assert.ok(source.includes("changes the active Finance calculator rules"));
    assert.ok(source.includes("archives it and preserves historical IDs and Saved Scenario provenance"));
    assert.ok(source.includes("reviewed the cited official government sources"));
  });

  it("returns a safe generic publication error", async () => {
    const source = await readFile(routePath, "utf8");
    assert.ok(source.includes('errorCode: "PUBLICATION_FAILED"'));
    assert.ok(source.includes('errorMessage: "Unable to publish the tax ruleset."'));
  });
});