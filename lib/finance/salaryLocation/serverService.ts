import "server-only";
import { scaleCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  getActiveColDatasetVersions,
  loadLocationCostData,
} from "@/lib/finance/locationCost/datasetService";
import {
  calculateSalaryLocationComparison,
  resolveFreeTierHouseholdBenchmark,
} from "@/lib/finance/salaryLocation/calculate";
import type {
  LocalIncomeTaxEvaluated,
  SalaryLocationAudienceTier,
  SalaryLocationComparisonInput,
  SalaryLocationComparisonResult,
} from "@/lib/finance/salaryLocation/types";
import { resolveGovernedCalculatorBinding } from "@/lib/finance/savedScenarioService";
import { isIntelligenceExecutionEnabled } from "@/lib/intelligence/api/intelligence-execution-gate";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

type SaltLocalIncomeRow = {
  tax_model: string;
  rate_ppm: number | null;
  availability: string;
  source_reference: string | null;
};

async function fetchLocalIncomeTaxRow(
  stateCode: string,
  countyFips?: string | null,
): Promise<SaltLocalIncomeRow | null> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data: ver } = await supabase
      .from("finance_salt_dataset_versions")
      .select("id")
      .eq("dataset_domain", "local_income_tax")
      .eq("status", "published")
      .maybeSingle();

    if (!ver) return null;

    if (countyFips) {
      const { data: countyRow } = await supabase
        .from("finance_salt_local_income_tax_rates")
        .select("tax_model, rate_ppm, availability, source_reference")
        .eq("dataset_version_id", ver.id)
        .in("scope_type", ["county", "regional"])
        .eq("state_ab", stateCode)
        .eq("county_fips", countyFips)
        .maybeSingle();
      if (countyRow) return countyRow as SaltLocalIncomeRow;
    }

    const { data: stateNoneRow } = await supabase
      .from("finance_salt_local_income_tax_rates")
      .select("tax_model, rate_ppm, availability, source_reference")
      .eq("dataset_version_id", ver.id)
      .eq("scope_type", "state_none")
      .eq("state_ab", stateCode)
      .maybeSingle();

    return (stateNoneRow as SaltLocalIncomeRow | null) ?? null;
  } catch {
    return null;
  }
}

function evaluateSaltLocalIncomeRow(
  row: SaltLocalIncomeRow | null,
  params: {
    annualGrossCents: MoneyCents;
    stateTaxableIncomeCents: MoneyCents;
    stateIncomeTaxCents: MoneyCents | null;
  },
): LocalIncomeTaxEvaluated {
  if (!row || row.availability === "UNAVAILABLE") {
    return {
      availability: "UNAVAILABLE",
      annualCents: null,
      sourceLabel: row?.source_reference ?? "Local income tax schedule unavailable",
      disclosure:
        "Local/municipal income tax is unavailable for this county/ZIP and is excluded rather than treated as $0.",
    };
  }
  if (row.availability === "NOT_APPLICABLE" || row.tax_model === "none") {
    return {
      availability: "NOT_APPLICABLE",
      annualCents: 0 as MoneyCents,
      sourceLabel: row.source_reference ?? "No local income tax",
      disclosure: null,
    };
  }
  if (row.rate_ppm === null) {
    return {
      availability: "UNAVAILABLE",
      annualCents: null,
      sourceLabel: row.source_reference ?? "Local income tax unavailable",
      disclosure: "Local income tax rate could not be evaluated deterministically.",
    };
  }

  const rateStr = (row.rate_ppm / 1_000_000).toFixed(6);
  if (row.tax_model === "flat_gross") {
    const scaled = scaleCents(params.annualGrossCents, rateStr, "local-income-gross");
    return scaled.status === "ok"
      ? {
          availability: "VERIFIED",
          annualCents: scaled.value,
          sourceLabel: row.source_reference ?? "County/local income tax",
          disclosure: null,
        }
      : { availability: "UNAVAILABLE", annualCents: null, sourceLabel: "Overflow", disclosure: null };
  }
  if (row.tax_model === "flat_state_taxable") {
    const scaled = scaleCents(params.stateTaxableIncomeCents, rateStr, "local-income-taxable");
    return scaled.status === "ok"
      ? {
          availability: "VERIFIED",
          annualCents: scaled.value,
          sourceLabel: row.source_reference ?? "County/local income tax",
          disclosure: null,
        }
      : { availability: "UNAVAILABLE", annualCents: null, sourceLabel: "Overflow", disclosure: null };
  }
  if (row.tax_model === "pct_of_state_tax") {
    if (params.stateIncomeTaxCents === null) {
      return {
        availability: "UNAVAILABLE",
        annualCents: null,
        sourceLabel: row.source_reference ?? "Depends on unavailable state income tax",
        disclosure:
          "Local income tax depends on state income tax, which is currently unavailable for this state.",
      };
    }
    const scaled = scaleCents(params.stateIncomeTaxCents, rateStr, "local-income-pct-state");
    return scaled.status === "ok"
      ? {
          availability: "VERIFIED",
          annualCents: scaled.value,
          sourceLabel: row.source_reference ?? "Local income surtax",
          disclosure: null,
        }
      : { availability: "UNAVAILABLE", annualCents: null, sourceLabel: "Overflow", disclosure: null };
  }

  return {
    availability: "UNAVAILABLE",
    annualCents: null,
    sourceLabel: row.source_reference ?? "Local income tax schedule unavailable",
    disclosure: "Complex municipal local income tax requires city-level verification.",
  };
}

export async function evaluateSalaryLocationComparisonServer(params: {
  readonly input: SalaryLocationComparisonInput;
  readonly tier: SalaryLocationAudienceTier;
}): Promise<SalaryLocationComparisonResult> {
  const { input, tier } = params;
  const isProOrPower = tier === "pro" || tier === "power";
  const freeBenchmark = resolveFreeTierHouseholdBenchmark(input.filingStatus);
  const householdSize = isProOrPower
    ? Math.max(1, Math.floor(input.adults ?? 1) + Math.max(0, Math.floor(input.children ?? 0)))
    : freeBenchmark.adults + freeBenchmark.children;

  const [boundRuleset, colVersions, localRowA, localRowB] = await Promise.all([
    resolveGovernedCalculatorBinding(input.taxYear),
    getActiveColDatasetVersions(),
    isProOrPower
      ? fetchLocalIncomeTaxRow(input.locationA.stateCode, input.locationA.countyFips)
      : Promise.resolve(null),
    isProOrPower
      ? fetchLocalIncomeTaxRow(input.locationB.stateCode, input.locationB.countyFips)
      : Promise.resolve(null),
  ]);

  if (!boundRuleset) {
    throw new Error(`Published tax ruleset for taxYear ${input.taxYear} is unavailable.`);
  }

  const [colDataA, colDataB] = await Promise.all([
    loadLocationCostData({
      versions: colVersions,
      stateCode: input.locationA.stateCode,
      countyFips: isProOrPower ? input.locationA.countyFips : null,
      zipCode: isProOrPower ? input.locationA.zipCode : null,
      householdSize,
      includeChildcare: isProOrPower && Boolean(input.paidChildcareApplicable),
      includePropertyTax:
        isProOrPower &&
        input.locationA.housing?.mode !== undefined &&
        input.locationA.housing.mode !== "renting",
    }),
    loadLocationCostData({
      versions: colVersions,
      stateCode: input.locationB.stateCode,
      countyFips: isProOrPower ? input.locationB.countyFips : null,
      zipCode: isProOrPower ? input.locationB.zipCode : null,
      householdSize,
      includeChildcare: isProOrPower && Boolean(input.paidChildcareApplicable),
      includePropertyTax:
        isProOrPower &&
        input.locationB.housing?.mode !== undefined &&
        input.locationB.housing.mode !== "renting",
    }),
  ]);

  const authProvider = boundRuleset.authorizationProvider ?? { authorizationFor: () => null };
  const powerIntelligenceEnabled = tier === "power" && isIntelligenceExecutionEnabled();

  return calculateSalaryLocationComparison({
    input,
    tier,
    powerIntelligenceEnabled,
    ruleset: boundRuleset.ruleset,
    rulesetCanonicalSha256: boundRuleset.canonicalSha256,
    authProvider,
    colDataA,
    colDataB,
    evaluateLocalIncomeTax: ({ side, annualGrossCents, stateTaxableIncomeCents, stateIncomeTaxCents }) =>
      evaluateSaltLocalIncomeRow(side === "A" ? localRowA : localRowB, {
        annualGrossCents,
        stateTaxableIncomeCents,
        stateIncomeTaxCents,
      }),
  });
}
