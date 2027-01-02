import { useEffect, useState } from "react";
import {
  HARNESS_CAPABILITIES,
  HARNESS_LABELS,
  HARNESS_PROTOCOLS,
  HARNESS_STATIC_MODELS,
  type HarnessId,
  type HarnessModel,
} from "@infinite/shared";
import { API_BASE } from "@/lib/api";

export function resolveStoredCliModel(
  harness: HarnessId,
  label: string | null | undefined,
  models = HARNESS_STATIC_MODELS[harness],
): HarnessModel | undefined {
  if (!label) return undefined;
  const model = models.find((item) =>
    item.label === label || item.modelID === label || item.name === label,
  );
  if (model || !HARNESS_CAPABILITIES[harness].liveModels || HARNESS_PROTOCOLS[harness] === "proxy") {
    return model;
  }
  const prefix = `${harness}/`;
  const modelID = label.startsWith(prefix) ? label.slice(prefix.length) : label;
  if (!/^[\w./:@-]+$/.test(modelID)) return undefined;
  return {
    harnessId: harness,
    modelID,
    label: prefix + modelID,
    providerID: harness,
    providerName: HARNESS_LABELS[harness],
  };
}

export function useHarnessModels(
  scopeId: string | null | undefined,
  harness: HarnessId,
  refresh = 0,
) {
  const enabled = !!scopeId && HARNESS_PROTOCOLS[harness] === "thread" && HARNESS_CAPABILITIES[harness].liveModels;
  const key = enabled ? `${scopeId}/${harness}` : null;
  const requestKey = key ? `${key}/${refresh}` : null;
  const [result, setResult] = useState<{
    key: string;
    requestKey: string;
    models?: HarnessModel[];
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (!key || !requestKey || !scopeId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `${API_BASE}/api/harness/${harness}/${encodeURIComponent(scopeId)}/models`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("Catalog request failed");
        const models: HarnessModel[] = await response.json();
        if (!controller.signal.aborted) setResult({ key, requestKey, models });
      } catch {
        if (!controller.signal.aborted) setResult((previous) => ({
          key,
          requestKey,
          models: previous?.key === key ? previous.models : undefined,
          error: previous?.key === key && previous.models
            ? "Could not refresh the model list. Showing the last loaded choices."
            : "Live model list is unavailable. Showing fallback choices.",
        }));
      }
    })();
    return () => controller.abort();
  }, [harness, key, requestKey, scopeId]);

  return {
    models: (result?.key === key ? result?.models : undefined) ?? HARNESS_STATIC_MODELS[harness],
    loading: !!requestKey && result?.requestKey !== requestKey,
    error: result?.requestKey === requestKey ? result?.error : undefined,
  };
}
