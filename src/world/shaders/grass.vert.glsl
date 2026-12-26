#include <grass_common>
uniform vec2 uBand;      // near and far edge of this band
uniform vec4 uBlade;     // tile size, width, density compensation, trample on/off
uniform float uPixel;    // world size of a pixel one metre away
uniform vec4 uTrail[TRAIL];

in vec2 aRoot;
in vec4 aRand;
in vec2 aShape;          // height along blade, side
in vec2 aTile;

out vec3 vColor;
out float vSide;

void main() {
  vec2 xz = aTile + aRoot * uBlade.x;
  vec4 field = fieldAt(xz);
  vec3 root = vec3(xz.x, field.x, xz.y);
  float dist = distance(root, cameraPosition);

  // Bands hand over blade by blade, so there is no visible ring.
  float edge = dist * (1.0 + (aRand.w - 0.5) * 0.36);
  float bare = field.w;
  bool gone = edge < uBand.x || edge > uBand.y || aRand.z < bare * 1.3 - 0.06;
  // Much of a tile lies outside the picture. Blades reach 1.3 m at most from this point, so drop
  // the ones that cannot show before the costly part.
  vec4 seen = projectionMatrix * viewMatrix * vec4(root + vec3(0.0, 0.5, 0.0), 1.0);
  vec2 slope = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  gone = gone || any(greaterThan(abs(seen.xy) - seen.w, 1.3 * sqrt(slope * slope + 1.0)));
  if (gone) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColor = vec3(0.0);
    vSide = 0.0;
    return;
  }

  vec3 meadow = meadowAt(xz);
  float t = aShape.x;
  float isStem = step(1.0 - mix(0.06, 0.55, meadow.z), aRand.y);
  float tall = meadow.y * mix(0.2, 0.42, aRand.x) * (1.0 - 0.55 * bare);
  // Mostly short turf; a few blades stand well clear of it and catch the light.
  float proud = step(0.9, fract(aRand.x * 31.7 + aRand.w * 17.3));
  tall *= max(mix(1.0, 2.1, isStem), mix(1.0, 1.9, proud)) * smoothstep(0.0, 0.12, uBand.y - edge + 0.02);

  float seed = aRand.w * 6.2831853;
  float turn = fract(aRand.x * 7.13 + aRand.z * 3.71) * 6.2831853;
  vec2 facing = vec2(cos(turn), sin(turn));

  // Bend: each blade's own lean, the gust, a flutter, then the walker pushing through.
  vec2 bend = facing * mix(0.12, 0.95, aRand.y * aRand.y + 0.25 * aRand.w);
  vec2 wind = windAt(xz);
  bend += wind * mix(0.75, 1.15, aRand.z);
  bend += facing.yx * sin(uTime * (2.2 + aRand.x * 2.5) + seed) * (0.035 + 0.12 * length(wind));
  if (uBlade.w > 0.5) {
    for (int i = 0; i < TRAIL; i++) {
      vec2 away = xz - uTrail[i].xy;
      float d = length(away) + 1e-3;
      float push = uTrail[i].z * (1.0 - smoothstep(0.12, uTrail[i].w, d));
      bend += away / d * push * 1.7;
      tall *= 1.0 - 0.3 * push;
    }
  }
  float amount = length(bend);
  vec3 spine = vec3(bend.x * t * t, t, bend.y * t * t) * mix(1.0, inversesqrt(1.0 + amount * amount), t);
  vec3 tangent = normalize(vec3(2.0 * bend.x * t, 1.0, 2.0 * bend.y * t));
  vec3 p = root + spine * tall;
  p.y -= 0.02;

  // Blades turn partly toward the eye, and never get thinner than about a pixel.
  vec3 view = normalize(p - cameraPosition);
  vec3 side = normalize(vec3(-facing.y, 0.0, facing.x));
  vec3 across = normalize(cross(view, tangent));
  side = normalize(mix(side * sign(dot(side, across) + 1e-4), across, 0.55));
  float width = uBlade.y * mix(0.65, 1.25, aRand.w) * mix(1.0, 0.36, isStem);
  // Fine blades right at the eye, as when crouching, and small sprouts on bare earth.
  width *= mix(0.42, 1.0, smoothstep(0.3, 2.2, dist)) * (1.0 - 0.5 * bare);
  width = max(width * uBlade.z, dist * uPixel * 0.8);
  p += side * aShape.y * width * (1.0 - pow(t, mix(2.2, 6.0, isStem)));

  vec3 ground = fieldNormal(field);
  vec3 normal = normalize(cross(side, tangent));
  normal *= sign(-dot(normal, view) + 1e-4);

  float open = max(t, bare * 0.8); // nothing shades the roots of a lone sprout
  float dry = clamp(meadow.x * 0.75 + (aRand.x - 0.72) * 0.9 + isStem * 0.45 + proud * 0.3 + bare * 0.3, 0.0, 1.0);
  vec3 albedo = grassAlbedo(dry, open) * mix(0.7, 1.2, aRand.z) * (1.0 + 0.7 * proud);

  float lit = shadowAt(root + vec3(0.0, tall * 0.75, 0.0) + uSun * 0.25) * slopeLight(ground);
  float through = pow(max(dot(view, uSun), 0.0), 3.0);
  float facingSun = abs(dot(normal, uSun));
  float reach = mix(0.08, 1.0, smoothstep(0.1, 0.85, open));
  vec3 light = SUN_LIGHT * lit * reach * (0.12 + 0.42 * facingSun + 0.55 * through * vec3(1.0, 0.92, 0.66));
  light += SKY_LIGHT * mix(0.5, 1.5, open) * (0.65 + 0.35 * normal.y);
  vec3 color = albedo * light;

  // A dull waxy sheen of sky on upturned blades keeps shade from going flat.
  color *= 1.0 - 0.22 * uWet;
  color += SKY_LIGHT * (0.034 + 0.16 * uWet) * t * t * pow(1.0 - abs(dot(normal, view)), 2.0);

  vColor = haze(color, p);
  vSide = aShape.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
