in vec3 vColor;
in float vSide;
out vec4 outColor;
void main() {
  // Darker midrib side gives each blade a fold without needing per-pixel normals.
  outColor = vec4(vColor * (1.0 + 0.24 * vSide), 1.0);
}
