import {
  BackSide,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { LightPreset } from './presets';

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const skyFragment = /* glsl */ `
precision highp float;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uGlow;
uniform vec3 uSun;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  vec3 sky = mix(uHorizon, uZenith, pow(clamp(up, 0.0, 1.0), 0.55));
  vec3 ground = mix(uHorizon, uGround, smoothstep(0.0, -0.35, up));
  vec3 c = up >= 0.0 ? sky : ground;
  float s = max(dot(d, uSun), 0.0);
  c += uGlow * (pow(s, 8.0) * 0.35 + pow(s, 64.0) * 0.9);
  gl_FragColor = vec4(c, 1.0);
}
`;

/**
 * Bakes the preset's procedural sky once into a prefiltered environment cube (PMREM) for
 * image-based lighting. Restores every renderer setting it touches.
 */
export function bakeSkyEnvironment(
  renderer: WebGLRenderer,
  preset: LightPreset,
): WebGLRenderTarget {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    toneMapped: false,
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    uniforms: {
      uZenith: { value: new Vector3(...preset.skyZenith) },
      uHorizon: { value: new Vector3(...preset.skyHorizon) },
      uGround: { value: new Vector3(...preset.skyGround) },
      uGlow: { value: new Vector3(...preset.skyGlow) },
      uSun: { value: new Vector3(...preset.sunDirection) },
    },
  });
  const geometry = new SphereGeometry(10, 32, 16);
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0, 0.1, 100);
  generator.dispose();
  geometry.dispose();
  material.dispose();
  return target;
}
