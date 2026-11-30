import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const routePath = new URL("../../../app/api/admin/tax-rules/preview/route.ts", import.meta.url);

describe("Admin tax-rules preview route authorization", () => {
  it("requires server-side Admin authorization before preview processing", async () => {
    const source = await readFile(routePath, "utf8");
    const authorization = source.indexOf("await requireAdmin()");
    const preview = source.indexOf("await previewAdminTaxRulesUpload(request)");
    assert.ok(authorization >= 0, "preview route must call requireAdmin()");
    assert.ok(preview >= 0, "preview route must invoke the server-side preview service");
    assert.ok(authorization < preview, "requireAdmin() must complete before preview processing");
  });
});