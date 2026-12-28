// OpenCode v2 HTTP API -> legacy Infinite v1 client contract.
//
// The browser/mobile clients speak the old opencode v1 shape (bare arrays,
// `{ info, parts }` message entries, legacy SSE frames). OpenCode v2 moved to
// `/api/*`, Basic auth, envelopes and a different message/event model. All pure
// translation lives here so routes and history stay thin and testable.

type Json = Record<string, unknown>;

export interface V2ModelRef {
  id: string;
  providerID: string;
  variant?: string;
}

export interface V2FileAttachmentInput {
  uri: string;
  source?: { type: "inline" } | { type: "uri"; uri: string };
  name?: string;
}

export interface V2PromptInput {
  text: string;
  files?: V2FileAttachmentInput[];
}

export interface V2CommandInput {
  name: string;
  text: string;
}

export interface V1Event {
  type: string;
  properties: Record<string, unknown>;
}

export interface V2StreamState {
  toolInputText: Map<string, string>;
  tools: Map<string, { name: string; input: unknown; start: number }>;
}

export interface V1QuestionField {
  question: string;
  header?: string;
  options: Array<{ label: string; description?: string }>;
  multiple?: boolean;
  custom?: boolean;
}

export interface V1Question {
  id: string;
  sessionID: string;
  questions: V1QuestionField[];
}

export type FormValue = string | number | boolean | string[];

function asObj(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function asArr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asStr(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNum(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function basicAuthHeader(password: string): string {
  return `Basic ${Buffer.from(`opencode:${password}`, "utf8").toString("base64")}`;
}

export function normalizeModelRef(raw: unknown): V2ModelRef | undefined {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  const obj = asObj(value);
  const id = asStr(obj.id) ?? asStr(obj.modelID);
  const providerID = asStr(obj.providerID);
  if (!id || !providerID) return undefined;
  const variant = asStr(obj.variant);
  return { id, providerID, ...(variant ? { variant } : {}) };
}

export function parseModelLabel(label: unknown): V2ModelRef | undefined {
  if (typeof label !== "string") return undefined;
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  const hash = trimmed.indexOf("#");
  const path = hash === -1 ? trimmed : trimmed.slice(0, hash);
  const variant = hash === -1 ? undefined : trimmed.slice(hash + 1).trim() || undefined;
  const slash = path.indexOf("/");
  if (slash <= 0 || slash === path.length - 1) return undefined;
  return {
    id: path.slice(slash + 1),
    providerID: path.slice(0, slash),
    ...(variant ? { variant } : {}),
  };
}

function modelRefFromBody(raw: unknown, variant?: unknown): V2ModelRef | undefined {
  let ref: V2ModelRef | undefined;
  if (typeof raw === "string") {
    ref = parseModelLabel(raw);
  } else {
    const obj = asObj(raw);
    const id = asStr(obj.modelID) ?? asStr(obj.id);
    const providerID = asStr(obj.providerID);
    if (id && providerID) {
      const v = asStr(obj.variant);
      ref = { id, providerID, ...(v ? { variant: v } : {}) };
    }
  }
  if (!ref) return undefined;
  const v = asStr(variant);
  if (v) return { ...ref, variant: v };
  return ref;
}

export function toV1Session(raw: unknown): Record<string, unknown> {
  const session = asObj(raw);
  const out: Record<string, unknown> = { ...session };
  // v2 moved the working directory to `location.directory`; v1 callers read
  // the top-level `directory` field.
  if (typeof out.directory !== "string") {
    const directory = asStr(asObj(session.location).directory);
    if (directory) out.directory = directory;
  }
  const model = normalizeModelRef(session.model);
  if (model) out.model = model;
  else delete out.model;
  return out;
}

export function toV1StatusMap(raw: unknown): Record<string, { type: string }> {
  const obj = asObj(raw);
  const inner = obj.data && typeof obj.data === "object" && !Array.isArray(obj.data) ? asObj(obj.data) : obj;
  const out: Record<string, { type: string }> = {};
  for (const id of Object.keys(inner)) out[id] = { type: "busy" };
  return out;
}

function variantMap(raw: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(raw)) {
    const out: Record<string, unknown> = {};
    for (const item of raw) {
      const v = asObj(item);
      const id = asStr(v.id);
      if (id) out[id] = v.settings ?? {};
    }
    return out;
  }
  if (raw && typeof raw === "object") return asObj(raw);
  return undefined;
}

export interface V1ProviderCatalog {
  all: Array<{ id: string; name?: string; models: Record<string, Record<string, unknown>> }>;
  connected: string[];
  default: Record<string, string>;
}

export function toV1ProviderCatalog(
  modelsRaw: unknown[],
  providersRaw: unknown[],
  defaultRaw?: unknown,
): V1ProviderCatalog {
  const providerNames = new Map<string, string | undefined>();
  const providerOrder: string[] = [];
  for (const raw of providersRaw) {
    const provider = asObj(raw);
    const id = asStr(provider.id);
    if (!id) continue;
    providerNames.set(id, asStr(provider.name));
    providerOrder.push(id);
  }

  const byProvider = new Map<string, Record<string, Record<string, unknown>>>();
  for (const raw of modelsRaw) {
    const model = asObj(raw);
    if (model.enabled === false) continue;
    const providerID = asStr(model.providerID);
    if (!providerID) continue;
    const modelID = asStr(model.modelID) ?? asStr(model.id);
    if (!modelID) continue;
    const entry: Record<string, unknown> = {};
    const name = asStr(model.name);
    if (name) entry.name = name;
    const status = asStr(model.status);
    if (status) entry.status = status;
    const limit = asObj(model.limit);
    const context = asNum(limit.context);
    if (context !== undefined) entry.limit = { context };
    const caps = asObj(model.capabilities);
    if (caps.tools !== undefined) entry.capabilities = { toolcall: Boolean(caps.tools) };
    const variants = variantMap(model.variants);
    if (variants && Object.keys(variants).length > 0) entry.variants = variants;
    let models = byProvider.get(providerID);
    if (!models) {
      models = {};
      byProvider.set(providerID, models);
    }
    models[modelID] = entry;
    if (!providerNames.has(providerID)) providerNames.set(providerID, undefined);
  }

  const ids = [
    ...providerOrder,
    ...[...byProvider.keys()].filter((id) => !providerOrder.includes(id)),
  ];
  const all: V1ProviderCatalog["all"] = [];
  for (const id of ids) {
    const models = byProvider.get(id);
    if (!models || Object.keys(models).length === 0) continue;
    const name = providerNames.get(id);
    all.push({ id, ...(name ? { name } : {}), models });
  }

  const connected = all.map((provider) => provider.id);
  const defaultModel = asObj(defaultRaw);
  const defID = asStr(defaultModel.modelID) ?? asStr(defaultModel.id);
  const defProvider = asStr(defaultModel.providerID);
  const defaultMap: Record<string, string> = {};
  if (defID && defProvider) defaultMap[defProvider] = defID;
  return { all, connected, default: defaultMap };
}

export function toV1Config(defaultRaw: unknown): { model?: string } {
  const model = asObj(defaultRaw);
  const id = asStr(model.modelID) ?? asStr(model.id);
  const providerID = asStr(model.providerID);
  if (!id || !providerID) return {};
  return { model: `${providerID}/${id}` };
}

export function toV1Commands(data: unknown): Array<{ name: string; description?: string }> {
  const out: Array<{ name: string; description?: string }> = [];
  for (const raw of asArr(data)) {
    const cmd = asObj(raw);
    const name = asStr(cmd.name);
    if (!name) continue;
    const description = asStr(cmd.description);
    out.push({ name, ...(description ? { description } : {}) });
  }
  return out;
}

export function toV1FilePaths(data: unknown, limit = 80): string[] {
  const out: string[] = [];
  for (const raw of asArr(data)) {
    const item = asObj(raw);
    const path = asStr(item.path);
    const type = asStr(item.type);
    if (!path) continue;
    if (type && type !== "file") continue;
    out.push(path);
    if (limit > 0 && out.length >= limit) break;
  }
  return out;
}

export function mapStructuredError(
  raw: unknown,
): { name?: string; message?: string; data?: { message?: string } } | undefined {
  if (!raw) return undefined;
  if (typeof raw === "string") {
    return { name: "Error", message: raw, data: { message: raw } };
  }
  const err = asObj(raw);
  const message = asStr(err.message) ?? asStr(err.type) ?? asStr(err.name);
  if (!message) return undefined;
  const name = asStr(err.type) ?? asStr(err.name) ?? "Error";
  return {
    ...err,
    name,
    message,
    data: { ...asObj(err.data), message },
  };
}

function toV1Tokens(raw: unknown): Record<string, unknown> | undefined {
  const t = asObj(raw);
  const input = asNum(t.input);
  const output = asNum(t.output);
  const reasoning = asNum(t.reasoning);
  const cacheRaw = asObj(t.cache);
  const read = asNum(cacheRaw.read);
  const write = asNum(cacheRaw.write);
  if (
    input === undefined &&
    output === undefined &&
    reasoning === undefined &&
    read === undefined &&
    write === undefined
  ) {
    return undefined;
  }
  const total =
    (input ?? 0) + (output ?? 0) + (reasoning ?? 0) + (read ?? 0) + (write ?? 0);
  return {
    total,
    ...(input !== undefined ? { input } : {}),
    ...(output !== undefined ? { output } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(read !== undefined || write !== undefined
      ? { cache: { ...(read !== undefined ? { read } : {}), ...(write !== undefined ? { write } : {}) } }
      : {}),
  };
}

function toolContentText(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined;
  const texts: string[] = [];
  for (const raw of content) {
    const item = asObj(raw);
    if (item.type === "text" && typeof item.text === "string") texts.push(item.text);
  }
  return texts.length > 0 ? texts.join("") : undefined;
}

function toolErrorText(raw: unknown): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === "string") return raw;
  const err = asObj(raw);
  return asStr(err.message) ?? asStr(err.type) ?? JSON.stringify(raw);
}

function extractDiff(metadata: unknown): string | undefined {
  const meta = asObj(metadata);
  if (typeof meta.diff === "string" && meta.diff) return meta.diff;
  if (typeof meta.patch === "string" && meta.patch) return meta.patch;
  const filediff = asObj(meta.filediff);
  if (typeof filediff.patch === "string" && filediff.patch) return filediff.patch;
  if (Array.isArray(meta.files)) {
    const patches = meta.files
      .map((raw) => {
        const file = asObj(raw);
        return asStr(file.patch) ?? asStr(file.diff);
      })
      .filter((patch): patch is string => Boolean(patch));
    if (patches.length > 0) return patches.join("\n");
  }
  return undefined;
}

function partId(messageID: string, kind: string, ordinal: number): string {
  return `${messageID}:${kind}:${ordinal}`;
}

function baseToolPart(input: {
  id: string;
  name: string;
  messageID?: string;
  status: "pending" | "running" | "completed" | "error";
  inputValue: unknown;
  output?: string;
  error?: string;
  title?: string;
  start?: number;
  end?: number;
  metadata?: unknown;
}): Record<string, unknown> {
  const state: Record<string, unknown> = {
    status: input.status,
    input: input.inputValue ?? {},
  };
  if (input.output !== undefined) state.output = input.output;
  if (input.error !== undefined) state.error = input.error;
  if (input.title !== undefined) state.title = input.title;
  if (input.start !== undefined || input.end !== undefined) {
    state.time = {
      ...(input.start !== undefined ? { start: input.start } : {}),
      ...(input.end !== undefined ? { end: input.end } : {}),
    };
  }
  const diff = extractDiff(input.metadata);
  if (diff) state.metadata = { diff };
  return {
    id: input.id,
    messageID: input.messageID,
    type: "tool",
    toolUseId: input.id,
    tool: input.name,
    state,
  };
}

function toolContentToV1Part(raw: unknown, messageID: string, ordinal: number): Record<string, unknown> | null {
  const tool = asObj(raw);
  const callID = asStr(tool.id) ?? partId(messageID, "tool", ordinal);
  const name = asStr(tool.name) ?? "tool";
  const stateRaw = asObj(tool.state);
  const statusRaw = asStr(stateRaw.status);
  const status: "pending" | "running" | "completed" | "error" =
    statusRaw === "error"
      ? "error"
      : statusRaw === "running"
        ? "running"
        : statusRaw === "pending"
          ? "pending"
          : "completed";
  const output = toolContentText(stateRaw.content);
  const timeRaw = asObj(tool.time);
  const start =
    asNum(timeRaw.created) ?? asNum(timeRaw.start) ?? asNum(timeRaw.ran);
  const end = asNum(timeRaw.completed) ?? asNum(timeRaw.end);
  const error =
    status === "error"
      ? (toolErrorText(stateRaw.error) ?? output ?? "Tool failed")
      : undefined;
  return baseToolPart({
    id: callID,
    name,
    messageID,
    status,
    inputValue: stateRaw.input !== undefined ? stateRaw.input : tool.input,
    output,
    error,
    title: asStr(stateRaw.title),
    start,
    end,
    metadata: stateRaw.metadata,
  });
}

function fileAttachmentToV1Part(raw: unknown, messageID: string, index: number): Record<string, unknown> {
  const file = asObj(raw);
  const mime = asStr(file.mime) ?? "application/octet-stream";
  const name = asStr(file.name) ?? `file-${index + 1}`;
  const data = asStr(file.data);
  const source = asObj(file.source);
  const sourceURI = asStr(source.uri);
  const url = data !== undefined ? `data:${mime};base64,${data}` : sourceURI ?? "";
  return {
    id: `${messageID}:file:${index}`,
    messageID,
    type: "file",
    mime,
    filename: name,
    url,
  };
}

function userEntryFromMessage(msg: Json): Record<string, unknown> {
  const id = asStr(msg.id) ?? `msg_${Date.now()}`;
  const parts: Record<string, unknown>[] = [];
  asArr(msg.files).forEach((raw, index) => {
    parts.push(fileAttachmentToV1Part(raw, id, index));
  });
  const text = asStr(msg.text);
  if (text) {
    parts.push({ id: partId(id, "text", 0), messageID: id, type: "text", text });
  }
  return {
    info: {
      id,
      role: "user",
      ...(asObj(msg.time).created !== undefined
        ? { time: { created: asNum(asObj(msg.time).created) } }
        : {}),
    },
    parts,
  };
}

function assistantEntryFromV2(msg: Json): Record<string, unknown> {
  const id = asStr(msg.id) ?? `msg_${Date.now()}`;
  const parts: Record<string, unknown>[] = [];
  let textOrdinal = 0;
  let reasoningOrdinal = 0;
  let toolOrdinal = 0;
  for (const raw of asArr(msg.content)) {
    const item = asObj(raw);
    const type = asStr(item.type);
    if (type === "text") {
      const ord = textOrdinal++;
      parts.push({
        id: partId(id, "text", ord),
        messageID: id,
        type: "text",
        text: asStr(item.text) ?? "",
      });
    } else if (type === "reasoning") {
      const ord = reasoningOrdinal++;
      parts.push({
        id: partId(id, "reasoning", ord),
        messageID: id,
        type: "reasoning",
        text: asStr(item.text) ?? "",
      });
    } else if (type === "tool") {
      const part = toolContentToV1Part(item, id, toolOrdinal++);
      if (part) parts.push({ ...part, id: asStr(item.id) ?? part.id });
    }
  }
  const model = normalizeModelRef(msg.model);
  const timeRaw = asObj(msg.time);
  const created = asNum(timeRaw.created);
  const completed = asNum(timeRaw.completed);
  const tokens = toV1Tokens(msg.tokens);
  const error = mapStructuredError(msg.error);
  return {
    info: {
      id,
      role: "assistant",
      ...(created !== undefined || completed !== undefined
        ? {
            time: {
              ...(created !== undefined ? { created } : {}),
              ...(completed !== undefined ? { completed } : {}),
            },
          }
        : {}),
      ...(model ? { modelID: model.id, providerID: model.providerID } : {}),
      ...(tokens ? { tokens } : {}),
      ...(error ? { error } : {}),
    },
    parts,
  };
}

function compactionEntryFromV2(msg: Json): Record<string, unknown> {
  const id = asStr(msg.id) ?? `msg_${Date.now()}`;
  const status = asStr(msg.status) ?? "completed";
  const created = asNum(asObj(msg.time).created) ?? Date.now();
  const error = mapStructuredError(msg.error);
  return {
    info: {
      id,
      role: "assistant",
      summary: true,
      time: {
        created,
        ...(status === "running" ? {} : { completed: created }),
      },
      ...(error ? { error } : {}),
    },
    parts: [
      {
        id: `${id}:compaction`,
        messageID: id,
        type: "compaction",
        auto: asStr(msg.reason) === "auto",
      },
    ],
  };
}

// Translate v2 `Session.Message.Info` rows into v1 `{info, parts}` entries.
export function translateV2Messages(messages: unknown[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const raw of messages) {
    const msg = asObj(raw);
    const type = asStr(msg.type);
    if (type === "user") out.push(userEntryFromMessage(msg));
    else if (type === "assistant") out.push(assistantEntryFromV2(msg));
    else if (type === "compaction") out.push(compactionEntryFromV2(msg));
  }
  return out;
}

export function promptResponseToV1Entry(raw: unknown): Record<string, unknown> {
  const envelope = asObj(raw);
  const data = envelope.data !== undefined ? asObj(envelope.data) : envelope;
  const payload = asObj(data.payload);
  return userEntryFromMessage({
    id: data.id,
    time: data.time,
    text: payload.text ?? data.text ?? "",
    files: payload.files ?? data.files,
  });
}

function toV2FileAttachment(part: Json): V2FileAttachmentInput | null {
  const url = asStr(part.url);
  if (!url) return null;
  const filename = asStr(part.filename);
  if (url.startsWith("data:")) {
    return {
      uri: url,
      name: filename ?? "file",
      source: { type: "inline" },
    };
  }
  if (url.startsWith("file://")) {
    let filePath = url.slice("file://".length);
    try {
      filePath = decodeURIComponent(filePath);
    } catch {
      /* keep raw path */
    }
    const slash = filePath.lastIndexOf("/");
    const base = slash >= 0 ? filePath.slice(slash + 1) : filePath;
    return {
      uri: url,
      name: filename ?? (base || "file"),
      source: { type: "uri", uri: filePath },
    };
  }
  return {
    uri: url,
    name: filename ?? "file",
    source: { type: "uri", uri: url },
  };
}

export function buildV2PromptRequest(bodyRaw: unknown): {
  model?: V2ModelRef;
  agent?: string;
  prompt: V2PromptInput;
} {
  const body = asObj(bodyRaw);
  const texts: string[] = [];
  const files: V2FileAttachmentInput[] = [];
  for (const raw of asArr(body.parts)) {
    const part = asObj(raw);
    const type = asStr(part.type);
    if (type === "text") texts.push(asStr(part.text) ?? "");
    else if (type === "file") {
      const attachment = toV2FileAttachment(part);
      if (attachment) files.push(attachment);
    }
  }
  const model = modelRefFromBody(body.model, body.variant);
  const agent = asStr(body.agent);
  const prompt: V2PromptInput = {
    text: texts.join("\n\n"),
    ...(files.length > 0 ? { files } : {}),
  };
  return {
    ...(model ? { model } : {}),
    ...(agent ? { agent } : {}),
    prompt,
  };
}

export function buildV2CommandRequest(bodyRaw: unknown): {
  model?: V2ModelRef;
  command: V2CommandInput;
} {
  const body = asObj(bodyRaw);
  const model = modelRefFromBody(body.model, body.variant);
  return {
    ...(model ? { model } : {}),
    command: {
      name: asStr(body.command) ?? asStr(body.name) ?? "",
      text: asStr(body.arguments) ?? asStr(body.text) ?? "",
    },
  };
}

export function modelRefFromProviderModel(bodyRaw: unknown): V2ModelRef | undefined {
  const body = asObj(bodyRaw);
  const providerID = asStr(body.providerID);
  const id = asStr(body.modelID) ?? asStr(body.id);
  if (!providerID || !id) return undefined;
  return { id, providerID };
}

export function isPermissionReply(value: unknown): value is "once" | "always" | "reject" {
  return value === "once" || value === "always" || value === "reject";
}

function visibleFormFields(fieldsRaw: unknown): Json[] {
  return asArr(fieldsRaw)
    .map(asObj)
    .filter((field) => field.hidden !== true && asStr(field.type) !== "external");
}

function formFieldToQuestion(field: Json): V1QuestionField {
  const type = asStr(field.type) ?? "string";
  const opts = asArr(field.options)
    .map((raw) => {
      const option = asObj(raw);
      const label = asStr(option.label) ?? asStr(option.value) ?? "";
      const description = asStr(option.description);
      return { label, ...(description ? { description } : {}) };
    })
    .filter((option) => option.label.length > 0);
  const options =
    type === "boolean" && opts.length === 0
      ? [{ label: "Yes" }, { label: "No" }]
      : opts;
  const title = asStr(field.title);
  const description = asStr(field.description);
  const key = asStr(field.key);
  const customDefault = type === "boolean" ? false : opts.length === 0;
  const custom = typeof field.custom === "boolean" ? field.custom : customDefault;
  return {
    ...(title ? { header: title } : {}),
    question: description ?? title ?? key ?? "Question",
    options,
    multiple: type === "multiselect",
    custom,
  };
}

export function formFieldsToQuestions(fieldsRaw: unknown): V1QuestionField[] {
  return visibleFormFields(fieldsRaw).map(formFieldToQuestion);
}

export function formToV1Question(formRaw: unknown): V1Question {
  const form = asObj(formRaw);
  return {
    id: asStr(form.id) ?? "",
    sessionID: asStr(form.sessionID) ?? "",
    questions: formFieldsToQuestions(form.fields),
  };
}

export function buildFormAnswer(fieldsRaw: unknown, answersRaw: unknown): Record<string, FormValue> {
  const fields = visibleFormFields(fieldsRaw);
  const answers = Array.isArray(answersRaw) ? answersRaw : [];
  const out: Record<string, FormValue> = {};
  fields.forEach((field, index) => {
    const key = asStr(field.key);
    if (!key) return;
    const given = Array.isArray(answers[index])
      ? (answers[index] as unknown[]).map((v) => String(v).trim()).filter(Boolean)
      : [];
    if (given.length === 0) return;
    const type = asStr(field.type) ?? "string";
    const options = asArr(field.options).map(asObj);
    const toValue = (value: string): string => {
      const match = options.find(
        (option) => asStr(option.label) === value || asStr(option.value) === value,
      );
      return asStr(match?.value) ?? value;
    };
    if (type === "multiselect") {
      out[key] = given.map(toValue);
      return;
    }
    const value = toValue(given[0]);
    if (type === "boolean") {
      const lower = value.toLowerCase();
      out[key] = lower === "true" || lower === "yes" || lower === "1" || lower === "on";
    } else if (type === "number" || type === "integer") {
      const num = Number(value);
      if (Number.isFinite(num)) out[key] = type === "integer" ? Math.trunc(num) : num;
      else out[key] = value;
    } else {
      out[key] = value;
    }
  });
  return out;
}

export function createV2StreamState(): V2StreamState {
  return { toolInputText: new Map(), tools: new Map() };
}

function toolKey(messageID: string, callID: string): string {
  return `${messageID}:${callID}`;
}

function parseToolInput(text: string): unknown {
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed ?? {};
  } catch {
    return { raw: text };
  }
}

function errorEvent(sessionID: string, raw: unknown): V1Event {
  return {
    type: "session.error",
    properties: {
      sessionID,
      error: mapStructuredError(raw) ?? { name: "Error", message: "Session failed" },
    },
  };
}

// Translate one v2 SSE event (already JSON-parsed) into zero or more v1 frames.
export function translateV2Event(
  raw: unknown,
  state: V2StreamState = createV2StreamState(),
): V1Event[] {
  const evt = asObj(raw);
  const type = asStr(evt.type);
  if (!type) return [];

  // Legacy v1 event passed through untouched (handy for older servers/tests).
  if (evt.properties !== undefined && evt.data === undefined) {
    return [{ type, properties: asObj(evt.properties) }];
  }

  const data = asObj(evt.data);
  const at = asNum(evt.created) ?? Date.now();
  const sessionID = asStr(data.sessionID) ?? "";

  const partUpdated = (messageID: string, part: Record<string, unknown>): V1Event => ({
    type: "message.part.updated",
    properties: { sessionID, messageID, part },
  });
  const partDelta = (messageID: string, partID: string, delta: string): V1Event => ({
    type: "message.part.delta",
    properties: { sessionID, messageID, partID, field: "text", delta },
  });

  switch (type) {
    case "session.execution.started":
      return [{ type: "session.status", properties: { sessionID, status: { type: "busy" } } }];

    case "session.execution.succeeded":
    case "session.execution.interrupted":
      return [{ type: "session.idle", properties: { sessionID } }];

    case "session.execution.failed":
      return [errorEvent(sessionID, data.error)];

    case "session.idle":
      return [{ type: "session.idle", properties: { sessionID } }];

    case "session.status":
      return [{ type: "session.status", properties: { sessionID, status: asObj(data.status) } }];

    case "session.error":
      return [errorEvent(sessionID, data.error)];

    case "session.step.started": {
      const messageID = asStr(data.assistantMessageID);
      if (!messageID) return [];
      const model = asObj(data.model);
      const info: Record<string, unknown> = {
        id: messageID,
        role: "assistant",
        time: { created: asNum(data.started) ?? at },
      };
      const modelID = asStr(model.id);
      const providerID = asStr(model.providerID);
      if (modelID) info.modelID = modelID;
      if (providerID) info.providerID = providerID;
      return [
        { type: "session.status", properties: { sessionID, status: { type: "busy" } } },
        { type: "message.updated", properties: { sessionID, info } },
      ];
    }

    case "session.step.ended": {
      const messageID = asStr(data.assistantMessageID);
      if (!messageID) return [];
      const tokens = toV1Tokens(data.tokens);
      const info: Record<string, unknown> = {
        id: messageID,
        role: "assistant",
        time: { completed: at },
        ...(tokens ? { tokens } : {}),
      };
      return [{ type: "message.updated", properties: { sessionID, info } }];
    }

    case "session.step.failed": {
      const messageID = asStr(data.assistantMessageID);
      if (!messageID) return [];
      const error = mapStructuredError(data.error);
      return [
        {
          type: "message.updated",
          properties: {
            sessionID,
            info: {
              id: messageID,
              role: "assistant",
              time: { completed: at },
              ...(error ? { error } : {}),
            },
          },
        },
      ];
    }

    case "session.reasoning.started":
    case "session.reasoning.ended": {
      const messageID = asStr(data.assistantMessageID);
      if (!messageID) return [];
      const ordinal = asNum(data.ordinal) ?? 0;
      const partID = partId(messageID, "reasoning", ordinal);
      const text = type === "session.reasoning.ended" ? (asStr(data.text) ?? "") : "";
      return [
        partUpdated(messageID, {
          id: partID,
          messageID,
          type: "reasoning",
          text,
        }),
      ];
    }

    case "session.reasoning.delta": {
      const messageID = asStr(data.assistantMessageID);
      if (!messageID) return [];
      const ordinal = asNum(data.ordinal) ?? 0;
      const delta = asStr(data.delta) ?? "";
      if (!delta) return [];
      return [partDelta(messageID, partId(messageID, "reasoning", ordinal), delta)];
    }

    case "session.text.started":
    case "session.text.ended": {
      const messageID = asStr(data.assistantMessageID);
      if (!messageID) return [];
      const ordinal = asNum(data.ordinal) ?? 0;
      const partID = partId(messageID, "text", ordinal);
      const text = type === "session.text.ended" ? (asStr(data.text) ?? "") : "";
      return [
        partUpdated(messageID, {
          id: partID,
          messageID,
          type: "text",
          text,
        }),
      ];
    }

    case "session.text.delta": {
      const messageID = asStr(data.assistantMessageID);
      if (!messageID) return [];
      const ordinal = asNum(data.ordinal) ?? 0;
      const delta = asStr(data.delta) ?? "";
      if (!delta) return [];
      return [partDelta(messageID, partId(messageID, "text", ordinal), delta)];
    }

    case "session.tool.input.started": {
      const messageID = asStr(data.assistantMessageID);
      const callID = asStr(data.id);
      if (!messageID || !callID) return [];
      const name = asStr(data.name) ?? "tool";
      const key = toolKey(messageID, callID);
      state.tools.set(key, { name, input: {}, start: at });
      state.toolInputText.delete(key);
      return [
        partUpdated(
          messageID,
          baseToolPart({
            id: callID,
            name,
            messageID,
            status: "pending",
            inputValue: {},
            start: at,
          }),
        ),
      ];
    }

    case "session.tool.input.delta": {
      const messageID = asStr(data.assistantMessageID);
      const callID = asStr(data.id);
      if (!messageID || !callID) return [];
      const key = toolKey(messageID, callID);
      const delta = asStr(data.delta) ?? "";
      state.toolInputText.set(key, (state.toolInputText.get(key) ?? "") + delta);
      return [];
    }

    case "session.tool.input.ended": {
      const messageID = asStr(data.assistantMessageID);
      const callID = asStr(data.id);
      if (!messageID || !callID) return [];
      const key = toolKey(messageID, callID);
      const text = asStr(data.text) ?? state.toolInputText.get(key) ?? "";
      const inputValue = parseToolInput(text);
      state.toolInputText.delete(key);
      const stored = state.tools.get(key) ?? { name: "tool", input: inputValue, start: at };
      stored.input = inputValue;
      state.tools.set(key, stored);
      return [
        partUpdated(
          messageID,
          baseToolPart({
            id: callID,
            name: stored.name,
            messageID,
            status: "pending",
            inputValue,
            start: stored.start,
          }),
        ),
      ];
    }

    case "session.tool.called": {
      const messageID = asStr(data.assistantMessageID);
      const callID = asStr(data.id);
      if (!messageID || !callID) return [];
      const key = toolKey(messageID, callID);
      const stored = state.tools.get(key) ?? { name: "tool", input: {}, start: at };
      stored.input = data.input !== undefined ? data.input : stored.input;
      state.tools.set(key, stored);
      return [
        partUpdated(
          messageID,
          baseToolPart({
            id: callID,
            name: stored.name,
            messageID,
            status: "running",
            inputValue: stored.input,
            start: stored.start,
          }),
        ),
      ];
    }

    case "session.tool.success": {
      const messageID = asStr(data.assistantMessageID);
      const callID = asStr(data.id);
      if (!messageID || !callID) return [];
      const key = toolKey(messageID, callID);
      const stored = state.tools.get(key) ?? { name: "tool", input: {}, start: at };
      const part = baseToolPart({
        id: callID,
        name: asStr(data.name) ?? stored.name,
        messageID,
        status: "completed",
        inputValue: data.input !== undefined ? data.input : stored.input,
        output: toolContentText(data.content),
        start: stored.start,
        end: at,
        metadata: data.metadata,
      });
      state.tools.delete(key);
      state.toolInputText.delete(key);
      return [partUpdated(messageID, part)];
    }

    case "session.tool.failed": {
      const messageID = asStr(data.assistantMessageID);
      const callID = asStr(data.id);
      if (!messageID || !callID) return [];
      const key = toolKey(messageID, callID);
      const stored = state.tools.get(key) ?? { name: "tool", input: {}, start: at };
      const output = toolContentText(data.content);
      const error = toolErrorText(data.error) ?? output ?? "Tool failed";
      const part = baseToolPart({
        id: callID,
        name: asStr(data.name) ?? stored.name,
        messageID,
        status: "error",
        inputValue: data.input !== undefined ? data.input : stored.input,
        output,
        error,
        start: stored.start,
        end: at,
        metadata: data.metadata,
      });
      state.tools.delete(key);
      state.toolInputText.delete(key);
      return [partUpdated(messageID, part)];
    }

    case "session.compaction.ended":
      return [{ type: "session.compacted", properties: { sessionID } }];

    case "session.compaction.failed":
      return [errorEvent(sessionID, data.error)];

    case "permission.asked": {
      const resources = asArr(data.resources).map(String);
      return [
        {
          type: "permission.asked",
          properties: {
            ...data,
            permission: asStr(data.action) ?? "permission",
            patterns: resources,
          },
        },
      ];
    }

    case "permission.replied":
      return [
        {
          type: "permission.replied",
          properties: {
            ...data,
            id: data.id ?? data.requestID,
            requestID: data.requestID ?? data.id,
          },
        },
      ];

    case "form.created": {
      const form = asObj(data.form);
      const question = formToV1Question(form);
      return [{ type: "question.asked", properties: { ...question } }];
    }

    case "form.replied": {
      const form = asObj(data.form);
      return [
        {
          type: "question.replied",
          properties: {
            id: asStr(data.id) ?? asStr(form.id),
            sessionID: asStr(data.sessionID) ?? asStr(form.sessionID),
          },
        },
      ];
    }

    case "form.cancelled": {
      const form = asObj(data.form);
      return [
        {
          type: "question.rejected",
          properties: {
            id: asStr(data.id) ?? asStr(form.id),
            sessionID: asStr(data.sessionID) ?? asStr(form.sessionID),
          },
        },
      ];
    }

    default:
      return [];
  }
}
