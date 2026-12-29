import { useCallback, useEffect, useRef, useState } from "react";
import {
  FileText,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Save,
  Server,
  Settings2,
  ShieldCheck,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  buildAgentConfigUrl,
  countConfiguredRules,
  formatPolicyList,
  mcpServerEndpoint,
  missingSecretCount,
  splitPolicyList,
  totalSecretCount,
  transportLabel,
  type AgentConfigResponse,
  type McpEntry,
  type PermissionsEntry,
  type RuleEntry,
} from "@/lib/agent-config";

interface AgentConfigPanelProps {
  open: boolean;
  scopeId: string;
  onClose: () => void;
  embedded?: boolean;
}

type ConfigTab = "rules" | "mcp" | "permissions" | "secrets";

const TABS: { id: ConfigTab; label: string; icon: typeof FileText }[] = [
  { id: "rules", label: "Rules", icon: FileText },
  { id: "mcp", label: "MCP", icon: Server },
  { id: "permissions", label: "Permissions", icon: ShieldCheck },
  { id: "secrets", label: "Secrets", icon: KeyRound },
];

export default function AgentConfigPanel({
  open,
  scopeId,
  onClose,
  embedded = false,
}: AgentConfigPanelProps) {
  const [data, setData] = useState<AgentConfigResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<ConfigTab>("rules");
  const [selectedRuleId, setSelectedRuleId] = useState("");
  const [ruleDraft, setRuleDraft] = useState("");
  const [mcpDraft, setMcpDraft] = useState("");
  const [allowDraft, setAllowDraft] = useState("");
  const [denyDraft, setDenyDraft] = useState("");
  const [askDraft, setAskDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  // Drafts the user is editing. A silent refresh must never wipe them.
  const editedRef = useRef({ rule: false, mcp: false, permissions: false });
  const savingRef = useRef(false);
  savingRef.current = saving;

  const applyData = useCallback(
    (next: AgentConfigResponse, preserveDrafts = false) => {
      setData(next);
      setSelectedRuleId((current) => {
        if (next.rules.some((rule) => rule.id === current)) return current;
        return (
          next.rules.find((rule) => rule.exists)?.id ?? next.rules[0]?.id ?? ""
        );
      });
      const edited = editedRef.current;
      if (preserveDrafts && (edited.rule || edited.mcp || edited.permissions)) {
        return;
      }
      setMcpDraft(next.mcp.content);
      setAllowDraft(formatPolicyList(next.permissions.policy.allow));
      setDenyDraft(formatPolicyList(next.permissions.policy.deny));
      setAskDraft(formatPolicyList(next.permissions.policy.ask));
    },
    [],
  );

  const load = useCallback(
    async (silent = false) => {
      if (!scopeId) {
        setData(null);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const res = await api.get<AgentConfigResponse>(
          buildAgentConfigUrl(scopeId),
        );
        applyData(res, silent);
        if (!silent) setError("");
        if (!silent) setNotice("");
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : "Failed to load agent config",
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [scopeId, applyData],
  );

  useEffect(() => {
    if (!open || !scopeId) return;
    setTab("rules");
    setNotice("");
    editedRef.current = { rule: false, mcp: false, permissions: false };
    void load();
  }, [open, scopeId, load]);

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      // Polling reads the project over SSH: skip while the tab is hidden or a
      // save is in flight, and keep it slow enough to stay out of the way.
      if (typeof document !== "undefined" && document.hidden) return;
      if (savingRef.current) return;
      void load(true);
    }, 60_000);
    return () => clearInterval(timer);
  }, [open, load]);

  const selectedRule = data?.rules.find((rule) => rule.id === selectedRuleId) ?? null;

  useEffect(() => {
    if (!selectedRule) {
      setRuleDraft("");
      return;
    }
    // Never overwrite in-progress edits when the poll brings new content.
    if (editedRef.current.rule) return;
    setRuleDraft(selectedRule.content);
  }, [selectedRule?.id, selectedRule?.content]);

  const selectRule = (rule: RuleEntry) => {
    editedRef.current.rule = false;
    setSelectedRuleId(rule.id);
    setRuleDraft(rule.content);
    setNotice("");
  };

  const saveRule = async () => {
    if (!selectedRule || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await api.put<{ rule: RuleEntry }>(
        `${buildAgentConfigUrl(scopeId)}/rules`,
        { id: selectedRule.id, content: ruleDraft },
      );
      setData((current) =>
        current
          ? {
              ...current,
              rules: current.rules.map((rule) =>
                rule.id === res.rule.id ? res.rule : rule,
              ),
            }
          : current,
      );
      editedRef.current.rule = false;
      setNotice(`Saved ${res.rule.path}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save rule file");
    } finally {
      setSaving(false);
    }
  };

  const saveMcp = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await api.put<{ mcp: McpEntry }>(
        `${buildAgentConfigUrl(scopeId)}/mcp`,
        { content: mcpDraft },
      );
      setData((current) => (current ? { ...current, mcp: res.mcp } : current));
      setMcpDraft(res.mcp.content);
      editedRef.current.mcp = false;
      setNotice("Saved .mcp.json");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save MCP config");
    } finally {
      setSaving(false);
    }
  };

  const savePermissions = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await api.put<{ permissions: PermissionsEntry }>(
        `${buildAgentConfigUrl(scopeId)}/permissions`,
        {
          allow: splitPolicyList(allowDraft),
          deny: splitPolicyList(denyDraft),
          ask: splitPolicyList(askDraft),
        },
      );
      setData((current) =>
        current ? { ...current, permissions: res.permissions } : current,
      );
      setAllowDraft(formatPolicyList(res.permissions.policy.allow));
      setDenyDraft(formatPolicyList(res.permissions.policy.deny));
      setAskDraft(formatPolicyList(res.permissions.policy.ask));
      editedRef.current.permissions = false;
      setNotice("Saved permissions policy");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save permissions");
    } finally {
      setSaving(false);
    }
  };

  const mcpDirty = Boolean(data && mcpDraft !== data.mcp.content);
  const permissionsDirty = Boolean(
    data &&
      (allowDraft !== formatPolicyList(data.permissions.policy.allow) ||
        denyDraft !== formatPolicyList(data.permissions.policy.deny) ||
        askDraft !== formatPolicyList(data.permissions.policy.ask)),
  );
  const ruleDirty = Boolean(
    selectedRule && ruleDraft !== selectedRule.content,
  );

  return (
    <aside
      aria-hidden={!open}
      style={{ display: open ? undefined : "none" }}
      className={
        embedded
          ? "flex h-full w-full flex-col border-l border-neutral-800 bg-neutral-950 shadow-2xl"
          : "absolute inset-y-0 right-0 z-40 flex w-full max-w-[56rem] flex-col border-l border-neutral-800 bg-neutral-950/95 shadow-2xl backdrop-blur-md"
      }
    >
      <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
        <Settings2 size={14} className="shrink-0 text-neutral-300" />
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-neutral-100">
          Agent config
        </p>
        {data && (
          <span className="hidden shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-400 sm:inline">
            {countConfiguredRules(data.rules)} rules · {data.mcp.parsed.servers.length} MCP ·{" "}
            {totalSecretCount(data.secrets)} secret keys
          </span>
        )}
        <button
          type="button"
          onClick={() => {
            const dirty = editedRef.current;
            if (
              (dirty.rule || dirty.mcp || dirty.permissions) &&
              !window.confirm("Discard unsaved changes and reload agent config?")
            ) {
              return;
            }
            editedRef.current = { rule: false, mcp: false, permissions: false };
            void load();
          }}
          disabled={!scopeId || loading}
          title="Refresh agent config"
          aria-label="Refresh agent config"
          className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close"
          aria-label="Close agent config panel"
          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
        >
          <X size={12} />
        </button>
      </div>

      <div className="flex items-center gap-1 border-b border-neutral-800 px-2 py-1.5">
        {TABS.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => {
                setTab(entry.id);
                setNotice("");
                setError("");
              }}
              aria-pressed={active}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-colors ${
                active
                  ? "bg-neutral-800 text-white"
                  : "text-neutral-400 hover:bg-neutral-800/60 hover:text-white"
              }`}
            >
              <Icon size={11} />
              {entry.label}
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {loading && !data && (
          <div className="flex items-center justify-center py-8 text-neutral-500">
            <LoaderCircle size={14} className="mr-2 animate-spin" />
            <span className="text-xs">Loading agent config…</span>
          </div>
        )}

        {error && (
          <div className="mb-2 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
            {notice}
          </div>
        )}

        {data && tab === "rules" && (
          <div className="grid gap-2 md:grid-cols-[12rem_minmax(0,1fr)]">
            <div className="space-y-1">
              {data.rules.map((rule) => {
                const active = rule.id === selectedRuleId;
                return (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => selectRule(rule)}
                    className={`flex w-full cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors ${
                      active
                        ? "border-indigo-700/70 bg-neutral-900 text-white"
                        : "border-neutral-800 bg-neutral-900/40 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <FileText size={11} className="shrink-0 text-neutral-500" />
                    <span className="min-w-0 flex-1 truncate">{rule.label}</span>
                    <span
                      className={`shrink-0 rounded px-1 py-0.5 text-[9px] ${
                        rule.exists
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-neutral-800 text-neutral-500"
                      }`}
                    >
                      {rule.exists ? "present" : "missing"}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex min-h-[18rem] flex-col rounded-lg border border-neutral-800 bg-neutral-900/40">
              {selectedRule ? (
                <>
                  <div className="flex items-center gap-2 border-b border-neutral-800 px-2 py-1.5">
                    <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-neutral-400">
                      {selectedRule.path}
                    </span>
                    {ruleDirty && (
                      <span className="shrink-0 text-[9px] text-amber-300">
                        unsaved
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void saveRule()}
                      disabled={saving || !ruleDirty}
                      className="flex shrink-0 cursor-pointer items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-[10px] font-medium text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {saving ? (
                        <LoaderCircle size={10} className="animate-spin" />
                      ) : (
                        <Save size={10} />
                      )}
                      Save
                    </button>
                  </div>
                  <textarea
                    value={ruleDraft}
                    onChange={(e) => {
                      editedRef.current.rule = true;
                      setRuleDraft(e.target.value);
                    }}
                    spellCheck={false}
                    placeholder={`Write ${selectedRule.label} instructions for agents…`}
                    aria-label={`${selectedRule.label} content`}
                    className="min-h-[18rem] flex-1 resize-y bg-transparent px-2.5 py-2 font-mono text-[11px] leading-relaxed text-neutral-100 outline-none placeholder:text-neutral-600"
                  />
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-neutral-500">
                  Select a rule file
                </div>
              )}
            </div>
          </div>
        )}

        {data && tab === "mcp" && (
          <div className="grid gap-2 lg:grid-cols-2">
            <div className="flex min-h-[18rem] flex-col rounded-lg border border-neutral-800 bg-neutral-900/40">
              <div className="flex items-center gap-2 border-b border-neutral-800 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-neutral-400">
                  {data.mcp.path}
                </span>
                {data.mcp.parsed.error && (
                  <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] text-rose-300">
                    invalid JSON
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void saveMcp()}
                  disabled={saving || !mcpDirty}
                  className="flex shrink-0 cursor-pointer items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-[10px] font-medium text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {saving ? (
                    <LoaderCircle size={10} className="animate-spin" />
                  ) : (
                    <Save size={10} />
                  )}
                  Save
                </button>
              </div>
              <textarea
                value={mcpDraft}
                onChange={(e) => {
                  editedRef.current.mcp = true;
                  setMcpDraft(e.target.value);
                }}
                spellCheck={false}
                placeholder={'{\n  "mcpServers": {}\n}'}
                aria-label=".mcp.json content"
                className="min-h-[18rem] flex-1 resize-y bg-transparent px-2.5 py-2 font-mono text-[11px] leading-relaxed text-neutral-100 outline-none placeholder:text-neutral-600"
              />
            </div>
            <div className="space-y-2 rounded-lg border border-neutral-800 bg-neutral-900/40 p-2">
              <p className="text-[11px] font-medium text-neutral-200">
                Configured servers
              </p>
              {data.mcp.parsed.error ? (
                <p className="rounded border border-rose-500/20 bg-rose-500/10 px-2 py-1.5 text-[10px] text-rose-200">
                  {data.mcp.parsed.error}
                </p>
              ) : data.mcp.parsed.servers.length === 0 ? (
                <p className="text-[10px] text-neutral-500">
                  No MCP servers configured in .mcp.json.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.mcp.parsed.servers.map((server) => (
                    <div
                      key={server.name}
                      className="rounded-md border border-neutral-800 bg-neutral-950/50 px-2 py-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-neutral-100">
                          {server.name}
                        </span>
                        <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[9px] text-neutral-400">
                          {transportLabel(server.transport)}
                        </span>
                      </div>
                      <p className="mt-1 break-all font-mono text-[10px] text-neutral-500">
                        {mcpServerEndpoint(server)}
                      </p>
                      {server.envKeys.length > 0 && (
                        <p className="mt-1 text-[9px] text-neutral-500">
                          env keys:{" "}
                          <span className="font-mono text-neutral-400">
                            {server.envKeys.join(", ")}
                          </span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {data && tab === "permissions" && (
          <div className="space-y-2">
            <p className="text-[11px] text-neutral-500">
              Project permission policy stored in{" "}
              <span className="font-mono text-neutral-400">
                {data.permissions.path}
              </span>
              . One rule per line.
            </p>
            <div className="grid gap-2 md:grid-cols-3">
              <label className="flex flex-col rounded-lg border border-emerald-500/20 bg-emerald-500/5">
                <span className="border-b border-emerald-500/20 px-2 py-1 text-[10px] font-medium text-emerald-300">
                  Allow
                </span>
                <textarea
                  value={allowDraft}
                  onChange={(e) => {
                    editedRef.current.permissions = true;
                    setAllowDraft(e.target.value);
                  }}
                  spellCheck={false}
                  rows={10}
                  placeholder="bash(npm test)"
                  aria-label="Allowed permission rules"
                  className="min-h-[12rem] resize-y bg-transparent px-2 py-1.5 font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
                />
              </label>
              <label className="flex flex-col rounded-lg border border-amber-500/20 bg-amber-500/5">
                <span className="border-b border-amber-500/20 px-2 py-1 text-[10px] font-medium text-amber-300">
                  Ask
                </span>
                <textarea
                  value={askDraft}
                  onChange={(e) => {
                    editedRef.current.permissions = true;
                    setAskDraft(e.target.value);
                  }}
                  spellCheck={false}
                  rows={10}
                  placeholder="bash(git push)"
                  aria-label="Ask permission rules"
                  className="min-h-[12rem] resize-y bg-transparent px-2 py-1.5 font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
                />
              </label>
              <label className="flex flex-col rounded-lg border border-rose-500/20 bg-rose-500/5">
                <span className="border-b border-rose-500/20 px-2 py-1 text-[10px] font-medium text-rose-300">
                  Deny
                </span>
                <textarea
                  value={denyDraft}
                  onChange={(e) => {
                    editedRef.current.permissions = true;
                    setDenyDraft(e.target.value);
                  }}
                  spellCheck={false}
                  rows={10}
                  placeholder="bash(rm -rf *)"
                  aria-label="Denied permission rules"
                  className="min-h-[12rem] resize-y bg-transparent px-2 py-1.5 font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2">
              {data.permissions.policy.error && (
                <span className="mr-auto text-[10px] text-rose-300">
                  {data.permissions.policy.error}
                </span>
              )}
              <button
                type="button"
                onClick={() => void savePermissions()}
                disabled={saving || !permissionsDirty}
                className="flex cursor-pointer items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? (
                  <LoaderCircle size={11} className="animate-spin" />
                ) : (
                  <Save size={11} />
                )}
                Save permissions
              </button>
            </div>
          </div>
        )}

        {data && tab === "secrets" && (
          <div className="space-y-2">
            <p className="text-[11px] text-neutral-500">
              Secret key names from env files. Values are never loaded or
              displayed here. {totalSecretCount(data.secrets)} keys in{" "}
              {data.secrets.length} file{data.secrets.length === 1 ? "" : "s"}
              {missingSecretCount(data.secrets) > 0
                ? ` · ${missingSecretCount(data.secrets)} empty`
                : ""}
              .
            </p>
            {data.secrets.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-neutral-800 px-4 py-8 text-center text-neutral-500">
                <KeyRound size={22} strokeWidth={1.2} />
                <p className="text-xs text-neutral-400">No env files found</p>
                <p className="max-w-xs text-[11px] leading-snug">
                  Add a .env file in the project root to see its secret key
                  names here.
                </p>
              </div>
            ) : (
              data.secrets.map((entry) => (
                <div
                  key={entry.file}
                  className="overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/40"
                >
                  <div className="flex items-center gap-1.5 border-b border-neutral-800/70 bg-neutral-900/70 px-2 py-1.5">
                    <KeyRound size={11} className="shrink-0 text-amber-300" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-neutral-200">
                      {entry.file}
                    </span>
                    <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[9px] text-neutral-400">
                      {entry.keys.length} keys
                    </span>
                  </div>
                  {entry.keys.length === 0 ? (
                    <p className="px-2 py-2 text-[10px] text-neutral-500">
                      No keys found in this file.
                    </p>
                  ) : (
                    <div className="divide-y divide-neutral-800/50">
                      {entry.keys.map((secret) => (
                        <div
                          key={secret.key}
                          className="flex items-center gap-2 px-2 py-1"
                        >
                          <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-neutral-300">
                            {secret.key}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] ${
                              secret.hasValue
                                ? "bg-emerald-500/10 text-emerald-300"
                                : "bg-amber-500/10 text-amber-300"
                            }`}
                          >
                            {secret.hasValue ? "set" : "empty"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {data && (
          <p className="mt-2 truncate px-0.5 font-mono text-[9px] text-neutral-600">
            {data.directory}
          </p>
        )}
      </div>
    </aside>
  );
}
