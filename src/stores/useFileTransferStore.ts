import { create } from "zustand";

type TransferMode = "upload" | "download";
export type TransferConnection = { id: number; name: string };

export interface TransferRequest {
  connection: TransferConnection;
  mode: TransferMode;
}

interface FileTransferState {
  request: TransferRequest | null;
  openUpload: (conn: TransferConnection) => void;
  openDownload: (conn: TransferConnection) => void;
  clearRequest: () => void;
}

export const useFileTransferStore = create<FileTransferState>((set) => ({
  request: null,
  openUpload: (conn) => set({ request: { connection: conn, mode: "upload" } }),
  openDownload: (conn) => set({ request: { connection: conn, mode: "download" } }),
  clearRequest: () => set({ request: null }),
}));