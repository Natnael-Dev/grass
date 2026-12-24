import {
  PerspectiveCamera,
  Scene,
  Texture,
  WebGLRenderer,
  type Mesh,
  type Object3D,
  type WebGLRenderTarget,
} from 'three';
import { Soundscape, type SoundState } from './audio/soundscape';
import { clamp, damp, smoothstep } from './core/math';
import { AdaptiveLoad, type Tier } from './core/quality';
import { Input } from './player/input';
import { Player } from './player/player';
import { Stroll } from './player/stroll';
import { Trail } from './player/trail';
import type { Hud } from './ui/hud';
import { createForest } from './world/forest';
import { Grass } from './world/grass';
import { createGround } from './world/ground';
import { bareAt, buildField, placeTrees } from './world/landscape';
import { createWorldUniforms } from './world/material';
import { Post } from './world/post';
import { bakeShadows } from './world/shadows';
import { createSky } from './world/sky';
import { Trees } from './world/trees';

const MUTE_KEY = 'grass:muted';
const FOV = 58;
const LOOK_SMOOTHING = 26;

const remember = {
  get muted(): boolean {
    try {
      return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  },
  set muted(value: boolean) {
    try {
      localStorage.setItem(MUTE_KEY, value ? '1' : '0');
    } catch {
      // Private mode: the choice just lasts for this visit.
    }
  },
};

/** Lets the browser paint between heavy loading steps. */
const breathe = (): Promise<void> => new Promise((done) => setTimeout(done));

export interface AppOptions {
  tier: Tier;
  stroll: boolean;
  headBob: boolean;
  adaptive: boolean;
}

export type App = Awaited<ReturnType<typeof createApp>>;

/** Builds the meadow, then returns the handle that runs and disposes it. */
export async function createApp(canvas: HTMLCanvasElement, hud: Hud, options: AppOptions) {
  const { tier } = options;
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.info.autoReset = false;

  const field = buildField(512);
  const spots = placeTrees();
  const shared = createWorldUniforms(field);
  await breathe();

  const scene = new Scene();
  scene.matrixAutoUpdate = false;
  const camera = new PerspectiveCamera(FOV, 1, 0.06, 700);
  const player = new Player(spots);
  player.headBob = options.headBob;
  player.place(0.5, 32, 0.36, -0.03);
  const trail = new Trail();
  const multisampled = tier.samples > 0;

  const ground = createGround(shared);
  await breathe();
  const trees = new Trees(shared, spots, multisampled);
  scene.add(ground, trees.group);
  await breathe();

  const noShadow = shared.uShadow.value;
  let shadowTarget: WebGLRenderTarget | null = null;
  const bake = (): void => {
    shadowTarget?.dispose();
    const hidden = scene.children.filter((c) => c !== ground && c !== trees.group && c.visible);
    hidden.forEach((c) => (c.visible = false));
    shared.uShadow.value = noShadow;
    trees.setDepthPass(true);
    const baked = bakeShadows(renderer, scene, tier.shadowSize);
    trees.setDepthPass(false);
    hidden.forEach((c) => (c.visible = true));
    shadowTarget = baked.target;
    shared.uShadow.value = baked.target.depthTexture!;
    shared.uShadowMatrix.value.copy(baked.matrix);
  };
  bake();
  await breathe();

  const grass = new Grass(shared, trail, tier.reach);
  scene.add(grass.group, createForest(shared, multisampled), await createSky(shared));
  const post = new Post(renderer, tier.samples);

  const load = new AdaptiveLoad();
  let viewportHeight = 1;
  const resize = (): void => {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    const ratio = Math.min(window.devicePixelRatio, tier.maxPixelRatio) * load.load.resolution;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    viewportHeight = canvas.height;
    post.resize(canvas.width, canvas.height);
    camera.aspect = width / height;
    // Portrait phones would otherwise look through a keyhole.
    camera.fov = FOV + 14 * clamp((1 - camera.aspect) * 2, 0, 1);
    camera.updateProjectionMatrix();
  };
  const applyLoad = (): void => {
    grass.setDensity(tier.density * load.load.density);
    resize();
  };
  applyLoad();

  const audio = new Soundscape(remember.muted);
  const toggleMute = (): void => {
    remember.muted = !remember.muted;
    audio.setMuted(remember.muted);
    hud.setMuted(remember.muted);
  };
  hud.setMuted(remember.muted);

  let stroll: Stroll | null = options.stroll ? new Stroll() : null;
  let pendingYaw = 0;
  let pendingPitch = 0;
  const input = new Input(canvas, hud, {
    look(yaw, pitch) {
      pendingYaw += yaw;
      pendingPitch += pitch;
    },
    engage() {
      stroll = null;
      hud.hideHint();
    },
    toggleMute,
    toggleFps: () => hud.toggleFps(),
  });

  const sound: SoundState = { gust: 0, leaves: 0, bare: 0, speed: 0, steps: 0 };
  const noise = shared.uNoise.value.image as { data: Uint8Array; width: number };
  /** The same rolling gusts the grass shader reads, sampled where the visitor stands. */
  const gustAt = (x: number, z: number, time: number): number => {
    const wrap = (v: number): number => Math.floor((v - Math.floor(v)) * noise.width);
    const u = wrap(x * 0.009 - 0.83 * time * 0.035);
    const v = wrap(z * 0.009 - 0.56 * time * 0.035);
    return smoothstep(0.3, 0.85, noise.data[(v * noise.width + u) * 4]! / 255);
  };

  let time = 40;
  let frame = 0;
  let last = 0;
  let frozen = false;
  let work = 0;
  const workLog: number[] = [];

  const step = (dt: number): void => {
    const ease = damp(LOOK_SMOOTHING, dt);
    player.turn(pendingYaw * ease, pendingPitch * ease);
    pendingYaw *= 1 - ease;
    pendingPitch *= 1 - ease;
    player.update(dt, stroll ? stroll.update(dt, player) : input.intent);
    trail.update(player.x, player.z, player.crouch, dt);
    time += dt;
    shared.uTime.value = time;
    const swell = 0.8 + 0.2 * Math.sin(time * 0.13) + 0.12 * Math.sin(time * 0.31 + 2);
    shared.uWind.value = swell;

    let nearest = Infinity;
    for (const t of spots) nearest = Math.min(nearest, Math.hypot(t.x - player.x, t.z - player.z));
    sound.gust = clamp(gustAt(player.x, player.z, time) * swell, 0, 1);
    sound.leaves = smoothstep(16, 2, nearest);
    sound.bare = bareAt(field, player.x, player.z);
    sound.speed = player.speed;
    sound.steps = player.steps;
    audio.update(dt, sound);
    post.fade = Math.min(1, post.fade + dt / 1.8);
  };

  const draw = (): void => {
    const cos = Math.cos(player.yaw);
    const sin = Math.sin(player.yaw);
    camera.position.set(player.x + cos * player.sway, player.eyeY, player.z - sin * player.sway);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    grass.update(camera, viewportHeight);
    renderer.info.reset();
    post.render(scene, camera);
  };

  const tick = (now: number): void => {
    frame = requestAnimationFrame(tick);
    const raw = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    const start = performance.now();
    if (!frozen) step(Math.min(raw, 0.1));
    draw();
    work = performance.now() - start;
    if (workLog.length < 2000) workLog.push(work);
    hud.countFrame(raw);
    if (options.adaptive && load.sample(raw)) applyLoad();
  };
  const start = (): void => {
    if (frame) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  };
  const stop = (): void => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const listeners = new AbortController();
  const { signal } = listeners;
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  document.addEventListener(
    'visibilitychange',
    () => {
      audio.pause(document.hidden);
      if (document.hidden) stop();
      else start();
    },
    { signal },
  );
  for (const type of ['pointerup', 'keydown'] as const) {
    window.addEventListener(type, () => audio.unlock(), { signal });
  }
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault();
      stop();
      hud.fail('The graphics driver dropped the meadow. Trying to bring it back…', true);
    },
    { signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      bake();
      applyLoad();
      hud.recovered();
      start();
    },
    { signal },
  );

  // Compile everything behind the cover so the first steps do not stutter.
  await renderer.compileAsync(scene, camera);
  draw();

  return {
    start,
    toggleMute,
    dispose(): void {
      stop();
      listeners.abort();
      observer.disconnect();
      input.dispose();
      audio.dispose();
      post.dispose();
      trees.dispose();
      shadowTarget?.dispose();
      const textures = new Set<Texture>();
      scene.traverse((o: Object3D) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const material = mesh.material as { uniforms?: Record<string, { value: unknown }> } & {
          dispose(): void;
        };
        for (const u of Object.values(material.uniforms ?? {})) {
          if (u.value instanceof Texture) textures.add(u.value);
        }
        material.dispose();
      });
      textures.forEach((t) => t.dispose());
      renderer.dispose();
    },
    /** Hooks for tests and screenshots; only exposed with ?debug. */
    debug: {
      player,
      renderer,
      freeze(at: number): void {
        frozen = true;
        time = at;
        shared.uTime.value = at;
        post.fade = 1;
        stroll = null;
      },
      pose(x: number, z: number, yaw: number, pitch: number, crouch = 0): void {
        stroll = null;
        player.place(x, z, yaw, pitch, crouch);
        input.intent.crouch = crouch > 0.5;
        for (let i = 0; i < 4; i++) trail.update(x, z, crouch, 1);
        draw();
      },
      state: () => ({
        x: player.x,
        z: player.z,
        yaw: player.yaw,
        pitch: player.pitch,
        crouch: player.crouch,
        strolling: stroll !== null,
        audio: audio.running,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        load: load.load,
        workLog,
      }),
    },
  };
}
