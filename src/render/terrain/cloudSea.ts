import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, Vector2 } from 'three';
import type { Look } from '../look/look';
import { LIGHT_GLSL, LOOK_OUTPUT_GLSL } from '../materials/lightingGlsl';

/** World y of the cloud sea, below every ground height and above the foot of the cliffs. */
export const CLOUD_SEA_Y = -14;

/** The sea reaches this many map sizes from the map centre, then fades into the haze. */
const REACH = 5;

const vertexShader = /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

// Layered value-noise clouds drifting with the look's time, lit warm from the sun side and
// cool in the troughs, fading into the haze colour towards the horizon.
const fragmentShader = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
uniform float uReach;
uniform vec2 uCentre;
varying vec3 vWorld;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

void main() {
  float t = uHazeParams.w;
  vec2 p = vWorld.xz * 0.006 + vec2(t * 0.004, t * 0.0016);
  float base = fbm(p);
  // A second, larger pass offset towards the sun: its lift reads as lit billow tops.
  float lift = fbm(p + uSun.xz * 0.09) ;
  float billow = smoothstep(0.35, 0.75, base);
  float sunSide = clamp((base - lift) * 4.0 + 0.5, 0.0, 1.0);
  vec3 shade = mix(uHaze * 0.85, uHaze * 1.25, billow);
  vec3 lit = mix(shade, uSunCol * 0.5 + uHaze * 0.9, sunSide * billow * 0.7);
  float dist = length(vWorld.xz - uCentre) / uReach;
  vec3 colour = mix(lit, uHaze, smoothstep(0.35, 1.0, dist));
  gl_FragColor = vec4(colour, 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface CloudSea {
  readonly mesh: Mesh;
  dispose(): void;
}

/** One big quad at {@link CLOUD_SEA_Y}: one draw call, no textures. */
export function createCloudSea(mapSize: number, look: Look): CloudSea {
  const half = mapSize * REACH;
  const cx = mapSize / 2;
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array([
        cx - half,
        CLOUD_SEA_Y,
        cx - half,
        cx - half,
        CLOUD_SEA_Y,
        cx + half,
        cx + half,
        CLOUD_SEA_Y,
        cx - half,
        cx + half,
        CLOUD_SEA_Y,
        cx + half,
      ]),
      3,
    ),
  );
  // Counter-clockwise seen from above (+y).
  geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1));
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      ...look.uniforms,
      uReach: { value: half },
      uCentre: { value: new Vector2(cx, cx) },
    },
  });
  look.bind(material);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  // After the terrain and soldiers, so the depth test rejects every hidden pixel before the
  // noise shader runs (drawing it first would shade clouds under the whole map).
  mesh.renderOrder = 1;
  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
