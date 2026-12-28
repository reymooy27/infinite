import assert from "node:assert/strict";
import http from "node:http";
import { HARNESS_IDS, HARNESS_REGISTRY } from "./harness-registry.js";
import { PROXY_SESSION_RENAME } from "./harness-rename.js";
import { patchOpencodeSession } from "./opencode-server.js";

const proxyIds = HARNESS_IDS.filter((id) => HARNESS_REGISTRY[id].protocol === "proxy");
assert.deepEqual(Object.keys(PROXY_SESSION_RENAME).sort(), [...proxyIds].sort());

let seen: {
  method?: string;
  url?: string;
  headers?: http.IncomingHttpHeaders;
  body?: unknown;
} = {};
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    seen = {
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: raw ? JSON.parse(raw) : null,
    };
    if (req.url?.includes("missing")) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ id: "ses_1", title: "Renamed" }));
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = (server.address() as { port: number }).port;

await patchOpencodeSession(port, "ses/a b", "Renamed", "secret");
assert.equal(seen.method, "PATCH");
assert.equal(seen.url, "/api/session/ses%2Fa%20b");
assert.equal(
  seen.headers?.authorization,
  `Basic ${Buffer.from("opencode:secret", "utf8").toString("base64")}`,
);
assert.deepEqual(seen.body, { title: "Renamed" });

await assert.rejects(
  () => patchOpencodeSession(port, "missing", "x", "secret"),
  /opencode rename failed \(404\)/,
);

await new Promise<void>((resolve) => server.close(() => resolve()));
console.log("harness-rename.check: ok");
