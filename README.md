# Grass

A windy meadow at the end of the day that you can walk through in your browser.

![A pond with cattails and poppies in the late sun](public/og.jpg)

It starts as a slow stroll along a footpath. Take over whenever you like: walk toward the sun, wander into
the hills, or crouch until the grass closes over you. There is no goal, no account and no tracking.

## What lives here

- **Plants:** poppies, daisies, cornflowers, buttercups, dandelion clocks, clover, seed grass, ferns,
  mushrooms, cattails and water lilies. Pick a small bouquet, or walk through a dandelion and watch it go.
- **Animals:** butterflies, bumblebees, dragonflies, grasshoppers, finches, buzzards, frogs, rabbits and
  deer. They notice you. Go slowly, crouch, or lie still.
- **Places:** a pond with a plank bridge, a swing under the first big tree, a bench on the hill.
- **Skies:** late sun, misty morning, moonlit night with fireflies, and rain with a rainbow after it.
- **Things to do:** lie down, swing, fly a kite, take photos, fill the journal.

Every model is built in code and every sound is synthesised, so none of this adds a download.

## Controls

|              | Desktop                             | Touch                               |
| ------------ | ----------------------------------- | ----------------------------------- |
| Look         | Click to capture the mouse, or drag | Right half of the screen            |
| Walk         | <kbd>WASD</kbd> or arrow keys       | Left half; push further to run      |
| Run / crouch | <kbd>Shift</kbd> / <kbd>C</kbd>     | Double-tap the right half to crouch |
| Sound        | <kbd>M</kbd> or the button          | The button                          |
| FPS pill     | <kbd>F</kbd>                        |                                     |
| Use, pick    | <kbd>E</kbd>                        | Tap the prompt                      |
| Lie down     | <kbd>X</kbd>                        | Menu                                |
| Time / rain  | <kbd>T</kbd> / <kbd>R</kbd>         | Menu                                |
| Kite         | <kbd>K</kbd>                        | Menu                                |
| Photo        | <kbd>P</kbd>, wheel zooms           | Menu                                |
| Journal      | <kbd>J</kbd>                        | Menu                                |
| Drop flowers | <kbd>Q</kbd>                        | Menu                                |

On the swing, hold <kbd>W</kbd> to go higher.

It needs a browser with WebGL 2. With "reduce motion" switched on, the opening stroll and head bob are off.

## Development

Node 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # static site in dist/
npm run preview      # serve dist/ on http://localhost:4173
```

| Command               | What it does                                                          |
| --------------------- | --------------------------------------------------------------------- |
| `npm run check`       | Lint, formatting, types, unit tests, build and download size          |
| `npm run test:e2e`    | Browser tests against `dist/` (run a build first)                     |
| `npm run perf`        | Load time, main-thread cost, draw calls, triangles, heap growth       |
| `npm run bake:clouds` | Re-renders `public/clouds.webp`; only needed after editing the script |

Browser commands use Playwright's Chromium (`npx playwright install chromium`), or the one that
`CHROMIUM_PATH` points to.

Built with Vite, TypeScript, Three.js and GLSL. `dist/` can go on any static host; `vercel.json` holds
security and cache headers.

- [docs/SPEC.md](docs/SPEC.md): what it should look and feel like, and the budgets
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is put together and why

## License

[MIT](LICENSE)
