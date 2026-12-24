import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { stat } from "node:fs/promises";
import os from "node:os";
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

const LLAMA_TAG = "v1.2.0";
const LLAMA_URL = `https://github.com/ggml-org/llama.cpp/archive/refs/tags/${LLAMA_TAG}.tar.gz`;
const LLAMA_SHA256 = "37b7738ab4410424bc0534720c39b9cfd0157f2ee99f971b2428f512c386f895";

const MODEL = {
  name: "ec-1.5b.Q4_K_M.gguf",
  url: "https://huggingface.co/dirac-run/ec-1.5b-gguf/resolve/main/ec-1.5b.Q4_K_M.gguf",
  sha256: "135c8ec1a7ad6c24ba25971ee01cb3659130676031e45d876bd1822185c9e044",
};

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

async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

async function buildLlamaServer() {
  mkdirSync(buildDir, { recursive: true });
  const tarball = path.join(buildDir, `llama.cpp-${LLAMA_TAG}.tar.gz`);
  if (!existsSync(tarball) || force) {
    console.log(`[command-model] downloading llama.cpp ${LLAMA_TAG}`);
    const response = await fetch(LLAMA_URL, { redirect: "follow" });
    if (!response.ok) {
      throw new Error(`llama.cpp download failed: HTTP ${response.status}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== LLAMA_SHA256) {
      throw new Error(
        `Checksum mismatch for llama.cpp ${LLAMA_TAG}: expected ${LLAMA_SHA256}, got ${actual}`,
      );
    }
    writeFileSync(tarball, bytes);
  }

  const srcDir = path.join(buildDir, "src");
  const cmakeDir = path.join(buildDir, "cmake");
  const binDir = path.join(buildDir, "bin");
  rmSync(srcDir, { recursive: true, force: true });
  mkdirSync(srcDir, { recursive: true });
  run("tar", ["-xzf", tarball, "-C", srcDir, "--strip-components=1"]);

  const jobs = Math.max(1, os.availableParallelism());
  const archFlags =
    process.arch === "x64"
      ? ["-DGGML_NATIVE=OFF", "-DGGML_AVX2=ON", "-DGGML_FMA=ON"]
      : ["-DGGML_NATIVE=ON"];
  console.log(`[command-model] building llama-server in ${buildDir}`);
  run("cmake", [
    "-S",
    srcDir,
    "-B",
    cmakeDir,
    "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_SHARED_LIBS=OFF",
    "-DLLAMA_BUILD_TESTS=OFF",
    "-DLLAMA_BUILD_EXAMPLES=OFF",
    "-DLLAMA_BUILD_TOOLS=ON",
    "-DLLAMA_BUILD_SERVER=ON",
    "-DLLAMA_BUILD_APP=OFF",
    "-DLLAMA_BUILD_UI=OFF",
    "-DLLAMA_USE_PREBUILT_UI=OFF",
    "-DLLAMA_OPENSSL=OFF",
    "-DGGML_OPENMP=ON",
    ...archFlags,
  ]);
  run("cmake", ["--build", cmakeDir, "--target", "llama-server", "-j", String(jobs)]);

  const built = path.join(cmakeDir, "bin", "llama-server");
  if (!existsSync(built)) {
    throw new Error(`llama-server was not produced at ${built}`);
  }
  mkdirSync(binDir, { recursive: true });
  const binary = path.join(binDir, "llama-server");
  copyFileSync(built, binary);
  chmodSync(binary, 0o755);
  console.log(`[command-model] built ${binary}`);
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
