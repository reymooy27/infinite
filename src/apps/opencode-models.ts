export interface OcModel {
  providerID: string;
  providerName: string;
  modelID: string;
  label: string;
  name?: string;
  isDefault?: boolean;
  context?: number;
  toolcall?: boolean;
  variants?: string[];
}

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