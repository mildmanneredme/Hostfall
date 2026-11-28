/**
 * Shared lighting chunk (art doc 1.3). Every lit material includes this, so terrain, props
 * and units agree on the sun, the sky, the haze and the cloud shadows. The uniforms come
 * from {@link createLook}; materials never hold light values of their own.
 *
 * All colours here are linear. The material ends with `LOOK_OUTPUT_GLSL`, which applies the
 * renderer's tone mapping and output colour space.
 */
export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uSky;
uniform vec3 uBounce;
uniform vec3 uHaze;
// x: wrap share, y: rim strength, z: cloud-shadow strength, w: far haze share
uniform vec4 uLightParams;
// x: haze floor, y: haze ceiling, z: map size (for aerial perspective), w: cloud drift time
uniform vec4 uHazeParams;

vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

// Slow drifting shadows from a cheap analytic pattern.
float cloudShadow(vec2 xz) {
  vec2 p = xz * 0.012 + vec2(uHazeParams.w * 0.004, uHazeParams.w * 0.0015);
  float v = sin(p.x * 3.1 + sin(p.y * 2.3)) * 0.5 + sin(p.y * 2.7 + sin(p.x * 1.7) * 1.4) * 0.5;
  return 1.0 - uLightParams.z * smoothstep(0.25, 0.85, v);
}

// Sun, hemisphere sky and wrap light. sunVis and ao come from the baked light texture later;
// until then they are 1. rim is the strength of the Fresnel term (units and banners only).
vec3 shadeLit(vec3 albedo, vec3 n, float sunVis, float ao, vec3 viewDir, float rim) {
  float ndl = dot(n, uSun);
  float wrap = max((ndl + 0.35) / 1.35, 0.0);
  float lit = mix(max(ndl, 0.0), wrap, uLightParams.x);
  vec3 hemi = mix(uBounce, uSky, n.y * 0.5 + 0.5);
  vec3 c = albedo * (uSunCol * lit * sunVis + hemi * ao * 0.75);
  float f = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
  c += rim * uLightParams.y * f * uSunCol * 0.18 * (0.4 + 0.6 * sunVis);
  return c;
}

// Height fog (valleys and the cloud sea go pale and blue) plus a light aerial perspective
// towards the top of the screen (north, low z). No distance fog that hides units.
vec3 applyHaze(vec3 c, vec3 world) {
  float low = 1.0 - smoothstep(uHazeParams.x, uHazeParams.y, world.y);
  float far = smoothstep(0.35, 1.0, 1.0 - world.z / uHazeParams.z);
  return mix(c, uHaze, clamp(low * 0.85 + far * uLightParams.w, 0.0, 1.0));
}

// Direction from the scene towards the (orthographic) camera, in world space.
vec3 cameraDirection() {
  return vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
}
`;

/**
 * The last two lines of every material's fragment shader: the renderer's tone mapping (when
 * drawing to the screen), then the output colour space. `gl_FragColor` holds linear colour.
 */
export const LOOK_OUTPUT_GLSL = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
