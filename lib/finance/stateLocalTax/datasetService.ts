/**
 * Server-side SALT Dataset & Governed Ruleset Loader (FIN-CALC-02-005).
 *
 * Reads published & archived immutable versions from `finance_salt_*` tables
 * via `createSupabaseAdminClient()` (service_role only, write-freeze guarded)
 * and reuses Calculator #1's governed tax binding (`resolveGovernedCalculatorBinding`).
 */

import { resolveGovernedCalculatorBinding } from "@/lib/finance/savedScenarioService";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  calculateStateLocalTax,
  compareStateLocalTaxLocations,
  type LocalIncomeTaxDatasetRecord,
  type PropertyTaxDatasetRecord,
  type PropertyTaxZctaDatasetRecord,
  type SalesTaxDatasetRecord,
} from "@/lib/finance/stateLocalTax/calculate";
import type {
  SaltDatasetVersionMeta,
  StateLocalTaxAudienceTier,
  StateLocalTaxComparisonResult,
  StateLocalTaxFilingStatus,
  StateLocalTaxLocationInput,
  StateLocalTaxResult,
} from "@/lib/finance/stateLocalTax/types";

type VersionRow = {
  id: string;
  dataset_domain: string;
  version_label: string;
  period_label: string;
  period_start_year: number;
  period_end_year: number;
  source_summary: string;
  canonical_sha256: string;
  status: string;
};

function toVersionMeta(row: VersionRow): SaltDatasetVersionMeta {
  return {
    id: row.id,
    versionLabel: row.version_label,
    periodLabel: row.period_label,
    periodStartYear: row.period_start_year,
    periodEndYear: row.period_end_year,
    sourceSummary: row.source_summary,
    canonicalSha256: row.canonical_sha256,
  };
}

export type ActiveSaltVersionsSummary = Readonly<{
  propertyTax: SaltDatasetVersionMeta | null;
  propertyTaxHistoricalCount: number;
  propertyTaxZcta: SaltDatasetVersionMeta | null;
  propertyTaxZctaHistoricalCount: number;
  salesTax: SaltDatasetVersionMeta | null;
  localIncomeTax: SaltDatasetVersionMeta | null;
}>;

export async function getActiveSaltVersionsSummary(): Promise<ActiveSaltVersionsSummary> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("finance_salt_dataset_versions")
    .select(
      "id, dataset_domain, version_label, period_label, period_start_year, period_end_year, source_summary, canonical_sha256, status",
    )
    .in("status", ["published", "archived"])
    .order("period_end_year", { ascending: false });

  const rows = (data ?? []) as VersionRow[];
  const propertyTaxPublished = rows.find(
    (r) => r.dataset_domain === "property_tax_acs" && r.status === "published",
  );
  const propertyTaxAll = rows.filter((r) => r.dataset_domain === "property_tax_acs");
  const propertyTaxZctaPublished = rows.find(
    (r) => r.dataset_domain === "property_tax_acs_zcta" && r.status === "published",
  );
  const propertyTaxZctaAll = rows.filter((r) => r.dataset_domain === "property_tax_acs_zcta");
  const salesTaxPublished = rows.find(
    (r) => r.dataset_domain === "sales_tax" && r.status === "published",
  );
  const localIncomePublished = rows.find(
    (r) => r.dataset_domain === "local_income_tax" && r.status === "published",
  );

  return {
    propertyTax: propertyTaxPublished ? toVersionMeta(propertyTaxPublished) : null,
    propertyTaxHistoricalCount: propertyTaxAll.length,
    propertyTaxZcta: propertyTaxZctaPublished ? toVersionMeta(propertyTaxZctaPublished) : null,
    propertyTaxZctaHistoricalCount: propertyTaxZctaAll.length,
    salesTax: salesTaxPublished ? toVersionMeta(salesTaxPublished) : null,
    localIncomeTax: localIncomePublished ? toVersionMeta(localIncomePublished) : null,
  };
}

async function resolveLocationSaltRows(location: StateLocalTaxLocationInput) {
  const supabase = createSupabaseAdminClient();

  const { data: versionData } = await supabase
    .from("finance_salt_dataset_versions")
    .select(
      "id, dataset_domain, version_label, period_label, period_start_year, period_end_year, source_summary, canonical_sha256, status",
    )
    .in("status", ["published", "archived"])
    .order("period_end_year", { ascending: false });

  const versions = (versionData ?? []) as VersionRow[];
  const propVersions = versions.filter((v) => v.dataset_domain === "property_tax_acs");
  const propPublished = propVersions.find((v) => v.status === "published") ?? null;
  const propZctaVersions = versions.filter((v) => v.dataset_domain === "property_tax_acs_zcta");
  const propZctaPublished = propZctaVersions.find((v) => v.status === "published") ?? null;
  const salesPublished =
    versions.find((v) => v.dataset_domain === "sales_tax" && v.status === "published") ?? null;
  const localIncPublished =
    versions.find((v) => v.dataset_domain === "local_income_tax" && v.status === "published") ??
    null;

  let currentPropertyTaxRow: PropertyTaxDatasetRecord | null = null;
  const historicalPropertyTaxRows: PropertyTaxDatasetRecord[] = [];
  let currentPropertyTaxZctaRow: PropertyTaxZctaDatasetRecord | null = null;
  const historicalPropertyTaxZctaRows: PropertyTaxZctaDatasetRecord[] = [];

  if (location.countyFips && propVersions.length > 0) {
    const versionById = new Map(propVersions.map((v) => [v.id, v]));
    const { data: propRows } = await supabase
      .from("finance_salt_property_tax_rates")
      .select(
        "dataset_version_id, county_fips, acs_start_year, acs_end_year, effective_rate_ppm, availability, unavailability_reason",
      )
      .in(
        "dataset_version_id",
        propVersions.map((v) => v.id),
      )
      .eq("county_fips", location.countyFips);

    for (const r of (propRows ?? []) as Array<{
      dataset_version_id: string;
      county_fips: string;
      acs_start_year: number;
      acs_end_year: number;
      effective_rate_ppm: number | null;
      availability: "VERIFIED" | "UNAVAILABLE";
      unavailability_reason: string | null;
    }>) {
      const meta = versionById.get(r.dataset_version_id);
      if (!meta) continue;
      const mapped: PropertyTaxDatasetRecord = {
        countyFips: r.county_fips,
        acsStartYear: r.acs_start_year,
        acsEndYear: r.acs_end_year,
        effectiveRatePpm: r.effective_rate_ppm,
        availability: r.availability,
        unavailabilityReason: r.unavailability_reason,
        versionLabel: meta.version_label,
        periodLabel: meta.period_label,
      };
      historicalPropertyTaxRows.push(mapped);
      if (propPublished && r.dataset_version_id === propPublished.id) {
        currentPropertyTaxRow = mapped;
      }
    }
    historicalPropertyTaxRows.sort((a, b) => b.acsEndYear - a.acsEndYear);
  }

  if (location.zipCode && propZctaVersions.length > 0) {
    const zctaVersionById = new Map(propZctaVersions.map((v) => [v.id, v]));
    const { data: zctaRows } = await supabase
      .from("finance_salt_zcta_property_tax_rates")
      .select(
        "dataset_version_id, zcta5, acs_start_year, acs_end_year, effective_rate_ppm, availability, unavailability_reason",
      )
      .in(
        "dataset_version_id",
        propZctaVersions.map((v) => v.id),
      )
      .eq("zcta5", location.zipCode);

    for (const r of (zctaRows ?? []) as Array<{
      dataset_version_id: string;
      zcta5: string;
      acs_start_year: number;
      acs_end_year: number;
      effective_rate_ppm: number | null;
      availability: "VERIFIED" | "UNAVAILABLE";
      unavailability_reason: string | null;
    }>) {
      const meta = zctaVersionById.get(r.dataset_version_id);
      if (!meta) continue;
      const mapped: PropertyTaxZctaDatasetRecord = {
        zcta5: r.zcta5,
        acsStartYear: r.acs_start_year,
        acsEndYear: r.acs_end_year,
        effectiveRatePpm: r.effective_rate_ppm,
        availability: r.availability,
        unavailabilityReason: r.unavailability_reason,
        versionLabel: meta.version_label,
        periodLabel: meta.period_label,
      };
      historicalPropertyTaxZctaRows.push(mapped);
      if (propZctaPublished && r.dataset_version_id === propZctaPublished.id) {
        currentPropertyTaxZctaRow = mapped;
      }
    }
    historicalPropertyTaxZctaRows.sort((a, b) => b.acsEndYear - a.acsEndYear);
  }

  let stateSalesTaxRow: SalesTaxDatasetRecord | null = null;
  let localSalesTaxRow: SalesTaxDatasetRecord | null = null;

  if (salesPublished) {
    const { data: stateRows } = await supabase
      .from("finance_salt_sales_tax_rates")
      .select(
        "scope_type, state_rate_ppm, local_rate_min_ppm, local_rate_max_ppm, combined_rate_min_ppm, combined_rate_max_ppm, jurisdiction_count, availability, source_code, unavailability_reason",
      )
      .eq("dataset_version_id", salesPublished.id)
      .eq("scope_type", "state")
      .eq("state_ab", location.stateCode)
      .limit(1);

    if (stateRows && stateRows.length > 0) {
      const s = stateRows[0] as {
        scope_type: "state";
        state_rate_ppm: number;
        local_rate_min_ppm: number | null;
        local_rate_max_ppm: number | null;
        combined_rate_min_ppm: number | null;
        combined_rate_max_ppm: number | null;
        jurisdiction_count: number;
        availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
        source_code: string;
        unavailability_reason: string | null;
      };
      stateSalesTaxRow = {
        scopeType: s.scope_type,
        stateRatePpm: s.state_rate_ppm,
        localRateMinPpm: s.local_rate_min_ppm,
        localRateMaxPpm: s.local_rate_max_ppm,
        combinedRateMinPpm: s.combined_rate_min_ppm,
        combinedRateMaxPpm: s.combined_rate_max_ppm,
        jurisdictionCount: s.jurisdiction_count,
        availability: s.availability,
        sourceCode: s.source_code,
        unavailabilityReason: s.unavailability_reason,
      };
    }

    if (location.zipCode) {
      const { data: zipRows } = await supabase
        .from("finance_salt_sales_tax_rates")
        .select(
          "scope_type, state_rate_ppm, local_rate_min_ppm, local_rate_max_ppm, combined_rate_min_ppm, combined_rate_max_ppm, jurisdiction_count, availability, source_code, unavailability_reason",
        )
        .eq("dataset_version_id", salesPublished.id)
        .eq("scope_type", "zip_summary")
        .eq("zip_code", location.zipCode)
        .limit(1);

      if (zipRows && zipRows.length > 0) {
        const z = zipRows[0] as {
          scope_type: "zip_summary";
          state_rate_ppm: number;
          local_rate_min_ppm: number | null;
          local_rate_max_ppm: number | null;
          combined_rate_min_ppm: number | null;
          combined_rate_max_ppm: number | null;
          jurisdiction_count: number;
          availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
          source_code: string;
          unavailability_reason: string | null;
        };
        localSalesTaxRow = {
          scopeType: z.scope_type,
          stateRatePpm: z.state_rate_ppm,
          localRateMinPpm: z.local_rate_min_ppm,
          localRateMaxPpm: z.local_rate_max_ppm,
          combinedRateMinPpm: z.combined_rate_min_ppm,
          combinedRateMaxPpm: z.combined_rate_max_ppm,
          jurisdictionCount: z.jurisdiction_count,
          availability: z.availability,
          sourceCode: z.source_code,
          unavailabilityReason: z.unavailability_reason,
        };
      }
    }

    if (!localSalesTaxRow && location.countyFips) {
      const { data: countySalesRows } = await supabase
        .from("finance_salt_sales_tax_rates")
        .select(
          "scope_type, state_rate_ppm, local_rate_min_ppm, local_rate_max_ppm, combined_rate_min_ppm, combined_rate_max_ppm, jurisdiction_count, availability, source_code, unavailability_reason",
        )
        .eq("dataset_version_id", salesPublished.id)
        .eq("scope_type", "county")
        .eq("county_fips", location.countyFips)
        .limit(1);

      if (countySalesRows && countySalesRows.length > 0) {
        const c = countySalesRows[0] as {
          scope_type: "county";
          state_rate_ppm: number;
          local_rate_min_ppm: number | null;
          local_rate_max_ppm: number | null;
          combined_rate_min_ppm: number | null;
          combined_rate_max_ppm: number | null;
          jurisdiction_count: number;
          availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
          source_code: string;
          unavailability_reason: string | null;
        };
        localSalesTaxRow = {
          scopeType: c.scope_type,
          stateRatePpm: c.state_rate_ppm,
          localRateMinPpm: c.local_rate_min_ppm,
          localRateMaxPpm: c.local_rate_max_ppm,
          combinedRateMinPpm: c.combined_rate_min_ppm,
          combinedRateMaxPpm: c.combined_rate_max_ppm,
          jurisdictionCount: c.jurisdiction_count,
          availability: c.availability,
          sourceCode: c.source_code,
          unavailabilityReason: c.unavailability_reason,
        };
      }
    }
  }

  let localIncomeTaxRow: LocalIncomeTaxDatasetRecord | null = null;
  if (localIncPublished) {
    // 1. Check confirmed state_none first
    const { data: noneRows } = await supabase
      .from("finance_salt_local_income_tax_rates")
      .select(
        "scope_type, place_name, tax_model, rate_ppm, model_params, availability, source_reference, unavailability_reason",
      )
      .eq("dataset_version_id", localIncPublished.id)
      .eq("scope_type", "state_none")
      .eq("state_ab", location.stateCode)
      .limit(1);

    if (noneRows && noneRows.length > 0) {
      const r = noneRows[0] as {
        scope_type: "state_none";
        place_name: string | null;
        tax_model: string;
        rate_ppm: number | null;
        model_params: Record<string, unknown>;
        availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
        source_reference: string;
        unavailability_reason: string | null;
      };
      localIncomeTaxRow = {
        scopeType: r.scope_type,
        placeName: r.place_name,
        taxModel: r.tax_model,
        ratePpm: r.rate_ppm,
        modelParams: r.model_params ?? {},
        availability: r.availability,
        sourceReference: r.source_reference,
        unavailabilityReason: r.unavailability_reason,
      };
    } else if (location.countyFips) {
      const { data: countyRows } = await supabase
        .from("finance_salt_local_income_tax_rates")
        .select(
          "scope_type, place_name, tax_model, rate_ppm, model_params, availability, source_reference, unavailability_reason",
        )
        .eq("dataset_version_id", localIncPublished.id)
        .eq("county_fips", location.countyFips)
        .in("scope_type", ["county", "regional"])
        .limit(1);

      if (countyRows && countyRows.length > 0) {
        const r = countyRows[0] as {
          scope_type: "county" | "regional";
          place_name: string | null;
          tax_model: string;
          rate_ppm: number | null;
          model_params: Record<string, unknown>;
          availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
          source_reference: string;
          unavailability_reason: string | null;
        };
        localIncomeTaxRow = {
          scopeType: r.scope_type,
          placeName: r.place_name,
          taxModel: r.tax_model,
          ratePpm: r.rate_ppm,
          modelParams: r.model_params ?? {},
          availability: r.availability,
          sourceReference: r.source_reference,
          unavailabilityReason: r.unavailability_reason,
        };
      }
    }
  }

  return {
    propertyTaxVersion: propPublished ? toVersionMeta(propPublished) : null,
    currentPropertyTaxRow,
    historicalPropertyTaxRows,
    propertyTaxZctaVersion: propZctaPublished ? toVersionMeta(propZctaPublished) : null,
    currentPropertyTaxZctaRow,
    historicalPropertyTaxZctaRows,
    salesTaxVersion: salesPublished ? toVersionMeta(salesPublished) : null,
    stateSalesTaxRow,
    localSalesTaxRow,
    localIncomeTaxVersion: localIncPublished ? toVersionMeta(localIncPublished) : null,
    localIncomeTaxRow,
  };
}

export async function evaluateStateLocalTaxServer(input: Readonly<{
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  tier: StateLocalTaxAudienceTier;
  location: StateLocalTaxLocationInput;
}>): Promise<StateLocalTaxResult> {
  const bound = await resolveGovernedCalculatorBinding(input.taxYear);
  if (!bound) {
    throw new Error(`Published income tax ruleset for ${input.taxYear} is unavailable.`);
  }

  const salt = await resolveLocationSaltRows(input.location);
  return calculateStateLocalTax({
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    tier: input.tier,
    location: input.location,
    incomeRuleset: bound.ruleset,
    incomeRulesetSha256: bound.canonicalSha256,
    authorizationProvider: bound.authorizationProvider,
    ...salt,
  });
}

export async function evaluateStateLocalTaxComparisonServer(input: Readonly<{
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  tier: "pro" | "power";
  locationA: StateLocalTaxLocationInput;
  locationB: StateLocalTaxLocationInput;
}>): Promise<StateLocalTaxComparisonResult> {
  const [resultA, resultB] = await Promise.all([
    evaluateStateLocalTaxServer({
      taxYear: input.taxYear,
      filingStatus: input.filingStatus,
      tier: input.tier,
      location: input.locationA,
    }),
    evaluateStateLocalTaxServer({
      taxYear: input.taxYear,
      filingStatus: input.filingStatus,
      tier: input.tier,
      location: input.locationB,
    }),
  ]);

  return compareStateLocalTaxLocations(resultA, resultB);
}
