declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

const CHUNK_SAMPLES = 1600;
const LEVEL_WINDOW = 800;

class PcmResampler {
  private readonly step: number;
  private readonly downsample: boolean;
  private base = 0;
  private next = 0;
  private previous = 0;
  private bucket = -1;
  private sum = 0;
  private count = 0;

  constructor(inputRate: number, outputRate = 16000) {
    this.step = inputRate / outputRate;
    this.downsample = this.step > 1;
  }

  push(input: Float32Array, onSample: (sample: number) => void) {
    if (input.length === 0) return;
    const start = this.base;
    const end = start + input.length;
    if (this.step === 1) {
      for (let i = 0; i < input.length; i++) onSample(input[i]!);
      this.previous = input[input.length - 1]!;
      this.base = end;
      return;
    }
    if (this.downsample) {
      for (let i = 0; i < input.length; i++) {
        const current = Math.floor((start + i) / this.step);
        if (current !== this.bucket) {
          if (this.count > 0) onSample(this.sum / this.count);
          this.bucket = current;
          this.sum = 0;
          this.count = 0;
        }
        this.sum += input[i]!;
        this.count += 1;
      }
      this.previous = input[input.length - 1]!;
      this.base = end;
      return;
    }
    while (this.next < end) {
      const index = Math.floor(this.next);
      const fraction = this.next - index;
      if (fraction > 0 && index + 1 >= end) break;
      const a = index < start ? this.previous : input[index - start]!;
      const b = fraction === 0 ? a : input[index + 1 - start]!;
      onSample(a + (b - a) * fraction);
      this.next += this.step;
    }
    this.previous = input[input.length - 1]!;
    this.base = end;
  }

  flush(onSample: (sample: number) => void) {
    if (this.downsample && this.count > 0) {
      onSample(this.sum / this.count);
      this.bucket = -1;
      this.sum = 0;
      this.count = 0;
    }
  }
}

class CaptureProcessor extends AudioWorkletProcessor {
  private readonly resampler = new PcmResampler(sampleRate);
  private readonly chunk = new Float32Array(CHUNK_SAMPLES);
  private length = 0;
  private recording = false;
  private levelSamples = 0;
  private levelEnergy = 0;
  private monoScratch = new Float32Array(128);

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent) => {
      if (data === "start") {
        this.recording = true;
        return;
      }
      if (data === "stop") {
        this.recording = false;
        this.resampler.flush((sample) => this.append(sample));
        if (this.length > 0) this.publish();
        this.port.postMessage({ type: "stopped" });
      }
    };
  }

  private publish() {
    const pcm = this.chunk.slice(0, this.length);
    this.port.postMessage({ type: "chunk", pcm }, [pcm.buffer]);
    this.length = 0;
  }

  private append(sample: number) {
    this.chunk[this.length++] = sample;
    if (this.length === CHUNK_SAMPLES) this.publish();
  }

  process(inputs: Float32Array[][]): boolean {
    if (!this.recording) return true;
    const channels = inputs[0];
    const first = channels?.[0];
    if (!first) return true;
    let mono: Float32Array;
    if (channels.length === 1) {
      mono = first;
    } else {
      if (this.monoScratch.length < first.length) {
        this.monoScratch = new Float32Array(first.length);
      }
      mono = this.monoScratch.subarray(0, first.length);
      mono.fill(0);
      const scale = 1 / channels.length;
      for (const channel of channels) {
        for (let i = 0; i < first.length; i++) {
          mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) * scale;
        }
      }
    }
    for (let i = 0; i < mono.length; i++) {
      const sample = mono[i] ?? 0;
      this.levelEnergy += sample * sample;
      this.levelSamples += 1;
      if (this.levelSamples >= LEVEL_WINDOW) {
        const rms = Math.sqrt(this.levelEnergy / this.levelSamples);
        this.port.postMessage({ type: "level", value: Math.min(1, rms * 4) });
        this.levelEnergy = 0;
        this.levelSamples = 0;
      }
    }
    this.resampler.push(mono, (sample) => this.append(sample));
    return true;
  }
}

registerProcessor("infinite-pcm-capture", CaptureProcessor);
