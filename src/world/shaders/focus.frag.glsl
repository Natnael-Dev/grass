// Photo mode: blur by distance from whatever is in the middle of the frame.
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform vec2 uClip;      // near, far
uniform float uAspect;
uniform float uLens;
in vec2 vUv;
out vec4 outColor;

float metres(vec2 uv) {
  float d = texture(uDepth, uv).r;
  return uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x));
}

float blurAt(float dist, float focus) {
  return clamp(abs(1.0 / focus - 1.0 / dist) * 0.02 * uLens, 0.0, 0.017);
}

void main() {
  float focus = 1e3;
  for (int i = 0; i < 9; i++) {
    focus = min(focus, metres(vec2(0.5) + (vec2(i % 3, i / 3) - 1.0) * 0.006));
  }
  focus = clamp(focus, 0.25, 300.0);
  float here = metres(vUv);
  float own = blurAt(here, focus);
  vec4 sum = texture(uScene, vUv);
  sum.rgb = min(sum.rgb, vec3(12.0));
  float weight = 1.0;
  float start = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
  for (int i = 1; i < 44; i++) {
    float r = sqrt(float(i) / 44.0);
    float a = start + float(i) * 2.39996;
    float reach = r * 0.017;
    vec2 uv = vUv + vec2(cos(a) / uAspect, sin(a)) * reach;
    float there = metres(uv);
    // A blurred thing in front spills over; a sharp one never bleeds into the background.
    float size = there > here ? min(own, blurAt(there, focus)) : blurAt(there, focus);
    size = max(size, there > here ? own * 0.8 : 0.0);
    float w = smoothstep(reach - 0.0015, reach + 0.0005, size);
    sum += vec4(min(texture(uScene, uv).rgb, vec3(12.0)), 1.0) * w;
    weight += w;
  }
  outColor = sum / weight;
}
