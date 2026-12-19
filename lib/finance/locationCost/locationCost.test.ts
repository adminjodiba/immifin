import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";

const asMoneyCents = (v: number): MoneyCents => v as MoneyCents;
import {
  calculateLocationCost,
  HOME_MAINTENANCE_ANNUAL_BPS,
  HOMEOWNERS_INSURANCE_ANNUAL_BPS,
  resolveBenchmarkBedrooms,
} from "@/lib/finance/locationCost/calculate";
import type { ResolvedLocationCostData } from "@/lib/finance/locationCost/types";

const SAMPLE_DATA: ResolvedLocationCostData = {
  rpp: {
    datasetVersionId: "rpp-v1",
    versionLabel: "bea-rpp-2024",
    vintageYear: 2024,
    geoScope: "METRO_AREA",
    geoName: "Houston-Pasadena-The Woodlands, TX",
    allItemsBps: 10000,
    goodsBps: 10000,
    rentsBps: 10000,
    utilitiesBps: 10000,
    otherServicesBps: 10000,
  },
  hudFmr: {
    datasetVersionId: "hud-v1",
    versionLabel: "hud-fmr-fy2026",
    vintageYear: 2026,
    geoScope: "COUNTY",
    br0Cents: asMoneyCents(120000),
    br1Cents: asMoneyCents(150000),
    br2Cents: asMoneyCents(180000),
    br3Cents: asMoneyCents(230000),
    br4Cents: asMoneyCents(270000),
  },
  blsCe: {
    datasetVersionId: "bls-v1",
    versionLabel: "bls-ce-2024",
    vintageYear: 2024,
    householdSize: 2,
    foodHomeAnnualCents: asMoneyCents(600000),
    foodAwayAnnualCents: asMoneyCents(360000),
    transportationAnnualCents: asMoneyCents(1200000),
    utilitiesAnnualCents: asMoneyCents(360000), // $300/mo
    healthcareAnnualCents: asMoneyCents(480000),
    otherNonTaxAnnualCents: asMoneyCents(600000),
  },
  childcare: {
    datasetVersionId: "ndcp-v1",
    versionLabel: "dol-ndcp-2022",
    vintageYear: 2022,
    geoScope: "STATE_FALLBACK",
    availability: "VERIFIED",
    preschoolMonthlyCents: asMoneyCents(100000),
    unavailabilityReason: null,
  },
  propertyTax: {
    datasetVersionId: "acs-v1",
    versionLabel: "acs-5yr-2024",
    geoScope: "COUNTY",
    effectiveRatePpm: 18000, // 1.8%
    availability: "VERIFIED",
  },
};

describe("Shared Location Cost Engine (FIN-CALC-03 / Reusable by Calc #7)", () => {
  it("maps household size deterministically to benchmark bedroom count", () => {
    assert.equal(resolveBenchmarkBedrooms(1, 0), 1);
    assert.equal(resolveBenchmarkBedrooms(2, 0), 1);
    assert.equal(resolveBenchmarkBedrooms(1, 1), 2);
    assert.equal(resolveBenchmarkBedrooms(2, 2), 2);
    assert.equal(resolveBenchmarkBedrooms(2, 3), 3);
    assert.equal(resolveBenchmarkBedrooms(2, 6), 4);
  });

  it("prevents HUD FMR + utilities double-counting in renting ESTIMATED mode", () => {
    const res = calculateLocationCost(
      {
        stateCode: "TX",
        countyFips: "48201",
        adults: 2,
        children: 0,
        paidChildcareApplicable: false,
        housing: { mode: "renting", rentMode: "ESTIMATED" },
      },
      SAMPLE_DATA,
    );
    // HUD 1BR FMR = $1,500; Utilities = $300 -> Net Shelter MUST equal $1,200 so Shelter + Utilities = $1,500
    assert.equal(res.items.utilities.monthlyCents, 30000);
    assert.equal(res.items.shelter.monthlyCents, 120000);
    assert.equal(
      (res.items.shelter.monthlyCents ?? 0) + (res.items.utilities.monthlyCents ?? 0),
      150000,
    );
    assert.equal(res.items.childcare.availability, "NOT_APPLICABLE");
    assert.equal(res.isPartialEstimate, false);
  });

  it("suppresses separate utilities when user marks actual rent includes utilities", () => {
    const res = calculateLocationCost(
      {
        stateCode: "TX",
        adults: 1,
        children: 0,
        paidChildcareApplicable: false,
        housing: {
          mode: "renting",
          rentMode: "ACTUAL",
          actualMonthlyRentCents: asMoneyCents(200000),
          utilitiesIncludedInRent: true,
        },
      },
      SAMPLE_DATA,
    );
    assert.equal(res.items.shelter.monthlyCents, 200000);
    assert.equal(res.items.utilities.availability, "INCLUDED_IN_RENT");
    assert.equal(res.items.utilities.monthlyCents, 0);
  });

  it("applies 0.35% insurance, 1.0% maintenance, and ACS property tax in owning_with_mortgage (P&I)", () => {
    assert.equal(HOMEOWNERS_INSURANCE_ANNUAL_BPS, 35);
    assert.equal(HOME_MAINTENANCE_ANNUAL_BPS, 100);
    const res = calculateLocationCost(
      {
        stateCode: "TX",
        countyFips: "48201",
        adults: 2,
        children: 0,
        paidChildcareApplicable: false,
        housing: {
          mode: "owning_with_mortgage",
          monthlyMortgagePaymentCents: asMoneyCents(250000),
          mortgageIncludesEscrowPiti: false,
          homeValueCents: asMoneyCents(48000000), // $480,000
        },
      },
      SAMPLE_DATA,
    );
    // 0.35% of $480k = $1,680/yr = $140/mo; 1.0% = $4,800/yr = $400/mo; 1.8% prop tax = $8,640/yr = $720/mo
    assert.equal(res.items.mortgagePi.monthlyCents, 250000);
    assert.equal(res.items.insurance.monthlyCents, 14000);
    assert.equal(res.items.maintenance.monthlyCents, 40000);
    assert.equal(res.items.propertyTax.monthlyCents, 72000);
    assert.equal(res.isPartialEstimate, false);
  });

  it("suppresses property tax and homeowners insurance when mortgage includes PITI escrow", () => {
    const res = calculateLocationCost(
      {
        stateCode: "TX",
        countyFips: "48201",
        adults: 2,
        children: 0,
        paidChildcareApplicable: false,
        housing: {
          mode: "owning_with_mortgage",
          monthlyMortgagePaymentCents: asMoneyCents(336000),
          mortgageIncludesEscrowPiti: true,
          homeValueCents: asMoneyCents(48000000),
        },
      },
      SAMPLE_DATA,
    );
    assert.equal(res.items.propertyTax.availability, "INCLUDED_IN_PITI");
    assert.equal(res.items.propertyTax.monthlyCents, 0);
    assert.equal(res.items.insurance.availability, "INCLUDED_IN_PITI");
    assert.equal(res.items.insurance.monthlyCents, 0);
    assert.equal(res.items.maintenance.monthlyCents, 40000);
  });

  it("supports owning_without_mortgage with $0 mortgage and full property/insurance/maintenance", () => {
    const res = calculateLocationCost(
      {
        stateCode: "TX",
        countyFips: "48201",
        adults: 2,
        children: 0,
        paidChildcareApplicable: false,
        housing: {
          mode: "owning_without_mortgage",
          homeValueCents: asMoneyCents(48000000),
        },
      },
      SAMPLE_DATA,
    );
    assert.equal(res.items.mortgagePi.availability, "NOT_APPLICABLE");
    assert.equal(res.items.mortgagePi.monthlyCents, 0);
    assert.equal(res.items.propertyTax.monthlyCents, 72000);
    assert.equal(res.items.insurance.monthlyCents, 14000);
    assert.equal(res.items.maintenance.monthlyCents, 40000);
  });

  it("fails closed UNAVAILABLE when paid childcare is applicable and NDCP data is missing (never $0)", () => {
    const res = calculateLocationCost(
      {
        stateCode: "NM",
        adults: 2,
        children: 1,
        paidChildcareApplicable: true,
        housing: { mode: "renting", rentMode: "ESTIMATED" },
      },
      {
        ...SAMPLE_DATA,
        childcare: {
          datasetVersionId: "ndcp-v1",
          versionLabel: "dol-ndcp-2022",
          vintageYear: 2022,
          geoScope: "NONE",
          availability: "UNAVAILABLE",
          preschoolMonthlyCents: null,
          unavailabilityReason: "NDCP_STATE_UNAVAILABLE",
        },
      },
    );
    assert.equal(res.items.childcare.availability, "UNAVAILABLE");
    assert.equal(res.items.childcare.monthlyCents, null);
    assert.equal(res.isPartialEstimate, true);
    assert.ok(res.unavailableCategories.includes("Paid Childcare"));
    assert.equal(res.totalMonthlyExpensesCents, null);
  });

  it("allows ACTUAL override when NDCP childcare is unavailable", () => {
    const res = calculateLocationCost(
      {
        stateCode: "NM",
        adults: 2,
        children: 1,
        paidChildcareApplicable: true,
        housing: { mode: "renting", rentMode: "ESTIMATED" },
        expenseOverrides: {
          childcare: { mode: "ACTUAL", actualMonthlyCents: asMoneyCents(135000) },
        },
      },
      { ...SAMPLE_DATA, childcare: null },
    );
    assert.equal(res.items.childcare.availability, "VERIFIED");
    assert.equal(res.items.childcare.monthlyCents, 135000);
    assert.equal(res.isPartialEstimate, false);
  });
});
