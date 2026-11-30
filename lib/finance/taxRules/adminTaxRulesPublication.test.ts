import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AdminTaxRulesPublicationError, mapPublicationRpcError } from "./adminTaxRulesPublication";

describe("Admin tax-rules publication", () => {
  it("maps missing publication RPC and lifecycle eligibility failures safely", () => {
    assert.throws(
      () => mapPublicationRpcError({ code: "PGRST202", message: "Could not find the function" }),
      (error: unknown) => error instanceof AdminTaxRulesPublicationError && error.code === "PUBLICATION_RPC_NOT_DEPLOYED" && error.status === 503,
    );
    assert.throws(
      () => mapPublicationRpcError({ code: "22000", message: "FINANCE_TAX_RULESET_OFFICIAL_SOURCE_VERIFICATION_REQUIRED" }),
      (error: unknown) => error instanceof AdminTaxRulesPublicationError && error.code === "VERIFICATION_REQUIRED" && error.status === 409,
    );
    assert.throws(
      () => mapPublicationRpcError({ code: "22000", message: "FINANCE_TAX_RULESET_OFFICIAL_SOURCE_VERIFICATION_UNRESOLVED" }),
      (error: unknown) => error instanceof AdminTaxRulesPublicationError && error.code === "VERIFICATION_STALE" && error.status === 409,
    );
  });

  it("maps already-published and concurrent publication conflicts safely", () => {
    assert.throws(
      () => mapPublicationRpcError({ code: "22000", message: "only imported rulesets may be published" }),
      (error: unknown) => error instanceof AdminTaxRulesPublicationError && error.code === "PUBLICATION_CONFLICT",
    );
    assert.throws(
      () => mapPublicationRpcError({ code: "23505", message: "duplicate key during concurrent publish" }),
      (error: unknown) => error instanceof AdminTaxRulesPublicationError && error.code === "PUBLICATION_CONFLICT" && error.status === 409,
    );
  });
});