import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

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
const force = flag("--force");
const LLAMA_TAG = "v1.2.0";
const LLAMA_URL = `https://github.com/ggml-org/llama.cpp/archive/refs/tags/${LLAMA_TAG}.tar.gz`;
const LLAMA_SHA256 = "37b7738ab4410424bc0534720c39b9cfd0157f2ee99f971b2428f512c386f895";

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

async function buildLlamaServer() {
  mkdirSync(buildDir, { recursive: true });
  const tarball = path.join(buildDir, `llama.cpp-${LLAMA_TAG}.tar.gz`);
  if (!existsSync(tarball) || force) {
    console.log(`[llama] downloading llama.cpp ${LLAMA_TAG}`);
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
  console.log(`[llama] building llama-server in ${buildDir}`);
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
  console.log(`[llama] built ${binary}`);
}

export { buildLlamaServer };

if (import.meta.url === `file://${process.argv[1]}`) {
  buildLlamaServer().catch((error) => {
    console.error(`[llama] build failed: ${error instanceof Error ? error.message : String(error)}`);
    if (error instanceof Error && /cmake|compiler|tar/i.test(error.message)) {
      console.error("[llama] install cmake, tar, and a C++ toolchain, then retry");
    }
    process.exitCode = 1;
  });
}
