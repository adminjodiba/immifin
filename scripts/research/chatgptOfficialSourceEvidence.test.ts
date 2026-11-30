import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import {
  ChatGptOfficialSourceEvidenceError,
  validateChatGptOfficialSourceEvidenceRegister,
} from "./chatgptOfficialSourceEvidence";
import { determineStatus } from "./irsM2CoverageAudit";

const samplePath = resolve(process.cwd(), "scripts/research/artifacts/chatgpt-official-source-evidence/fin-01-009b-34-supplied-register.json");

async function readSample(): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(samplePath, "utf8")) as Record<string, unknown>;
}

test("accepts the supplied ChatGPT evidence register as externally reviewed, not locally verified", async () => {
  const register = validateChatGptOfficialSourceEvidenceRegister(await readSample());
  assert.equal(register.acceptanceStatus, "NEEDS_LOCAL_VERIFICATION");
  assert.equal(register.sources.length, 2);
  assert.equal(register.sources[0].evidenceKind, "EXTERNALLY_REVIEWED");
  assert.equal(register.sources[0].locallyRetrieved, null);
  assert.equal(register.findings.length, 5);
  assert.ok(register.findings.every((finding) => finding.disposition === "NO_MODEL_IMPACT"));
  const notice202658 = register.findings.find((finding) => finding.findingId === "NOTICE-2026-58-OBSOLESCENCE");
  assert.ok(notice202658);
  const notice202658Source = register.sources.find((source) => source.sourceId === notice202658.sourceId);
  assert.ok(notice202658Source);
  assert.equal(notice202658Source.evidenceKind, "EXTERNALLY_REVIEWED");
  assert.equal(notice202658Source.locallyRetrieved, null);
  assert.ok(notice202658Source.limitations.some((limitation) => limitation.includes("71 individual historical guidance documents were not locally retrieved")));
  assert.equal(notice202658.officialIdentifiers.length, 71);
  assert.equal(notice202658.officialIdentifiers[0], "Rev. Rul. 2003-6");
  assert.equal(notice202658.officialIdentifiers.at(-1), "Announcement 90-39");
  assert.ok(notice202658.summary.includes("income-tax brackets, standard deductions, regular Medicare rate, Additional Medicare rate, and Additional Medicare thresholds"));
  assert.ok(notice202658.limitations.some((limitation) => limitation.includes("Section 4 is recorded as the authoritative enumerated list")));
  assert.ok(notice202658.limitations.some((limitation) => limitation.includes("have not all been independently examined")));
  assert.ok(register.researchLimitations.some((limitation) => limitation.includes("IRB 2026-42 was fully screened")));
});

test("keeps M2 blocked when official-source coverage has a retrieval or parsing gap", () => {
  const status = determineStatus([
    {
      issue: { year: 2026, issue: 42, identifier: "2026-42", sourceUrl: "https://www.irs.gov/irb/2026-42_IRB" },
      publicationDate: null,
      cutoffStatus: "UNKNOWN_BLOCKED",
      retrieval: { status: "FAILED", attempts: 1, retrievedAt: "2026-11-12T00:00:00.000Z", httpStatus: 403, error: "HTTP 403", contentHashSha256: null },
      parsing: { status: "INCOMPLETE", numericalFindingListDetected: false, currentActionListDetected: false, correctionTermsDetected: [], method: "No parsing possible because official source retrieval failed." },
      screening: { terms: [], method: "No screening possible.", findings: [], negativeResult: false, exclusions: [], limitations: ["Official source retrieval failed."] },
    },
  ]);
  assert.equal(status.status, "BLOCKED");
});

test("rejects PASS for externally reviewed evidence even when every finding is no-model-impact", async () => {
  const sample = await readSample();
  assert.throws(
    () => validateChatGptOfficialSourceEvidenceRegister({ ...sample, acceptanceStatus: "PASS" }),
    (error: unknown) => error instanceof ChatGptOfficialSourceEvidenceError && error.message.includes("PASS requires locally retrieved"),
  );
});

test("rejects missing official-source attribution and fabricated external-review hashes", async () => {
  const sample = await readSample();
  const source = (sample.sources as Record<string, unknown>[])[0];
  assert.throws(
    () => validateChatGptOfficialSourceEvidenceRegister({ ...sample, findings: [{ ...(sample.findings as Record<string, unknown>[])[0], sourceId: "missing-source" }] }),
    ChatGptOfficialSourceEvidenceError,
  );
  assert.throws(
    () => validateChatGptOfficialSourceEvidenceRegister({ ...sample, sources: [{ ...source, locallyRetrieved: { retrievedAt: "2026-11-12T00:00:00.000Z", finalUrl: source.officialUrl, httpStatus: 200, contentSha256: "a".repeat(64), localArtifactPath: "not-real.html" } }] }),
    (error: unknown) => error instanceof ChatGptOfficialSourceEvidenceError && error.message.includes("Externally reviewed evidence"),
  );
});

test("rejects an evidence finding that omits its authoritative official identifiers", async () => {
  const sample = await readSample();
  const findings = sample.findings as Record<string, unknown>[];
  assert.throws(
    () => validateChatGptOfficialSourceEvidenceRegister({ ...sample, findings: [{ ...findings[0], officialIdentifiers: [] }, ...findings.slice(1)] }),
    (error: unknown) => error instanceof ChatGptOfficialSourceEvidenceError && error.message.includes("Official identifiers"),
  );
});

test("requires complete local provenance before accepting a locally hash-verified PASS", async () => {
  const sample = await readSample();
  const source = (sample.sources as Record<string, unknown>[])[0];
  const localSource = {
    ...source,
    evidenceKind: "LOCALLY_RETRIEVED_HASH_VERIFIED",
    externallyReviewed: null,
    locallyRetrieved: {
      retrievedAt: "2026-11-12T00:00:00.000Z",
      finalUrl: source.officialUrl,
      httpStatus: 200,
      contentSha256: "b".repeat(64),
      localArtifactPath: "scripts/research/artifacts/example/irs-irb-2026-46.html",
    },
    limitations: [],
  };
  const localFindings = (sample.findings as Record<string, unknown>[]).filter((finding) => finding.sourceId === source.sourceId);
  const accepted = validateChatGptOfficialSourceEvidenceRegister({ ...sample, acceptanceStatus: "PASS", sources: [localSource], findings: localFindings, researchLimitations: ["Local artifact retained for this focused example."] });
  assert.equal(accepted.acceptanceStatus, "PASS");
  assert.throws(
    () => validateChatGptOfficialSourceEvidenceRegister({ ...sample, acceptanceStatus: "PASS", sources: [{ ...localSource, locallyRetrieved: { ...localSource.locallyRetrieved, contentSha256: "not-a-hash" } }], findings: localFindings, researchLimitations: ["Local artifact retained for this focused example."] }),
    (error: unknown) => error instanceof ChatGptOfficialSourceEvidenceError && error.message.includes("Locally retrieved evidence"),
  );
});