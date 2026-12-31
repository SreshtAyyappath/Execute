import sound from "./assets/missile-impact-hd.wav";
import missile from "./assets/missile-explosion.gif";

let context: AudioContext | undefined;
let buffer: Promise<AudioBuffer | null> | undefined;
let preload: HTMLImageElement | undefined;

// Unlock playback in the tap/swipe handler, before waiting for the API.
export function prepareImpact() {
  if (!preload) {
    preload = new Image();
    preload.src = missile;
  }
  try {
    const audio = (context ??= new AudioContext());
    void audio.resume().catch(() => {});
    buffer ??= fetch(sound)
      .then((response) => response.arrayBuffer())
      .then((data) => audio.decodeAudioData(data))
      .catch(() => {
        buffer = undefined;
        return null;
      });
  } catch {
    // Animation and task completion work without Web Audio.
  }
}

export function playImpact() {
  const audio = context;
  let cancelled = false;
  let source: AudioBufferSourceNode | undefined;
  const start = performance.now();
  void buffer?.then((clip) => {
    if (!audio || !clip || cancelled || audio.state !== "running") return;
    const delay = (performance.now() - start) / 1000;
    if (delay > 0.3) return;
    const gain = audio.createGain();
    gain.gain.value = 0.45;
    source = audio.createBufferSource();
    source.buffer = clip;
    source.connect(gain).connect(audio.destination);
    source.start();
  });
  return () => {
    cancelled = true;
    // Stop an interrupted blast on undo, but let a normal impact decay.
    if (performance.now() - start < 1500) source?.stop();
  };
}
