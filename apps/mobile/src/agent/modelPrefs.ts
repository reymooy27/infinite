import AsyncStorage from "@react-native-async-storage/async-storage";
import { getPref, setPref } from "../lib/prefs";
import type { OcCommand, OcModel } from "./opencode";

const STORAGE_KEY = "model-prefs";
const CATALOG_KEY = "infinite-pref:model-catalog";
const COMMANDS_KEY = "infinite-pref:command-catalog";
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

let cache: ModelPrefs | null = null;

async function load(): Promise<ModelPrefs> {
  if (cache) return cache;
  const parsed = await getPref<Partial<ModelPrefs>>(STORAGE_KEY, {});
  cache = {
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
  return cache;
}

async function save(): Promise<void> {
  if (cache) await setPref(STORAGE_KEY, cache);
}

// Kept locally (not synced) so the picker still works while the serve is stopped.
let catalogCache: OcModel[] | null = null;

export async function getCachedCatalog(): Promise<OcModel[]> {
  if (catalogCache) return catalogCache;
  try {
    const raw = await AsyncStorage.getItem(CATALOG_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    catalogCache = Array.isArray(parsed) ? (parsed as OcModel[]) : [];
    return catalogCache;
  } catch {
    return [];
  }
}

export async function setCachedCatalog(models: OcModel[]): Promise<void> {
  catalogCache = models.slice(0, MAX_CACHED_MODELS);
  try {
    await AsyncStorage.setItem(CATALOG_KEY, JSON.stringify(catalogCache));
  } catch {}
}

// Last known slash-command / skill list, kept locally so the `/` menu still
// lists skills while the serve is stopped (refreshed on every live load).
let commandsCache: OcCommand[] | null = null;

export async function getCachedCommands(): Promise<OcCommand[]> {
  if (commandsCache) return commandsCache;
  try {
    const raw = await AsyncStorage.getItem(COMMANDS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    commandsCache = Array.isArray(parsed) ? (parsed as OcCommand[]) : [];
    return commandsCache;
  } catch {
    return [];
  }
}

export async function setCachedCommands(commands: OcCommand[]): Promise<void> {
  commandsCache = commands.slice(0, MAX_CACHED_COMMANDS);
  try {
    await AsyncStorage.setItem(COMMANDS_KEY, JSON.stringify(commandsCache));
  } catch {}
}

export async function getBookmarks(): Promise<string[]> {
  return [...(await load()).bookmarks];
}

export async function getLastUsed(): Promise<Record<string, number>> {
  return { ...(await load()).lastUsed };
}

export async function getSelectedModel(projectId: string): Promise<SelectedModel | null> {
  return (await load()).selected[projectId] ?? null;
}

export async function setSelectedModel(
  projectId: string,
  label: string,
  variant?: string,
): Promise<void> {
  const prefs = await load();
  prefs.selected[projectId] = variant ? { label, variant } : { label };
  await save();
}

export async function getHarnessModel(
  harness: string,
): Promise<SelectedModel | null> {
  return (await load()).harnessSelected[harness] ?? null;
}

export async function setHarnessModel(
  harness: string,
  label: string,
): Promise<void> {
  const prefs = await load();
  prefs.harnessSelected[harness] = { label };
  await save();
}

export async function toggleBookmark(label: string): Promise<boolean> {
  const prefs = await load();
  const idx = prefs.bookmarks.indexOf(label);
  if (idx >= 0) {
    prefs.bookmarks.splice(idx, 1);
    await save();
    return false;
  }
  prefs.bookmarks.push(label);
  await save();
  return true;
}

export async function markModelUsed(label: string): Promise<void> {
  const prefs = await load();
  prefs.lastUsed[label] = Date.now();
  const entries = Object.entries(prefs.lastUsed);
  if (entries.length > MAX_LAST_USED) {
    entries.sort((a, b) => b[1] - a[1]);
    prefs.lastUsed = Object.fromEntries(entries.slice(0, MAX_LAST_USED));
  }
  await save();
}