import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export const AUDIT_CONFIG = {
  auditId: "FIN-01-009B.28A-irs-m2-2026",
  taxYear: 2026,
  rulesetKey: "us-w2-income-payroll",
  researchCutoff: "2026-11-12",
  range: { start: { year: 2025, issue: 45 }, end: { year: 2026, issue: 46 } },
  requestTimeoutMs: 12_000,
  retryLimit: 2,
  requestPacingMs: 150,
  officialHost: "www.irs.gov",
} as const;

export type AuditStatus = "PASS" | "PARTIAL PASS" | "BLOCKED";
export type Disposition = "AFFECTS_MODEL" | "NO_MODEL_IMPACT" | "UNRESOLVED";

export type AuditIssue = { year: number; issue: number; identifier: string; sourceUrl: string };
type Retrieval = { status: "RETRIEVED" | "FAILED"; attempts: number; retrievedAt: string; httpStatus: number | null; error: string | null; contentHashSha256: string | null };
type Finding = { term: string; context: string; disposition: Disposition; reason: string };
export type IssueResult = {
  issue: AuditIssue;
  publicationDate: string | null;
  cutoffStatus: "IN_SCOPE" | "EXCLUDED_AFTER_CUTOFF" | "UNKNOWN_BLOCKED";
  retrieval: Retrieval;
  parsing: { status: "PARSED" | "INCOMPLETE"; numericalFindingListDetected: boolean; currentActionListDetected: boolean; correctionTermsDetected: string[]; method: string };
  screening: { terms: string[]; method: string; findings: Finding[]; negativeResult: boolean; exclusions: string[]; limitations: string[] };
};

const SCREENING_TERMS = [
  "Rev. Proc. 2025-32",
  "Revenue Procedure 2025-32",
  "tax rate tables",
  "standard deduction",
  "Medicare tax",
  "Medicare withholding",
  "Additional Medicare",
  "section 3101",
  "section 3103",
  "section 3402",
] as const;

const CORRECTION_TERMS = ["correct", "modif", "supersed", "amend", "revoke", "obsolet"] as const;

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds));
}

function issueUrl(year: number, issue: number): string {
  return `https://www.irs.gov/irb/${year}-${String(issue).padStart(2, "0")}_IRB`;
}

export function enumerateIssues(): AuditIssue[] {
  const issues: AuditIssue[] = [];
  for (let issue = AUDIT_CONFIG.range.start.issue; issue <= 52; issue += 1) {
    issues.push({ year: 2025, issue, identifier: `2025-${String(issue).padStart(2, "0")}`, sourceUrl: issueUrl(2025, issue) });
  }
  for (let issue = 1; issue <= AUDIT_CONFIG.range.end.issue; issue += 1) {
    issues.push({ year: 2026, issue, identifier: `2026-${String(issue).padStart(2, "0")}`, sourceUrl: issueUrl(2026, issue) });
  }
  return issues;
}

function decodeHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function parsePublicationDate(text: string): string | null {
  const monthPattern = "January|February|March|April|May|June|July|August|September|October|November|December";
  const match = new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2}),\\s+(20\\d{2})\\b`, "i").exec(text);
  if (!match) return null;
  const month = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].indexOf(match[1].toLowerCase());
  if (month < 0) return null;
  return new Date(Date.UTC(Number(match[3]), month, Number(match[2]))).toISOString().slice(0, 10);
}

function contextFor(text: string, position: number): string {
  return text.slice(Math.max(0, position - 180), Math.min(text.length, position + 360)).trim();
}

export function screenIssueText(text: string): Omit<IssueResult["screening"], "exclusions" | "limitations"> {
  const normalized = text.toLowerCase();
  const findings: Finding[] = [];
  for (const term of SCREENING_TERMS) {
    const termLower = term.toLowerCase();
    let position = normalized.indexOf(termLower);
    let recorded = 0;
    while (position >= 0 && recorded < 3) {
      const context = contextFor(text, position);
      findings.push({
        term,
        context,
        disposition: "UNRESOLVED",
        reason: "Automated lexical match only; requires manual official-source review before legal/tax classification.",
      });
      position = normalized.indexOf(termLower, position + termLower.length);
      recorded += 1;
    }
  }
  return {
    terms: [...SCREENING_TERMS],
    method: "Case-insensitive lexical screening of rendered IRS HTML after tag/script/style removal; up to three context windows per screening term. This is evidence collection, not legal interpretation.",
    findings,
    negativeResult: findings.length === 0,
  };
}

async function fetchOfficialSource(url: string): Promise<{ retrieval: Retrieval; html: string | null }> {
  let lastError: string | null = null;
  let lastStatus: number | null = null;
  let attempts = 0;
  for (let attempt = 1; attempt <= AUDIT_CONFIG.retryLimit + 1; attempt += 1) {
    attempts = attempt;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AUDIT_CONFIG.requestTimeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "IMMIFIN-IRS-M2-Coverage-Audit/1.0 (read-only; public-source research)" } });
      lastStatus = response.status;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      return {
        html,
        retrieval: { status: "RETRIEVED", attempts: attempt, retrievedAt: new Date().toISOString(), httpStatus: response.status, error: null, contentHashSha256: sha256(html) },
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (lastStatus !== null && lastStatus >= 400 && lastStatus < 500 && lastStatus !== 429) break;
      if (attempt <= AUDIT_CONFIG.retryLimit) await sleep(250 * attempt);
    } finally {
      clearTimeout(timeout);
    }
  }
  return { html: null, retrieval: { status: "FAILED", attempts, retrievedAt: new Date().toISOString(), httpStatus: lastStatus, error: lastError, contentHashSha256: null } };
}

async function inspectModeledScope(): Promise<Record<string, unknown>> {
  const packetPath = resolve("lib/finance/taxRules/packets/us-w2-income-payroll-2026.json");
  const designPath = resolve("docs/FINANCE_ANNUAL_TAX_RULES_ADMIN_DESIGN.md");
  const [packetText, designText] = await Promise.all([readFile(packetPath, "utf8"), readFile(designPath, "utf8")]);
  const packet = JSON.parse(packetText) as { federalIncomeTax: { standardDeductionByStatus: Record<string, number>; bracketsByStatus: Record<string, unknown[]> }; payrollTax: Record<string, unknown> };
  return {
    localInputsReadOnly: [
      { path: "lib/finance/taxRules/packets/us-w2-income-payroll-2026.json", sha256: sha256(packetText) },
      { path: "docs/FINANCE_ANNUAL_TAX_RULES_ADMIN_DESIGN.md", sha256: sha256(designText) },
    ],
    modeledFederalProvisions: {
      federalIncomeTaxBracketsByStatus: Object.keys(packet.federalIncomeTax.bracketsByStatus),
      standardDeductionsByStatus: Object.keys(packet.federalIncomeTax.standardDeductionByStatus),
      payrollTaxFields: Object.keys(packet.payrollTax).filter((field) => field.toLowerCase().includes("medicare")),
      excludedFromThisAudit: ["Social Security wage base/rate", "state wage-income-tax assertions", "all tax subjects not represented by the listed federal fields"],
    },
  };
}

function issueResult(issue: AuditIssue, retrieval: Retrieval, html: string | null): IssueResult {
  if (!html) {
    return {
      issue, publicationDate: null, cutoffStatus: "UNKNOWN_BLOCKED", retrieval,
      parsing: { status: "INCOMPLETE", numericalFindingListDetected: false, currentActionListDetected: false, correctionTermsDetected: [], method: "No parsing possible because official source retrieval failed." },
      screening: { terms: [...SCREENING_TERMS], method: "No screening possible because official source retrieval failed.", findings: [], negativeResult: false, exclusions: [], limitations: ["Official source could not be retrieved; this mandatory issue is not covered."] },
    };
  }
  const text = decodeHtml(html);
  const publicationDate = parsePublicationDate(text);
  const cutoffStatus = publicationDate === null ? "UNKNOWN_BLOCKED" : publicationDate > AUDIT_CONFIG.researchCutoff ? "EXCLUDED_AFTER_CUTOFF" : "IN_SCOPE";
  const baseScreening = screenIssueText(text);
  const corrections = CORRECTION_TERMS.filter((term) => text.toLowerCase().includes(term));
  const limitations = publicationDate === null ? ["Publication date could not be parsed from the retrieved official HTML; issue cannot be counted as covered."] : [];
  return {
    issue, publicationDate, cutoffStatus, retrieval,
    parsing: { status: publicationDate === null ? "INCOMPLETE" : "PARSED", numericalFindingListDetected: /Numerical Finding List/i.test(text), currentActionListDetected: /Current Action List/i.test(text), correctionTermsDetected: corrections, method: "Rendered IRS HTML date extraction plus lexical detection of index headings and correction/modification/supersession stems." },
    screening: { ...baseScreening, exclusions: ["No unrelated tax fields are accepted as in-scope solely because an issue contains them."], limitations },
  };
}

export function determineStatus(results: IssueResult[]): { status: AuditStatus; reasons: string[] } {
  const failures = results.filter((result) => result.retrieval.status === "FAILED" || result.cutoffStatus === "UNKNOWN_BLOCKED");
  if (failures.length > 0) return { status: "BLOCKED", reasons: [`${failures.length} mandatory issue(s) could not be retrieved or publication-dated, so coverage cannot be reliably accepted.`] };
  const unresolved = results.flatMap((result) => result.screening.findings).filter((finding) => finding.disposition === "UNRESOLVED");
  if (unresolved.length > 0) return { status: "PARTIAL PASS", reasons: [`${unresolved.length} automated potentially relevant match(es) require manual official-source classification; automated screening is not legal interpretation.`] };
  return { status: "PASS", reasons: ["All in-scope issues were retrieved, publication-dated, screened, and no potentially relevant automated matches require resolution."] };
}

function markdownReport(results: IssueResult[], status: AuditStatus, reasons: string[]): string {
  const inScope = results.filter((result) => result.cutoffStatus === "IN_SCOPE");
  const findings = results.flatMap((result) => result.screening.findings.map((finding) => ({ issue: result.issue.identifier, url: result.issue.sourceUrl, ...finding })));
  const matrix = results.map((result) => `| ${result.issue.identifier} | ${result.publicationDate ?? "Unknown"} | ${result.cutoffStatus} | ${result.retrieval.status} | ${result.parsing.status} | ${result.screening.findings.length} |`).join("\n");
  const findingRows = findings.length ? findings.map((finding) => `- **${finding.issue}** — ${finding.term} — **${finding.disposition}**. ${finding.reason}\n  - Source: ${finding.url}\n  - Context: ${finding.context.replace(/\|/g, "\\|")}`).join("\n") : "- No lexical matches were recorded; this does not itself prove complete legal coverage.";
  const gaps = results.filter((result) => result.retrieval.status === "FAILED" || result.cutoffStatus === "UNKNOWN_BLOCKED" || result.parsing.status === "INCOMPLETE");
  return `# IRS M2 Coverage Audit — 2026\n\n## Executive summary\n\n- **Ruleset:** us-w2-income-payroll\n- **Research cutoff:** ${AUDIT_CONFIG.researchCutoff}\n- **Defined issue range:** IRB 2025-45 through IRB 2026-46\n- **Expected issues:** ${results.length}\n- **In-scope issues successfully examined:** ${inScope.filter((result) => result.retrieval.status === "RETRIEVED" && result.parsing.status === "PARSED").length}\n- **Overall automated coverage status:** **${status}**\n- **Decision basis:** ${reasons.join(" ")}\n\nThis read-only audit collects official-source evidence only. It does not change tax data and is not a legal interpretation or a Stage 1 research PASS. Findings require reconciliation under Research Acceptance Contract V1.0.\n\n## Per-issue coverage matrix\n\n| Issue | Official publication date | Cutoff status | Retrieval | Parsing | Potential matches |\n|---|---|---|---|---|---:|\n${matrix}\n\n## Relevant amendment findings\n\n${findingRows}\n\n## Source limitations and coverage gaps\n\n${gaps.length ? gaps.map((result) => `- **${result.issue.identifier}:** ${[result.retrieval.error, ...result.screening.limitations].filter(Boolean).join(" ")}`).join("\n") : "- No retrieval/date-parsing coverage gap was recorded. Potentially relevant automated matches are still listed above for manual resolution."}\n\n## Outstanding manual-review actions\n\n${findings.length ? "- Review each UNRESOLVED automated match against its official IRB context and classify it AFFECTS_MODEL or NO_MODEL_IMPACT (or retain UNRESOLVED with an exact evidence gap)." : "- Confirm the documented screening method and source set remain sufficient for the intended acceptance decision."}\n- Reconcile this bounded IRS M2 audit with the wider Research Acceptance Contract V1.0; do not infer a Stage 1 PASS from this automated output alone.\n\n## Evidence needed for Research Acceptance Contract V1.0\n\n- Authoritative evidence for every modeled federal bracket, standard-deduction, Medicare, and Additional Medicare value remains required.\n- The mandatory source set must be documented with cutoff-bounded coverage.\n- Every potentially relevant finding above must be resolved and classified.\n- No material evidence gap may remain before a PASS can be accepted.\n`;
}

export async function runAudit(issues = enumerateIssues(), outputDirectory = resolve("scripts/research/artifacts/irs-m2-2026")): Promise<{ status: AuditStatus; results: IssueResult[]; jsonPath: string; markdownPath: string }> {
  const modeledScope = await inspectModeledScope();
  const results: IssueResult[] = [];
  for (const issue of issues) {
    const fetched = await fetchOfficialSource(issue.sourceUrl);
    results.push(issueResult(issue, fetched.retrieval, fetched.html));
    if (issue !== issues.at(-1)) await sleep(AUDIT_CONFIG.requestPacingMs);
  }
  const decision = determineStatus(results);
  await mkdir(outputDirectory, { recursive: true });
  const jsonPath = resolve(outputDirectory, "irs-m2-coverage-audit-2026.json");
  const markdownPath = resolve(outputDirectory, "irs-m2-coverage-audit-2026.md");
  const report = { generatedAt: new Date().toISOString(), auditConfiguration: AUDIT_CONFIG, modeledScope, issueInventory: { expected: issues.length, examined: results.length }, results, coverageGaps: results.filter((result) => result.retrieval.status === "FAILED" || result.cutoffStatus === "UNKNOWN_BLOCKED" || result.parsing.status === "INCOMPLETE"), overallCoverage: decision };
  await Promise.all([writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8"), writeFile(markdownPath, markdownReport(results, decision.status, decision.reasons), "utf8")]);
  return { status: decision.status, results, jsonPath, markdownPath };
}

async function main(): Promise<void> {
  const sample = process.argv.includes("--sample");
  const issues = sample ? enumerateIssues().filter((issue) => issue.identifier === "2025-45" || issue.identifier === "2026-46") : enumerateIssues();
  const outputDirectory = resolve(sample ? "scripts/research/artifacts/irs-m2-2026-sample" : "scripts/research/artifacts/irs-m2-2026");
  const result = await runAudit(issues, outputDirectory);
  console.log(JSON.stringify({ status: result.status, expectedIssues: issues.length, examinedIssues: result.results.length, jsonPath: result.jsonPath, markdownPath: result.markdownPath }, null, 2));
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/research/irsM2CoverageAudit.ts")) {
  void main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
}