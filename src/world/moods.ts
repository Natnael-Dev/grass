import { Vector3, type IUniform } from 'three';
import { clamp, damp, lerp } from '../core/math';
import { SUN } from './landscape';
import type { WorldUniforms } from './material';

export type MoodName = 'golden' | 'morning' | 'night';
export const MOODS: readonly MoodName[] = ['golden', 'morning', 'night'];

type Rgb = readonly [number, number, number];
interface Mood {
  sun: Rgb;
  sunLight: Rgb;
  skyLight: Rgb;
  hazeFar: Rgb;
  hazeSun: Rgb;
  /** Haze per metre away from the sun, and toward it. */
  haze: readonly [number, number];
  skyTint: Rgb;
  glow: Rgb;
  shafts: Rgb;
  exposure: number;
  saturation: number;
}

const toward = (elevation: number, azimuth: number): Rgb => {
  const e = (elevation * Math.PI) / 180;
  const a = (azimuth * Math.PI) / 180;
  return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
};

const LOOKS: Record<MoodName, Mood> = {
  // Graded against the reference video. The other two are variations of it.
  golden: {
    sun: SUN,
    sunLight: [2.85, 2.08, 1.12],
    skyLight: [0.31, 0.37, 0.23],
    hazeFar: [0.1, 0.125, 0.11],
    hazeSun: [0.46, 0.37, 0.24],
    haze: [0.0007, 0.003],
    skyTint: [1, 1, 1],
    glow: [1, 1, 1],
    shafts: [1.55, 1.12, 0.62],
    exposure: 1.08,
    saturation: 1.08,
  },
  morning: {
    sun: toward(13, -84),
    sunLight: [2.3, 1.72, 1.2],
    skyLight: [0.4, 0.45, 0.4],
    hazeFar: [0.3, 0.34, 0.36],
    hazeSun: [0.78, 0.62, 0.46],
    haze: [0.011, 0.017],
    skyTint: [0.98, 0.94, 0.98],
    glow: [0.75, 0.6, 0.5],
    shafts: [1.3, 0.98, 0.72],
    exposure: 1.02,
    saturation: 1.02,
  },
  night: {
    sun: toward(29, -106),
    sunLight: [0.27, 0.36, 0.52],
    skyLight: [0.03, 0.045, 0.07],
    hazeFar: [0.009, 0.015, 0.027],
    hazeSun: [0.035, 0.05, 0.075],
    haze: [0.003, 0.006],
    skyTint: [0.035, 0.05, 0.095],
    glow: [0.05, 0.075, 0.12],
    shafts: [0.12, 0.16, 0.24],
    exposure: 2.5,
    // Eyes hardly see colour by moonlight.
    saturation: 0.62,
  },
};

export interface SkyUniforms {
  [name: string]: IUniform;
  uSkyTint: IUniform<Vector3>;
  uGlowTint: IUniform<Vector3>;
  uNight: IUniform<number>;
  uRain: IUniform<number>;
  uRainbow: IUniform<number>;
}

const RAINBOW_SECONDS = 75;

/** Time of day and weather, written into the uniforms every material shares. */
export class Atmosphere {
  mood: MoodName = 'golden';
  raining = false;
  readonly sky: SkyUniforms = {
    uSkyTint: { value: new Vector3() },
    uGlowTint: { value: new Vector3() },
    uNight: { value: 0 },
    uRain: { value: 0 },
    uRainbow: { value: 0 },
  };
  readonly shafts = new Vector3();
  exposure = 1;
  saturation = 1;
  private bow = 0;

  constructor(private readonly shared: WorldUniforms) {
    this.apply();
  }

  /** How hard it rains right now, 0..1. */
  get rain(): number {
    return this.sky.uRain.value;
  }
  get rainbow(): number {
    return this.sky.uRainbow.value;
  }

  setMood(mood: MoodName): void {
    this.mood = mood;
    this.apply();
  }

  toggleRain(): void {
    // A shower called off before it really fell leaves no rainbow.
    if (this.raining && this.rain > 0.4) this.bow = RAINBOW_SECONDS;
    this.raining = !this.raining;
  }

  update(dt: number): void {
    const { uRain, uRainbow } = this.sky;
    const { uWet } = this.shared;
    uRain.value = approach(uRain.value, this.raining ? 1 : 0, dt / 5);
    uWet.value = approach(uWet.value, uRain.value > 0.4 ? 1 : 0, dt / (this.raining ? 9 : 60));
    this.bow = this.raining ? 0 : Math.max(0, this.bow - dt);
    const seen =
      this.mood !== 'night' && this.bow > 0 && uRain.value < 0.5 ? clamp(this.bow / 12, 0, 1) : 0;
    uRainbow.value += (seen - uRainbow.value) * damp(0.5, dt);
    this.apply();
  }

  private apply(): void {
    const m = LOOKS[this.mood];
    const { shared, sky } = this;
    const rain = sky.uRain.value;
    const grey = (c: Rgb, k: number, out: { x: number; y: number; z: number }): void => {
      const flat = (c[0] + c[1] + c[2]) / 3;
      out.x = lerp(c[0], flat * 0.94, rain * 0.7) * k;
      out.y = lerp(c[1], flat, rain * 0.7) * k;
      out.z = lerp(c[2], flat * 1.06, rain * 0.7) * k;
    };
    shared.uSun.value.set(...m.sun);
    grey(m.sunLight, 1 - 0.86 * rain, shared.uSunLight.value);
    grey(m.skyLight, 1 + 0.35 * rain, shared.uSkyLight.value);
    grey(m.hazeFar, 1 + 0.9 * rain, shared.uHazeFar.value);
    grey(m.hazeSun, 1 - 0.4 * rain, shared.uHazeSun.value);
    shared.uHazeFar.value.w = m.haze[0] + 0.0045 * rain;
    shared.uHazeSun.value.w = m.haze[1] + 0.003 * rain;
    sky.uSkyTint.value.set(...m.skyTint);
    sky.uGlowTint.value.set(...m.glow).multiplyScalar(1 - rain);
    sky.uNight.value = this.mood === 'night' ? 1 : 0;
    this.shafts.set(...m.shafts).multiplyScalar(1 - rain);
    this.exposure = m.exposure;
    this.saturation = m.saturation;
  }
}

const approach = (from: number, to: number, by: number): number =>
  from < to ? Math.min(to, from + by) : Math.max(to, from - by);
