import assert from "node:assert/strict";
import {
  ROLE_CAPABILITIES,
  checkAccess,
  classifyRequest,
  getCurrentRole,
  hasCapability,
  isRole,
  setCurrentRole,
} from "./access-control.js";

assert.equal(isRole("admin"), true);
assert.equal(isRole("editor"), true);
assert.equal(isRole("viewer"), true);
assert.equal(isRole("owner"), false);
assert.equal(isRole(null), false);
assert.equal(isRole(undefined), false);

assert.equal(hasCapability("viewer", "read"), true);
assert.equal(hasCapability("viewer", "write"), false);
assert.equal(hasCapability("viewer", "agent"), false);
assert.equal(hasCapability("viewer", "admin"), false);
assert.equal(hasCapability("editor", "read"), true);
assert.equal(hasCapability("editor", "write"), true);
assert.equal(hasCapability("editor", "agent"), true);
assert.equal(hasCapability("editor", "admin"), false);
assert.equal(hasCapability("admin", "admin"), true);
assert.deepEqual([...ROLE_CAPABILITIES.viewer], ["read"]);

// Read methods are always read.
assert.equal(classifyRequest("GET", "/api/projects"), "read");
assert.equal(classifyRequest("get", "/api/audit?limit=10"), "read");
assert.equal(classifyRequest("HEAD", "/api/audit"), "read");
assert.equal(classifyRequest("OPTIONS", "/api/files"), "read");

// Role switch endpoint stays reachable.
assert.equal(classifyRequest("PUT", "/api/audit/access"), "read");
assert.equal(classifyRequest("PUT", "/api/access"), "read");

// Agent endpoints.
assert.equal(classifyRequest("POST", "/api/threads/t1/run"), "agent");
assert.equal(classifyRequest("POST", "/api/threads/t1/permission/p1"), "agent");
assert.equal(classifyRequest("POST", "/api/threads/t1/interrupt"), "agent");
assert.equal(classifyRequest("POST", "/api/projects/p1/threads"), "agent");
assert.equal(classifyRequest("POST", "/api/harness/opencode/p1/start"), "agent");
assert.equal(classifyRequest("POST", "/api/opencode/p1/session"), "agent");
assert.equal(classifyRequest("GET", "/api/harness/opencode/p1/status"), "read");

// Admin-only endpoints.
assert.equal(classifyRequest("DELETE", "/api/audit"), "admin");
assert.equal(classifyRequest("DELETE", "/api/audit?all=1"), "admin");

// Ordinary mutations are write.
assert.equal(classifyRequest("PUT", "/api/projects/p1/files/write"), "write");
assert.equal(classifyRequest("POST", "/api/projects/p1/tasks"), "write");
assert.equal(classifyRequest("PATCH", "/api/connections/1"), "write");
assert.equal(classifyRequest("DELETE", "/api/projects/p1/files"), "write");

assert.deepEqual(checkAccess("viewer", "GET", "/api/projects"), {
  allowed: true,
  capability: "read",
  role: "viewer",
});
const viewerWrite = checkAccess("viewer", "PUT", "/api/files/write");
assert.equal(viewerWrite.allowed, false);
assert.equal(viewerWrite.capability, "write");
assert.ok(viewerWrite.reason?.includes("Viewer"));
assert.equal(checkAccess("viewer", "delete", "/api/audit").allowed, false);
assert.equal(checkAccess("editor", "put", "/api/files/write").allowed, true);
assert.equal(checkAccess("editor", "post", "/api/threads/t1/run").allowed, true);
assert.equal(checkAccess("editor", "delete", "/api/audit").allowed, false);
assert.equal(checkAccess("admin", "delete", "/api/audit").allowed, true);
assert.equal(checkAccess("viewer", "put", "/api/audit/access").allowed, true);

assert.equal(getCurrentRole(), "admin");
setCurrentRole("viewer");
assert.equal(getCurrentRole(), "viewer");
setCurrentRole("admin");
assert.equal(getCurrentRole(), "admin");

console.log("access-control.check: ok");
