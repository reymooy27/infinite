#!/usr/bin/env node
// Stdio <-> HTTP bridge for harnesses that can only launch stdio MCP servers.
// Reads newline-delimited JSON-RPC from stdin, POSTs each message to the
// Infinite orchestration MCP endpoint with the run token, writes responses.
const url = process.env.INFINITE_MCP_URL || process.argv[2] || "";
const token = process.env.INFINITE_MCP_TOKEN || process.argv[3] || "";

if (!url || !token) {
  process.stderr.write("orchestration-mcp-bridge: missing INFINITE_MCP_URL or INFINITE_MCP_TOKEN\n");
  process.exit(1);
}

let buffer = "";
let chain = Promise.resolve();

async function forward(line) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: line,
    });
    if (res.status === 202 || res.status === 204) return;
    const text = await res.text();
    if (!text.trim()) return;
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: `Invalid MCP bridge response (${res.status})` },
      };
    }
    process.stdout.write(JSON.stringify(payload) + "\n");
  } catch (err) {
    let id = null;
    try {
      id = JSON.parse(line).id ?? null;
    } catch {
      /* not JSON */
    }
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
      }) + "\n",
    );
  }
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    chain = chain.then(() => forward(line));
  }
});
process.stdin.on("end", () => {
  const line = buffer.trim();
  buffer = "";
  if (line) chain = chain.then(() => forward(line));
  void chain.then(() => process.exit(0));
});
process.stdin.on("error", () => process.exit(0));
