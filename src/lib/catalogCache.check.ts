// Self-check for the cached model catalog trimming.
// Run: npx tsx src/lib/catalogCache.check.ts
import assert from "node:assert/strict";
import type { HarnessModel } from "@infinite/shared";
import { trimCatalogForCache } from "./catalogCache.ts";

function model(providerID: string, index: number): HarnessModel {
  return {
    harnessId: "opencode",
    providerID,
    providerName: providerID,
    modelID: `m${index}`,
    label: `${providerID}/m${index}`,
  };
}

const catalog: HarnessModel[] = [
  ...Array.from({ length: 800 }, (_, i) => model("tokenrouter", i)),
  ...Array.from({ length: 30 }, (_, i) => model("memkernel", i)),
  ...Array.from({ length: 1422 }, (_, i) => model("9router", i)),
];

const trimmed = trimCatalogForCache(catalog, 500);

assert.equal(trimmed.length, 500, "trim must respect the limit");
assert.ok(
  trimmed.some((m) => m.providerID === "9router"),
  "providers that sort last must survive the trim",
);
assert.ok(
  trimmed.some((m) => m.providerID === "memkernel"),
  "small providers must survive the trim",
);
assert.ok(
  trimmed.some((m) => m.providerID === "tokenrouter"),
  "first provider must survive the trim",
);

const small = catalog.slice(0, 10);
assert.equal(trimCatalogForCache(small, 500), small, "untouched under the limit");
