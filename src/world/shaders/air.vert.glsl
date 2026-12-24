// Whatever floats: a box of motes that wraps around the eye, so a few hundred fill the whole meadow.
#include <grass_common>
#ifdef SEEDS
  in vec4 iFrom;           // start, birth time
  in vec4 iDrift;          // own velocity, spin
#else
  in vec4 iSeed;
#endif
uniform float uAmount;
uniform float uPixel;
out vec2 vUv;
out vec4 vColor;

void main() {
  vUv = position.xy;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p;
  vec3 center;
  #ifdef SEEDS
    float age = uTime - iFrom.w;
    vec2 wind = windAt(iFrom.xz);
    float t = max(age, 0.0);
    center = iFrom.xyz + iDrift.xyz * (1.0 - exp(-t * 1.6));
    center.xz += (WIND_DIR * 0.35 + wind * 0.75) * t + 0.12 * vec2(sin(t * 1.7 + iDrift.w), cos(t * 1.3 + iDrift.w * 2.0));
    center.y += t * 0.17 + 0.12 * sin(t * 1.1 + iDrift.w);
    float life = smoothstep(0.0, 0.1, age) * smoothstep(16.0, 11.0, age);
    float size = 0.014 * life;
    float tilt = sin(t * 1.4 + iDrift.w) * 0.6;
    p = center + (right * (position.x * cos(tilt) - position.y * sin(tilt)) + up * (position.x * sin(tilt) + position.y * cos(tilt))) * size;
  #else
    vec3 box = BOX;
    vec3 drift = vec3(0.0);
    #if defined(RAIN)
      drift = vec3(WIND_DIR.x * 1.4, -8.5 - iSeed.w * 1.5, WIND_DIR.y * 1.4);
    #elif defined(LEAVES)
      drift = vec3(WIND_DIR.x * 1.5, -0.42 - 0.25 * iSeed.w, WIND_DIR.y * 1.5);
    #else
      drift = vec3(WIND_DIR.x * 0.28, 0.03, WIND_DIR.y * 0.28);
    #endif
    float phase = iSeed.w * 6.2831853;
    vec3 wobble = vec3(sin(uTime * 0.7 + phase), sin(uTime * 0.9 + phase * 3.0), cos(uTime * 0.6 + phase * 2.0));
    vec3 q = iSeed.xyz * box + drift * uTime;
    #if !defined(RAIN)
      q += wobble * MOTE_WOBBLE;
    #endif
    center = cameraPosition + mod(q - cameraPosition, box) - box * 0.5;
    float ground = fieldAt(center.xz).x;
    #ifdef FIREFLIES
      center.y = ground + 0.25 + 1.5 * iSeed.y + 0.25 * wobble.y;
    #endif
    float dist = distance(center, cameraPosition);
    float edge = smoothstep(0.5, 0.36, length((center - cameraPosition) / box)) * step(ground, center.y);
    edge *= step(iSeed.w * 0.999, uAmount);
    #if defined(RAIN)
      vec3 fall = normalize(drift);
      vec3 side = normalize(cross(fall, center - cameraPosition));
      p = center + side * position.x * max(0.0016, dist * uPixel * 0.55) + fall * position.y * 0.17;
      p = mix(center, p, step(0.01, edge));
    #elif defined(LEAVES)
      float a = uTime * (1.4 + iSeed.w * 2.0) + phase * 5.0;
      vec3 u = normalize(vec3(cos(a), 0.45 * sin(a * 1.3), sin(a)));
      vec3 v = normalize(cross(u, vec3(sin(a * 0.7), 1.0, cos(a * 0.9))));
      p = center + (u * position.x * 0.017 + v * position.y * 0.042) * step(0.01, edge);
    #elif defined(FIREFLIES)
      p = center + (right * position.x + up * position.y) * max(0.05, dist * uPixel * 3.0) * step(0.01, edge);
    #else
      p = center + (right * position.x + up * position.y) * max(0.0035 + 0.005 * iSeed.w, dist * uPixel * 0.8) * step(0.01, edge);
    #endif
  #endif

  vec3 view = normalize(center - cameraPosition);
  float through = max(dot(view, uSun), 0.0);
  float lit = shadowAt(center);
  #if defined(SEEDS)
    vColor = vec4(SUN_LIGHT * lit * (0.3 + 0.5 * through * through) + SKY_LIGHT * 0.9, 0.85);
  #elif defined(RAIN)
    vColor = vec4(SKY_LIGHT * 1.3 + SUN_LIGHT * 0.12, 0.26 * edge);
  #elif defined(LEAVES)
    vec3 tone = mix(vec3(0.20, 0.10, 0.02), vec3(0.13, 0.16, 0.03), fract(iSeed.w * 9.0));
    vColor = vec4(tone * (SUN_LIGHT * lit * (0.45 + 0.6 * through) + SKY_LIGHT), 1.0);
  #elif defined(FIREFLIES)
    float blink = pow(max(0.0, sin(uTime * (0.7 + iSeed.w * 0.6) + phase * 7.0)), 3.0);
    vColor = vec4(vec3(0.85, 1.0, 0.22) * 0.75 * blink, edge);
  #else
    // Pollen is only bright against the light, and only where a sunbeam reaches it.
    vColor = vec4(SUN_LIGHT * lit * (0.05 + 0.75 * pow(through, 4.0)), 0.75 * edge);
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
