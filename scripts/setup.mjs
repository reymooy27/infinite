#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const args = new Set(process.argv.slice(2));
const doctorOnly = args.has("--check") || args.has("--doctor");
const dockerMode = args.has("--docker");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const modelName = "ggml-small-id-q8_0.bin";
const englishModelName = "ggml-base.en-q5_1.bin";
const modelsDir = path.join(root, "server", "models");
const modelPath = path.join(modelsDir, modelName);
const englishModelPath = path.join(modelsDir, englishModelName);
const modelSize = 264464624;
const englishModelSize = 59721011;
const enginePath = path.join(root, ".whisper-build", "bin", "whisper-server");
const commandModelName = "ec-1.5b.Q4_K_M.gguf";
const commandModelPath = path.join(modelsDir, commandModelName);
const commandModelSize = 986047872;
const commandEnginePath = path.join(root, ".command-build", "bin", "llama-server");

let failed = false;
const ok = (msg) => console.log(`ok    ${msg}`);
const warn = (msg) => console.log(`warn  ${msg}`);
const fail = (msg) => {
  failed = true;
  console.log(`FAIL  ${msg}`);
};

function run(cmd, cmdArgs, options = {}) {
  return spawnSync(cmd, cmdArgs, { cwd: root, encoding: "utf8", ...options });
}

function hasCommand(cmd, cmdArgs = ["--version"]) {
  const result = run(cmd, cmdArgs);
  return !result.error && result.status === 0;
}

function npmInstallNeeded() {
  return !fs.existsSync(path.join(root, "node_modules"));
}

function ensureEnv() {
  const envPath = path.join(root, ".env");
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf8");
    const secret =
      /^ENCRYPTION_SECRET=(.*)$/m.exec(content)?.[1]?.trim() ?? "";
    if (!secret || secret === "replace-with-64-char-random-hex" || secret.length < 32) {
      const generated = crypto.randomBytes(32).toString("hex");
      const next = /^ENCRYPTION_SECRET=.*$/m.test(content)
        ? content.replace(/^ENCRYPTION_SECRET=.*$/m, `ENCRYPTION_SECRET=${generated}`)
        : `${content}${content.endsWith("\n") ? "" : "\n"}ENCRYPTION_SECRET=${generated}\n`;
      fs.writeFileSync(envPath, next, { mode: 0o600 });
      ok("generated ENCRYPTION_SECRET in .env");
    } else {
      ok(".env ready");
    }
    return;
  }
  const templateName =
    dockerMode && fs.existsSync(path.join(root, ".env.docker"))
      ? ".env.docker"
      : ".env.example";
  const template = fs.readFileSync(path.join(root, templateName), "utf8");
  const generated = crypto.randomBytes(32).toString("hex");
  const content = template.replace(
    /^ENCRYPTION_SECRET=.*$/m,
    `ENCRYPTION_SECRET=${generated}`,
  );
  fs.writeFileSync(envPath, content, { mode: 0o600 });
  ok(`.env created from ${templateName} with a generated ENCRYPTION_SECRET`);
}

function modelInstalled() {
  try {
    return fs.statSync(modelPath).size === modelSize;
  } catch {
    return false;
  }
}

function englishModelInstalled() {
  try {
    return fs.statSync(englishModelPath).size === englishModelSize;
  } catch {
    return false;
  }
}

function commandModelInstalled() {
  try {
    return fs.statSync(commandModelPath).size === commandModelSize;
  } catch {
    return false;
  }
}

async function main() {
  if (!fs.existsSync(path.join(root, "package.json")) || !fs.existsSync(path.join(root, "server"))) {
    console.error("FAIL  run this from the Infinite repo root");
    process.exit(1);
  }

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  if (nodeMajor < 20) {
    fail(`Node.js ${process.versions.node} is too old (need 20+)`);
  } else {
    ok(`Node.js v${process.versions.node}`);
  }

  if (!doctorOnly) {
    if (!dockerMode && npmInstallNeeded()) {
      console.log("      installing npm dependencies...");
      const installed = run(npmCmd, ["install"], { stdio: "inherit" });
      if (installed.status !== 0) fail("npm install failed");
      else ok("npm dependencies installed");
    }
    try {
      fs.mkdirSync(modelsDir, { recursive: true });
    } catch {
      /* reported below */
    }
    ensureEnv();
    if (!modelInstalled() || !englishModelInstalled()) {
      console.log("      downloading Whisper models (~310 MB)...");
      const downloaded = run(
        process.execPath,
        ["scripts/setup-whisper.mjs", "--models-only"],
        { stdio: "inherit" },
      );
      if (downloaded.status !== 0) fail("Whisper model download failed");
      else ok("Whisper models ready");
    }
    if (!commandModelInstalled()) {
      console.log("      downloading local command model (~940 MiB)...");
      const downloaded = run(
        process.execPath,
        ["scripts/setup-command-model.mjs", "--models-only"],
        { stdio: "inherit" },
      );
      if (downloaded.status !== 0) fail("Local command model download failed");
      else ok("Local command model ready");
    } else {
      ok("Local command model ready");
    }
    if (!dockerMode) {
      if (!fs.existsSync(enginePath)) {
        if (hasCommand("cmake") && hasCommand("make")) {
          console.log("      building whisper-server...");
          const built = run(
            process.execPath,
            ["scripts/setup-whisper.mjs", "--build-only"],
            { stdio: "inherit" },
          );
          if (built.status !== 0) {
            warn("whisper-server build failed; install cmake/g++ or use Docker");
          } else {
            ok("whisper-server built");
          }
        } else {
          warn(
            "cmake/make not found; local voice engine not built (Docker builds it automatically, or install build tools and run `npm run setup:whisper`)",
          );
        }
      }
      if (!fs.existsSync(commandEnginePath)) {
        if (hasCommand("cmake") && hasCommand("make")) {
          console.log("      building local command model engine...");
          const built = run(
            process.execPath,
            ["scripts/setup-command-model.mjs", "--build-only"],
            { stdio: "inherit" },
          );
          if (built.status !== 0) {
            warn("llama-server build failed; install cmake/g++ or use Docker");
          } else {
            ok("llama-server built");
          }
        } else {
          warn(
            "cmake/make not found; local command model engine not built (Docker builds it automatically, or install build tools and run `npm run setup:command`)",
          );
        }
      }
      if (fs.existsSync(path.join(root, "node_modules", ".bin", "prisma"))) {
        console.log("      applying database migrations...");
        const migrated = run(npmCmd, ["run", "db:deploy"], { stdio: "inherit" });
        if (migrated.status !== 0) fail("database migration failed");
        else ok("database migrations applied");
      }
    }
  }

  // Doctor checks
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) {
    fail(".env not found (run `npm run setup`)");
  } else {
    const content = fs.readFileSync(envPath, "utf8");
    const secret = /^ENCRYPTION_SECRET=(.*)$/m.exec(content)?.[1]?.trim() ?? "";
    if (!secret || secret === "replace-with-64-char-random-hex" || secret.length < 32) {
      fail(".env ENCRYPTION_SECRET is missing/invalid (run `npm run setup`)");
    } else {
      ok(".env ENCRYPTION_SECRET set");
    }
  }

  if (!fs.existsSync(modelsDir)) {
    fail("server/models directory missing");
  } else {
    try {
      fs.accessSync(modelsDir, fs.constants.W_OK);
      ok("server/models directory writable");
    } catch {
      warn("server/models is not writable (Docker runs as PUID/PGID; check ownership)");
    }
    if (modelInstalled()) ok(`Whisper model installed (${modelName}, 253 MB)`);
    else fail(`Whisper model missing at server/models/${modelName} (run \`npm run setup\` or start Docker once)`);
    if (englishModelInstalled()) {
      ok(`Whisper English model installed (${englishModelName}, 57 MiB)`);
    } else {
      warn(`Whisper English model missing at server/models/${englishModelName} (run \`npm run setup:whisper\`)`);
    }
    if (commandModelInstalled()) {
      ok(`Local command model installed (${commandModelName}, 940 MiB)`);
    } else {
      warn(
        `Local command model missing at server/models/${commandModelName} (run \`npm run setup:command\` or start Docker once)`,
      );
    }
  }

  if (dockerMode) {
    if (hasCommand("docker", ["--version"]) && hasCommand("docker", ["compose", "version"])) {
      ok("Docker Compose available");
    } else {
      fail("Docker / Docker Compose not available");
    }
    if (!npmInstallNeeded()) ok("node_modules present");
  } else {
    if (!npmInstallNeeded()) ok("node_modules present");
    else fail("node_modules missing (run `npm install` or `npm run setup`)");

    if (fs.existsSync(enginePath)) ok("local whisper-server built");
    else if (hasCommand("docker", ["--version"])) warn("local whisper-server not built (Docker mode still works)");
    else fail("local whisper-server missing (run `npm run setup` after installing cmake/make/g++)");

    if (fs.existsSync(commandEnginePath)) ok("local llama-server built");
    else if (hasCommand("docker", ["--version"])) warn("local llama-server not built (Docker mode still works)");
    else warn("local llama-server missing (run `npm run setup:command` after installing cmake/make/g++)");

    if (fs.existsSync(path.join(root, "infinite.db"))) ok("SQLite database ready");
    else warn("infinite.db not found yet (run `npm run db:deploy` or `npm run setup`)");

    if (hasCommand("docker", ["--version"])) {
      const compose = run("docker", ["compose", "config", "-q"]);
      if (compose.status === 0) ok("Docker Compose config valid");
      else warn("Docker available but `docker compose config` failed");
    } else {
      warn("Docker not found (fine for local dev with Node.js)");
    }
  }

  if (failed) {
    console.error("\nSome checks failed. Fix the items above and re-run `npm run doctor`.");
    process.exit(1);
  }
  if (doctorOnly) {
    console.log("\nAll checks passed.");
    return;
  }
  console.log("\nSetup complete.");
  console.log(
    dockerMode
      ? "  next: docker compose up -d --build"
      : "  next: npm run dev  (Docker alternative: docker compose up -d --build)",
  );
}

main().catch((error) => {
  console.error(`FAIL  ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
