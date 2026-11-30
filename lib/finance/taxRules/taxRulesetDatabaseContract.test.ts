import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { hashCanonicalTaxRuleset } from "./canonical";
import { reviewed2026TaxRulesetImport } from "./reviewed2026Seed";

const migration = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261102090000_025_finance_tax_rulesets.sql"),
  "utf8",
);
const resolverCorrectionMigration = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261103090000_026_finance_tax_ruleset_published_resolver.sql"),
  "utf8",
);
const sourceVerificationMigration = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261104090000_027_finance_tax_ruleset_source_verification_gate.sql"),
  "utf8",
);
const adminReadMigration = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261105090000_028_finance_tax_ruleset_admin_read_contract.sql"),
  "utf8",
);

describe("finance tax ruleset database safety contract", () => {
  it("makes identity, sources, hashes, and canonical payload immutable", () => {
    assert.match(migration, /create trigger finance_tax_rulesets_immutable/);
    assert.match(migration, /message = 'FINANCE_TAX_RULESET_IMMUTABLE'/);
    for (const field of ["canonical_payload", "canonical_sha256", "source_references", "source_filename", "source_sha256", "ruleset_key", "tax_year", "version"]) {
      assert.match(migration, new RegExp(`new\\.${field} is distinct from old\\.${field}`));
    }
  });

  it("enforces one immutable version identity and at most one publication per exact year", () => {
    assert.match(migration, /unique \(ruleset_key, tax_year, version\)/);
    assert.match(migration, /on public\.finance_tax_rulesets \(ruleset_key, tax_year\)\s+where status = 'published'/);
    assert.match(migration, /where r\.ruleset_key = p_ruleset_key\s+and r\.tax_year = p_tax_year\s+and r\.status = 'published'/);
  });

  it("permits only lifecycle transitions required by import, publish, archive, and failure", () => {
    assert.match(migration, /old\.status = 'imported' and new\.status not in \('imported', 'published', 'failed'\)/);
    assert.match(migration, /old\.status = 'published' and new\.status not in \('published', 'archived'\)/);
    assert.match(migration, /old\.status in \('archived', 'failed'\) and new\.status <> old\.status/);
  });

  it("serializes concurrent publication and archives the previous publication in the same RPC transaction", () => {
    const lock = migration.indexOf("perform pg_advisory_xact_lock(hashtextextended(v_candidate.ruleset_key || ':' || v_candidate.tax_year::text, 0));");
    const previous = migration.indexOf("where ruleset_key = v_candidate.ruleset_key and tax_year = v_candidate.tax_year and status = 'published'");
    const archive = migration.indexOf("set status = 'archived', archived_at = now()", previous);
    const publish = migration.indexOf("set status = 'published', published_at = now()", archive);
    assert.ok(lock >= 0 && previous > lock && archive > previous && publish > archive);
    assert.match(migration, /create or replace function public\.archive_finance_tax_ruleset/);
    assert.match(migration, /perform pg_advisory_xact_lock\(hashtextextended\(v_current\.ruleset_key \|\| ':' \|\| v_current\.tax_year::text, 0\)\)/);
  });

  it("fails closed for browser roles and grants controlled operations only to service_role", () => {
    assert.match(migration, /alter table public\.finance_tax_rulesets enable row level security/);
    assert.match(migration, /revoke all on table public\.finance_tax_rulesets from public, anon, authenticated, service_role/);
    assert.doesNotMatch(migration, /finance_tax_rulesets_id_seq/);
    assert.match(migration, /grant execute on function public\.import_finance_tax_ruleset[\s\S]*to service_role/);
    assert.doesNotMatch(migration, /grant execute on function public\.publish_finance_tax_ruleset[\s\S]*to authenticated/);
  });

  it("adds a restrict foreign key and exact provenance-only saved-scenario backfill without a NOT NULL change", () => {
    assert.match(migration, /add column tax_ruleset_id uuid references public\.finance_tax_rulesets \(id\) on delete restrict/);
    assert.match(migration, /s\.input ->> 'taxYear' = v_ruleset\.tax_year::text/);
    assert.match(migration, /s\.calculation ->> 'rulesetId' = v_ruleset\.canonical_ruleset_id/);
    assert.match(migration, /s\.calculation ->> 'rulesetVersion' = v_ruleset\.version/);
    assert.doesNotMatch(migration, /tax_ruleset_id uuid not null/);
  });

  it("builds the imported 2026 seed from the exact validated canonical packet and leaves source verification incomplete", () => {
    const seed = reviewed2026TaxRulesetImport();
    assert.equal(seed.canonicalSha256, hashCanonicalTaxRuleset(seed.ruleset));
    assert.equal(
      seed.sourceSha256,
      createHash("sha256").update(readFileSync(join(process.cwd(), "lib", "finance", "taxRules", "packets", "us-w2-income-payroll-2026.json"))).digest("hex"),
    );
    assert.equal(seed.sourceFilename, "lib/finance/taxRules/packets/us-w2-income-payroll-2026.json");
    assert.deepEqual(seed.validationReport, { structuralValidation: "passed", sourceVerification: "incomplete" });
    assert.equal(seed.ruleset.taxYear, 2026);
  });

  it("corrects absent published-resolution results to zero rows without broadening access", () => {
    assert.match(resolverCorrectionMigration, /drop function public\.resolve_published_finance_tax_ruleset\(text, integer\);/);
    assert.match(resolverCorrectionMigration, /returns setof public\.finance_tax_rulesets/);
    assert.match(resolverCorrectionMigration, /where r\.ruleset_key = p_ruleset_key\s+and r\.tax_year = p_tax_year\s+and r\.status = 'published'/);
    assert.match(resolverCorrectionMigration, /security definer/);
    assert.match(resolverCorrectionMigration, /stable/);
    assert.match(resolverCorrectionMigration, /set search_path = public, pg_temp/);
    assert.match(resolverCorrectionMigration, /revoke execute on function public\.resolve_published_finance_tax_ruleset\(text, integer\) from public;/);
    assert.match(resolverCorrectionMigration, /revoke execute on function public\.resolve_published_finance_tax_ruleset\(text, integer\) from anon;/);
    assert.match(resolverCorrectionMigration, /revoke execute on function public\.resolve_published_finance_tax_ruleset\(text, integer\) from authenticated;/);
    assert.match(resolverCorrectionMigration, /grant execute on function public\.resolve_published_finance_tax_ruleset\(text, integer\) to service_role;/);
  });

  it("stores official-source evidence separately from immutable structural validation as an append-only hash-bound record", () => {
    assert.match(sourceVerificationMigration, /create table public\.finance_tax_ruleset_source_verifications/);
    assert.match(sourceVerificationMigration, /tax_ruleset_id uuid not null references public\.finance_tax_rulesets \(id\) on delete restrict/);
    assert.match(sourceVerificationMigration, /canonical_sha256 text not null/);
    assert.match(sourceVerificationMigration, /source_sha256 text not null/);
    assert.match(sourceVerificationMigration, /evidence_report jsonb not null/);
    assert.match(sourceVerificationMigration, /evidence_sha256 text not null/);
    assert.match(sourceVerificationMigration, /verified_at timestamptz not null default now\(\)/);
    assert.match(sourceVerificationMigration, /verified_by_clerk_user_id text not null/);
    assert.match(sourceVerificationMigration, /verification_status in \('passed', 'failed'\)/);
    assert.match(sourceVerificationMigration, /verification_scope = 'official_source'/);
    assert.match(sourceVerificationMigration, /create or replace function public\.is_valid_finance_tax_ruleset_source_verification_evidence/);
    assert.doesNotMatch(sourceVerificationMigration, /jsonb_object_length/);
    assert.match(sourceVerificationMigration, /\(select count\(\*\) from jsonb_object_keys\(p_evidence_report\)\) = 4/);
    assert.match(sourceVerificationMigration, /\(select count\(\*\) from jsonb_object_keys\(source_item\)\) <> 5/);
    assert.match(sourceVerificationMigration, /\(select count\(\*\) from jsonb_object_keys\(finding\)\) <> 3/);
    assert.match(sourceVerificationMigration, /finding ->> 'severity' not in \('adverse', 'blocking'\)/);
    assert.match(sourceVerificationMigration, /p_verification_status = 'passed' and jsonb_array_length\(p_evidence_report -> 'findings'\) = 0/);
    assert.match(sourceVerificationMigration, /p_verification_status = 'failed' and jsonb_array_length\(p_evidence_report -> 'findings'\) > 0/);
    assert.match(sourceVerificationMigration, /create trigger finance_tax_ruleset_source_verifications_append_only/);
    assert.match(sourceVerificationMigration, /before update or delete on public\.finance_tax_ruleset_source_verifications/);
    assert.match(sourceVerificationMigration, /FINANCE_TAX_RULESET_SOURCE_VERIFICATION_APPEND_ONLY/);
  });

  it("uses a single append-only evidence chain so conflicting or adverse evidence fails closed until resolved", () => {
    assert.match(sourceVerificationMigration, /one_root_per_ruleset_idx/);
    assert.match(sourceVerificationMigration, /one_successor_idx/);
    assert.match(sourceVerificationMigration, /where supersedes_verification_id is null/);
    assert.match(sourceVerificationMigration, /where supersedes_verification_id is not null/);
    assert.match(sourceVerificationMigration, /FINANCE_TAX_RULESET_SOURCE_VERIFICATION_ALREADY_APPROVED/);
    assert.match(sourceVerificationMigration, /FINANCE_TAX_RULESET_SOURCE_VERIFICATION_DUPLICATE_EVIDENCE/);
    assert.match(sourceVerificationMigration, /v_has_current boolean := false/);
    assert.match(sourceVerificationMigration, /v_has_current := found/);
    assert.match(sourceVerificationMigration, /case when v_has_current then v_current\.id else null end/);
  });

  it("restricts recording to a hardened service-role RPC and validates evidence rather than trusting its supplied status", () => {
    const signature = "public.record_finance_tax_ruleset_source_verification(uuid, text, text, text, text, jsonb, text, text)";
    assert.match(sourceVerificationMigration, /create or replace function public\.record_finance_tax_ruleset_source_verification/);
    assert.match(sourceVerificationMigration, /security definer/);
    assert.match(sourceVerificationMigration, /set search_path = public, pg_temp/);
    assert.match(sourceVerificationMigration, /FINANCE_TAX_RULESET_SOURCE_VERIFICATION_INVALID_EVIDENCE/);
    assert.match(sourceVerificationMigration, /encode\(extensions\.digest\(p_evidence_report::text, 'sha256'\), 'hex'\)/);
    assert.match(sourceVerificationMigration, /FINANCE_TAX_RULESET_SOURCE_VERIFICATION_EVIDENCE_HASH_MISMATCH/);
    assert.match(sourceVerificationMigration, /FINANCE_TAX_RULESET_SOURCE_VERIFICATION_RULESET_HASH_MISMATCH/);
    assert.match(sourceVerificationMigration, /FINANCE_TAX_RULESET_SOURCE_VERIFICATION_RULESET_NOT_IMPORTABLE/);
    assert.match(sourceVerificationMigration, /for update;/);
    assert.match(sourceVerificationMigration, /eventual Admin endpoint must[\s\S]*independently authorize its administrator/);
    assert.match(sourceVerificationMigration, new RegExp(`revoke execute on function ${signature.replace(/[().]/g, "\\$&")} from public, anon, authenticated;`));
    assert.match(sourceVerificationMigration, new RegExp(`grant execute on function ${signature.replace(/[().]/g, "\\$&")} to service_role;`));
    assert.match(sourceVerificationMigration, /revoke all on table public\.finance_tax_ruleset_source_verifications from public, anon, authenticated, service_role;/);
  });

  it("blocks publication for missing, failed, conflicting, superseded, or hash-mismatched official-source verification while preserving publication serialization", () => {
    const publishStart = sourceVerificationMigration.indexOf("create or replace function public.publish_finance_tax_ruleset");
    const verification = sourceVerificationMigration.indexOf("FINANCE_TAX_RULESET_OFFICIAL_SOURCE_VERIFICATION_REQUIRED", publishStart);
    const unresolved = sourceVerificationMigration.indexOf("FINANCE_TAX_RULESET_OFFICIAL_SOURCE_VERIFICATION_UNRESOLVED", verification);
    const previous = sourceVerificationMigration.indexOf("where ruleset_key = v_candidate.ruleset_key and tax_year = v_candidate.tax_year and status = 'published'", unresolved);
    const archive = sourceVerificationMigration.indexOf("set status = 'archived', archived_at = now()", previous);
    const publish = sourceVerificationMigration.indexOf("set status = 'published', published_at = now()", archive);
    assert.ok(publishStart >= 0 && verification > publishStart && unresolved > verification && previous > unresolved && archive > previous && publish > archive);
    assert.match(sourceVerificationMigration, /v_verification\.verification_status <> 'passed'/);
    assert.match(sourceVerificationMigration, /v_verification\.canonical_sha256 <> v_candidate\.canonical_sha256/);
    assert.match(sourceVerificationMigration, /v_verification\.source_sha256 <> v_candidate\.source_sha256/);
    assert.match(sourceVerificationMigration, /not exists \([\s\S]*successor\.supersedes_verification_id = current_record\.id/);
    assert.match(sourceVerificationMigration, /perform pg_advisory_xact_lock\(hashtextextended\(v_candidate\.ruleset_key \|\| ':' \|\| v_candidate\.tax_year::text, 0\)\)/);
    assert.match(sourceVerificationMigration, /revoke execute on function public\.publish_finance_tax_ruleset\(uuid, text\) from public, anon, authenticated;/);
    assert.match(sourceVerificationMigration, /grant execute on function public\.publish_finance_tax_ruleset\(uuid, text\) to service_role;/);
  });

  it("exposes service-role-only, stable Admin read RPCs without reopening direct tax-ruleset or evidence-table access", () => {
    const listSignature = "public.list_finance_tax_rulesets_for_admin(text, integer, text, integer, integer)";
    const detailSignature = "public.get_finance_tax_ruleset_for_admin(uuid)";
    const historySignature = "public.list_finance_tax_ruleset_source_verifications_for_admin(uuid, integer, integer)";
    const currentSignature = "public.get_current_finance_tax_ruleset_source_verification_for_admin(uuid)";

    for (const signature of [listSignature, detailSignature, historySignature, currentSignature]) {
      assert.match(adminReadMigration, new RegExp(`revoke execute on function ${signature.replace(/[().]/g, "\\$&")} from public, anon, authenticated;`));
      assert.match(adminReadMigration, new RegExp(`grant execute on function ${signature.replace(/[().]/g, "\\$&")} to service_role;`));
    }

    assert.equal((adminReadMigration.match(/security definer/g) ?? []).length, 4);
    assert.equal((adminReadMigration.match(/stable/g) ?? []).length, 4);
    assert.equal((adminReadMigration.match(/set search_path = public, pg_temp/g) ?? []).length, 4);
    assert.doesNotMatch(adminReadMigration, /grant select on table public\.(finance_tax_rulesets|finance_tax_ruleset_source_verifications)/);
    assert.doesNotMatch(adminReadMigration, /alter table public\.(finance_tax_rulesets|finance_tax_ruleset_source_verifications) disable row level security/);
  });

  it("makes Admin lists bounded and deterministically ordered while details and current verification return zero rows when absent", () => {
    assert.match(adminReadMigration, /limit least\(greatest\(coalesce\(p_limit, 50\), 1\), 100\)\s+offset greatest\(coalesce\(p_offset, 0\), 0\);/);
    assert.equal((adminReadMigration.match(/limit least\(greatest\(coalesce\(p_limit, 50\), 1\), 100\)/g) ?? []).length, 2);
    assert.match(adminReadMigration, /order by r\.tax_year desc, r\.ruleset_key asc, r\.imported_at desc, r\.id desc/);
    assert.match(adminReadMigration, /order by v\.verified_at desc, v\.id desc\s+limit least/);
    assert.match(adminReadMigration, /where r\.id = p_ruleset_id;/);
    assert.match(adminReadMigration, /where v\.tax_ruleset_id = p_tax_ruleset_id[\s\S]*order by v\.verified_at desc, v\.id desc\s+limit 1;/);
  });

  it("returns only Admin-management fields and resolves verification state from the append-only current record", () => {
    assert.match(adminReadMigration, /canonical_payload jsonb/);
    assert.match(adminReadMigration, /source_references jsonb/);
    assert.match(adminReadMigration, /validation_report jsonb/);
    assert.match(adminReadMigration, /evidence_report jsonb/);
    assert.match(adminReadMigration, /current_verification_status text/);
    assert.match(adminReadMigration, /not exists \([\s\S]*successor\.supersedes_verification_id = v\.id/);
    assert.doesNotMatch(adminReadMigration, /select r\.\*/);
    assert.doesNotMatch(adminReadMigration, /select v\.\*/);
  });
});