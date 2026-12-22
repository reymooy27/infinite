import assert from "node:assert/strict";
import { taskEnv, withTaskEnv } from "./task-env.js";

const env = taskEnv({
  id: "task-1",
  name: "Fix login",
  branch: "infinite/fix-login",
  directory: "/tmp/wt/fix-login",
  port: 3102,
});
assert.equal(env.PORT, "3102");
assert.equal(env.INFINITE_TASK_ID, "task-1");
assert.equal(env.INFINITE_TASK_BRANCH, "infinite/fix-login");
assert.equal(env.INFINITE_TASK_DIR, "/tmp/wt/fix-login");

// Tasks without a reserved port omit PORT instead of shadowing it.
const noPort = taskEnv({ id: "t", name: "n", branch: "b", directory: "/d", port: null });
assert.equal("PORT" in noPort, false);

// Inherited backend PORT is dropped unless the task env sets one.
const out = withTaskEnv({ PORT: "3000", PATH: "/usr/bin", HOME: "/home/x" }, { PORT: "3102", INFINITE_TASK_ID: "t" });
assert.equal(out.PORT, "3102");
assert.equal(out.PATH, "/usr/bin");
assert.equal(out.HOME, "/home/x");
const root = withTaskEnv({ PORT: "3000", PATH: "/usr/bin" });
assert.equal("PORT" in root, false, "project-root runs must not inherit backend PORT");
assert.equal(root.PATH, "/usr/bin", "other inherited vars stay");

console.log("task-env.check: ok");
