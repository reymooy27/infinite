export const VOICE_SAMPLE_RATE = 16000;

export function normalizePcm16(
  data: ArrayBuffer,
  inputRate: number,
  channels: number,
): ArrayBuffer {
  const source = new Int16Array(data);
  let samples = source;
  if (channels > 1) {
    const frames = Math.floor(source.length / channels);
    const mono = new Int16Array(frames);
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (let channel = 0; channel < channels; channel++) {
        sum += source[i * channels + channel] ?? 0;
      }
      mono[i] = Math.round(sum / channels);
    }
    samples = mono;
  }
  if (!Number.isFinite(inputRate) || inputRate <= 0 || inputRate === VOICE_SAMPLE_RATE) {
    return samples.buffer;
  }
  const ratio = inputRate / VOICE_SAMPLE_RATE;
  const output = new Int16Array(Math.floor(samples.length / ratio));
  if (inputRate > VOICE_SAMPLE_RATE) {
    for (let i = 0; i < output.length; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
      const count = Math.max(1, end - start);
      let sum = 0;
      for (let j = start; j < start + count; j++) sum += samples[j] ?? 0;
      output[i] = Math.round(sum / count);
    }
    return output.buffer;
  }
  for (let i = 0; i < output.length; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const fraction = position - index;
    const first = samples[index] ?? 0;
    const second = samples[index + 1] ?? first;
    output[i] = Math.round(first + (second - first) * fraction);
  }
  return output.buffer;
}

export function pcm16Level(data: ArrayBuffer): number {
  const samples = new Int16Array(data);
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = (samples[i] ?? 0) / 32768;
    sum += value * value;
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}