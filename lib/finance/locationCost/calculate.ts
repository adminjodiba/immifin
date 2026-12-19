import {
  addCents,
  scaleCents,
  subtractCents,
  type MoneyCents,
} from "@/lib/finance/calculationFoundation";

function asMoneyCents(value: number): MoneyCents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Unsafe integer cents: ${value}`);
  }
  return value as MoneyCents;
}

function unwrapCents(
  result:
    | ReturnType<typeof addCents>
    | ReturnType<typeof subtractCents>
    | ReturnType<typeof scaleCents>,
): MoneyCents {
  if (result.status !== "ok") {
    throw new RangeError("Location cost calculation exceeded safe integer range.");
  }
  return result.value;
}
import type {
  ExpenseCategoryOverride,
  ExpenseInputMode,
  GeoResolutionScope,
  LocationCostAvailability,
  LocationCostInput,
  LocationCostLineItem,
  LocationCostResult,
  ResolvedLocationCostData,
} from "@/lib/finance/locationCost/types";

/** Founder-approved disclosed educational assumptions (2026-12-18) — NOT location-specific quotes. */
export const HOMEOWNERS_INSURANCE_ANNUAL_BPS = 35; // 0.35% of home value annually
export const HOME_MAINTENANCE_ANNUAL_BPS = 100; // 1.00% of home value annually
/** Educational baseline for renters insurance before BEA other-services RPP scaling ($18/mo national avg). */
export const RENTERS_INSURANCE_BASE_MONTHLY_CENTS = asMoneyCents(1800);

function roundDivideInteger(numerator: number, denominator: number): MoneyCents {
  if (denominator <= 0) {
    throw new RangeError("Denominator must be positive");
  }
  const abs = Math.abs(numerator);
  const q = Math.floor(abs / denominator);
  const r = abs % denominator;
  const rounded = r * 2 >= denominator ? q + 1 : q;
  return asMoneyCents(numerator < 0 ? -rounded : rounded);
}

function multiplyByBps(amountCents: MoneyCents, bps: number): MoneyCents {
  return unwrapCents(scaleCents(amountCents, (bps / 10_000).toFixed(4), "rpp-bps"));
}

function multiplyByPpm(amountCents: MoneyCents, ppm: number): MoneyCents {
  return unwrapCents(scaleCents(amountCents, (ppm / 1_000_000).toFixed(6), "rate-ppm"));
}

/**
 * Deterministic household-to-bedroom mapping for HUD FMR/SAFMR rental benchmarks.
 * 1 adult -> 1 BR; 2 adults (no children) -> 1 BR; +1 BR per 2 children (min 2 BR if children > 0), capped at 4 BR.
 */
export function resolveBenchmarkBedrooms(adults: number, children: number): 0 | 1 | 2 | 3 | 4 {
  const safeAdults = Math.max(1, Math.floor(adults));
  const safeChildren = Math.max(0, Math.floor(children));
  if (safeChildren === 0) {
    return safeAdults <= 2 ? 1 : Math.min(4, Math.ceil(safeAdults / 2)) as 1 | 2 | 3 | 4;
  }
  const adultRooms = Math.ceil(safeAdults / 2);
  const childRooms = Math.ceil(safeChildren / 2);
  return Math.min(4, Math.max(2, adultRooms + childRooms)) as 2 | 3 | 4;
}

function makeLineItem(params: {
  key: LocationCostLineItem["key"];
  label: string;
  mode: ExpenseInputMode;
  availability: LocationCostAvailability;
  geoScope: GeoResolutionScope;
  monthlyCents: MoneyCents | null;
  sourceLabel: string;
  disclosure?: string | null;
}): LocationCostLineItem {
  const annualCents =
    params.monthlyCents !== null ? asMoneyCents(params.monthlyCents * 12) : null;
  return {
    key: params.key,
    label: params.label,
    mode: params.mode,
    availability: params.availability,
    geoScope: params.geoScope,
    monthlyCents: params.monthlyCents,
    annualCents,
    sourceLabel: params.sourceLabel,
    disclosure: params.disclosure ?? null,
  };
}

function resolveOverrideOrEstimated(params: {
  key: LocationCostLineItem["key"];
  label: string;
  override?: ExpenseCategoryOverride;
  defaultMode?: ExpenseInputMode;
  computeEstimated: () => {
    monthlyCents: MoneyCents | null;
    geoScope: GeoResolutionScope;
    sourceLabel: string;
    disclosure?: string | null;
  };
}): LocationCostLineItem {
  const mode = params.override?.mode ?? params.defaultMode ?? "ESTIMATED";

  if (mode === "NOT_APPLICABLE") {
    return makeLineItem({
      key: params.key,
      label: params.label,
      mode,
      availability: "NOT_APPLICABLE",
      geoScope: "NONE",
      monthlyCents: asMoneyCents(0),
      sourceLabel: "Marked not applicable",
    });
  }

  if (mode === "ACTUAL") {
    const actual = params.override?.actualMonthlyCents;
    if (actual === null || actual === undefined || actual < 0) {
      return makeLineItem({
        key: params.key,
        label: params.label,
        mode,
        availability: "UNAVAILABLE",
        geoScope: "USER_ACTUAL",
        monthlyCents: null,
        sourceLabel: "User actual amount missing",
        disclosure: `Enter an actual monthly amount for ${params.label} or switch to Estimated / Not Applicable.`,
      });
    }
    return makeLineItem({
      key: params.key,
      label: params.label,
      mode,
      availability: "VERIFIED",
      geoScope: "USER_ACTUAL",
      monthlyCents: actual,
      sourceLabel: "User actual input",
    });
  }

  const estimated = params.computeEstimated();
  if (estimated.monthlyCents === null) {
    return makeLineItem({
      key: params.key,
      label: params.label,
      mode: "ESTIMATED",
      availability: "UNAVAILABLE",
      geoScope: estimated.geoScope,
      monthlyCents: null,
      sourceLabel: estimated.sourceLabel,
      disclosure: estimated.disclosure ?? `${params.label} benchmark data is unavailable for this location.`,
    });
  }

  return makeLineItem({
    key: params.key,
    label: params.label,
    mode: "ESTIMATED",
    availability: "VERIFIED",
    geoScope: estimated.geoScope,
    monthlyCents: estimated.monthlyCents,
    sourceLabel: estimated.sourceLabel,
    disclosure: estimated.disclosure ?? null,
  });
}

/**
 * Pure, deterministic Shared Location Cost Engine reusable by Calculator #3 and future Calculator #7.
 * Enforces all 6 double-counting prevention invariants and fail-closed UNAVAILABLE handling.
 */
export function calculateLocationCost(
  input: LocationCostInput,
  data: ResolvedLocationCostData,
): LocationCostResult {
  const disclosures: string[] = [];
  const bedroomCount = resolveBenchmarkBedrooms(input.adults, input.children);
  const rpp = data.rpp;
  const bls = data.blsCe;
  const hud = data.hudFmr;

  const rppScope: GeoResolutionScope = rpp ? rpp.geoScope : "NONE";

  // 1. Compute regionalized Utilities baseline first (needed for HUD gross-rent decomposition).
  const computedEstimatedUtilitiesMonthlyCents: MoneyCents | null =
    bls && rpp
      ? roundDivideInteger(multiplyByBps(bls.utilitiesAnnualCents, rpp.utilitiesBps), 12)
      : null;

  const isRentingWithIncludedUtilities =
    input.housing.mode === "renting" &&
    input.housing.rentMode === "ACTUAL" &&
    input.housing.utilitiesIncludedInRent === true;

  const utilities: LocationCostLineItem = isRentingWithIncludedUtilities
    ? makeLineItem({
        key: "utilities",
        label: "Utilities",
        mode: "NOT_APPLICABLE",
        availability: "INCLUDED_IN_RENT",
        geoScope: "USER_ACTUAL",
        monthlyCents: asMoneyCents(0),
        sourceLabel: "Included in actual rent",
        disclosure: "Utilities are excluded separately because you indicated utilities are included in rent.",
      })
    : resolveOverrideOrEstimated({
        key: "utilities",
        label: "Utilities",
        override: input.expenseOverrides?.utilities,
        computeEstimated: () => ({
          monthlyCents: computedEstimatedUtilitiesMonthlyCents,
          geoScope: rppScope,
          sourceLabel: bls && rpp ? `BLS CE ${bls.vintageYear} × BEA Utilities RPP (${rpp.geoName})` : "Unavailable",
          disclosure:
            computedEstimatedUtilitiesMonthlyCents === null
              ? "Utilities benchmark unavailable (missing published BLS CE or BEA RPP dataset)."
              : null,
        }),
      });

  // 2. Housing & Property items across the 3 independent housing modes.
  let shelter: LocationCostLineItem;
  let mortgagePi: LocationCostLineItem;
  let propertyTax: LocationCostLineItem;
  let insurance: LocationCostLineItem;
  let hoa: LocationCostLineItem;
  let maintenance: LocationCostLineItem;

  if (input.housing.mode === "renting") {
    const rentMode: ExpenseInputMode = input.housing.rentMode ?? "ESTIMATED";
    if (rentMode === "ACTUAL") {
      shelter = resolveOverrideOrEstimated({
        key: "shelter",
        label: "Rent",
        override: { mode: "ACTUAL", actualMonthlyCents: input.housing.actualMonthlyRentCents },
        computeEstimated: () => ({ monthlyCents: null, geoScope: "NONE", sourceLabel: "User actual" }),
      });
    } else if (rentMode === "NOT_APPLICABLE") {
      shelter = makeLineItem({
        key: "shelter",
        label: "Rent",
        mode: "NOT_APPLICABLE",
        availability: "NOT_APPLICABLE",
        geoScope: "NONE",
        monthlyCents: asMoneyCents(0),
        sourceLabel: "Marked not applicable",
      });
    } else {
      // Double-counting invariant #1: HUD FMR/SAFMR is Gross Rent (shelter + basic utilities).
      // Decompose net shelter = max(0, FMR - estimatedUtilities) when utilities are separately modeled.
      const fmrKey = `br${bedroomCount}Cents` as const;
      const grossFmrCents = hud ? hud[fmrKey] : null;
      const utilitiesOffsetCents =
        utilities.availability === "VERIFIED" && utilities.monthlyCents !== null
          ? utilities.monthlyCents
          : asMoneyCents(0);
      const netShelterCents =
        grossFmrCents !== null
          ? asMoneyCents(Math.max(0, unwrapCents(subtractCents(grossFmrCents, utilitiesOffsetCents))))
          : null;

      shelter = makeLineItem({
        key: "shelter",
        label: `Rent (${bedroomCount} BR Benchmark)`,
        mode: "ESTIMATED",
        availability: netShelterCents !== null ? "VERIFIED" : "UNAVAILABLE",
        geoScope: hud ? hud.geoScope : "NONE",
        monthlyCents: netShelterCents,
        sourceLabel: hud ? `HUD FY ${hud.vintageYear} ${hud.geoScope === "ZIP_AREA" ? "SAFMR" : "FMR"} (40th pct, net of utilities)` : "Unavailable",
        disclosure:
          netShelterCents !== null
            ? "Derived from HUD 40th-percentile Fair Market Rent (gross rent) minus modeled utilities to prevent double-counting."
            : "HUD Fair Market Rent benchmark unavailable for this location.",
      });
    }

    mortgagePi = makeLineItem({
      key: "mortgagePi",
      label: "Mortgage (P&I)",
      mode: "NOT_APPLICABLE",
      availability: "NOT_APPLICABLE",
      geoScope: "NONE",
      monthlyCents: asMoneyCents(0),
      sourceLabel: "Renting mode",
    });

    propertyTax = makeLineItem({
      key: "propertyTax",
      label: "Property Tax",
      mode: "NOT_APPLICABLE",
      availability: "NOT_APPLICABLE",
      geoScope: "NONE",
      monthlyCents: asMoneyCents(0),
      sourceLabel: "Renting mode",
    });

    insurance = resolveOverrideOrEstimated({
      key: "insurance",
      label: "Renters Insurance",
      override: input.housing.insuranceOverride,
      computeEstimated: () => ({
        monthlyCents: rpp ? multiplyByBps(RENTERS_INSURANCE_BASE_MONTHLY_CENTS, rpp.otherServicesBps) : null,
        geoScope: rppScope,
        sourceLabel: rpp ? `Educational benchmark × BEA Services RPP (${rpp.geoName})` : "Unavailable",
      }),
    });

    hoa = resolveOverrideOrEstimated({
      key: "hoa",
      label: "HOA Fees",
      override: input.housing.hoaOverride,
      defaultMode: "NOT_APPLICABLE",
      computeEstimated: () => ({ monthlyCents: asMoneyCents(0), geoScope: "NONE", sourceLabel: "Not applicable" }),
    });

    maintenance = makeLineItem({
      key: "maintenance",
      label: "Home Maintenance",
      mode: "NOT_APPLICABLE",
      availability: "NOT_APPLICABLE",
      geoScope: "NONE",
      monthlyCents: asMoneyCents(0),
      sourceLabel: "Renting mode",
    });
  } else {
    // Owning with mortgage OR owning without mortgage
    const isWithMortgage = input.housing.mode === "owning_with_mortgage";
    const includesPiti = isWithMortgage && input.housing.mortgageIncludesEscrowPiti === true;
    const homeValueCents = input.housing.homeValueCents ?? null;

    shelter = makeLineItem({
      key: "shelter",
      label: "Rent",
      mode: "NOT_APPLICABLE",
      availability: "NOT_APPLICABLE",
      geoScope: "NONE",
      monthlyCents: asMoneyCents(0),
      sourceLabel: "Homeownership mode",
    });

    mortgagePi = isWithMortgage
      ? resolveOverrideOrEstimated({
          key: "mortgagePi",
          label: includesPiti ? "Mortgage (PITI)" : "Mortgage (P&I)",
          override: { mode: "ACTUAL", actualMonthlyCents: input.housing.monthlyMortgagePaymentCents },
          computeEstimated: () => ({ monthlyCents: null, geoScope: "USER_ACTUAL", sourceLabel: "User actual" }),
        })
      : makeLineItem({
          key: "mortgagePi",
          label: "Mortgage (P&I)",
          mode: "NOT_APPLICABLE",
          availability: "NOT_APPLICABLE",
          geoScope: "NONE",
          monthlyCents: asMoneyCents(0),
          sourceLabel: "Owned without mortgage",
        });

    // Double-counting invariant #2: PITI escrow suppresses separate property tax & homeowners insurance.
    propertyTax = includesPiti
      ? makeLineItem({
          key: "propertyTax",
          label: "Property Tax",
          mode: "NOT_APPLICABLE",
          availability: "INCLUDED_IN_PITI",
          geoScope: "USER_ACTUAL",
          monthlyCents: asMoneyCents(0),
          sourceLabel: "Included in PITI mortgage payment",
          disclosure: "Property tax is not added separately because your mortgage payment includes escrow (PITI).",
        })
      : resolveOverrideOrEstimated({
          key: "propertyTax",
          label: "Property Tax",
          override: input.housing.propertyTaxOverride,
          computeEstimated: () => {
            if (homeValueCents === null || homeValueCents <= 0) {
              return {
                monthlyCents: null,
                geoScope: "NONE",
                sourceLabel: "Home value required",
                disclosure: "Enter a home value (or actual property tax) to estimate property taxes.",
              };
            }
            const pt = data.propertyTax;
            if (!pt || pt.availability !== "VERIFIED" || pt.effectiveRatePpm === null) {
              return {
                monthlyCents: null,
                geoScope: pt?.geoScope ?? "NONE",
                sourceLabel: "ACS property-tax rate unavailable",
                disclosure: "County/ZIP ACS effective property-tax rate is unavailable; enter an Actual amount or select a county/ZIP.",
              };
            }
            const annualPropTax = multiplyByPpm(homeValueCents, pt.effectiveRatePpm);
            return {
              monthlyCents: roundDivideInteger(annualPropTax, 12),
              geoScope: pt.geoScope,
              sourceLabel: `Census ACS Effective Rate (${pt.geoScope === "ZIP_AREA" ? "ZIP Area" : "County"})`,
              disclosure:
                "Estimated effective property tax on market value (reuses Calculator #2 ACS rates); school/special districts and exemptions are not separately modeled.",
            };
          },
        });

    insurance = includesPiti
      ? makeLineItem({
          key: "insurance",
          label: "Homeowners Insurance",
          mode: "NOT_APPLICABLE",
          availability: "INCLUDED_IN_PITI",
          geoScope: "USER_ACTUAL",
          monthlyCents: asMoneyCents(0),
          sourceLabel: "Included in PITI mortgage payment",
          disclosure: "Homeowners insurance is not added separately because your mortgage payment includes escrow (PITI).",
        })
      : resolveOverrideOrEstimated({
          key: "insurance",
          label: "Homeowners Insurance",
          override: input.housing.insuranceOverride,
          computeEstimated: () => {
            if (homeValueCents === null || homeValueCents <= 0) {
              return {
                monthlyCents: null,
                geoScope: "NONE",
                sourceLabel: "Home value required",
                disclosure: "Enter a home value (or actual insurance) to apply the 0.35%/yr educational assumption.",
              };
            }
            const annualIns = multiplyByBps(homeValueCents, HOMEOWNERS_INSURANCE_ANNUAL_BPS);
            return {
              monthlyCents: roundDivideInteger(annualIns, 12),
              geoScope: "NONE",
              sourceLabel: "Educational assumption (0.35%/yr of home value)",
              disclosure:
                "Homeowners insurance uses a disclosed, overridable 0.35%/yr educational assumption—not a location-specific insurance quote.",
            };
          },
        });

    hoa = resolveOverrideOrEstimated({
      key: "hoa",
      label: "HOA Fees",
      override: input.housing.hoaOverride,
      defaultMode: "NOT_APPLICABLE",
      computeEstimated: () => ({ monthlyCents: asMoneyCents(0), geoScope: "NONE", sourceLabel: "Not applicable" }),
    });

    maintenance = resolveOverrideOrEstimated({
      key: "maintenance",
      label: "Home Maintenance",
      override: input.housing.maintenanceOverride,
      computeEstimated: () => {
        if (homeValueCents === null || homeValueCents <= 0) {
          return {
            monthlyCents: null,
            geoScope: "NONE",
            sourceLabel: "Home value required",
            disclosure: "Enter a home value (or actual maintenance) to apply the 1.0%/yr educational assumption.",
          };
        }
        const annualMaint = multiplyByBps(homeValueCents, HOME_MAINTENANCE_ANNUAL_BPS);
        return {
          monthlyCents: roundDivideInteger(annualMaint, 12),
          geoScope: "NONE",
          sourceLabel: "Educational assumption (1.0%/yr of home value)",
          disclosure:
            "Home maintenance uses a disclosed, overridable 1.0%/yr educational assumption—not a location-specific contractor quote.",
        };
      },
    });
  }

  // 3. Non-Housing Living Expenses (BLS CE × BEA RPP sub-indices + DOL NDCP childcare).
  const food = resolveOverrideOrEstimated({
    key: "food",
    label: "Food & Groceries",
    override: input.expenseOverrides?.food,
    computeEstimated: () => {
      if (!bls || !rpp) {
        return { monthlyCents: null, geoScope: "NONE", sourceLabel: "Unavailable" };
      }
      const annualFood = unwrapCents(
        addCents(
          multiplyByBps(bls.foodHomeAnnualCents, rpp.goodsBps),
          multiplyByBps(bls.foodAwayAnnualCents, rpp.otherServicesBps),
        ),
      );
      return {
        monthlyCents: roundDivideInteger(annualFood, 12),
        geoScope: rppScope,
        sourceLabel: `BLS CE ${bls.vintageYear} × BEA Goods/Services RPP (${rpp.geoName})`,
      };
    },
  });

  const transportation = resolveOverrideOrEstimated({
    key: "transportation",
    label: "Transportation",
    override: input.expenseOverrides?.transportation,
    computeEstimated: () => {
      if (!bls || !rpp) {
        return { monthlyCents: null, geoScope: "NONE", sourceLabel: "Unavailable" };
      }
      const blendedBps = Math.round((rpp.goodsBps + rpp.otherServicesBps) / 2);
      const annualTrans = multiplyByBps(bls.transportationAnnualCents, blendedBps);
      return {
        monthlyCents: roundDivideInteger(annualTrans, 12),
        geoScope: rppScope,
        sourceLabel: `BLS CE ${bls.vintageYear} × BEA RPP (${rpp.geoName})`,
      };
    },
  });

  // Double-counting invariant #4 + Founder Decision #3: Childcare only when explicitly applicable;
  // County -> State Median fallback with vintage & fallback disclosure; fail closed UNAVAILABLE where unsupported.
  const childcare: LocationCostLineItem = !input.paidChildcareApplicable
    ? makeLineItem({
        key: "childcare",
        label: "Paid Childcare",
        mode: "NOT_APPLICABLE",
        availability: "NOT_APPLICABLE",
        geoScope: "NONE",
        monthlyCents: asMoneyCents(0),
        sourceLabel: "Not applicable (not selected)",
      })
    : resolveOverrideOrEstimated({
        key: "childcare",
        label: "Paid Childcare",
        override: input.expenseOverrides?.childcare,
        computeEstimated: () => {
          const cc = data.childcare;
          const childCount = Math.max(1, Math.floor(input.children));
          if (!cc || cc.availability !== "VERIFIED" || cc.preschoolMonthlyCents === null) {
            return {
              monthlyCents: null,
              geoScope: cc?.geoScope ?? "NONE",
              sourceLabel: cc ? `DOL NDCP ${cc.vintageYear} — Unavailable` : "DOL NDCP Unavailable",
              disclosure:
                "Paid childcare data is unavailable for this county/state in DOL NDCP. Switch to Actual to enter your known childcare cost.",
            };
          }
          const monthlyTotal = asMoneyCents(cc.preschoolMonthlyCents * childCount);
          const fallbackNote =
            cc.geoScope === "STATE_FALLBACK"
              ? `Using DOL NDCP ${cc.vintageYear} state-median fallback (${childCount} child${childCount > 1 ? "ren" : ""}) because county data is suppressed.`
              : `Using DOL NDCP ${cc.vintageYear} county median (${childCount} child${childCount > 1 ? "ren" : ""}).`;
          return {
            monthlyCents: monthlyTotal,
            geoScope: cc.geoScope,
            sourceLabel: `DOL NDCP ${cc.vintageYear} (${cc.geoScope === "STATE_FALLBACK" ? "State Median Fallback" : "County"})`,
            disclosure: fallbackNote,
          };
        },
      });

  // Double-counting invariant #3: Healthcare modeled as post-tax out-of-pocket spending; pre-tax payroll deductions disclosed.
  const healthcare = resolveOverrideOrEstimated({
    key: "healthcare",
    label: "Healthcare",
    override: input.expenseOverrides?.healthcare,
    computeEstimated: () => {
      if (!bls || !rpp) {
        return { monthlyCents: null, geoScope: "NONE", sourceLabel: "Unavailable" };
      }
      const annualHealth = multiplyByBps(bls.healthcareAnnualCents, rpp.otherServicesBps);
      return {
        monthlyCents: roundDivideInteger(annualHealth, 12),
        geoScope: rppScope,
        sourceLabel: `BLS CE ${bls.vintageYear} × BEA Services RPP (${rpp.geoName})`,
        disclosure:
          "Models out-of-pocket household healthcare spending; pre-tax employer payroll deductions are not modeled in Phase 1.",
      };
    },
  });

  // Double-counting invariants #5 & #6: BLS other_non_tax strictly excludes shelter, utilities, food,
  // transportation, childcare, healthcare, personal/property taxes, and pensions/savings; sales tax already embedded.
  const other = resolveOverrideOrEstimated({
    key: "other",
    label: "Other Living Expenses",
    override: input.expenseOverrides?.other,
    computeEstimated: () => {
      if (!bls || !rpp) {
        return { monthlyCents: null, geoScope: "NONE", sourceLabel: "Unavailable" };
      }
      const annualOther = multiplyByBps(bls.otherNonTaxAnnualCents, rpp.allItemsBps);
      return {
        monthlyCents: roundDivideInteger(annualOther, 12),
        geoScope: rppScope,
        sourceLabel: `BLS CE ${bls.vintageYear} × BEA All-Items RPP (${rpp.geoName})`,
      };
    },
  });

  const housingItems = [shelter, mortgagePi, propertyTax, insurance, hoa, maintenance, utilities] as const;
  const livingItems = [food, transportation, childcare, healthcare, other] as const;
  const allItems = [...housingItems, ...livingItems] as const;

  const unavailableCategories = allItems
    .filter((item) => item.availability === "UNAVAILABLE")
    .map((item) => item.label);

  const housingComplete = housingItems.every((i) => i.availability !== "UNAVAILABLE");
  const livingComplete = livingItems.every((i) => i.availability !== "UNAVAILABLE");
  const isPartialEstimate = unavailableCategories.length > 0;

  let knownMonthlyHousing = asMoneyCents(0);
  for (const item of housingItems) {
    if (item.monthlyCents !== null) {
      knownMonthlyHousing = unwrapCents(addCents(knownMonthlyHousing, item.monthlyCents));
    }
  }

  let knownMonthlyLiving = asMoneyCents(0);
  for (const item of livingItems) {
    if (item.monthlyCents !== null) {
      knownMonthlyLiving = unwrapCents(addCents(knownMonthlyLiving, item.monthlyCents));
    }
  }

  const knownMonthlyExpensesCents = unwrapCents(addCents(knownMonthlyHousing, knownMonthlyLiving));
  const knownAnnualExpensesCents = asMoneyCents(knownMonthlyExpensesCents * 12);

  for (const item of allItems) {
    if (item.disclosure) {
      disclosures.push(item.disclosure);
    }
  }
  if (bls) {
    disclosures.push(
      "BLS Consumer Expenditure benchmarks already reflect point-of-sale sales taxes; local sales tax rates are not added separately.",
    );
  }

  return {
    housingMode: input.housing.mode,
    bedroomCount,
    rppAllItemsBps: rpp ? rpp.allItemsBps : null,
    rppGeoScope: rppScope,
    items: {
      shelter,
      mortgagePi,
      propertyTax,
      insurance,
      hoa,
      maintenance,
      utilities,
      food,
      transportation,
      childcare,
      healthcare,
      other,
    },
    totalMonthlyHousingCents: housingComplete ? knownMonthlyHousing : null,
    totalAnnualHousingCents: housingComplete ? asMoneyCents(knownMonthlyHousing * 12) : null,
    totalMonthlyLivingCents: livingComplete ? knownMonthlyLiving : null,
    totalAnnualLivingCents: livingComplete ? asMoneyCents(knownMonthlyLiving * 12) : null,
    totalMonthlyExpensesCents: !isPartialEstimate ? knownMonthlyExpensesCents : null,
    totalAnnualExpensesCents: !isPartialEstimate ? knownAnnualExpensesCents : null,
    knownMonthlyExpensesCents,
    knownAnnualExpensesCents,
    isPartialEstimate,
    unavailableCategories,
    disclosures: Array.from(new Set(disclosures)),
    datasetVersionIds: {
      beaRpp: rpp?.datasetVersionId ?? null,
      hudFmr: hud?.datasetVersionId ?? null,
      blsCe: bls?.datasetVersionId ?? null,
      dolNdcp: data.childcare?.datasetVersionId ?? null,
      propertyTax: data.propertyTax?.datasetVersionId ?? null,
    },
  };
}
