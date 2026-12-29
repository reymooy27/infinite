import type { HarnessModel } from "@infinite/shared";
import { getPref, setPref } from "@/lib/prefs";
import { trimCatalogForCache } from "@/lib/catalogCache";

// Per-user model preferences for the OpenCode model picker. Values travel
// through `prefs` (server-backed, localStorage-mirrored) so the selected model,
// bookmarks, and recency follow the user across devices.
const STORAGE_KEY = "model-prefs";
const CATALOG_KEY = "model-catalog";
const COMMANDS_KEY = "command-catalog";
const MAX_LAST_USED = 100;
const MAX_CACHED_MODELS = 500;
const MAX_CACHED_COMMANDS = 500;

interface SelectedModel {
  label: string;
  variant?: string;
}

interface ModelPrefs {
  bookmarks: string[];
  lastUsed: Record<string, number>;
  selected: Record<string, SelectedModel>;
  harnessSelected: Record<string, SelectedModel>;
}

const EMPTY: ModelPrefs = {
  bookmarks: [],
  lastUsed: {},
  selected: {},
  harnessSelected: {},
};

function load(): ModelPrefs {
  const parsed = getPref<Partial<ModelPrefs>>(STORAGE_KEY, {});
  return {
    bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
    lastUsed:
      parsed.lastUsed && typeof parsed.lastUsed === "object" ? parsed.lastUsed : {},
    selected:
      parsed.selected && typeof parsed.selected === "object" ? parsed.selected : {},
    harnessSelected:
      parsed.harnessSelected && typeof parsed.harnessSelected === "object"
        ? parsed.harnessSelected
        : {},
  };
}

function save(prefs: ModelPrefs) {
  setPref(STORAGE_KEY, prefs);
}

// Last known OpenCode model catalog, persisted so the picker still works while
// the server is stopped (it is refreshed whenever a live catalog loads).
export function getCachedCatalog(): HarnessModel[] {
  const parsed = getPref<unknown>(CATALOG_KEY, null);
  return Array.isArray(parsed) ? (parsed as HarnessModel[]) : [];
}

export function setCachedCatalog(models: HarnessModel[]) {
  setPref(CATALOG_KEY, trimCatalogForCache(models, MAX_CACHED_MODELS));
}

// Last known OpenCode slash-command / skill list, persisted so the `/` menu
// still lists skills while the serve is stopped or a non-opencode harness is
// selected (refreshed whenever a live command list loads).
export interface CachedCommand {
  name: string;
  description?: string;
}

export function getCachedCommands(): CachedCommand[] {
  const parsed = getPref<CachedCommand[] | null>(COMMANDS_KEY, null);
  return Array.isArray(parsed) ? parsed : [];
}

export function setCachedCommands(commands: CachedCommand[]) {
  setPref(COMMANDS_KEY, commands.slice(0, MAX_CACHED_COMMANDS));
}

export function getBookmarks(): string[] {
  return [...load().bookmarks];
}

export function getLastUsed(): Record<string, number> {
  return { ...load().lastUsed };
}

export function getSelectedModel(projectId: string): SelectedModel | null {
  return load().selected[projectId] ?? null;
}

export function setSelectedModel(projectId: string, label: string, variant?: string) {
  const prefs = load();
  prefs.selected[projectId] = variant ? { label, variant } : { label };
  save(prefs);
}

/** Last model picked for a non-opencode harness (claude/codex), keyed by harness. */
export function getHarnessModel(harness: string): SelectedModel | null {
  return load().harnessSelected[harness] ?? null;
}

export function setHarnessModel(harness: string, label: string) {
  const prefs = load();
  prefs.harnessSelected[harness] = { label };
  save(prefs);
}

/** Toggle a model bookmark and return the new bookmarked state. */
export function toggleBookmark(label: string): boolean {
  const prefs = load();
  const idx = prefs.bookmarks.indexOf(label);
  if (idx >= 0) {
    prefs.bookmarks.splice(idx, 1);
    save(prefs);
    return false;
  }
  prefs.bookmarks.push(label);
  save(prefs);
  return true;
}

/** Record that a model was selected, so the picker can order by recency. */
export function markModelUsed(label: string) {
  const prefs = load();
  prefs.lastUsed[label] = Date.now();
  const entries = Object.entries(prefs.lastUsed);
  if (entries.length > MAX_LAST_USED) {
    entries.sort((a, b) => b[1] - a[1]);
    prefs.lastUsed = Object.fromEntries(entries.slice(0, MAX_LAST_USED));
  }
  save(prefs);
}
