import type { HarnessModel } from "@infinite/shared";

// Bounded, provider-fair slice of the model catalog persisted for the picker
// while opencode serve is stopped. A blind `slice(0, limit)` drops every model
// of whichever provider sorts last (e.g. 9router with 1400+ models), so instead
// round-robin across providers: every provider keeps at least one entry and the
// remaining budget is shared evenly.
export function trimCatalogForCache(
  models: HarnessModel[],
  limit = 500,
): HarnessModel[] {
  if (models.length <= limit) return models;
  const byProvider = new Map<string, HarnessModel[]>();
  for (const model of models) {
    const list = byProvider.get(model.providerID);
    if (list) list.push(model);
    else byProvider.set(model.providerID, [model]);
  }
  const providers = [...byProvider.values()];
  const out: HarnessModel[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const list of providers) {
      if (round >= list.length) continue;
      if (out.length >= limit) break;
      out.push(list[round]);
      added = true;
    }
    if (!added) break;
  }
  return out;
}
