import { canonicalJsonSha256, sha256Hex } from "@/lib/finance/saltImport/canonicalHash";

export type ColDatasetDomain = "bea_rpp" | "hud_fmr" | "bls_ce" | "dol_ndcp";

export type NormalizedRppRow = {
  readonly geo_type: "state" | "msa" | "state_nonmetro";
  readonly geo_code: string;
  readonly geo_name: string;
  readonly all_items_bps: number;
  readonly goods_bps: number;
  readonly rents_bps: number;
  readonly utilities_bps: number;
  readonly other_services_bps: number;
};

export type NormalizedCountyCbsaRow = {
  readonly county_fips: string;
  readonly state_ab: string;
  readonly cbsa_code: string | null;
  readonly cbsa_title: string | null;
  readonly is_metro: boolean;
};

export type NormalizedHudFmrRow = {
  readonly scope_type: "state" | "county" | "zcta";
  readonly geo_code: string;
  readonly state_ab: string;
  readonly br0_cents: number;
  readonly br1_cents: number;
  readonly br2_cents: number;
  readonly br3_cents: number;
  readonly br4_cents: number;
};

export type NormalizedBlsCeRow = {
  readonly household_size: 1 | 2 | 3 | 4 | 5;
  readonly food_home_cents: number;
  readonly food_away_cents: number;
  readonly transportation_cents: number;
  readonly utilities_cents: number;
  readonly healthcare_cents: number;
  readonly other_non_tax_cents: number;
};

export type NormalizedChildcareRow = {
  readonly scope_type: "county" | "state_median";
  readonly geo_code: string;
  readonly state_ab: string;
  readonly infant_monthly_cents: number | null;
  readonly toddler_monthly_cents: number | null;
  readonly preschool_monthly_cents: number | null;
  readonly school_age_monthly_cents: number | null;
  readonly availability: "VERIFIED" | "UNAVAILABLE";
  readonly unavailability_reason: string | null;
};

export type ColNormalizedPayload<TRow> = {
  readonly datasetDomain: ColDatasetDomain;
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly effectiveStart: string;
  readonly sourceSummary: string;
  readonly sourceSha256: string;
  readonly canonicalSha256: string;
  readonly rows: readonly TRow[];
  readonly secondaryRows?: readonly NormalizedCountyCbsaRow[];
  readonly validationReport: Readonly<Record<string, number | string | boolean>>;
};

/**
 * Converts a BEA RPP index value (e.g. 100.0 or 112.45) to integer basis points (10000 or 11245)
 * using half-away-from-zero integer rounding.
 */
export function parseRppIndexToBps(raw: string | number): number {
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num < 30 || num > 400) {
    throw new RangeError(`RPP index out of supported bounds: ${String(raw)}`);
  }
  return Math.round(num * 100);
}

/**
 * Converts a positive dollar value (e.g. 1450 or "1450.50") to integer US cents.
 */
export function parseDollarsToIntegerCents(raw: string | number, allowZero = false): number {
  const cleaned = typeof raw === "number" ? String(raw) : String(raw).trim().replace(/[$,]/g, "");
  const num = Number(cleaned);
  if (!Number.isFinite(num) || (allowZero ? num < 0 : num <= 0)) {
    throw new RangeError(`Dollar amount invalid: ${String(raw)}`);
  }
  const cents = Math.round(num * 100);
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Dollar amount exceeds safe integer cents: ${String(raw)}`);
  }
  return cents;
}

export function normalizeBeaRppPayload(params: {
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly effectiveStart: string;
  readonly sourceSummary: string;
  readonly rawSourceText: string;
  readonly rppInputs: readonly {
    readonly geoType: "state" | "msa" | "state_nonmetro";
    readonly geoCode: string;
    readonly geoName: string;
    readonly allItems: number | string;
    readonly goods: number | string;
    readonly rents: number | string;
    readonly utilities: number | string;
    readonly otherServices: number | string;
  }[];
  readonly countyCbsaInputs: readonly {
    readonly countyFips: string;
    readonly stateAb: string;
    readonly cbsaCode?: string | null;
    readonly cbsaTitle?: string | null;
    readonly isMetro: boolean;
  }[];
}): ColNormalizedPayload<NormalizedRppRow> {
  const rows: NormalizedRppRow[] = params.rppInputs
    .map((item) => ({
      geo_type: item.geoType,
      geo_code: item.geoCode.trim().toUpperCase(),
      geo_name: item.geoName.trim(),
      all_items_bps: parseRppIndexToBps(item.allItems),
      goods_bps: parseRppIndexToBps(item.goods),
      rents_bps: parseRppIndexToBps(item.rents),
      utilities_bps: parseRppIndexToBps(item.utilities),
      other_services_bps: parseRppIndexToBps(item.otherServices),
    }))
    .sort((a, b) =>
      a.geo_type !== b.geo_type
        ? a.geo_type.localeCompare(b.geo_type)
        : a.geo_code.localeCompare(b.geo_code),
    );

  const secondaryRows: NormalizedCountyCbsaRow[] = params.countyCbsaInputs
    .map((item) => {
      const fips = item.countyFips.trim().padStart(5, "0");
      if (!/^[0-9]{5}$/.test(fips)) {
        throw new RangeError(`Invalid county_fips: ${item.countyFips}`);
      }
      const cbsa = item.isMetro && item.cbsaCode ? item.cbsaCode.trim().padStart(5, "0") : null;
      return {
        county_fips: fips,
        state_ab: item.stateAb.trim().toUpperCase(),
        cbsa_code: cbsa,
        cbsa_title: cbsa && item.cbsaTitle ? item.cbsaTitle.trim() : null,
        is_metro: Boolean(item.isMetro && cbsa),
      };
    })
    .sort((a, b) => a.county_fips.localeCompare(b.county_fips));

  const stateCount = rows.filter((r) => r.geo_type === "state").length;
  const msaCount = rows.filter((r) => r.geo_type === "msa").length;
  const nonMetroCount = rows.filter((r) => r.geo_type === "state_nonmetro").length;

  return {
    datasetDomain: "bea_rpp",
    versionLabel: params.versionLabel,
    vintageYear: params.vintageYear,
    effectiveStart: params.effectiveStart,
    sourceSummary: params.sourceSummary,
    sourceSha256: sha256Hex(params.rawSourceText),
    canonicalSha256: canonicalJsonSha256({ rows, secondaryRows }),
    rows,
    secondaryRows,
    validationReport: {
      stateCount,
      msaCount,
      nonMetroCount,
      countyMapCount: secondaryRows.length,
    },
  };
}

function medianInteger(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function normalizeHudFmrPayload(params: {
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly effectiveStart: string;
  readonly sourceSummary: string;
  readonly rawSourceText: string;
  readonly entries: readonly {
    readonly scopeType: "county" | "zcta";
    readonly geoCode: string;
    readonly stateAb: string;
    readonly br0Dollars: number | string;
    readonly br1Dollars: number | string;
    readonly br2Dollars: number | string;
    readonly br3Dollars: number | string;
    readonly br4Dollars: number | string;
  }[];
}): ColNormalizedPayload<NormalizedHudFmrRow> {
  const baseRows: NormalizedHudFmrRow[] = params.entries.map((entry) => ({
    scope_type: entry.scopeType,
    geo_code: entry.geoCode.trim().padStart(5, "0"),
    state_ab: entry.stateAb.trim().toUpperCase(),
    br0_cents: parseDollarsToIntegerCents(entry.br0Dollars),
    br1_cents: parseDollarsToIntegerCents(entry.br1Dollars),
    br2_cents: parseDollarsToIntegerCents(entry.br2Dollars),
    br3_cents: parseDollarsToIntegerCents(entry.br3Dollars),
    br4_cents: parseDollarsToIntegerCents(entry.br4Dollars),
  }));

  // Compute deterministic state-level median fallback rows from county FMRs.
  const countiesByState = new Map<string, NormalizedHudFmrRow[]>();
  for (const row of baseRows) {
    if (row.scope_type !== "county") continue;
    const list = countiesByState.get(row.state_ab) ?? [];
    list.push(row);
    countiesByState.set(row.state_ab, list);
  }

  const stateRows: NormalizedHudFmrRow[] = [];
  for (const [stateAb, list] of countiesByState.entries()) {
    stateRows.push({
      scope_type: "state",
      geo_code: stateAb,
      state_ab: stateAb,
      br0_cents: medianInteger(list.map((r) => r.br0_cents)),
      br1_cents: medianInteger(list.map((r) => r.br1_cents)),
      br2_cents: medianInteger(list.map((r) => r.br2_cents)),
      br3_cents: medianInteger(list.map((r) => r.br3_cents)),
      br4_cents: medianInteger(list.map((r) => r.br4_cents)),
    });
  }

  const rows = [...stateRows, ...baseRows].sort((a, b) =>
    a.scope_type !== b.scope_type
      ? a.scope_type.localeCompare(b.scope_type)
      : a.geo_code.localeCompare(b.geo_code),
  );

  return {
    datasetDomain: "hud_fmr",
    versionLabel: params.versionLabel,
    vintageYear: params.vintageYear,
    effectiveStart: params.effectiveStart,
    sourceSummary: params.sourceSummary,
    sourceSha256: sha256Hex(params.rawSourceText),
    canonicalSha256: canonicalJsonSha256(rows),
    rows,
    validationReport: {
      stateFallbackCount: stateRows.length,
      countyCount: baseRows.filter((r) => r.scope_type === "county").length,
      zctaCount: baseRows.filter((r) => r.scope_type === "zcta").length,
    },
  };
}

export function normalizeBlsCePayload(params: {
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly effectiveStart: string;
  readonly sourceSummary: string;
  readonly rawSourceText: string;
  /**
   * Annual spending baselines per household size (1..5+).
   * Callers MUST supply strictly non-overlapping categories (no shelter, personal taxes,
   * property taxes, childcare, or pensions/savings).
   */
  readonly baselines: readonly {
    readonly householdSize: 1 | 2 | 3 | 4 | 5;
    readonly foodHomeAnnualDollars: number | string;
    readonly foodAwayAnnualDollars: number | string;
    readonly transportationAnnualDollars: number | string;
    readonly utilitiesAnnualDollars: number | string;
    readonly healthcareAnnualDollars: number | string;
    readonly otherNonTaxAnnualDollars: number | string;
  }[];
}): ColNormalizedPayload<NormalizedBlsCeRow> {
  const rows: NormalizedBlsCeRow[] = params.baselines
    .map((row) => ({
      household_size: row.householdSize,
      food_home_cents: parseDollarsToIntegerCents(row.foodHomeAnnualDollars, true),
      food_away_cents: parseDollarsToIntegerCents(row.foodAwayAnnualDollars, true),
      transportation_cents: parseDollarsToIntegerCents(row.transportationAnnualDollars, true),
      utilities_cents: parseDollarsToIntegerCents(row.utilitiesAnnualDollars, true),
      healthcare_cents: parseDollarsToIntegerCents(row.healthcareAnnualDollars, true),
      other_non_tax_cents: parseDollarsToIntegerCents(row.otherNonTaxAnnualDollars, true),
    }))
    .sort((a, b) => a.household_size - b.household_size);

  if (rows.length !== 5) {
    throw new RangeError(`BLS CE payload must contain all 5 household sizes (1..5+), got ${rows.length}`);
  }

  return {
    datasetDomain: "bls_ce",
    versionLabel: params.versionLabel,
    vintageYear: params.vintageYear,
    effectiveStart: params.effectiveStart,
    sourceSummary: params.sourceSummary,
    sourceSha256: sha256Hex(params.rawSourceText),
    canonicalSha256: canonicalJsonSha256(rows),
    rows,
    validationReport: {
      householdSizeCount: rows.length,
      excludesShelterTaxesChildcareSavings: true,
    },
  };
}

function parseOptionalPositiveMonthlyCents(weeklyDollars: number | string | null | undefined): number | null {
  if (weeklyDollars === null || weeklyDollars === undefined || String(weeklyDollars).trim() === "") {
    return null;
  }
  const num = Number(String(weeklyDollars).trim());
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  // Convert weekly NDCP price to monthly: weekly * 52 / 12, rounded half away from zero in cents.
  return Math.round((num * 52 * 100) / 12);
}

/**
 * Normalizes DOL Women's Bureau NDCP weekly county prices into monthly integer cents,
 * builds deterministic state-median fallback rows per Founder decision #3, and fails closed
 * to UNAVAILABLE whenever a county or state lacks verified childcare data.
 */
export function normalizeDolNdcpPayload(params: {
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly effectiveStart: string;
  readonly sourceSummary: string;
  readonly rawSourceText: string;
  readonly counties: readonly {
    readonly countyFips: string;
    readonly stateAb: string;
    readonly infantWeeklyDollars?: number | string | null;
    readonly toddlerWeeklyDollars?: number | string | null;
    readonly preschoolWeeklyDollars?: number | string | null;
    readonly schoolAgeWeeklyDollars?: number | string | null;
  }[];
}): ColNormalizedPayload<NormalizedChildcareRow> {
  const countyRows: NormalizedChildcareRow[] = params.counties.map((item) => {
    const fips = item.countyFips.trim().padStart(5, "0");
    const stateAb = item.stateAb.trim().toUpperCase();
    const infant = parseOptionalPositiveMonthlyCents(item.infantWeeklyDollars);
    const toddler = parseOptionalPositiveMonthlyCents(item.toddlerWeeklyDollars);
    const preschool = parseOptionalPositiveMonthlyCents(item.preschoolWeeklyDollars);
    const schoolAge = parseOptionalPositiveMonthlyCents(item.schoolAgeWeeklyDollars);

    if (preschool === null) {
      return {
        scope_type: "county",
        geo_code: fips,
        state_ab: stateAb,
        infant_monthly_cents: null,
        toddler_monthly_cents: null,
        preschool_monthly_cents: null,
        school_age_monthly_cents: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "NDCP_COUNTY_SUPPRESSED_OR_MISSING",
      };
    }

    return {
      scope_type: "county",
      geo_code: fips,
      state_ab: stateAb,
      infant_monthly_cents: infant,
      toddler_monthly_cents: toddler,
      preschool_monthly_cents: preschool,
      school_age_monthly_cents: schoolAge,
      availability: "VERIFIED",
      unavailability_reason: null,
    };
  });

  // Build state_median rows strictly from VERIFIED county rows.
  const verifiedByState = new Map<string, NormalizedChildcareRow[]>();
  const allStates = new Set<string>();
  for (const row of countyRows) {
    allStates.add(row.state_ab);
    if (row.availability === "VERIFIED") {
      const list = verifiedByState.get(row.state_ab) ?? [];
      list.push(row);
      verifiedByState.set(row.state_ab, list);
    }
  }

  const stateMedianRows: NormalizedChildcareRow[] = [];
  for (const stateAb of Array.from(allStates).sort()) {
    const list = verifiedByState.get(stateAb) ?? [];
    if (list.length === 0) {
      stateMedianRows.push({
        scope_type: "state_median",
        geo_code: stateAb,
        state_ab: stateAb,
        infant_monthly_cents: null,
        toddler_monthly_cents: null,
        preschool_monthly_cents: null,
        school_age_monthly_cents: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "NDCP_STATE_UNAVAILABLE",
      });
      continue;
    }

    const infants = list.map((r) => r.infant_monthly_cents).filter((v): v is number => v !== null);
    const toddlers = list.map((r) => r.toddler_monthly_cents).filter((v): v is number => v !== null);
    const preschools = list
      .map((r) => r.preschool_monthly_cents)
      .filter((v): v is number => v !== null);
    const schoolAges = list
      .map((r) => r.school_age_monthly_cents)
      .filter((v): v is number => v !== null);

    stateMedianRows.push({
      scope_type: "state_median",
      geo_code: stateAb,
      state_ab: stateAb,
      infant_monthly_cents: infants.length > 0 ? medianInteger(infants) : null,
      toddler_monthly_cents: toddlers.length > 0 ? medianInteger(toddlers) : null,
      preschool_monthly_cents: medianInteger(preschools),
      school_age_monthly_cents: schoolAges.length > 0 ? medianInteger(schoolAges) : null,
      availability: "VERIFIED",
      unavailability_reason: null,
    });
  }

  const rows = [...stateMedianRows, ...countyRows].sort((a, b) =>
    a.scope_type !== b.scope_type
      ? a.scope_type.localeCompare(b.scope_type)
      : a.geo_code.localeCompare(b.geo_code),
  );

  return {
    datasetDomain: "dol_ndcp",
    versionLabel: params.versionLabel,
    vintageYear: params.vintageYear,
    effectiveStart: params.effectiveStart,
    sourceSummary: params.sourceSummary,
    sourceSha256: sha256Hex(params.rawSourceText),
    canonicalSha256: canonicalJsonSha256(rows),
    rows,
    validationReport: {
      verifiedCountyCount: countyRows.filter((r) => r.availability === "VERIFIED").length,
      unavailableCountyCount: countyRows.filter((r) => r.availability === "UNAVAILABLE").length,
      verifiedStateMedianCount: stateMedianRows.filter((r) => r.availability === "VERIFIED").length,
      unavailableStateCount: stateMedianRows.filter((r) => r.availability === "UNAVAILABLE").length,
    },
  };
}
