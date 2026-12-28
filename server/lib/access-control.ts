export type Role = "admin" | "editor" | "viewer";
export type Capability = "read" | "write" | "agent" | "admin";

export const ROLES: readonly Role[] = ["admin", "editor", "viewer"];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

export const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  viewer: ["read"],
  editor: ["read", "write", "agent"],
  admin: ["read", "write", "agent", "admin"],
};

export function isRole(value: unknown): value is Role {
  return value === "admin" || value === "editor" || value === "viewer";
}

export function hasCapability(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}

export function classifyRequest(methodRaw: string, pathRaw: string): Capability {
  const method = methodRaw.toUpperCase();
  const path = pathRaw.split("?")[0] || "/";
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return "read";
  }
  // Local single-user installs must always be able to switch back to admin.
  if (path === "/api/audit/access" || path === "/api/access") return "read";
  if (path === "/api/audit") {
    return method === "DELETE" ? "admin" : "write";
  }
  if (
    path === "/api/threads" ||
    path.startsWith("/api/threads/") ||
    path.startsWith("/api/harness/") ||
    path.startsWith("/api/opencode/") ||
    /^\/api\/projects\/[^/]+\/threads(?:\/|$)/.test(path)
  ) {
    return "agent";
  }
  return "write";
}

export interface AccessCheck {
  allowed: boolean;
  capability: Capability;
  role: Role;
  reason?: string;
}

export function checkAccess(
  role: Role,
  method: string,
  path: string,
): AccessCheck {
  const capability = classifyRequest(method, path);
  if (hasCapability(role, capability)) {
    return { allowed: true, capability, role };
  }
  return {
    allowed: false,
    capability,
    role,
    reason: `${ROLE_LABELS[role]} cannot perform ${capability} actions`,
  };
}

let currentRole: Role = "admin";

export function getCurrentRole(): Role {
  return currentRole;
}

export function setCurrentRole(role: Role): void {
  currentRole = role;
}
