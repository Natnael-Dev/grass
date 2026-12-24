import { Matrix4 } from 'three';
import { mulberry32 } from '../core/random';
import { Shape, type Vec } from '../core/shape';

/**
 * Plant models in metres, from the ground up. For plants the joint reads
 * (bend with the wind, part of the head, lies on the ground, unused).
 */
const STEM: Vec = [0.045, 0.085, 0.02];
const LEAF: Vec = [0.04, 0.085, 0.018];
const mix = (a: Vec, b: Vec, t: number): Vec => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** The stem's lean, shared by everything that grows on it. */
const lean = (h: number, height: number, curve: number): number =>
  curve * (h / height) ** 2 * height;

function stem(s: Shape, height: number, thick: number, curve = 0.1, color = STEM): void {
  s.paint(color, 0.1).attach(1, 0, 0, 0);
  const points = [0, 0.35, 0.7, 1].map(
    (v): Vec => [lean(v * height, height, curve), v * height, 0],
  );
  s.tube(points, (v) => thick * (1 - 0.35 * v), 3);
}

/** One petal: rooted at the flower's middle, opening outward at `turn`. */
function petal(
  s: Shape,
  at: Vec,
  turn: number,
  o: {
    length: number;
    width: number;
    /** Angle above the horizon at the base, and how much it curls down by the tip. */
    rise: number;
    curl: number;
    cup?: number;
    from: Vec;
    to: Vec;
    nu?: number;
    nv?: number;
    outline?: (v: number) => number;
  },
): void {
  const { length, width, rise, curl, cup = 0 } = o;
  const outline = o.outline ?? ((v: number) => Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.86)));
  const c = Math.cos(turn);
  const d = Math.sin(turn);
  s.surface(
    o.nu ?? 2,
    o.nv ?? 3,
    (u, v) => {
      const across = (u * 2 - 1) * width * outline(v);
      const angle = rise - curl * v * 0.5;
      const out = Math.cos(angle) * v * length;
      const up = Math.sin(angle) * v * length + cup * (u * 2 - 1) ** 2 * width * outline(v);
      return [at[0] + c * out - d * across, at[1] + up, at[2] + d * out + c * across];
    },
    (u, v) => mix(o.from, o.to, Math.min(1, v * 1.5 + Math.abs(u - 0.5) * 0.3)),
  );
}

function blade(s: Shape, y: number, turn: number, length: number, width: number, rise = 0.9): void {
  s.paint(LEAF, 0.35);
  petal(s, [0, y, 0], turn, { length, width, rise, curl: 1.3, from: STEM, to: LEAF, nv: 3 });
}

function poppy(): Shape {
  const s = new Shape();
  const h = 0.5;
  stem(s, h, 0.0032, 0.14, [0.06, 0.085, 0.03]);
  for (let i = 0; i < 5; i++) blade(s, 0.02 + i * 0.022, i * 2.4, 0.15, 0.014, 0.8);
  const top: Vec = [lean(h, h, 0.14), h, 0];
  s.attach(1, 1, 0, 0).paint([0.5, 0.02, 0.01], 0.75);
  for (let i = 0; i < 5; i++) {
    petal(s, [top[0], top[1] + (i % 2) * 0.002, 0], i * 1.2566 + 0.2 * (i % 2), {
      length: 0.052,
      width: 0.034,
      rise: 0.95 - 0.16 * (i % 2),
      curl: 0.7,
      cup: 0.32,
      from: [0.03, 0.004, 0.006],
      to: [0.62, 0.032, 0.012],
      nu: 4,
      nv: 4,
      outline: (v) =>
        0.25 + 0.95 * Math.sin(Math.min(1, v) * Math.PI * 0.62) * (v > 0.96 ? 0.86 : 1),
    });
  }
  s.paint([0.05, 0.07, 0.03]).ball([top[0], h + 0.008, 0], [0.006, 0.009, 0.006], 6, 4);
  s.paint([0.012, 0.009, 0.012]);
  for (let i = 0; i < 9; i++) {
    petal(s, [top[0], h + 0.002, 0], i * 0.698, {
      length: 0.016,
      width: 0.0016,
      rise: 1,
      curl: 0.5,
      from: [0.02, 0.01, 0.02],
      to: [0.015, 0.012, 0.016],
      nu: 1,
      nv: 1,
      outline: (v) => 0.4 + v,
    });
  }
  return s;
}

function daisy(): Shape {
  const s = new Shape();
  const h = 0.34;
  stem(s, h, 0.0026, 0.1);
  for (let i = 0; i < 5; i++) blade(s, 0.01 + i * 0.03, i * 2.1, 0.07, 0.009, 0.6);
  const x = lean(h, h, 0.1);
  s.attach(1, 1, 0, 0).paint([0.6, 0.6, 0.56], 0.5);
  for (let i = 0; i < 19; i++) {
    petal(s, [x, h + (i % 2) * 0.001, 0], (i / 19) * Math.PI * 2, {
      length: 0.029 + 0.002 * (i % 3),
      width: 0.0046,
      rise: 0.22 + 0.1 * (i % 2),
      curl: 0.62,
      from: [0.44, 0.46, 0.34],
      to: [0.66, 0.65, 0.61],
      nu: 1,
      nv: 3,
      outline: (v) => (v > 0.95 ? 0.5 : 0.55 + 0.5 * v),
    });
  }
  s.paint([0.62, 0.36, 0.02], 0.1).ball([x, h + 0.001, 0], [0.0105, 0.006, 0.0105], 8, 4, (_, v) =>
    mix([0.36, 0.17, 0.01], [0.68, 0.42, 0.03], v),
  );
  return s;
}

function cornflower(): Shape {
  const s = new Shape();
  const h = 0.5;
  stem(s, h, 0.0026, 0.12, [0.06, 0.09, 0.045]);
  for (let i = 0; i < 6; i++) blade(s, 0.04 + i * 0.06, i * 2.2, 0.11, 0.005, 1.0);
  const x = lean(h, h, 0.12);
  s.paint([0.05, 0.065, 0.03]).ball([x, h - 0.006, 0], [0.0075, 0.012, 0.0075], 6, 4);
  s.attach(1, 1, 0, 0).paint([0.05, 0.1, 0.6], 0.6);
  for (let i = 0; i < 10; i++) {
    const turn = i * 0.6283;
    // Each outer floret is a little trumpet that splits into teeth.
    for (let k = -1; k <= 1; k++) {
      petal(s, [x + Math.cos(turn) * 0.012, h + 0.009, Math.sin(turn) * 0.012], turn + k * 0.34, {
        length: 0.021 - Math.abs(k) * 0.003,
        width: 0.0042,
        rise: 0.55,
        curl: 0.5,
        from: [0.05, 0.05, 0.36],
        to: [0.075, 0.15, 0.78],
        nu: 1,
        nv: 2,
        outline: (v) => (v > 0.9 ? 0.12 : 0.35 + v),
      });
    }
  }
  for (let i = 0; i < 12; i++) {
    petal(s, [x, h + 0.004, 0], i * 2.4, {
      length: 0.017,
      width: 0.0018,
      rise: 1.25 - (i % 4) * 0.12,
      curl: 0.4,
      from: [0.1, 0.03, 0.3],
      to: [0.2, 0.07, 0.48],
      nu: 1,
      nv: 1,
    });
  }
  return s;
}

function buttercup(): Shape {
  const s = new Shape();
  const heads = [
    [0.4, 0.12, 0],
    [0.34, -0.3, 1.9],
    [0.29, 0.34, 3.6],
  ] as const;
  heads.forEach(([h, curve, turn], k) => {
    const one = new Shape();
    stem(one, h, 0.002, curve);
    const x = lean(h, h, curve);
    one.attach(1, 1, 0, 0).paint([0.75, 0.5, 0.01], 0.4);
    for (let i = 0; i < 5; i++) {
      petal(one, [x, h, 0], i * 1.2566, {
        length: 0.0165,
        width: 0.0115,
        rise: 0.8,
        curl: 0.35,
        cup: 0.25,
        from: [0.5, 0.33, 0.01],
        to: [0.82, 0.6, 0.015],
        nu: 2,
        nv: 2,
        outline: (v) => 0.25 + Math.sin(v * Math.PI * 0.62),
      });
    }
    one.paint([0.5, 0.42, 0.03]).ball([x, h + 0.003, 0], [0.0035, 0.004, 0.0035], 5, 3);
    s.add(one, new Matrix4().makeRotationY(turn + k));
  });
  s.attach(0.6, 0, 0, 0);
  for (let i = 0; i < 7; i++) blade(s, 0.01, i * 0.9, 0.12, 0.016, 0.85);
  return s;
}

/** A dandelion clock. Its head is dropped by the shader once the seeds have flown. */
function dandelion(): Shape {
  const s = new Shape();
  const h = 0.3;
  stem(s, h, 0.003, 0.08, [0.1, 0.1, 0.045]);
  s.attach(0, 0, 0, 0);
  for (let i = 0; i < 9; i++) blade(s, 0.005, i * 0.7, 0.16, 0.017, 0.45);
  const x = lean(h, h, 0.08);
  s.attach(1, 0, 0, 0).paint([0.2, 0.2, 0.11]).ball([x, h, 0], [0.005, 0.005, 0.005], 6, 4);
  s.attach(1, 1, 0, 0);
  const n = 40;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * i + 1) / n;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const d: Vec = [Math.cos(a) * r, y, Math.sin(a) * r];
    const t: Vec = [-Math.sin(a), 0, Math.cos(a)];
    const b: Vec = [d[1] * t[2], d[2] * t[0] - d[0] * t[2], -d[1] * t[0]];
    const at = (k: number, p: number, q: number): Vec => [
      x + d[0] * k + t[0] * p + b[0] * q,
      h + d[1] * k + t[1] * p + b[1] * q,
      d[2] * k + t[2] * p + b[2] * q,
    ];
    s.paint([0.3, 0.28, 0.22], 0.5);
    s.surface(1, 1, (u, v) => at(0.005 + v * 0.021, (u - 0.5) * 0.0006, 0));
    s.paint([0.62, 0.62, 0.6], 0.9);
    for (let k = 0; k < 3; k++) {
      const c = Math.cos(k * 1.047 + i);
      const e = Math.sin(k * 1.047 + i);
      s.surface(1, 1, (u, v) => {
        const along = (v - 0.5) * 0.017;
        const wide = (u - 0.5) * 0.0011;
        return at(0.026 + Math.abs(along) * 0.35, along * c - wide * e, along * e + wide * c);
      });
    }
  }
  return s;
}

function clover(): Shape {
  const s = new Shape();
  const rnd = mulberry32(3);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4;
    const r = 0.02 + 0.075 * rnd();
    const h = 0.05 + 0.06 * rnd();
    const at: Vec = [Math.cos(a) * r, h, Math.sin(a) * r];
    s.attach(0.5, 0, 0, 0)
      .paint(STEM)
      .tube([[at[0] * 0.3, 0, at[2] * 0.3], at], () => 0.0011, 3);
    s.paint(LEAF, 0.4);
    for (let k = 0; k < 3; k++) {
      petal(s, at, a + k * 2.094, {
        length: 0.021,
        width: 0.011,
        rise: 0.25,
        curl: 0.3,
        from: [0.05, 0.1, 0.025],
        to: [0.032, 0.08, 0.015],
        nu: 2,
        nv: 3,
        outline: (v) => 0.15 + Math.sin(v * Math.PI * 0.7),
      });
    }
  }
  for (let i = 0; i < 2; i++) {
    const at: Vec = [0.03 - i * 0.075, 0.16 - i * 0.03, i * 0.05];
    s.attach(1, 0, 0, 0)
      .paint(STEM)
      .tube([[at[0] * 0.4, 0, at[2] * 0.4], at], () => 0.0014, 3);
    s.paint([0.5, 0.42, 0.42], 0.5);
    for (let k = 0; k < 18; k++) {
      const y = 1 - (k + 0.5) / 18;
      const rr = Math.sqrt(Math.max(0, 1 - y * y));
      const c: Vec = [
        at[0] + Math.cos(k * 2.4) * rr * 0.007,
        at[1] + 0.005 + y * 0.006,
        at[2] + Math.sin(k * 2.4) * rr * 0.007,
      ];
      petal(s, c, k * 2.4, {
        length: 0.0085,
        width: 0.0018,
        rise: y * 1.4,
        curl: 0.2,
        from: [0.42, 0.24, 0.28],
        to: [0.62, 0.55, 0.53],
        nu: 1,
        nv: 1,
      });
    }
  }
  return s;
}

function seedGrass(): Shape {
  const s = new Shape();
  const rnd = mulberry32(8);
  for (let k = 0; k < 3; k++) {
    const h = 0.95 - k * 0.14;
    const curve = 0.22 + k * 0.08;
    const one = new Shape();
    stem(one, h, 0.0016, curve, [0.15, 0.125, 0.06]);
    one.paint([0.26, 0.19, 0.1], 0.5);
    for (let i = 0; i < 26; i++) {
      const y = h * (0.74 + 0.27 * (i / 26));
      const spread = 0.05 * (1 - i / 30) * (0.4 + rnd());
      petal(one, [lean(y, h, curve), y, 0], i * 2.4, {
        length: 0.014 + spread,
        width: 0.0024,
        rise: 0.9,
        curl: 1.1,
        from: [0.16, 0.13, 0.06],
        to: [0.33, 0.24, 0.13],
        nu: 1,
        nv: 2,
        outline: (v) => (v < 0.4 ? 0.2 : 1),
      });
    }
    s.add(one, new Matrix4().makeRotationY(k * 2.2).setPosition(k * 0.03, 0, 0));
  }
  return s;
}

function fern(): Shape {
  const s = new Shape().attach(0.45, 0, 0, 0);
  for (let f = 0; f < 9; f++) {
    const turn = f * 2.4;
    const length = 0.55 + 0.12 * (f % 3);
    const c = Math.cos(turn);
    const d = Math.sin(turn);
    const spine = (v: number): [number, number] => [
      length * v * (0.55 + 0.45 * v),
      length * (1.05 * v - 0.72 * v * v),
    ];
    s.paint([0.04, 0.06, 0.02]).tube(
      [0, 0.33, 0.66, 1].map((v): Vec => {
        const [o, y] = spine(v);
        return [c * o, y, d * o];
      }),
      (v) => 0.003 * (1 - v * 0.8),
      3,
    );
    s.paint([0.035, 0.08, 0.016], 0.5);
    for (let i = 1; i < 14; i++) {
      const v = i / 14;
      const [o, y] = spine(v);
      const reach = 0.13 * Math.sin(Math.PI * Math.pow(v, 0.65)) + 0.008;
      for (const side of [-1, 1]) {
        petal(s, [c * o, y, d * o], turn + side * 1.25, {
          length: reach,
          width: 0.0155,
          rise: 0.1,
          curl: 0.5,
          from: [0.045, 0.095, 0.02],
          to: [0.03, 0.075, 0.013],
          nu: 1,
          nv: 1,
          outline: (q) => 1 - q * 0.85,
        });
      }
    }
  }
  return s;
}

function mushroom(): Shape {
  const s = new Shape();
  const caps = [
    [0, 0, 0.11, 0.055],
    [0.07, 0.03, 0.07, 0.036],
    [-0.05, 0.06, 0.05, 0.026],
  ] as const;
  for (const [x, z, h, r] of caps) {
    s.paint([0.42, 0.36, 0.27], 0.15).tube(
      [
        [x, -0.01, z],
        [x + 0.004, h * 0.5, z],
        [x, h, z],
      ],
      (v) => r * (0.3 - 0.1 * v),
      8,
    );
    // Cap and gills as one turned profile.
    s.surface(
      16,
      8,
      (u, v) => {
        const a = -u * Math.PI * 2;
        const top = v < 0.7;
        const k = top ? Math.sin((v / 0.7) * Math.PI * 0.5) : 1 - (v - 0.7) / 0.36;
        const y = top ? Math.cos((v / 0.7) * Math.PI * 0.5) * r * 0.62 : (1 - k) * r * 0.16;
        return [x + Math.cos(a) * k * r, h + y, z + Math.sin(a) * k * r];
      },
      (u, v) =>
        v > 0.72
          ? [0.34, 0.26, 0.17]
          : mix([0.17, 0.075, 0.028], [0.3, 0.165, 0.075], v + Math.sin(u * 40) * 0.08),
    );
  }
  return s;
}

/** Fallen leaves, scattered flat. */
function litter(): Shape {
  const s = new Shape();
  const rnd = mulberry32(6);
  const tones: Vec[] = [
    [0.16, 0.075, 0.02],
    [0.2, 0.13, 0.03],
    [0.09, 0.05, 0.022],
  ];
  for (let i = 0; i < 5; i++) {
    s.attach(0, 0, 1, 0).paint(tones[i % 3]!, 0.25);
    const at: Vec = [(rnd() - 0.5) * 0.7, 0.012, (rnd() - 0.5) * 0.7];
    petal(s, at, rnd() * 6.3, {
      length: 0.07 + rnd() * 0.04,
      width: 0.016,
      rise: 0.12,
      curl: 0.5 * rnd(),
      cup: 0.5,
      from: tones[(i + 1) % 3]!,
      to: tones[i % 3]!,
      nu: 2,
      nv: 4,
    });
  }
  return s;
}

function reeds(): Shape {
  const s = new Shape();
  const rnd = mulberry32(17);
  s.attach(0.8, 0, 0, 0);
  for (let i = 0; i < 13; i++) {
    const at: Vec = [(rnd() - 0.5) * 0.35, -0.3, (rnd() - 0.5) * 0.35];
    petal(s.paint([0.05, 0.085, 0.025], 0.4), at, rnd() * 6.3, {
      length: 1.35 + rnd() * 0.6,
      width: 0.011,
      rise: 1.42,
      curl: 0.35 + rnd() * 0.5,
      from: [0.05, 0.07, 0.025],
      to: [0.075, 0.105, 0.03],
      nu: 1,
      nv: 5,
      outline: (v) => 1 - v ** 4,
    });
  }
  for (let i = 0; i < 3; i++) {
    const x = (rnd() - 0.5) * 0.3;
    const z = (rnd() - 0.5) * 0.3;
    const h = 1.35 + rnd() * 0.4;
    s.paint([0.08, 0.1, 0.035]).tube(
      [
        [x, -0.3, z],
        [x, h * 0.6, z],
        [x + 0.03, h + 0.14, z],
      ],
      () => 0.0035,
      3,
    );
    s.paint([0.1, 0.048, 0.02]).ball([x + 0.02, h - 0.06, z], [0.0135, 0.095, 0.0135], 7, 7);
  }
  return s;
}

function lilypad(): Shape {
  const s = new Shape();
  const rnd = mulberry32(29);
  for (let i = 0; i < 6; i++) {
    const x = (rnd() - 0.5) * 1.1;
    const z = (rnd() - 0.5) * 1.1;
    const r = 0.09 + rnd() * 0.08;
    const turn = rnd() * 6.3;
    s.paint([0.045, 0.1, 0.025], 0.15).surface(
      14,
      2,
      (u, v) => {
        const a = turn + 0.16 + u * 5.96;
        return [x + Math.cos(a) * r * v, 0.012 + 0.006 * v * v, z + Math.sin(a) * r * v];
      },
      (_, v) => mix([0.09, 0.14, 0.04], [0.038, 0.09, 0.02], v),
    );
    if (i > 1) continue;
    s.paint([0.6, 0.5, 0.52], 0.6);
    for (let k = 0; k < 16; k++) {
      petal(s, [x, 0.02, z], k * 0.785 + (k >> 3) * 0.4, {
        length: 0.06 - (k >> 3) * 0.014,
        width: 0.012,
        rise: 0.6 + (k >> 3) * 0.45,
        curl: -0.3,
        from: [0.55, 0.3, 0.38],
        to: [0.7, 0.62, 0.64],
        nu: 1,
        nv: 3,
      });
    }
    s.paint([0.65, 0.42, 0.03]).ball([x, 0.034, z], [0.011, 0.011, 0.011], 6, 4);
  }
  return s;
}

export interface Species {
  id: string;
  label: string;
  /** Distance at which the full model hands over to a dab of colour, or vanishes. */
  reach: number;
  /** Head height and radius in metres. */
  height: number;
  head: number;
  /** Set for flowers: seen from afar in this colour, visited by insects, can be picked. */
  bloom?: Vec;
  shape(): Shape;
}

export const SPECIES = [
  {
    id: 'poppy',
    label: 'poppy',
    reach: 12,
    height: 0.5,
    head: 0.05,
    bloom: [0.5, 0.026, 0.012],
    shape: poppy,
  },
  {
    id: 'daisy',
    label: 'daisy',
    reach: 9,
    height: 0.34,
    head: 0.031,
    bloom: [0.52, 0.5, 0.42],
    shape: daisy,
  },
  {
    id: 'cornflower',
    label: 'cornflower',
    reach: 10,
    height: 0.5,
    head: 0.032,
    bloom: [0.07, 0.12, 0.62],
    shape: cornflower,
  },
  {
    id: 'buttercup',
    label: 'buttercup',
    reach: 9,
    height: 0.38,
    head: 0.026,
    bloom: [0.72, 0.5, 0.015],
    shape: buttercup,
  },
  {
    id: 'dandelion',
    label: 'dandelion clock',
    reach: 9,
    height: 0.3,
    head: 0.028,
    shape: dandelion,
  },
  { id: 'clover', label: 'clover', reach: 7, height: 0.16, head: 0.013, shape: clover },
  { id: 'seedgrass', label: 'seed grass', reach: 15, height: 0.9, head: 0.03, shape: seedGrass },
  { id: 'fern', label: 'fern', reach: 24, height: 0.4, head: 0.3, shape: fern },
  { id: 'mushroom', label: 'mushrooms', reach: 10, height: 0.1, head: 0.05, shape: mushroom },
  { id: 'litter', label: 'fallen leaves', reach: 9, height: 0, head: 0.1, shape: litter },
  { id: 'reeds', label: 'cattails', reach: 60, height: 1.4, head: 0.1, shape: reeds },
  { id: 'lily', label: 'water lily', reach: 45, height: 0.05, head: 0.3, shape: lilypad },
] as const satisfies readonly Species[];

export type SpeciesId = (typeof SPECIES)[number]['id'];
