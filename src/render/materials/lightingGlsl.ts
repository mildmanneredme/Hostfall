/**
 * Shared physically based lighting (art doc 1.3). Every lit material includes this chunk, so
 * terrain, props and units agree on the sun, the sky, the haze and the cloud shadows. The
 * uniforms come from {@link createLook}; materials never hold light values of their own.
 *
 * Model: Lambert diffuse and GGX specular for the sun, plus image-based lighting from the
 * baked sky (PMREM): diffuse from the blurriest mip, specular from the mip for the
 * roughness, with the split-sum BRDF approximated analytically (Karis, mobile). All colours
 * are linear. Materials end with `LOOK_OUTPUT_GLSL`, which applies the renderer's tone
 * mapping and output colour space.
 */
export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uHaze;
// x: haze floor, y: haze ceiling, z: map size, w: cloud drift time
uniform vec4 uHazeParams;
// x: far haze share, y: cloud shadow strength, z: environment intensity, w: max env mip
uniform vec4 uLookParams;
uniform samplerCube uEnv;
uniform vec3 uSky;
uniform vec3 uBounce;
// Baked light over the map: r sun visibility, g ambient occlusion (art doc 1.4).
uniform sampler2D uLightTex;

vec2 bakedLight(vec2 xz) {
  return texture2D(uLightTex, clamp(xz / uHazeParams.z, 0.0, 1.0)).rg;
}

// Sun shadow map (art doc 1.4, A-T3): world to sun clip space, and x: 1 / map size,
// y: depth bias, z: strength (0 = no map), w: normal offset in metres.
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform vec4 uShadowParams;

// Share of the sun that reaches the point (1 = lit), from the shadow map: 3x3 taps on High
// (SHADOW_HIGH), 2x2 otherwise. Fades out at the map edge. Low never samples it.
float shadowVis(vec3 world, vec3 n) {
#ifdef LOOK_LOW
  return 1.0;
#else
  if (uShadowParams.z <= 0.0) return 1.0;
  vec4 s = uShadowMatrix * vec4(world + n * uShadowParams.w, 1.0);
  vec3 c = s.xyz * 0.5 + 0.5;
  vec2 edge = min(c.xy, 1.0 - c.xy);
  float fade = smoothstep(0.0, 0.05, min(edge.x, edge.y));
  if (fade <= 0.0 || c.z > 1.0) return 1.0;
  float ref = c.z - uShadowParams.y;
  float t = uShadowParams.x;
  float lit = 0.0;
#ifdef SHADOW_HIGH
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      lit += step(ref, texture2D(uShadowMap, c.xy + vec2(float(i), float(j)) * t).r);
    }
  }
  lit /= 9.0;
#else
  lit += step(ref, texture2D(uShadowMap, c.xy + vec2(-0.5, -0.5) * t).r);
  lit += step(ref, texture2D(uShadowMap, c.xy + vec2(0.5, -0.5) * t).r);
  lit += step(ref, texture2D(uShadowMap, c.xy + vec2(-0.5, 0.5) * t).r);
  lit += step(ref, texture2D(uShadowMap, c.xy + vec2(0.5, 0.5) * t).r);
  lit *= 0.25;
#endif
  return mix(1.0, lit, uShadowParams.z * fade);
#endif
}

const float PI = 3.14159265359;

// Polynomial fit of the sRGB decode (max error under 1 percent): no pow per fragment.
vec3 srgbToLinear(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

// Slow drifting shadows from a cheap analytic pattern.
float cloudShadow(vec2 xz) {
  vec2 p = xz * 0.012 + vec2(uHazeParams.w * 0.004, uHazeParams.w * 0.0015);
  float v = sin(p.x * 3.1 + sin(p.y * 2.3)) * 0.5 + sin(p.y * 2.7 + sin(p.x * 1.7) * 1.4) * 0.5;
  return 1.0 - uLookParams.y * smoothstep(0.25, 0.85, v);
}

vec3 envRadiance(vec3 dir, float lod) {
  return textureLod(uEnv, dir, lod).rgb * uLookParams.z;
}

float roughnessToMip(float roughness) {
  return uLookParams.w * roughness * (2.0 - roughness);
}

float distributionGGX(float NoH, float a) {
  float a2 = a * a;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}

float visibilitySmith(float NoV, float NoL, float a) {
  float a2 = a * a;
  float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
  float gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-4);
}

vec3 fresnelSchlick(vec3 f0, float VoH) {
  return f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
}

// Analytic fit of the split-sum environment BRDF (Karis, "Physically Based Shading on Mobile").
vec3 envBrdf(vec3 f0, float roughness, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}

// Height fog (valleys and the cloud sea go pale and blue) plus a light aerial perspective
// towards the top of the screen (north, low z). No distance fog that hides units.
vec3 applyHaze(vec3 c, vec3 world) {
  float low = 1.0 - smoothstep(uHazeParams.x, uHazeParams.y, world.y);
  float far = smoothstep(0.35, 1.0, 1.0 - world.z / uHazeParams.z);
  return mix(c, uHaze, clamp(low * 0.85 + far * uLookParams.x, 0.0, 1.0));
}

struct Surface {
  vec3 albedo;     // linear
  vec3 normal;     // world, unit
  float roughness; // perceptual, 0 to 1
  float metalness;
  float ao;        // ambient occlusion, 1 = open
  float sunVis;    // sun visibility, 1 = lit
  vec3 emissive;   // linear radiance added after lighting
};

// Lit colour of a surface at world position 'world' seen from direction 'viewDir' (towards
// the camera). shadePbr also applies haze; shadePbrUnhazed is for baking.
#ifdef LOOK_LOW
// Low path: wrap Lambert, hemisphere ambient from two colours, one Blinn-Phong highlight. No
// cubemap lookups and no GGX, so the phone floor pays a few multiplies per fragment.
vec3 shadePbrUnhazed(Surface s, vec3 viewDir, vec3 world) {
  vec3 n = s.normal;
  float ndl = dot(n, uSun);
  float wrap = max((ndl + 0.2) / 1.2, 0.0);
  float vis = s.sunVis * cloudShadow(world.xz);
  vec3 hemi = mix(uBounce, uSky, n.y * 0.5 + 0.5);
  vec3 diffuseColour = s.albedo * (1.0 - s.metalness);
  vec3 c = diffuseColour * (uSunCol * wrap * vis + hemi * s.ao * 0.75 * uLookParams.z);
  float gloss = 1.0 - s.roughness;
  vec3 H = normalize(uSun + viewDir);
  float spec = pow(max(dot(n, H), 0.0), 8.0 + 120.0 * gloss * gloss) * gloss * gloss;
  vec3 f0 = mix(vec3(0.04), s.albedo, s.metalness);
  c += f0 * spec * uSunCol * vis * step(0.0, ndl);
  return c + s.emissive;
}
#else
vec3 shadePbrUnhazed(Surface s, vec3 viewDir, vec3 world) {
  vec3 n = s.normal;
  float rough = clamp(s.roughness, 0.06, 1.0);
  float a = rough * rough;
  vec3 f0 = mix(vec3(0.04), s.albedo, s.metalness);
  vec3 diffuseColour = s.albedo * (1.0 - s.metalness);

  float NoV = max(dot(n, viewDir), 1e-3);
  float NoL = max(dot(n, uSun), 0.0);
  vec3 H = normalize(uSun + viewDir);
  float NoH = max(dot(n, H), 0.0);
  float VoH = max(dot(viewDir, H), 0.0);

  float vis = s.sunVis * cloudShadow(world.xz);
  vec3 direct = (diffuseColour + PI * distributionGGX(NoH, a) * visibilitySmith(NoV, NoL, a)
                 * fresnelSchlick(f0, VoH)) * uSunCol * NoL * vis;

  vec3 irradiance = envRadiance(n, uLookParams.w);
  vec3 reflected = reflect(-viewDir, n);
  reflected = normalize(mix(reflected, n, a * a));
  vec3 radiance = envRadiance(reflected, roughnessToMip(rough));
  vec3 ambient = diffuseColour * irradiance * s.ao
               + radiance * envBrdf(f0, rough, NoV) * s.ao;

  return direct + ambient + s.emissive;
}
#endif

vec3 shadePbr(Surface s, vec3 viewDir, vec3 world) {
  return applyHaze(shadePbrUnhazed(s, viewDir, world), world);
}
`;

/** World-space direction from the scene towards the (orthographic) camera. Fragment or vertex. */
export const CAMERA_GLSL = /* glsl */ `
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
