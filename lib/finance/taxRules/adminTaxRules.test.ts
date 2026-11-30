import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertAdminTaxRulesetId,
  isMissingAdminTaxRulesReadContract,
  mapAdminTaxRulesetListItem,
  parseAdminTaxRulesListInput,
} from "./adminTaxRules";

describe("Admin tax rules read contract", () => {
  it("maps the migration-028 list contract without exposing raw snake_case fields", () => {
    const item = mapAdminTaxRulesetListItem({
      id: "8b4b5f56-7fb1-4f3a-a6b0-7427fb945c4a",
      ruleset_key: "us-w2-income-payroll",
      canonical_ruleset_id: "us-w2-income-payroll-2026",
      tax_year: 2026,
      version: "2026.1",
      schema_version: 1,
      status: "imported",
      canonical_sha256: "canonical-hash",
      source_sha256: "source-hash",
      source_filename: "packet.json",
      imported_at: "2026-01-01T00:00:00Z",
      imported_by_clerk_user_id: "user_1",
      published_at: null,
      published_by_clerk_user_id: null,
      archived_at: null,
      archived_by_clerk_user_id: null,
      superseded_by_ruleset_id: null,
      current_verification_status: "passed",
      current_verification_at: "2026-01-02T00:00:00Z",
      current_verification_evidence_sha256: "evidence-hash",
      current_verification_by_clerk_user_id: "user_2",
    });
    assert.equal(item.taxYear, 2026);
    assert.equal(item.canonicalSha256, "canonical-hash");
    assert.equal(item.currentVerification?.verificationStatus, "passed");
  });

  it("rejects invalid list inputs and invalid ruleset IDs", () => {
    assert.throws(() => parseAdminTaxRulesListInput(new URLSearchParams("limit=101")));
    assert.throws(() => assertAdminTaxRulesetId("not-a-uuid"));
  });

  it("recognizes the missing migration-028 RPC contract", () => {
    assert.equal(isMissingAdminTaxRulesReadContract({ code: "PGRST202", message: "Could not find the function" }), true);
    assert.equal(isMissingAdminTaxRulesReadContract({ code: "42501", message: "permission denied" }), false);
  });
});