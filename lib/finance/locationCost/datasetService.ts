import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";

const asMoneyCents = (v: number): MoneyCents => v as MoneyCents;
import type {
  ResolvedBlsCeRecord,
  ResolvedChildcareRecord,
  ResolvedHudFmrRecord,
  ResolvedLocationCostData,
  ResolvedPropertyTaxRateRecord,
  ResolvedRppRecord,
} from "@/lib/finance/locationCost/types";

type ColVersionRow = {
  id: string;
  dataset_domain: "bea_rpp" | "hud_fmr" | "bls_ce" | "dol_ndcp";
  version_label: string;
  vintage_year: number;
};

export type ActiveColDatasetVersions = {
  readonly beaRpp: ColVersionRow | null;
  readonly hudFmr: ColVersionRow | null;
  readonly blsCe: ColVersionRow | null;
  readonly dolNdcp: ColVersionRow | null;
};

/**
 * Loads currently published COL dataset version headers.
 * Fails closed gracefully (all null) if Migration 042 has not yet been applied or datasets are unpublished.
 */
export async function getActiveColDatasetVersions(): Promise<ActiveColDatasetVersions> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("finance_col_dataset_versions")
      .select("id, dataset_domain, version_label, vintage_year")
      .eq("status", "published");

    if (error || !data) {
      return { beaRpp: null, hudFmr: null, blsCe: null, dolNdcp: null };
    }

    const rows = data as ColVersionRow[];
    return {
      beaRpp: rows.find((r) => r.dataset_domain === "bea_rpp") ?? null,
      hudFmr: rows.find((r) => r.dataset_domain === "hud_fmr") ?? null,
      blsCe: rows.find((r) => r.dataset_domain === "bls_ce") ?? null,
      dolNdcp: rows.find((r) => r.dataset_domain === "dol_ndcp") ?? null,
    };
  } catch {
    return { beaRpp: null, hudFmr: null, blsCe: null, dolNdcp: null };
  }
}

async function resolveRppForLocation(
  version: ColVersionRow | null,
  stateAb: string,
  countyFips?: string | null,
): Promise<ResolvedRppRecord | null> {
  if (!version) return null;
  const supabase = createSupabaseAdminClient();

  if (countyFips) {
    const { data: mapRow } = await supabase
      .from("finance_col_county_cbsa_map")
      .select("cbsa_code, is_metro")
      .eq("dataset_version_id", version.id)
      .eq("county_fips", countyFips)
      .maybeSingle();

    if (mapRow?.is_metro && mapRow.cbsa_code) {
      const { data: msaRow } = await supabase
        .from("finance_col_rpp_indices")
        .select("geo_name, all_items_bps, goods_bps, rents_bps, utilities_bps, other_services_bps")
        .eq("dataset_version_id", version.id)
        .eq("geo_type", "msa")
        .eq("geo_code", mapRow.cbsa_code)
        .maybeSingle();

      if (msaRow) {
        return {
          datasetVersionId: version.id,
          versionLabel: version.version_label,
          vintageYear: version.vintage_year,
          geoScope: "METRO_AREA",
          geoName: msaRow.geo_name,
          allItemsBps: msaRow.all_items_bps,
          goodsBps: msaRow.goods_bps,
          rentsBps: msaRow.rents_bps,
          utilitiesBps: msaRow.utilities_bps,
          otherServicesBps: msaRow.other_services_bps,
        };
      }
    }

    // Non-metro county fallback: PARPP state non-metro portion
    const { data: nonMetroRow } = await supabase
      .from("finance_col_rpp_indices")
      .select("geo_name, all_items_bps, goods_bps, rents_bps, utilities_bps, other_services_bps")
      .eq("dataset_version_id", version.id)
      .eq("geo_type", "state_nonmetro")
      .eq("geo_code", stateAb)
      .maybeSingle();

    if (nonMetroRow) {
      return {
        datasetVersionId: version.id,
        versionLabel: version.version_label,
        vintageYear: version.vintage_year,
        geoScope: "STATE_NONMETRO",
        geoName: nonMetroRow.geo_name,
        allItemsBps: nonMetroRow.all_items_bps,
        goodsBps: nonMetroRow.goods_bps,
        rentsBps: nonMetroRow.rents_bps,
        utilitiesBps: nonMetroRow.utilities_bps,
        otherServicesBps: nonMetroRow.other_services_bps,
      };
    }
  }

  // State-level SARPP
  const { data: stateRow } = await supabase
    .from("finance_col_rpp_indices")
    .select("geo_name, all_items_bps, goods_bps, rents_bps, utilities_bps, other_services_bps")
    .eq("dataset_version_id", version.id)
    .eq("geo_type", "state")
    .eq("geo_code", stateAb)
    .maybeSingle();

  if (!stateRow) return null;
  return {
    datasetVersionId: version.id,
    versionLabel: version.version_label,
    vintageYear: version.vintage_year,
    geoScope: "STATE",
    geoName: stateRow.geo_name,
    allItemsBps: stateRow.all_items_bps,
    goodsBps: stateRow.goods_bps,
    rentsBps: stateRow.rents_bps,
    utilitiesBps: stateRow.utilities_bps,
    otherServicesBps: stateRow.other_services_bps,
  };
}

async function resolveHudFmrForLocation(
  version: ColVersionRow | null,
  stateAb: string,
  countyFips?: string | null,
  zipCode?: string | null,
): Promise<ResolvedHudFmrRecord | null> {
  if (!version) return null;
  const supabase = createSupabaseAdminClient();

  const tryLookup = async (
    scopeType: "zcta" | "county" | "state",
    geoCode: string,
    geoScope: "ZIP_AREA" | "COUNTY" | "STATE",
  ): Promise<ResolvedHudFmrRecord | null> => {
    const { data } = await supabase
      .from("finance_col_hud_fmr_rates")
      .select("br0_cents, br1_cents, br2_cents, br3_cents, br4_cents")
      .eq("dataset_version_id", version.id)
      .eq("scope_type", scopeType)
      .eq("geo_code", geoCode)
      .maybeSingle();

    if (!data) return null;
    return {
      datasetVersionId: version.id,
      versionLabel: version.version_label,
      vintageYear: version.vintage_year,
      geoScope,
      br0Cents: asMoneyCents(data.br0_cents),
      br1Cents: asMoneyCents(data.br1_cents),
      br2Cents: asMoneyCents(data.br2_cents),
      br3Cents: asMoneyCents(data.br3_cents),
      br4Cents: asMoneyCents(data.br4_cents),
    };
  };

  if (zipCode) {
    const zctaHit = await tryLookup("zcta", zipCode, "ZIP_AREA");
    if (zctaHit) return zctaHit;
  }
  if (countyFips) {
    const countyHit = await tryLookup("county", countyFips, "COUNTY");
    if (countyHit) return countyHit;
  }
  return tryLookup("state", stateAb, "STATE");
}

async function resolveBlsCeForHousehold(
  version: ColVersionRow | null,
  householdSize: number,
): Promise<ResolvedBlsCeRecord | null> {
  if (!version) return null;
  const clampedSize = Math.min(5, Math.max(1, Math.floor(householdSize))) as 1 | 2 | 3 | 4 | 5;
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("finance_col_bls_ce_baselines")
    .select(
      "household_size, food_home_cents, food_away_cents, transportation_cents, utilities_cents, healthcare_cents, other_non_tax_cents",
    )
    .eq("dataset_version_id", version.id)
    .eq("household_size", clampedSize)
    .maybeSingle();

  if (!data) return null;
  return {
    datasetVersionId: version.id,
    versionLabel: version.version_label,
    vintageYear: version.vintage_year,
    householdSize: clampedSize,
    foodHomeAnnualCents: asMoneyCents(data.food_home_cents),
    foodAwayAnnualCents: asMoneyCents(data.food_away_cents),
    transportationAnnualCents: asMoneyCents(data.transportation_cents),
    utilitiesAnnualCents: asMoneyCents(data.utilities_cents),
    healthcareAnnualCents: asMoneyCents(data.healthcare_cents),
    otherNonTaxAnnualCents: asMoneyCents(data.other_non_tax_cents),
  };
}

async function resolveChildcareForLocation(
  version: ColVersionRow | null,
  stateAb: string,
  countyFips?: string | null,
): Promise<ResolvedChildcareRecord | null> {
  if (!version) return null;
  const supabase = createSupabaseAdminClient();

  if (countyFips) {
    const { data: countyRow } = await supabase
      .from("finance_col_childcare_rates")
      .select("preschool_monthly_cents, availability, unavailability_reason")
      .eq("dataset_version_id", version.id)
      .eq("scope_type", "county")
      .eq("geo_code", countyFips)
      .maybeSingle();

    if (countyRow?.availability === "VERIFIED" && countyRow.preschool_monthly_cents !== null) {
      return {
        datasetVersionId: version.id,
        versionLabel: version.version_label,
        vintageYear: version.vintage_year,
        geoScope: "COUNTY",
        availability: "VERIFIED",
        preschoolMonthlyCents: asMoneyCents(countyRow.preschool_monthly_cents),
        unavailabilityReason: null,
      };
    }
  }

  // Founder Decision #3: County -> State Median fallback with explicit disclosure.
  const { data: stateRow } = await supabase
    .from("finance_col_childcare_rates")
    .select("preschool_monthly_cents, availability, unavailability_reason")
    .eq("dataset_version_id", version.id)
    .eq("scope_type", "state_median")
    .eq("geo_code", stateAb)
    .maybeSingle();

  if (stateRow?.availability === "VERIFIED" && stateRow.preschool_monthly_cents !== null) {
    return {
      datasetVersionId: version.id,
      versionLabel: version.version_label,
      vintageYear: version.vintage_year,
      geoScope: "STATE_FALLBACK",
      availability: "VERIFIED",
      preschoolMonthlyCents: asMoneyCents(stateRow.preschool_monthly_cents),
      unavailabilityReason: null,
    };
  }

  return {
    datasetVersionId: version.id,
    versionLabel: version.version_label,
    vintageYear: version.vintage_year,
    geoScope: "NONE",
    availability: "UNAVAILABLE",
    preschoolMonthlyCents: null,
    unavailabilityReason: stateRow?.unavailability_reason ?? "NDCP_UNAVAILABLE",
  };
}

/**
 * Reuses Calculator #2's published ACS ZCTA & County property-tax tables (zero duplication).
 */
async function resolvePropertyTaxFromSalt(
  countyFips?: string | null,
  zipCode?: string | null,
): Promise<ResolvedPropertyTaxRateRecord | null> {
  if (!countyFips && !zipCode) return null;
  try {
    const supabase = createSupabaseAdminClient();
    const { data: versions } = await supabase
      .from("finance_salt_dataset_versions")
      .select("id, dataset_domain, version_label")
      .eq("status", "published")
      .in("dataset_domain", ["property_tax_acs_zcta", "property_tax_acs"]);

    if (!versions?.length) return null;

    const zctaVer = versions.find((v) => v.dataset_domain === "property_tax_acs_zcta");
    const countyVer = versions.find((v) => v.dataset_domain === "property_tax_acs");

    if (zipCode && zctaVer) {
      const { data: zctaRow } = await supabase
        .from("finance_salt_zcta_property_tax_rates")
        .select("effective_rate_ppm, availability")
        .eq("dataset_version_id", zctaVer.id)
        .eq("zcta5", zipCode)
        .maybeSingle();

      if (zctaRow?.availability === "VERIFIED" && zctaRow.effective_rate_ppm !== null) {
        return {
          datasetVersionId: zctaVer.id,
          versionLabel: zctaVer.version_label,
          geoScope: "ZIP_AREA",
          effectiveRatePpm: zctaRow.effective_rate_ppm,
          availability: "VERIFIED",
        };
      }
    }

    if (countyFips && countyVer) {
      const { data: countyRow } = await supabase
        .from("finance_salt_property_tax_rates")
        .select("effective_rate_ppm, availability")
        .eq("dataset_version_id", countyVer.id)
        .eq("county_fips", countyFips)
        .maybeSingle();

      if (countyRow?.availability === "VERIFIED" && countyRow.effective_rate_ppm !== null) {
        return {
          datasetVersionId: countyVer.id,
          versionLabel: countyVer.version_label,
          geoScope: "COUNTY",
          effectiveRatePpm: countyRow.effective_rate_ppm,
          availability: "VERIFIED",
        };
      }
    }

    return {
      datasetVersionId: countyVer?.id ?? zctaVer?.id ?? null,
      versionLabel: countyVer?.version_label ?? zctaVer?.version_label ?? null,
      geoScope: "NONE",
      effectiveRatePpm: null,
      availability: "UNAVAILABLE",
    };
  } catch {
    return null;
  }
}

export async function loadLocationCostData(params: {
  readonly versions: ActiveColDatasetVersions;
  readonly stateCode: string;
  readonly countyFips?: string | null;
  readonly zipCode?: string | null;
  readonly householdSize: number;
  readonly includeChildcare: boolean;
  readonly includePropertyTax: boolean;
}): Promise<ResolvedLocationCostData> {
  const [rpp, hudFmr, blsCe, childcare, propertyTax] = await Promise.all([
    resolveRppForLocation(params.versions.beaRpp, params.stateCode, params.countyFips),
    resolveHudFmrForLocation(
      params.versions.hudFmr,
      params.stateCode,
      params.countyFips,
      params.zipCode,
    ),
    resolveBlsCeForHousehold(params.versions.blsCe, params.householdSize),
    params.includeChildcare
      ? resolveChildcareForLocation(params.versions.dolNdcp, params.stateCode, params.countyFips)
      : Promise.resolve(null),
    params.includePropertyTax
      ? resolvePropertyTaxFromSalt(params.countyFips, params.zipCode)
      : Promise.resolve(null),
  ]);

  return { rpp, hudFmr, blsCe, childcare, propertyTax };
}
