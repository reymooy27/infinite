import assert from "node:assert/strict";
import { test } from "node:test";
import { buildModelCatalog } from "./opencode-models.ts";

test("expands model variants and keeps the base model", () => {
  const models = buildModelCatalog({
    connected: ["provider"],
    default: { provider: "model" },
    all: [
      {
        id: "provider",
        name: "Provider",
        models: {
          model: {
            name: "Model",
            limit: { context: 128000 },
            capabilities: { toolcall: true },
            variants: {
              low: { reasoningEffort: "low" },
              high: { reasoningEffort: "high" },
            },
          },
        },
      },
    ],
  });

  assert.deepEqual(
    models.map((model) => ({
      harnessId: model.harnessId,
      label: model.label,
      variants: model.variants,
      isDefault: model.isDefault,
    })),
    [
      {
        harnessId: "opencode",
        label: "provider/model",
        variants: ["low", "high"],
        isDefault: true,
      },
    ],
  );
  assert.equal(models[0]?.context, 128000);
  assert.equal(models[0]?.toolcall, true);
});

test("skips disconnected providers and deprecated models", () => {
  assert.deepEqual(
    buildModelCatalog({
      connected: ["connected"],
      all: [
        {
          id: "offline",
          models: { model: { name: "Offline" } },
        },
        {
          id: "connected",
          models: {
            old: { status: "deprecated" },
            current: { name: "Current" },
          },
        },
      ],
    }).map((model) => model.label),
    ["connected/current"],
  );
});