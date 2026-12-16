import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import type { OcFilePart } from "./opencode";

export interface DraftAttachment {
  name: string;
  mime: string;
  dataUrl: string;
}

export const MAX_ATTACH = 4;
const MAX_BYTES = 4 * 1024 * 1024;

export async function pickAttachments(
  room: number,
): Promise<{ files: DraftAttachment[]; error?: string }> {
  if (room <= 0) return { files: [], error: `Max ${MAX_ATTACH} attachments.` };
  const res = await DocumentPicker.getDocumentAsync({
    type: "*/*",
    copyToCacheDirectory: true,
    multiple: true,
  });
  if (res.canceled) return { files: [] };
  const files: DraftAttachment[] = [];
  let error: string | undefined;
  for (const a of (res.assets ?? []).slice(0, room)) {
    if ((a.size ?? 0) > MAX_BYTES) {
      error = `${a.name}: larger than ${MAX_BYTES >> 20}MB`;
      continue;
    }
    const mime = a.mimeType || "application/octet-stream";
    try {
      const b64 = await new File(a.uri).base64();
      files.push({ name: a.name, mime, dataUrl: `data:${mime};base64,${b64}` });
    } catch {
      error = `${a.name}: could not read file`;
    }
  }
  return { files, error };
}

export function attachmentParts(list: DraftAttachment[]): OcFilePart[] {
  return list.map((a) => ({
    type: "file",
    mime: a.mime,
    filename: a.name,
    url: a.dataUrl,
  }));
}
