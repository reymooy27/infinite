import { runSSHCommand, type SSHConnection } from "./ssh.js";
import { detectRemoteOs, runPowerShell } from "./remote.js";

// btop-style stats gathered in ONE ssh round-trip. We read /proc twice around a
// short sleep so CPU% and net rates are real deltas (like btop), not cumulative
// counters. Everything is parsed on the server into a flat JSON the UI renders.

export interface SysStats {
  os: "posix" | "windows";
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
  disks: Array<{ fs: string; sizeKb: number; usedKb: number; usePct: number; mount: string }>;
  procs: Array<{ pid: number; command: string; cpu: number; mem: number; rssKb: number }>;
  ports: Array<{ proto: string; port: number; address: string; pid: number | null; process: string }>;
  vpn: {
    installed: boolean;
    running: boolean;
    tunName: string | null;
    tunIp: string | null;
    connectedSec: number;
    profile: string | null;
  };
}

const SLEEP_SEC = 0.6;

// One command, section-delimited. Single-quoted markers so the remote shell
// echoes them verbatim. `sortKey` picks the ps sort column so top-N is correct
// for whichever column the UI is showing (sorting client-side would only see
// the top-CPU slice and miss memory-heavy idle processes).
function buildScript(sortKey: "cpu" | "mem"): string {
  const sortFlag = sortKey === "mem" ? "-%mem" : "-%cpu";
  return [
    "echo @@STAT1", "cat /proc/stat",
    "echo @@NET1", "cat /proc/net/dev",
    `sleep ${SLEEP_SEC}`,
    "echo @@STAT2", "cat /proc/stat",
    "echo @@NET2", "cat /proc/net/dev",
    "echo @@MEM", "cat /proc/meminfo",
    "echo @@LOAD", "cat /proc/loadavg",
    "echo @@UPTIME", "cat /proc/uptime",
    "echo @@DISK", "df -Pk -x tmpfs -x devtmpfs -x squashfs 2>/dev/null",
    "echo @@PROC", `ps -eo pid,%cpu,%mem,rss,comm --sort=${sortFlag} 2>/dev/null | head -n 21`,
    // Listening sockets. `ss` is on modern distros; fall back to netstat. -p needs
    // privileges to see PID/name of *other* users' sockets, so those may be blank.
    "echo @@PORTS", "ss -tulnp 2>/dev/null || netstat -tulnp 2>/dev/null",
    // VPN probe — cheap and sudo-free so it can ride every poll. Truth is the
    // tun/tap interface; the openvpn process gives age + profile name.
    "echo @@VPN_INSTALLED", "command -v openvpn >/dev/null 2>&1 && echo YES || echo NO",
    "echo @@VPN_PROC", "ps -o pid=,etimes=,args= -C openvpn 2>/dev/null | head -n 3",
    "echo @@VPN_TUN", "ip -o addr show 2>/dev/null | awk '$2 ~ /^(tun|tap)[0-9]+$/ && $3 == \"inet\" {print $2, $4; exit}'",
  ].join("; ");
}

function splitSections(out: string): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current = "";
  for (const raw of out.split("\n")) {
    const line = raw.replace(/\r/g, "");
    const m = line.match(/^@@(\w+)$/);
    if (m) {
      current = m[1];
      sections[current] = [];
    } else if (current) {
      sections[current].push(line);
    }
  }
  return sections;
}

// cpu line fields: user nice system idle iowait irq softirq steal ...
function parseCpuLines(lines: string[]): Record<string, { total: number; idle: number }> {
  const map: Record<string, { total: number; idle: number }> = {};
  for (const line of lines) {
    if (!line.startsWith("cpu")) continue;
    const parts = line.trim().split(/\s+/);
    const label = parts[0]; // "cpu" (aggregate) or "cpu0", "cpu1", ...
    const nums = parts.slice(1).map(Number);
    if (nums.length < 5) continue;
    const total = nums.reduce((a, b) => a + b, 0);
    const idle = (nums[3] ?? 0) + (nums[4] ?? 0); // idle + iowait
    map[label] = { total, idle };
  }
  return map;
}

function cpuUsage(
  before: { total: number; idle: number } | undefined,
  after: { total: number; idle: number } | undefined,
): number {
  if (!before || !after) return 0;
  const totalD = after.total - before.total;
  const idleD = after.idle - before.idle;
  if (totalD <= 0) return 0;
  return Math.max(0, Math.min(100, ((totalD - idleD) / totalD) * 100));
}

// Sum rx (col 1) and tx (col 9) bytes across real interfaces (skip lo).
function parseNetTotals(lines: string[]): { rx: number; tx: number } {
  let rx = 0;
  let tx = 0;
  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const iface = line.slice(0, idx).trim();
    if (iface === "lo") continue;
    const cols = line.slice(idx + 1).trim().split(/\s+/).map(Number);
    if (cols.length < 9) continue;
    rx += cols[0] ?? 0;
    tx += cols[8] ?? 0;
  }
  return { rx, tx };
}

function parseMeminfo(lines: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const line of lines) {
    const m = line.match(/^(\w+):\s+(\d+)/);
    if (m) map[m[1]] = Number(m[2]);
  }
  return map;
}

export async function getSysStats(
  connection: SSHConnection,
  opts: { sort?: "cpu" | "mem" } = {},
): Promise<SysStats> {
  const os = await detectRemoteOs(connection);
  const base = os === "windows" ? await getWindowsStats(connection, opts) : await getPosixStats(connection, opts);
  return { ...base, os };
}

async function getPosixStats(
  connection: SSHConnection,
  opts: { sort?: "cpu" | "mem" } = {},
): Promise<Omit<SysStats, "os">> {
  const { stdout, code } = await runSSHCommand(connection, buildScript(opts.sort ?? "cpu"), { timeoutMs: 15000 });
  if (code !== 0 && !stdout.includes("@@STAT2")) {
    throw new Error("Failed to read system stats (is this a Linux host?)");
  }
  const s = splitSections(stdout);

  const cpu1 = parseCpuLines(s.STAT1 ?? []);
  const cpu2 = parseCpuLines(s.STAT2 ?? []);
  const coreLabels = Object.keys(cpu2)
    .filter((k) => /^cpu\d+$/.test(k))
    .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  const cores = coreLabels.map((k) => cpuUsage(cpu1[k], cpu2[k]));
  const total = cpuUsage(cpu1.cpu, cpu2.cpu);

  const net1 = parseNetTotals(s.NET1 ?? []);
  const net2 = parseNetTotals(s.NET2 ?? []);
  const net = {
    rxBytesPerSec: Math.max(0, (net2.rx - net1.rx) / SLEEP_SEC),
    txBytesPerSec: Math.max(0, (net2.tx - net1.tx) / SLEEP_SEC),
  };

  const mi = parseMeminfo(s.MEM ?? []);
  const memTotal = mi.MemTotal ?? 0;
  const memAvail = mi.MemAvailable ?? mi.MemFree ?? 0;
  const swapTotal = mi.SwapTotal ?? 0;
  const swapFree = mi.SwapFree ?? 0;
  const mem = {
    totalKb: memTotal,
    availableKb: memAvail,
    usedKb: Math.max(0, memTotal - memAvail),
    swapTotalKb: swapTotal,
    swapUsedKb: Math.max(0, swapTotal - swapFree),
  };

  const loadParts = (s.LOAD?.[0] ?? "").trim().split(/\s+/).map(Number);
  const load: [number, number, number] = [
    loadParts[0] || 0,
    loadParts[1] || 0,
    loadParts[2] || 0,
  ];

  const uptimeSec = Number((s.UPTIME?.[0] ?? "0").trim().split(/\s+/)[0]) || 0;

  // df -Pk output: Filesystem 1024-blocks Used Available Capacity Mounted-on
  const disks = (s.DISK ?? [])
    .slice(1) // drop header
    .map((line) => line.trim().split(/\s+/))
    .filter((c) => c.length >= 6)
    .map((c) => ({
      fs: c[0],
      sizeKb: Number(c[1]) || 0,
      usedKb: Number(c[2]) || 0,
      usePct: Number((c[4] || "0").replace("%", "")) || 0,
      mount: c.slice(5).join(" "),
    }))
    .filter((d) => d.sizeKb > 0);

  // ps output: PID %CPU %MEM RSS(kb) COMMAND
  const procs = (s.PROC ?? [])
    .slice(1) // drop header
    .map((line) => line.trim().split(/\s+/))
    .filter((c) => c.length >= 5 && /^\d+$/.test(c[0]))
    .map((c) => ({
      pid: Number(c[0]),
      cpu: Number(c[1]) || 0,
      mem: Number(c[2]) || 0,
      rssKb: Number(c[3]) || 0,
      command: c.slice(4).join(" "),
    }));

  return { cpu: { total, cores }, load, uptimeSec, mem, net, disks, procs, ports: parsePorts(s.PORTS ?? []), vpn: parseVpn(s) };
}

// Parse `ss -tulnp` (preferred) or `netstat -tulnp` listening sockets into a
// deduped, port-sorted list. Both tools vary in column layout, so we key off
// stable landmarks: the "LISTEN" state and the users:(("name",pid=N,...)) blob.
function parsePorts(lines: string[]): SysStats["ports"] {
  const out: SysStats["ports"] = [];
  const seen = new Set<string>();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || !/\bLISTEN\b/.test(line)) continue;
    const cols = line.split(/\s+/);
    const proto = (cols[0] || "").toLowerCase(); // tcp/tcp6/udp...
    if (!/^(tcp|udp)/.test(proto)) continue;

    // Local address:port is the column right before or containing LISTEN's row.
    // Grab the last host:port-looking token that precedes the process blob.
    const addrToken = cols.find((c, i) => i > 0 && /:\d+$/.test(c) && !c.includes("users:"));
    if (!addrToken) continue;
    const idx = addrToken.lastIndexOf(":");
    const address = addrToken.slice(0, idx) || "*";
    const port = Number(addrToken.slice(idx + 1));
    if (!port) continue;

    // Process: users:(("nginx",pid=1234,fd=6)) — ss; or  1234/nginx — netstat.
    let process = "";
    let pid: number | null = null;
    const ssMatch = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
    const netMatch = line.match(/\s(\d+)\/(\S+)\s*$/);
    if (ssMatch) {
      process = ssMatch[1];
      pid = Number(ssMatch[2]);
    } else if (netMatch) {
      pid = Number(netMatch[1]);
      process = netMatch[2];
    }

    const key = `${proto}:${address}:${port}:${pid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ proto: proto.startsWith("udp") ? "udp" : "tcp", port, address, pid, process });
  }
  return out.sort((a, b) => a.port - b.port);
}

// pid etimes args — etimes is process age, which we show as connection time
// (ponytail: not wall-clock tunnel establishment; good enough for a badge).
function parseVpn(s: Record<string, string[]>): SysStats["vpn"] {
  const installed = (s.VPN_INSTALLED?.[0] ?? "").trim() === "YES";
  let running = false;
  let connectedSec = 0;
  let profile: string | null = null;
  const proc = (s.VPN_PROC ?? []).map((l) => l.trim()).find(Boolean) ?? "";
  const m = proc.match(/^(\d+)\s+(\d+)\s+(.*)$/);
  if (m) {
    running = true;
    connectedSec = Number(m[2]) || 0;
    profile = m[3].match(/([\w.-]+)\.ovpn/)?.[1] ?? null;
  }
  const tun = (s.VPN_TUN?.[0] ?? "").trim().match(/^(\S+)\s+(\d+\.\d+\.\d+\.\d+)/);
  return {
    installed,
    running,
    tunName: tun ? tun[1] : null,
    tunIp: tun ? tun[2] : null,
    connectedSec,
    profile,
  };
}

function buildWindowsScript(sortKey: "cpu" | "mem"): string {
  const order = sortKey === "mem" ? "WorkingSet" : "PercentProcessorTime";
  const ps = [
    "$ErrorActionPreference='SilentlyContinue'",
    "Write-Output '@@CPU'",
    "Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor | ForEach-Object { Write-Output ($_.Name + '|' + $_.PercentProcessorTime) }",
    "Write-Output '@@MEM'",
    "$os = Get-CimInstance Win32_OperatingSystem",
    "Write-Output ('Total|' + $os.TotalVisibleMemorySize)",
    "Write-Output ('Free|' + $os.FreePhysicalMemory)",
    "$pf = Get-CimInstance Win32_PageFileUsage",
    "$alloc = [int](($pf | Measure-Object AllocatedBaseSize -Sum).Sum)",
    "$used = [int](($pf | Measure-Object CurrentUsage -Sum).Sum)",
    "Write-Output ('PageAlloc|' + $alloc)",
    "Write-Output ('PageUsed|' + $used)",
    "Write-Output ('Uptime|' + [int]((Get-Date) - $os.LastBootUpTime).TotalSeconds)",
    "Write-Output '@@DISK'",
    "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { Write-Output ($_.DeviceID + '|' + $_.Size + '|' + $_.FreeSpace) }",
    "Write-Output '@@PROC'",
    `Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' } | Sort-Object ${order} -Descending | Select-Object -First 20 | ForEach-Object { Write-Output ($_.IDProcess.ToString() + '|' + $_.Name + '|' + $_.PercentProcessorTime + '|' + $_.WorkingSet) }`,
    "Write-Output '@@PORTS'",
    "Get-NetTCPConnection -State Listen | ForEach-Object { Write-Output ('tcp|' + $_.LocalAddress + '|' + $_.LocalPort + '|' + $_.OwningProcess) }",
    "Get-NetUDPEndpoint | ForEach-Object { Write-Output ('udp|' + $_.LocalAddress + '|' + $_.LocalPort + '|' + $_.OwningProcess) }",
    "Write-Output '@@NET'",
    "Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface | Where-Object { $_.Name -notmatch 'Loopback' } | ForEach-Object { Write-Output ($_.BytesReceivedPersec.ToString() + '|' + $_.BytesSentPersec.ToString()) }",
  ].join("; ");
  return ps;
}

async function getWindowsStats(
  connection: SSHConnection,
  opts: { sort?: "cpu" | "mem" } = {},
): Promise<Omit<SysStats, "os">> {
  const { stdout } = await runPowerShell(connection, buildWindowsScript(opts.sort ?? "cpu"), { timeoutMs: 30000 });
  if (!stdout.includes("@@CPU")) {
    throw new Error("Failed to read Windows system stats");
  }
  return parseWindowsStats(stdout);
}

function parseWindowsStats(raw: string): Omit<SysStats, "os"> {
  const s = splitSections(raw);

  const corePairs: Array<{ idx: number; value: number }> = [];
  let cpuTotal = 0;
  for (const line of s.CPU ?? []) {
    const [name, value] = line.split("|");
    const v = Number(value) || 0;
    if (name === "_Total") cpuTotal = v;
    else if (/^\d+$/.test(name)) corePairs.push({ idx: Number(name), value: v });
  }
  corePairs.sort((a, b) => a.idx - b.idx);
  const cores = corePairs.map((c) => c.value);

  const memMap: Record<string, number> = {};
  for (const line of s.MEM ?? []) {
    const [k, v] = line.split("|");
    if (k) memMap[k] = Number(v) || 0;
  }
  const totalKb = memMap.Total || 0;
  const availableKb = memMap.Free || 0;
  const mem = {
    totalKb,
    availableKb,
    usedKb: Math.max(0, totalKb - availableKb),
    swapTotalKb: (memMap.PageAlloc || 0) * 1024,
    swapUsedKb: (memMap.PageUsed || 0) * 1024,
  };

  const disks = (s.DISK ?? [])
    .map((line) => line.split("|"))
    .filter((c) => c.length >= 3 && Number(c[1]) > 0)
    .map((c) => {
      const size = Number(c[1]);
      const free = Number(c[2]);
      return {
        fs: c[0],
        sizeKb: Math.round(size / 1024),
        usedKb: Math.round((size - free) / 1024),
        usePct: size > 0 ? Math.round(((size - free) / size) * 100) : 0,
        mount: c[0],
      };
    });

  const procs = (s.PROC ?? [])
    .map((line) => line.split("|"))
    .filter((c) => c.length >= 4 && /^\d+$/.test(c[0]))
    .map((c) => {
      const rssKb = Math.round((Number(c[3]) || 0) / 1024);
      return {
        pid: Number(c[0]),
        command: c[1],
        cpu: Number(c[2]) || 0,
        mem: totalKb > 0 ? (rssKb / totalKb) * 100 : 0,
        rssKb,
      };
    });

  const pidNames = new Map(procs.map((p) => [p.pid, p.command]));
  const seen = new Set<string>();
  const ports: SysStats["ports"] = [];
  for (const line of s.PORTS ?? []) {
    const [proto, address, port, pid] = line.split("|");
    const numericPort = Number(port);
    if (!numericPort) continue;
    const numericPid = pid ? Number(pid) : null;
    const key = `${proto}:${address}:${numericPort}:${numericPid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ports.push({
      proto: proto === "udp" ? "udp" : "tcp",
      port: numericPort,
      address: address || "*",
      pid: numericPid,
      process: numericPid ? pidNames.get(numericPid) ?? "" : "",
    });
  }
  ports.sort((a, b) => a.port - b.port);

  let rx = 0;
  let tx = 0;
  for (const line of s.NET ?? []) {
    const [r, t] = line.split("|");
    rx += Number(r) || 0;
    tx += Number(t) || 0;
  }

  return {
    cpu: { total: cpuTotal, cores },
    load: [0, 0, 0],
    uptimeSec: memMap.Uptime || 0,
    mem,
    net: { rxBytesPerSec: rx, txBytesPerSec: tx },
    disks,
    procs,
    ports,
    vpn: { installed: false, running: false, tunName: null, tunIp: null, connectedSec: 0, profile: null },
  };
}

export async function killProcess(
  connection: SSHConnection,
  pid: number,
  signal: "TERM" | "KILL" = "TERM",
): Promise<{ ok: boolean; message: string }> {
  if (!Number.isInteger(pid) || pid <= 1) {
    return { ok: false, message: "Invalid PID" };
  }
  const os = await detectRemoteOs(connection);
  const command = os === "windows"
    ? `taskkill ${signal === "KILL" ? "/F " : ""}/PID ${pid}`
    : `kill -${signal} ${pid}`;
  const { stdout, stderr, code } = await runSSHCommand(connection, command);
  if (code !== 0) {
    const detail = (stderr || stdout).trim();
    return { ok: false, message: detail || `Failed to kill ${pid}` };
  }
  return { ok: true, message: `Sent ${signal} to ${pid}` };
}
