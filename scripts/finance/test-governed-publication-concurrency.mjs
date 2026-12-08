import assert from "node:assert/strict";
import { spawn } from "node:child_process";

/**
 * FIN-01-TAX-018B.2F — Two-session concurrent publication vs. revocation test.
 * Runs exclusively against an isolated local disposable PostgreSQL instance
 * (passed via DISPOSABLE_PG_URL / PSQL_PATH). Never touches Supabase DEV or PROD.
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

const seedSql = `
create or replace function public.finance_jurisdiction_review_verifier_ready()
returns boolean language sql stable set search_path = '' as $$ select true; $$;

do $$
declare
  prev_id constant uuid := '33333333-3333-4333-8333-333333333330';
  cand_a  constant uuid := '33333333-3333-4333-8333-333333333331';
  cand_b  constant uuid := '33333333-3333-4333-8333-333333333332';
  ga_ev   constant text := repeat('b', 64);
  src_h   constant text := repeat('d', 64);
  rep     constant jsonb := jsonb_build_object(
    'summary', 'Concurrency test', 'methodology', 'Disposable',
    'reviewedSources', jsonb_build_array(jsonb_build_object('authority', 'Syn', 'title', 'Syn', 'citation', 'S1', 'url', null, 'publishedDate', null)),
    'findings', '[]'::jsonb
  );
  head_a public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  head_b public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  rec record;
begin
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, published_at, published_by_clerk_user_id
  ) values (
    prev_id, 'synthetic-conc-key', 'synthetic-conc-key', 2098, '2098.0', 2, 'published',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2098, 'evidencePacketSha256', ga_ev, 'runtimeAuthorization', 'NOT_AUTHORIZED', 'reviewerAttested', false)
    )),
    repeat('0', 64), '[]', 'prev.json', src_h, '{}', now(), 'conc-admin'
  );

  for rec in select * from (values
    (cand_a, '2098.1', repeat('1', 64)),
    (cand_b, '2098.2', repeat('2', 64))
  ) as t(cand_id, ver, h)
  loop
    insert into public.finance_tax_rulesets (
      id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
      canonical_payload, canonical_sha256, source_references, source_filename, source_sha256, validation_report
    ) values (
      rec.cand_id, 'synthetic-conc-key', 'synthetic-conc-key', 2098, rec.ver, 2, 'imported',
      jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
        jsonb_build_object('stateCode', 'GA', 'taxYear', 2098, 'evidencePacketSha256', ga_ev, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true)
      )),
      rec.h, '[]', 'cand.json', src_h, '{}'
    );
    perform public.record_finance_tax_ruleset_source_verification(
      rec.cand_id, rec.h, src_h, 'passed', 'official_source', rep, encode(extensions.digest(rep::text, 'sha256'), 'hex'), 'conc-admin'
    );
  end loop;

  head_a := public.append_finance_jurisdiction_review(cand_a, 'GA', repeat('1', 64), 'ga-art', 'fixtures/ga.json', ga_ev, 'PENDING', null, 'conc-admin', 'Req A');
  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    id, tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
    evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
    supersedes_id, recorded_by_clerk_user_id, reason, independent_reviewer_id,
    reviewer_decided_at, reviewer_proof_reference, reviewer_proof_sha256
  ) values (
    '44444444-4444-4444-8444-444444444441', cand_a, 'GA', 2098, 'synthetic-conc-key', '2098.1', repeat('1', 64),
    'ga-art', 'fixtures/ga.json', ga_ev, 2, 'APPROVED', head_a.id, 'conc-admin', 'Syn A',
    'syn-reviewer', now(), 'fixtures/proof-a', repeat('e', 64)
  );

  head_b := public.append_finance_jurisdiction_review(cand_b, 'GA', repeat('2', 64), 'ga-art', 'fixtures/ga.json', ga_ev, 'PENDING', null, 'conc-admin', 'Req B');
  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    id, tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
    evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
    supersedes_id, recorded_by_clerk_user_id, reason, independent_reviewer_id,
    reviewer_decided_at, reviewer_proof_reference, reviewer_proof_sha256
  ) values (
    '44444444-4444-4444-8444-444444444442', cand_b, 'GA', 2098, 'synthetic-conc-key', '2098.2', repeat('2', 64),
    'ga-art', 'fixtures/ga.json', ga_ev, 2, 'APPROVED', head_b.id, 'conc-admin', 'Syn B',
    'syn-reviewer', now(), 'fixtures/proof-b', repeat('f', 64)
  );
end $$;
`;

const seeded = await runPsql(seedSql);
assert.equal(seeded.code, 0, `Seed failed: ${seeded.stderr}`);

// === ORDERING A: Session 1 revokes GA (holds FOR UPDATE lock) -> Session 2 tries to publish -> blocks -> fails after S1 commits ===
{
  const s1 = openSession();
  s1.send("BEGIN;");
  s1.send(`SELECT id FROM public.append_finance_jurisdiction_review('33333333-3333-4333-8333-333333333331', 'GA', repeat('1', 64), null, null, null, 'REVOKED', '44444444-4444-4444-8444-444444444441', 'conc-admin', 'Concurrent revoke A');`);
  s1.send("SELECT 'S1_LOCKED';");
  await s1.waitFor("S1_LOCKED");

  const s2Promise = runPsql("BEGIN; SELECT public.publish_finance_tax_ruleset('33333333-3333-4333-8333-333333333331', 'conc-admin'); COMMIT;");
  const blocked = await waitForBlockedWaiter("33333333-3333-4333-8333-333333333331");
  assert.equal(blocked, true, "Ordering A: Session 2 publish did not block on Session 1 row lock");

  s1.send("COMMIT;");
  const s1Res = await s1.close();
  assert.equal(s1Res.code, 0, `Ordering A S1 failed: ${s1Res.stderr}`);

  const s2Res = await s2Promise;
  assert.notEqual(s2Res.code, 0, "Ordering A: Session 2 publish unexpectedly succeeded after revocation");
  assert.match(s2Res.stderr, /FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH/);

  const statusCheck = await runPsql("SELECT status FROM public.finance_tax_rulesets WHERE id = '33333333-3333-4333-8333-333333333331';");
  assert.equal(statusCheck.stdout, "imported", "Ordering A: candidate must remain imported");
  const prevCheck = await runPsql("SELECT status FROM public.finance_tax_rulesets WHERE id = '33333333-3333-4333-8333-333333333330';");
  assert.equal(prevCheck.stdout, "published", "Ordering A: previous published ruleset must remain published");
  console.log("PASS Ordering A: Concurrent revocation blocks publication; publication fails with FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH after revocation commits.");
}

// === ORDERING B: Session 1 publishes cand_b (holds FOR UPDATE lock) -> Session 2 tries to revoke -> blocks -> succeeds on published ruleset ===
{
  const s1 = openSession();
  s1.send("BEGIN;");
  s1.send("SELECT status FROM public.publish_finance_tax_ruleset('33333333-3333-4333-8333-333333333332', 'conc-admin');");
  s1.send("SELECT 'S1_PUB_LOCKED';");
  await s1.waitFor("S1_PUB_LOCKED");

  const s2Promise = runPsql("BEGIN; SELECT decision FROM public.append_finance_jurisdiction_review('33333333-3333-4333-8333-333333333332', 'GA', repeat('2', 64), null, null, null, 'REVOKED', '44444444-4444-4444-8444-444444444442', 'conc-admin', 'Concurrent revoke B'); COMMIT;");
  const blocked = await waitForBlockedWaiter("33333333-3333-4333-8333-333333333332");
  assert.equal(blocked, true, "Ordering B: Session 2 revocation did not block on Session 1 publication row lock");

  s1.send("COMMIT;");
  const s1Res = await s1.close();
  assert.equal(s1Res.code, 0, `Ordering B S1 failed: ${s1Res.stderr}`);

  const s2Res = await s2Promise;
  assert.equal(s2Res.code, 0, `Ordering B S2 revocation failed: ${s2Res.stderr}`);
  assert.equal(s2Res.stdout, "REVOKED");

  const finalCheck = await runPsql(`
    SELECT (SELECT status FROM public.finance_tax_rulesets WHERE id = '33333333-3333-4333-8333-333333333332')
      || '|' || (SELECT (public.read_finance_governed_jurisdiction_reviews('33333333-3333-4333-8333-333333333332') -> 'decisions' -> 0 ->> 'decision'));
  `);
  assert.equal(finalCheck.stdout, "published|REVOKED");
  console.log("PASS Ordering B: Concurrent publication blocks revocation; after publication commits, revocation succeeds and snapshot immediately shows GA=REVOKED while ruleset stays published.");
}

// Restore verifier readiness to false in disposable DB
await runPsql("create or replace function public.finance_jurisdiction_review_verifier_ready() returns boolean language sql stable set search_path = '' as $$ select false; $$;");
console.log("PASS Two-session concurrency validation complete (2/2 orderings verified).");
