import { create } from "zustand";
import { API_BASE } from "@/lib/api";
import type { DiagnosticsResult } from "@/lib/diagnostics";

export interface ScopeDiagnosticsState {
  result: DiagnosticsResult | null;
  loading: boolean;
  error: string | null;
  fetchedAt: number;
}

interface DiagnosticsStoreState {
  byScope: Record<string, ScopeDiagnosticsState>;
  load: (
    scopeId: string,
    options?: { connectionId?: number; refresh?: boolean },
  ) => Promise<void>;
  invalidate: (scopeId?: string) => void;
}

const CLIENT_TTL_MS = 8_000;
const inflight = new Map<string, Promise<void>>();

export const useDiagnosticsStore = create<DiagnosticsStoreState>((set, get) => ({
  byScope: {},

  load: async (scopeId, options = {}) => {
    if (!scopeId) return;
    const existing = get().byScope[scopeId];
    if (
      !options.refresh &&
      existing?.result &&
      Date.now() - existing.fetchedAt < CLIENT_TTL_MS &&
      !existing.error
    ) {
      return;
    }
    const inflightKey = `${scopeId}:${options.refresh ? "refresh" : "normal"}`;
    const pending = inflight.get(inflightKey);
    if (pending) return pending;

    const run = (async () => {
      set((state) => ({
        byScope: {
          ...state.byScope,
          [scopeId]: {
            result: state.byScope[scopeId]?.result ?? null,
            loading: true,
            error: null,
            fetchedAt: state.byScope[scopeId]?.fetchedAt ?? 0,
          },
        },
      }));
      try {
        const params = new URLSearchParams();
        if (options.connectionId !== undefined) {
          params.set("connectionId", String(options.connectionId));
        }
        if (options.refresh) params.set("refresh", "true");
        const query = params.toString();
        const res = await fetch(
          `${API_BASE}/api/projects/${encodeURIComponent(scopeId)}/diagnostics${query ? `?${query}` : ""}`,
          { cache: "no-store" },
        );
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || `Request failed: ${res.status}`);
        }
        set((state) => ({
          byScope: {
            ...state.byScope,
            [scopeId]: {
              result: body as DiagnosticsResult,
              loading: false,
              error: null,
              fetchedAt: Date.now(),
            },
          },
        }));
      } catch (error) {
        set((state) => ({
          byScope: {
            ...state.byScope,
            [scopeId]: {
              result: state.byScope[scopeId]?.result ?? null,
              loading: false,
              error:
                error instanceof Error ? error.message : "Diagnostics failed",
              fetchedAt: state.byScope[scopeId]?.fetchedAt ?? 0,
            },
          },
        }));
      }
    })();

    inflight.set(inflightKey, run);
    try {
      await run;
    } finally {
      if (inflight.get(inflightKey) === run) inflight.delete(inflightKey);
    }
  },

  invalidate: (scopeId) => {
    if (!scopeId) {
      set({ byScope: {} });
      return;
    }
    set((state) => {
      const next = { ...state.byScope };
      delete next[scopeId];
      return { byScope: next };
    });
  },
}));
