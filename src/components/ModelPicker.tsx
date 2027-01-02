import { useEffect, useMemo, useState } from "react";
import { Check, Search, Star, Wrench, X } from "lucide-react";
import { getBookmarks, getLastUsed, toggleBookmark } from "@/lib/modelPrefs";
import {
  HARNESS_IDS,
  HARNESS_LABELS,
  type HarnessId,
  type HarnessModel,
} from "@infinite/shared";

interface ModelPickerProps {
  models: HarnessModel[];
  loading?: boolean;
  error?: string | null;
  selected: HarnessModel | null;
  onSelect: (model: HarnessModel) => void;
  selectedVariant?: string;
  onSelectVariant?: (variant: string | undefined) => void;
  onClose: () => void;
  harness?: HarnessId;
  onSelectHarness?: (harness: HarnessId) => void;
  harnesses?: readonly HarnessId[];
}

function fmtContext(n?: number): string {
  if (!n) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

export default function ModelPicker({
  models,
  loading,
  error,
  selected,
  onSelect,
  selectedVariant,
  onSelectVariant,
  onClose,
  harness = "opencode",
  onSelectHarness,
  harnesses = HARNESS_IDS,
}: ModelPickerProps) {
  const [query, setQuery] = useState("");
  const [bookmarks, setBookmarks] = useState<string[]>(() => getBookmarks());
  const lastUsed = useMemo(() => getLastUsed(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const bookmarked = useMemo(() => new Set(bookmarks), [bookmarks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? models.filter(
          (m) =>
            m.label.toLowerCase().includes(q) ||
            (m.name ?? "").toLowerCase().includes(q) ||
            m.providerName.toLowerCase().includes(q),
        )
      : models;
    return [...list].sort((a, b) => {
      const aSelected = selected?.label === a.label;
      const bSelected = selected?.label === b.label;
      if (aSelected !== bSelected) return aSelected ? -1 : 1;

      const aBookmarked = bookmarked.has(a.label);
      const bBookmarked = bookmarked.has(b.label);
      if (aBookmarked !== bBookmarked) return aBookmarked ? -1 : 1;

      const aLast = lastUsed[a.label] ?? 0;
      const bLast = lastUsed[b.label] ?? 0;
      if (aLast !== bLast) return bLast - aLast;

      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.providerName.localeCompare(b.providerName) || a.label.localeCompare(b.label);
    });
  }, [models, query, selected, bookmarks, lastUsed]);

  const onToggleBookmark = (label: string) => {
    const bookmarked = toggleBookmark(label);
    setBookmarks((prev) =>
      bookmarked ? [...prev, label] : prev.filter((item) => item !== label),
    );
  };

  return (
    <div className="fixed inset-0 z-[10020] flex items-start justify-center p-4 pt-16">
      <button
        type="button"
        aria-label="Close model picker"
        className="absolute inset-0 bg-black/55"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Select model"
        className="relative z-[10021] flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-900/95 shadow-2xl backdrop-blur-md"
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
          <Search size={14} className="shrink-0 text-neutral-500" />
<input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${models.length} models...`}
            className="min-w-0 flex-1 bg-transparent text-sm text-neutral-100 outline-none placeholder:text-neutral-600"
          />
          <button
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200 cursor-pointer"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>

        {onSelectHarness && (
          <div className="flex shrink-0 items-center gap-1 border-b border-neutral-800 px-2 py-1.5">
            {harnesses.map((h) => (
              <button
                key={h}
                onClick={() => {
                  if (h === harness) return;
                  onSelectHarness(h);
                }}
                className={`rounded-md px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
                  harness === h
                    ? "bg-neutral-800 text-neutral-100"
                    : "text-neutral-500 hover:text-neutral-300"
                }`}
              >
                {HARNESS_LABELS[h]}
              </button>
            ))}
          </div>
        )}

        {error && (
          <p role="status" className="px-4 py-2 text-xs text-amber-300">{error}</p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto py-1" aria-busy={loading}>
          {loading && (
            <p role="status" className="px-4 py-6 text-center text-xs text-neutral-400">
              Loading {HARNESS_LABELS[harness]} models…
            </p>
          )}
          {filtered.length === 0 ? (
            loading ? null : (
              <div className="px-4 py-6 text-center text-xs text-neutral-500">
                {models.length === 0 ? "No models available." : "No models match your search."}
              </div>
            )
          ) : (
            filtered.map((m) => {
              const active = selected?.label === m.label;
              const isBookmarked = bookmarked.has(m.label);
              return (
                <div
                  key={m.label}
                  className={`flex w-full items-center transition-colors ${
                    active ? "bg-neutral-800" : "hover:bg-neutral-800/60"
                  }`}
                >
                  <button
                    onClick={() => {
                      onSelect(m);
                      if ((m.variants?.length ?? 0) === 0) onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left cursor-pointer"
                  >
                    <Check
                      size={13}
                      className={`shrink-0 ${active ? "text-emerald-400" : "text-transparent"}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm text-neutral-100">
                          {m.name || m.modelID}
                        </span>
                        {m.isDefault && (
                          <span className="shrink-0 rounded bg-amber-400/15 px-1 py-px text-[9px] uppercase tracking-wide text-amber-300">
                            default
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 truncate text-[10px] text-neutral-500">
                        <span className="truncate">{m.providerName}</span>
                        {m.context ? <span>· {fmtContext(m.context)} ctx</span> : null}
                        {m.toolcall ? (
                          <span className="inline-flex items-center gap-0.5">
                            · <Wrench size={9} /> tools
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="shrink-0 truncate font-mono text-[10px] text-neutral-600">
                      {m.modelID}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(m.label)}
                    aria-label={
                      isBookmarked ? `Remove bookmark ${m.label}` : `Bookmark ${m.label}`
                    }
                    aria-pressed={isBookmarked}
                    title={isBookmarked ? "Remove bookmark" : "Bookmark model"}
                    className="mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-700 hover:text-neutral-200 cursor-pointer"
                  >
                    <Star
                      size={13}
                      className={
                        isBookmarked ? "fill-amber-400 text-amber-400" : "text-neutral-600"
                      }
                    />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {selected && (selected.variants?.length ?? 0) > 0 && onSelectVariant && (
          <div className="shrink-0 border-t border-neutral-800 px-3 py-2">
            <div className="mb-1.5 text-[10px] uppercase tracking-wide text-neutral-500">
              Variant
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => {
                  onSelectVariant(undefined);
                  onClose();
                }}
                className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                  !selectedVariant
                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                    : "border-neutral-700 text-neutral-300 hover:bg-neutral-800"
                }`}
              >
                default
              </button>
              {selected.variants?.map((variant) => (
                <button
                  key={variant}
                  onClick={() => {
                    onSelectVariant(variant);
                    onClose();
                  }}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                    selectedVariant === variant
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                      : "border-neutral-700 text-neutral-300 hover:bg-neutral-800"
                  }`}
                >
                  {variant}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
