import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isMutatingSupabaseRpc } from "@/lib/platform/writeFreeze";

const root = process.cwd();
const migration030 = readFileSync(
  join(root, "supabase", "migrations", "20261130100000_030_finance_legal_acceptances.sql"),
  "utf8",
);
const routeSource = readFileSync(
  join(root, "app", "api", "finance", "legal", "disclaimer", "route.ts"),
  "utf8",
);
const gateComponentSource = readFileSync(
  join(root, "components", "finance", "FinanceDisclaimerGate.tsx"),
  "utf8",
);
const gateCssSource = readFileSync(
  join(root, "components", "finance", "FinanceDisclaimerGate.module.css"),
  "utf8",
);
const publicPageSource = readFileSync(
  join(root, "app", "calculators", "take-home-pay-savings", "page.tsx"),
  "utf8",
);
const financeOverviewPageSource = readFileSync(
  join(root, "app", "finance", "page.tsx"),
  "utf8",
);
const financeCalcPageSource = readFileSync(
  join(root, "app", "finance", "take-home-pay-savings", "page.tsx"),
  "utf8",
);
const middlewareSource = readFileSync(join(root, "middleware.ts"), "utf8");

describe("FIN-01-LEGAL-001 — Disclaimer UI, API, Write-Freeze, and Migration 030 Contract", () => {
  it("prepares append-only, RLS-protected migration 030 restricted to service_role", () => {
    assert.match(migration030, /create table public\.finance_legal_acceptances/);
    assert.match(migration030, /unique \(profile_id, disclaimer_version, content_sha256\)/);
    assert.match(migration030, /content_sha256 ~ '\^\[0-9a-f\]\{64\}\$'/);
    assert.match(migration030, /prevent_finance_legal_acceptance_mutation/);
    assert.match(migration030, /FINANCE_LEGAL_ACCEPTANCE_IMMUTABLE/);
    assert.match(migration030, /alter table public\.finance_legal_acceptances enable row level security;/);
    assert.match(migration030, /revoke all on table public\.finance_legal_acceptances from public, anon, authenticated;/);
    assert.match(migration030, /grant execute on function public\.record_finance_legal_acceptance\(uuid, text, text, text, text\) to service_role;/);
  });

  it("registers Finance mutating RPCs in write-freeze guard", () => {
    assert.equal(isMutatingSupabaseRpc("record_finance_legal_acceptance"), true);
    assert.equal(isMutatingSupabaseRpc("create_calculator_saved_scenario"), true);
  });

  it("protects /api/finance/legal/disclaimer with Clerk requireUser, inactive-draft guard, write-freeze guard, and version/SHA-256 validation", () => {
    assert.match(routeSource, /await requireUser\(\)/);
    assert.match(routeSource, /if \(!isFinanceDisclaimerActive\(\)\)/);
    assert.match(routeSource, /FINANCE_DISCLAIMER_NOT_ACTIVE/);
    assert.match(routeSource, /isWriteFreezeEnabled\(\)/);
    assert.match(routeSource, /createWriteFreezeResponse\(\)/);
    assert.match(routeSource, /record\.version !== FINANCE_DISCLAIMER_VERSION/);
    assert.match(routeSource, /record\.contentSha256 !== FINANCE_DISCLAIMER_CANONICAL_SHA256/);
    assert.equal(middlewareSource.includes("finance_legal_acceptances"), false, "middleware.ts must remain lightweight Clerk-only without Supabase lookups");
  });

  it("mounts FinanceDisclaimerGate across all public and authenticated Finance entry points (direct routes and Favorites), portals above header, and preserves SSR SEO", () => {
    assert.match(gateComponentSource, /const disclaimerActive = isFinanceDisclaimerActive\(\);/);
    assert.match(gateComponentSource, /if \(!disclaimerActive\) return;/);
    assert.match(gateComponentSource, /const isOpen = disclaimerActive && gateState\?\.status === "REQUIRED";/);
    assert.match(gateComponentSource, /createPortal\(/);
    assert.match(gateComponentSource, /document\.body\.style\.overflow = "hidden"/);
    assert.match(gateComponentSource, /if \(!isOpen \|\| typeof document === "undefined"\) return null;/);
    assert.match(gateCssSource, /position:\s*fixed;[\s\S]*z-index:\s*1000;/);
    // Every Finance page route mounts the gate directly, ensuring direct URL entry,
    // navigation menus, and Favorites links all enforce disclaimer acceptance.
    assert.match(publicPageSource, /<FinanceDisclaimerGate surface="public_calculator" \/>/);
    assert.match(financeOverviewPageSource, /<FinanceDisclaimerGate surface="authenticated_finance" \/>/);
    assert.match(financeCalcPageSource, /<FinanceDisclaimerGate surface="authenticated_finance" \/>/);
  });
});
