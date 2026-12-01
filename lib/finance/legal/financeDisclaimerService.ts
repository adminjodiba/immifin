import "server-only";

import {
  FINANCE_DISCLAIMER_CANONICAL_SHA256,
  FINANCE_DISCLAIMER_TERMS_PATH,
  FINANCE_DISCLAIMER_VERSION,
  type FinanceDisclaimerAcceptanceRecord,
  type FinanceSurfaceKind,
} from "@/lib/finance/legal/financeDisclaimer";
import { isWriteFreezeEnabled, WriteFrozenError } from "@/lib/platform/writeFreeze";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

type FinanceLegalAcceptanceRow = {
  id: string;
  profile_id: string;
  disclaimer_version: string;
  content_sha256: string;
  terms_path: string;
  surface: FinanceSurfaceKind;
  accepted_at: string;
};

export type FinanceDisclaimerLookupResult = Readonly<{
  acceptance: FinanceDisclaimerAcceptanceRecord | null;
  migrationPending: boolean;
}>;

export class FinanceDisclaimerMigrationPendingError extends Error {
  readonly code = "FINANCE_DISCLAIMER_MIGRATION_PENDING" as const;
  readonly status = 503;

  constructor(message = "Finance disclaimer persistence migration is pending authorization and deployment.") {
    super(message);
    this.name = "FinanceDisclaimerMigrationPendingError";
  }
}

function isMissingLegalSchemaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /42P01|42883|PGRST202|PGRST205|does not exist|Could not find the (table|function)/i.test(message);
}

function toRecord(row: FinanceLegalAcceptanceRow): FinanceDisclaimerAcceptanceRecord {
  return {
    version: row.disclaimer_version,
    contentSha256: row.content_sha256,
    acceptedAtIso: row.accepted_at,
  };
}

export async function getLatestFinanceDisclaimerAcceptance(
  profileId: string,
): Promise<FinanceDisclaimerLookupResult> {
  const { data, error } = await getSupabaseAdminClient()
    .from("finance_legal_acceptances")
    .select("id,profile_id,disclaimer_version,content_sha256,terms_path,surface,accepted_at")
    .eq("profile_id", profileId)
    .order("accepted_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    if (isMissingLegalSchemaError(error)) {
      return { acceptance: null, migrationPending: true };
    }
    throw new Error(`Unable to read Finance disclaimer acceptance status: ${error.message}`);
  }

  return {
    acceptance: data ? toRecord(data as FinanceLegalAcceptanceRow) : null,
    migrationPending: false,
  };
}

export async function recordFinanceDisclaimerAcceptance(input: Readonly<{
  profileId: string;
  surface: FinanceSurfaceKind;
}>): Promise<FinanceDisclaimerAcceptanceRecord> {
  if (isWriteFreezeEnabled()) {
    throw new WriteFrozenError();
  }

  const { data, error } = await getSupabaseAdminClient()
    .rpc("record_finance_legal_acceptance", {
      p_profile_id: input.profileId,
      p_disclaimer_version: FINANCE_DISCLAIMER_VERSION,
      p_content_sha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
      p_terms_path: FINANCE_DISCLAIMER_TERMS_PATH,
      p_surface: input.surface,
    })
    .single();

  if (error) {
    if (isMissingLegalSchemaError(error)) {
      throw new FinanceDisclaimerMigrationPendingError();
    }
    throw new Error(`Unable to record Finance disclaimer acceptance: ${error.message}`);
  }

  return toRecord(data as FinanceLegalAcceptanceRow);
}
