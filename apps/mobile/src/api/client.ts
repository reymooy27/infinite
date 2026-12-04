import { fetch as rnFetch } from "whatwg-fetch";
import { getApiBase } from "../config";

const TIMEOUT_MS = 15000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(
  path: string,
  options?: RequestInit,
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  const url = `${getApiBase()}${path}`;
  const method = options?.method ?? "GET";
  const controller = new AbortController();
  const timer =
    timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const started = Date.now();
  console.log(`[api] -> ${method} ${url}`);
  try {
    const res = await rnFetch(url, {
      ...options,
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...options?.headers },
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    console.log(
      `[api] <- ${res.status} ${Date.now() - started}ms [${res.constructor?.name}] ${method} ${url}`,
    );
    if (!res.ok) {
      throw new ApiError(
        (body?.error as string) || `Request failed: ${res.status}`,
        res.status,
      );
    }
    return body as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const reason =
      e instanceof Error && e.name === "AbortError"
        ? `timed out after ${timeoutMs}ms`
        : e instanceof Error
          ? e.message
          : String(e);
    console.log(`[api] !! ${method} ${url} -- ${reason}`);
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const api = {
  get: <T>(path: string, timeoutMs?: number) => request<T>(path, undefined, timeoutMs),
  post: <T>(path: string, body?: unknown, timeoutMs?: number) =>
    request<T>(
      path,
      {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      },
      timeoutMs,
    ),
  put: <T>(path: string, body?: unknown, timeoutMs?: number) =>
    request<T>(
      path,
      {
        method: "PUT",
        body: body ? JSON.stringify(body) : undefined,
      },
      timeoutMs,
    ),
  patch: <T>(path: string, body?: unknown, timeoutMs?: number) =>
    request<T>(
      path,
      {
        method: "PATCH",
        body: body ? JSON.stringify(body) : undefined,
      },
      timeoutMs,
    ),
  delete: <T>(path: string, body?: unknown, timeoutMs?: number) =>
    request<T>(
      path,
      {
        method: "DELETE",
        body: body ? JSON.stringify(body) : undefined,
      },
      timeoutMs,
    ),
};
