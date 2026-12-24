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
2. Pick visible grass tiles on the CPU (three small loops, no allocation).
3. Draw the scene into a multisampled HDR target. Sky pixels write alpha 0, everything else 1.
4. If the sun is roughly ahead, smear that alpha mask away from the sun at a third of the resolution.
5. Combine, tone map and grade to the canvas.

## Decisions worth knowing

- **Grass is tiles of baked blades.** Each of three distance bands has one tile of random blades that is
  repeated by instancing, so the CPU only touches a few hundred tile offsets. Blades choose their band
  individually, which hides the hand-over. Lowering the density shortens the index range, so it really
  saves vertex work, and the remaining blades get wider.
- **Light is per vertex on grass.** Overdraw is high, so the fragment shader does almost nothing.
- **Shadows are baked once.** The sun and the trees never move. A single 4096×2048 map of the whole
  meadow is drawn at load and gives sharp shadows far beyond what a per-frame map could. If you ever
  move the sun, this is the part to rethink. Leaves sway but their shadows do not.
- **Clouds are an image.** `npm run bake:clouds` ray-marches them into `public/clouds.webp` (light on top,
  coverage below). Their shade on the ground is a separate drifting noise, not a projection of them.
- **`landscape.ts` is the single source of the ground.** The mesh, the grass (through a field texture),
  the player and the tests all use the same height function.
- **Quality** starts from a tier chosen by device hints, then `AdaptiveLoad` trims resolution and blade
  count when frames are slow. A failed step up doubles the wait before the next one.

## Debugging

Query parameters: `?quality=low|medium|high`, `?fixed` turns adaptive quality off, and `?debug` exposes
`window.__grass` with `debug.freeze(time)`, `debug.pose(x, z, yaw, pitch, crouch)` and `debug.state()`.
