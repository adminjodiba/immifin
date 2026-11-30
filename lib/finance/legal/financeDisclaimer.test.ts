import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  FINANCE_DISCLAIMER_CANONICAL_SHA256,
  FINANCE_DISCLAIMER_DOCUMENT,
  FINANCE_DISCLAIMER_VERSION,
  computeFinanceDisclaimerSha256,
  isFinanceDisclaimerAcceptanceCurrent,
  resolveFinanceDisclaimerGateState,
  serializeCanonicalFinanceDisclaimer,
} from "./financeDisclaimer";

describe("FIN-01-LEGAL-001 — Version-Controlled Finance Disclaimer & Terms Contract", () => {
  it("computes deterministic SHA-256 matching node:crypto and pinned canonical hash", async () => {
    const webCryptoHash = await computeFinanceDisclaimerSha256(FINANCE_DISCLAIMER_DOCUMENT);
    const nodeCryptoHash = createHash("sha256")
      .update(serializeCanonicalFinanceDisclaimer(FINANCE_DISCLAIMER_DOCUMENT), "utf8")
      .digest("hex");

    assert.equal(webCryptoHash, nodeCryptoHash);
    assert.match(webCryptoHash, /^[0-9a-f]{64}$/);
    assert.equal(webCryptoHash, FINANCE_DISCLAIMER_CANONICAL_SHA256);
  });

  it("includes mandatory IMMIFIN Finance truthfulness clauses and Terms link", () => {
    assert.equal(FINANCE_DISCLAIMER_DOCUMENT.version, FINANCE_DISCLAIMER_VERSION);
    assert.equal(FINANCE_DISCLAIMER_DOCUMENT.termsPath, "/terms");
    assert.equal(FINANCE_DISCLAIMER_DOCUMENT.status, "DRAFT_PENDING_FOUNDER_LEGAL_APPROVAL");
    const ids = FINANCE_DISCLAIMER_DOCUMENT.clauses.map((c) => c.id);
    assert.deepEqual(ids, [
      "educational-estimates-only",
      "annual-liability-vs-withholding",
      "partial-coverage-never-zero",
      "independent-verification",
    ]);
  });

  it("invalidates acceptance on missing record, outdated version, or content hash drift", async () => {
    const validRecord = {
      version: FINANCE_DISCLAIMER_VERSION,
      contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
      acceptedAtIso: "2026-11-30T12:00:00.000Z",
    };

    assert.equal(isFinanceDisclaimerAcceptanceCurrent(validRecord), true);
    assert.equal(isFinanceDisclaimerAcceptanceCurrent(null), false);
    assert.equal(isFinanceDisclaimerAcceptanceCurrent({ ...validRecord, version: "finance-disclaimer-v0.9.0" }), false);

    const modifiedDoc = {
      ...FINANCE_DISCLAIMER_DOCUMENT,
      summary: `${FINANCE_DISCLAIMER_DOCUMENT.summary} (amended)`,
    };
    const modifiedHash = await computeFinanceDisclaimerSha256(modifiedDoc);
    assert.notEqual(modifiedHash, FINANCE_DISCLAIMER_CANONICAL_SHA256);
    assert.equal(
      isFinanceDisclaimerAcceptanceCurrent(validRecord, FINANCE_DISCLAIMER_VERSION, modifiedHash),
      false,
    );
  });

  it("resolves public vs authenticated gate state and respects IMMIFIN_WRITE_FREEZE safely", () => {
    const validRecord = {
      version: FINANCE_DISCLAIMER_VERSION,
      contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
      acceptedAtIso: "2026-11-30T12:00:00.000Z",
    };

    // Accepted member passes even during write-freeze (read-only verification)
    const acceptedMember = resolveFinanceDisclaimerGateState({
      surface: "authenticated_finance",
      acceptance: validRecord,
      writeFreezeActive: true,
    });
    assert.deepEqual(acceptedMember, {
      status: "ACCEPTED",
      version: FINANCE_DISCLAIMER_VERSION,
      contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
    });

    // Unaccepted member under write-freeze fails closed without attempting DB write
    const frozenMember = resolveFinanceDisclaimerGateState({
      surface: "authenticated_finance",
      acceptance: null,
      writeFreezeActive: true,
    });
    assert.equal(frozenMember.status, "REQUIRED");
    if (frozenMember.status === "REQUIRED") {
      assert.equal(frozenMember.reason, "NOT_ACCEPTED");
      assert.equal(frozenMember.canPersistAcceptance, false);
      assert.equal(frozenMember.writeFreezeBlocked, true);
    }

    // Public visitor can accept via localStorage even during server write-freeze
    const publicVisitor = resolveFinanceDisclaimerGateState({
      surface: "public_calculator",
      acceptance: null,
      writeFreezeActive: true,
    });
    assert.equal(publicVisitor.status, "REQUIRED");
    if (publicVisitor.status === "REQUIRED") {
      assert.equal(publicVisitor.canPersistAcceptance, true);
      assert.equal(publicVisitor.writeFreezeBlocked, false);
    }

    // Content hash mismatch distinguishes hash drift from version mismatch
    const drifted = resolveFinanceDisclaimerGateState({
      surface: "authenticated_finance",
      acceptance: { ...validRecord, contentSha256: "0".repeat(64) },
      writeFreezeActive: false,
    });
    assert.equal(drifted.status, "REQUIRED");
    if (drifted.status === "REQUIRED") {
      assert.equal(drifted.reason, "CONTENT_HASH_MISMATCH");
      assert.equal(drifted.canPersistAcceptance, true);
    }
  });
});
