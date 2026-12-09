#!/usr/bin/env node
/**
 * FIN-01-TAX-018B.3B — Deterministic Technical Verification Bundle Generator.
 *
 * Generates a canonical, SHA-256-hashed Technical Verification Bundle JSON
 * bound to an already-committed ruleset, official evidence registry, and
 * calculation-engine Git commit (zero circular hashing dependencies).
 *
 * Usage:
 *   node scripts/finance/generate-technical-verification-bundle.mjs --input <spec.json> [--out <bundle.json>]
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

function sortCanonicalValue(value) {
  if (Array.isArray(value)) return value.map(sortCanonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortCanonicalValue(item)]),
    );
  }
  return value;
}

function parseArgs(argv) {
  const args = { input: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--input" && argv[i + 1]) {
      args.input = argv[++i];
    } else if (argv[i] === "--out" && argv[i + 1]) {
      args.out = argv[++i];
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    console.error("Usage: node scripts/finance/generate-technical-verification-bundle.mjs --input <spec.json> [--out <bundle.json>]");
    process.exit(1);
  }

  const raw = JSON.parse(readFileSync(args.input, "utf8"));
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.jurisdictions)) {
    console.error("Invalid bundle input specification.");
    process.exit(1);
  }

  const normalized = {
    ...raw,
    schemaVersion: "immifin.finance.technical-verification-bundle.v1",
    approvalMode: "TECHNICAL_FOUNDER_VERIFIED",
    jurisdictions: [...raw.jurisdictions].sort((a, b) =>
      String(a.jurisdiction).localeCompare(String(b.jurisdiction)),
    ),
  };

  const canonicalJson = JSON.stringify(sortCanonicalValue(normalized));
  const sha256 = createHash("sha256").update(canonicalJson, "utf8").digest("hex");

  if (args.out) {
    writeFileSync(args.out, `${JSON.stringify(sortCanonicalValue(normalized), null, 2)}\n`, "utf8");
  }

  console.log(JSON.stringify({ sha256, jurisdictionCount: normalized.jurisdictions.length, out: args.out }));
}

main();
