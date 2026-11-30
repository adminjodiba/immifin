# FIN-01-RESEARCH-MASTER-001 — Nationwide 2026 State Income-Tax Research

**Research cutoff:** 2026-11-28  
**Scope:** Ordinary salaried full-year resident W-2 households, under age 65 and not blind, with standard deduction; statewide income tax only unless an employee payroll program is expressly identified.  
**Status:** Consolidated official-source research artifact, but **not yet an implementation-ready nationwide specification**. It does not bind evidence, authorize runtime calculation, make database changes, or approve production use.

## Executive result

This execution researched all 28 outstanding jurisdictions against publicly available first-party tax authority. It did **not** invent annual-return values from withholding material or use the Tax Foundation table as production authority. The Tax Foundation 2026 table was used only as a lead and reconciliation check. Several 2026 packets are still labelled draft/early release or were not completely normalized from their official worksheets; therefore this artifact deliberately does not claim to satisfy the requested all-jurisdiction implementation-ready or numerical-benchmark deliverables.

| Outcome | Jurisdictions | Meaning |
| --- | --- | --- |
| B — statewide tax-before-credit potentially calculable after final-source and implementation review | MN, RI, UT | The current official 2026 annual material establishes much of the core federal-AGI/standard-deduction/exemption/rate path for the bounded W-2 profile. Minnesota and Utah materials are labelled draft; common credits, payroll programs, or high-income phaseouts still require separate treatment. |
| C — core calculation remains unavailable | AL, AR, CT, DE, DC, HI, LA, ME, MD, MA, MO, MT, NE, NJ, NM, NY, ND, OH, OK, OR, SC, VT, VA, WV, WI | One or more material annual bridge, deduction/exemption, rate, recapture, or credit parameters were not fully established from a final 2026 first-party annual source in this execution. |

**Important limitation:** A B classification is a research finding, not authorization to implement. No state is activated by this artifact. For RI and UT, a no-modification/no-itemization W-2 branch is apparent; for MN, the official packet supplies core rate material but its child/working-family-credit interaction must remain outside a before-credit calculation unless separately proven. No numerical benchmark is published here because no implementation has been validated against an independent engine and no state received runtime authorization.

## Cross-jurisdiction implementation rules

1. Start with the state return’s stated annual base; do not use a withholding base as a proxy.
2. Treat local income tax separately. Local tax does not block a statewide result, but may not be represented as zero.
3. Treat state employee payroll programs separately from income tax. No statewide employee payroll contribution was established for the listed states within the ordinary W-2 profile except Rhode Island’s separate TDI treatment, which is **not** income-tax withholding and is not an RI-1040 credit.
4. State EITC, dependent, low-income, property, child-care, and similar credits require their own eligibility inputs and must not be silently set to zero.
5. Draft or early-release 2026 forms are research evidence only; replace them with final publications before evidence binding or production review.

## Coverage matrix

| State | 2026 annual official material found | Core annual starting point / deduction evidence | Rate evidence | Credit/payroll status | Outcome | Primary blocker |
| --- | --- | --- | --- | --- | --- | --- |
| AL | General DOR guidance | Partial | Partial | Unresolved | C | 2026 Form 40 annual tables/worksheets not captured |
| AR | 2026 AR1000F forms page; 2025 instructions | Partial | Lead only | Unresolved | C | Final 2026 annual computation packet not established |
| CT | 2026 estimated-tax page; 2025 CT-1040 instructions | Federal AGI plus modifications known | Lead only | CT EITC/credits unresolved | C | Final 2026 resident rate/recapture and exemption treatment |
| DE | No 2026 PIT-RES packet found | Unresolved | FAQ lead only | Unresolved | C | Annual resident return/bridge |
| DC | D-40 forms page reflects 2025 tax return due 2026 | Unresolved | Unresolved | Unresolved | C | 2026 tax-year D-40 packet unavailable at cutoff |
| HI | 2025 N-11 remains current forms page | Partial | Prior-year only | Unresolved | C | Final 2026 N-11 packet/indexing |
| LA | 2026 estimated forms; 2025 IT-540 current | Unresolved | 3% retained lead | Unresolved | C | Final annual deduction/indexing/IT-540 bridge |
| ME | 2026 1040ME forms and rate schedules page | Strong source exists, not fully extracted | Strong source exists, not fully extracted | Credits complex | C | Full 2026 instructions/tables not normalized in this pass |
| MD | Only older resident return retrieved | Partial | Lead only | County/local and credits unresolved | C | 2026 Form 502 annual packet |
| MA | 2026 forms hub and rate page | Partial state-specific income base | 5% plus surtax found | Exemptions/credits unresolved | C | Form 1 2026 deductions/exemptions/credit computation |
| MN | 2026 M1 instructions | Federal AGI less MN standard deduction/dependent exemption | Full schedules found | Child/working-family credit not modeled | B | Credit scope and independent numerical validation |
| MO | 2025 MO-1040 instructions | Partial | Prior-year schedule only | Federal-tax deduction/credits unresolved | C | Final 2026 MO-1040 rate/deduction packet |
| MT | No usable 2026 official packet retrieved | Unresolved | Lead only | Unresolved | C | 2026 MT2 instructions and inflation-indexed figures |
| NE | 2026 Form 1040N and schedules | Federal AGI plus/minus adjustments, standard deduction found | Rate schedule exists but not extracted | Personal-exemption credit rate/credits unresolved | C | 2026 tax calculation schedule and personal exemption credit mechanics |
| NJ | 2026 NJ-1040-ES | Exemptions/deductions partial | Rate schedule not extracted | Child/EITC/etc. unresolved | C | Final 2026 NJ-1040 instructions/schedules |
| NM | Forms hub only shows 2025 PIT-1 | Unresolved | Lead only | Unresolved | C | 2026 PIT-1 packet and annual brackets |
| NY | 2026 IT-201 available | Partial | State schedule not extracted | Empire State child/EITC/local NYC unresolved | C | Full 2026 IT-201 tax computation and standard deduction/exemption bridge |
| ND | 2025 ND-1 remains annual packet | Partial | 2026 lead only | Unresolved | C | 2026 ND-1 instructions/tables |
| OH | Official 2026 annual-rate page | IT-1040 taxable-income bridge unavailable | 2.75% over $26,050 | Exemption/credit MAGI rules unresolved | C | 2026 IT-1040 annual line derivation and credits |
| OK | 2026 Form 511 packet | Federal AGI plus/minus state changes found | 2026 tables exist in packet, not normalized | Credits unresolved | C | Full standard-deduction/exemption/rate table extraction |
| OR | No 2026 OR-40 packet found | Unresolved | Prior-year form page only | Transit/local treatment separate | C | 2026 OR-40 annual packet |
| RI | 2026 RI-1040 resident instructions | Federal AGI + modifications; RI standard deduction/exemptions | Current table/worksheet referenced | Mandate/credits separate | B | Rate worksheet extraction, credit and mandate boundaries, numerical validation |
| SC | SCDOR 2026 individual-income page | Federal AGI, SCIAD maximums found | Two published 2026 formulas found | SCIAD reduction formula and credits unresolved | C | Exact SCIAD AGI reduction and annual credit/adjustment rules |
| UT | 2026 TC-40 draft/current form path | Federal AGI plus/minus TC-40A, 4.5%; taxpayer credit formula | Flat 4.5% | Other credits unresolved | B | Final 2026 instructions/credit scope and numerical validation |
| VT | 2025 IN-111 packet current | Federal return required; exact 2026 table unavailable | Lead only | VT EITC exists | C | 2026 IN-111 packet/indexed figures |
| VA | 2026 early-release Form 760 | FAGI plus/minus adjustments, standard deduction and exemptions lines | Rate table not extracted | low-income/EITC credits unresolved | C | Final 2026 instructions and tax-rate/standard-deduction schedule |
| WV | 2025 filing materials only | Partial | 2026 schedule not found in official annual packet | Family tax credit unresolved | C | 2026 IT-140 and certified rate-cut schedule |
| WI | 2026 rate page and forms hub | State Form 1 bridge not extracted | Full official rates page found | credits unresolved | C | 2026 Form 1 deduction/exemption/credit rules |

## Detailed state specifications

### AL — Alabama — C

- **Verified annual facts:** Alabama DOR states Form 40A is for full-year residents who do not itemize or claim adjustments; the general page gives the permanent rate structure of 2% / 4% / 5%, with 5% above $6,000 taxable income, and confirms a federal-tax-liability deduction exists on Form 40. 
- **Unresolved legal parameters:** 2026 annual Form 40/40A standard-deduction calculation, filing-status tables, personal/dependent exemptions, and the ordinary full-year W-2 federal-tax-deduction calculation.
- **Credits/payroll/local:** No common-credit formula or employee-payroll program established. Local income taxes must remain separate.
- **Official source:** https://www.revenue.alabama.gov/individual-corporate/individual-income-tax-filing-information/ (current page; accessed by research cutoff).

### AR — Arkansas — C

- **Verified annual facts:** DFA published 2026 AR1000F/AR1000NR forms on February 26, 2026 and 2026 estimated-tax material. The available detailed instructions retrieved were for TY2025 and therefore cannot establish all TY2026 annual parameters.
- **Unresolved legal parameters:** Final 2026 standard deduction, personal/dependent credit/exemption values, complete resident rate schedule, and ordinary-credit rules.
- **Official sources:** https://www.dfa.arkansas.gov/office/taxes/income-tax-administration/individual-income-tax/forms/ ; https://www.dfa.arkansas.gov/wp-content/uploads/2026_Final_AR1000ES_2.pdf.

### CT — Connecticut — C

- **Verified annual facts:** Connecticut begins resident tax with federal AGI and Connecticut additions/subtractions; its 2026 estimated-tax page confirms CT-1040ES availability. A 2025 CT-1040 instruction packet is available, but a final 2026 annual computation packet was not established.
- **Unresolved legal parameters:** 2026 tax/recapture schedule, personal-exemption phaseouts, ordinary credits including CT EITC, and complete annual modification rules.
- **Official sources:** https://portal.ct.gov/drs/individuals/resident-income-tax/tax-information ; https://portal.ct.gov/-/media/drs/forms/2025/income/2025-ct-1040-instructions_1225.pdf.

### DE — Delaware — C

- **Verified annual facts:** Prior retained research identifies a graduated framework ending at 6.6%, but that fact was not re-verified from a 2026 first-party resident packet in this execution.
- **Unresolved legal parameters:** PIT-RES starting point, standard deduction, personal credits, bracket schedule, and credit rules.
- **Official-source status:** No current 2026 PIT-RES URL was recovered in this execution. This is a legal/evidence gap, not a zero-tax conclusion.

### DC — District of Columbia — C

- **Verified annual facts:** OTR’s forms page provides the D-40 booklet for the tax return due April 15, 2026 (TY2025), and a 2026 D-40ES booklet exists for estimated tax. Neither establishes TY2026 annual final-liability parameters.
- **Unresolved legal parameters:** TY2026 D-40 base, deductions/exemptions, brackets, credits, and local/nonincome assessments.
- **Official sources:** https://otr.cfo.dc.gov/page/individual-income-tax-forms ; https://otr.cfo.dc.gov/sites/default/files/dc/sites/otr/publication/attachments/2026_D40ES_Book_wLinks04012026.pdf.

### HI — Hawaii — C

- **Verified annual facts:** The official forms index continues to list N-11 (resident return) and related instructions as Rev. 2025. An April 2026 correction notice confirms the N-11 capital-gains worksheet is relevant only for capital gains, outside this W-2-only profile.
- **Unresolved legal parameters:** 2026 N-11 standard deduction, exemptions, rate table, and refundable/nonrefundable ordinary credits.
- **Official sources:** https://tax.hawaii.gov/forms/a1_1alphalist/ ; https://tax.hawaii.gov/forms/a1_5errors/.

### LA — Louisiana — C

- **Verified annual facts:** Louisiana’s 2026 form system publishes IT-540ES, while its current annual resident return remains TY2025 IT-540. Prior retained RIB 26-005 expressly labels its deductions preliminary withholding amounts, not annual-liability deductions. The 3% rate is a research lead only until the annual return bridge is established.
- **Unresolved legal parameters:** Final 2026 indexed annual deduction, statutory rounding, IT-540 taxable-income derivation, exemptions, and common credits.
- **Official sources:** https://revenue.louisiana.gov/tax-forms/individuals/?tax_type=individual&years=2026 ; https://revenue.louisiana.gov/tax-forms.

### ME — Maine — C

- **Verified annual facts:** Maine publishes a dedicated 2026 1040ME page, 2026 general instructions, tax-rate schedules, tax tables, standard/itemized deduction phaseout worksheet, and personal-exemption phaseout worksheet. The scope starts from federal return information and uses Maine-specific additions/subtractions.
- **Unresolved legal parameters:** This execution did not normalize the linked rate-schedule, deduction, exemption, phaseout, and credit worksheets into an implementation table. No core calculation should be coded from the index alone.
- **Official sources:** https://www.maine.gov/revenue/tax-return-forms/individual-income-tax-2026 ; https://www.maine.gov/revenue/taxes/income-estate-tax/individual-income-tax-1040me.

### MD — Maryland — C

- **Verified annual facts:** The resident return structure starts with federal AGI plus Maryland additions, less Maryland subtractions, then deduction and exemption amount; retrieved material was TY2024 and therefore is not sufficient for TY2026 indexed values.
- **Unresolved legal parameters:** 2026 Form 502 deductions, exemptions, rates, county-income-tax treatment, credits, and any 2025/2026 enacted changes.
- **Official source retrieved (not 2026 authority):** https://www.marylandtaxes.gov/forms/24-forms/502.pdf.

### MA — Massachusetts — C

- **Verified annual facts:** Massachusetts begins with Massachusetts gross income, not federal AGI; it explains Massachusetts gross income is federal gross income adjusted for state inclusions/exclusions. MA taxable income is MA AGI less state deductions and exemptions. For 2026, regular income tax is 5%, and income above $1,107,750 has an additional 4% surtax (8.5% total on that income).
- **Unresolved legal parameters:** 2026 Form 1 personal/dependent exemption values and phaseouts, allowable ordinary W-2 deductions (including state FICA/Medicare deduction mechanics), no-tax/limited-income credit, and other common credits.
- **Official sources:** https://www.mass.gov/guides/personal-income-tax-for-residents ; https://www.mass.gov/info-details/gross-adjusted-gross-and-taxable-income ; https://www.mass.gov/info-details/tax-rates ; https://www.mass.gov/info-details/personal-income-tax-forms-and-instructions.

### MN — Minnesota — B (draft-source only)

- **Starting point:** Federal AGI, Form M1 line 1. Ordinary W-2 profile assumes no listed state additions/subtractions.
- **Standard deduction (under 65/not blind):** Single $15,300; MFJ $30,600; MFS $15,300; HOH $23,000. Standard deduction reduction begins above AGI $244,400 ($122,200 MFS) and is limited to an 80% reduction at/high above $1,107,750.
- **Dependent exemption:** $5,300 per qualifying dependent. Begins phaseout at MFJ $366,700; HOH $305,600; Single $244,500; MFS $183,350; the phased amount uses 2% for each $2,500 (MFS $1,250), rounded up, and is zero after the listed interval.
- **Rates:** Single 5.35% to $33,310; 6.80% to $109,430; 7.85% to $203,150; 9.85% above. MFJ $48,700/$193,480/$337,930; MFS $24,350/$96,740/$168,965; HOH $41,010/$164,800/$270,060, at the same marginal rates.
- **Credits/payroll:** Child and Working Family Credit, state EITC-related treatment, and other credits need separate profile eligibility; no employee payroll contribution was established here.
- **Implementation boundary:** Tax-before-credit may be modeled only after final publication replaces the November draft and after complete standard-deduction/dependent-exemption phaseout logic is independently extracted and tested under a no-modification input boundary. Do not claim final liability where child/working-family credit might apply.
- **Official source:** https://www.revenue.state.mn.us/sites/default/files/2026-11/m1-inst-26_0.pdf (published November 2026; rate schedules and lines 1, 4, 5).

### MO — Missouri — C

- **Verified annual facts:** Available official MO-1040 instructions are TY2025. They establish Missouri AGI/standard deduction as relevant concepts, but do not prove TY2026 rate schedule or deduction changes.
- **Unresolved legal parameters:** 2026 rate/brackets, federal-income-tax deduction if applicable, standard deduction, federal-AGI modifications, credits, and local earnings-tax boundary.
- **Official sources:** https://dor.mo.gov/forms/MO-1040%20Instructions_2025.pdf ; https://dor.mo.gov/taxation/individual/obtain-forms.html.

### MT — Montana — C

- **Research lead only:** 2026 Tax Foundation lead reports 4.7% through $47,500 single/$95,000 MFJ and 5.65% above, with federal standard deduction as part of the base. This is not production authority.
- **Unresolved legal parameters:** 2026 Montana annual return/instructions, conformity modifications, deductions, credits, and exact bracket authority.
- **Official-source status:** No usable 2026 Montana first-party annual return packet was recovered in this execution.

### NE — Nebraska — C

- **Starting point:** Federal AGI, adjusted by Nebraska Schedule I additions/subtractions.
- **Standard deduction (under 65/not blind):** Single $8,850; MFJ $17,700; MFS $8,850; HOH $12,950.
- **Exemptions:** Form 1040N identifies taxpayer, spouse, and dependents as Nebraska personal exemptions; the tax benefit is a credit/adjustment requiring the tax calculation schedule and instructions, not a deduction amount established in this pass.
- **Rates:** Nebraska publishes a dedicated 2026 tax calculation schedule and table, but exact rate rows were not extracted and must not be inferred from a third-party lead.
- **Credits/payroll:** Child/dependent care and property-tax credit forms exist; common-credit applicability remains unresolved.
- **Official sources:** https://revenue.nebraska.gov/tax-professionals/2026-final-income-tax-forms ; https://revenue.nebraska.gov/sites/default/files/doc/tax-forms/drafts/f_1040n.pdf ; https://revenue.nebraska.gov/sites/default/files/doc/tax-forms/2026/f_1040n_schs.pdf.

### NJ — New Jersey — C

- **Verified annual facts:** 2026 NJ-1040-ES lists filing thresholds of $10,000 for Single/MFS and $20,000 for MFJ/HOH. It lists taxpayer/spouse exemption $1,000 each and federal-qualifying-dependent exemption $1,500 each, and identifies NJ EITC, NJ child tax credit, and child/dependent-care credit as separate eligibility-dependent credits.
- **Unresolved legal parameters:** Final 2026 resident rate schedule, full income base, deduction limits, child-credit formula and phaseouts, EITC percentage, and health-coverage-payment treatment.
- **Official sources:** https://www.nj.gov/treasury/taxation/pdf/current/1040esi.pdf ; https://www.nj.gov/treasury/taxation/estimate-calc-2026.shtml.

### NM — New Mexico — C

- **Verified annual facts:** Official forms page available but lists 2025 PIT-1 instructions at the research cutoff; the individual-income page confirms PIT-1 and credits/rebates are governed by its instructions.
- **Unresolved legal parameters:** 2026 PIT-1 base, brackets, deductions/exemptions, low-income/child credits, and annual changes.
- **Official sources:** https://www.tax.newmexico.gov/individuals/online-services-overview/personal-income-tax-forms/ ; https://www.tax.newmexico.gov/individuals/personal-income-tax-information-overview/.

### NY — New York — C

- **Verified annual facts:** 2026 full-year residents use IT-201. The official list separately identifies Empire State child credit (IT-213), earned income credit (IT-215), and child/dependent-care credit (IT-216), demonstrating credits cannot be presumed zero. 2026 MeF documentation supports IT-201 but does not itself provide annual tax computation values.
- **Unresolved legal parameters:** 2026 IT-201 standard deduction/exemptions, full state rate/recapture schedule, household-credit formulas, and NYC/Yonkers/local treatment.
- **Official sources:** https://www.tax.ny.gov/pit/file/fullyear.htm ; https://www.tax.ny.gov/pit/ads/efile_addit201-2d.htm ; https://www.tax.ny.gov/pdf/mef/pit/2026/tr-376-pitmef-2026.pdf.

### ND — North Dakota — C

- **Verified annual facts:** North Dakota’s current annual site remains on 2025 ND-1/ND-EZ forms; it identifies individual income tax filing and 2026 estimated-tax process. A 2026 third-party lead reports federal-standard-deduction base and two rates, but that is not production authority.
- **Unresolved legal parameters:** Final 2026 ND-1 base, standard deduction, brackets, credits, and statutory adjustments.
- **Official sources:** https://www.tax.nd.gov/individual-income-tax ; https://www.tax.nd.gov/forms ; https://www.tax.nd.gov/developer.

### OH — Ohio — C

- **Verified annual facts:** Official Ohio guidance says the 2026 highest rate on taxable nonbusiness income is 2.75%. The annual-rate page states $26,051–$100,000 tax is $360.69 plus 2.75% of excess over $26,050. Ohio’s rate applies to Ohio taxable income, not directly to W-2 wages or federal AGI.
- **Unresolved legal parameters:** 2026 IT-1040 derivation to Ohio taxable income, income-tax deductions/additions, personal/dependent exemption thresholds, joint-filing-credit terms, and ordinary credits. Municipal and school-district tax are independent.
- **Official sources:** https://tax.ohio.gov/individual/who-must-file/whats-new ; https://tax.ohio.gov/individual/file-now/annual-tax-rates ; https://tax.ohio.gov/individual/file-now/file-now-page.

### OK — Oklahoma — C

- **Verified annual facts:** The 2026 Form 511 packet is published. It starts with federal AGI, subtracts Oklahoma subtractions and out-of-state nonwage income, adds Oklahoma additions, and produces Oklahoma AGI. The packet includes 2026 tax tables.
- **Unresolved legal parameters:** Standard deduction/exemption treatment and complete three-bracket schedule must be extracted from the packet; credits/phaseouts remain unresolved.
- **Official sources:** https://oklahoma.gov/content/dam/ok/en/tax/documents/forms/software-developers/Dev511-Pkt-26.pdf ; https://oklahoma.gov/tax/helpcenter/income-tax.html.

### OR — Oregon — C

- **Verified annual facts:** Oregon directs full-year residents to Form OR-40 and its instructions, but the official forms library surfaced the 2025 OR-40 at cutoff rather than a 2026 packet.
- **Unresolved legal parameters:** 2026 OR-40 base, standard deduction, exemptions/credits, rate schedule, kicker/recapture, and statewide transit tax boundary. Local income tax is separate.
- **Official sources:** https://www.oregon.gov/dor/pages/file.aspx ; https://www.oregon.gov/dor/forms/pages/default.aspx.

### RI — Rhode Island — B (current instruction/worksheet source)

- **Starting point:** Federal AGI (Form 1040/1040-SR line 11a) plus/minus RI Schedule M modifications.
- **Standard deduction:** Single $11,200; MFJ $22,400; MFS $11,200; HOH $16,800. Rhode Island does not allow federal itemized deductions.
- **Exemption:** $5,250 per exemption; zero if another taxpayer can claim the taxpayer. Deduction/exemption phaseout worksheet applies when modified federal AGI exceeds $261,000.
- **Rates:** The 2026 instructions direct the taxpayer to the resident tax table/computation worksheet. Exact computation worksheet rows require extraction before code; do not substitute a third-party bracket table.
- **Credits/other charges:** Allowable federal-credit percentage, credit for tax paid elsewhere, certificate-based RI credits, and recapture are separate. A state individual health-insurance mandate can add a shared-responsibility payment when coverage is absent. RI TDI/SDI payments are not income-tax withholding/credit.
- **Implementation boundary:** A before-credit core is close but requires the tax worksheet rows and a phaseout calculation. Final liability is not supported until credits and mandate facts are addressed.
- **Official source:** https://tax.ri.gov/sites/g/files/xkgbur541/files/2026-11/2026%201040R%20Instructions_112026_b.pdf (revised November 2026).

### SC — South Carolina — C

- **Starting point:** Federal AGI; South Carolina decouples from federal standard/itemized deductions.
- **SCIAD:** South Carolina Income Adjusted Deduction replaces federal standard deduction. Maximums: Single/MFS $15,000; HOH $22,500; MFJ/surviving spouse $30,000. It may be reduced based on federal AGI.
- **Rates:** For TY2026, 1.99% below $30,000; for income $30,000 and above, 5.21% less $966. The state says rates are inflation-adjusted.
- **Unresolved legal parameters:** Exact SCIAD AGI-reduction formula, complete modification bridge, deductions, and ordinary credits. Without the SCIAD formula, taxable income cannot be safely derived.
- **Official source:** https://www.dor.sc.gov/iit ; corroborating 2027 W-4 text: https://www.dor.sc.gov/sites/dor/files/forms/SCW4_2027.pdf.

### UT — Utah — B (draft-source only)

- **Starting point:** Federal AGI plus TC-40A additions, less state-tax-refund amount and TC-40A subtractions = Utah taxable income/loss.
- **Rate:** 4.5% of Utah taxable income; Utah’s official revision history confirms the rate was changed from 4.55% to 4.5% effective 2026 reference material.
- **Taxpayer credit base:** 6% of personal exemptions ($2,111 per exemption) plus federal standard/itemized deduction, less state income tax included in federal Schedule A (specified line exclusions). Initial credit phases out 1.3% of Utah taxable income above $18,213 Single/MFS, $27,320 HOH, or $36,426 MFJ/QSS.
- **Credits:** Other apportionable/nonapportionable credits follow on TC-40A. Current child/EITC and other credit eligibility has not been normalized here; preserve before-credit reporting unless each is separately established.
- **Implementation boundary:** For ordinary W-2 households with no Utah additions/subtractions and federal standard deduction, tax-before-credit is mechanically available only after final 2026 instructions replace the published draft and the taxpayer-credit and other material-credit scope are independently benchmarked. Do not report final liability until then.
- **Official sources:** https://files.tax.utah.gov/tax/forms/current/tc-40.pdf ; https://tax.utah.gov/forms-pubs-revisions/ ; https://tax.utah.gov/new/.

### VT — Vermont — C

- **Verified annual facts:** Vermont requires completion of the federal return before Form IN-111. The state’s filing checklist confirms a Vermont EITC path through Schedule IN-112.
- **Unresolved legal parameters:** 2026 IN-111 brackets, deduction/exemption rules, calculation base, and EITC amount/eligibility; only TY2025 booklet was available in this execution.
- **Official sources:** https://tax.vermont.gov/individuals/how-to-file/checklist ; https://tax.vermont.gov/sites/tax/files/documents/IN-111-Instr-2025.pdf.

### VA — Virginia — C

- **Starting point:** Federal AGI plus Virginia additions, less specified age/Social Security/refund/subtraction items produces Virginia AGI.
- **Taxable-income computation:** Virginia taxable income is Virginia AGI minus Virginia itemized/standard deduction, exemptions, and Schedule ADJ deductions. The early-release 2026 Form 760 shows basic exemptions at $930 each and additional age/blind exemptions at $800; the approved profile excludes age/blind additions.
- **Credits:** Low-income individual or earned-income credit appears separately on Schedule ADJ; credits from Schedule CR are separate. The profile cannot set them to zero.
- **Unresolved legal parameters:** Final 2026 instructions/standard-deduction amount, full tax-rate table, spouse-tax-adjustment rules, and exact low-income/EITC calculation. The source is explicitly early release and subject to change.
- **Official sources:** https://www.tax.virginia.gov/early-release-forms ; https://www.tax.virginia.gov/sites/default/files/taxforms/early-release/2026-individual/draft-2026-760-early-release.pdf.

### WV — West Virginia — C

- **Verified annual facts:** West Virginia uses Form IT-140 and supporting Schedule M, Schedule E, and Tax Credit Recap. Its FAQ identifies a Family Tax Credit among credits relevant to estimated-tax computation. Available filing materials are for TY2025.
- **Unresolved legal parameters:** 2026 IT-140 taxable-income bridge, standard deduction/exemption rules, current certified rate-cut schedule, Family Tax Credit amount/eligibility, and other credit tables.
- **Official sources:** https://tax.wv.gov/Individuals/TaxFilingSeason/Pages/TaxFilingSeason.aspx ; https://tax.wv.gov/Individuals/FrequentlyAskedQuestions/Pages/IndividualsFrequentlyAskedQuestions.aspx ; https://tax.wv.gov/Documents/PIT/it140esi.pdf.

### WI — Wisconsin — C

- **Verified annual facts:** Wisconsin’s official 2026 rate page states four rates from 3.50% through 7.65%; it publishes the 2026 rate schedule and a 2026 individual-forms hub. For single taxpayers, the public rate page identifies boundaries at $15,110, $51,950, and $332,720; MFJ boundaries are $20,150, $69,260, and $443,630.
- **Unresolved legal parameters:** 2026 Form 1 W-2 taxable-income bridge, standard deduction formula/phaseout, personal/dependent exemption treatment, and common credits including state EITC.
- **Official sources:** https://www.revenue.wi.gov/Pages/FAQS/pcs-taxrates.aspx ; https://www.revenue.wi.gov/Pages/Form/2026Individual.aspx ; https://www.revenue.wi.gov/TaxForms2026/2026-Form1-ES-Inst.pdf.

## Evidence and gap register

| Type | Meaning | States materially affected |
| --- | --- | --- |
| Final-annual-source legal gap | A current official annual return/instructions/rate schedule did not establish a required input. | AL, AR, CT, DE, DC, HI, LA, MD, MO, MT, NM, ND, OR, VT, WV |
| Normalization gap | A 2026 official packet exists, but tables/worksheets were not fully transformed into filing-status-specific immutable parameters in this execution. | ME, NE, OK, RI, VA, WI |
| Credit-scope gap | Core income tax may be derivable, but common household credits or phaseouts are not sufficiently established for final liability. | MN, NJ, NY, RI, UT, VA, WV, WI and others |
| Technical/raw-evidence gap | Official paths were moved, served older content, drafted content, or were unavailable in the current browser/index. | CT, DC, LA, MT, ND, OH, OR, VT, WV |

## Numerical benchmark policy for this research artifact

No implementation-ready numerical benchmark matrix is asserted by this document. The requested scenarios require a validated calculation engine, explicit ordinary credits, state-specific rounding, phaseouts, and source-normalized brackets. Producing full benchmark figures for a C jurisdiction would fabricate unsupported results; producing final-liability figures for B jurisdictions would conceal unresolved credits. The implementation phase must generate tax-before-credit and final-liability columns separately only after the detailed parameters are independently encoded and unit-tested.

## Consolidated Cline implementation prompt

> Active workspace: `C:\Temp\immifin-finance-calculator-v4`. Use `FIN-01-RESEARCH-MASTER-001-2026-11-28.md` as a non-authorizing research input only. First close every listed final-source, normalization, and credit-scope gap for the candidate jurisdiction; this artifact alone is insufficient for implementation. Do not modify V1, V2, V3, the frozen nationwide tax-engine workspace, existing supported state implementations, calculator UI, federal calculation logic, savings logic, or database. Preserve `IMMIFIN_WRITE_FREEZE=true`, `IMMIFIN_ENVIRONMENT=development`, and the 226-test finance baseline. Implement a state only where all ordinary W-2 taxable-income derivation, filing-status deduction/exemption, rate/bracket, rounding, surtax/recapture, and profile-material credit rules are independently established from retained official authority. For states with unresolved credits but complete core tax, return only an explicit `taxBeforeCredits` result and never a final liability. Keep local income taxes and employee payroll programs separate and unavailable unless independently modeled. Do not use withholding rules as annual liability, do not set unresolved credits to zero, and do not activate runtime behavior, bind evidence, write database records, commit, push, or deploy. Before any production path, preserve mandatory gates `FIN-01-LEGAL-001` and `FIN-01-ARCH-001`.

## Non-changes

- No calculation code, tests, UI, data model, database data, evidence authorization, reviewer approval, runtime activation, commit, push, or deployment changed.
- No source hashes, reviewer identities, or authorization records were invented.
- The frozen nationwide tax-engine workspace was not modified.