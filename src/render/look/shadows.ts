import {
  DepthTexture,
  NearestFilter,
  OrthographicCamera,
  RedFormat,
  type Scene,
  UnsignedByteType,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { Look } from './look';
import { SHADOW_LAYER } from '../units/unitRenderer';

/**
 * Real-time sun shadows (art doc 1.4): one depth map from an orthographic camera looking down
 * the sun's rays, fitted to the visible ground whenever the view changes. Soldiers at L0 and
 * L1 cast (their depth-only twins sit on {@link SHADOW_LAYER}); terrain and static scenery
 * shadow through the light bake, so they stay out of the map. Receivers sample it through
 * `shadowVis` in the shared lighting chunk.
 */
export interface SunShadow {
  /** Refits to the visible ground rectangle (metres) when it moved, then draws the casters. */
  render(scene: Scene, view: { minX: number; maxX: number; minZ: number; maxZ: number }): void;
  /** Texels per side. */
  readonly size: number;
  dispose(): void;
}

/** Highest ground and tallest caster above it that the fit has to contain, metres. */
const GROUND_MAX = 30;
const CASTER_HEIGHT = 4;
const GROUND_MIN = -2;
/** Depth bias in metres along the light ray, and the normal offset in texels. */
const BIAS_METRES = 0.12;
const NORMAL_OFFSET_TEXELS = 1.5;

export function createSunShadow(renderer: WebGLRenderer, look: Look, size: number): SunShadow {
  const depthTexture = new DepthTexture(size, size);
  depthTexture.type = UnsignedIntType;
  depthTexture.minFilter = NearestFilter;
  depthTexture.magFilter = NearestFilter;
  // Colour is unused (the depth materials write none) but a target needs a texture; one byte
  // a texel keeps it small.
  const target = new WebGLRenderTarget(size, size, {
    format: RedFormat,
    type: UnsignedByteType,
    depthBuffer: true,
    depthTexture,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.layers.set(SHADOW_LAYER);
  const sun = new Vector3(...look.preset.sunDirection).normalize();
  const centre = new Vector3();
  const corner = new Vector3();
  const lastView = { minX: NaN, maxX: NaN, minZ: NaN, maxZ: NaN };
  const params = look.uniforms.uShadowParams.value;

  look.uniforms.uShadowMap.value = depthTexture;
  look.setShadowFilter(size >= 4096);

  function fit(view: { minX: number; maxX: number; minZ: number; maxZ: number }): void {
    centre.set(
      (view.minX + view.maxX) / 2,
      (GROUND_MIN + GROUND_MAX) / 2,
      (view.minZ + view.maxZ) / 2,
    );
    camera.position.copy(centre).addScaledVector(sun, 200);
    camera.up.set(0, 1, 0);
    camera.lookAt(centre);
    camera.updateMatrixWorld(true);
    // Bounds of the visible ground box in the sun's frame.
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(
        i & 1 ? view.maxX : view.minX,
        i & 2 ? GROUND_MAX + CASTER_HEIGHT : GROUND_MIN,
        i & 4 ? view.maxZ : view.minZ,
      );
      corner.applyMatrix4(camera.matrixWorldInverse);
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y);
      maxY = Math.max(maxY, corner.y);
      minZ = Math.min(minZ, corner.z);
      maxZ = Math.max(maxZ, corner.z);
    }
    // Snap the window to whole texels so shadow edges do not crawl while the camera pans.
    // The window is square so texels are square: its side is the larger extent.
    // Two texels of slack absorb the snap.
    const texel = Math.max(maxX - minX, maxY - minY) / (size - 2);
    const left = Math.floor(minX / texel) * texel;
    const bottom = Math.floor(minY / texel) * texel;
    camera.left = left;
    camera.right = left + texel * size;
    camera.bottom = bottom;
    camera.top = bottom + texel * size;
    // Camera space looks down -z: points in front have negative z.
    camera.near = Math.max(0.1, -maxZ - 5);
    camera.far = -minZ + 5;
    camera.updateProjectionMatrix();
    look.uniforms.uShadowMatrix.value
      .copy(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    const range = camera.far - camera.near;
    params.set(1 / size, BIAS_METRES / range, 1, texel * NORMAL_OFFSET_TEXELS);
  }

  return {
    size,
    render(scene, view) {
      if (
        view.minX !== lastView.minX ||
        view.maxX !== lastView.maxX ||
        view.minZ !== lastView.minZ ||
        view.maxZ !== lastView.maxZ
      ) {
        lastView.minX = view.minX;
        lastView.maxX = view.maxX;
        lastView.minZ = view.minZ;
        lastView.maxZ = view.maxZ;
        fit(view);
      }
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    dispose() {
      look.uniforms.uShadowMap.value = null;
      params.z = 0;
      target.dispose();
      depthTexture.dispose();
    },
  };
}
