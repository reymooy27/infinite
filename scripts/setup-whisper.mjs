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
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

const rootDir = process.cwd();
const vendorDir = path.join(rootDir, "vendor", "tinyasr");
const args = process.argv.slice(2);

function flag(name) {
  return args.includes(name);
}

function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const buildDir = path.resolve(rootDir, argValue("--build-dir", ".tinyasr-build"));
const modelDir = path.resolve(rootDir, argValue("--model-dir", "server/models"));
const modelsOnly = flag("--models-only");
const buildOnly = flag("--build-only");
const force = flag("--force");

// Both files are published gzipped; the checksums are of the decompressed file.
const MODELS = [
  {
    name: "id-ms.tzf",
    url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/id-ms.tzf.gz",
    sha256: "6cf71c6dff66da4e56b82cba4aa1b2042674cd3da3ba599e84e9fdf9b3533b3b",
  },
  {
    name: "silero_vad.onnx",
    url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz",
    sha256: "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31",
  },
];

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    stdio: "inherit",
    cwd: rootDir,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status ?? "unknown"}`);
  }
}

function buildEngine() {
  if (!existsSync(path.join(vendorDir, "Cargo.toml"))) {
    throw new Error(`Vendored tinyasr is missing at ${vendorDir}`);
  }
  const cargoDir = path.join(buildDir, "cargo");
  console.log(`[tinyasr] building the library in ${cargoDir}`);
  run("cargo", [
    "build",
    "--release",
    "--features",
    "c-api",
    "--manifest-path",
    path.join(vendorDir, "Cargo.toml"),
    "--target-dir",
    cargoDir,
  ]);

  const library = path.join(cargoDir, "release", "libtinyasr.a");
  if (!existsSync(library)) {
    throw new Error(`libtinyasr.a was not produced at ${library}`);
  }
  const binary = path.join(buildDir, "tinyasr-serve");
  console.log(`[tinyasr] linking ${binary}`);
  run("c++", [
    "-O2",
    "-std=c++17",
    "-I",
    path.join(vendorDir, "include"),
    path.join(rootDir, "native", "tinyasr-serve.cpp"),
    library,
    "-lpthread",
    "-ldl",
    "-lm",
    "-o",
    binary,
  ]);
  console.log(`[tinyasr] built ${binary}`);
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

async function downloadModel(model) {
  const target = path.join(modelDir, model.name);
  if (existsSync(target)) {
    const actual = await sha256File(target);
    if (actual === model.sha256 && !force) {
      console.log(`[tinyasr] model ok: ${target}`);
      return;
    }
    if (actual !== model.sha256) {
      console.log(`[tinyasr] checksum mismatch, redownloading ${model.name}`);
    }
    rmSync(target, { force: true });
  }

  const temp = `${target}.part`;
  rmSync(temp, { force: true });
  console.log(`[tinyasr] downloading ${model.name}`);
  const response = await fetch(model.url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed for ${model.name}: HTTP ${response.status}`);
  }
  const hash = createHash("sha256");
  let received = 0;

  const source = Readable.fromWeb(response.body);
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      callback(null, chunk);
    },
  });

  await pipeline(source, createGunzip(), meter, createWriteStream(temp));
  const actual = hash.digest("hex");
  if (actual !== model.sha256) {
    rmSync(temp, { force: true });
    throw new Error(
      `Checksum mismatch for ${model.name}: expected ${model.sha256}, got ${actual}`,
    );
  }
  renameSync(temp, target);
  const info = await stat(target);
  console.log(`[tinyasr] saved ${target} (${(info.size / 1024 / 1024).toFixed(1)} MiB)`);
}

async function downloadModels() {
  mkdirSync(modelDir, { recursive: true });
  for (const model of MODELS) await downloadModel(model);
}

try {
  if (!modelsOnly) buildEngine();
  if (!buildOnly) await downloadModels();
  const binary = path.join(buildDir, "tinyasr-serve");
  console.log("[tinyasr] ready");
  console.log(`  binary: ${binary}`);
  console.log(`  models: ${modelDir}`);
  console.log("  start:  npm run dev");
} catch (error) {
  console.error(`[tinyasr] setup failed: ${error instanceof Error ? error.message : String(error)}`);
  if (error instanceof Error && /cargo|compiler|spawn/.test(error.message)) {
    console.error(
      "[tinyasr] install a Rust toolchain (cargo) and a C++ compiler, then re-run npm run setup:whisper",
    );
  }
  process.exitCode = 1;
}
