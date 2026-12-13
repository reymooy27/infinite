import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

export interface IncomingAttachment {
  name?: unknown;
  mime?: unknown;
  dataUrl?: unknown;
}

export interface MaterializedAttachments {
  dir: string | null;
  paths: string[];
  note: string;
}

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 4;

function safeName(raw: unknown, index: number): string {
  const base = typeof raw === "string" ? path.basename(raw) : "";
  const cleaned = base.replace(/[^\w.\- ]+/g, "_").trim();
  return cleaned || `attachment-${index}`;
}

function decodeDataUrl(dataUrl: string): Buffer | null {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return null;
  const header = dataUrl.slice(0, comma);
  if (!header.includes(";base64")) return null;
  try {
    return Buffer.from(dataUrl.slice(comma + 1), "base64");
  } catch {
    return null;
  }
}

// Writes harness attachments to a per-run temp dir and returns a prompt note
// naming their absolute paths, since claude/codex read files through their
// workspace tools rather than accepting file blobs on the CLI.
export function materializeAttachments(input: unknown): MaterializedAttachments {
  const list = Array.isArray(input) ? (input as IncomingAttachment[]).slice(0, MAX_FILES) : [];
  const written: string[] = [];
  let dir: string | null = null;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const dataUrl = typeof item?.dataUrl === "string" ? item.dataUrl : "";
    if (!dataUrl) continue;
    const buf = decodeDataUrl(dataUrl);
    if (!buf || buf.length === 0 || buf.length > MAX_FILE_BYTES) continue;
    if (!dir) {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), `infinite-att-${randomUUID().slice(0, 8)}-`));
    }
    const dest = path.join(dir, safeName(item.name, i));
    try {
      fs.writeFileSync(dest, buf);
      written.push(dest);
    } catch {
      /* skip unreadable */
    }
  }
  const note =
    written.length > 0
      ? `Attached files (read them with your file tools):\n${written.map((p) => `- ${p}`).join("\n")}\n\n`
      : "";
  return { dir, paths: written, note };
}

export function cleanupAttachments(dir: string | null): void {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
}
