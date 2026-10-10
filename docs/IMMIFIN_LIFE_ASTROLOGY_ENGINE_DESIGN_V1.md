# IMMIFIN LIFE — ASTROLOGY ENGINE DESIGN V1.0

**Document status:** Approved design baseline; implementation pending  
**Product:** IMMIFIN Life  
**Scope:** Natal astrology calculations, 40-year Vimshottari Dasha storage, monthly interpretation, report generation and delivery  
**Architecture principle:** Calculate once, reuse many times, regenerate when inputs or calculation conventions change.

---

## 1. Product objective

IMMIFIN Life provides personalized monthly traditional Vedic astrology interpretations using birth details, natal planetary positions, Vimshottari Dasha periods and planetary transits.

The platform must distinguish three responsibilities:

1. **Astronomical calculation:** Reproducible numerical results.
2. **Astrological interpretation:** Versioned, explainable traditional rules.
3. **Report generation:** Readable monthly interpretations and optional traditional remedies.

The product must not present astrology as scientifically established forecasting or guarantee future career, health, financial or family events.

## 2. Approved calculation conventions

| Parameter | IMMIFIN V1 decision |
|---|---|
| System | Vedic / sidereal astrology |
| Ephemeris | Swiss Ephemeris |
| Ayanamsha | Lahiri |
| Dasha | Vimshottari |
| Full Dasha cycle | 120 years |
| Dasha year length | 365.25 days |
| Calculation levels | Mahadasha, Antardasha, Pratyantardasha |
| Forward storage horizon | **40 years fixed** |
| Date storage | UTC timestamps |
| User display | User-selected local timezone |
| Recalculation | Birth-input or relevant calculation-version change |

The precise ephemeris backend, lunar-node convention, house system and divisional-chart boundary conventions must be recorded and independently verified before production release.

## 3. User birth-data collection

Collect:

- Date of birth.
- Birth time, including explicit AM/PM confirmation.
- Birthplace selected from a location service.
- Latitude and longitude.
- Historical timezone and UTC offset.
- Birth-time accuracy indicator.
- Explicit monthly prediction opt-in.

### Validation

Display the normalized birth details before the user confirms them.

Convert the local birth timestamp into UTC using historical timezone rules, not the location's current UTC offset.

Reject invalid dates and times.

Allow users with approximate or unknown birth times to proceed only with appropriate uncertainty warnings and restricted calculations where necessary.

Do not silently substitute a default birth time.

## 4. Natal calculation engine

On confirmation of birth details:

1. Convert the birth timestamp to UTC.
2. Initialize the approved Swiss Ephemeris configuration.
3. Apply Lahiri sidereal mode.
4. Calculate planetary longitudes.
5. Calculate the ascendant and approved natal houses.
6. Calculate D1, D9 and D10 charts.
7. Determine the Moon's sidereal longitude.
8. Calculate the birth Nakshatra and Pada.
9. Determine the starting Vimshottari Mahadasha and its remaining balance.
10. Generate the 40-year Dasha timeline.
11. Validate interval continuity and hierarchy.
12. Save the calculated results and version metadata.

All calculation logic must be deterministic and independently testable.

## 5. Vimshottari Dasha calculation

### 5.1 Planetary sequence

Ketu → Venus → Sun → Moon → Mars → Rahu → Jupiter → Saturn → Mercury → repeat.

### 5.2 Standard planetary durations

| Planet | Years |
|---|---:|
| Ketu | 7 |
| Venus | 20 |
| Sun | 6 |
| Moon | 10 |
| Mars | 7 |
| Rahu | 18 |
| Jupiter | 16 |
| Saturn | 19 |
| Mercury | 17 |
| **Total** | **120** |

### 5.3 Birth Nakshatra

Divide the sidereal zodiac into 27 equal Nakshatras, each spanning 13°20′.

The Moon's exact longitude determines the birth Nakshatra and the starting Mahadasha lord.

The initial Mahadasha balance is proportional to the untraversed portion of that Nakshatra.

### 5.4 Mahadasha

Generate sequential Mahadasha intervals according to the planetary sequence and approved year-length convention.

### 5.5 Antardasha

For a Mahadasha lord M and Antardasha lord A:

**AD duration = MD duration × A planetary years / 120**

Begin with the Mahadasha lord and follow the Vimshottari planetary sequence.

### 5.6 Pratyantardasha

For an Antardasha duration A and Pratyantardasha lord P:

**PD duration = AD duration × P planetary years / 120**

Begin with the Antardasha lord and follow the Vimshottari sequence.

### 5.7 Precision and boundaries

- Perform calculations using full numerical precision.
- Store interval boundaries in UTC.
- Use half-open intervals: start inclusive, end exclusive.
- Avoid rounding intermediate calculations to calendar days.
- Ensure every PD belongs to exactly one AD and every AD belongs to exactly one MD.
- Ensure adjacent intervals have no unintended gaps or overlaps.
- Round only for presentation.
- Preserve calculation-version information.

## 6. Fixed 40-year storage

**Locked decision: Generate and store 40 years of MD, AD and PD periods for each confirmed birth chart.**

The horizon begins at the chart calculation's approved reference timestamp.

Store all intervals intersecting that horizon, including intervals that started before its beginning or end after its boundary.

Do not truncate astronomical Dasha boundaries merely to fit the storage horizon. The database should distinguish full interval boundaries from the portion covered by the requested horizon.

### Required data

- User and birth-input revision identifiers.
- Calculation version.
- Dasha level: MD, AD or PD.
- Planetary lord.
- Exact UTC start and end timestamps.
- Parent Dasha identifier.
- Timeline coverage start and end.
- Creation timestamp.
- Validation status.

The timeline should be reusable without recalculating the natal chart every month.

Before the 40-year coverage expires, a controlled extension mechanism must preserve uninterrupted Dasha coverage.

## 7. Calculation versioning and invalidation

Regenerate the chart and Dasha timeline when:

- Birth date changes.
- Birth time changes.
- Birthplace or resolved coordinates change.
- Historical timezone interpretation changes.
- An approved astronomical calculation convention changes.
- A relevant calculation-engine version is released.

Do not recalculate the natal chart merely because a user changes email address, subscription tier or notification preference.

Previously generated future reports affected by recalculation must be marked superseded and regenerated where appropriate.

Retain suitable audit information while honoring privacy and deletion requirements.

## 8. Monthly prediction workflow

For every eligible, opted-in user:

1. Determine the target month and report timezone.
2. Retrieve the current verified natal chart.
3. Retrieve the relevant MD, AD and PD intervals.
4. Identify all Dasha transitions within the month.
5. Calculate or retrieve relevant planetary transits.
6. Evaluate natal planetary house positions and lordships.
7. Evaluate applicable D9 and D10 indicators.
8. Apply approved, versioned traditional interpretation rules.
9. Evaluate career, health, money and family independently.
10. Record supporting and conflicting astrological indicators.
11. Produce domain ratings and explanatory evidence.
12. Generate the monthly narrative.
13. Save the report and its input/version references.
14. Deliver the report according to notification preferences.

When Dasha periods change within a month, evaluate the resulting subperiods separately before assigning the monthly rating.

## 9. Interpretation engine

The interpretation engine is separate from the astronomical calculation engine.

Its inputs include:

- Natal planetary positions.
- House lordships and placements.
- D1, D9 and D10 chart factors.
- Active MD, AD and PD combinations.
- Planetary transits.
- Relevant traditional aspects and relationships.
- Domain-specific interpretation rules.

Its outputs include:

- Domain rating.
- Supporting traditional astrological factors.
- Conflicting factors.
- Important subperiods.
- Explanation.
- Optional traditional remedies.
- Interpretation-engine version.

### Rating scale

| Rating | Meaning |
|---|---|
| 🟢🟢 | Very Positive |
| 🟢 | Positive |
| 🟡 | Mixed |
| 🔴 | Challenging |
| 🔴🔴 | Very Challenging |

These are labels for traditional astrological interpretations, not statistically validated probabilities of life events.

A red career rating must not automatically be described as job loss, termination or professional separation.

A red health rating must not imply a diagnosis or predict illness.

Monthly ratings must be generated through consistent, documented rules rather than manually selected to match an external report.

## 10. Final monthly report output format

**Locked: 10 columns, in the following exact order.**

| # | Column |
|---|---|
| 1 | Month |
| 2 | Career / Workplace / Business |
| 3 | Health / Well-being |
| 4 | Money |
| 5 | Family |
| 6 | MD |
| 7 | AD |
| 8 | PD |
| 9 | Prediction |
| 10 | Remedies |

### MD, AD and PD display convention

This rule applies identically to all three Dasha levels.

**No transition within a month:** Display the single active planet.

Examples:

- MD: Ketu
- AD: Saturn
- PD: Jupiter

**One or more transitions within a month:** Display the chronological sequence using arrows.

Examples:

- MD: Ketu → Venus
- AD: Saturn → Mercury
- PD: Moon → Mars → Rahu

Do not place lengthy date ranges inside the three Dasha columns.

Keep exact transition timestamps in the database and make them available through report details. Mention important transition dates in the Prediction narrative when relevant.

If a planet appears more than once due to an unusual data condition, the presentation must preserve the actual chronological intervals rather than silently removing transitions.

## 11. Example monthly output

The following rows illustrate the approved report format using our previously discussed test interpretations. They are not validated final forecasts.

| Month | Career / Workplace / Business | Health / Well-being | Money | Family | MD | AD | PD | Prediction | Remedies |
|---|---|---|---|---|---|---|---|---|---|
| Mar 2027 | 🔴 | 🟡 | 🟡 | 🟡 | Ketu | Saturn | Moon → Mars → Rahu | Traditional Mars-period symbolism suggests possible workplace friction during the middle of the month, followed by an uncertainty theme as Rahu begins. The red rating remains provisional. | Optional Saturday charity, meditation and calm communication. |
| Jun 2027 | 🟡 | 🟡 | 🟡 | 🟢 | Ketu | Saturn | Jupiter | A mixed traditional interpretation combining Saturn-related responsibility with Jupiter-related guidance and learning. No specific job-loss prediction. | Optional meditation, charitable service and patience in professional dealings. |
| Jul 2027 | 🟡 | 🟡 | 🟡 | 🟡 | Ketu | Saturn → Mercury | Jupiter → Mercury | A Dasha transition suggests a change in traditional emphasis from responsibilities to communication and planning. | Optional reflection and careful communication. |

### Output requirements

- Ratings must be independent by domain.
- Prediction text must be specific enough to explain the assigned ratings.
- Significant within-month transitions must be described when relevant.
- Remedies must be optional and clearly identified as traditional practices.
- Report language must avoid guaranteed outcomes.
- The user must be able to distinguish calculated Dasha dates from interpretive predictions.

## 12. Monthly report scheduling

Recommended schedule:

1. Identify users eligible for the next monthly report.
2. Generate reports before the new month begins.
3. Save the report to the user's IMMIFIN dashboard.
4. Deliver the monthly notification on the first day of the month in the user's selected timezone.
5. Respect notification consent and subscription eligibility.
6. Prevent duplicate reports and duplicate deliveries.
7. Retry failed jobs safely.

Use IMMIFIN's existing notification platform where compatible.

Reports must remain accessible independently of email delivery.

## 13. Shared transit calculations

Planetary transits depend on the requested time and calculation convention, not on each user's birth data.

Therefore, compute reusable transit data centrally when appropriate.

Combine shared transit data with each user's natal chart and Dasha intervals during interpretation.

Cache transit data by date/time, ephemeris configuration and calculation version.

Do not cache personalized interpretations across unrelated users.

## 14. Security and privacy

Birth details and natal charts are personal user data.

Requirements:

- Authenticated access.
- User-scoped database authorization.
- Least-privilege background processing.
- Appropriate encryption and secure transport.
- Clear consent for recurring predictions.
- Retention and deletion policies.
- Auditability of calculation changes.
- Protection against unauthorized access to another user's reports.

Do not expose private birth details or chart records through public endpoints.

## 15. Quality assurance

### Calculation tests

- Correct local-to-UTC conversion.
- Historical timezone handling.
- Nakshatra and Pada boundary cases.
- Initial Mahadasha balance.
- MD/AD/PD planetary sequence.
- Duration calculations.
- Exact period continuity.
- Leap-year handling.
- Forty-year horizon coverage.
- Reproducibility across repeated runs.

### Report tests

- One active MD/AD/PD throughout a month.
- One or multiple transitions.
- Correct arrow order.
- Correct month boundary behavior.
- Independent domain ratings.
- Explanation consistency.
- No fabricated dates or unsupported event certainty.

### Workflow tests

- New user onboarding.
- Birth-detail correction.
- Calculation-version upgrade.
- Subscription changes.
- Opt-in and opt-out.
- Monthly scheduled generation.
- Failed job retries.
- Duplicate prevention.
- Superseded reports.
- Data deletion.

## 16. Required production validation

Before the engine is declared production-ready:

1. Verify planetary positions against an independent trusted astronomical reference.
2. Verify Vimshottari MD, AD and PD dates across multiple birth charts.
3. Confirm all numerical conventions and implementation dependencies.
4. Verify D1/D9/D10 calculation consistency.
5. Validate the 40-year timeline for continuity and correct boundaries.
6. Complete deterministic interpretation-rule specifications.
7. Test representative monthly reports without fitting rules to desired outcomes.
8. Complete security, performance and delivery testing.

The previous June 2027 test result of Ketu–Saturn–Jupiter remains a regression candidate, not a substitute for independent verification.

## 17. IMMIFIN engineering implementation sequence

**Phase A — Astronomical calculation**

Implement and independently verify natal calculations, D1/D9/D10 and three-level Vimshottari Dashas.

**Phase B — Persistent 40-year timeline**

Implement versioned storage, interval validation, retrieval and regeneration.

**Phase C — Interpretation engine**

Design and implement explainable traditional interpretation rules for career, health, money and family.

**Phase D — Monthly report presentation**

Implement the approved 10-column output, arrow notation, narratives and optional remedies.

**Phase E — Scheduling and delivery**

Integrate monthly generation, subscription eligibility, notification consent, dashboard history and retry handling.

Each phase requires local testing and explicit approval before deployment.

---

## 18. Final locked decisions

- Forty-year forward Dasha storage horizon.
- Three levels: MD, AD and PD.
- Swiss Ephemeris with Lahiri sidereal convention.
- 365.25-day Vimshottari calculation convention.
- Natal calculations triggered by confirmed birth-input or relevant version changes.
- Monthly interpretation generated separately from natal calculation.
- Independent career, health, money and family ratings.
- Ten-column monthly report format.
- Chronological arrow notation for transitions in MD, AD and PD.
- Exact transition timestamps preserved in storage.
- Explainable, versioned traditional interpretation rules.
- Existing IMMIFIN notification infrastructure preferred.
- No guaranteed life-event predictions.
- Independent numerical validation required before production release.

**Document status: IMMIFIN Life V1.0 design baseline — ready for engineering review, not yet implemented or production-certified.**