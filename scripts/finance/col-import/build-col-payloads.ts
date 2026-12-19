#!/usr/bin/env npx tsx
/**
 * FIN-CALC-03 — Deterministic Offline COL Dataset Builder (Phase 1).
 *
 * Reads downloaded official U.S. Federal Public Domain files from --data-dir
 * (default: C:\Temp\immifin-col-cache-2026), normalizes them via
 * `lib/finance/colImport/normalizers.ts`, and emits 4 deterministic JSON payloads:
 *   - bea_rpp.json  (BEA SARPP/MARPP/PARPP 2025 + OMB July 2023 County-to-CBSA)
 *   - hud_fmr.json  (HUD FY 2026 County FMR + Metro ZIP SAFMR + State Medians)
 *   - bls_ce.json   (BLS Consumer Expenditure Survey 2024 Size-of-Consumer-Unit)
 *   - dol_ndcp.json (DOL Women's Bureau NDCP 2018 County + State Medians, fail-closed)
 */
import fs from "node:fs";
import path from "node:path";
import {
  normalizeBeaRppPayload,
  normalizeBlsCePayload,
  normalizeDolNdcpPayload,
  normalizeHudFmrPayload,
} from "@/lib/finance/colImport/normalizers";

const STATE_FIPS_TO_AB: Record<string, string> = {
  "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA",
  "08": "CO", "09": "CT", "10": "DE", "11": "DC", "12": "FL",
  "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN",
  "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME",
  "24": "MD", "25": "MA", "26": "MI", "27": "MN", "28": "MS",
  "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH",
  "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND",
  "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI",
  "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT",
  "50": "VT", "51": "VA", "53": "WA", "54": "WV", "55": "WI",
  "56": "WY",
};
const VALID_STATES = new Set(Object.values(STATE_FIPS_TO_AB));

function parseArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function readSharedStrings(dir: string): string[] {
  const ssPath = path.join(dir, "xl/sharedStrings.xml");
  const ss: string[] = [];
  if (!fs.existsSync(ssPath)) return ss;
  const ssXml = fs.readFileSync(ssPath, "utf8");
  const siRe = /<si[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(ssXml)) !== null) {
    const texts: string[] = [];
    const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(m[1])) !== null) texts.push(tm[1]);
    ss.push(
      texts
        .join("")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"'),
    );
  }
  return ss;
}

function parseSheetRow(rowXml: string, ss: readonly string[]): Record<string, string> {
  const map: Record<string, string> = {};
  const cRe = /<c\s+([^>]*)>([\s\S]*?)<\/c>/g;
  let cm: RegExpExecArray | null;
  while ((cm = cRe.exec(rowXml)) !== null) {
    const attrs = cm[1];
    const body = cm[2];
    const refM = /r="([A-Z]+)\d+"/.exec(attrs);
    const tM = /t="([^"]+)"/.exec(attrs);
    const vM = /<v>([\s\S]*?)<\/v>/.exec(body) || /<t[^>]*>([\s\S]*?)<\/t>/.exec(body);
    let val = vM ? vM[1] : "";
    if (tM && tM[1] === "s" && val !== "") val = ss[Number(val)] ?? "";
    if (refM) map[refM[1]] = val;
  }
  return map;
}

function readXlsxRows(dir: string, sheetFile = "sheet1.xml"): Record<string, string>[] {
  const ss = readSharedStrings(dir);
  const xml = fs.readFileSync(path.join(dir, "xl/worksheets", sheetFile), "utf8");
  const rows: Record<string, string>[] = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(xml)) !== null) {
    const row = parseSheetRow(rm[1], ss);
    if (Object.keys(row).length > 0) rows.push(row);
  }
  return rows;
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// 1. BEA RPP (2025) + OMB July 2023 County-to-CBSA
function buildBeaRpp(cache: string) {
  const sarppRaw = fs.readFileSync(path.join(cache, "extracted_SARPP/SARPP_STATE_2008_2025.csv"), "utf8");
  const marppRaw = fs.readFileSync(path.join(cache, "extracted_MARPP/MARPP_MSA_2008_2025.csv"), "utf8");
  const parppRaw = fs.readFileSync(path.join(cache, "extracted_PARPP/PARPP_PORT_2008_2025.csv"), "utf8");

  type Acc = { geoType: "state" | "msa" | "state_nonmetro"; geoCode: string; geoName: string; lines: Record<string, number> };
  const byKey = new Map<string, Acc>();

  function ingestBeaCsv(csv: string, kind: "state" | "msa" | "state_nonmetro") {
    const lines = csv.split(/\r?\n/);
    const header = parseCsvLine(lines[0]).map((h) => h.trim());
    const idx2025 = header.indexOf("2025");
    if (idx2025 < 0) throw new Error(`Missing 2025 column in BEA ${kind} CSV`);

    for (const rawLine of lines.slice(1)) {
      if (!rawLine.trim()) continue;
      const cols = parseCsvLine(rawLine);
      const fips = (cols[0] ?? "").trim().replace(/^"|"$/g, "");
      const geoName = (cols[1] ?? "").trim();
      const lineCode = (cols[4] ?? "").trim();
      const valStr = (cols[idx2025] ?? "").trim();
      if (!["1", "2", "3", "4", "5"].includes(lineCode)) continue;
      const val = Number(valStr);
      if (!Number.isFinite(val)) continue;

      let geoCode = "";
      if (kind === "state") {
        if (!/^[0-9]{5}$/.test(fips) || !fips.endsWith("000") || fips === "00000") continue;
        const st = STATE_FIPS_TO_AB[fips.slice(0, 2)];
        if (!st) continue;
        geoCode = st;
      } else if (kind === "msa") {
        if (!/^[0-9]{5}$/.test(fips) || fips === "00000" || fips === "00999") continue;
        geoCode = fips;
      } else {
        if (!/^[0-9]{5}$/.test(fips) || !fips.endsWith("999") || fips === "00999") continue;
        const st = STATE_FIPS_TO_AB[fips.slice(0, 2)];
        if (!st) continue;
        geoCode = st;
      }

      const key = `${kind}:${geoCode}`;
      const existing = byKey.get(key) ?? { geoType: kind, geoCode, geoName, lines: {} };
      existing.lines[lineCode] = val;
      byKey.set(key, existing);
    }
  }

  ingestBeaCsv(sarppRaw, "state");
  ingestBeaCsv(marppRaw, "msa");
  ingestBeaCsv(parppRaw, "state_nonmetro");

  const rppInputs = [...byKey.values()]
    .filter((a) => a.lines["1"] && a.lines["2"] && a.lines["3"] && a.lines["4"] && a.lines["5"])
    .map((a) => ({
      geoType: a.geoType,
      geoCode: a.geoCode,
      geoName: a.geoName,
      allItems: a.lines["1"],
      goods: a.lines["2"],
      rents: a.lines["3"],
      utilities: a.lines["4"],
      otherServices: a.lines["5"],
    }));

  // OMB July 2023 County-to-CBSA delineation
  const ombRows = readXlsxRows(path.join(cache, "xlsx_omb_list1_2023"));
  const countyCbsaMap = new Map<
    string,
    { countyFips: string; stateAb: string; cbsaCode: string | null; cbsaTitle: string | null; isMetro: boolean }
  >();
  for (const row of ombRows) {
    const stFips = (row.J ?? "").trim().padStart(2, "0");
    const ctyFips = (row.K ?? "").trim().padStart(3, "0");
    const stateAb = STATE_FIPS_TO_AB[stFips];
    if (!stateAb || !/^[0-9]{3}$/.test(ctyFips)) continue;
    const countyFips = `${stFips}${ctyFips}`;
    const cbsaType = (row.E ?? "").trim();
    const isMetro = cbsaType === "Metropolitan Statistical Area";
    const cbsaCode = isMetro && /^[0-9]{5}$/.test((row.A ?? "").trim()) ? row.A.trim() : null;
    const cbsaTitle = isMetro ? (row.D ?? "").trim() || null : null;
    countyCbsaMap.set(countyFips, { countyFips, stateAb, cbsaCode, cbsaTitle, isMetro: Boolean(cbsaCode) });
  }

  return normalizeBeaRppPayload({
    versionLabel: "bea-rpp-2025-omb2023",
    vintageYear: 2025,
    effectiveStart: "2025-01-01",
    sourceSummary: "U.S. BEA Regional Price Parities 2025 (SARPP/MARPP/PARPP) + OMB July 2023 CBSA Delineation",
    rawSourceText: `${sarppRaw.length}:${marppRaw.length}:${parppRaw.length}:${ombRows.length}`,
    rppInputs,
    countyCbsaInputs: [...countyCbsaMap.values()],
  });
}

// 2. HUD FY 2026 FMR (County) + SAFMR (Metro ZIP)
function buildHudFmr(cache: string) {
  const fmrRows = readXlsxRows(path.join(cache, "xlsx_FY26_FMRs"));
  const countyGroups = new Map<string, { stateAb: string; br0: number[]; br1: number[]; br2: number[]; br3: number[]; br4: number[] }>();

  for (const row of fmrRows.slice(1)) {
    const stateAb = (row.A ?? "").trim().toUpperCase();
    if (!VALID_STATES.has(stateAb)) continue;
    const rawFips = (row.H ?? "").trim();
    const countyFips = rawFips.slice(0, 5);
    if (!/^[0-9]{5}$/.test(countyFips)) continue;
    const vals = [row.J, row.K, row.L, row.M, row.N].map((v) => Number(v));
    if (vals.some((v) => !Number.isFinite(v) || v <= 0)) continue;

    const grp = countyGroups.get(countyFips) ?? { stateAb, br0: [], br1: [], br2: [], br3: [], br4: [] };
    grp.br0.push(vals[0]);
    grp.br1.push(vals[1]);
    grp.br2.push(vals[2]);
    grp.br3.push(vals[3]);
    grp.br4.push(vals[4]);
    countyGroups.set(countyFips, grp);
  }

  const entries: Array<{
    scopeType: "county" | "zcta";
    geoCode: string;
    stateAb: string;
    br0Dollars: number;
    br1Dollars: number;
    br2Dollars: number;
    br3Dollars: number;
    br4Dollars: number;
  }> = [];

  for (const [countyFips, grp] of countyGroups.entries()) {
    entries.push({
      scopeType: "county",
      geoCode: countyFips,
      stateAb: grp.stateAb,
      br0Dollars: Math.round(median(grp.br0)),
      br1Dollars: Math.round(median(grp.br1)),
      br2Dollars: Math.round(median(grp.br2)),
      br3Dollars: Math.round(median(grp.br3)),
      br4Dollars: Math.round(median(grp.br4)),
    });
  }

  const safmrRows = readXlsxRows(path.join(cache, "xlsx_fy2026_safmrs"));
  const seenZips = new Set<string>();
  for (const row of safmrRows.slice(1)) {
    const zip = (row.A ?? "").trim().padStart(5, "0");
    if (!/^[0-9]{5}$/.test(zip) || seenZips.has(zip)) continue;
    const areaName = (row.C ?? "").trim();
    const stMatch = /,\s*([A-Z]{2})\b/.exec(areaName);
    const stateAb = stMatch ? stMatch[1] : "";
    if (!VALID_STATES.has(stateAb)) continue;
    const vals = [row.D, row.G, row.J, row.M, row.P].map((v) => Number(v));
    if (vals.some((v) => !Number.isFinite(v) || v <= 0)) continue;
    seenZips.add(zip);
    entries.push({
      scopeType: "zcta",
      geoCode: zip,
      stateAb,
      br0Dollars: Math.round(vals[0]),
      br1Dollars: Math.round(vals[1]),
      br2Dollars: Math.round(vals[2]),
      br3Dollars: Math.round(vals[3]),
      br4Dollars: Math.round(vals[4]),
    });
  }

  return normalizeHudFmrPayload({
    versionLabel: "hud-fmr-fy2026",
    vintageYear: 2026,
    effectiveStart: "2025-10-01",
    sourceSummary: "U.S. HUD FY 2026 Fair Market Rents (County FMR + Metro ZIP SAFMR)",
    rawSourceText: `fmr:${fmrRows.length}:safmr:${safmrRows.length}`,
    entries,
  });
}

// 3. BLS Consumer Expenditure Survey 2024 (Size of Consumer Unit)
function buildBlsCe(cache: string) {
  const rows = readXlsxRows(path.join(cache, "xlsx_cu-size-2024"));
  const meansByLabel = new Map<string, [number, number, number, number, number]>();
  let prevLabel = "";
  for (const row of rows) {
    const a = (row.A ?? "").trim();
    if (a === "Mean" && row.C && row.E && row.F && row.G && row.H) {
      const vals = [row.C, row.E, row.F, row.G, row.H].map((v) => Number(v));
      if (vals.every((v) => Number.isFinite(v)) && !meansByLabel.has(prevLabel)) {
        meansByLabel.set(prevLabel, vals as [number, number, number, number, number]);
      }
    } else if (a && a !== "SE" && a !== "RSE" && a !== "Share") {
      prevLabel = a;
    }
  }

  const req = (label: string) => {
    const v = meansByLabel.get(label);
    if (!v) throw new Error(`Missing BLS CE 2024 row: ${label}`);
    return v;
  };

  const foodHome = req("Food at home");
  const foodAway = req("Food away from home");
  const transportation = req("Transportation");
  const utilities = req("Utilities, fuels, and public services");
  const healthcare = req("Healthcare");

  // Strictly non-overlapping Other items (excludes Shelter, Property Taxes, Personal Services/Childcare,
  // Cash Contributions, Personal Insurance/Pensions, Personal Taxes).
  const otherLabels = [
    "Alcoholic beverages",
    "Other household expenses",
    "Housekeeping supplies",
    "Household furnishings and equipment",
    "Apparel and services",
    "Entertainment",
    "Personal care products and services",
    "Reading",
    "Education",
    "Tobacco products and smoking supplies",
    "Miscellaneous",
  ];
  const otherParts = otherLabels.map((l) => req(l));

  const baselines = ([1, 2, 3, 4, 5] as const).map((size, idx) => ({
    householdSize: size,
    foodHomeAnnualDollars: foodHome[idx],
    foodAwayAnnualDollars: foodAway[idx],
    transportationAnnualDollars: transportation[idx],
    utilitiesAnnualDollars: utilities[idx],
    healthcareAnnualDollars: healthcare[idx],
    otherNonTaxAnnualDollars: otherParts.reduce((sum, arr) => sum + arr[idx], 0),
  }));

  return normalizeBlsCePayload({
    versionLabel: "bls-ce-2024",
    vintageYear: 2024,
    effectiveStart: "2024-01-01",
    sourceSummary: "U.S. BLS Consumer Expenditure Survey 2024 — Size of Consumer Unit (Table cu-size-2024)",
    rawSourceText: JSON.stringify(baselines),
    baselines,
  });
}

// 4. DOL Women's Bureau NDCP (2018 latest available in official media XLSX, weekly -> monthly * 52/12)
async function buildDolNdcp(cache: string) {
  const dir = path.join(cache, "xlsx_nationaldatabaseofchildcareprices");
  const ss = readSharedStrings(dir);
  const counties: Array<{
    countyFips: string;
    stateAb: string;
    infantWeeklyDollars?: string | null;
    toddlerWeeklyDollars?: string | null;
    preschoolWeeklyDollars?: string | null;
    schoolAgeWeeklyDollars?: string | null;
  }> = [];

  await new Promise<void>((resolve, reject) => {
    const rs = fs.createReadStream(path.join(dir, "xl/worksheets/sheet1.xml"), {
      encoding: "utf8",
      highWaterMark: 256 * 1024,
    });
    let buf = "";
    rs.on("data", (chunk: string | Buffer) => {
      buf += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      let idx: number;
      while ((idx = buf.indexOf("</row>")) !== -1) {
        const rowXml = buf.slice(0, idx + 6);
        buf = buf.slice(idx + 6);
        if (!/<c r="E\d+"[^>]*><v>2018<\/v><\/c>/.test(rowXml)) continue;
        const row = parseSheetRow(rowXml, ss);
        const stateAb = (row.B ?? "").trim().toUpperCase();
        const fips = (row.D ?? "").trim().padStart(5, "0");
        if (!VALID_STATES.has(stateAb) || !/^[0-9]{5}$/.test(fips)) continue;
        counties.push({
          countyFips: fips,
          stateAb,
          infantWeeklyDollars: row.GV ?? null,
          toddlerWeeklyDollars: row.GX ?? null,
          preschoolWeeklyDollars: row.GZ ?? null,
          schoolAgeWeeklyDollars: row.DV ?? null,
        });
      }
    });
    rs.on("end", () => resolve());
    rs.on("error", reject);
  });

  return normalizeDolNdcpPayload({
    versionLabel: "dol-ndcp-2018",
    vintageYear: 2018,
    effectiveStart: "2018-01-01",
    sourceSummary: "U.S. DOL Women's Bureau National Database of Childcare Prices (NDCP 2018 vintage; weekly center median × 52/12)",
    rawSourceText: `ndcp-2018:${counties.length}`,
    counties,
  });
}

async function main() {
  const dataDir = parseArg("--data-dir", "C:\\Temp\\immifin-col-cache-2026");
  const outDir = path.join(dataDir, "normalized");
  fs.mkdirSync(outDir, { recursive: true });

  const bea = buildBeaRpp(dataDir);
  fs.writeFileSync(path.join(outDir, "bea_rpp.json"), JSON.stringify(bea));
  console.log("BUILT bea_rpp.json:", bea.validationReport, "sha:", bea.canonicalSha256.slice(0, 16));

  const hud = buildHudFmr(dataDir);
  fs.writeFileSync(path.join(outDir, "hud_fmr.json"), JSON.stringify(hud));
  console.log("BUILT hud_fmr.json:", hud.validationReport, "sha:", hud.canonicalSha256.slice(0, 16));

  const bls = buildBlsCe(dataDir);
  fs.writeFileSync(path.join(outDir, "bls_ce.json"), JSON.stringify(bls));
  console.log("BUILT bls_ce.json:", bls.validationReport, "sha:", bls.canonicalSha256.slice(0, 16));

  const ndcp = await buildDolNdcp(dataDir);
  fs.writeFileSync(path.join(outDir, "dol_ndcp.json"), JSON.stringify(ndcp));
  console.log("BUILT dol_ndcp.json:", ndcp.validationReport, "sha:", ndcp.canonicalSha256.slice(0, 16));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
