import type { Callout } from "../table3d/callouts";
import { readSaved, writeSaved } from "../ui/storage";
import { type Clip, measureVoice } from "./clip";

export type EffectName = "discard" | "draw";
export type VoiceName = Callout["kind"];
export type SoundGroup = "effects" | "voice";

const VOICES: readonly VoiceName[] = ["riichi", "ron", "tsumo", "chi", "pon", "kan"];
/** table-tiles.wavには4つの音が等間隔に並ぶ。前の3つが打牌、最後がツモ */
const TILE_SECONDS = 0.09;
const DISCARD_COUNT = 3;
/** 打牌と声が重なっても割れない大きさにする */
const EFFECT_GAIN: Record<EffectName, number> = { discard: 0.5, draw: 0.15 };
/** 同じ音の繰り返しに聞こえないよう、速さを毎回少し変える */
const RATE_SPREAD = 0.03;

const storageKey = (group: SoundGroup) => `majang.${group}`;
const isSavedOn = (group: SoundGroup) => readSaved(storageKey(group)) !== "off";
const isOn: Record<SoundGroup, boolean> = { effects: isSavedOn("effects"), voice: isSavedOn("voice") };

let context: AudioContext | null = null;
let tiles: AudioBuffer | null = null;
const voices = new Map<VoiceName, Clip>();
let discardCount = 0;

export const isSoundOn = (group: SoundGroup) => isOn[group];

export function setSoundOn(group: SoundGroup, next: boolean) {
  isOn[group] = next;
  writeSaved(storageKey(group), next ? "on" : "off");
  wakeSound();
}

async function load(target: AudioContext, path: string): Promise<AudioBuffer> {
  const response = await fetch(`${import.meta.env.BASE_URL}audio/${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return target.decodeAudioData(await response.arrayBuffer());
}

function loadAll(target: AudioContext) {
  load(target, "table-tiles.wav").then((buffer) => { tiles = buffer; }).catch(console.error);
  for (const name of VOICES) {
    load(target, `voice/${name}.mp3`)
      .then((buffer) => voices.set(name, { buffer, ...measureVoice(buffer.getChannelData(0), buffer.sampleRate) }))
      .catch(console.error);
  }
}

/**
 * Browsers only let sound start from a tap or a key press, so call this from one.
 * iOS suspends the context again whenever the app goes to the background.
 */
export function wakeSound() {
  if (!isOn.effects && !isOn.voice) return;
  try {
    if (!context) {
      // On iOS, mix with music from other apps instead of stopping it.
      const { audioSession } = navigator as { audioSession?: { type: string } };
      if (audioSession) audioSession.type = "ambient";
      context = new AudioContext();
      for (const type of ["pointerup", "click", "keydown"]) window.addEventListener(type, wakeSound, true);
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && wakeSound());
      loadAll(context);
    }
    if (context.state !== "running") context.resume().catch(() => {});
  } catch (error) {
    console.error(error);
  }
}

function play({ buffer, offset, duration, gain }: Clip, rate: number, delaySeconds: number) {
  // A sound started on a suspended context would wait and play late, on resume.
  if (context?.state !== "running") return;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  const volume = context.createGain();
  volume.gain.value = gain;
  source.connect(volume).connect(context.destination);
  source.start(context.currentTime + Math.max(0, delaySeconds - (context.outputLatency || 0)), offset, duration);
}

export function playEffect(name: EffectName, delaySeconds: number) {
  if (!isOn.effects || !tiles) return;
  const index = name === "draw" ? DISCARD_COUNT : discardCount++ % DISCARD_COUNT;
  const rate = 1 + (Math.random() * 2 - 1) * RATE_SPREAD;
  play({ buffer: tiles, offset: index * TILE_SECONDS, duration: TILE_SECONDS, gain: EFFECT_GAIN[name] }, rate, delaySeconds);
}

export function playVoice(name: VoiceName, delaySeconds: number) {
  const clip = voices.get(name);
  if (isOn.voice && clip) play(clip, 1, delaySeconds);
}
