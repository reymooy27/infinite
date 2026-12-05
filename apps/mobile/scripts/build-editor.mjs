import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const mobileRoot = join(here, "..");

const result = await build({
  entryPoints: [join(here, "editor-entry.mjs")],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["chrome100"],
  write: false,
  logLevel: "warning",
});

const js = result.outputFiles[0].text.replace(/<\/script>/gi, "<\\/script>");

const html =
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">' +
  "<style>html,body{margin:0;height:100%;background:#0a0a0a}" +
  "#editor{height:100%}.cm-editor{height:100%}</style></head>" +
  `<body><div id="editor"></div><script>${js}</script></body></html>`;

const out = `export const editorHtml = ${JSON.stringify(html)};\n`;
await writeFile(join(mobileRoot, "src/code/editorHtml.ts"), out, "utf8");
console.log(`src/code/editorHtml.ts written (${(out.length / 1024).toFixed(0)} KB)`);
