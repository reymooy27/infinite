import { HARNESS_PROTOCOLS, type HarnessId, type HarnessModel } from "@infinite/shared";

export type OcModel = HarnessModel;

interface ProviderModel {
  name?: string;
  status?: string;
  limit?: { context?: number };
  capabilities?: { toolcall?: boolean };
  variants?: Record<string, unknown>;
}

interface ProviderEntry {
  id: string;
  name?: string;
  models?: Record<string, ProviderModel>;
}

export interface ProviderCatalog {
  all?: ProviderEntry[];
  connected?: string[];
  default?: Record<string, string>;
}

export function shouldLoadOpenCodeCatalog(
  activeIsProxy: boolean,
  running: boolean,
  pickerOpen: boolean,
  pickerHarness: HarnessId,
): boolean {
  return (activeIsProxy && running) || (pickerOpen && HARNESS_PROTOCOLS[pickerHarness] === "proxy");
}

export function buildModelCatalog(catalog: ProviderCatalog): OcModel[] {
  const connected = new Set(catalog.connected ?? []);
  const defaults = catalog.default ?? {};
  const models: OcModel[] = [];

  for (const provider of catalog.all ?? []) {
    if (!connected.has(provider.id)) continue;
    const providerName = provider.name || provider.id;

    for (const [modelID, model] of Object.entries(provider.models ?? {})) {
      if (model?.status === "deprecated") continue;

      const base: OcModel = {
        harnessId: "opencode",
        providerID: provider.id,
        providerName,
        modelID,
        label: `${provider.id}/${modelID}`,
        name: model?.name,
        isDefault: defaults[provider.id] === modelID,
        context: model?.limit?.context,
        toolcall: model?.capabilities?.toolcall,
        variants: Object.keys(model?.variants ?? {}),
      };
      models.push(base);
    }
  }

  return models;
}
