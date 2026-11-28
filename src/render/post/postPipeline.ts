import {
  BufferAttribute,
  BufferGeometry,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  type PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

/**
 * Look-independent post settings (art doc 1.7). The defaults are neutral, so adding the pass
 * changes nothing until a look turns the parts on: the pipeline (render target, one
 * full-screen pass, resize, stats) is built and measured first, the grade is data on top.
 */
export interface PostSettings {
  /** Apply ACES filmic tone mapping in the pass (materials then must not tone-map). */
  toneMap: boolean;
  exposure: number;
  /** Multipliers applied to dark and bright pixels (split tone). */
  shadowTint: Vector3;
  highlightTint: Vector3;
  /** 1 is unchanged. */
  saturation: number;
  /** 0 is off; the corners darken by this share. */
  vignette: number;
  /** Convert linear to sRGB at the end (when materials write linear colour). */
  encodeOutput: boolean;
  /** Share of the blurred bright pixels added back; 0 turns bloom off (and skips its pass). */
  bloomStrength: number;
  /** Linear luminance above which a pixel starts to bloom (HDR: only emissives and glints pass 1). */
  bloomThreshold: number;
}

export function neutralPost(): PostSettings {
  return {
    toneMap: false,
    exposure: 1,
    shadowTint: new Vector3(1, 1, 1),
    highlightTint: new Vector3(1, 1, 1),
    saturation: 1,
    vignette: 0,
    encodeOutput: false,
    bloomStrength: 0,
    bloomThreshold: 1,
  };
}

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Tone map, split-tone grade, saturation, vignette and sRGB encode, shared by the combined
 * pass (Medium) and the High chain's grade pass. `grade(colour, uv)` expects linear HDR.
 */
export const GRADE_GLSL = /* glsl */ `
uniform float uToneMap;
uniform float uExposure;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uSaturation;
uniform float uVignette;
uniform float uEncode;

// The same curve as three.js's ACESFilmicToneMapping, so Low (materials) and Medium and
// High (this pass) look alike.
vec3 rrtOdtFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

vec3 aces(vec3 color) {
  const mat3 inputMat = mat3(
    vec3(0.59719, 0.07600, 0.02840),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777));
  const mat3 outputMat = mat3(
    vec3(1.60475, -0.10208, -0.00327),
    vec3(-0.53108, 1.10813, -0.07276),
    vec3(-0.07367, -0.00605, 1.07602));
  color *= uExposure / 0.6;
  color = inputMat * color;
  color = rrtOdtFit(color);
  color = outputMat * color;
  return clamp(color, 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

vec3 grade(vec3 c, vec2 uv) {
  c = mix(c * uExposure, aces(c), uToneMap);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, c * uShadowTint, 1.0 - smoothstep(0.0, 0.45, l));
  c = mix(c, c * uHighlightTint, smoothstep(0.45, 1.0, l));
  c = mix(vec3(l), c, uSaturation);
  vec2 q = uv - 0.5;
  c *= 1.0 - dot(q, q) * uVignette;
  return mix(c, linearToSrgb(max(c, 0.0)), uEncode);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
varying vec2 vUv;
${GRADE_GLSL}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  gl_FragColor = vec4(grade(c, vUv), 1.0);
}
`;

/**
 * Bright pass and downsample in one: 13 bilinear taps over a 4 by 4 pixel footprint of the
 * scene, each keeping only what is above the threshold (soft knee), written to a quarter
 * resolution target that the composite adds back. The wide kernel is the blur.
 */
const bloomFragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;

vec3 bright(vec2 uv) {
  vec3 c = min(texture2D(tScene, uv).rgb, vec3(32.0));
  float l = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.5;
  float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  return c * (max(soft, l - uThreshold) / max(l, 1e-4));
}

void main() {
  vec2 t = uTexel;
  vec3 sum = bright(vUv) * 0.125;
  sum += (bright(vUv + t * vec2(-1.0, -1.0)) + bright(vUv + t * vec2(1.0, -1.0)) +
          bright(vUv + t * vec2(-1.0, 1.0)) + bright(vUv + t * vec2(1.0, 1.0))) * 0.125;
  sum += (bright(vUv + t * vec2(-2.0, 0.0)) + bright(vUv + t * vec2(2.0, 0.0)) +
          bright(vUv + t * vec2(0.0, -2.0)) + bright(vUv + t * vec2(0.0, 2.0))) * 0.0625;
  sum += (bright(vUv + t * vec2(-2.0, -2.0)) + bright(vUv + t * vec2(2.0, -2.0)) +
          bright(vUv + t * vec2(-2.0, 2.0)) + bright(vUv + t * vec2(2.0, 2.0))) * 0.03125;
  gl_FragColor = vec4(sum, 1.0);
}
`;

/** Draws spent in the post passes last frame, so the scene budgets can be read without them. */
export interface PostOverhead {
  calls: number;
  triangles: number;
}

export interface PostPipeline {
  readonly settings: PostSettings;
  /** Full-screen passes the last frame spent (debug counter; GTAO counts as its internal passes). */
  readonly passes: number;
  /** Draw calls and triangles the post passes added to the renderer's counters last frame. */
  readonly overhead: Readonly<PostOverhead>;
  /** Debug: frames whose depth buffer was not the one the AO pass samples (High only; always 0). */
  readonly mismatchedFrames?: number;
  /** Resizes the render targets to the drawing buffer. Call after the renderer is resized. */
  resize(): void;
  /**
   * Draws `scene` (layer 0) into the target, then the full-screen passes to the canvas,
   * then the overlay layer (1: flat icons) straight onto the canvas, untouched by the grade.
   */
  render(scene: Scene, camera: OrthographicCamera | PerspectiveCamera): void;
  dispose(): void;
}

/**
 * Draws the overlay layer (1: flat icons) on top of the finished frame. A Color background
 * forces a clear even with autoClear off, which would wipe the frame, so the background is
 * lifted for this draw.
 */
export function drawOverlay(
  renderer: WebGLRenderer,
  sceneToDraw: Scene,
  cameraToUse: OrthographicCamera | PerspectiveCamera,
): void {
  const mask = cameraToUse.layers.mask;
  const background = sceneToDraw.background;
  cameraToUse.layers.set(1);
  sceneToDraw.background = null;
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  renderer.render(sceneToDraw, cameraToUse);
  renderer.autoClear = autoClear;
  sceneToDraw.background = background;
  cameraToUse.layers.mask = mask;
}

function fullScreenTriangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  return geometry;
}

/**
 * Medium (art doc 1.7): the scene goes into one multisampled HDR target, one quarter-resolution
 * buffer takes the bright pixels, and one combined pass tone maps, grades, adds the bloom and
 * vignettes to the canvas. Two full-screen triangles per frame, none when bloom is off. No
 * allocation per frame.
 */
export function createPostPipeline(renderer: WebGLRenderer, samples: number): PostPipeline {
  const settings = neutralPost();
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: true,
    samples,
  });
  const bloomTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });

  const geometry = fullScreenTriangle();
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      tScene: { value: target.texture },
      tBloom: { value: bloomTarget.texture },
      uBloom: { value: 0 },
      uToneMap: { value: 0 },
      uExposure: { value: 1 },
      uShadowTint: { value: settings.shadowTint },
      uHighlightTint: { value: settings.highlightTint },
      uSaturation: { value: 1 },
      uVignette: { value: 0 },
      uEncode: { value: 0 },
    },
  });
  const bloomMaterial = new ShaderMaterial({
    vertexShader,
    fragmentShader: bloomFragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      tScene: { value: target.texture },
      uTexel: { value: new Vector2(1, 1) },
      uThreshold: { value: 1 },
    },
  });
  const quad = new Mesh(geometry, material);
  quad.frustumCulled = false;
  const bloomQuad = new Mesh(geometry, bloomMaterial);
  bloomQuad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const bloomScene = new Scene();
  bloomScene.add(bloomQuad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = { x: 0, y: 0 };
  const sizeVec = new Vector2();
  const overhead: PostOverhead = { calls: 0, triangles: 0 };
  const pipeline = { passes: 0 };

  function resize(): void {
    renderer.getDrawingBufferSize(sizeVec);
    if (sizeVec.x !== size.x || sizeVec.y !== size.y) {
      size.x = sizeVec.x;
      size.y = sizeVec.y;
      target.setSize(size.x, size.y);
      bloomTarget.setSize(Math.max(1, size.x >> 2), Math.max(1, size.y >> 2));
      // Taps sit one source texel apart, times four so the 4 by 4 footprint is covered.
      bloomMaterial.uniforms['uTexel']!.value.set(1 / size.x, 1 / size.y).multiplyScalar(2);
    }
  }

  return {
    settings,
    get passes() {
      return pipeline.passes;
    },
    overhead,
    resize,
    render(sceneToDraw, cameraToUse) {
      const u = material.uniforms;
      u['uToneMap']!.value = settings.toneMap ? 1 : 0;
      u['uExposure']!.value = settings.exposure;
      u['uSaturation']!.value = settings.saturation;
      u['uVignette']!.value = settings.vignette;
      u['uEncode']!.value = settings.encodeOutput ? 1 : 0;
      renderer.setRenderTarget(target);
      renderer.render(sceneToDraw, cameraToUse);
      const calls0 = renderer.info.render.calls;
      const tris0 = renderer.info.render.triangles;
      const bloom = settings.bloomStrength > 0;
      u['uBloom']!.value = settings.bloomStrength;
      if (bloom) {
        bloomMaterial.uniforms['uThreshold']!.value = settings.bloomThreshold;
        renderer.setRenderTarget(bloomTarget);
        renderer.render(bloomScene, camera);
      }
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      overhead.calls = renderer.info.render.calls - calls0;
      overhead.triangles = renderer.info.render.triangles - tris0;
      pipeline.passes = bloom ? 2 : 1;
      drawOverlay(renderer, sceneToDraw, cameraToUse);
    },
    dispose() {
      target.dispose();
      bloomTarget.dispose();
      geometry.dispose();
      material.dispose();
      bloomMaterial.dispose();
    },
  };
}
