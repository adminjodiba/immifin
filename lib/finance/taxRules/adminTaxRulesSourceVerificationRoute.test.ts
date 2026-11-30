import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const routePath = new URL("../../../app/api/admin/tax-rules/[rulesetId]/verifications/record/route.ts", import.meta.url);
const servicePath = new URL("./adminTaxRulesSourceVerification.ts", import.meta.url);
const componentPath = new URL("../../../components/admin/AdminTaxRulesManagement.tsx", import.meta.url);

describe("Admin tax-rules source verification route", () => {
  it("authorizes before evidence processing and derives reviewer identity from the session", async () => {
    const source = await readFile(routePath, "utf8");
    const authorization = source.indexOf("const actor = await requireAdmin()");
    const parse = source.indexOf("await request.json()");
    const record = source.indexOf("verifiedByClerkUserId: actor.profile.clerk_user_id");
    assert.ok(authorization >= 0);
    assert.ok(parse > authorization);
    assert.ok(record > parse);
  });

  it("uses only migration-027 verification recording and never publishes or archives", async () => {
    const source = await readFile(servicePath, "utf8");
    assert.ok(source.includes('.rpc("record_finance_tax_ruleset_source_verification"'));
    assert.equal(source.includes('.rpc("publish_finance_tax_ruleset"'), false);
    assert.equal(source.includes('.rpc("archive_finance_tax_ruleset"'), false);
    assert.equal(source.includes(".from("), false);
    assert.ok(source.includes("p_canonical_sha256: ruleset.canonicalSha256"));
    assert.ok(source.includes("p_source_sha256: ruleset.sourceSha256"));
  });

  it("requires an explicit confirmation and keeps structural validation, verification, and publication distinct", async () => {
    const source = await readFile(componentPath, "utf8");
    assert.ok(source.includes("Record official-source evidence?"));
    assert.ok(source.includes("Confirm Record Evidence"));
    assert.ok(source.includes("Structural validation"));
    assert.ok(source.includes("Official-source verification"));
    assert.ok(source.includes("This does not publish the ruleset"));
  });

  it("returns a safe generic server error", async () => {
    const source = await readFile(routePath, "utf8");
    assert.ok(source.includes('errorCode: "VERIFICATION_FAILED"'));
    assert.ok(source.includes('errorMessage: "Unable to record official-source verification evidence."'));
  });
});