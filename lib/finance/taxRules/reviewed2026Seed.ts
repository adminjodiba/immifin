import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import rulesetPacket from "./packets/us-w2-income-payroll-2026.json";
import { hashCanonicalTaxRuleset } from "./canonical";
import type { CanonicalTaxRuleset } from "./types";
import { validateCanonicalTaxRuleset } from "./validate";

function approved2026Packet(): CanonicalTaxRuleset {
  const validation = validateCanonicalTaxRuleset(rulesetPacket);
  if (!validation.ok) throw new Error(`The bundled 2026 tax rules packet is invalid: ${validation.errors.map((error) => `${error.path}: ${error.message}`).join(" ")}`);
  return validation.value;
}

export function reviewed2026TaxRulesetImport(): Readonly<{
  ruleset: CanonicalTaxRuleset;
  canonicalSha256: string;
  sourceSha256: string;
  sourceFilename: string;
  validationReport: { structuralValidation: "passed"; sourceVerification: "incomplete" };
}> {
  const ruleset = approved2026Packet();
  const canonicalSha256 = hashCanonicalTaxRuleset(ruleset);
  const sourceFilename = "lib/finance/taxRules/packets/us-w2-income-payroll-2026.json";
  const packetBytes = readFileSync(
    join(process.cwd(), "lib", "finance", "taxRules", "packets", "us-w2-income-payroll-2026.json"),
  );
  return {
    ruleset,
    canonicalSha256,
    sourceSha256: createHash("sha256").update(packetBytes).digest("hex"),
    sourceFilename,
    validationReport: { structuralValidation: "passed", sourceVerification: "incomplete" },
  };
}