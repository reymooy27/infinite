export const TARGET_SAMPLE_RATE = 16000;
export const SILENCE_RMS = 0.0015;

export function trimSilence(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Float32Array {
  if (samples.length === 0) return samples;
  const frame = Math.max(1, Math.round(0.02 * sampleRate));
  const frames = Math.ceil(samples.length / frame);
  const energies = new Float32Array(frames);
  let peak = 0;
  for (let f = 0; f < frames; f++) {
    const start = f * frame;
    const end = Math.min(samples.length, start + frame);
    let sum = 0;
    for (let i = start; i < end; i++) {
      const value = samples[i] ?? 0;
      sum += value * value;
    }
    const value = Math.sqrt(sum / (end - start));
    energies[f] = value;
    if (value > peak) peak = value;
  }
  if (peak < SILENCE_RMS) return new Float32Array();
  const threshold = Math.max(SILENCE_RMS, peak * 0.05);
  let first = 0;
  while (first < frames && energies[first]! < threshold) first++;
  let last = frames - 1;
  while (last > first && energies[last]! < threshold) last--;
  const pad = Math.round(0.25 * sampleRate);
  const start = Math.max(0, first * frame - pad);
  const end = Math.min(samples.length, (last + 1) * frame + pad);
  return samples.subarray(start, end);
}

export function pcm16ToFloat32(bytes: Uint8Array): Float32Array {
  const count = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, count * 2);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768;
  }
  return samples;
}

function toPcm16(value: number): number {
  return Math.max(-32768, Math.min(32767, Math.round(value * 32768)));
}

export function float32ToPcm16(samples: Float32Array): Buffer {
  const buffer = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    buffer.writeInt16LE(toPcm16(samples[i] ?? 0), i * 2);
  }
  return buffer;
}

export function encodeWav(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Buffer {
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    buffer.writeInt16LE(toPcm16(samples[i] ?? 0), 44 + i * 2);
  }
  return buffer;
}

export function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i] ?? 0;
    sum += value * value;
  }
  return Math.sqrt(sum / samples.length);
}

export function appendTranscript(committed: string, addition: string): string {
  const next = addition.trim();
  if (!next) return committed;
  const prev = committed.trim();
  return prev ? `${prev} ${next}` : next;
}

function normalizeOverlapWord(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function overlapWords(committed: string, addition: string, maxWords = 12) {
  const prev = committed.trim();
  const next = addition.trim();
  const prevWords = prev ? prev.split(/\s+/) : [];
  const nextWords = next ? next.split(/\s+/) : [];
  const max = Math.min(maxWords, prevWords.length, nextWords.length);
  for (let count = max; count >= 1; count--) {
    let match = true;
    for (let i = 0; i < count; i++) {
      if (
        normalizeOverlapWord(prevWords[prevWords.length - count + i]!) !==
        normalizeOverlapWord(nextWords[i]!)
      ) {
        match = false;
        break;
      }
    }
    if (match) return { nextWords, count };
  }
  return { nextWords, count: 0 };
}

export function mergeOverlappedTranscript(committed: string, addition: string): string {
  if (!addition.trim()) return committed.trim();
  const { nextWords, count } = overlapWords(committed, addition);
  const rest = nextWords.slice(count).join(" ");
  if (!rest) return committed.trim();
  const prev = committed.trim();
  return prev ? `${prev} ${rest}` : rest;
}

export function stripOverlapPrefix(committed: string, addition: string): string {
  if (!addition.trim()) return "";
  const { nextWords, count } = overlapWords(committed, addition);
  return nextWords.slice(count).join(" ");
}

export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\((?:music|applause|laughter|silence|inaudible|blank[^)]*)\)/gi, " ")
    .replace(/♪+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Find the quietest 20 ms frame in the last 2 seconds of the allowed window so a
// forced segment split lands in a pause instead of cutting a word in half.
export function findQuietCut(
  samples: Float32Array,
  maxSamples: number,
  sampleRate = TARGET_SAMPLE_RATE,
): number {
  if (samples.length <= maxSamples) return samples.length;
  const frame = Math.round(0.02 * sampleRate);
  const searchWindow = 2 * sampleRate;
  let bestStart = maxSamples;
  let bestEnergy = Number.POSITIVE_INFINITY;
  const start = Math.max(0, maxSamples - searchWindow);
  for (let offset = start; offset + frame <= maxSamples; offset += frame) {
    let energy = 0;
    for (let i = offset; i < offset + frame; i++) {
      const value = samples[i] ?? 0;
      energy += value * value;
    }
    if (energy < bestEnergy) {
      bestEnergy = energy;
      bestStart = offset;
    }
  }
  return bestStart > 0 ? bestStart : maxSamples;
}
