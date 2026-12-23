export const TARGET_SAMPLE_RATE = 16000;

export function whisperAudioCtx(sampleCount: number, sampleRate = TARGET_SAMPLE_RATE): number {
  const seconds = Math.ceil(sampleCount / sampleRate);
  return Math.max(64, Math.min(1500, Math.ceil((seconds * 50) / 64) * 64));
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
