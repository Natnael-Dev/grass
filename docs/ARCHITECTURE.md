# How Grass works

One page, one canvas, no backend. Three.js handles buffers, matrices and state; every visible surface
uses our own GLSL.

```
src/
  main.ts            checks WebGL 2, picks a quality tier, starts the app
  app.ts             builds the world, owns the frame loop, tears everything down
  core/              maths, seeded random, noise, quality tiers and adaptive load
  world/
    landscape.ts     pure data: height function, footpath, trees, sun, baked ground field
    ground.ts        terrain mesh          grass.ts    instanced blades (tiles.ts picks the tiles)
    trees.ts         trunks and leaves     forest.ts   far tree line
    foliage.ts       leaf and tree-line textures drawn at load
    sky.ts           gradient, sun, clouds shadows.ts  one-off shadow bake
    post.ts          light shafts, tone mapping, vignette
    material.ts      uniforms shared by every world shader
    shaders/         GLSL; common.glsl holds light, shadow, wind and haze
  player/            walking physics, input, the opening stroll, trampled grass
  audio/             synthesised soundscape
  ui/                FPS pill, sound button, hint, touch stick
scripts/             cloud bake, size check, performance measurement
```

## Frame

1. Move the player, decay the footprints, update sound.
2. Pick visible grass tiles on the CPU (three small loops, no allocation), using the height of the ground in
   each tile and the real view. The vertex shader then drops single blades outside the picture early.
3. Draw the scene into a multisampled HDR target. Sky pixels write alpha 0, everything else 1.
4. If the sun is roughly ahead, smear that alpha mask away from the sun at a third of the resolution.
5. Combine, tone map and grade to the canvas.

## Decisions worth knowing

- **Grass is tiles of baked blades.** Each of three distance bands has one tile of random blades that is
  repeated by instancing, so the CPU only touches a few hundred tile offsets. Blades choose their band
  individually, which hides the hand-over. Lowering the density shortens the index range, so it really
  saves vertex work, and the remaining blades get wider.
- **Light is per vertex on grass.** Overdraw is high, so the fragment shader does almost nothing.
- **Shadows are baked once.** The trees never move, and the sun only when the time of day changes. A single 4096×2048 map of the whole
  meadow is drawn at load and gives sharp shadows far beyond what a per-frame map could. It is read with
  `texelFetch` and compared in our own code: the built-in shadow sampler, read from a vertex shader,
  crashed Direct3D on an AMD Radeon 780M. If you ever
  move the sun, this is the part to rethink. Leaves sway but their shadows do not.
- **Loading overlaps its two slow halves.** Compiling the shaders takes a phone about as long as building the
  world, and the driver does it on its own. So `createApp` submits each part's shaders as soon as they exist, and
  the sums behind the ground and noise run in a worker (`survey.ts`), or on the main thread where none will start.
- **Shaders are compiled for their real target.** A three.js program depends on whether it draws to the canvas or
  to a render target, so `Post.compile` binds the right one first. Otherwise everything compiles twice.
- **Silence costs nothing.** While muted, the audio context is suspended or never made.
- **Clouds are an image.** `npm run bake:clouds` ray-marches them into `public/clouds.webp` (light on top,
  coverage below). Their shade on the ground is a separate drifting noise, not a projection of them.
- **`landscape.ts` is the single source of the ground.** The mesh, the grass (through a field texture),
  the player and the tests all use the same height function.
- **Quality** starts from a tier chosen by device hints, then `AdaptiveLoad` trims resolution and blade
  count when frames are slow, two steps at a time when they are very slow. A failed step up doubles the wait before the next one. If the graphics context is lost and does not
  come back, the page reloads one tier lower and remembers that for a week (`core/fallback.ts`).

## Debugging

Query parameters: `?quality=low|medium|high`, `?fixed` turns adaptive quality off, and `?debug` exposes
`window.__grass` with `debug.freeze(time)`, `debug.pose(x, z, yaw, pitch, crouch)` and `debug.state()`.

## The living meadow

- **Models** (`core/shape.ts`): curved patches with a colour and a joint per vertex. `species.ts` and
  `creatures.ts` are the plants and animals; one shader pair, `solid.*.glsl`, draws them all.
- **Flora** (`world/flora.ts`): about 40,000 plants are placed once and sorted into 8 m cells. Those in view
  are copied into instance buffers, and only after the camera has really moved. Flowers further than about
  10 m become five-triangle dabs of colour.
- **Animals** (`world/wildlife.ts`): simple goals and steering on the CPU, joints posed in the vertex shader,
  one draw call per kind. They only know what `Senses` tells them about the visitor.
- **Air** (`world/air.ts`): pollen, leaves, fireflies, rain and seeds move entirely in the shader, in a box
  that wraps around the eye.
- **Pond** (`world/water.ts`): the hollow is part of `heightAt`. Trees, sky and a coarse copy of the ground
  are drawn a second time from below, at reduced size, only while the pond is in view. Low tier skips it.
- **Atmosphere** (`world/moods.ts`): time of day and weather are a handful of shared uniforms. Changing the
  time of day bakes the shadow map again behind a short fade.
- **Photo mode**: the only time a depth texture exists, so background blur costs nothing otherwise.
- `src/play/` holds what the visitor does: kite, bouquet and journal.
