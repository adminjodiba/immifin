import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  FINANCE_DISCLAIMER_CANONICAL_SHA256,
  FINANCE_DISCLAIMER_COVERED_CALCULATORS,
  FINANCE_DISCLAIMER_DOCUMENT,
  FINANCE_DISCLAIMER_RELEASE_GATE,
  FINANCE_DISCLAIMER_VERSION,
  computeFinanceDisclaimerSha256,
  isFinanceDisclaimerAcceptanceCurrent,
  isFinanceDisclaimerActive,
  resolveFinanceDisclaimerGateState,
  serializeCanonicalFinanceDisclaimer,
} from "./financeDisclaimer";

describe("FIN-01-LEGAL-001 — Version-Controlled Finance Disclaimer & Terms Contract", () => {
  it("computes deterministic SHA-256 matching node:crypto and preserved Founder-approved canonical hash", async () => {
    const webCryptoHash = await computeFinanceDisclaimerSha256(FINANCE_DISCLAIMER_DOCUMENT);
    const nodeCryptoHash = createHash("sha256")
      .update(serializeCanonicalFinanceDisclaimer(FINANCE_DISCLAIMER_DOCUMENT), "utf8")
      .digest("hex");

    assert.equal(webCryptoHash, nodeCryptoHash);
    assert.match(webCryptoHash, /^[0-9a-f]{64}$/);
    assert.equal(webCryptoHash, "df7388c5ea0f5a483764efa234fa3f11f31ddd688404fbbebb7a2d37eff79e96");
    assert.equal(webCryptoHash, FINANCE_DISCLAIMER_CANONICAL_SHA256);
  });

  it("includes mandatory IMMIFIN Finance truthfulness clauses across all nine calculators and activates for DEV while keeping production separately gated", () => {
    assert.equal(FINANCE_DISCLAIMER_DOCUMENT.version, FINANCE_DISCLAIMER_VERSION);
    assert.equal(FINANCE_DISCLAIMER_DOCUMENT.termsPath, "/terms");
    assert.equal(FINANCE_DISCLAIMER_RELEASE_GATE, "APPROVED_FOR_DEV_IMPLEMENTATION");
    assert.equal(isFinanceDisclaimerActive(), true, "Founder-approved wording is active for DEV implementation");
    assert.equal(isFinanceDisclaimerActive("DRAFT_INACTIVE"), false, "Draft gate must remain inactive");
    assert.equal(isFinanceDisclaimerActive("APPROVED_FOR_PUBLIC_PRODUCTION"), true);
    assert.equal(FINANCE_DISCLAIMER_COVERED_CALCULATORS.length, 9);
    const ids = FINANCE_DISCLAIMER_DOCUMENT.clauses.map((c) => c.id);
    assert.deepEqual(ids, [
      "informational-estimates-only",
      "inaccuracies-omissions-outdated-no-guarantee",
      "tax-liability-withholding-and-partial-coverage",
      "broader-financial-decisions-and-verification",
    ]);
    const fullText = FINANCE_DISCLAIMER_DOCUMENT.clauses.map((c) => `${c.heading} ${c.body}`).join(" ");
    for (const calc of FINANCE_DISCLAIMER_COVERED_CALCULATORS) {
      assert.equal(fullText.includes(calc), true, `Disclaimer must cover ${calc}`);
    }
    assert.match(fullText, /estimation inaccuracies/i);
    assert.match(fullText, /omissions/i);
    assert.match(fullText, /outdated information/i);
    assert.match(fullText, /no representation, warranty, or guarantee of accuracy[\s\S]*suitability/i);
    assert.match(fullText, /broader financial decisions/i);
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
