export type TierName = 'low' | 'medium' | 'high';

export interface Tier {
  name: TierName;
  /** Share of each grass tile that is drawn; blades widen to compensate. */
  density: number;
  /** Multiplies the distance of every grass band. */
  reach: number;
  maxPixelRatio: number;
  samples: number;
  shadowSize: number;
  /** Size of the pond's mirror image relative to the screen; 0 reflects plain sky. */
  mirror: number;
}

export const TIERS: Record<TierName, Tier> = {
  low: {
    name: 'low',
    density: 0.4,
    reach: 0.7,
    maxPixelRatio: 1,
    samples: 0,
    shadowSize: 2048,
    mirror: 0,
  },
  medium: {
    name: 'medium',
    density: 0.65,
    reach: 0.85,
    maxPixelRatio: 1.25,
    samples: 2,
    shadowSize: 4096,
    mirror: 0.35,
  },
  high: {
    name: 'high',
    density: 0.92,
    reach: 1,
    maxPixelRatio: 1.5,
    samples: 4,
    shadowSize: 4096,
    mirror: 0.45,
  },
};

export function pickTier(coarsePointer: boolean, cores: number, memoryGb: number): TierName {
  // Budget phones often have eight cores too; it is their memory that gives them away.
  if (coarsePointer ? memoryGb <= 4 : cores <= 4 && memoryGb <= 2) return 'low';
  return coarsePointer || cores <= 4 ? 'medium' : 'high';
}

export interface Load {
  /** Multiplies the pixel ratio. */
  resolution: number;
  /** Multiplies the tier's grass density. */
  density: number;
}

const STEPS: readonly Load[] = [
  { resolution: 1, density: 1 },
  { resolution: 0.85, density: 0.9 },
  { resolution: 0.72, density: 0.75 },
  { resolution: 0.6, density: 0.6 },
  { resolution: 0.5, density: 0.42 },
];

const WINDOW_S = 1.5;
const SLOW_MS = 1000 / 50;
const FAST_MS = 1000 / 58;
/** Slower than this, single steps would take too long to help. */
const CRAWLING_MS = 1000 / 25;
const STALL_S = 0.25;

/**
 * Steps rendering cost down when frames are slow and back up when they have been fast for a while.
 * Every step up that has to be undone doubles the wait before the next try, so it cannot oscillate.
 */
export class AdaptiveLoad {
  private step = 0;
  private elapsed = 0;
  private frames = 0;
  private calm = 0;
  private patience = 4;
  private raised = false;
  private stalls = 0;

  get load(): Load {
    return STEPS[this.step]!;
  }

  /** Feed one frame's duration in seconds. Returns true when `load` changed. */
  sample(dt: number): boolean {
    // One long frame is a tab switch or a stall. Several in a row are a device that cannot keep up.
    this.stalls = dt > STALL_S ? this.stalls + 1 : 0;
    if (this.stalls === 1 || this.stalls === 2) return false;
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < WINDOW_S) return false;
    const ms = (this.elapsed * 1000) / this.frames;
    this.elapsed = 0;
    this.frames = 0;
    if (ms > SLOW_MS && this.step < STEPS.length - 1) {
      if (this.raised) this.patience = Math.min(64, this.patience * 2);
      this.raised = false;
      this.step = Math.min(STEPS.length - 1, this.step + (ms > CRAWLING_MS ? 2 : 1));
      this.calm = 0;
      return true;
    }
    this.calm = ms < FAST_MS ? this.calm + 1 : 0;
    if (this.calm >= this.patience && this.step > 0) {
      this.step--;
      this.calm = 0;
      this.raised = true;
      return true;
    }
    return false;
  }
}
