// Shared data contracts for Infinite clients.
// Mirrors the server (server/lib/*, server/routes/*). Keep field names identical
// so responses can be passed through without mapping.

export type AuthType = "password" | "key";

export interface SSHConnection {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  createdAt: string;
}

export interface CreateConnectionInput {
  name: string;
  host: string;
  port?: number;
  username: string;
  authType?: AuthType;
  password?: string;
  privateKey?: string;
}

export interface Project {
  id: string;
  name: string;
  directory?: string | null;
  connectionId?: number | null;
  isDefault: boolean;
  lastAccessedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  directory?: string;
  connectionId?: number;
}

export interface UpdateProjectInput {
  name: string;
  directory?: string | null;
  connectionId?: number | null;
}

// A task is an isolated git worktree/branch of a project.
export interface Task {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  baseBranch: string;
  directory: string;
  port?: number | null;
  createdAt: string;
  updatedAt: string;
}

// ── Files (server/routes/files.ts) ─────────────────────────────────────────

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtime: string;
}

export interface FileListResponse {
  path: string;
  entries: FileEntry[];
}

// ── System monitor (server/lib/sysmon.ts) ──────────────────────────────────

export interface SysStats {
  os?: "posix" | "windows";
  cpu: { total: number; cores: number[] };
  load: [number, number, number];
  uptimeSec: number;
  mem: {
    totalKb: number;
    usedKb: number;
    availableKb: number;
    swapTotalKb: number;
    swapUsedKb: number;
  };
  net: { rxBytesPerSec: number; txBytesPerSec: number };
  disks: Array<{
    fs: string;
    sizeKb: number;
    usedKb: number;
    usePct: number;
    mount: string;
  }>;
  procs: Array<{
    pid: number;
    command: string;
    cpu: number;
    mem: number;
    rssKb: number;
  }>;
  ports: Array<{
    proto: string;
    port: number;
    address: string;
    pid: number | null;
    process: string;
  }>;
  vpn: {
    installed: boolean;
    running: boolean;
    tunName: string | null;
    tunIp: string | null;
    connectedSec: number;
    profile: string | null;
  };
}

export interface DiskCleanupScanEntry {
  id: string;
  sizeKb: number;
  detail?: string;
}

export interface DiskCleanupResultEntry {
  id: string;
  ok: boolean;
  message: string;
  beforeKb: number;
  afterKb: number;
  reclaimedKb: number;
}

export interface DiskCleanupRunResult {
  results: DiskCleanupResultEntry[];
  scan: DiskCleanupScanEntry[];
}

// ── VPN (server/lib/vpn.ts) ─────────────────────────────────────────────────

export interface VpnProfileEntry {
  name: string;
  managed: boolean;
  fromDir: boolean;
}

export interface VpnResult {
  ok: boolean;
  message: string;
  needsSetup?: boolean;
  setupHint?: string;
  authHint?: boolean;
}

// ── Docker (server/lib/docker.ts) ──────────────────────────────────────────

export type DockerContainerState =
  | "running"
  | "exited"
  | "paused"
  | "created"
  | "restarting"
  | "dead"
  | "removing"
  | "other";

export interface DockerContainer {
  id: string;
  names: string;
  image: string;
  status: string;
  state: DockerContainerState;
  ports: string;
  created: string;
  cpuPerc?: string;
  memUsage?: string;
  memPerc?: string;
  netIO?: string;
  blockIO?: string;
  pids?: string;
}

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  created: string;
}

export interface DockerVolume {
  name: string;
  driver: string;
  size: string;
  created: string;
}

export interface DockerNetwork {
  id: string;
  name: string;
  driver: string;
  scope: string;
}

export interface DockerPruneResult {
  containers: string;
  images: string;
  volumes: string;
  networks: string;
  buildCache: string;
}

export type DockerContainerAction =
  | "start"
  | "stop"
  | "restart"
  | "pause"
  | "unpause"
  | "remove";

// ── OpenCode (server/routes/opencode.ts, proxy after opencode's contract) ───
// Provisional shape — refined while porting src/apps/OpenCode.tsx.

export interface OcSession {
  id: string;
  title?: string;
}

export interface OcFilePart {
  type: "file";
  mime: string;
  filename?: string;
  url: string;
}

export interface OcTextPart {
  type: "text";
  text: string;
}

export type OcPart = OcTextPart | OcFilePart | { type: string; [k: string]: unknown };
