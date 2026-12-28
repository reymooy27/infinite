export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";

export interface DiagnosticItem {
  path: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  severity: DiagnosticSeverity;
  message: string;
  source: string;
  code?: string;
}

export interface DiagnosticSourceStatus {
  name: string;
  status: "ok" | "error" | "timeout" | "unavailable";
  count: number;
  durationMs?: number;
  message?: string;
}

export interface DiagnosticsResult {
  diagnostics: DiagnosticItem[];
  sources: DiagnosticSourceStatus[];
  truncated: boolean;
  generatedAt: string;
  durationMs: number;
}

export function normalizeDiagnosticPath(raw: string): string {
  return raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

export interface DiagnosticFilter {
  path?: string | null;
  severity?: "all" | DiagnosticSeverity;
  query?: string;
}

export function filterDiagnostics(
  diagnostics: DiagnosticItem[],
  filter: DiagnosticFilter = {},
): DiagnosticItem[] {
  const wantedPath = filter.path ? normalizeDiagnosticPath(filter.path) : null;
  const severity = filter.severity ?? "all";
  const query = (filter.query ?? "").trim().toLowerCase();

  return diagnostics.filter((item) => {
    if (wantedPath && normalizeDiagnosticPath(item.path) !== wantedPath) {
      return false;
    }
    if (severity !== "all" && item.severity !== severity) return false;
    if (query) {
      const haystack = `${item.path} ${item.message} ${item.source} ${item.code ?? ""}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function countDiagnostics(diagnostics: DiagnosticItem[]): {
  errors: number;
  warnings: number;
  others: number;
} {
  let errors = 0;
  let warnings = 0;
  let others = 0;
  for (const item of diagnostics) {
    if (item.severity === "error") errors += 1;
    else if (item.severity === "warning") warnings += 1;
    else others += 1;
  }
  return { errors, warnings, others };
}

export function diagnosticKey(item: DiagnosticItem): string {
  return `${item.path}:${item.line}:${item.column}:${item.source}:${item.code ?? ""}:${item.message}`;
}

export function formatDiagnosticPrompt(item: DiagnosticItem): string {
  const code = item.code ? ` [${item.code}]` : "";
  return (
    `Diagnostic (${item.severity}, ${item.source}${code}) at ${item.path}:${item.line}:${item.column}:\n` +
    `${item.message}\n\n` +
    `Please help me fix this issue.`
  );
}
