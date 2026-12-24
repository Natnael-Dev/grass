# Grass: product spec

Source of truth: a 46-second first-person screen recording of a real-time meadow supplied by the
owner (638×410, 30 fps, an edited montage). Everything under "Reference" was observed in it;
everything under "Our decisions" fills a gap it leaves open.

## Reference

| Time      | Shot                                  | What matters                                                                                          |
| --------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 0:00–0:03 | Slope of dark grass, wooded ridge     | Curved blades, straw highlights in the foreground, deep green shade, a lit band across the hill       |
| 0:03–0:06 | Turning into the sun beside a trunk   | Starburst sun through leaves, light shafts, black-green silhouettes, a strip of glowing backlit grass |
| 0:06–0:14 | Walking under branches to a dirt path | Golden backlit knoll, winding cracked-earth path, long tree shadows, red-brown trunks                 |
| 0:14–0:20 | Walking toward the sun                | Warm haze veil around the sun, tall blades in the foreground, bare patches                            |
| 0:20–0:32 | Looking away from the sun             | Saturated blue sky, crisp white cumulus, leaves turn bright green, rounded hills ringed with trees    |
| 0:32–0:43 | Eye lowered into fine, stemmy grass   | Thin crossing straw stems parting around the viewer, trunk with visible bark, strong gusts            |
| 0:43–0:46 | Back to the opening slope             | Broad blades up close, the same world as the start                                                    |

- **Camera:** first person, eye height, smooth mouse look, unhurried walking.
- **Light:** one low sun. High contrast, dark exposure, warm light against cool shade, light vignette.
- **Motion:** blades, stems and leaves move all the time; gusts travel; clouds barely move.
- **Interaction:** look, walk, get down into the grass, grass parts around the viewer.
- **UI:** a small `60 FPS` pill at top left. The speaker button at bottom right belongs to the video
  player, but it sits well there, so we use that spot for our own sound toggle.
- **Audio:** the track is digital silence, so it says nothing about sound.

## Our decisions

- Until the visitor takes control, the camera strolls along the path by itself, which is what the
  recording shows. Any walk or look input hands over control. Off with `prefers-reduced-motion`.
- Desktop: click to capture the mouse, or drag; WASD/arrows walk, Shift runs, C crouches, M mutes,
  F hides the FPS pill, Esc frees the mouse. Touch: left half is a floating stick, right half looks,
  double-tap crouches.
- Sound is synthesised: wind that follows the visual gusts, leaves near trees, footsteps that differ on
  grass and earth, sparse birds. It starts on the first gesture and the mute choice is remembered.
- The world is a fixed 115 m-radius walkable meadow. It opens in the
  recording's late sun. No scores or timers.

## The living meadow

Added at the owner's request after the first version, and deliberately beyond the recording: flowers and
other plants, animals, a pond, a swing and a bench, three times of day, rain, a kite, a photo mode and a
journal. Rules that keep it one place rather than a pile of features:

- The opening view, light and stroll stay those of the recording.
- Nothing is announced or required. Things are found, and the journal only remembers them.
- Animals react to speed, posture and distance, so being calm is the way to see more.
- No downloaded models, textures or sounds. Everything new is geometry built in code.

## Targets

| Target                           | Budget                            |
| -------------------------------- | --------------------------------- |
| Download (gzip, all assets)      | ≤ 500 KB, largest JS ≤ 300 KB     |
| Draw calls per frame             | ≤ 75                              |
| Triangles per frame, high tier   | ≤ 1.5 M                           |
| Main-thread work per frame       | ≤ 2 ms median                     |
| Per-frame allocation in our code | none in the grass/player hot path |
| 60 fps on a mid-range laptop GPU | held by adaptive quality          |

## Risks and answers

| Risk                                    | Answer                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| Grass cost                              | Three distance bands of instanced tiles, per-blade thinning, per-vertex lighting |
| Long low-sun shadows are expensive      | Shadows are baked once, and again only when the time of day is changed           |
| Procedural clouds look fake or cost GPU | Ray-marched offline by `scripts/bake-clouds.mjs`, shipped as one small image     |
| Leaf cards shimmer                      | Mip-corrected alpha plus alpha-to-coverage MSAA                                  |
| Weak devices                            | Tiers plus an adaptive controller for resolution and blade count                 |
