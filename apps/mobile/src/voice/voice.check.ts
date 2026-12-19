import assert from "node:assert/strict";
import { normalizePcm16, pcm16Level } from "./audio";
import { appendDraft, formatDuration, parseVoiceMessage } from "./protocol";

const mono = new Int16Array([100, -100, 200]).buffer;
assert.deepEqual([...new Int16Array(normalizePcm16(mono, 16000, 1))], [100, -100, 200]);

const stereo = new Int16Array([100, 300, -100, -300]).buffer;
assert.deepEqual([...new Int16Array(normalizePcm16(stereo, 16000, 2))], [200, -200]);

const highRate = new Int16Array([0, 300, 600, 900, 1200, 1500]).buffer;
const resampled = normalizePcm16(highRate, 48000, 1);
assert.equal(resampled.byteLength, 4);
const resampledSamples = new Int16Array(resampled);
assert.equal(resampledSamples[0], 300);
assert.equal(resampledSamples[1], 1200);

assert.equal(pcm16Level(new Int16Array(10).buffer), 0);
assert.equal(pcm16Level(new Int16Array(10).fill(32767).buffer), 1);

assert.deepEqual(parseVoiceMessage('{"type":"ready","language":"id"}'), {
  type: "ready",
  language: "id",
  model: undefined,
});
assert.deepEqual(
  parseVoiceMessage('{"type":"update","revision":2,"text":{"committed":"halo","tentative":"dun"}}'),
  { type: "update", revision: 2, text: { committed: "halo", tentative: "dun" } },
);
assert.deepEqual(parseVoiceMessage('{"type":"finished","text":"halo dunia"}'), {
  type: "finished",
  text: "halo dunia",
});
assert.deepEqual(parseVoiceMessage('{"type":"error","message":"gagal"}'), {
  type: "error",
  message: "gagal",
});
assert.equal(parseVoiceMessage("not json"), null);
assert.equal(parseVoiceMessage('{"type":"update","text":{"committed":1}}'), null);

assert.equal(appendDraft("", " halo "), "halo");
assert.equal(appendDraft("halo", " dunia "), "halo dunia");
assert.equal(appendDraft("halo", "   "), "halo");
assert.equal(formatDuration(65), "1:05");

console.log("voice checks passed");