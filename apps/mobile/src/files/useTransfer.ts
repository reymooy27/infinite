import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { EncodingType, StorageAccessFramework, writeAsStringAsync } from "expo-file-system/legacy";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  base64ToBytes,
  bytesToBase64,
  buildSftpUrl,
  SftpSocket,
} from "@/ws/sftpClient";

const CHUNK_SIZE = 64 * 1024;
const DIR_KEY = "infinite.transferDir";
// ponytail: transfers buffer fully in memory (file bytes on upload, chunks on
// download). Fine for typical files; ceiling is multi-GB. Upgrade: stream via
// FileHandle reads and write download chunks straight to the SAF file.

export type TransferStatus = "idle" | "connecting" | "working" | "done" | "error";

export interface TransferProgress {
  done: number;
  total: number;
  label: string;
  index: number;
  count: number;
  indeterminate: boolean;
}

export interface RemoteEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
}

export interface PickedFile {
  uri: string;
  name: string;
  size: number;
}

export interface Transfer {
  currentPath: string;
  parentPath: string | null;
  entries: RemoteEntry[];
  browsing: boolean;
  browseError: string | null;
  listDirectory: (path: string) => void;

  status: TransferStatus;
  progress: TransferProgress | null;
  error: string | null;
  downloadDirectory: string | null;

  pickFiles: () => Promise<PickedFile[]>;
  startUpload: (files: PickedFile[], destPath: string) => void;
  startDownload: (paths: string[]) => Promise<void>;
  reset: () => void;
}

function mimeFor(name: string): string {
  return name.endsWith(".tar.gz") ? "application/gzip" : "application/octet-stream";
}

export function useTransfer(connectionId: number | null): Transfer {
  const [browseKey, setBrowseKey] = useState(0);
  const [currentPath, setCurrentPath] = useState(".");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);

  const [status, setStatus] = useState<TransferStatus>("idle");
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloadDirectory, setDownloadDirectory] = useState<string | null>(null);

  const browseRef = useRef<SftpSocket | null>(null);
  const pendingBrowsePath = useRef<string>(".");
  const transferRef = useRef<SftpSocket | null>(null);
  const uploadQueue = useRef<PickedFile[]>([]);
  const uploadActive = useRef<{ id: string; name: string; bytes: Uint8Array } | null>(null);
  const uploadDest = useRef("./");
  const uploadTotal = useRef(0);
  const uploadDone = useRef(0);
  const downloadQueue = useRef<string[]>([]);
  const downloadActive = useRef<{ name: string; chunks: Uint8Array[] }>({ name: "", chunks: [] });
  const downloadDir = useRef<string | null>(null);
  const downloadTotal = useRef(0);
  const downloadDone = useRef(0);

  useEffect(() => {
    void AsyncStorage.getItem(DIR_KEY).then((v) => {
      if (v) {
        downloadDir.current = v;
        setDownloadDirectory(v);
      }
    });
  }, []);

  useEffect(() => {
    if (connectionId == null) {
      setEntries([]);
      return;
    }
    const sock = new SftpSocket(buildSftpUrl(connectionId, 1), {
      onStatus: (s, m) => {
        if (s === "error") {
          setBrowseError(m || "connection failed");
          setBrowsing(false);
        }
      },
      onMessage: (msg) => {
        if (msg.type === "connected") {
          sock.send({ type: "list_request", requestPath: pendingBrowsePath.current });
        } else if (msg.type === "list_response") {
          setCurrentPath(String(msg.currentPath ?? "."));
          setParentPath((msg.parentPath as string | null) ?? null);
          setEntries((msg.entries as RemoteEntry[]) ?? []);
          setBrowsing(false);
          setBrowseError(null);
        } else if (msg.type === "list_error") {
          setBrowseError(String(msg.message ?? "Failed to list directory"));
          setBrowsing(false);
        }
      },
    });
    browseRef.current = sock;
    sock.connect();
    return () => {
      sock.close();
      browseRef.current = null;
    };
  }, [connectionId, browseKey]);

  const listDirectory = useCallback((path: string) => {
    const target = path.trim() || ".";
    pendingBrowsePath.current = target;
    setBrowsing(true);
    setBrowseError(null);
    const sock = browseRef.current;
    if (sock?.isOpen) sock.send({ type: "list_request", requestPath: target });
    else setBrowseKey((k) => k + 1);
  }, []);

  const fail = useCallback((message: string) => {
    setError(message);
    setStatus("error");
    transferRef.current?.close();
    transferRef.current = null;
  }, []);

  const beginUploadFile = useCallback(async (sock: SftpSocket) => {
    const file = uploadQueue.current.shift();
    if (!file) {
      setStatus("done");
      return;
    }
    const index = uploadDone.current + 1;
    try {
      const bytes = await new File(file.uri).bytes();
      const id = `up_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      uploadActive.current = { id, name: file.name, bytes };
      setProgress({
        done: 0,
        total: bytes.length,
        label: file.name,
        index,
        count: uploadTotal.current,
        indeterminate: false,
      });
      sock.send({
        type: "upload_start",
        uploadId: id,
        fileName: file.name,
        fileSize: bytes.length,
        destPath: uploadDest.current,
        treatDestAsDirectory: uploadTotal.current > 1,
      });
    } catch (e) {
      fail(e instanceof Error ? e.message : "Failed to read file");
    }
  }, [fail]);

  const startUpload = useCallback(
    (files: PickedFile[], destPath: string) => {
      if (connectionId == null || files.length === 0) return;
      setStatus("connecting");
      setError(null);
      setProgress(null);
      uploadQueue.current = [...files];
      uploadTotal.current = files.length;
      uploadDone.current = 0;
      uploadDest.current = destPath.trim() || "./";

      const sock = new SftpSocket(buildSftpUrl(connectionId, Date.now()), {
        onStatus: (s, m) => {
          if (s === "error") fail(m || "connection failed");
        },
        onMessage: (msg) => {
          const active = uploadActive.current;
          if (msg.type === "connected") {
            void beginUploadFile(sock);
          } else if (msg.type === "upload_ack" && active) {
            setStatus("working");
            const { bytes } = active;
            for (let off = 0; off < bytes.length; off += CHUNK_SIZE) {
              sock.send({
                type: "upload_chunk",
                uploadId: active.id,
                data: bytesToBase64(bytes.subarray(off, off + CHUNK_SIZE)),
                offset: off,
              });
            }
            sock.send({ type: "upload_end", uploadId: active.id });
          } else if (msg.type === "upload_progress" && active) {
            setProgress((p) =>
              p
                ? { ...p, done: Number(msg.bytesWritten ?? 0) }
                : p,
            );
          } else if (msg.type === "upload_complete") {
            uploadActive.current = null;
            uploadDone.current += 1;
            setProgress((p) => (p ? { ...p, done: p.total } : p));
            void beginUploadFile(sock);
          } else if (msg.type === "upload_error") {
            fail(String(msg.message ?? "Upload failed"));
          }
        },
      });
      transferRef.current = sock;
      sock.connect();
    },
    [beginUploadFile, connectionId, fail],
  );

  const writeToSaf = useCallback(async (fileName: string, bytes: Uint8Array) => {
    const dir = downloadDir.current;
    if (!dir) throw new Error("No download folder selected");
    const uri = await StorageAccessFramework.createFileAsync(dir, fileName, mimeFor(fileName));
    await writeAsStringAsync(uri, bytesToBase64(bytes), { encoding: EncodingType.Base64 });
  }, []);

  const finishDownloadFile = useCallback(async () => {
    const { name, chunks } = downloadActive.current;
    const total = chunks.reduce((sum, c) => sum + c.length, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    await writeToSaf(name || "download", merged);
    downloadActive.current = { name: "", chunks: [] };
    downloadDone.current += 1;

    const sock = transferRef.current;
    const next = downloadQueue.current.shift();
    if (!next || !sock) {
      setStatus("done");
      return;
    }
    setProgress({
      done: 0,
      total: 0,
      label: next,
      index: downloadDone.current + 1,
      count: downloadTotal.current,
      indeterminate: true,
    });
    sock.send({ type: "download_request", downloadId: `dl_${Date.now()}`, remotePath: next });
  }, [writeToSaf]);

  const startDownload = useCallback(
    async (paths: string[]) => {
      if (connectionId == null || paths.length === 0) return;
      let dir = downloadDir.current;
      if (!dir) {
        const perm = await StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!perm.granted) {
          setError("Folder permission denied");
          setStatus("error");
          return;
        }
        dir = perm.directoryUri;
        downloadDir.current = dir;
        setDownloadDirectory(dir);
        void AsyncStorage.setItem(DIR_KEY, dir);
      }

      setStatus("connecting");
      setError(null);
      setProgress(null);
      downloadQueue.current = [...paths];
      downloadTotal.current = paths.length;
      downloadDone.current = 0;

      const sock = new SftpSocket(buildSftpUrl(connectionId, Date.now()), {
        onStatus: (s, m) => {
          if (s === "error") fail(m || "connection failed");
        },
        onMessage: (msg) => {
          if (msg.type === "connected") {
            const first = downloadQueue.current.shift();
            if (!first) return;
            setProgress({
              done: 0,
              total: 0,
              label: first,
              index: downloadDone.current + 1,
              count: downloadTotal.current,
              indeterminate: true,
            });
            sock.send({ type: "download_request", downloadId: `dl_${Date.now()}`, remotePath: first });
          } else if (msg.type === "download_start") {
            downloadActive.current = { name: String(msg.fileName ?? "download"), chunks: [] };
            setStatus("working");
            setProgress((p) => ({
              done: 0,
              total: Number(msg.fileSize ?? 0),
              label: String(msg.fileName ?? p?.label ?? "download"),
              index: downloadDone.current + 1,
              count: downloadTotal.current,
              indeterminate: Boolean(msg.isArchive) || Number(msg.fileSize ?? 0) === 0,
            }));
          } else if (msg.type === "download_chunk") {
            const bytes = base64ToBytes(String(msg.data ?? ""));
            downloadActive.current.chunks.push(bytes);
            setProgress((p) =>
              p
                ? {
                    ...p,
                    done: p.done + bytes.length,
                    total: Number(msg.total ?? 0) || p.total,
                  }
                : p,
            );
          } else if (msg.type === "download_complete") {
            finishDownloadFile().catch((e) =>
              fail(e instanceof Error ? e.message : "Failed to save file"),
            );
          } else if (msg.type === "download_error") {
            fail(String(msg.message ?? "Download failed"));
          }
        },
      });
      transferRef.current = sock;
      sock.connect();
    },
    [connectionId, fail, finishDownloadFile],
  );

  const pickFiles = useCallback(async (): Promise<PickedFile[]> => {
    const res = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (res.canceled) return [];
    return (res.assets ?? []).map((a) => ({
      uri: a.uri,
      name: a.name,
      size: a.size ?? 0,
    }));
  }, []);

  const reset = useCallback(() => {
    setStatus("idle");
    setProgress(null);
    setError(null);
  }, []);

  useEffect(() => () => transferRef.current?.close(), []);

  return {
    currentPath,
    parentPath,
    entries,
    browsing,
    browseError,
    listDirectory,
    status,
    progress,
    error,
    downloadDirectory,
    pickFiles,
    startUpload,
    startDownload,
    reset,
  };
}
