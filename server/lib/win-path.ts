/**
 * Windows OpenSSH's SFTP subsystem exposes drives as POSIX-style paths
 * (`/C:/Users/me`). Shells need `C:/Users/me`. PowerShell accepts forward
 * slashes, so converting backslashes to `/` is enough.
 *
 * Kept dependency-free so both ssh.ts and remote.ts can use it without a cycle.
 */
export function fromSftpPath(p: string): string {
  const m = /^\/([A-Za-z]:[\\/].*)$/.exec(p);
  const win = m ? m[1] : p;
  return /^[A-Za-z]:[\\/]/.test(win) ? win.replace(/\\/g, "/") : win;
}