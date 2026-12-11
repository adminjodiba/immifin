import assert from "node:assert/strict";
import { spawn } from "node:child_process";

/**
 * FIN-01-TAX-018B.3E.2 — Two-session disposable PostgreSQL 17.6 concurrency test
 * for migration 037 mode-aware publication (`TECHNICAL_FOUNDER_VERIFIED`,
 * `reviewerAttested = false`) vs. concurrent revocation `FOR UPDATE` serialization.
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

const pubCandId = "37373737-3737-4737-8737-373737379037";
const pubCanonicalSha = "e".repeat(64);
const sourceSha = "f".repeat(64);
const evTx = "5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b";
const bundleSha = "4bc78486001f6b99fa3de693635e0e222a3f1c64d3a7801273f9500a17a2c391";

const seedSql = `
do $$
declare
  v_rep constant jsonb := jsonb_build_object(
    'summary', 'Migration 037 concurrency test', 'methodology', 'Disposable',
    'reviewedSources', jsonb_build_array(jsonb_build_object('authority', 'TX', 'title', 'TX', 'citation', 'T1', 'url', null, 'publishedDate', null)),
    'findings', '[]'::jsonb
  );
  v_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_bundle jsonb;
begin
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    '${pubCandId}', 'us-w2-income-payroll', 'us-federal-w2-2026-037-conc', 2026, '2026.4-conc', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'TX', 'taxYear', 2026, 'evidencePacketSha256', '${evTx}', 'runtimeAuthorization', 'AUTHORIZED', 'authorizationMode', 'TECHNICAL_FOUNDER_VERIFIED', 'reviewerAttested', false)
    )),
    '${pubCanonicalSha}', '[]'::jsonb, '037-conc.json', '${sourceSha}', '{}'::jsonb, 'conc-admin'
  );

  perform public.record_finance_tax_ruleset_source_verification(
    '${pubCandId}', '${pubCanonicalSha}', '${sourceSha}', 'passed', 'official_source', v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'conc-admin'
  );

  v_pending := public.append_finance_jurisdiction_review('${pubCandId}', 'TX', '${pubCanonicalSha}', 'tx-art', 'artifacts/tx.json', '${evTx}', 'PENDING', null, 'conc-admin', 'TX pending');
  v_bundle := jsonb_build_object(
    'schemaVersion', 'immifin.finance.technical-verification-bundle.v1',
    'approvalMode', 'TECHNICAL_FOUNDER_VERIFIED',
    'taxYear', 2026,
    'verifiedAt', '2026-12-10T19:10:00Z',
    'ruleset', jsonb_build_object('canonicalRulesetId', 'us-federal-w2-2026-037-conc', 'rulesetKey', 'us-w2-income-payroll', 'version', '2026.4-conc', 'canonicalSha256', '${pubCanonicalSha}'),
    'implementationRevision', jsonb_build_object('gitCommitSha', 'a4253dd', 'engineModules', jsonb_build_array('annualStateTaxEvaluator.ts')),
    'regressionSuite', jsonb_build_object('command', 'test', 'passed', true, 'totalCount', 400, 'failedCount', 0),
    'secondPassVerification', jsonb_build_object('completed', true, 'actorType', 'INTERNAL_TECHNICAL_CROSS_CHECK', 'methodology', 'official source check'),
    'jurisdictions', jsonb_build_array(
      jsonb_build_object('jurisdiction', 'TX', 'evidenceArtifactId', 'tx-art', 'evidenceArtifactPath', 'artifacts/tx.json', 'evidenceSha256', '${evTx}', 'benchmarkPassed', true, 'benchmarkCaseCount', 18, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array(), 'limitations', jsonb_build_array('W-2'))
    )
  );
  perform * from public.record_technical_finance_jurisdiction_approvals_batch(
    '${pubCandId}', '${pubCanonicalSha}', 'conc-admin', 'Initial TX technical approval', now() - interval '1 minute',
    'bundles/wave1.json', '${bundleSha}', v_bundle,
    jsonb_build_array(jsonb_build_object('jurisdiction', 'TX', 'supersedesId', v_pending.id, 'evidenceArtifactId', 'tx-art', 'evidenceArtifactPath', 'artifacts/tx.json', 'evidenceSha256', '${evTx}'))
  );
end $$;
`;

const seeded = await runPsql(seedSql);
assert.equal(seeded.code, 0, `Seed failed: ${seeded.stderr}`);

const txHead = await runPsql(`select id from public.finance_tax_ruleset_jurisdiction_reviews where tax_ruleset_id = '${pubCandId}' and jurisdiction = 'TX' order by event_number desc limit 1;`);
assert.equal(txHead.code, 0);

const s1 = openSession();
const s2 = openSession();

s1.send(`begin;`);
s1.send(`select public.append_finance_jurisdiction_review('${pubCandId}', 'TX', '${pubCanonicalSha}', null, null, null, 'REVOKED', '${txHead.stdout}', 'conc-admin', 'Concurrent revoke');`);
s1.send(`select 'S1_REVOKED_LOCKED';`);
await s1.waitFor("S1_REVOKED_LOCKED");

s2.send(`select public.publish_finance_tax_ruleset('${pubCandId}', 'conc-admin');`);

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

console.log("DISPOSABLE_PG_037_MODE_AWARE_CONCURRENCY_PASS");
