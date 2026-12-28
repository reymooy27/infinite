#!/usr/bin/env node
// Runs every *.check.ts / *.check.mjs unit check and reports a summary.
// Usage: npm test [-- <substring filter>]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dirs = ["server/lib", "server/routes", "src"];
const filter = process.argv.slice(2).filter((a) => !a.startsWith("-"))[0] ?? "";

function collect(dir) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.check\.(ts|mjs)$/.test(e.name))
    .map((e) => path.join(dir, e.name))
    .sort();
}

const files = dirs.flatMap(collect).filter((f) => f.includes(filter));
if (files.length === 0) {
  console.error(`No check files found${filter ? ` matching "${filter}"` : ""}.`);
  process.exit(1);
}

const failed = [];
for (const file of files) {
  const runner = file.endsWith(".mjs") ? "node" : "tsx";
  const res = spawnSync(runner, [file], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    timeout: 180_000,
    shell: process.platform === "win32",
  });
  if (res.status === 0) {
    console.log(`ok   ${file}`);
  } else {
    failed.push(file);
    console.log(`FAIL ${file}`);
    const out = `${res.stdout ?? ""}${res.stderr ?? ""}`.trim().split("\n");
    console.log(
      out
        .slice(-25)
        .map((l) => `     ${l}`)
        .join("\n"),
    );
  }
}

console.log(`\n${files.length - failed.length}/${files.length} checks passed`);
if (failed.length > 0) {
  console.error(`\nFailed checks:\n${failed.map((f) => `  - ${f}`).join("\n")}`);
  process.exit(1);
}
