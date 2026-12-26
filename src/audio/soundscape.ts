import { clamp, damp, lerp } from '../core/math';

export interface SoundState {
  /** Local gust strength, 0..1. */
  gust: number;
  /** How close the nearest tree is, 0..1. */
  leaves: number;
  /** 0 in deep grass, 1 on bare earth. */
  bare: number;
  /** Walking speed in m/s. */
  speed: number;
  /** Running count of footfalls. */
  steps: number;
  /** Bees close by, 0..1. */
  buzz: number;
  rain: number;
  night: boolean;
}

export type Cue = 'flush' | 'hop' | 'plop' | 'croak' | 'thump' | 'pick' | 'puff' | 'shutter';

const NOISE_SECONDS = 5;
const FADE_MS = 900;

/** Everything you hear is synthesised from one noise buffer and a few sine sweeps. */
export class Soundscape {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private low!: { filter: BiquadFilterNode; gain: GainNode };
  private grass!: { filter: BiquadFilterNode; gain: GainNode };
  private leaves!: { filter: BiquadFilterNode; gain: GainNode };
  private rain!: { filter: BiquadFilterNode; gain: GainNode };
  private bees!: GainNode;
  private crickets!: GainNode;
  private steps = 0;
  private nextBird = 4;
  private level = { gust: 0.3, leaves: 0 };
  private rest: ReturnType<typeof setTimeout> | undefined;

  constructor(private muted: boolean) {}

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (this.muted) return; // nothing to hear, so nothing to compute
    if (!('AudioContext' in window)) return; // some browsers have none; the meadow is fine in silence
    if (!this.ctx) this.build();
    // Not only 'suspended': iOS reports 'interrupted' after a phone call.
    if (this.ctx && this.ctx.state !== 'running' && !document.hidden)
      this.ctx.resume().catch(() => undefined);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    clearTimeout(this.rest);
    this.unlock();
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.15);
    // Once it has faded out, stop synthesising altogether.
    if (muted) this.rest = setTimeout(() => this.pause(true), FADE_MS);
  }

  pause(paused: boolean): void {
    if (!this.ctx || (!paused && this.muted)) return;
    (paused ? this.ctx.suspend() : this.ctx.resume()).catch(() => undefined);
  }

  update(dt: number, s: SoundState): void {
    const { ctx } = this;
    if (!ctx || ctx.state !== 'running') {
      this.steps = s.steps;
      return;
    }
    this.level.gust += (s.gust - this.level.gust) * damp(1.6, dt);
    this.level.leaves += (s.leaves - this.level.leaves) * damp(2, dt);
    const { gust, leaves } = this.level;
    const now = ctx.currentTime;
    const ease = (p: AudioParam, v: number): void => void p.setTargetAtTime(v, now, 0.12);
    ease(this.low.gain.gain, 0.05 + gust * gust * 0.3);
    ease(this.low.filter.frequency, lerp(170, 520, gust));
    ease(this.grass.gain.gain, 0.006 + gust * 0.045 + Math.min(s.speed, 5) * 0.004 * (1 - s.bare));
    ease(this.grass.filter.frequency, lerp(2100, 3600, gust));
    ease(this.leaves.gain.gain, leaves * (0.01 + gust * 0.075));

    ease(this.rain.gain.gain, s.rain * 0.085);
    ease(this.bees.gain, s.buzz * 0.02);
    ease(this.crickets.gain, s.night ? 0.012 * (1 - s.rain) : 0);

    if (s.steps !== this.steps) {
      this.steps = s.steps;
      this.footstep(s.bare, clamp(s.speed / 4, 0.25, 1));
    }
    this.nextBird -= dt;
    if (this.nextBird <= 0) {
      this.nextBird = 5 + Math.random() * 13;
      if (!s.night && s.rain < 0.4) this.bird();
    }
  }

  /** A single sound from an animal or a thing. `pan` is -1 left to 1 right, `near` 0..1. */
  cue(cue: Cue, pan = 0, near = 1): void {
    const { ctx } = this;
    if (!ctx || ctx.state !== 'running' || near <= 0) return;
    const out = ctx.createStereoPanner();
    out.pan.value = clamp(pan, -1, 1);
    out.connect(this.master);
    const now = ctx.currentTime;
    const hit = (at: number, length: number, f: number, q: number, level: number): void =>
      this.burst(now + at, length, f, q, level * near, out);
    const tone = (
      at: number,
      length: number,
      from: number,
      to: number,
      level: number,
      type: OscillatorType = 'sine',
    ): void => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(from, now + at);
      osc.frequency.exponentialRampToValueAtTime(to, now + at + length);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now + at);
      gain.gain.linearRampToValueAtTime(level * near, now + at + length * 0.2);
      gain.gain.linearRampToValueAtTime(0, now + at + length);
      osc.connect(gain).connect(out);
      osc.start(now + at);
      osc.stop(now + at + length + 0.02);
    };
    if (cue === 'flush') {
      for (let i = 0; i < 46; i++)
        hit(
          i * 0.038 + Math.random() * 0.03,
          0.055,
          700 + Math.random() * 900,
          0.8,
          0.2 * Math.exp(-i * 0.05),
        );
      for (let i = 0; i < 6; i++)
        tone(0.1 + i * 0.11 + Math.random() * 0.06, 0.07, 3600 + Math.random() * 900, 2900, 0.014);
    } else if (cue === 'hop') hit(0, 0.05, 3800, 2, 0.12);
    else if (cue === 'plop') {
      tone(0.02, 0.09, 260, 720, 0.12);
      hit(0, 0.22, 1100, 0.7, 0.3);
    } else if (cue === 'croak') {
      const base = 90 + Math.random() * 45;
      for (let i = 0; i < 9; i++)
        tone(
          i * 0.034,
          0.03,
          base * 4.2,
          base * 3.6,
          0.03 * Math.sin(((i + 1) / 10) * Math.PI),
          'sawtooth',
        );
    } else if (cue === 'thump')
      for (let i = 0; i < 9; i++)
        hit(i * 0.15 + (i % 2) * 0.05, 0.1, 95, 1.2, 0.5 * Math.exp(-i * 0.22));
    else if (cue === 'pick') hit(0, 0.05, 1900, 1.4, 0.3);
    else if (cue === 'puff') hit(0, 0.4, 1500, 0.4, 0.16);
    else {
      hit(0, 0.03, 3000, 1, 0.4);
      hit(0.09, 0.04, 2200, 1, 0.3);
    }
    setTimeout(() => out.disconnect(), 3000);
  }

  dispose(): void {
    clearTimeout(this.rest);
    void this.ctx?.close();
    this.ctx = null;
  }

  private build(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, ctx.currentTime + 0.05, 0.8);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    this.master.connect(limiter).connect(ctx.destination);

    this.noise = ctx.createBuffer(2, ctx.sampleRate * NOISE_SECONDS, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = this.noise.getChannelData(c);
      let brown = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        brown = brown * 0.97 + white * 0.03;
        data[i] = white * 0.45 + brown * 1.6;
      }
      // Fold the end into the start so the loop has no click.
      const fold = 2000;
      for (let i = 0; i < fold; i++) {
        const w = i / fold;
        data[i] = data[i]! * w + data[data.length - fold + i]! * (1 - w);
      }
    }
    this.low = this.bed('lowpass', 260, 0.4, 0);
    this.grass = this.bed('bandpass', 2600, 0.5, 1.7);
    this.leaves = this.bed('bandpass', 5200, 0.7, 3.1);
    this.rain = this.bed('highpass', 1500, 0.3, 2.3);

    const voice = (
      type: OscillatorType,
      frequency: number,
      to: AudioNode | AudioParam,
    ): OscillatorNode => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency;
      // The overloads do not accept the union, though both are fine to connect to.
      osc.connect(to as AudioNode);
      osc.start();
      return osc;
    };
    const silent = (): GainNode => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.master);
      return g;
    };
    this.bees = silent();
    const soft = ctx.createBiquadFilter();
    soft.frequency.value = 900;
    soft.connect(this.bees);
    const hum = voice('sawtooth', 172, soft);
    const depth = ctx.createGain();
    depth.gain.value = 13;
    voice('sine', 0.9, depth);
    depth.connect(hum.frequency);
    voice('sawtooth', 181, soft);

    // Crickets: a high tone chopped fast, and again slowly.
    this.crickets = silent();
    for (const [pitch, chop, chirp] of [
      [4300, 31, 1.9],
      [4750, 27, 1.35],
    ] as const) {
      const slow = ctx.createGain();
      slow.gain.value = 0;
      slow.connect(this.crickets);
      const fast = ctx.createGain();
      fast.gain.value = 0;
      fast.connect(slow);
      voice('sine', pitch, fast);
      voice('square', chop, fast.gain);
      voice('sine', chirp, slow.gain);
    }
  }

  private bed(
    type: BiquadFilterType,
    frequency: number,
    q: number,
    offset: number,
  ): { filter: BiquadFilterNode; gain: GainNode } {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.loopEnd = NOISE_SECONDS - 2000 / ctx.sampleRate;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start(0, offset);
    return { filter, gain };
  }

  private burst(
    at: number,
    length: number,
    frequency: number,
    q: number,
    level: number,
    out: AudioNode = this.master,
  ): void {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + length * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(out);
    source.start(at, Math.random() * (NOISE_SECONDS - 1), length + 0.05);
  }

  private footstep(bare: number, weight: number): void {
    const now = this.ctx!.currentTime;
    const vary = 0.85 + Math.random() * 0.3;
    this.burst(now, 0.11, 150 * vary, 0.9, 0.5 * weight * (0.4 + bare * 0.6));
    if (bare < 0.7) {
      this.burst(now, 0.24, 2700 * vary, 0.6, 0.15 * weight * (1 - bare));
      this.burst(now + 0.09, 0.3, 4300 * vary, 0.8, 0.08 * weight * (1 - bare));
    }
    if (bare > 0.3) {
      this.burst(now + 0.02, 0.09, 950 * vary, 0.8, 0.2 * weight * bare);
      this.burst(now + 0.07, 0.07, 1900 * vary, 1.2, 0.09 * weight * bare);
    }
  }

  private bird(): void {
    const ctx = this.ctx!;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    pan.connect(this.master);
    const base = 2600 + Math.random() * 1900;
    const notes = 2 + Math.floor(Math.random() * 5);
    const level = 0.008 + Math.random() * 0.014;
    let at = ctx.currentTime + 0.05;
    for (let i = 0; i < notes; i++) {
      const length = 0.06 + Math.random() * 0.12;
      const osc = ctx.createOscillator();
      const from = base * (0.9 + Math.random() * 0.25);
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(from * (0.75 + Math.random() * 0.6), at + length);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(level, at + length * 0.3);
      gain.gain.linearRampToValueAtTime(0, at + length);
      osc.connect(gain).connect(pan);
      osc.start(at);
      osc.stop(at + length + 0.02);
      if (i === notes - 1) osc.onended = () => pan.disconnect();
      at += length + 0.03 + Math.random() * 0.09;
    }
  }
}
