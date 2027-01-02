import assert from "node:assert/strict";
import { normalizeCliModels } from "./models.js";

const codex = normalizeCliModels("codex", [
  { id: "slug", model: "gpt-6.3-astra", displayName: "GPT-6.3 Astra" },
  { model: "gpt-6.3-astra" },
  { model: "hidden-model", hidden: true },
]);
assert.deepEqual(codex.map((m) => m.modelID), ["default", "gpt-6.3-astra"]);
assert.equal(codex[1]?.label, "codex/gpt-6.3-astra");
assert.equal(codex[1]?.name, "GPT-6.3 Astra");

assert.deepEqual(normalizeCliModels("claude", [
  { value: "default", displayName: "Default (recommended)" },
  { value: "fable", displayName: "Fable" },
]).map((m) => m.modelID), ["default", "fable"]);

assert.deepEqual(normalizeCliModels("agy", [
  { id: "gemini-helium-low", name: "Gemini Helium (Low)" },
]).map((m) => m.modelID), ["default", "gemini-helium-low"]);

assert.deepEqual(normalizeCliModels("omp", [
  { provider: "freepi", id: "particle", selector: "freepi/particle", name: "Particle" },
]).map((m) => m.modelID), ["default", "freepi/particle"]);
