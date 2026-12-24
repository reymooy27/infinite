import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const rootDir = process.cwd();
const args = process.argv.slice(2);

function flag(name) {
  return args.includes(name);
}

function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const buildDir = path.resolve(rootDir, argValue("--build-dir", ".command-build"));
const modelDir = path.resolve(rootDir, argValue("--model-dir", "server/models"));
const modelsOnly = flag("--models-only");
const buildOnly = flag("--build-only");
const force = flag("--force");

const MODEL = {
  name: "ec-1.5b.Q4_K_M.gguf",
  url: "https://huggingface.co/dirac-run/ec-1.5b-gguf/resolve/main/ec-1.5b.Q4_K_M.gguf",
  sha256: "135c8ec1a7ad6c24ba25971ee01cb3659130676031e45d876bd1822185c9e044",
};

async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

async function buildLlamaServer() {
  const script = path.join(rootDir, "scripts", "build-llama-server.mjs");
  const result = spawnSync(
    process.execPath,
    [script, "--build-dir", buildDir, ...(force ? ["--force"] : [])],
    { stdio: "inherit", cwd: rootDir },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`llama-server build exited with status ${result.status ?? "unknown"}`);
  }
}

async function downloadModel() {
  mkdirSync(modelDir, { recursive: true });
  const target = path.join(modelDir, MODEL.name);
  if (existsSync(target)) {
    const actual = await sha256File(target);
    if (actual === MODEL.sha256 && !force) {
      console.log(`[command-model] model ok: ${target}`);
      return;
    }
    if (actual !== MODEL.sha256) {
      console.log(`[command-model] checksum mismatch, redownloading ${MODEL.name}`);
    }
    rmSync(target, { force: true });
  }

  const temp = `${target}.part`;
  rmSync(temp, { force: true });
  console.log(`[command-model] downloading ${MODEL.name}`);
  const response = await fetch(MODEL.url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed for ${MODEL.name}: HTTP ${response.status}`);
  }
  const total = Number(response.headers.get("content-length") || 0);
  const hash = createHash("sha256");
  let received = 0;
  let nextLog = 0.1;

  const source = Readable.fromWeb(response.body);
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      if (total > 0 && received / total >= nextLog) {
        console.log(`[command-model] ${MODEL.name} ${Math.round((received / total) * 100)}%`);
        nextLog += 0.1;
      }
      callback(null, chunk);
    },
  });

  await pipeline(source, meter, createWriteStream(temp));
  const actual = hash.digest("hex");
  if (actual !== MODEL.sha256) {
    rmSync(temp, { force: true });
    throw new Error(
      `Checksum mismatch for ${MODEL.name}: expected ${MODEL.sha256}, got ${actual}`,
    );
  }
  renameSync(temp, target);
  const info = await stat(target);
  console.log(`[command-model] saved ${target} (${(info.size / 1024 / 1024).toFixed(1)} MiB)`);
}

try {
  if (!modelsOnly) await buildLlamaServer();
  if (!buildOnly) await downloadModel();
  console.log("[command-model] ready");
  console.log(`  binary: ${path.join(buildDir, "bin", "llama-server")}`);
  console.log(`  models: ${modelDir}`);
} catch (error) {
  console.error(
    `[command-model] setup failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  if (error instanceof Error && /cmake|compiler|tar/i.test(error.message)) {
    console.error(
      "[command-model] install cmake, tar, and a C++ toolchain, then re-run `npm run setup:command`",
    );
  }
  process.exitCode = 1;
}
