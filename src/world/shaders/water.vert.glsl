#include <grass_common>
out vec3 vWorld;
out vec4 vClip;
void main() {
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  vClip = gl_Position;
}
