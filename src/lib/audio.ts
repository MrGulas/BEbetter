'use client';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

/**
 * Plays a gentle ceramic singing-bowl chime synthesized purely via Web Audio API.
 * Zero external audio files required.
 */
export function playChime(variant: 'tea' | 'cooking' = 'tea'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const tones =
      variant === 'tea'
        ? [
            { freq: 528, gain: 0.16, duration: 2.2 },
            { freq: 792, gain: 0.06, duration: 1.6 },
            { freq: 1056, gain: 0.04, duration: 1.2 },
          ]
        : [
            { freq: 659.25, gain: 0.14, duration: 0.7 },
            { freq: 880, gain: 0.14, duration: 1.1, delay: 0.22 },
          ];

    for (const tone of tones) {
      const startAt = now + (tone.delay ?? 0);
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, startAt);

      amp.gain.setValueAtTime(0.0001, startAt);
      amp.gain.exponentialRampToValueAtTime(tone.gain, startAt + 0.03);
      amp.gain.exponentialRampToValueAtTime(0.0001, startAt + tone.duration);

      osc.connect(amp);
      amp.connect(ctx.destination);

      osc.start(startAt);
      osc.stop(startAt + tone.duration + 0.05);
    }
  } catch {
    // Ignore audio errors if autoplay policy blocks playback
  }
}
