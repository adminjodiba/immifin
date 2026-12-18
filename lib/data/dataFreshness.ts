export type DataFreshnessStatus = "current" | "due-soon" | "overdue";

export type DatasetUrgency = "Low" | "High";

export type ImmifinDatasetRefreshAction = {
  label: string;
  endpoint: string;
};

export type ImmifinDataset = {
  id: string;
  name: string;
  version: string;
  lastUpdated: string;
  refreshFrequency: string;
  nextRecommendedRefresh: string;
  urgency: DatasetUrgency;
  refreshHint: string;
  refreshSteps: string[];
  /** Optional admin action (e.g. force-refresh cached sheet data). */
  refreshAction?: ImmifinDatasetRefreshAction;
};

export type DataRefreshCenterAlert = {
  status: DataFreshnessStatus;
  message: string;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toUtcDateOnly(value: string | Date): Date {
  if (value instanceof Date) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }

  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatIsoDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getFirstDayOfNextMonth(from: Date): string {
  return formatIsoDate(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1)));
}

function getTenthDayOfNextMonth(from: Date): string {
  return formatIsoDate(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 10)));
}

function buildDatasetCatalog(referenceDate: Date): ImmifinDataset[] {
  const todayIso = formatIsoDate(referenceDate);

  return [
    {
      id: "occupation",
      name: "Occupation dataset",
      version: "O*NET-SOC seed list / 722 occupations",
      lastUpdated: todayIso,
      refreshFrequency: "Every 3 years",
      nextRecommendedRefresh: "2029-07-01",
      urgency: "Low",
      refreshHint:
        "To update occupations, drop the official O*NET-SOC JSON file into lib/h1b/data/ and run the import script.",
      refreshSteps: [
        "Download or prepare onet-soc-2019.json / latest O*NET-SOC JSON",
        "Place it in lib/h1b/data/",
        "Run: npx tsx scripts/import-onet-soc.ts",
        "Restart and verify the occupation picker",
      ],
    },
    {
      id: "dol-prevailing-wage",
      name: "DOL prevailing wage dataset",
      version: "Demo wage data",
      lastUpdated: todayIso,
      refreshFrequency: "Annually",
      nextRecommendedRefresh: "2027-07-01",
      urgency: "High",
      refreshHint:
        "To update wage data, download the latest DOL/FLAG prevailing wage files and import them into the wage data directory.",
      refreshSteps: [
        "Download the latest DOL wage data",
        "Convert or place the wage file into the expected JSON/CSV format",
        "Run the future wage import script",
        "Verify wage levels in the H-1B Wage Level Estimator",
      ],
    },
    {
      id: "h1b-lottery-odds",
      name: "H-1B lottery odds dataset",
      version: "Mock FY assumptions",
      lastUpdated: todayIso,
      refreshFrequency: "Annually / H-1B season",
      nextRecommendedRefresh: "2027-04-01",
      urgency: "High",
      refreshHint:
        "To update lottery assumptions, replace the FY lottery assumptions JSON after USCIS/DHS publishes updated registration and selection data.",
      refreshSteps: [
        "Add the latest fiscal year lottery assumptions file",
        "Update active dataset manifest",
        "Verify wage-level odds and master's cap estimates",
        "Test H-1B Lottery Odds Calculator",
      ],
    },
    {
      id: "visa-stamping-wait-times",
      name: "Visa stamping wait times",
      version: "Immifin GC Dates / stamping_wait_time_current",
      lastUpdated: todayIso,
      refreshFrequency: "Monthly",
      nextRecommendedRefresh: getFirstDayOfNextMonth(referenceDate),
      urgency: "High",
      refreshHint:
        "Each month: archive current sheet data to history, replace current with the latest State Department wait times, then click Data Refresh on this card.",
      refreshSteps: [
        'Every month, copy the data from "stamping_wait_time_current" and paste it into the "stamping_wait_time_history" tab.',
        "Download the data from https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/global-visa-wait-times.html",
        'Download the data as-is and put it in the Google Sheet tab "stamping_wait_time_current" starting from COLUMN B. Update COLUMN A with Last_update_date.',
        "Click the Data Refresh button on this Admin page card.",
      ],
      refreshAction: {
        label: "Data Refresh",
        endpoint: "/api/admin/refresh-visa-stamping",
      },
    },
    {
      id: "visa-bulletin",
      name: "Visa Bulletin dataset",
      version: "Google Sheets feed",
      lastUpdated: todayIso,
      refreshFrequency: "Monthly",
      nextRecommendedRefresh: getTenthDayOfNextMonth(referenceDate),
      urgency: "High",
      refreshHint:
        "Update the Google Sheet tabs with the latest USCIS Visa Bulletin, then click Data Refresh on this card to pull fresh data into the website immediately.",
      refreshSteps: [
        "Update the Google Sheet tabs for Final Action Dates and Dates for Filing",
        "Confirm the published CSV/feed is accessible",
        "Click the Data Refresh button on this Admin page card",
        "Verify Visa Bulletin dashboard and movement tracker",
        "Archive monthly data if needed (separate admin action — not part of Data Refresh)",
      ],
      refreshAction: {
        label: "Data Refresh",
        endpoint: "/api/admin/refresh-visa-bulletin",
      },
    },
    {
      id: "census-gazetteer-counties",
      name: "US Census Gazetteer Counties (Finance)",
      version: "2025 Gazetteer (3,144 counties)",
      lastUpdated: "2026-12-15",
      refreshFrequency: "Annually (Fall)",
      nextRecommendedRefresh: "2027-10-01",
      urgency: "Low",
      refreshHint:
        "Download the official annual Census Gazetteer national counties ZIP from www2.census.gov and bulk-import via import_census_gazetteer_counties RPC.",
      refreshSteps: [
        "Download latest YYYY_Gaz_counties_national.zip from www2.census.gov",
        "Parse with lib/finance/saltImport/censusGazetteer.ts",
        "Import via governed import_census_gazetteer_counties RPC (service_role)",
        "Verify county dropdowns in Finance Calculator #2",
      ],
    },
    {
      id: "finance-salt-property-tax-acs",
      name: "Finance Property Tax — Census ACS 5-Year (County)",
      version: "acs-5yr-2024 (2020–2024 ACS 5-Year · 3,136 verified / 6 suppressed)",
      lastUpdated: "2026-12-15",
      refreshFrequency: "Annually (December)",
      nextRecommendedRefresh: "2027-12-15",
      urgency: "Low",
      refreshHint:
        "Download keyless bulk B25090 and B25082 .dat files from www2.census.gov after each December ACS 5-Year release and publish a new immutable version.",
      refreshSteps: [
        "Download acsdt5yYYYY-b25090.dat and acsdt5yYYYY-b25082.dat from www2.census.gov",
        "Normalize with buildAcsPropertyTaxPayload() preserving suppressed counties as UNAVAILABLE",
        "Import and atomically publish via import_finance_salt_dataset + publish_finance_salt_dataset",
        "Confirm prior vintage automatically archives for Pro/Power historical trends",
      ],
    },
    {
      id: "finance-salt-property-tax-acs-zcta",
      name: "Finance Property Tax — Census ACS 5-Year ZCTA (ZIP Area)",
      version: "acs-zcta-5yr-2024 (2020–2024 ACS 5-Year · 20,512 verified / 10,606 county-fallback)",
      lastUpdated: "2026-12-17",
      refreshFrequency: "Annually (December)",
      nextRecommendedRefresh: "2027-12-15",
      urgency: "Low",
      refreshHint:
        "Reuse the same annual keyless bulk B25090 and B25082 .dat files from www2.census.gov to publish nationwide ZCTA ZIP-area property-tax benchmarks with fail-closed MOE and sample gates.",
      refreshSteps: [
        "Reuse annual acsdt5yYYYY-b25090.dat and acsdt5yYYYY-b25082.dat from www2.census.gov",
        "Normalize with buildAcsZctaPropertyTaxPayload() enforcing 35% MOE, sample, and rate bounds",
        "Batch-import via import_finance_salt_zcta_batch and publish via publish_finance_salt_dataset",
        "Confirm prior vintages archive for Pro/Power 3-year ZIP-area historical trends and verify representative ZIPs (e.g. 77433)",
      ],
    },
    {
      id: "finance-salt-sales-tax",
      name: "Finance Sales Tax (State Base + SST / DOR)",
      version: "sales-2026-q4-expanded (51 states + metro county schedules)",
      lastUpdated: "2026-12-15",
      refreshFrequency: "Quarterly",
      nextRecommendedRefresh: "2027-01-01",
      urgency: "High",
      refreshHint:
        "Acquire quarterly Streamlined Sales Tax (24 states) and State DOR bulk files, normalize ZIP/county min–max ranges, and atomically publish a new quarterly snapshot.",
      refreshSteps: [
        "Download quarterly SST Rate & Boundary CSVs and updated State DOR tables",
        "Normalize with lib/finance/saltImport/salesTaxNormalizer.ts (never fabricate averages)",
        "Import and publish via import_finance_salt_dataset + publish_finance_salt_dataset",
        "Verify state base rates and multi-jurisdiction ZIP ranges in Calculator #2",
      ],
    },
    {
      id: "finance-salt-local-income-tax",
      name: "Finance Local Income Tax Schedules",
      version: "local-income-2026.2 (34 no-local states + consolidated DOR schedules)",
      lastUpdated: "2026-12-15",
      refreshFrequency: "Annually (January)",
      nextRecommendedRefresh: "2027-01-15",
      urgency: "High",
      refreshHint:
        "Review annual state DOR local income-tax schedules (MD, NYC/Yonkers, OR Metro, PA/MI/DE/MO) and publish a new annual version while keeping unverified jurisdictions UNAVAILABLE.",
      refreshSteps: [
        "Verify annual state DOR local income-tax schedules (MD, NY, OR, PA, MI, DE, MO)",
        "Normalize with lib/finance/saltImport/localIncomeTaxNormalizer.ts",
        "Import and publish via import_finance_salt_dataset + publish_finance_salt_dataset",
        "Verify fail-closed UNAVAILABLE handling for unmodeled municipalities",
      ],
    },
  ];
}

export function getDataFreshnessStatus(
  dataset: Pick<ImmifinDataset, "nextRecommendedRefresh">,
  today: Date = new Date(),
): DataFreshnessStatus {
  const todayDate = toUtcDateOnly(today);
  const nextRefreshDate = toUtcDateOnly(dataset.nextRecommendedRefresh);
  const daysUntilRefresh = Math.floor(
    (nextRefreshDate.getTime() - todayDate.getTime()) / MS_PER_DAY,
  );

  if (daysUntilRefresh < 0) {
    return "overdue";
  }

  if (daysUntilRefresh <= 30) {
    return "due-soon";
  }

  return "current";
}

export function getImmifinDatasets(today: Date = new Date()): ImmifinDataset[] {
  return buildDatasetCatalog(today);
}

export function getDataRefreshCenterAlert(
  datasets: ImmifinDataset[],
  today: Date = new Date(),
): DataRefreshCenterAlert {
  const statuses = datasets.map((dataset) => getDataFreshnessStatus(dataset, today));

  if (statuses.includes("overdue")) {
    return {
      status: "overdue",
      message: "Some IMMIFIN datasets need refresh.",
    };
  }

  if (statuses.includes("due-soon")) {
    return {
      status: "due-soon",
      message: "Some datasets are due for refresh soon.",
    };
  }

  return {
    status: "current",
    message: "All datasets are current.",
  };
}

export const DATA_FRESHNESS_STATUS_LABELS: Record<DataFreshnessStatus, string> = {
  current: "Current",
  "due-soon": "Due Soon",
  overdue: "Overdue",
};

export function formatDisplayDate(isoDate: string): string {
  const date = toUtcDateOnly(isoDate);
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}
