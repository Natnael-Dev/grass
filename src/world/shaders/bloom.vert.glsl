// Distant flowers: a stem and a dab of petals, five triangles each.
#include <grass_common>
in vec4 iSpot;           // x, z, scale, seed
in float iKind;
uniform vec4 uKinds[KINDS];   // colour, height
uniform vec4 uHeads[KINDS];   // reach of the model, radius
uniform float uReach;
uniform float uPixel;
out vec3 vColor;

void main() {
  int kind = int(iKind + 0.5);
  vec4 look = uKinds[kind];
  vec4 head = uHeads[kind];
  vec4 field = fieldAt(iSpot.xy);
  float size = max(iSpot.z, 0.0);
  vec3 root = vec3(iSpot.x, field.x, iSpot.y);
  float dist = distance(root, cameraPosition);
  size *= step(1.0, dist * (0.9 + 0.2 * iSpot.w) / head.x) * (1.0 - smoothstep(0.75, 1.0, dist / uReach));
  vec3 top = root + vec3(0.0, look.w * size, 0.0);
  top.xz += windAt(iSpot.xy) * 0.3 * look.w * size;

  vec3 view = normalize(top - cameraPosition);
  vec3 side = normalize(vec3(view.z, 0.0, -view.x));
  // Heads tip toward the light, so from low down they are thin ellipses.
  float radius = max(head.y * size, dist * uPixel * 0.75 * step(0.01, size));
  bool petals = position.z > 0.5;
  vec3 p = petals
    ? top + side * position.x * radius + normalize(cross(view, side)) * position.y * radius * mix(0.5, 1.0, abs(view.y))
    : mix(root, top, position.y) + side * position.x * max(0.002, dist * uPixel * 0.4) * step(0.01, size);

  float lit = shadowAt(top + uSun * 0.25) * slopeLight(fieldNormal(field));
  float through = pow(max(dot(view, uSun), 0.0), 2.0);
  vec3 light = SUN_LIGHT * lit * (0.42 + 0.35 * through) + SKY_LIGHT * 0.95;
  vec3 albedo = petals ? look.rgb * (0.8 + 0.4 * fract(iSpot.w * 13.7)) * (0.85 + 0.15 * position.y) : vec3(0.045, 0.075, 0.02);
  vColor = haze(albedo * light, p);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
