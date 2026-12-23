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

const rootDir = process.cwd();
const vendorDir = path.join(rootDir, "vendor", "whisper.cpp");
const args = process.argv.slice(2);

function flag(name) {
  return args.includes(name);
}

function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const buildDir = path.resolve(rootDir, argValue("--build-dir", ".whisper-build"));
const modelDir = path.resolve(rootDir, argValue("--model-dir", "server/models"));
const modelsOnly = flag("--models-only");
const buildOnly = flag("--build-only");
const force = flag("--force");

const MODELS = [
  {
    name: "ggml-small-id-q8_0.bin",
    url: "https://huggingface.co/maleo-ai/whisper-small-id/resolve/main/ggml-small-id-q8_0.bin",
    sha256: "4f976a9aeae18e30d2043887302fe35ba45e8f8cb0a9f9f727d56d32cdef33c9",
  },
  {
    name: "ggml-silero-v6.2.0.bin",
    url: "https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin",
    sha256: "2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987",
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

function buildWhisperServer() {
  if (!existsSync(path.join(vendorDir, "CMakeLists.txt"))) {
    throw new Error(`Vendored whisper.cpp is missing at ${vendorDir}`);
  }
  const jobs = Math.max(1, os.availableParallelism());
  const archFlags =
    process.arch === "x64"
      ? ["-DGGML_NATIVE=OFF", "-DGGML_AVX2=ON", "-DGGML_FMA=ON"]
      : ["-DGGML_NATIVE=ON"];

  console.log(`[whisper] building whisper-server in ${buildDir}`);
  run("cmake", [
    "-S",
    vendorDir,
    "-B",
    buildDir,
    "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_SHARED_LIBS=OFF",
    "-DWHISPER_BUILD_TESTS=OFF",
    "-DWHISPER_BUILD_EXAMPLES=ON",
    "-DWHISPER_BUILD_SERVER=ON",
    "-DWHISPER_SDL2=OFF",
    "-DGGML_OPENMP=ON",
    ...archFlags,
  ]);
  run("cmake", ["--build", buildDir, "--target", "whisper-server", "-j", String(jobs)]);

  const binary = path.join(buildDir, "bin", "whisper-server");
  if (!existsSync(binary)) {
    throw new Error(`whisper-server was not produced at ${binary}`);
  }
  console.log(`[whisper] built ${binary}`);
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
      console.log(`[whisper] model ok: ${target}`);
      return;
    }
    if (actual !== model.sha256) {
      console.log(`[whisper] checksum mismatch, redownloading ${model.name}`);
    }
    rmSync(target, { force: true });
  }

  const temp = `${target}.part`;
  rmSync(temp, { force: true });
  console.log(`[whisper] downloading ${model.name}`);
  const response = await fetch(model.url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed for ${model.name}: HTTP ${response.status}`);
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
        console.log(`[whisper] ${model.name} ${Math.round((received / total) * 100)}%`);
        nextLog += 0.1;
      }
      callback(null, chunk);
    },
  });

  await pipeline(source, meter, createWriteStream(temp));
  const actual = hash.digest("hex");
  if (actual !== model.sha256) {
    rmSync(temp, { force: true });
    throw new Error(
      `Checksum mismatch for ${model.name}: expected ${model.sha256}, got ${actual}`,
    );
  }
  renameSync(temp, target);
  const info = await stat(target);
  console.log(`[whisper] saved ${target} (${(info.size / 1024 / 1024).toFixed(1)} MiB)`);
}

async function downloadModels() {
  mkdirSync(modelDir, { recursive: true });
  for (const model of MODELS) await downloadModel(model);
}

try {
  if (!modelsOnly) buildWhisperServer();
  if (!buildOnly) await downloadModels();
  const binary = path.join(buildDir, "bin", "whisper-server");
  console.log("[whisper] ready");
  console.log(`  binary: ${binary}`);
  console.log(`  models: ${modelDir}`);
  console.log("  start:  npm run dev");
} catch (error) {
  console.error(`[whisper] setup failed: ${error instanceof Error ? error.message : String(error)}`);
  if (error instanceof Error && /cmake|compiler/i.test(error.message)) {
    console.error("[whisper] install cmake and a C++ toolchain, then re-run npm run setup:whisper");
  }
  process.exitCode = 1;
}
