import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { createPreviewPort, isPreviewPortListening } from "./preview-port.js";

const app = createServer((req, res) => res.end(req.url));
const sockets = new WebSocketServer({ server: app });
sockets.on("connection", (socket) => socket.send("hot update"));
app.listen(0, "127.0.0.1");
await once(app, "listening");
const target = app.address();
assert.ok(target && typeof target !== "string");

let active = false;
const bridge = createPreviewPort(target.port, () => active);
bridge.server.listen(0, "127.0.0.1");
await once(bridge.server, "listening");
const address = bridge.server.address();
assert.ok(address && typeof address !== "string");

try {
  assert.equal(await isPreviewPortListening(target.port), true);
  const origin = `http://127.0.0.1:${address.port}`;
  await assert.rejects(fetch(origin));

  active = true;
  assert.equal(await (await fetch(`${origin}/assets/main.js?version=2`)).text(), "/assets/main.js?version=2");
  const browser = new WebSocket(`ws://127.0.0.1:${address.port}/hmr`);
  const [message] = await once(browser, "message");
  assert.equal(message.toString(), "hot update");
  browser.close();
  await once(browser, "close");
} finally {
  bridge.close();
  sockets.close();
  app.close();
}
