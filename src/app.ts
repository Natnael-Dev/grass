import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type WebGLRenderTarget,
} from 'three';
import { Soundscape, type SoundState } from './audio/soundscape';
import { clamp, damp, smoothstep } from './core/math';
import { AdaptiveLoad, type Tier } from './core/quality';
import { Bouquet } from './play/bouquet';
import { Journal } from './play/journal';
import { Kite } from './play/kite';
import { Input, type Action } from './player/input';
import { Player } from './player/player';
import { Stroll } from './player/stroll';
import { Trail } from './player/trail';
import type { Hud } from './ui/hud';
import { Panels } from './ui/panels';
import { Air } from './world/air';
import { Flora, type Plant } from './world/flora';
import { createForest } from './world/forest';
import { Grass } from './world/grass';
import { createGround, groundMaterial } from './world/ground';
import { BENCH, SWING, bareAt, BRIDGE, heightAt, placeTrees } from './world/landscape';
import { createWorldUniforms, fillWorldUniforms } from './world/material';
import { Atmosphere, MOODS, type MoodName } from './world/moods';
import { Places } from './world/places';
import { colorType, Post } from './world/post';
import { bakeShadows } from './world/shadows';
import { createSky } from './world/sky';
import { SPECIES } from './world/species';
import { startSurveys } from './world/surveyor';
import { viewOf, type View } from './world/tiles';
import { Trees } from './world/trees';
import { Water } from './world/water';
import { Wildlife, type Senses } from './world/wildlife';

const MUTE_KEY = 'grass:muted';
const FOV = 58;
const LOOK_SMOOTHING = 26;
const MOOD_LABELS: Record<MoodName, string> = {
  golden: 'Late sun',
  morning: 'Misty morning',
  night: 'Moonlit night',
};
const REACH = 1.5;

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

  const survey = startSurveys([
    'field',
    'ground',
    'noise',
    ...(tier.mirror > 0 ? (['mirror'] as const) : []),
  ]);
  const spots = placeTrees();
  const shared = createWorldUniforms();
  const sky = new Atmosphere(shared);
  const scene = new Scene();
  scene.matrixAutoUpdate = false;
  const camera = new PerspectiveCamera(FOV, 1, 0.06, 700);
  const post = new Post(renderer, tier.samples, shared.uSun.value, sky.shafts);

  // Compiling shaders takes a phone as long as building the world. So each part is submitted as
  // soon as it exists, and the slow work that no shader has to wait for comes last.
  const submit = (part: Object3D): Promise<void> => {
    post.submit(part, scene, camera);
    return breathe();
  };
  const soil = groundMaterial(shared);
  const mirrorSoil = tier.mirror > 0 ? groundMaterial(shared, true) : null;
  // Stands in for the ground. A program also depends on which of these two its mesh has.
  const corner = new BufferAttribute(new Float32Array(3), 3);
  const patch = new BufferGeometry();
  patch.setAttribute('position', corner).setAttribute('normal', corner);
  for (const m of [soil, mirrorSoil]) if (m) await submit(new Mesh(patch, m));
  const domeReady = createSky(shared, sky.sky);
  domeReady.catch(() => undefined); // reported where it is awaited
  const multisampled = tier.samples > 0;
  const trees = new Trees(shared, spots, multisampled);
  await submit(trees.group);
  trees.setDepthPass(true);
  await submit(trees.group);
  trees.setDepthPass(false);
  const water = new Water(shared, sky.sky.uRain, tier.mirror, colorType(renderer));
  water.mesh.renderOrder = 7;
  await submit(water.mesh);
  const air = new Air(shared);
  await submit(air.group);
  const kite = new Kite(shared);
  await submit(kite.group);
  const bouquet = new Bouquet(shared);
  await submit(bouquet.mesh);
  const forest = createForest(shared, multisampled);
  await submit(forest);
  const dome = await domeReady;
  await submit(dome);

  const field = await survey('field');
  const places = new Places(shared, field, spots);
  await submit(places.group);
  const player = new Player(spots, places.obstacles);
  player.headBob = options.headBob;
  player.place(0.5, 32, 0.36, -0.03);
  const trail = new Trail();
  const grass = new Grass(shared, field, trail, tier.reach);
  await submit(grass.group);
  const flora = new Flora(shared, field, spots, trail);
  await submit(flora.group);

  const ground = createGround(soil, await survey('ground'));
  await breathe();
  scene.add(ground, trees.group, places.group);
  const mirrored = new Set<Object3D>([trees.group, places.group, forest, dome]);
  if (mirrorSoil) {
    const mirrorGround = createGround(mirrorSoil, await survey('mirror'), true);
    mirrorGround.visible = false;
    scene.add(mirrorGround);
    mirrored.add(mirrorGround);
  }
  const solid = new Set<Object3D>([ground, trees.group, places.group]);
  await breathe();

  const noShadow = shared.uShadow.value;
  let shadowTarget: WebGLRenderTarget | null = null;
  const bake = (): void => {
    shadowTarget?.dispose();
    const hidden = scene.children.filter((c) => c.visible && !solid.has(c));
    hidden.forEach((c) => (c.visible = false));
    shared.uShadow.value = noShadow;
    trees.setDepthPass(true);
    const baked = bakeShadows(renderer, scene, tier.shadowSize, shared.uSun.value);
    trees.setDepthPass(false);
    hidden.forEach((c) => (c.visible = true));
    shadowTarget = baked.target;
    shared.uShadow.value = baked.target.depthTexture!;
    shared.uShadowMatrix.value.copy(baked.matrix);
  };

  const audio = new Soundscape(remember.muted);
  const journal = new Journal((entry) => panels.note(`${entry.name}, added to your journal`));
  const cueAt = (cue: Parameters<Soundscape['cue']>[0], x: number, z: number): void => {
    const [dx, dz] = [x - player.x, z - player.z];
    const d = Math.hypot(dx, dz) || 1;
    const right = (dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / d;
    audio.cue(cue, right * 0.8, clamp(1.15 - d / 34, 0, 1));
  };
  const wildlife = new Wildlife(shared, flora, field, spots, {
    seen: (id) => journal.note(id),
    cue: cueAt,
    splash: (x, z) => water.splash(x, z),
  });
  scene.add(
    grass.group,
    flora.group,
    forest,
    dome,
    water.mesh,
    air.group,
    kite.group,
    bouquet.mesh,
    wildlife.group,
  );
  await submit(wildlife.group);
  fillWorldUniforms(shared, field, await survey('noise'));
  await breathe();

  const load = new AdaptiveLoad();
  let viewportHeight = 1;
  const view: View = { x: 0, z: 0, forwardX: 0, forwardZ: -1, half: 1, pixel: 0.001 };
  /** 0 is the naked eye, 1 a long lens. Only the camera changes it. */
  let zoom = 0;
  let shooting = false;
  let ratioOverride = 0;
  const focusLens = (): void => {
    // Portrait phones would otherwise look through a keyhole.
    const natural = FOV + 14 * clamp((1 - camera.aspect) * 2, 0, 1);
    camera.fov = natural * Math.pow(0.24, zoom);
    camera.updateProjectionMatrix();
  };
  let screenRatio = window.devicePixelRatio;
  const resize = (): void => {
    screenRatio = window.devicePixelRatio;
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    const ratio = ratioOverride || Math.min(screenRatio, tier.maxPixelRatio) * load.load.resolution;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    viewportHeight = canvas.height;
    post.resize(canvas.width, canvas.height);
    water.resize(canvas.width, canvas.height);
    camera.aspect = width / height;
    focusLens();
  };
  const applyLoad = (): void => {
    grass.setDensity(tier.density * load.load.density);
    resize();
  };
  applyLoad();

  // Kept here as well as in storage, which may be blocked or full.
  let muted = remember.muted;
  const toggleMute = (): void => {
    muted = !muted;
    remember.muted = muted;
    audio.setMuted(muted);
    hud.setMuted(muted);
  };
  hud.setMuted(muted);

  let stroll: Stroll | null = options.stroll ? new Stroll() : null;
  let pendingYaw = 0;
  let pendingPitch = 0;

  // What the visitor is sitting on, if anything.
  let seat: 'bench' | 'swing' | null = null;
  const swing = { angle: 0, speed: 0 };
  const seatPoint = new Vector3();
  const stand = (): void => {
    if (!seat) return;
    const { yaw, pitch } = player;
    if (seat === 'bench') {
      player.place(
        BENCH.x - Math.sin(BENCH.yaw) * 0.85,
        BENCH.z - Math.cos(BENCH.yaw) * 0.85,
        yaw,
        pitch,
      );
    } else player.place(SWING.x + 0.75, SWING.z, yaw, pitch);
    seat = null;
  };
  /** What the E key would do here. */
  const offer = (): { text: string; plant?: Plant; sit?: 'bench' | 'swing' } | null => {
    if (seat) return { text: 'Get up' };
    if (Math.hypot(player.x - SWING.x, player.z - SWING.z) < REACH)
      return { text: 'Sit on the swing', sit: 'swing' };
    if (Math.hypot(player.x - BENCH.x, player.z - BENCH.z) < REACH)
      return { text: 'Sit down', sit: 'bench' };
    const x = player.x - Math.sin(player.yaw) * 0.75;
    const z = player.z - Math.cos(player.yaw) * 0.75;
    const plant = flora.nearest(
      x,
      z,
      0.7,
      (k) => 'bloom' in SPECIES[k]! || SPECIES[k]!.id === 'dandelion',
    );
    if (!plant) return null;
    const { id, label } = SPECIES[plant.species]!;
    return { text: id === 'dandelion' ? 'Blow the seeds away' : `Pick the ${label}`, plant };
  };
  const blow = (p: Plant, vx: number, vz: number): void => {
    const y = heightAt(p.x, p.z) + SPECIES[p.species]!.height * p.scale;
    flora.blow(p);
    air.burst(p.x, y, p.z, vx, vz);
    cueAt('puff', p.x, p.z);
    journal.note('seeds');
  };
  const use = (): void => {
    const found = offer();
    if (!found) return;
    if (seat) stand();
    else if (found.sit) {
      seat = found.sit;
      player.lying = false;
      if (seat === 'bench')
        pendingYaw = Math.atan2(Math.sin(BENCH.yaw - player.yaw), Math.cos(BENCH.yaw - player.yaw));
      else {
        pendingYaw = -Math.atan2(Math.sin(player.yaw), Math.cos(player.yaw));
        swing.speed = 0.35;
      }
      journal.note(seat);
    } else if (found.plant) {
      const p = found.plant;
      if (SPECIES[p.species]!.id === 'dandelion')
        return blow(p, -Math.sin(player.yaw) * 4, -Math.cos(player.yaw) * 4);
      flora.pick(p);
      bouquet.add(p.species);
      panels.holding(bouquet.count);
      cueAt('pick', p.x, p.z);
    }
  };

  let nextMood: MoodName | null = null;
  const setMood = (mood: MoodName): void => {
    sky.setMood(mood);
    bake();
    if (mood === 'night') journal.note('firefly');
    if (mood === 'morning') journal.note('mist');
  };
  const shoot = (on: boolean): void => {
    shooting = on;
    zoom = 0;
    panels.shoot(on);
    post.setLens(on);
    bouquet.mesh.visible = !on && bouquet.count > 0;
    if (on && document.pointerLockElement) document.exitPointerLock();
    resize();
  };
  const savePhoto = (): void => {
    // One frame at twice the detail, however low the live picture had to go.
    ratioOverride = Math.min(2, 3840 / (canvas.clientWidth || 1));
    grass.setDensity(tier.density);
    resize();
    draw();
    canvas.toBlob((blob) => {
      if (!blob) return panels.say('This browser could not save the photo');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `meadow-${Date.now()}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      panels.say('Photo saved to your downloads');
    });
    ratioOverride = 0;
    applyLoad();
    draw();
    audio.cue('shutter');
  };
  const act = (action: Action): void => {
    if (action === 'mute') return toggleMute();
    if (action === 'fps') return hud.toggleFps();
    if (action === 'close') {
      panels.openMenu(false);
      panels.read(null);
      if (shooting) shoot(false);
      return;
    }
    if (action === 'journal') return panels.read(panels.reading ? null : journal.found);
    if (action === 'time') {
      const now = nextMood ?? sky.mood;
      nextMood = MOODS[(MOODS.indexOf(now) + 1) % MOODS.length]!;
      return panels.say(MOOD_LABELS[nextMood]);
    }
    if (action === 'rain') {
      sky.toggleRain();
      return panels.say(sky.raining ? 'Rain is coming' : 'The rain is passing');
    }
    if (action === 'photo') return shoot(!shooting);
    stroll = null;
    hud.hideHint();
    if (action === 'use') use();
    else if (action === 'lie') {
      stand();
      player.lying = !player.lying;
    } else if (action === 'kite') {
      kite.toggle();
      if (kite.flying) journal.note('kite');
    } else {
      bouquet.clear();
      panels.holding(0);
    }
  };
  const panels = new Panels({
    act,
    lens(to, blur) {
      zoom = to;
      post.setLens(shooting && blur);
      focusLens();
    },
    shutter: savePhoto,
  });

  const input = new Input(canvas, hud, {
    look(yaw, pitch) {
      pendingYaw += yaw;
      pendingPitch += pitch;
    },
    engage() {
      stroll = null;
      hud.hideHint();
      if (seat === 'bench' && (input.intent.forward || input.intent.strafe)) stand();
    },
    act,
    zoom(by) {
      if (shooting) panels.zoomBy(-by / 1500);
    },
    canLock: () => !shooting && !panels.reading,
  });

  const sound: SoundState = {
    gust: 0,
    leaves: 0,
    bare: 0,
    speed: 0,
    steps: 0,
    buzz: 0,
    rain: 0,
    night: false,
  };
  const senses: Senses = {
    time: 0,
    x: 0,
    z: 0,
    eyeY: 0,
    yaw: 0,
    speed: 0,
    low: 0,
    still: 0,
    gust: 0,
    night: false,
    rain: 0,
  };
  const noise = shared.uNoise.value.image as { data: Uint8Array; width: number };
  /** The same rolling gusts the grass shader reads, sampled where the visitor stands. */
  const gustAt = (x: number, z: number, time: number): number => {
    const wrap = (v: number): number => Math.floor((v - Math.floor(v)) * noise.width);
    const u = wrap(x * 0.009 - 0.83 * time * 0.035);
    const v = wrap(z * 0.009 - 0.56 * time * 0.035);
    return smoothstep(0.3, 0.85, noise.data[(v * noise.width + u) * 4]! / 255);
  };

  let time = 40;
  let turn = 0;
  let frame = 0;
  let last = 0;
  let frozen = false;
  let resized = false;
  let work = 0;
  const workLog: number[] = [];

  const sit = (dt: number): void => {
    if (seat === 'bench') {
      player.ride(BENCH.x, heightAt(BENCH.x, BENCH.z) + BENCH.seat + 0.74, BENCH.z);
      return;
    }
    // A pendulum. Leaning along with the movement feeds it, as on a real swing.
    const lean =
      input.intent.forward * Math.sign(swing.speed || 1) * (Math.abs(swing.angle) < 0.85 ? 1 : 0);
    swing.speed +=
      (-(9.81 / SWING.rope) * Math.sin(swing.angle) - swing.speed * 0.09 + lean * 0.55) * dt;
    swing.angle += swing.speed * dt;
    places.pose(swing.angle);
    places.seatAt(swing.angle, seatPoint);
    player.ride(
      seatPoint.x,
      seatPoint.y + Math.cos(swing.angle) * 0.74,
      seatPoint.z + Math.sin(swing.angle) * 0.74,
    );
  };

  /** Slow senses: what is in reach, and what has just been discovered. */
  const notice = (): void => {
    turn++;
    if (turn % 6 === 0) panels.offer(shooting || stroll ? '' : (offer()?.text ?? ''));
    const kind = turn % SPECIES.length;
    if (flora.nearest(player.x, player.z, 2, (k) => k === kind)) journal.note(SPECIES[kind]!.id);
    if (player.speed > 0.4) {
      const p = flora.nearest(player.x, player.z, 0.45, (k) => SPECIES[k]!.id === 'dandelion');
      if (p) blow(p, -Math.sin(player.yaw) * player.speed, -Math.cos(player.yaw) * player.speed);
    }
    if (Math.hypot(player.x - BRIDGE.x, player.z - BRIDGE.z) < 1.5) journal.note('bridge');
    if (senses.still > 8 && player.lie > 0.9 && player.pitch > 0.4) journal.note('clouds');
    if (sky.rainbow > 0.35) {
      const facing =
        Math.sin(player.yaw) * shared.uSun.value.x + Math.cos(player.yaw) * shared.uSun.value.z;
      if (facing > 0.55) journal.note('rainbow');
    }
  };

  const step = (dt: number): void => {
    const ease = damp(LOOK_SMOOTHING, dt);
    player.turn(pendingYaw * ease, pendingPitch * ease);
    pendingYaw *= 1 - ease;
    pendingPitch *= 1 - ease;
    if (seat) sit(dt);
    else player.update(dt, stroll ? stroll.update(dt, player) : input.intent);
    trail.update(player.x, player.z, player.crouch, dt);
    time += dt;
    shared.uTime.value = time;
    sky.update(dt);
    const swell =
      0.8 + 0.35 * sky.rain + 0.2 * Math.sin(time * 0.13) + 0.12 * Math.sin(time * 0.31 + 2);
    shared.uWind.value = swell;

    let nearest = Infinity;
    for (const t of spots) nearest = Math.min(nearest, Math.hypot(t.x - player.x, t.z - player.z));
    sound.gust = clamp(gustAt(player.x, player.z, time) * swell, 0, 1);
    sound.leaves = smoothstep(16, 2, nearest);
    sound.bare = bareAt(field, player.x, player.z);
    sound.speed = player.speed;
    sound.steps = player.steps;
    if (!seat && Math.abs(swing.angle) + Math.abs(swing.speed) > 0.002) {
      swing.speed += (-(9.81 / SWING.rope) * Math.sin(swing.angle) - swing.speed * 0.5) * dt;
      swing.angle += swing.speed * dt;
      places.pose(swing.angle);
    }
    senses.time = time;
    senses.x = player.x;
    senses.z = player.z;
    senses.eyeY = player.eyeY;
    senses.yaw = player.yaw;
    senses.speed = player.speed;
    senses.low = Math.max(player.crouch, player.lie);
    senses.still = player.speed < 0.1 ? senses.still + dt : 0;
    senses.gust = sound.gust;
    senses.night = sky.mood === 'night';
    senses.rain = sky.rain;
    wildlife.update(dt, senses);
    kite.update(dt, player.x, player.eyeY, player.z, player.yaw, sound.gust, time, view.pixel);
    notice();
    sound.buzz = wildlife.buzz;
    sound.rain = sky.rain;
    sound.night = senses.night;
    audio.update(dt, sound);
    if (nextMood) {
      // Another time of day arrives behind a short blink.
      post.fade = Math.max(0, post.fade - dt / 0.5);
      if (post.fade === 0) {
        setMood(nextMood);
        nextMood = null;
      }
    } else post.fade = Math.min(1, post.fade + dt / 1.4);
  };

  const draw = (): void => {
    const cos = Math.cos(player.yaw);
    const sin = Math.sin(player.yaw);
    camera.position.set(player.x + cos * player.sway, player.eyeY, player.z - sin * player.sway);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    viewOf(camera, viewportHeight, view);
    grass.update(view, camera);
    flora.update(view);
    air.update(sky, view.pixel);
    bouquet.update(camera, Math.sin(time * 1.7) * 0.012 + player.sway * 1.2);
    renderer.info.reset();
    water.reflect(renderer, scene, camera, mirrored);
    post.render(scene, camera, sky.exposure, sky.saturation);
  };

  const tick = (now: number): void => {
    frame = requestAnimationFrame(tick);
    const raw = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    const start = performance.now();
    // Resizing wipes the canvas. After drawing, that would show as a black flash.
    if (options.adaptive && load.sample(raw)) applyLoad();
    else if (resized || screenRatio !== window.devicePixelRatio) resize();
    resized = false;
    if (!frozen) step(Math.min(raw, 0.1));
    draw();
    work = performance.now() - start;
    if (workLog.length < 2000) workLog.push(work);
    hud.countFrame(raw);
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

  let lost = false;
  const listeners = new AbortController();
  const { signal } = listeners;
  const observer = new ResizeObserver(() => (resized = true));
  observer.observe(canvas);
  document.addEventListener(
    'visibilitychange',
    () => {
      audio.pause(document.hidden);
      if (document.hidden) stop();
      else if (!lost) start();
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
      lost = true;
      stop();
      hud.fail('The graphics driver dropped the meadow. Trying to bring it back…', true);
    },
    { signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      lost = false;
      bake();
      applyLoad();
      hud.recovered();
      start();
    },
    { signal },
  );

  // Most of it is under way by now; this waits for the rest behind the cover.
  trees.setDepthPass(true);
  const forShadows = post.compile(scene, camera);
  trees.setDepthPass(false);
  await Promise.all([forShadows, post.compile(scene, camera)]);
  bake();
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
      panels.dispose();
      water.dispose();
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
      scene,
      sky,
      act,
      setMood,
      wildlife,
      flora,
      /** Runs the world for a while without drawing it. */
      skip(seconds: number): void {
        for (let t = 0; t < seconds; t += 1 / 30) step(1 / 30);
        draw();
      },
      freeze(at: number): void {
        frozen = true;
        time = at;
        shared.uTime.value = at;
        post.fade = 1;
        stroll = null;
        draw();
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
        lie: player.lie,
        seat,
        mood: sky.mood,
        rain: sky.rain,
        flowers: bouquet.count,
        found: [...journal.found],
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
