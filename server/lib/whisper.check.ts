import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  currentWhisperModel,
  ensureWhisperServer,
  shutdownWhisperServer,
  transcribePcm,
  whisperStatus,
} from "./whisper.js";

// The engine and its ~40 MiB of models are runtime assets, not part of the checkout: skip where they are absent
// (CI), run the protocol for real where `npm run setup:whisper` has been run.
const binary = path.join(process.cwd(), ".tinyasr-build", "tinyasr-serve");
const model = path.join(process.cwd(), "server", "models", "id-ms.tzf");
const available = existsSync(binary) && existsSync(model);
const skip = available ? false : "tinyasr engine not built (npm run setup:whisper)";

test("engine starts, answers twice, and stays warm", { skip }, async () => {
  assert.equal(whisperStatus().available, true);
  assert.equal(currentWhisperModel(), "id-ms");
  await ensureWhisperServer();
  // Silence: no speech, so the answer is empty rather than an error. Two requests in a row prove the line protocol
  // stays in sync (a desynced pipe would hang or answer the next request with the previous result).
  const silence = new Float32Array(16000);
  assert.equal(await transcribePcm(silence, { beamSize: 1 }), "");
  assert.equal(await transcribePcm(silence, { beamSize: 2 }), "");
  shutdownWhisperServer();
});

test("unknown language is reported, not swallowed", { skip }, async () => {
  await ensureWhisperServer();
  await assert.rejects(
    transcribePcm(new Float32Array(1600), { language: "zz", beamSize: 1 }),
    /language/,
  );
  assert.equal(whisperStatus().available, true);
  shutdownWhisperServer();
});
