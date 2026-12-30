export type Clip = { buffer: AudioBuffer; offset: number; duration: number; gain: number };

/** 最も大きい音に対してこの割合より小さければ無音とみなす */
const SILENCE = 0.08;
const MARGIN_SECONDS = 0.01;
const LOUDNESS = 0.14;
const PEAK_LIMIT = 0.54;

/** 音声のファイルは前後の無音も音量もそろっていないので、声の部分だけを同じ大きさで使えるようにする */
export function measureVoice(samples: Float32Array, sampleRate: number): Omit<Clip, "buffer"> {
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  if (peak === 0) return { offset: 0, duration: samples.length / sampleRate, gain: 0 };
  const isVoiced = (value: number) => Math.abs(value) > peak * SILENCE;
  const margin = Math.round(MARGIN_SECONDS * sampleRate);
  const from = Math.max(0, samples.findIndex(isVoiced) - margin);
  const to = Math.min(samples.length, samples.findLastIndex(isVoiced) + 1 + margin);
  const power = samples.subarray(from, to).reduce((sum, value) => sum + value * value, 0) / (to - from);
  return { offset: from / sampleRate, duration: (to - from) / sampleRate, gain: Math.min(LOUDNESS / Math.sqrt(power), PEAK_LIMIT / peak) };
}
