import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

const OVERRIDE_KEY = "infinite.apiUrl";
let override: string | null = null;

/**
 * REST base URL. Resolution order:
 *   1. runtime override (Settings screen) — persisted in AsyncStorage
 *   2. EXPO_PUBLIC_API_URL env
 *   3. Metro packager host + :7891 (dev default; server runs on the same machine)
 */
export function getApiBase(): string {
  if (override) return override;
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const host = (Constants.expoConfig?.hostUri ?? "").split(":")[0] || "localhost";
  return `http://${host}:7891`;
}

export function getWsBase(): string {
  return getApiBase().replace(/^http/, "ws");
}

function normalizeBase(url: string | null): string | null {
  const value = url?.trim().replace(/\/+$/, "");
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : `http://${value}`;
}

export async function setApiBaseOverride(url: string | null): Promise<void> {
  override = normalizeBase(url);
  if (override) await AsyncStorage.setItem(OVERRIDE_KEY, override);
  else await AsyncStorage.removeItem(OVERRIDE_KEY);
}

export async function getApiBaseOverride(): Promise<string | null> {
  return override;
}

export async function initConfig(): Promise<void> {
  override = (await AsyncStorage.getItem(OVERRIDE_KEY)) || null;
}
