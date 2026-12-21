import { Router, type Request, type Response } from "express";
import { logger } from "../lib/logger.js";

const router = Router();

/** Reads an SSE body until the first complete `data:` line, then closes it. */
export async function readFirstDataEvent(
  body: ReadableStream<Uint8Array>,
): Promise<string | undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let dataLines: string[] = [];
  const tryFlush = (): string | undefined => {
    if (dataLines.length === 0) return undefined;
    const combined = dataLines.join("\n");
    dataLines = [];
    try {
      JSON.parse(combined);
      return combined;
    } catch {
      return undefined;
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buf += decoder.decode();
        if (buf.trim()) {
          const tail = buf.replace(/\r$/, "");
          if (tail.startsWith("data:")) dataLines.push(tail.slice(5).trim());
        }
        return tryFlush();
      }
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, "");
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        } else if (line === "") {
          const parsed = tryFlush();
          if (parsed !== undefined) return parsed;
        }
      }
      // Handle single-line JSON data events sent without a trailing blank line yet.
      if (dataLines.length > 0) {
        const candidate = dataLines.join("\n");
        try {
          JSON.parse(candidate);
          return candidate;
        } catch {
          // Wait for remaining chunks/lines.
        }
      }
    }
  } finally {
    await reader.cancel();
  }
}

// Proxy console logs from translator service
router.get("/console-logs", async (req: Request, res: Response) => {
  const target = process.env.TRANSLATOR_CONSOLE_LOGS_URL ||
    "http://host.docker.internal:20128/api/translator/console-logs/stream";

  try {
    const response = await fetch(target, {
      signal: AbortSignal.timeout(8000),
      headers: {
        "Accept": "text/event-stream",
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`[Translator] Console logs fetch failed: ${response.status}`, { errorText });
      res.status(response.status).json({ error: `Translator service error: ${response.status}` });
      return;
    }

    // Upstream is SSE: read until the first complete `data:` line, then close.
    const line = await readFirstDataEvent(response.body!);

    if (!line) {
      res.status(502).json({ error: "Translator stream sent no data event" });
      return;
    }

    // Expect { type: "init", logs: string[] }
    try {
      res.json(JSON.parse(line));
    } catch {
      res.status(502).json({ error: "Translator sent malformed SSE payload" });
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to fetch console logs";
    logger.error("[Translator] Console logs proxy error", { error });
    res.status(502).json({ error: "Failed to reach translator service", details: error });
  }
});

export default router;