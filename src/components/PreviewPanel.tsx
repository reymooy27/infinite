import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ExternalLink,
  Globe,
  LoaderCircle,
  MonitorPlay,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  buildPreviewQuery,
  formatPreviewStatus,
  parsePreviewPort,
  previewStatusDotClass,
  previewUrlCandidates,
  shouldPollPreview,
  type PreviewListResponse,
  type PreviewServerInfo,
} from "@/lib/preview";

interface PreviewPanelProps {
  open: boolean;
  scopeId: string;
  connectionId?: number;
  directory?: string;
  onClose: () => void;
  /** When true, omits aside positioning/background — for use inside the workspace inspector. */
  embedded?: boolean;
}

export default function PreviewPanel({
  open,
  scopeId,
  connectionId,
  directory,
  onClose,
  embedded = false,
}: PreviewPanelProps) {
  const [data, setData] = useState<PreviewListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [command, setCommand] = useState("");
  const [port, setPort] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [embedId, setEmbedId] = useState<string | null>(null);
  const [embedNonce, setEmbedNonce] = useState(0);
  // Which of the candidate URLs this browser can actually reach.
  const [embedUrl, setEmbedUrl] = useState<string | null>(null);
  const hostname = window.location.hostname;
  const commandTouchedRef = useRef(false);
  const portTouchedRef = useRef(false);
  const scopeKey = `${scopeId}:${connectionId ?? "local"}:${directory ?? ""}`;
  const lastScopeKeyRef = useRef(scopeKey);

  const query = useMemo(
    () => buildPreviewQuery({ connectionId, directory }),
    [connectionId, directory],
  );

  const load = useCallback(
    async (silent = false) => {
      if (!scopeId) {
        setData(null);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const body = await api.get<PreviewListResponse>(
          `/api/projects/${encodeURIComponent(scopeId)}/preview${query}`,
        );
        setData(body);
        if (!silent) setError("");
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "Failed to load preview servers");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [scopeId, query],
  );

  useEffect(() => {
    if (!open || !scopeId) return;
    void load();
  }, [open, scopeId, load]);

  useEffect(() => {
    if (lastScopeKeyRef.current === scopeKey) return;
    lastScopeKeyRef.current = scopeKey;
    commandTouchedRef.current = false;
    portTouchedRef.current = false;
    setCommand("");
    setPort("");
    setEmbedId(null);
    setError("");
    setData(null);
  }, [scopeKey]);

  useEffect(() => {
    const detected = data?.detected;
    if (!detected) return;
    if (!commandTouchedRef.current && detected.command) {
      setCommand(detected.command);
    }
    if (!portTouchedRef.current) {
      setPort(
        detected.port
          ? String(detected.port)
          : detected.project === "android"
            ? ""
            : "3000",
      );
    }
  }, [data?.detected]);

  useEffect(() => {
    if (!open || !data || !shouldPollPreview(data.servers)) return;
    const timer = setInterval(() => {
      void load(true);
    }, 2500);
    return () => clearInterval(timer);
  }, [open, data, load]);

  const handleStart = async () => {
    if (!scopeId || starting) return;
    const portValue = parsePreviewPort(port);
    if (port.trim() && !portValue) {
      setError("Enter a valid port (1–65535)");
      return;
    }
    setStarting(true);
    setError("");
    try {
      const started = await api.post<PreviewServerInfo>(
        `/api/projects/${encodeURIComponent(scopeId)}/preview${query}`,
        {
          command: command.trim(),
          port: portValue ?? undefined,
          connectionId,
          directory,
        },
      );
      setEmbedId(started.id);
      setEmbedNonce((n) => n + 1);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start preview server");
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async (server: PreviewServerInfo) => {
    if (busyId) return;
    setBusyId(server.id);
    setError("");
    try {
      await api.delete(
        `/api/projects/${encodeURIComponent(scopeId)}/preview/${encodeURIComponent(server.id)}${query}`,
      );
      if (embedId === server.id) setEmbedId(null);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to stop preview server");
    } finally {
      setBusyId(null);
    }
  };

  const handleRestart = async (server: PreviewServerInfo) => {
    if (busyId) return;
    setBusyId(server.id);
    setError("");
    try {
      const restarted = await api.post<PreviewServerInfo>(
        `/api/projects/${encodeURIComponent(scopeId)}/preview/${encodeURIComponent(server.id)}/restart${query}`,
      );
      setEmbedId(restarted.id);
      setEmbedNonce((n) => n + 1);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restart preview server");
    } finally {
      setBusyId(null);
    }
  };

  const servers = data?.servers ?? [];
  const embeddedServer = embedId
    ? servers.find(
        (server) => server.id === embedId && server.status === "running" && server.url,
      ) ?? null
    : null;

  const { url, directUrl, browserPort } = embeddedServer ?? {};
  useEffect(() => {
    setEmbedUrl(null);
    if (browserPort) return;
    const candidates = previewUrlCandidates({ url: url ?? null, directUrl });
    if (candidates.length === 0) {
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const probe = async (url: string) => {
      try {
        await fetch(url, {
          mode: "no-cors",
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]),
        });
        return true;
      } catch {
        return false;
      }
    };
    const selectUrl = async () => {
      for (const url of candidates) {
        const ok = await probe(url);
        if (cancelled) return;
        if (ok) {
          setEmbedUrl(url);
          return;
        }
      }
      if (!cancelled) setEmbedUrl(candidates[0]);
    };
    void selectUrl();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [embeddedServer?.id, url, directUrl, browserPort, embedNonce]);

  const embedAddress = embeddedServer ? previewUrlCandidates(embeddedServer, hostname)[0] : undefined;
  const embedSrc = browserPort
    ? (embeddedServer?.browserReady ? embedAddress : undefined)
    : embedUrl ?? embedAddress;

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
        <Globe size={14} className="shrink-0 text-neutral-300" />
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-neutral-100">
          Preview
        </p>
        {servers.length > 0 && (
          <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-400">
            {servers.filter((s) => s.status === "running" || s.status === "starting").length}
            /{servers.length} active
          </span>
        )}
        <button
          type="button"
          onClick={() => void load()}
          disabled={!scopeId || loading}
          title="Refresh preview servers"
          aria-label="Refresh preview servers"
          className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close"
          aria-label="Close preview panel"
          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
        >
          <X size={12} />
        </button>
      </div>

      <div className="space-y-2 border-b border-neutral-800 px-2 py-2">
        <div className="flex items-center gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1">
            <Terminal size={11} className="shrink-0 text-neutral-500" />
            <input
              value={command}
              onChange={(e) => {
                commandTouchedRef.current = true;
                setCommand(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleStart();
              }}
              placeholder={data?.detected.command ?? "npm run dev"}
              aria-label="Preview command"
              className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
            />
          </div>
          <input
            value={port}
            onChange={(e) => {
              portTouchedRef.current = true;
              setPort(e.target.value.replace(/[^\d]/g, ""));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleStart();
            }}
            placeholder="Port (optional)"
            inputMode="numeric"
            aria-label="Preview port"
            className="w-16 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-center font-mono text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-sky-600"
          />
          <button
            type="button"
            onClick={() => void handleStart()}
            disabled={!scopeId || starting || !command.trim()}
            title="Start preview server"
            className="flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            {starting ? (
              <LoaderCircle size={11} className="animate-spin" />
            ) : (
              <Play size={11} />
            )}
            Start
          </button>
        </div>
        <p className="px-0.5 text-[10px] leading-snug text-neutral-500">
          {data?.detected.command
            ? `Detected${data.detected.project ? ` (${data.detected.project})` : ""}: ${data.detected.command}`
            : "No preview command detected in package.json, Cargo.toml, go.mod or Gradle files — enter a command."}
          {data?.detected.scripts.length
            ? ` · scripts: ${data.detected.scripts.slice(0, 6).join(", ")}`
            : ""}
        </p>
        {error && (
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200">
            {error}
          </div>
        )}
      </div>

      {embeddedServer && (
        <div className="flex min-h-0 flex-1 flex-col border-b border-neutral-800">
          <div className="flex items-center gap-1.5 border-b border-neutral-800 bg-neutral-900/60 px-2 py-1">
            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-neutral-400">
              {embedAddress}
            </span>
            <button
              type="button"
              onClick={() => setEmbedNonce((n) => n + 1)}
              title="Reload preview"
              aria-label="Reload preview"
              className="cursor-pointer rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
            >
              <RefreshCw size={11} />
            </button>
            <button
              type="button"
              onClick={() => window.open(embedSrc ?? embedAddress, "_blank", "noopener,noreferrer")}
              title="Open in new tab"
              aria-label="Open preview in new tab"
              className="cursor-pointer rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
            >
              <ExternalLink size={11} />
            </button>
            <button
              type="button"
              onClick={() => setEmbedId(null)}
              title="Close preview"
              aria-label="Close embedded preview"
              className="cursor-pointer rounded p-1 text-neutral-500 hover:bg-neutral-800 hover:text-white"
            >
              <X size={11} />
            </button>
          </div>
          {embedSrc ? (
            <iframe
              key={`${embeddedServer.id}:${embedNonce}`}
              src={embedSrc}
              title={`Preview ${embeddedServer.name}`}
              className="min-h-0 w-full flex-1 border-0 bg-white"
            />
          ) : (
            <div role="status" className="flex flex-1 items-center justify-center p-3 text-xs text-neutral-400">
              Waiting for the preview server…
            </div>
          )}
        </div>
      )}

      <div
        className={`min-h-0 overflow-y-auto ${
          embeddedServer ? "max-h-[45%] shrink-0" : "flex-1"
        }`}
      >
        {loading && !data && (
          <div className="flex items-center justify-center py-8 text-neutral-500">
            <LoaderCircle size={14} className="mr-2 animate-spin" />
            <span className="text-xs">Loading preview servers…</span>
          </div>
        )}

        {data && servers.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-neutral-500">
            <MonitorPlay size={24} strokeWidth={1.2} />
            <p className="text-xs text-neutral-400">No preview servers running</p>
            <p className="max-w-xs text-[11px] leading-snug">
              Start the detected dev command or enter your own. Remote projects open a
              local SSH tunnel automatically.
            </p>
          </div>
        )}

        {servers.length > 0 && (
          <div className="space-y-2 p-2">
            {servers.map((server) => {
              const active = server.status === "running" || server.status === "starting";
              const busy = busyId === server.id;
              return (
                <div
                  key={server.id}
                  className="overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/40"
                >
                  <div className="flex items-center gap-1.5 border-b border-neutral-800/70 bg-neutral-900/70 px-2 py-1.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${previewStatusDotClass(server.status)}`}
                    />
                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-neutral-200">
                      {server.name}
                    </span>
                    <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[9px] text-neutral-400">
                      {formatPreviewStatus(server.status)}
                    </span>
                    {server.remote && (
                      <span className="shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] text-indigo-300">
                        SSH
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 text-[10px] text-neutral-500">
                    <span className="min-w-0 max-w-full truncate font-mono text-neutral-400">
                      {server.command}
                    </span>
                    {server.url && (
                      <span className="min-w-0 max-w-full truncate font-mono text-sky-400/80">
                        {previewUrlCandidates(server, hostname)[0] ?? server.url}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
                    {active ? (
                      <button
                        type="button"
                        onClick={() => void handleStop(server)}
                        disabled={busy}
                        title="Stop preview server"
                        className="flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
                      >
                        {busy ? (
                          <LoaderCircle size={10} className="animate-spin" />
                        ) : (
                          <Square size={10} />
                        )}
                        Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRestart(server)}
                        disabled={busy}
                        title="Start preview server again"
                        className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
                      >
                        {busy ? (
                          <LoaderCircle size={10} className="animate-spin" />
                        ) : (
                          <Play size={10} />
                        )}
                        Start
                      </button>
                    )}
                    {active && (
                      <button
                        type="button"
                        onClick={() => void handleRestart(server)}
                        disabled={busy}
                        title="Restart preview server"
                        className="flex items-center gap-1 rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCw size={10} />
                        Restart
                      </button>
                    )}
                    {server.url && server.status === "running" && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEmbedId(server.id);
                            setEmbedNonce((n) => n + 1);
                          }}
                          title="Show embedded preview"
                          className="flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300 transition-colors hover:bg-sky-500/20 cursor-pointer"
                        >
                          <MonitorPlay size={10} />
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            window.open(
                              previewUrlCandidates(server, hostname)[0] ?? server.url ?? "",
                              "_blank",
                              "noopener,noreferrer",
                            )
                          }
                          title="Open preview in new tab"
                          className="flex items-center gap-1 rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white cursor-pointer"
                        >
                          <ExternalLink size={10} />
                          Open
                        </button>
                      </>
                    )}
                  </div>
                  {server.error && (
                    <div className="mx-2 mb-2 rounded border border-rose-500/20 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-200">
                      {server.error}
                    </div>
                  )}
                  <pre className="max-h-36 overflow-auto border-t border-neutral-800/70 bg-neutral-950/70 px-2 py-1.5 font-mono text-[10px] leading-snug text-neutral-400">
                    {server.logs.length > 0
                      ? server.logs.join("\n")
                      : "No logs yet."}
                  </pre>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
