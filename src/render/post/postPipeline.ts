import {
  BufferAttribute,
  BufferGeometry,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  type PerspectiveCamera,
  Scene,
  ShaderMaterial,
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
  };
}

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform float uToneMap;
uniform float uExposure;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uSaturation;
uniform float uVignette;
uniform float uEncode;
varying vec2 vUv;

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

void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c = mix(c * uExposure, aces(c), uToneMap);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, c * uShadowTint, 1.0 - smoothstep(0.0, 0.45, l));
  c = mix(c, c * uHighlightTint, smoothstep(0.45, 1.0, l));
  c = mix(vec3(l), c, uSaturation);
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * uVignette;
  c = mix(c, linearToSrgb(max(c, 0.0)), uEncode);
  gl_FragColor = vec4(c, 1.0);
}
`;

export interface PostPipeline {
  readonly settings: PostSettings;
  /** Resizes the render target to the drawing buffer. Call after the renderer is resized. */
  resize(): void;
  /**
   * Draws `scene` (layer 0) into the target, then the single full-screen pass to the canvas,
   * then the overlay layer (1: flat icons) straight onto the canvas, untouched by the grade.
   */
  render(scene: Scene, camera: OrthographicCamera | PerspectiveCamera): void;
  dispose(): void;
}

/** Exactly one extra draw call and two triangles per frame. No allocation per frame. */
export function createPostPipeline(renderer: WebGLRenderer, samples: number): PostPipeline {
  const settings = neutralPost();
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: true,
    samples,
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      tScene: { value: target.texture },
      uToneMap: { value: 0 },
      uExposure: { value: 1 },
      uShadowTint: { value: settings.shadowTint },
      uHighlightTint: { value: settings.highlightTint },
      uSaturation: { value: 1 },
      uVignette: { value: 0 },
      uEncode: { value: 0 },
    },
  });
  const quad = new Mesh(geometry, material);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = { x: 0, y: 0 };
  const sizeVec = new Vector3();

  function resize(): void {
    // getDrawingBufferSize wants a Vector2; a Vector3 has the same x and y.
    renderer.getDrawingBufferSize(sizeVec as never);
    if (sizeVec.x !== size.x || sizeVec.y !== size.y) {
      size.x = sizeVec.x;
      size.y = sizeVec.y;
      target.setSize(size.x, size.y);
    }
  }

  return {
    settings,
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
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      // Overlay layer on top of the graded frame. A Color background forces a clear even with
      // autoClear off, which would wipe the frame, so the background is lifted for this draw.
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
    },
    dispose() {
      target.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
