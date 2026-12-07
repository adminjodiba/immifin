import "server-only";

import { hashCanonicalTaxRuleset } from "./canonical";
import { reviewed2026TaxRulesetImport } from "./reviewed2026Seed";
import type { CanonicalTaxRuleset } from "./types";
import { validateCanonicalTaxRuleset } from "./validate";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { assertAdminTaxRulesetPublicationEligible } from "./adminTaxRulesPublication";

type TaxRulesetRow = {
  id: string;
  ruleset_key: string;
  canonical_ruleset_id: string;
  tax_year: number;
  version: string;
  schema_version: number;
  status: "imported" | "published" | "archived" | "failed";
  canonical_payload: unknown;
  canonical_sha256: string;
};

export type FinanceTaxRulesetRecord = Readonly<{
  databaseId: string;
  rulesetKey: string;
  canonicalRulesetId: string;
  taxYear: number;
  version: string;
  schemaVersion: number;
  status: TaxRulesetRow["status"];
  canonicalPayload: CanonicalTaxRuleset;
  canonicalSha256: string;
}>;

function toRecord(row: TaxRulesetRow): FinanceTaxRulesetRecord {
  const validation = validateCanonicalTaxRuleset(row.canonical_payload);
  if (!validation.ok) throw new Error(`Persisted tax ruleset ${row.id} is structurally invalid.`);
  if (validation.value.id !== row.canonical_ruleset_id || validation.value.version !== row.version ||
      validation.value.taxYear !== row.tax_year || validation.value.schemaVersion !== row.schema_version ||
      validation.value.rulesetKey !== row.ruleset_key) {
    throw new Error(`Persisted tax ruleset ${row.id} does not match its canonical identity.`);
  }
  const canonicalSha256 = hashCanonicalTaxRuleset(validation.value);
  if (canonicalSha256 !== row.canonical_sha256) throw new Error(`Persisted tax ruleset ${row.id} hash does not match its canonical payload.`);
  return {
    databaseId: row.id,
    rulesetKey: row.ruleset_key,
    canonicalRulesetId: row.canonical_ruleset_id,
    taxYear: row.tax_year,
    version: row.version,
    schemaVersion: row.schema_version,
    status: row.status,
    canonicalPayload: validation.value,
    canonicalSha256,
  };
}

export { reviewed2026TaxRulesetImport } from "./reviewed2026Seed";

export async function importReviewed2026TaxRuleset(importedByClerkUserId: string | null): Promise<FinanceTaxRulesetRecord> {
  const seed = reviewed2026TaxRulesetImport();
  const { data, error } = await getSupabaseAdminClient().rpc("import_finance_tax_ruleset", {
    p_ruleset_key: seed.ruleset.rulesetKey,
    p_canonical_ruleset_id: seed.ruleset.id,
    p_tax_year: seed.ruleset.taxYear,
    p_version: seed.ruleset.version,
    p_schema_version: seed.ruleset.schemaVersion,
    p_canonical_payload: seed.ruleset,
    p_canonical_sha256: seed.canonicalSha256,
    p_source_references: seed.ruleset.sources,
    p_source_filename: seed.sourceFilename,
    p_source_sha256: seed.sourceSha256,
    p_validation_report: seed.validationReport,
    p_imported_by_clerk_user_id: importedByClerkUserId,
  }).single();
  if (error) throw new Error(`Unable to import the reviewed 2026 tax ruleset: ${error.message}`);
  return toRecord(data as TaxRulesetRow);
}

export async function resolvePublishedTaxRuleset(rulesetKey: string, taxYear: number): Promise<FinanceTaxRulesetRecord | null> {
  const { data, error } = await getSupabaseAdminClient()
    .rpc("resolve_published_finance_tax_ruleset", { p_ruleset_key: rulesetKey, p_tax_year: taxYear })
    .maybeSingle();
  if (error) throw new Error(`Unable to resolve published tax ruleset: ${error.message}`);
  return data ? toRecord(data as TaxRulesetRow) : null;
}

export async function resolveHistoricalTaxRuleset(taxRulesetId: string): Promise<FinanceTaxRulesetRecord | null> {
  const { data, error } = await getSupabaseAdminClient()
    .rpc("resolve_finance_tax_ruleset_history", { p_ruleset_id: taxRulesetId })
    .maybeSingle();
  if (error) throw new Error(`Unable to resolve historical tax ruleset: ${error.message}`);
  return data ? toRecord(data as TaxRulesetRow) : null;
}

export async function publishTaxRuleset(taxRulesetId: string, publishedByClerkUserId: string): Promise<FinanceTaxRulesetRecord> {
  await assertAdminTaxRulesetPublicationEligible(taxRulesetId);
  const { data, error } = await getSupabaseAdminClient()
    .rpc("publish_finance_tax_ruleset", { p_ruleset_id: taxRulesetId, p_published_by_clerk_user_id: publishedByClerkUserId })
    .single();
  if (error) throw new Error(`Unable to publish tax ruleset: ${error.message}`);
  return toRecord(data as TaxRulesetRow);
}

export async function archiveTaxRuleset(taxRulesetId: string, supersededByTaxRulesetId: string, archivedByClerkUserId: string): Promise<FinanceTaxRulesetRecord> {
  const { data, error } = await getSupabaseAdminClient()
    .rpc("archive_finance_tax_ruleset", {
      p_ruleset_id: taxRulesetId,
      p_superseded_by_ruleset_id: supersededByTaxRulesetId,
      p_archived_by_clerk_user_id: archivedByClerkUserId,
    })
    .single();
  if (error) throw new Error(`Unable to archive tax ruleset: ${error.message}`);
  return toRecord(data as TaxRulesetRow);
}

export async function backfillReviewed2026SavedScenarios(taxRulesetId: string): Promise<{ matchedCount: number; unmatchedCount: number }> {
  const { data, error } = await getSupabaseAdminClient()
    .rpc("backfill_take_home_pay_saved_scenario_tax_ruleset", { p_ruleset_id: taxRulesetId })
    .single();
  if (error) throw new Error(`Unable to backfill saved-scenario tax ruleset references: ${error.message}`);
  const row = data as { matched_count: number; unmatched_count: number };
  return { matchedCount: row.matched_count, unmatchedCount: row.unmatched_count };
}
