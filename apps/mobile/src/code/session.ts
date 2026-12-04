import AsyncStorage from "@react-native-async-storage/async-storage";

export interface CodeSession {
  openPath: string | null;
  buffer: string | null;
  expanded: string[];
}

const EMPTY: CodeSession = { openPath: null, buffer: null, expanded: [] };

const key = (projectId: string) => `infinite.code.${projectId}`;

export async function loadCodeSession(projectId: string): Promise<CodeSession> {
  try {
    const raw = await AsyncStorage.getItem(key(projectId));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<CodeSession>;
    return {
      openPath: typeof parsed.openPath === "string" ? parsed.openPath : null,
      buffer: typeof parsed.buffer === "string" ? parsed.buffer : null,
      expanded: Array.isArray(parsed.expanded)
        ? parsed.expanded.filter((p): p is string => typeof p === "string")
        : [],
    };
  } catch {
    return EMPTY;
  }
}

export async function saveCodeSession(
  projectId: string,
  session: CodeSession,
): Promise<void> {
  try {
    await AsyncStorage.setItem(key(projectId), JSON.stringify(session));
  } catch {
    // non-fatal: session stays in memory for this run
  }
}
