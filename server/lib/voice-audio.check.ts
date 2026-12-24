import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendTranscript,
  cleanTranscript,
  encodeWav,
  findQuietCut,
  float32ToPcm16,
  mergeOverlappedTranscript,
  pcm16ToFloat32,
  rms,
  stripOverlapPrefix,
  TARGET_SAMPLE_RATE,
  trimSilence,
} from "./voice-audio.js";

test("pcm16 and float32 round-trip", () => {
  const input = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const bytes = float32ToPcm16(input);
  const output = pcm16ToFloat32(bytes);
  assert.equal(output.length, input.length);
  assert.ok(Math.abs(output[1]! - 0.5) < 0.001);
  assert.ok(Math.abs(output[2]! + 0.5) < 0.001);
  assert.ok(Math.abs(output[3]! - 1) < 0.001);
  assert.ok(Math.abs(output[4]! + 1) < 0.001);
});

test("encodeWav writes a mono 16 kHz PCM16 header and payload", () => {
  const samples = new Float32Array(1600);
  samples[0] = 0.5;
  const wav = encodeWav(samples);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), TARGET_SAMPLE_RATE);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), samples.length * 2);
assert.equal(wav.length, 44 + samples.length * 2);
assert.equal(wav.readInt16LE(44), 16384);

const pcm = Buffer.alloc(4);
pcm.writeInt16LE(16472, 0);
pcm.writeInt16LE(-12345, 2);
const roundTrip = encodeWav(pcm16ToFloat32(pcm));
assert.equal(roundTrip.readInt16LE(44), 16472);
assert.equal(roundTrip.readInt16LE(46), -12345);
});

test("cleanTranscript strips whisper non-speech markers", () => {
  assert.equal(cleanTranscript(" [BLANK_AUDIO] halo (music) dunia \n"), "halo dunia");
  assert.equal(cleanTranscript(""), "");
});

test("appendTranscript joins without duplicating spaces", () => {
  assert.equal(appendTranscript("", " halo "), "halo");
  assert.equal(appendTranscript("halo", " dunia "), "halo dunia");
  assert.equal(appendTranscript("halo", "   "), "halo");
});

test("findQuietCut lands on the quietest frame before the limit", () => {
  const rate = TARGET_SAMPLE_RATE;
  const total = 5 * rate;
  const samples = new Float32Array(total);
  for (let i = 0; i < 4 * rate; i++) samples[i] = Math.sin(i / 10) * 0.4;
  for (let i = Math.round(3.5 * rate); i < Math.round(3.8 * rate); i++) samples[i] = 0;
  const max = 4 * rate;
  const cut = findQuietCut(samples, max, rate);
  assert.equal(cut % 320, 0);
  assert.ok(cut >= Math.round(3.5 * rate) - 320);
  assert.ok(cut < Math.round(3.8 * rate));
  assert.ok(rms(samples.subarray(cut, cut + 320)) < 0.001);
});

test("findQuietCut returns full length when already short enough", () => {
  const samples = new Float32Array(10);
  assert.equal(findQuietCut(samples, 100, TARGET_SAMPLE_RATE), 10);
});


test("mergeOverlappedTranscript dedupes overlap boundary words", () => {
  assert.equal(
    mergeOverlappedTranscript("halo dunia", "dunia indah sekali"),
    "halo dunia indah sekali",
  );
  assert.equal(
    mergeOverlappedTranscript("pakai Docker", "docker compose untuk deploy"),
    "pakai Docker compose untuk deploy",
  );
  assert.equal(mergeOverlappedTranscript("halo dunia", "indah sekali"), "halo dunia indah sekali");
  assert.equal(mergeOverlappedTranscript("", "halo dunia"), "halo dunia");
});

test("stripOverlapPrefix returns only the new tail", () => {
  assert.equal(stripOverlapPrefix("halo dunia", "Dunia indah sekali"), "indah sekali");
  assert.equal(stripOverlapPrefix("halo dunia", "dunia"), "");
  assert.equal(stripOverlapPrefix("halo dunia", "indah sekali"), "indah sekali");
});

test("trimSilence removes padding but keeps speech", () => {
  const rate = TARGET_SAMPLE_RATE;
  const samples = new Float32Array(5 * rate);
  for (let i = 2 * rate; i < 3 * rate; i++) samples[i] = Math.sin(i / 10) * 0.3;
  const trimmed = trimSilence(samples);
  assert.ok(trimmed.length < samples.length);
  assert.ok(trimmed.length >= rate);
  assert.equal(trimSilence(new Float32Array(rate)).length, 0);
});

test("trimSilence keeps a soft opening word before loud speech", () => {
  const rate = TARGET_SAMPLE_RATE;
  const samples = new Float32Array(4 * rate);
  for (let i = 0; i < rate; i++) samples[i] = Math.sin(i / 10) * 0.02;
  for (let i = rate; i < 2 * rate; i++) samples[i] = Math.sin(i / 10) * 0.4;
  const trimmed = trimSilence(samples);
  assert.ok(trimmed.length >= 2 * rate);
});
