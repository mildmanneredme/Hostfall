import {
  BufferAttribute,
  BufferGeometry,
  type DataTexture,
  Mesh,
  ShaderMaterial,
  Vector2,
} from 'three';
import type { Look } from '../look/look';
import { HEIGHT_GLSL } from '../materials/heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from '../materials/lightingGlsl';

const vertexShader = /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

// One plane at the water level. Depth below the surface comes from the height texture, so the
// water follows the shore with no extra geometry: it is simply not drawn where the ground is
// above it. Surface: low roughness through the shared PBR (sky reflection and sun glint),
// scrolling ripple normals, a depth tint from shallow to deep teal, and a pale shoreline band.
const fragmentShader = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${CAMERA_GLSL}
${HEIGHT_GLSL}
uniform float uLevel;
varying vec3 vWorld;

void main() {
  float depth = uLevel - heightAt(vWorld.xz);
  if (depth <= 0.0) discard;
  float t = uHazeParams.w;
  vec2 p = vWorld.xz;
  vec2 d = vec2(
    sin(p.x * 0.9 + t * 0.7) + sin(p.y * 1.3 - t * 0.9) + sin((p.x + p.y) * 0.45 + t * 0.5),
    sin(p.y * 0.8 - t * 0.6) + sin(p.x * 1.1 + t * 1.1) + sin((p.x - p.y) * 0.5 - t * 0.4)
  );
  vec3 n = normalize(vec3(d.x * 0.035, 1.0, d.y * 0.035));

  vec3 shallow = vec3(0.07, 0.26, 0.27);
  vec3 deep = vec3(0.01, 0.07, 0.11);
  vec3 tint = mix(shallow, deep, 1.0 - exp(-depth * 0.45));
  float band = 1.0 - smoothstep(0.0, 0.45, depth);
  tint = mix(tint, vec3(0.62, 0.7, 0.66), band * 0.8);

  Surface surface;
  surface.albedo = tint;
  surface.normal = n;
  surface.roughness = mix(0.05, 0.5, band);
  surface.metalness = 0.0;
  surface.ao = 1.0;
  surface.sunVis = 1.0;
  surface.emissive = vec3(0.0);
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface Water {
  readonly mesh: Mesh;
  dispose(): void;
}

export interface WaterOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  /** World y of the surface in metres. */
  readonly level: number;
}

/** One draw call: a plane over the map at `level`. */
export function createWater(options: WaterOptions): Water {
  const size = (options.samples - 1) * options.cellSize;
  const y = options.level;
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, y, 0, 0, y, size, size, y, 0, size, y, size]), 3),
  );
  geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1));
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      ...options.look.uniforms,
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: size },
      uLevel: { value: y },
    },
  });
  options.look.bind(material);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
