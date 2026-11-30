import assert from "node:assert/strict";
import test from "node:test";
import { enumerateIssues, parsePublicationDate, screenIssueText } from "./irsM2CoverageAudit";

test("enumerates the bounded IRB 2025-45 through 2026-46 inventory", () => {
  const issues = enumerateIssues();
  assert.equal(issues.length, 54);
  assert.deepEqual(issues[0], { year: 2025, issue: 45, identifier: "2025-45", sourceUrl: "https://www.irs.gov/irb/2025-45_IRB" });
  assert.deepEqual(issues.at(-1), { year: 2026, issue: 46, identifier: "2026-46", sourceUrl: "https://www.irs.gov/irb/2026-46_IRB" });
});

test("parses IRS-style publication dates and keeps lexical matches unresolved", () => {
  assert.equal(parsePublicationDate("Bulletin No. 2026–46 November 9, 2026"), "2026-11-09");
  assert.equal(parsePublicationDate("no publication date"), null);
  const screened = screenIssueText("Rev. Proc. 2025-32 modifies tax rate tables and Additional Medicare withholding guidance.");
  assert.equal(screened.negativeResult, false);
  assert.ok(screened.findings.some((finding) => finding.term === "Rev. Proc. 2025-32"));
  assert.ok(screened.findings.every((finding) => finding.disposition === "UNRESOLVED"));
});