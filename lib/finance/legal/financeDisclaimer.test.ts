import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  FINANCE_DISCLAIMER_CANONICAL_SHA256,
  FINANCE_DISCLAIMER_COVERED_CALCULATORS,
  FINANCE_DISCLAIMER_DOCUMENT,
  FINANCE_DISCLAIMER_RELEASE_GATE,
  FINANCE_DISCLAIMER_VERSION,
  FINANCE_PASSIVE_DISCLOSURES,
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

  it("retires the separate Finance disclaimer gate while preserving all four clauses and passive Finance disclosures (IMMIFIN-LEGAL-002)", () => {
    assert.equal(FINANCE_DISCLAIMER_DOCUMENT.version, FINANCE_DISCLAIMER_VERSION);
    assert.equal(FINANCE_DISCLAIMER_DOCUMENT.termsPath, "/terms");
    assert.equal(FINANCE_DISCLAIMER_RELEASE_GATE, "RETIRED_SUPERSEDED_BY_UNIVERSAL_DISCLAIMER");
    assert.equal(isFinanceDisclaimerActive(), false, "Separate Finance modal gate is retired in favor of Universal Disclaimer V1.2");
    assert.equal(isFinanceDisclaimerActive("DRAFT_INACTIVE"), false, "Draft gate must remain inactive");
    assert.equal(isFinanceDisclaimerActive("APPROVED_FOR_DEV_IMPLEMENTATION"), true);
    assert.equal(isFinanceDisclaimerActive("APPROVED_FOR_PUBLIC_PRODUCTION"), true);
    assert.equal(FINANCE_DISCLAIMER_COVERED_CALCULATORS.length, 9);
    const ids = FINANCE_DISCLAIMER_DOCUMENT.clauses.map((c) => c.id);
    assert.deepEqual(ids, [
      "informational-estimates-only",
      "inaccuracies-omissions-outdated-no-guarantee",
      "tax-liability-withholding-and-partial-coverage",
      "broader-financial-decisions-and-verification",
    ]);
    assert.equal(FINANCE_PASSIVE_DISCLOSURES.heading, "Important Finance Disclosures & Terms of Use");
    assert.equal(FINANCE_PASSIVE_DISCLOSURES.termsPath, "/terms");
    assert.equal(FINANCE_PASSIVE_DISCLOSURES.clauses.length, 4);
    assert.equal(FINANCE_PASSIVE_DISCLOSURES.clauses[0], FINANCE_DISCLAIMER_DOCUMENT.clauses[0]);
    assert.equal(FINANCE_PASSIVE_DISCLOSURES.clauses[1], FINANCE_DISCLAIMER_DOCUMENT.clauses[1]);
    assert.equal(FINANCE_PASSIVE_DISCLOSURES.clauses[2], FINANCE_DISCLAIMER_DOCUMENT.clauses[2]);
    assert.equal(
      FINANCE_PASSIVE_DISCLOSURES.clauses[3].heading,
      "Broader Financial Decisions, Independent Verification & Terms of Use",
    );
    assert.equal(
      FINANCE_PASSIVE_DISCLOSURES.clauses[3].body.endsWith(
        "Use of IMMIFIN Finance tools is subject to the IMMIFIN Terms of Use.",
      ),
      true,
    );
    assert.equal(
      FINANCE_PASSIVE_DISCLOSURES.clauses[3].body.includes("By continuing, you also agree"),
      false,
    );
    const fullText = FINANCE_PASSIVE_DISCLOSURES.clauses.map((c) => `${c.heading} ${c.body}`).join(" ");
    for (const calc of FINANCE_DISCLAIMER_COVERED_CALCULATORS) {
      assert.equal(fullText.includes(calc), true, `Disclosure must cover ${calc}`);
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
