import assert from "node:assert/strict";
import { spawn } from "node:child_process";

/**
 * FIN-01-TAX-018B.3C.2 — Two-session disposable PostgreSQL 17.6 concurrency test
 * for atomic batch technical approval (record_technical_finance_jurisdiction_approvals_batch)
 * and publication vs. revocation FOR UPDATE serialization.
 *
 * Runs exclusively against an isolated local disposable PostgreSQL instance
 * (127.0.0.1:54399). Never touches Supabase DEV or PROD.
 */
const psqlPath = process.env.PSQL_PATH;
const pgUrl = process.env.DISPOSABLE_PG_URL;
if (!psqlPath || !pgUrl || !pgUrl.includes("127.0.0.1:54399")) {
  throw new Error("Refusing to run: PSQL_PATH and loopback DISPOSABLE_PG_URL (127.0.0.1:54399) are required.");
}

function runPsql(sql) {
  return new Promise((resolve) => {
    const child = spawn(psqlPath, [pgUrl, "-v", "ON_ERROR_STOP=1", "-X", "-q", "-t", "-A"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("close", (code) => resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() }));
    child.stdin.end(sql);
  });
}

function openSession() {
  const child = spawn(psqlPath, [pgUrl, "-v", "ON_ERROR_STOP=1", "-X", "-t", "-A"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  const waiters = [];
  const check = () => {
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      if (waiters[i].predicate(stdout, stderr)) {
        const w = waiters.splice(i, 1)[0];
        w.resolve({ stdout, stderr });
      }
    }
  };
  child.stdout.on("data", (chunk) => { stdout += chunk.toString(); check(); });
  child.stderr.on("data", (chunk) => { stderr += chunk.toString(); check(); });
  const closed = new Promise((resolve) => child.on("close", (code) => resolve({ code, stdout, stderr })));
  return {
    send(sql) { child.stdin.write(`${sql}\n`); },
    waitFor(marker, timeoutMs = 15000) {
      return new Promise((resolve, reject) => {
        if (stdout.includes(marker)) return resolve({ stdout, stderr });
        const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${marker}\nSTDOUT:${stdout}\nSTDERR:${stderr}`)), timeoutMs);
        waiters.push({
          predicate: (out) => out.includes(marker),
          resolve: (res) => { clearTimeout(timer); resolve(res); },
        });
      });
    },
    close() { child.stdin.end(); return closed; },
  };
}

async function waitForBlockedWaiter(rulesetId) {
  for (let i = 0; i < 40; i += 1) {
    const res = await runPsql(`
      select count(*) from pg_stat_activity a
      where a.state = 'active'
        and a.wait_event_type = 'Lock'
        and coalesce(array_length(pg_blocking_pids(a.pid), 1), 0) >= 1
        and a.query ilike '%${rulesetId}%';
    `);
    if (Number(res.stdout) >= 1) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

const candId = "55555555-5555-4555-8555-555555555035";
const pubCandId = "55555555-5555-4555-8555-555555555036";
const canonicalSha = "a".repeat(64);
const pubCanonicalSha = "c".repeat(64);
const sourceSha = "d".repeat(64);
const evCa = "1".repeat(64);
const evGa = "2".repeat(64);
const evNc = "3".repeat(64);
const bundleSha = "b".repeat(64);

const seedSql = `
create or replace function public.finance_jurisdiction_review_technical_verifier_ready()
returns boolean language sql stable set search_path = '' as $$ select true; $$;

do $$
declare
  v_rep constant jsonb := jsonb_build_object(
    'summary', 'Concurrency test', 'methodology', 'Disposable',
    'reviewedSources', jsonb_build_array(jsonb_build_object('authority', 'Syn', 'title', 'Syn', 'citation', 'S1', 'url', null, 'publishedDate', null)),
    'findings', '[]'::jsonb
  );
  v_pub_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_pub_bundle jsonb;
begin
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    '${candId}', 'syn-batch-conc', 'syn-batch-conc', 2097, '2097.1', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'CA', 'taxYear', 2097, 'evidencePacketSha256', '${evCa}', 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true),
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2097, 'evidencePacketSha256', '${evGa}', 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true),
      jsonb_build_object('stateCode', 'NC', 'taxYear', 2097, 'evidencePacketSha256', '${evNc}', 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true)
    )),
    '${canonicalSha}', '[]'::jsonb, 'cand.json', '${sourceSha}', '{}'::jsonb, 'conc-admin'
  );

  perform public.append_finance_jurisdiction_review('${candId}', 'CA', '${canonicalSha}', 'ca-art', 'artifacts/ca.json', '${evCa}', 'PENDING', null, 'conc-admin', 'CA pending');
  perform public.append_finance_jurisdiction_review('${candId}', 'GA', '${canonicalSha}', 'ga-art', 'artifacts/ga.json', '${evGa}', 'PENDING', null, 'conc-admin', 'GA pending');
  perform public.append_finance_jurisdiction_review('${candId}', 'NC', '${canonicalSha}', 'nc-art', 'artifacts/nc.json', '${evNc}', 'PENDING', null, 'conc-admin', 'NC pending');

  -- Candidate 2 for concurrent publication vs revocation serialization check
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    '${pubCandId}', 'syn-pub-conc', 'syn-pub-conc', 2097, '2097.2', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2097, 'evidencePacketSha256', '${evGa}', 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true)
    )),
    '${pubCanonicalSha}', '[]'::jsonb, 'pub.json', '${sourceSha}', '{}'::jsonb, 'conc-admin'
  );

  perform public.record_finance_tax_ruleset_source_verification(
    '${pubCandId}', '${pubCanonicalSha}', '${sourceSha}', 'passed', 'official_source', v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'conc-admin'
  );

  v_pub_pending := public.append_finance_jurisdiction_review('${pubCandId}', 'GA', '${pubCanonicalSha}', 'ga-art', 'artifacts/ga.json', '${evGa}', 'PENDING', null, 'conc-admin', 'GA pending');
  v_pub_bundle := jsonb_build_object(
    'schemaVersion', 'immifin.finance.technical-verification-bundle.v1',
    'approvalMode', 'TECHNICAL_FOUNDER_VERIFIED',
    'taxYear', 2097,
    'verifiedAt', '2026-12-09T10:00:00Z',
    'ruleset', jsonb_build_object('canonicalRulesetId', 'syn-pub-conc', 'rulesetKey', 'syn-pub-conc', 'version', '2097.2', 'canonicalSha256', '${pubCanonicalSha}'),
    'implementationRevision', jsonb_build_object('gitCommitSha', 'fc67ae6', 'engineModules', jsonb_build_array('annualStateTaxEvaluator.ts')),
    'regressionSuite', jsonb_build_object('command', 'test', 'passed', true, 'totalCount', 395, 'failedCount', 0),
    'secondPassVerification', jsonb_build_object('completed', true, 'actorType', 'INTERNAL_TECHNICAL_CROSS_CHECK', 'methodology', 'official source check'),
    'jurisdictions', jsonb_build_array(
      jsonb_build_object('jurisdiction', 'GA', 'evidenceArtifactId', 'ga-art', 'evidenceArtifactPath', 'artifacts/ga.json', 'evidenceSha256', '${evGa}', 'benchmarkPassed', true, 'benchmarkCaseCount', 12, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array('localIncomeTax'), 'limitations', jsonb_build_array('W-2'))
    )
  );
  perform * from public.record_technical_finance_jurisdiction_approvals_batch(
    '${pubCandId}', '${pubCanonicalSha}', 'conc-admin', 'Initial GA approval', now() - interval '1 minute',
    'bundles/pub.json', '${bundleSha}', v_pub_bundle,
    jsonb_build_array(jsonb_build_object('jurisdiction', 'GA', 'supersedesId', v_pub_pending.id, 'evidenceArtifactId', 'ga-art', 'evidenceArtifactPath', 'artifacts/ga.json', 'evidenceSha256', '${evGa}'))
  );
end $$;
`;

const seeded = await runPsql(seedSql);
assert.equal(seeded.code, 0, `Seed failed: ${seeded.stderr}`);

const idsRes = await runPsql(`
  select jurisdiction || ':' || id from public.finance_tax_ruleset_jurisdiction_reviews
  where tax_ruleset_id = '${candId}' order by jurisdiction;
`);
assert.equal(idsRes.code, 0);
const idMap = Object.fromEntries(idsRes.stdout.split(/\r?\n/).map((line) => line.split(":")));

const bundleJson = JSON.stringify({
  schemaVersion: "immifin.finance.technical-verification-bundle.v1",
  approvalMode: "TECHNICAL_FOUNDER_VERIFIED",
  taxYear: 2097,
  verifiedAt: "2026-12-09T10:00:00Z",
  ruleset: { canonicalRulesetId: "syn-batch-conc", rulesetKey: "syn-batch-conc", version: "2097.1", canonicalSha256: canonicalSha },
  implementationRevision: { gitCommitSha: "fc67ae6", engineModules: ["annualStateTaxEvaluator.ts"] },
  regressionSuite: { command: "test", passed: true, totalCount: 395, failedCount: 0 },
  secondPassVerification: { completed: true, actorType: "INTERNAL_TECHNICAL_CROSS_CHECK", methodology: "official source check" },
  jurisdictions: [
    { jurisdiction: "CA", evidenceArtifactId: "ca-art", evidenceArtifactPath: "artifacts/ca.json", evidenceSha256: evCa, benchmarkPassed: true, benchmarkCaseCount: 12, secondPassVerified: true, unsupportedComponents: ["localIncomeTax"], limitations: ["W-2"] },
    { jurisdiction: "GA", evidenceArtifactId: "ga-art", evidenceArtifactPath: "artifacts/ga.json", evidenceSha256: evGa, benchmarkPassed: true, benchmarkCaseCount: 12, secondPassVerified: true, unsupportedComponents: ["localIncomeTax"], limitations: ["W-2"] },
    { jurisdiction: "NC", evidenceArtifactId: "nc-art", evidenceArtifactPath: "artifacts/nc.json", evidenceSha256: evNc, benchmarkPassed: true, benchmarkCaseCount: 12, secondPassVerified: true, unsupportedComponents: ["localIncomeTax"], limitations: ["W-2"] },
  ],
});

const itemsJson = JSON.stringify([
  { jurisdiction: "CA", supersedesId: idMap.CA, evidenceArtifactId: "ca-art", evidenceArtifactPath: "artifacts/ca.json", evidenceSha256: evCa },
  { jurisdiction: "GA", supersedesId: idMap.GA, evidenceArtifactId: "ga-art", evidenceArtifactPath: "artifacts/ga.json", evidenceSha256: evGa },
  { jurisdiction: "NC", supersedesId: idMap.NC, evidenceArtifactId: "nc-art", evidenceArtifactPath: "artifacts/nc.json", evidenceSha256: evNc },
]);

// === TEST 1: Concurrent decision change on NC during batch approval [CA, GA, NC] => complete rollback (0 approved) ===
{
  const s1 = openSession();
  const s2 = openSession();

  s1.send(`begin;`);
  s1.send(`select public.append_finance_jurisdiction_review('${candId}', 'NC', '${canonicalSha}', 'nc-art', 'artifacts/nc.json', '${evNc}', 'REJECTED', '${idMap.NC}', 'conc-admin', 'Concurrent rejection on NC');`);
  s1.send(`select 'S1_LOCKED_NC';`);
  await s1.waitFor("S1_LOCKED_NC");

  s2.send(`select * from public.record_technical_finance_jurisdiction_approvals_batch('${candId}', '${canonicalSha}', 'conc-admin', 'Concurrent batch', now() - interval '1 minute', 'bundles/batch.json', '${bundleSha}', '${bundleJson}'::jsonb, '${itemsJson}'::jsonb);`);

  const blocked = await waitForBlockedWaiter(candId);
  assert.equal(blocked, true, "Expected batch approval session 2 to block on candidate FOR UPDATE lock");

  s1.send(`commit;`);
  const s1Result = await s1.close();
  assert.equal(s1Result.code, 0, `Session 1 commit failed: ${s1Result.stderr}`);

  const s2Result = await s2.close();
  assert.notEqual(s2Result.code, 0, "Expected batch approval session 2 to fail with stale head");
  assert.match(s2Result.stderr, /JURISDICTION_REVIEW_STALE_HEAD/);

  const approvedCount = await runPsql(`select count(*) from public.finance_tax_ruleset_jurisdiction_reviews where tax_ruleset_id = '${candId}' and decision = 'APPROVED';`);
  assert.equal(approvedCount.stdout, "0", "Expected 0 committed approvals after concurrent stale head rollback");
}

// === TEST 2: Concurrent revocation vs publication preserves FOR UPDATE serialization ===
{
  const gaHead = await runPsql(`select id from public.finance_tax_ruleset_jurisdiction_reviews where tax_ruleset_id = '${pubCandId}' and jurisdiction = 'GA' order by event_number desc limit 1;`);
  assert.equal(gaHead.code, 0);

  const s1 = openSession();
  const s2 = openSession();

  s1.send(`begin;`);
  s1.send(`select public.append_finance_jurisdiction_review('${pubCandId}', 'GA', '${pubCanonicalSha}', null, null, null, 'REVOKED', '${gaHead.stdout}', 'conc-admin', 'Concurrent revoke');`);
  s1.send(`select 'S1_REVOKED_LOCKED';`);
  await s1.waitFor("S1_REVOKED_LOCKED");

  s2.send(`update public.finance_tax_rulesets set status = 'published', published_at = now(), published_by_clerk_user_id = 'conc-admin' where id = '${pubCandId}';`);

  const blocked = await waitForBlockedWaiter(pubCandId);
  assert.equal(blocked, true, "Expected publication session 2 to block on candidate FOR UPDATE lock");

  s1.send(`commit;`);
  const s1Result = await s1.close();
  assert.equal(s1Result.code, 0, `Revocation session 1 failed: ${s1Result.stderr}`);

  const s2Result = await s2.close();
  assert.notEqual(s2Result.code, 0, "Expected publication session 2 to fail after revocation committed");
  assert.match(s2Result.stderr, /FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH/);

  const statusRes = await runPsql(`select status from public.finance_tax_rulesets where id = '${pubCandId}';`);
  assert.equal(statusRes.stdout, "imported", "Expected candidate to remain imported after blocked publication");
}

console.log("DISPOSABLE_PG_035_BATCH_CONCURRENCY_PASS");
