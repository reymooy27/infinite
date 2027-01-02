import { getHarness } from "../harness-registry.js";
import { execHarness, type ExecHandle } from "./exec.js";

const MODEL_ARGS = {
  codex: ["app-server"],
  claude: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
  agy: ["models"],
  omp: ["models", "ls", "--json"],
};

type CatalogHarness = keyof typeof MODEL_ARGS;

interface HarnessModel {
  harnessId: CatalogHarness;
  modelID: string;
  label: string;
  name: string;
  providerID: string;
  providerName: string;
  isDefault?: boolean;
  context?: number;
}

export function hasCliModelCatalog(id: string): id is CatalogHarness {
  return Object.hasOwn(MODEL_ARGS, id);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function parse(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function normalizeCliModels(harnessId: CatalogHarness, rows: unknown[]): HarnessModel[] {
  const harnessName = getHarness(harnessId)?.label ?? harnessId;
  const defaultModel: HarnessModel = {
    harnessId,
    modelID: "default",
    label: `${harnessId}/default`,
    name: "Default",
    providerID: harnessId,
    providerName: harnessName,
    isDefault: true,
  };
  const models = new Map<string, HarnessModel>([["default", defaultModel]]);
  for (const raw of rows) {
    const row = record(raw);
    if (row.hidden === true) continue;
    const provider = harnessId === "omp" ? text(row.provider) : undefined;
    const id = text(row.id);
    const modelID = harnessId === "codex" ? text(row.model) ?? id
      : harnessId === "claude" ? text(row.value)
      : harnessId === "omp" ? text(row.selector) ?? (provider && id ? `${provider}/${id}` : undefined)
      : id;
    if (!modelID || models.has(modelID)) continue;
    models.set(modelID, {
      harnessId,
      modelID,
      label: `${harnessId}/${modelID}`,
      name: text(row.displayName) ?? text(row.name) ?? modelID,
      providerID: provider ?? harnessId,
      providerName: provider ?? harnessName,
      context: typeof row.contextWindow === "number" ? row.contextWindow : undefined,
    });
  }
  return [...models.values()];
}

export async function discoverCliModels(
  harnessId: CatalogHarness,
  directory: string,
): Promise<HarnessModel[]> {
  const interactive = harnessId === "codex" || harnessId === "claude";
  const rows: unknown[] = [];
  const lines: string[] = [];
  let handle: ExecHandle | undefined;
  let requestId = 1;
  let complete = false;
  const cursors = new Set<string>();

  const finish = (ok: boolean) => {
    complete = ok;
    handle?.close();
  };

  const modelRequest = (cursor?: string) => ({
    id: requestId,
    method: "model/list",
    params: { includeHidden: false, limit: 100, ...(cursor ? { cursor } : {}) },
  });

  const { exitCode } = await execHarness({
    bin: harnessId,
    args: MODEL_ARGS[harnessId],
    directory,
    signal: AbortSignal.timeout(15_000),
    interactive,
    onStart: (input) => {
      handle = input;
      const request = harnessId === "codex"
        ? { id: 0, method: "initialize", params: { clientInfo: { name: "infinite", version: "1.0.0" } } }
        : { type: "control_request", request_id: "models", request: { subtype: "initialize" } };
      input.write(JSON.stringify(request) + "\n");
    },
    onLine: (line) => {
      if (!interactive) {
        lines.push(line);
        return;
      }
      const message = record(parse(line));
      if (harnessId === "claude") {
        const response = record(message.response);
        if (message.type !== "control_response" || response.request_id !== "models") return;
        const data = record(response.response).models;
        if (response.subtype === "success" && Array.isArray(data)) rows.push(...data);
        finish(response.subtype === "success" && Array.isArray(data));
        return;
      }

      if (message.id === 0) {
        if (message.error) finish(false);
        else handle?.write(JSON.stringify({ method: "initialized" }) + "\n" +
          JSON.stringify(modelRequest()) + "\n");
        return;
      }
      if (message.id !== requestId) return;
      const result = record(message.result);
      if (!Array.isArray(result.data)) return finish(false);
      rows.push(...result.data);
      const cursor = text(result.nextCursor);
      if (!cursor) return finish(true);
      if (cursors.has(cursor) || cursors.size >= 100) return finish(false);
      cursors.add(cursor);
      requestId++;
      handle?.write(JSON.stringify(modelRequest(cursor)) + "\n");
    },
  });

  if (interactive) {
    if (!complete) throw new Error("Model catalog unavailable");
  } else {
    if (exitCode !== 0) throw new Error("Model catalog unavailable");
    if (harnessId === "agy") {
      for (const line of lines) {
        const [id, name] = line.split("\t");
        if (id && name) rows.push({ id, name });
      }
    } else {
      const response = parse(lines.join("\n"));
      const data = Array.isArray(response) ? response : record(response).models;
      if (Array.isArray(data)) rows.push(...data);
    }
  }
  const models = normalizeCliModels(harnessId, rows);
  if (models.length <= 1 && !(harnessId === "claude" && rows.length > 0)) {
    throw new Error("No models reported by CLI");
  }
  return models;
}
