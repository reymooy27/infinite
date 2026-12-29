// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Clock,
  Pencil,
  Play,
  Plus,
  Power,
  Puzzle,
  Search,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { getPref, setPref } from "@/lib/prefs";
import { runAutomationAction } from "@/lib/automationRuntime";
import {
  ACTION_LABELS,
  AUTOMATION_ACTIONS,
  TRIGGER_LABELS,
  automationFromPlugin,
  automationPrefKey,
  createAutomation,
  createBuiltinPlugins,
  createPlugin,
  deleteAutomation,
  deletePlugin,
  formatInterval,
  markAutomationRun,
  nextAutomationRunAt,
  normalizeAutomations,
  normalizePlugins,
  parseAutomationTags,
  pluginPrefKey,
  searchAutomations,
  searchPlugins,
  sortAutomations,
  sortPlugins,
  summarizeAutomationWorkspace,
  toggleAutomationEnabled,
  togglePluginEnabled,
  updateAutomation,
  updatePlugin,
  validateActionPayload,
  type Automation,
  type AutomationAction,
  type AutomationTrigger,
  type Plugin,
} from "@/lib/automationPlugins";

interface AutomationPanelProps {
  scopeId: string;
  runInTerminal?: (command: string) => boolean;
  onClose?: () => void;
}

type PanelTab = "automations" | "plugins";

function formatRunAge(ts: number | null): string {
  if (!ts) return "Never run";
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Ran just now";
  if (mins < 60) return `Ran ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Ran ${hours}h ago`;
  return `Ran ${new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })}`;
}

function formatNextRun(ts: number | null, now: number): string {
  if (ts === null) return "";
  const diff = ts - now;
  if (diff <= 0) return "due now";
  const mins = Math.ceil(diff / 60000);
  if (mins < 60) return `next in ${mins}m`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours < 24) return rem > 0 ? `next in ${hours}h ${rem}m` : `next in ${hours}h`;
  return `next in ${Math.ceil(hours / 24)}d`;
}

function payloadPlaceholder(action: AutomationAction): string {
  if (action === "command") return "e.g. npm test";
  if (action === "url") return "e.g. https://example.com/docs";
  return "e.g. Review the recent changes and summarize risks";
}

export default function AutomationPanel({
  scopeId,
  runInTerminal,
  onClose,
}: AutomationPanelProps) {
  const [tab, setTab] = useState<PanelTab>("automations");
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [query, setQuery] = useState("");
  const [pluginQuery, setPluginQuery] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [runningKey, setRunningKey] = useState<string | null>(null);

  const [autoFormOpen, setAutoFormOpen] = useState(false);
  const [editingAutomationId, setEditingAutomationId] = useState<string | null>(null);
  const [aName, setAName] = useState("");
  const [aDescription, setADescription] = useState("");
  const [aAction, setAAction] = useState<AutomationAction>("prompt");
  const [aPayload, setAPayload] = useState("");
  const [aTrigger, setATrigger] = useState<AutomationTrigger>("manual");
  const [aInterval, setAInterval] = useState("30");
  const [aTags, setATags] = useState("");
  const [aEnabled, setAEnabled] = useState(true);
  const [formError, setFormError] = useState("");

  const [pluginFormOpen, setPluginFormOpen] = useState(false);
  const [editingPluginId, setEditingPluginId] = useState<string | null>(null);
  const [pName, setPName] = useState("");
  const [pDescription, setPDescription] = useState("");
  const [pAction, setPAction] = useState<AutomationAction>("prompt");
  const [pPayload, setPPayload] = useState("");
  const [pTags, setPTags] = useState("");
  const [pEnabled, setPEnabled] = useState(true);
  const [pluginFormError, setPluginFormError] = useState("");

  const storageKey = automationPrefKey(scopeId);
  const pluginsKey = pluginPrefKey(scopeId);

  const resetAutomationForm = () => {
    setAutoFormOpen(false);
    setEditingAutomationId(null);
    setAName("");
    setADescription("");
    setAAction("prompt");
    setAPayload("");
    setATrigger("manual");
    setAInterval("30");
    setATags("");
    setAEnabled(true);
    setFormError("");
  };

  const resetPluginForm = () => {
    setPluginFormOpen(false);
    setEditingPluginId(null);
    setPName("");
    setPDescription("");
    setPAction("prompt");
    setPPayload("");
    setPTags("");
    setPEnabled(true);
    setPluginFormError("");
  };

  useEffect(() => {
    const stamp = Date.now();
    setAutomations(normalizeAutomations(getPref<unknown>(storageKey, []), stamp));
    const rawPlugins = getPref<unknown>(pluginsKey, undefined);
    let initialPlugins: Plugin[];
    if (Array.isArray(rawPlugins)) {
      initialPlugins = normalizePlugins(rawPlugins, stamp);
    } else {
      initialPlugins = createBuiltinPlugins(stamp);
      setPref(pluginsKey, initialPlugins);
    }
    setPlugins(initialPlugins);
    setTab("automations");
    setQuery("");
    setPluginQuery("");
    setFeedback("");
    setError("");
    setAutoFormOpen(false);
    setEditingAutomationId(null);
    setFormError("");
    setPluginFormOpen(false);
    setEditingPluginId(null);
    setPluginFormError("");
  }, [scopeId, storageKey, pluginsKey]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ scopeId?: string } | undefined>)?.detail;
      if (detail?.scopeId && detail.scopeId !== scopeId) return;
      setAutomations(normalizeAutomations(getPref<unknown>(storageKey, [])));
    };
    window.addEventListener("infinite-automations-changed", handler);
    return () => window.removeEventListener("infinite-automations-changed", handler);
  }, [scopeId, storageKey]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const summary = useMemo(
    () => summarizeAutomationWorkspace(automations, plugins, now),
    [automations, plugins, now],
  );
  const filteredAutomations = useMemo(
    () => searchAutomations(automations, query),
    [automations, query],
  );
  const filteredPlugins = useMemo(
    () => searchPlugins(plugins, pluginQuery),
    [plugins, pluginQuery],
  );

  const saveAutomations = (next: Automation[]) => {
    setAutomations(next);
    setPref(storageKey, next);
  };

  const savePlugins = (next: Plugin[]) => {
    setPlugins(next);
    setPref(pluginsKey, next);
  };

  const runAction = async (
    action: AutomationAction,
    payload: string,
    options?: { automationId?: string; runKey?: string },
  ) => {
    setError("");
    setFeedback("");
    setRunningKey(options?.runKey ?? options?.automationId ?? "run");
    try {
      const result = await runAutomationAction(action, payload, {
        runInTerminal,
        focusAgent: true,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      if (options?.automationId) {
        const latest = normalizeAutomations(getPref<unknown>(storageKey, automations));
        saveAutomations(markAutomationRun(latest, options.automationId, Date.now()));
      }
      setNow(Date.now());
      setFeedback(result.message);
    } finally {
      setRunningKey(null);
    }
  };

  const openAddAutomation = () => {
    resetAutomationForm();
    setAutoFormOpen(true);
  };

  const openEditAutomation = (entry: Automation) => {
    setEditingAutomationId(entry.id);
    setAName(entry.name);
    setADescription(entry.description);
    setAAction(entry.action);
    setAPayload(entry.payload);
    setATrigger(entry.trigger);
    setAInterval(String(entry.intervalMinutes));
    setATags(entry.tags.join(", "));
    setAEnabled(entry.enabled);
    setFormError("");
    setAutoFormOpen(true);
  };

  const saveAutomationForm = () => {
    if (!aName.trim()) {
      setFormError("Name is required");
      return;
    }
    const payloadError = validateActionPayload(aAction, aPayload);
    if (payloadError) {
      setFormError(payloadError);
      return;
    }
    const stamp = Date.now();
    if (editingAutomationId) {
      const next = updateAutomation(
        automations,
        editingAutomationId,
        {
          name: aName,
          description: aDescription,
          action: aAction,
          payload: aPayload,
          trigger: aTrigger,
          intervalMinutes: Number(aInterval),
          tags: aTags,
          enabled: aEnabled,
        },
        stamp,
      );
      if (next === automations) {
        setFormError("Could not update automation");
        return;
      }
      saveAutomations(next);
      setFeedback("Automation updated");
    } else {
      const entry = createAutomation(
        {
          name: aName,
          description: aDescription,
          action: aAction,
          payload: aPayload,
          trigger: aTrigger,
          intervalMinutes: Number(aInterval),
          tags: aTags,
          enabled: aEnabled,
        },
        stamp,
      );
      if (!entry) {
        setFormError("Could not create automation");
        return;
      }
      saveAutomations(sortAutomations([entry, ...automations]));
      setFeedback("Automation created");
    }
    resetAutomationForm();
  };

  const removeAutomation = (entry: Automation) => {
    if (!window.confirm(`Delete automation "${entry.name}"?`)) return;
    saveAutomations(deleteAutomation(automations, entry.id));
    if (editingAutomationId === entry.id) resetAutomationForm();
    setFeedback("Automation deleted");
  };

  const toggleAutomation = (entry: Automation) => {
    const next = toggleAutomationEnabled(automations, entry.id, Date.now());
    saveAutomations(next);
    setFeedback(entry.enabled ? "Automation paused" : "Automation enabled");
  };

  const openAddPlugin = () => {
    resetPluginForm();
    setPluginFormOpen(true);
  };

  const openEditPlugin = (plugin: Plugin) => {
    setEditingPluginId(plugin.id);
    setPName(plugin.name);
    setPDescription(plugin.description);
    setPAction(plugin.action);
    setPPayload(plugin.payload);
    setPTags(plugin.tags.join(", "));
    setPEnabled(plugin.enabled);
    setPluginFormError("");
    setPluginFormOpen(true);
  };

  const savePluginForm = () => {
    if (!pName.trim()) {
      setPluginFormError("Name is required");
      return;
    }
    const payloadError = validateActionPayload(pAction, pPayload);
    if (payloadError) {
      setPluginFormError(payloadError);
      return;
    }
    const stamp = Date.now();
    if (editingPluginId) {
      const next = updatePlugin(
        plugins,
        editingPluginId,
        {
          name: pName,
          description: pDescription,
          action: pAction,
          payload: pPayload,
          tags: pTags,
          enabled: pEnabled,
        },
        stamp,
      );
      if (next === plugins) {
        setPluginFormError("Could not update plugin");
        return;
      }
      savePlugins(next);
      setFeedback("Plugin updated");
    } else {
      const plugin = createPlugin(
        {
          name: pName,
          description: pDescription,
          action: pAction,
          payload: pPayload,
          tags: pTags,
          enabled: pEnabled,
        },
        stamp,
      );
      if (!plugin) {
        setPluginFormError("Could not create plugin");
        return;
      }
      savePlugins(sortPlugins([...plugins, plugin]));
      setFeedback("Plugin created");
    }
    resetPluginForm();
  };

  const removePlugin = (plugin: Plugin) => {
    if (!window.confirm(`Delete plugin "${plugin.name}"?`)) return;
    savePlugins(deletePlugin(plugins, plugin.id));
    if (editingPluginId === plugin.id) resetPluginForm();
    setFeedback("Plugin deleted");
  };

  const togglePlugin = (plugin: Plugin) => {
    const next = togglePluginEnabled(plugins, plugin.id, Date.now());
    savePlugins(next);
    setFeedback(plugin.enabled ? "Plugin disabled" : "Plugin enabled");
  };

  const usePluginAsAutomation = (plugin: Plugin) => {
    const entry = automationFromPlugin(plugin, Date.now());
    if (!entry) {
      setError("Could not create automation from plugin");
      return;
    }
    saveAutomations(sortAutomations([entry, ...automations]));
    setTab("automations");
    setFeedback(`Created automation from "${plugin.name}"`);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-900">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-neutral-800 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Workflow size={14} className="text-neutral-400" />
            <h2 className="text-[13px] font-medium text-neutral-100">
              Automation &amp; plugins
            </h2>
          </div>
          <p className="mt-1 text-[11px] text-neutral-500">
            Saved actions for this scope. Plugins are declarative presets — no code loading.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Close automation & plugins"
            aria-label="Close automation & plugins"
            className="shrink-0 cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="shrink-0 border-b border-neutral-800 px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab("automations")}
            aria-pressed={tab === "automations"}
            className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] transition-colors ${
              tab === "automations"
                ? "bg-neutral-800 text-white"
                : "text-neutral-400 hover:bg-neutral-800/60 hover:text-white"
            }`}
          >
            <Workflow size={12} />
            Automations
            <span className="rounded-full bg-neutral-700/70 px-1.5 text-[9px] text-neutral-300">
              {automations.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("plugins")}
            aria-pressed={tab === "plugins"}
            className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] transition-colors ${
              tab === "plugins"
                ? "bg-neutral-800 text-white"
                : "text-neutral-400 hover:bg-neutral-800/60 hover:text-white"
            }`}
          >
            <Puzzle size={12} />
            Plugins
            <span className="rounded-full bg-neutral-700/70 px-1.5 text-[9px] text-neutral-300">
              {plugins.length}
            </span>
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
            <div className="text-[10px] text-neutral-500">Enabled</div>
            <div className="text-[13px] font-medium text-neutral-200">
              {summary.enabledAutomations}/{summary.automations}
            </div>
          </div>
          <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
            <div className="text-[10px] text-neutral-500">Scheduled</div>
            <div className="text-[13px] font-medium text-sky-300">{summary.scheduled}</div>
          </div>
          <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
            <div className="text-[10px] text-neutral-500">Due now</div>
            <div className="text-[13px] font-medium text-amber-300">{summary.dueNow}</div>
          </div>
          <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
            <div className="text-[10px] text-neutral-500">Plugins</div>
            <div className="text-[13px] font-medium text-neutral-200">
              {summary.enabledPlugins}/{summary.plugins}
            </div>
          </div>
        </div>
        {error && (
          <div className="mt-2 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
            {error}
          </div>
        )}
        {feedback && (
          <div className="mt-2 flex items-center gap-1.5 text-[10px] text-emerald-300">
            <Check size={11} />
            {feedback}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {tab === "automations" ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative min-w-[10rem] flex-1">
                <Search
                  size={12}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500"
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search automations…"
                  aria-label="Search automations"
                  className="w-full rounded-md border border-neutral-700 bg-neutral-950 py-1.5 pl-7 pr-2.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                />
              </div>
              <button
                type="button"
                onClick={openAddAutomation}
                className="flex cursor-pointer items-center gap-1.5 rounded-md bg-sky-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-sky-500"
              >
                <Plus size={11} />
                Add automation
              </button>
            </div>

            {autoFormOpen && (
              <div
                className="rounded-lg border border-neutral-700 bg-neutral-950/70 p-2.5"
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    saveAutomationForm();
                  }
                }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[12px] font-medium text-neutral-100">
                    {editingAutomationId ? "Edit automation" : "New automation"}
                  </h3>
                  <button
                    type="button"
                    onClick={resetAutomationForm}
                    aria-label="Cancel automation form"
                    className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="flex flex-col gap-1.5">
                  <input
                    value={aName}
                    onChange={(e) => setAName(e.target.value)}
                    placeholder="Name (e.g. Morning repo summary)"
                    aria-label="Automation name"
                    autoFocus
                    className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[12px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                  />
                  <input
                    value={aDescription}
                    onChange={(e) => setADescription(e.target.value)}
                    placeholder="Description (optional)"
                    aria-label="Automation description"
                    className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <select
                      value={aAction}
                      onChange={(e) => setAAction(e.target.value as AutomationAction)}
                      aria-label="Automation action"
                      className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-neutral-500"
                    >
                      {AUTOMATION_ACTIONS.map((action) => (
                        <option key={action} value={action}>
                          {ACTION_LABELS[action]}
                        </option>
                      ))}
                    </select>
                    <select
                      value={aTrigger}
                      onChange={(e) => setATrigger(e.target.value as AutomationTrigger)}
                      aria-label="Automation trigger"
                      className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-neutral-500"
                    >
                      <option value="manual">Manual</option>
                      <option value="interval">Interval</option>
                    </select>
                    {aTrigger === "interval" && (
                      <label className="flex items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-[10px] text-neutral-400">
                        every
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          value={aInterval}
                          onChange={(e) => setAInterval(e.target.value)}
                          aria-label="Interval minutes"
                          className="w-14 bg-transparent text-center text-[11px] text-neutral-100 outline-none"
                        />
                        min
                      </label>
                    )}
                  </div>
                  {aAction === "prompt" ? (
                    <textarea
                      value={aPayload}
                      onChange={(e) => setAPayload(e.target.value)}
                      placeholder={payloadPlaceholder(aAction)}
                      aria-label="Automation prompt"
                      rows={3}
                      className="w-full resize-y rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[12px] leading-relaxed text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                    />
                  ) : (
                    <input
                      value={aPayload}
                      onChange={(e) => setAPayload(e.target.value)}
                      placeholder={payloadPlaceholder(aAction)}
                      aria-label={aAction === "command" ? "Automation command" : "Automation URL"}
                      className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex min-w-[8rem] flex-1 items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5">
                      <span className="shrink-0 text-[10px] text-neutral-500">#</span>
                      <input
                        value={aTags}
                        onChange={(e) => setATags(e.target.value)}
                        placeholder="Tags, comma separated"
                        aria-label="Automation tags"
                        className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
                      />
                    </div>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-neutral-300">
                      <input
                        type="checkbox"
                        checked={aEnabled}
                        onChange={(e) => setAEnabled(e.target.checked)}
                        className="accent-sky-500"
                      />
                      Enabled
                    </label>
                    <button
                      type="button"
                      onClick={saveAutomationForm}
                      className="ml-auto cursor-pointer rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-sky-500"
                    >
                      {editingAutomationId ? "Update" : "Save"}
                    </button>
                  </div>
                  {aTrigger === "interval" && (
                    <p className="text-[10px] text-neutral-600">
                      Runs every {formatInterval(Number(aInterval))} while Infinite is open for this scope.
                    </p>
                  )}
                  {formError && (
                    <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300">
                      {formError}
                    </div>
                  )}
                </div>
              </div>
            )}

            {automations.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                <Workflow size={28} strokeWidth={1} className="text-neutral-500" />
                <p className="text-xs text-neutral-300">No automations yet</p>
                <p className="max-w-xs text-[11px] text-neutral-500">
                  Create a prompt draft, terminal command, or safe URL action and optionally run it on an interval.
                </p>
                <button
                  type="button"
                  onClick={openAddAutomation}
                  className="mt-1 flex cursor-pointer items-center gap-1.5 rounded-md bg-neutral-800 px-3 py-1.5 text-[11px] text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white"
                >
                  <Plus size={11} />
                  Add first automation
                </button>
              </div>
            ) : filteredAutomations.length === 0 ? (
              <div className="py-8 text-center text-[11px] text-neutral-500">
                No automations match “{query.trim()}”.
              </div>
            ) : (
              filteredAutomations.map((entry) => {
                const nextRun = nextAutomationRunAt(entry);
                const isRunning = runningKey === entry.id;
                return (
                  <article
                    key={entry.id}
                    className={`rounded-lg border p-2.5 transition-colors ${
                      entry.enabled
                        ? "border-neutral-800 bg-neutral-950/60"
                        : "border-neutral-800/60 bg-neutral-950/30 opacity-70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="break-words text-[12px] font-medium text-neutral-100">
                            {entry.name}
                          </h3>
                          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[9px] text-sky-200">
                            {ACTION_LABELS[entry.action]}
                          </span>
                          {entry.trigger === "interval" ? (
                            <span className="flex items-center gap-1 rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-400">
                              <Clock size={9} />
                              {formatInterval(entry.intervalMinutes)}
                            </span>
                          ) : (
                            <span className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-400">
                              {TRIGGER_LABELS[entry.trigger]}
                            </span>
                          )}
                          {!entry.enabled && (
                            <span className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-500">
                              Paused
                            </span>
                          )}
                        </div>
                        {entry.description && (
                          <p className="mt-1 text-[10px] text-neutral-500">
                            {entry.description}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(entry.action, entry.payload, {
                              automationId: entry.id,
                              runKey: entry.id,
                            })
                          }
                          disabled={runningKey !== null}
                          title="Run automation now"
                          aria-label={`Run ${entry.name}`}
                          className="cursor-pointer rounded p-1 text-emerald-300 transition-colors hover:bg-neutral-800 disabled:cursor-wait disabled:opacity-40"
                        >
                          <Play size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleAutomation(entry)}
                          title={entry.enabled ? "Pause automation" : "Enable automation"}
                          aria-label={entry.enabled ? `Pause ${entry.name}` : `Enable ${entry.name}`}
                          className={`cursor-pointer rounded p-1 transition-colors hover:bg-neutral-800 ${
                            entry.enabled
                              ? "text-sky-300"
                              : "text-neutral-500 hover:text-white"
                          }`}
                        >
                          <Power size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditAutomation(entry)}
                          title="Edit automation"
                          aria-label={`Edit ${entry.name}`}
                          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAutomation(entry)}
                          title="Delete automation"
                          aria-label={`Delete ${entry.name}`}
                          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-rose-300"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    <pre className="mt-2 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 font-mono text-[10px] text-neutral-300">
                      {entry.payload}
                    </pre>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[9px] text-neutral-600">
                      <span>{formatRunAge(entry.lastRunAt)}</span>
                      {nextRun !== null && (
                        <span className="text-sky-400/80">{formatNextRun(nextRun, now)}</span>
                      )}
                      {entry.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-neutral-400"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative min-w-[10rem] flex-1">
                <Search
                  size={12}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500"
                />
                <input
                  value={pluginQuery}
                  onChange={(e) => setPluginQuery(e.target.value)}
                  placeholder="Search plugins…"
                  aria-label="Search plugins"
                  className="w-full rounded-md border border-neutral-700 bg-neutral-950 py-1.5 pl-7 pr-2.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                />
              </div>
              <button
                type="button"
                onClick={openAddPlugin}
                className="flex cursor-pointer items-center gap-1.5 rounded-md bg-sky-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-sky-500"
              >
                <Plus size={11} />
                Add plugin
              </button>
            </div>

            {pluginFormOpen && (
              <div
                className="rounded-lg border border-neutral-700 bg-neutral-950/70 p-2.5"
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    savePluginForm();
                  }
                }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[12px] font-medium text-neutral-100">
                    {editingPluginId ? "Edit plugin" : "New plugin preset"}
                  </h3>
                  <button
                    type="button"
                    onClick={resetPluginForm}
                    aria-label="Cancel plugin form"
                    className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="flex flex-col gap-1.5">
                  <input
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="Name (e.g. Open dashboard)"
                    aria-label="Plugin name"
                    autoFocus
                    className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[12px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                  />
                  <input
                    value={pDescription}
                    onChange={(e) => setPDescription(e.target.value)}
                    placeholder="Description (optional)"
                    aria-label="Plugin description"
                    className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <select
                      value={pAction}
                      onChange={(e) => setPAction(e.target.value as AutomationAction)}
                      aria-label="Plugin action"
                      className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-neutral-500"
                    >
                      {AUTOMATION_ACTIONS.map((action) => (
                        <option key={action} value={action}>
                          {ACTION_LABELS[action]}
                        </option>
                      ))}
                    </select>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-neutral-300">
                      <input
                        type="checkbox"
                        checked={pEnabled}
                        onChange={(e) => setPEnabled(e.target.checked)}
                        className="accent-sky-500"
                      />
                      Enabled
                    </label>
                  </div>
                  {pAction === "prompt" ? (
                    <textarea
                      value={pPayload}
                      onChange={(e) => setPPayload(e.target.value)}
                      placeholder={payloadPlaceholder(pAction)}
                      aria-label="Plugin prompt"
                      rows={3}
                      className="w-full resize-y rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[12px] leading-relaxed text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                    />
                  ) : (
                    <input
                      value={pPayload}
                      onChange={(e) => setPPayload(e.target.value)}
                      placeholder={payloadPlaceholder(pAction)}
                      aria-label={pAction === "command" ? "Plugin command" : "Plugin URL"}
                      className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex min-w-[8rem] flex-1 items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5">
                      <span className="shrink-0 text-[10px] text-neutral-500">#</span>
                      <input
                        value={pTags}
                        onChange={(e) => setPTags(e.target.value)}
                        placeholder="Tags, comma separated"
                        aria-label="Plugin tags"
                        className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={savePluginForm}
                      className="ml-auto cursor-pointer rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-sky-500"
                    >
                      {editingPluginId ? "Update" : "Save"}
                    </button>
                  </div>
                  {pluginFormError && (
                    <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300">
                      {pluginFormError}
                    </div>
                  )}
                </div>
              </div>
            )}

            {plugins.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                <Puzzle size={28} strokeWidth={1} className="text-neutral-500" />
                <p className="text-xs text-neutral-300">No plugins yet</p>
                <p className="max-w-xs text-[11px] text-neutral-500">
                  Add a declarative prompt, command, or URL preset that can be run directly or turned into an automation.
                </p>
                <button
                  type="button"
                  onClick={openAddPlugin}
                  className="mt-1 flex cursor-pointer items-center gap-1.5 rounded-md bg-neutral-800 px-3 py-1.5 text-[11px] text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white"
                >
                  <Plus size={11} />
                  Add plugin
                </button>
              </div>
            ) : filteredPlugins.length === 0 ? (
              <div className="py-8 text-center text-[11px] text-neutral-500">
                No plugins match “{pluginQuery.trim()}”.
              </div>
            ) : (
              filteredPlugins.map((plugin) => {
                const runKey = `plugin:${plugin.id}`;
                return (
                  <article
                    key={plugin.id}
                    className={`rounded-lg border p-2.5 transition-colors ${
                      plugin.enabled
                        ? "border-neutral-800 bg-neutral-950/60"
                        : "border-neutral-800/60 bg-neutral-950/30 opacity-70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="break-words text-[12px] font-medium text-neutral-100">
                            {plugin.name}
                          </h3>
                          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[9px] text-sky-200">
                            {ACTION_LABELS[plugin.action]}
                          </span>
                          {plugin.builtin && (
                            <span className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-400">
                              Built-in
                            </span>
                          )}
                          {!plugin.enabled && (
                            <span className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-500">
                              Disabled
                            </span>
                          )}
                        </div>
                        {plugin.description && (
                          <p className="mt-1 text-[10px] text-neutral-500">
                            {plugin.description}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(plugin.action, plugin.payload, {
                              runKey,
                            })
                          }
                          disabled={!plugin.enabled || runningKey !== null}
                          title="Run plugin"
                          aria-label={`Run ${plugin.name}`}
                          className="cursor-pointer rounded p-1 text-emerald-300 transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Play size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => usePluginAsAutomation(plugin)}
                          title="Create an automation from this plugin"
                          aria-label={`Use ${plugin.name} as automation`}
                          className="cursor-pointer rounded p-1 text-sky-300 transition-colors hover:bg-neutral-800"
                        >
                          <Workflow size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePlugin(plugin)}
                          title={plugin.enabled ? "Disable plugin" : "Enable plugin"}
                          aria-label={plugin.enabled ? `Disable ${plugin.name}` : `Enable ${plugin.name}`}
                          className={`cursor-pointer rounded p-1 transition-colors hover:bg-neutral-800 ${
                            plugin.enabled
                              ? "text-sky-300"
                              : "text-neutral-500 hover:text-white"
                          }`}
                        >
                          <Power size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditPlugin(plugin)}
                          title="Edit plugin"
                          aria-label={`Edit ${plugin.name}`}
                          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removePlugin(plugin)}
                          title="Delete plugin"
                          aria-label={`Delete ${plugin.name}`}
                          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-rose-300"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    <pre className="mt-2 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 font-mono text-[10px] text-neutral-300">
                      {plugin.payload}
                    </pre>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[9px] text-neutral-600">
                      {plugin.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-neutral-400"
                        >
                          {tag}
                        </span>
                      ))}
                      {plugin.tags.length === 0 && <span>No tags</span>}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
