import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
const disclosureSectionSource = readFileSync(
  join(root, "components", "finance", "FinanceDisclosuresSection.tsx"),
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
const financeLayoutSource = readFileSync(
  join(root, "app", "finance", "layout.tsx"),
  "utf8",
);
const middlewareSource = readFileSync(join(root, "middleware.ts"), "utf8");

describe("IMMIFIN-LEGAL-002 — Relocated Passive Finance Disclosures, Retired Modal Gate & Preserved Migration 030", () => {
  it("preserves append-only, RLS-protected migration 030 restricted to service_role intact", () => {
    assert.match(migration030, /create table public\.finance_legal_acceptances/);
    assert.match(migration030, /unique \(profile_id, disclaimer_version, content_sha256\)/);
    assert.match(migration030, /content_sha256 ~ '\^\[0-9a-f\]\{64\}\$'/);
    assert.match(migration030, /prevent_finance_legal_acceptance_mutation/);
    assert.match(migration030, /FINANCE_LEGAL_ACCEPTANCE_IMMUTABLE/);
    assert.match(migration030, /alter table public\.finance_legal_acceptances enable row level security;/);
    assert.match(migration030, /revoke all on table public\.finance_legal_acceptances from public, anon, authenticated;/);
    assert.match(migration030, /grant execute on function public\.record_finance_legal_acceptance\(uuid, text, text, text, text\) to service_role;/);
  });

  it("retains Finance mutating RPCs in write-freeze guard", () => {
    assert.equal(isMutatingSupabaseRpc("record_finance_legal_acceptance"), true);
    assert.equal(isMutatingSupabaseRpc("create_calculator_saved_scenario"), true);
  });

  it("retires POST /api/finance/legal/disclaimer with HTTP 410 while keeping Clerk requireUser and read-only historical GET", () => {
    assert.match(routeSource, /await requireUser\(\)/);
    assert.match(routeSource, /FINANCE_DISCLAIMER_GATE_RETIRED/);
    assert.match(routeSource, /status:\s*410/);
    assert.match(routeSource, /isWriteFreezeEnabled\(\)/);
    assert.match(routeSource, /createWriteFreezeResponse\(\)/);
    assert.equal(middlewareSource.includes("finance_legal_acceptances"), false, "middleware.ts must remain lightweight Clerk-only without Supabase lookups");
  });

  it("removes FinanceDisclaimerGate modal from all three Finance routes and renders permanent passive FinanceDisclosuresSection at the bottom of /finance", () => {
    assert.equal(
      existsSync(join(root, "components", "finance", "FinanceDisclaimerGate.tsx")),
      false,
      "obsolete FinanceDisclaimerGate modal component must be removed",
    );
    assert.equal(
      existsSync(join(root, "components", "finance", "FinanceDisclaimerGate.module.css")),
      false,
      "obsolete FinanceDisclaimerGate stylesheet must be removed",
    );
    assert.equal(publicPageSource.includes("FinanceDisclaimerGate"), false);
    assert.equal(financeOverviewPageSource.includes("FinanceDisclaimerGate"), false);
    assert.equal(financeCalcPageSource.includes("FinanceDisclaimerGate"), false);

    assert.match(financeOverviewPageSource, /<FinanceDisclosuresSection \/>/);
    assert.ok(
      financeOverviewPageSource.indexOf("<FinanceDisclosuresSection />") >
        financeOverviewPageSource.indexOf("<FinanceOverviewBody />"),
      "FinanceDisclosuresSection must appear at the bottom of /finance above the common footer",
    );
    assert.match(financeLayoutSource, /requireUniversalDisclaimerForPage\("\/finance"\)/);

    assert.match(disclosureSectionSource, /FINANCE_PASSIVE_DISCLOSURES/);
    assert.equal(disclosureSectionSource.includes('"use client"'), false, "FinanceDisclosuresSection must remain a Server Component");
    assert.match(disclosureSectionSource, /<TermsOfUseModalTrigger/);
    assert.equal(disclosureSectionSource.includes('type="checkbox"'), false);
    assert.equal(disclosureSectionSource.includes("createPortal"), false);

    const modalTriggerSource = readFileSync(
      join(root, "components", "legal", "TermsOfUseModalTrigger.tsx"),
      "utf8",
    );
    const modalSource = readFileSync(
      join(root, "components", "legal", "TermsOfUseModal.tsx"),
      "utf8",
    );
    assert.match(modalTriggerSource, /"use client"/);
    assert.match(modalTriggerSource, /<TermsOfUseModal/);
    assert.match(modalSource, /preventScroll:\s*true/);
  });
});
