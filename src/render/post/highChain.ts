import {
  DepthTexture,
  HalfFloatType,
  type OrthographicCamera,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  UnsignedIntType,
  DepthFormat,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  drawOverlay,
  GRADE_GLSL,
  neutralPost,
  type PostOverhead,
  type PostPipeline,
} from './postPipeline';

/**
 * The High chain (art doc 1.7): scene render (multisampled HDR, with a depth texture), GTAO
 * from that depth, bloom on a high threshold, tone map and grade (the output pass, the same
 * grade as Medium's) and SMAA on the encoded result. This module and three's post-processing
 * addons are loaded with a dynamic `import()` only when High is chosen, so Low and Medium never
 * download them.
 */

/** Marks where the scene pass ends and the post passes start, so the scene budgets exclude them. */
class MarkPass extends Pass {
  calls = 0;
  triangles = 0;
  private readonly renderer: WebGLRenderer;

  constructor(renderer: WebGLRenderer) {
    super();
    this.renderer = renderer;
    this.needsSwap = false;
  }

  override render(): void {
    this.calls = this.renderer.info.render.calls;
    this.triangles = this.renderer.info.render.triangles;
  }
}

const gradeVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const gradeFragment = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
varying vec2 vUv;
${GRADE_GLSL}
void main() {
  gl_FragColor = vec4(grade(texture2D(tScene, vUv).rgb, vUv), 1.0);
}
`;

/** GTAO's own passes: depth to AO, denoise, blend. Bloom: a mip chain of 5 blur pairs and a composite. */
const GTAO_PASSES = 3;
const BLOOM_PASSES = 12;
/** Render, mark, grade and SMAA's three passes. */
const FIXED_PASSES = 5;

export function createHighChain(
  renderer: WebGLRenderer,
  samples: number,
  scene: Scene,
  camera: OrthographicCamera | PerspectiveCamera,
): PostPipeline {
  const settings = neutralPost();
  const depthTexture = new DepthTexture(1, 1);
  // Depth only, to match the multisampled depth renderbuffer (no stencil) it is resolved from.
  depthTexture.format = DepthFormat;
  depthTexture.type = UnsignedIntType;
  const renderTarget = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: true,
    samples,
    depthTexture,
  });
  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(1);

  const renderPass = new RenderPass(scene, camera);
  const mark = new MarkPass(renderer);
  const gtao = new GTAOPass(scene, camera, 1, 1);
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0, 0.6, 1);
  const grade = new ShaderPass(
    new ShaderMaterial({
      vertexShader: gradeVertex,
      fragmentShader: gradeFragment,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        tScene: { value: null },
        uToneMap: { value: 0 },
        uExposure: { value: 1 },
        uShadowTint: { value: settings.shadowTint },
        uHighlightTint: { value: settings.highlightTint },
        uSaturation: { value: 1 },
        uVignette: { value: 0 },
        uEncode: { value: 0 },
      },
    }),
    'tScene',
  );
  const smaa = new SMAAPass();
  smaa.needsSwap = false;
  // Depth only: normals come from it, so the units' own shaders never meet an override material.
  // The scene always renders into the composer's read buffer. GTAO (which copies the frame into
  // the write buffer) and the grade pass swap buffers; SMAA draws to the canvas, so it must not
  // swap, or the odd count would alternate the read buffer and GTAO would sample the previous
  // frame's depth every other frame. With two swaps the read buffer returns to where it started,
  // so this depth texture stays the scene's (`mismatchedFrames` checks it each frame).
  gtao.setGBuffer(composer.readBuffer.depthTexture ?? depthTexture);
  // The pass allocated its own normal target in the constructor; free it, it is never drawn.
  (gtao as unknown as { normalRenderTarget: WebGLRenderTarget }).normalRenderTarget.dispose();
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.updateGtaoMaterial({
    radius: 1.2,
    distanceExponent: 1.5,
    thickness: 1.5,
    scale: 1.2,
    samples: 12,
  });
  gtao.blendIntensity = 0.85;

  composer.addPass(renderPass);
  composer.addPass(mark);
  composer.addPass(gtao);
  composer.addPass(bloom);
  composer.addPass(grade);
  composer.addPass(smaa);

  const overhead: PostOverhead = { calls: 0, triangles: 0 };
  const sizeVec = new Vector2();
  let width = 0;
  let height = 0;
  let passes = 0;
  let mismatchedFrames = 0;

  function resize(): void {
    renderer.getDrawingBufferSize(sizeVec);
    if (sizeVec.x !== width || sizeVec.y !== height) {
      width = sizeVec.x;
      height = sizeVec.y;
      composer.setSize(width, height);
      // The composer's pixel ratio is 1, so it sizes every pass in drawing-buffer pixels.
    }
  }

  return {
    settings,
    get passes() {
      return passes;
    },
    overhead,
    get mismatchedFrames() {
      return mismatchedFrames;
    },
    resize,
    render(sceneToDraw, cameraToUse) {
      void sceneToDraw;
      void cameraToUse;
      const u = grade.uniforms as Record<string, { value: unknown }>;
      u['uToneMap']!.value = settings.toneMap ? 1 : 0;
      u['uExposure']!.value = settings.exposure;
      u['uSaturation']!.value = settings.saturation;
      u['uVignette']!.value = settings.vignette;
      u['uEncode']!.value = settings.encodeOutput ? 1 : 0;
      bloom.strength = settings.bloomStrength;
      bloom.threshold = settings.bloomThreshold;
      bloom.enabled = settings.bloomStrength > 0;
      // The scene is about to render into the read buffer: GTAO must hold that buffer's depth.
      if (composer.readBuffer.depthTexture !== gtao.depthTexture) mismatchedFrames++;
      composer.render(0);
      overhead.calls = renderer.info.render.calls - mark.calls;
      overhead.triangles = renderer.info.render.triangles - mark.triangles;
      passes = FIXED_PASSES + GTAO_PASSES + (bloom.enabled ? BLOOM_PASSES : 0);
      drawOverlay(renderer, scene, camera);
    },
    dispose() {
      composer.dispose();
      renderTarget.dispose();
      gtao.dispose();
      bloom.dispose();
      grade.dispose();
      smaa.dispose();
      renderPass.dispose();
    },
  };
}
