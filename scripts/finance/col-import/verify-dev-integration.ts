#!/usr/bin/env npx tsx
/**
 * FIN-CALC-03 — Live DEV Integration Verification Suite.
 *
 * Exercises evaluateSalaryLocationComparisonServer against real DEV (vnhnagsuhisymougtoxs)
 * published tax ruleset, Calculator #2 SALT datasets, and newly published COL datasets.
 * Strictly read-only (zero database mutations).
 */
import assert from "node:assert/strict";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("vnhnagsuhisymougtoxs")) {
  throw new Error("ABORT: verify-dev-integration.ts must target DEV (vnhnagsuhisymougtoxs) only.");
}

import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { evaluateSalaryLocationComparisonServer } from "@/lib/finance/salaryLocation/serverService";
import { getActiveColDatasetVersions } from "@/lib/finance/locationCost/datasetService";
import { getImmifinDatasets } from "@/lib/data/dataFreshness";

const cents = (dollars: number): MoneyCents => Math.round(dollars * 100) as MoneyCents;

async function main() {
  // 1. Verify all 4 COL dataset versions are published in DEV
  const versions = await getActiveColDatasetVersions();
  assert.ok(versions.beaRpp, "bea_rpp published version missing in DEV");
  assert.ok(versions.hudFmr, "hud_fmr published version missing in DEV");
  assert.ok(versions.blsCe, "bls_ce published version missing in DEV");
  assert.ok(versions.dolNdcp, "dol_ndcp published version missing in DEV");

  // 2. Public tier: TX vs CA (gross + BEA RPP COL equivalent only; no taxes/spouse)
  const pubRes = await evaluateSalaryLocationComparisonServer({
    tier: "public",
    input: {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(120_000), spouseAnnualW2Cents: cents(60_000) },
      locationB: { stateCode: "CA", primaryAnnualW2Cents: cents(150_000) },
    },
  });
  assert.equal(pubRes.locationA.spouseAnnualW2Cents, 0);
  assert.equal(pubRes.locationA.taxes, null);
  assert.equal(pubRes.locationA.locationCost, null);
  assert.ok(pubRes.colEquivalentSalaryB.annualCents && pubRes.colEquivalentSalaryB.annualCents > cents(120_000));
  assert.equal(pubRes.savingsBreakEvenSalaryB.status, "LOCKED_POWER_ONLY");
  assert.equal(pubRes.winnerStatus, "PUBLIC_COL_ONLY");

  // 3. Free tier: TX vs FL (MFJ -> 2 adults, 0 children benchmark, rental HUD FMR, no childcare)
  const freeRes = await evaluateSalaryLocationComparisonServer({
    tier: "free",
    input: {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(120_000) },
      locationB: { stateCode: "FL", primaryAnnualW2Cents: cents(135_000) },
    },
  });
  assert.equal(freeRes.householdBenchmark.isFreeTierBenchmark, true);
  assert.equal(freeRes.householdBenchmark.adults, 2);
  assert.equal(freeRes.householdBenchmark.children, 0);
  assert.equal(freeRes.isPartialComparison, false);
  assert.ok(freeRes.locationA.annualTakeHomeCents !== null);
  assert.ok(freeRes.locationA.annualNetSavingsCents !== null);
  assert.equal(freeRes.savingsBreakEvenSalaryB.status, "LOCKED_POWER_ONLY");

  // 4. Pro tier: Dual-earner W-2, county/ZIP precision (Harris County TX 77002 vs Orange County FL 32801),
  //    owning_with_mortgage (P&I) vs owning_without_mortgage, ESTIMATED/ACTUAL/NOT_APPLICABLE,
  //    paid childcare ON, break-even still locked to Power
  const proRes = await evaluateSalaryLocationComparisonServer({
    tier: "pro",
    input: {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      adults: 2,
      children: 1,
      paidChildcareApplicable: true,
      locationA: {
        stateCode: "TX",
        countyFips: "48201",
        countyName: "Harris County",
        zipCode: "77002",
        primaryAnnualW2Cents: cents(120_000),
        spouseAnnualW2Cents: cents(120_000),
        housing: {
          mode: "owning_with_mortgage",
          monthlyMortgagePaymentCents: cents(2_600),
          mortgageIncludesEscrowPiti: false,
          homeValueCents: cents(450_000),
        },
        expenseOverrides: {
          food: { mode: "ACTUAL", actualMonthlyCents: cents(950) },
          other: { mode: "NOT_APPLICABLE" },
        },
      },
      locationB: {
        stateCode: "FL",
        countyFips: "12095",
        countyName: "Orange County",
        zipCode: "32801",
        primaryAnnualW2Cents: cents(240_000),
        spouseAnnualW2Cents: cents(0),
        housing: {
          mode: "owning_without_mortgage",
          homeValueCents: cents(500_000),
        },
      },
    },
  });
  assert.ok(proRes.locationA.taxes && proRes.locationB.taxes);
  // Dual-earner ($120k + $120k) pays higher SS tax than single earner ($240k)
  assert.ok(proRes.locationA.taxes.socialSecurityCents > proRes.locationB.taxes.socialSecurityCents);
  // Live DEV ACS property tax resolved on both sides
  assert.equal(proRes.locationA.locationCost?.items.propertyTax.availability, "VERIFIED");
  assert.equal(proRes.locationB.locationCost?.items.propertyTax.availability, "VERIFIED");
  // Founder-approved 0.35% insurance & 1.0% maintenance on $450k home
  assert.equal(proRes.locationA.locationCost?.items.insurance.monthlyCents, Math.round((450_000 * 0.0035 * 100) / 12));
  assert.equal(proRes.locationA.locationCost?.items.maintenance.monthlyCents, Math.round((450_000 * 0.01 * 100) / 12));
  // ACTUAL & NOT_APPLICABLE expense overrides honored
  assert.equal(proRes.locationA.locationCost?.items.food.monthlyCents, cents(950));
  assert.equal(proRes.locationA.locationCost?.items.other.availability, "NOT_APPLICABLE");
  // Break-even locked on Pro
  assert.equal(proRes.savingsBreakEvenSalaryB.status, "LOCKED_POWER_ONLY");

  // 5. PITI double-counting safeguard: mortgageIncludesEscrowPiti = true suppresses propertyTax & insurance
  const pitiRes = await evaluateSalaryLocationComparisonServer({
    tier: "pro",
    input: {
      taxYear: 2026,
      filingStatus: "single",
      adults: 1,
      children: 0,
      locationA: {
        stateCode: "TX",
        countyFips: "48201",
        primaryAnnualW2Cents: cents(120_000),
        housing: {
          mode: "owning_with_mortgage",
          monthlyMortgagePaymentCents: cents(3_200),
          mortgageIncludesEscrowPiti: true,
          homeValueCents: cents(450_000),
        },
      },
      locationB: {
        stateCode: "FL",
        countyFips: "12095",
        primaryAnnualW2Cents: cents(120_000),
        housing: {
          mode: "renting",
          rentMode: "ACTUAL",
          actualMonthlyRentCents: cents(2_100),
          utilitiesIncludedInRent: true,
        },
      },
    },
  });
  assert.equal(pitiRes.locationA.locationCost?.items.propertyTax.availability, "INCLUDED_IN_PITI");
  assert.equal(pitiRes.locationA.locationCost?.items.insurance.availability, "INCLUDED_IN_PITI");
  assert.equal(pitiRes.locationB.locationCost?.items.utilities.availability, "INCLUDED_IN_RENT");

  // 6. Power tier: deterministic dual-earner break-even salary holding Spouse B fixed
  const powerRes = await evaluateSalaryLocationComparisonServer({
    tier: "power",
    input: {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      adults: 2,
      children: 0,
      paidChildcareApplicable: false,
      locationA: {
        stateCode: "TX",
        countyFips: "48201",
        zipCode: "77002",
        primaryAnnualW2Cents: cents(120_000),
        spouseAnnualW2Cents: cents(60_000),
        housing: { mode: "renting", rentMode: "ESTIMATED" },
      },
      locationB: {
        stateCode: "FL",
        countyFips: "12095",
        zipCode: "32801",
        primaryAnnualW2Cents: cents(100_000),
        spouseAnnualW2Cents: cents(50_000),
        housing: { mode: "renting", rentMode: "ESTIMATED" },
      },
    },
  });
  assert.equal(powerRes.isPartialComparison, false);
  assert.equal(powerRes.savingsBreakEvenSalaryB.spouseBHeldFixedAnnualCents, cents(50_000));
  assert.ok(
    powerRes.savingsBreakEvenSalaryB.status === "CALCULATED" ||
      powerRes.savingsBreakEvenSalaryB.status === "INTELLIGENCE_DISABLED",
  );

  // 7. Partial-data winner safeguard: WI (isolated state) -> INCONCLUSIVE_PARTIAL_DATA
  const partialRes = await evaluateSalaryLocationComparisonServer({
    tier: "power",
    input: {
      taxYear: 2026,
      filingStatus: "single",
      locationA: { stateCode: "TX", primaryAnnualW2Cents: cents(120_000) },
      locationB: { stateCode: "WI", primaryAnnualW2Cents: cents(150_000) },
    },
  });
  assert.equal(partialRes.isPartialComparison, true);
  assert.equal(partialRes.winnerStatus, "INCONCLUSIVE_PARTIAL_DATA");

  // 8. Admin Data Refresh Center freshness catalog check
  const datasets = getImmifinDatasets();
  const colIds = datasets.filter((d) => d.id.startsWith("finance-col-")).map((d) => d.id);
  assert.deepEqual(colIds.sort(), [
    "finance-col-bea-rpp",
    "finance-col-bls-ce",
    "finance-col-dol-ndcp",
    "finance-col-hud-fmr",
  ]);

  console.log(
    JSON.stringify(
      {
        status: "DEV_INTEGRATION_ALL_PASSED",
        publishedVersions: {
          beaRpp: versions.beaRpp.version_label,
          hudFmr: versions.hudFmr.version_label,
          blsCe: versions.blsCe.version_label,
          dolNdcp: versions.dolNdcp.version_label,
        },
        samples: {
          publicColEqSalaryB: pubRes.colEquivalentSalaryB.annualCents,
          freeWinner: freeRes.winnerStatus,
          proChildcareA: proRes.locationA.locationCost?.items.childcare.availability,
          proChildcareAScope: proRes.locationA.locationCost?.items.childcare.geoScope,
          proChildcareB: proRes.locationB.locationCost?.items.childcare.availability,
          proChildcareBScope: proRes.locationB.locationCost?.items.childcare.geoScope,
          powerBreakEvenStatus: powerRes.savingsBreakEvenSalaryB.status,
          powerBreakEvenPrimaryB: powerRes.savingsBreakEvenSalaryB.requiredPrimaryAnnualW2Cents,
          partialWinnerGuard: partialRes.winnerStatus,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
