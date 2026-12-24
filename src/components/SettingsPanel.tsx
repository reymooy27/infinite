// @ts-nocheck
import { useEffect, useState } from "react";
import {
  useSettingsStore,
  AVAILABLE_SHORTCUTS,
  decodeShortcutInput,
} from "@/stores/useSettingsStore";
import { useSSHStore } from "@/stores/useSSHStore";
import FileTransferPanel from "@/components/FileTransferPanel";
import { enablePush, disablePush, isPushEnabled } from "@/lib/push";
import { DEFAULT_ROUTER_USAGE_BASE_URL, normalizeRouterUsageBaseUrl } from "@/lib/routerUsage";
import type { TransferRequest } from "@/stores/useFileTransferStore";

interface SettingsPanelProps {
  currentPage: "root" | "terminal" | "transfer";
  onOpenTerminal: () => void;
  onOpenTransfer: () => void;
  onOpenSection?: (section: string) => void;
  transferRequest?: TransferRequest | null;
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[13px] font-medium text-neutral-100">{title}</h3>
          <p className="mt-1 text-[11px] leading-4.5 text-neutral-400">
            {description}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          onClick={() => onChange(!checked)}
          className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
            checked ? "bg-blue-600" : "bg-neutral-700"
          }`}
        >
          <span
            className={`block h-5 w-5 rounded-full bg-white transition-transform ${
              checked ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>
    </div>
  );
}

export default function SettingsPanel({
  currentPage,
  onOpenTerminal,
  onOpenTransfer,
  onOpenSection,
  transferRequest,
}: SettingsPanelProps) {
  const showTerminalShortcuts = useSettingsStore(
    (s) => s.showTerminalShortcuts,
  );
  const setShowTerminalShortcuts = useSettingsStore(
    (s) => s.setShowTerminalShortcuts,
  );
  const autoTmux = useSettingsStore((s) => s.autoTmux);
  const setAutoTmux = useSettingsStore((s) => s.setAutoTmux);
  const terminalFontSize = useSettingsStore((s) => s.terminalFontSize);
  const setTerminalFontSize = useSettingsStore((s) => s.setTerminalFontSize);
  const chatFontSize = useSettingsStore((s) => s.chatFontSize);
  const setChatFontSize = useSettingsStore((s) => s.setChatFontSize);
  const bgColor = useSettingsStore((s) => s.bgColor);
  const setBgColor = useSettingsStore((s) => s.setBgColor);
  const quickBarSlots = useSettingsStore((s) => s.quickBarSlots);
  const setQuickBarSlots = useSettingsStore((s) => s.setQuickBarSlots);
  const routerUsageBaseUrl = useSettingsStore((s) => s.routerUsageBaseUrl);
  const setRouterUsageBaseUrl = useSettingsStore((s) => s.setRouterUsageBaseUrl);
  const ninerouterApiKey = useSettingsStore((s) => s.ninerouterApiKey);
  const setNinerouterApiKey = useSettingsStore((s) => s.setNinerouterApiKey);
  const ninerouterModel = useSettingsStore((s) => s.ninerouterModel);
  const setNinerouterModel = useSettingsStore((s) => s.setNinerouterModel);

  // Push state lives in the browser (permission + SW subscription), not the store.
  const [pushOn, setPushOn] = useState(false);
  const [pushError, setPushError] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [customData, setCustomData] = useState("");
  const customSlots = quickBarSlots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.custom);

  const addCustomSlot = () => {
    const label = customLabel.trim();
    const data = decodeShortcutInput(customData);
    if (!label || !data) return;
    setQuickBarSlots([...quickBarSlots, { label, data, custom: true }]);
    setCustomLabel("");
    setCustomData("");
  };
  useEffect(() => {
    void isPushEnabled().then(setPushOn);
  }, []);

  const togglePush = async (next: boolean) => {
    setPushError("");
    if (!next) {
      await disablePush();
      setPushOn(false);
      return;
    }
    const result = await enablePush();
    if (result.ok) setPushOn(true);
    else setPushError(result.reason);
  };

  const connections = useSSHStore((s) => s.connections);
  const fetchConnections = useSSHStore((s) => s.fetchConnections);
  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  const [transferConnectionId, setTransferConnectionId] = useState<number | null>(
    transferRequest?.connection.id ?? null,
  );
  useEffect(() => {
    if (transferRequest) setTransferConnectionId(transferRequest.connection.id);
  }, [transferRequest]);
  const selectedTransferConnection =
    connections.find((c) => c.id === transferConnectionId) ?? null;

  if (currentPage === "transfer") {
    return (
      <div className="space-y-2.5 p-2.5">
        <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
          <label className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
            Connection
          </label>
          {connections.length === 0 ? (
            <p className="mt-2 text-[11px] text-neutral-500">
              No SSH connections yet.{" "}
              <button
                onClick={() => onOpenSection?.("ssh")}
                className="text-blue-400 underline transition-colors cursor-pointer hover:text-blue-300"
              >
                Add one
              </button>
            </p>
          ) : (
            <select
              value={transferConnectionId ?? ""}
              onChange={(e) =>
                setTransferConnectionId(e.target.value ? Number(e.target.value) : null)
              }
              className="mt-2 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-100 outline-none transition-colors focus:border-blue-500"
            >
              <option value="">Select a connection…</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.username}@{c.host})
                </option>
              ))}
            </select>
          )}
        </div>

        <FileTransferPanel
          key={`${selectedTransferConnection?.id ?? "none"}:${transferRequest?.mode ?? "upload"}`}
          connection={
            selectedTransferConnection
              ? { id: selectedTransferConnection.id, name: selectedTransferConnection.name }
              : null
          }
          initialMode={transferRequest?.mode ?? "upload"}
          onRequestConnection={() => onOpenSection?.("ssh")}
        />
      </div>
    );
  }

  if (currentPage === "root") {
    return (
      <div className="space-y-2.5 p-2.5">
        {[
          {
            title: "SSH Manager",
            description: "Saved SSH connections and credentials.",
            onClick: () => onOpenSection?.("ssh"),
          },
          {
            title: "Terminal",
            description:
              "Shortcut rows, tmux controls, and terminal UI options.",
            onClick: onOpenTerminal,
          },
          {
            title: "File Transfer",
            description: "Upload and download files over SSH.",
            onClick: onOpenTransfer,
          },
        ].map((item) => (
          <button
            key={item.title}
            onClick={item.onClick}
            className="flex w-full items-center justify-between rounded-lg border border-neutral-700 bg-neutral-800/70 px-3 py-2.5 text-left transition-colors cursor-pointer hover:border-neutral-600 hover:bg-neutral-800"
          >
            <div>
              <div className="text-[13px] font-medium text-neutral-100">
                {item.title}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-400">
                {item.description}
              </div>
            </div>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-neutral-500"
            >
              <path d="M9 18l6-6-6-6" />
            </svg>
          </button>
        ))}

        <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 px-3 py-2.5">
          <div className="text-[13px] font-medium text-neutral-100">
            9router usage endpoint
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-400">
            Global source for usage viewer.
          </div>
          <div className="mt-2 flex gap-2">
            <input
              value={routerUsageBaseUrl}
              onChange={(e) => setRouterUsageBaseUrl(e.target.value)}
              placeholder={DEFAULT_ROUTER_USAGE_BASE_URL}
              className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-100 outline-none transition-colors placeholder:text-neutral-500 focus:border-blue-500"
            />
            <button
              onClick={() =>
                setRouterUsageBaseUrl(DEFAULT_ROUTER_USAGE_BASE_URL)
              }
              className="shrink-0 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-300 transition-colors cursor-pointer hover:border-neutral-600 hover:text-neutral-100"
            >
              Reset
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 p-2.5 overflow-y-auto max-h-full">
      <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
        <h3 className="text-[13px] font-medium text-neutral-100">
          9router usage source
        </h3>
        <p className="mt-1 text-[11px] leading-4.5 text-neutral-400">
          Infinite server fetches usage from this 9router base URL.
        </p>
        <div className="mt-3 flex gap-2">
          <input
            value={routerUsageBaseUrl}
            onChange={(e) => setRouterUsageBaseUrl(e.target.value)}
            placeholder={DEFAULT_ROUTER_USAGE_BASE_URL}
            className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-100 outline-none transition-colors placeholder:text-neutral-500 focus:border-blue-500"
          />
          <button
            onClick={() =>
              setRouterUsageBaseUrl(DEFAULT_ROUTER_USAGE_BASE_URL)
            }
            className="shrink-0 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-300 transition-colors cursor-pointer hover:border-neutral-600 hover:text-neutral-100"
          >
            Default
          </button>
        </div>
        <p className="mt-2 text-[10px] text-neutral-500">
          Normalized: {normalizeRouterUsageBaseUrl(routerUsageBaseUrl)}
        </p>
        <p className="mt-1 text-[10px] text-neutral-500">
          Must be reachable from Infinite runtime. Local default uses port 20128.
        </p>
      </div>

      <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
        <h3 className="text-[13px] font-medium text-neutral-100">Terminal font size</h3>
        <p className="mt-1 text-[11px] leading-4.5 text-neutral-400">
          Adjust the terminal text size (8-24px).
        </p>
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={() =>
              setTerminalFontSize(Math.max(8, terminalFontSize - 1))
            }
            className="flex h-7 w-7 items-center justify-center rounded bg-neutral-700 text-sm font-medium text-neutral-200 transition-colors cursor-pointer hover:bg-neutral-600"
          >
            -
          </button>
          <span className="w-8 text-center font-mono text-sm text-neutral-200">
            {terminalFontSize}
          </span>
          <button
            onClick={() =>
              setTerminalFontSize(Math.min(24, terminalFontSize + 1))
            }
            className="flex h-7 w-7 items-center justify-center rounded bg-neutral-700 text-sm font-medium text-neutral-200 transition-colors cursor-pointer hover:bg-neutral-600"
          >
            +
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
        <h3 className="text-[13px] font-medium text-neutral-100">Chat font size</h3>
        <p className="mt-1 text-[11px] leading-4.5 text-neutral-400">
          Adjust the OpenCode conversation text size (10-24px).
        </p>
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={() =>
              setChatFontSize(Math.max(10, chatFontSize - 1))
            }
            className="flex h-7 w-7 items-center justify-center rounded bg-neutral-700 text-sm font-medium text-neutral-200 transition-colors cursor-pointer hover:bg-neutral-600"
          >
            -
          </button>
          <span className="w-8 text-center font-mono text-sm text-neutral-200">
            {chatFontSize}
          </span>
          <button
            onClick={() =>
              setChatFontSize(Math.min(24, chatFontSize + 1))
            }
            className="flex h-7 w-7 items-center justify-center rounded bg-neutral-700 text-sm font-medium text-neutral-200 transition-colors cursor-pointer hover:bg-neutral-600"
          >
            +
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
        <h3 className="text-[13px] font-medium text-neutral-100">
          Background color
        </h3>
        <p className="mt-1 text-[11px] leading-4.5 text-neutral-400">
          Choose the app background color.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {[
            "#171717",
            "#1a1a1a",
            "#0a0a0a",
            "#1e1e2e",
            "#1a1a2e",
            "#0d1117",
            "#0f1923",
            "#2d1b2e",
          ].map((c) => (
            <button
              key={c}
              onClick={() => setBgColor(c)}
              className={`h-7 w-7 rounded-full border-2 transition-all cursor-pointer ${
                bgColor === c
                  ? "scale-110 border-white"
                  : "border-transparent hover:scale-110"
              }`}
              style={{ backgroundColor: c }}
              title={c}
            />
          ))}
          <label className="relative flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-neutral-600 hover:border-neutral-400">
            <input
              type="color"
              value={bgColor}
              onChange={(e) => setBgColor(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span className="pointer-events-none text-xs leading-none text-neutral-500">
              +
            </span>
          </label>
        </div>
      </div>

      <ToggleRow
        title="Terminal button shortcuts"
        description="Show or hide on-screen terminal shortcut buttons for control keys, arrows, and enter/tab actions."
        checked={showTerminalShortcuts}
        onChange={setShowTerminalShortcuts}
      />
      <ToggleRow
        title="Auto tmux session"
        description="Automatically attach to a persistent tmux session when opening an SSH terminal."
        checked={autoTmux}
        onChange={setAutoTmux}
      />
      <div>
        <ToggleRow
          title="Push notifications"
          description="Get an OS notification when Claude Code finishes, even with this tab closed. Needs HTTPS or localhost."
          checked={pushOn}
          onChange={(v) => void togglePush(v)}
        />
        {pushError && (
          <p role="alert" className="mt-1 px-3 text-[11px] text-red-400">
            {pushError}
          </p>
        )}
      </div>
      <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
        <h3 className="text-[13px] font-medium text-neutral-100">
          Quick bar buttons
        </h3>
        <p className="mt-1 text-[11px] leading-4.5 text-neutral-400">
          Choose which terminal shortcuts appear in the quick bar.
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          {AVAILABLE_SHORTCUTS.map((s) => {
            const active = quickBarSlots.some(
              (q) => !q.custom && q.data === s.data,
            );
            return (
              <button
                key={s.label}
                onClick={() => {
                  if (active) {
                    setQuickBarSlots(
                      quickBarSlots.filter(
                        (q) => q.custom || q.data !== s.data,
                      ),
                    );
                  } else {
                    setQuickBarSlots([...quickBarSlots, s]);
                  }
                }}
                className={`rounded px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                  active
                    ? "bg-blue-600 text-white"
                    : "bg-neutral-700 text-neutral-400 hover:text-neutral-200"
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
        <div className="mt-3 border-t border-neutral-700 pt-2">
          <h4 className="text-[12px] font-medium text-neutral-200">
            Custom shortcuts
          </h4>
          <p className="mt-0.5 text-[10px] text-neutral-500">
            Add your own. Use \r for Enter, \t for Tab, \x03 for Ctrl+C.
          </p>
          <div className="mt-2 flex flex-col gap-1.5 sm:flex-row">
            <input
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              placeholder="Label"
              className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[12px] text-neutral-100 outline-none placeholder:text-neutral-500 focus:border-blue-500"
            />
            <input
              value={customData}
              onChange={(e) => setCustomData(e.target.value)}
              placeholder={"Text or keys (e.g. git status\\r)"}
              className="min-w-0 flex-[2] rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 font-mono text-[12px] text-neutral-100 outline-none placeholder:text-neutral-500 focus:border-blue-500"
            />
            <button
              type="button"
              onClick={addCustomSlot}
              disabled={!customLabel.trim() || !customData}
              className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] text-white transition-colors hover:bg-blue-500 disabled:opacity-40 cursor-pointer"
            >
              Add
            </button>
          </div>
          {customSlots.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {customSlots.map(({ slot, index }) => (
                <button
                  key={`${slot.label}-${index}`}
                  type="button"
                  onClick={() =>
                    setQuickBarSlots(
                      quickBarSlots.filter((_, i) => i !== index),
                    )
                  }
                  title="Remove custom shortcut"
                  className="inline-flex items-center gap-1 rounded bg-neutral-700 px-2 py-1 font-mono text-[11px] text-neutral-200 transition-colors hover:bg-neutral-600 cursor-pointer"
                >
                  {slot.label}
                  <span className="text-neutral-400">×</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="mt-1.5 text-[10px] text-neutral-500">
          {quickBarSlots.length} selected
        </p>
      </div>

      <div className="rounded-lg border border-neutral-700 bg-neutral-800/70 p-3">
        <h3 className="text-[13px] font-medium text-neutral-100">
          9router AI (Voice-to-Command)
        </h3>
        <p className="mt-1 text-[11px] leading-4.5 text-neutral-400">
          AI translation for voice input to Linux commands. Get your API key from{" "}
          <a
            href="https://9router.dev"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-400 hover:text-blue-300 underline"
          >
            9router.dev
          </a>
          .
        </p>
        <div className="mt-3 space-y-2">
          <div>
            <label className="text-[11px] text-neutral-400">API Key</label>
            <input
              type="password"
              value={ninerouterApiKey}
              onChange={(e) => setNinerouterApiKey(e.target.value)}
              placeholder="sk-..."
              className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-100 outline-none transition-colors placeholder:text-neutral-500 focus:border-blue-500 font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] text-neutral-400">Model</label>
            <input
              value={ninerouterModel}
              onChange={(e) => setNinerouterModel(e.target.value)}
              placeholder="gpt-4o-mini"
              className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-100 outline-none transition-colors placeholder:text-neutral-500 focus:border-blue-500 font-mono"
            />
          </div>
          <p className="text-[10px] text-neutral-500">
            Without API key, voice translation uses rule-based fallback only.
          </p>
        </div>
      </div>
    </div>
  );
}
