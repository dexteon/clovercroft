// Procedural Web Audio sound effects. No asset files; every sound is synthesized.
import type { SfxAPI } from '../engine/types';

const MASTER_LEVEL = 0.5;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = false;

/** Returns a running context, or null before unlock / when muted / unsupported. */
function live(): AudioContext | null {
  if (muted || !ctx || !master) return null;
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

/** Run a sound body safely: never throws, no-op when unavailable. */
function play(body: (c: AudioContext, out: AudioNode, t: number) => void): void {
  try {
    const c = live();
    if (c && master) body(c, master, c.currentTime + 0.005);
  } catch {
    /* audio must never break the game */
  }
}

function jitter(amount: number): number {
  return 1 + (Math.random() * 2 - 1) * amount;
}

/** Disconnect a chain once its last source ends. */
function cleanup(src: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  src.onended = () => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        /* already gone */
      }
    }
  };
}

/** Oscillator through an envelope gain: fast attack, exponential decay. */
function tone(
  c: AudioContext,
  out: AudioNode,
  type: OscillatorType,
  t: number,
  dur: number,
  gain: number,
  freqFrom: number,
  freqTo = freqFrom,
): void {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqFrom, t);
  if (freqTo !== freqFrom) osc.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
  cleanup(osc, [osc, g]);
}

/** Short bandpassed noise burst. */
function noise(
  c: AudioContext,
  out: AudioNode,
  t: number,
  dur: number,
  gain: number,
  freq: number,
  q: number,
): void {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  const bp = c.createBiquadFilter();
  const g = c.createGain();
  src.buffer = noiseBuf;
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t, Math.random() * 0.5, dur + 0.02);
  cleanup(src, [src, bp, g]);
}

/** Marimba note: sine fundamental plus a quiet, fast-decaying 4x partial. */
function marimba(c: AudioContext, out: AudioNode, t: number, freq: number, ring: number): void {
  tone(c, out, 'sine', t, ring, 0.35, freq);
  tone(c, out, 'sine', t, ring * 0.2, 0.08, freq * 4);
}

const hz = (semitonesFromA4: number) => 440 * Math.pow(2, semitonesFromA4 / 12);

export const sfx: SfxAPI = {
  unlock() {
    try {
      if (typeof window === 'undefined') return;
      if (!ctx) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        ctx = new Ctor();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 24;
        comp.ratio.value = 3;
        comp.attack.value = 0.005;
        comp.release.value = 0.2;
        master = ctx.createGain();
        master.gain.value = muted ? 0 : MASTER_LEVEL;
        master.connect(comp).connect(ctx.destination);
      }
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    } catch {
      ctx = null;
      master = null;
    }
  },

  clack() {
    play((c, out, t) => {
      const f = 1000 * jitter(0.12);
      tone(c, out, 'triangle', t, 0.08, 0.6, f * 1.25, f * 0.7);
      tone(c, out, 'sine', t, 0.06, 0.3, f * 0.6, f * 0.4);
      noise(c, out, t, 0.02, 0.35, 2400, 1.5);
    });
  },

  pop() {
    play((c, out, t) => {
      const f = 380 * jitter(0.08);
      tone(c, out, 'sine', t, 0.08, 0.45, f, f * 2.2);
    });
  },

  chime() {
    play((c, out, t) => {
      marimba(c, out, t, hz(7), 0.5); // E5
      marimba(c, out, t + 0.11, hz(14), 0.7);
    });
  },

  arpeggio() {
    play((c, out, t) => {
      // C major pentatonic: C5 D5 E5 G5 A5 C6 D6 E6 (semitones from A4)
      const steps = [3, 5, 7, 10, 12, 15, 17, 19];
      steps.forEach((s, i) => {
        const last = i === steps.length - 1;
        marimba(c, out, t + i * 0.09, hz(s), last ? 1.4 : 0.35);
      });
    });
  },

  bark() {
    play((c, out, t) => {
      [0, 0.17].forEach((offset, i) => {
        const s = t + offset;
        const base = (i === 0 ? 420 : 460) * jitter(0.05);
        const dur = 0.12;
        const lp = c.createBiquadFilter();
        const formant = c.createBiquadFilter();
        const g = c.createGain();
        lp.type = 'lowpass';
        lp.frequency.value = 2200;
        formant.type = 'bandpass';
        formant.frequency.setValueAtTime(700, s);
        formant.frequency.linearRampToValueAtTime(1300, s + dur * 0.5);
        formant.Q.value = 2;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.linearRampToValueAtTime(0.5, s + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
        lp.connect(formant).connect(g).connect(out);
        const voices: OscillatorNode[] = ['sawtooth', 'square'].map((type, k) => {
          const osc = c.createOscillator();
          osc.type = type as OscillatorType;
          const f = base * (k ? 0.5 : 1);
          osc.frequency.setValueAtTime(f * 0.8, s);
          osc.frequency.exponentialRampToValueAtTime(f * 1.35, s + dur * 0.3);
          osc.frequency.exponentialRampToValueAtTime(f * 0.85, s + dur);
          osc.connect(lp);
          osc.start(s);
          osc.stop(s + dur + 0.02);
          return osc;
        });
        cleanup(voices[0], [...voices, lp, formant, g]);
        noise(c, out, s, dur, 0.2, 2000, 0.8);
      });
    });
  },

  tick() {
    play((c, out, t) => {
      tone(c, out, 'sine', t, 0.025, 0.2, 1800 * jitter(0.08), 1200);
      noise(c, out, t, 0.012, 0.12, 3500, 1);
    });
  },

  setMuted(m: boolean) {
    muted = m;
    try {
      if (ctx && master) {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(m ? 0 : MASTER_LEVEL, now, 0.03);
      }
    } catch {
      /* ignore */
    }
  },

  isMuted() {
    return muted;
  },
};
