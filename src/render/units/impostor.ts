import {
  BufferAttribute,
  BufferGeometry,
  Color,
  type DataTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { ANIM_GLSL, clipUniform } from '../materials/animationGlsl';
import { HEIGHT_GLSL } from '../materials/heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from '../materials/lightingGlsl';
import { TEAM_COLOURS, UNIT_SURFACE_GLSL } from '../materials/unitMaterial';
import type { Look } from '../look/look';
import { CLIP_COUNT, type UnitAsset } from './vat';

/**
 * L2 impostors (architecture doc section 5): each unit type is rendered at load from its L1
 * mesh into an atlas, 8 directions by 4 frames for each of the 4 clips. Per draw, an
 * instance picks the cell from heading and clip and draws one camera-facing quad.
 *
 * Atlas layout (GL convention, row 0 at the bottom): 16 columns by 16 rows of 32 px cells.
 * Columns 0 to 7 hold the lit albedo with team-coloured parts left white and coverage in
 * alpha; columns 8 to 15 hold the team mask in red. Row = clip * 4 + sprite frame.
 */
export const IMPOSTOR_DIRECTIONS = 8;
export const IMPOSTOR_FRAMES = 4;
const CELL = 32;
const COLUMNS = IMPOSTOR_DIRECTIONS * 2;
const ROWS = CLIP_COUNT * IMPOSTOR_FRAMES;

/** The quad covers 2.4 m by 2.4 m of view space, with the soldier's feet 0.6 m above its base. */
const HALF_SIZE = 1.2;
const FEET_OFFSET = 0.6;

const PITCH = (55 * Math.PI) / 180;

/**
 * The atlas stores lit linear colour divided by this and gamma-encoded, so the 8-bit target
 * holds the sun's HDR range; the impostor shader multiplies it back.
 */
const BAKE_SCALE = 4;

const atlasVertex = /* glsl */ `
uniform highp sampler2D uVat;
uniform float uFrame;
uniform float uHeading; // radians, clockwise from north seen from above
attribute vec3 aColour;
attribute vec2 aSurf;
varying vec3 vColour;
varying float vClass;
varying float vTeam;
varying vec3 vNormal;
varying float vLocalY;

void main() {
  vec3 local = texelFetch(uVat, ivec2(gl_VertexID, 2 * int(uFrame)), 0).xyz;
  vec3 animNormal = texelFetch(uVat, ivec2(gl_VertexID, 2 * int(uFrame) + 1), 0).xyz;
  float c = cos(uHeading);
  float s = sin(uHeading);
  vec3 p = vec3(c * local.x - s * local.z, local.y, s * local.x + c * local.z);
  vec3 n = vec3(c * animNormal.x - s * animNormal.z, animNormal.y, s * animNormal.x + c * animNormal.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  vTeam = aSurf.x;
  vColour = aColour;
  vClass = aSurf.y;
  vNormal = n;
  vLocalY = local.y;
}
`;

const atlasFragment = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${CAMERA_GLSL}
${UNIT_SURFACE_GLSL}
uniform float uMask; // 0: albedo layer, 1: team mask layer
varying vec3 vColour;
varying float vClass;
varying float vTeam;
varying vec3 vNormal;
varying float vLocalY;
void main() {
  if (uMask > 0.5) {
    gl_FragColor = vec4(vec3(vTeam), 1.0);
    return;
  }
  Surface surface;
  // Team parts are baked white-ish (the shading grey) and multiplied by the team colour later.
  surface.albedo = unitAlbedo(vColour, vTeam, vec3(1.0), 128.0);
  surface.normal = normalize(vNormal);
  float glow;
  classSurface(vClass, surface.roughness, surface.metalness, glow);
  surface.ao = mix(0.55, 1.0, clamp(vLocalY / 1.2, 0.0, 1.0));
  surface.sunVis = 1.0;
  surface.emissive = surface.albedo * glow;
  vec3 lit = shadePbrUnhazed(surface, cameraDirection(), vec3(0.0, vLocalY, 0.0));
  gl_FragColor = vec4(pow(clamp(lit / ${BAKE_SCALE.toFixed(1)}, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

export interface ImpostorBake {
  readonly target: WebGLRenderTarget;
  dispose(): void;
}

/** Renders the atlas for one unit type. Restores every renderer setting it touches. */
export function bakeImpostorAtlas(
  renderer: WebGLRenderer,
  look: Look,
  low: UnitAsset,
  vat: DataTexture,
): ImpostorBake {
  const target = new WebGLRenderTarget(COLUMNS * CELL, ROWS * CELL, { depthBuffer: true });
  target.texture.minFilter = LinearFilter;
  target.texture.magFilter = LinearFilter;
  target.texture.generateMipmaps = false;

  const geometry = new BufferGeometry();
  geometry.setIndex(new BufferAttribute(low.indices, 1));
  geometry.setAttribute('position', new BufferAttribute(low.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(low.normals, 3));
  geometry.setAttribute('aColour', new BufferAttribute(low.colours, 3));
  geometry.setAttribute('aSurf', new BufferAttribute(low.surf, 2));
  const material = new ShaderMaterial({
    vertexShader: atlasVertex,
    fragmentShader: atlasFragment,
    uniforms: {
      uVat: { value: vat },
      uFrame: { value: 0 },
      uHeading: { value: 0 },
      uMask: { value: 0 },
      ...look.uniforms,
    },
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);

  // The game camera's pitch with the feet at the view origin; the frustum is one cell.
  const camera = new OrthographicCamera(
    -HALF_SIZE,
    HALF_SIZE,
    2 * HALF_SIZE - FEET_OFFSET,
    -FEET_OFFSET,
    1,
    40,
  );
  camera.position.set(0, 20 * Math.sin(PITCH), 20 * Math.cos(PITCH));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  const prevTarget = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  const prevClear = renderer.getClearColor(new Color());
  const prevAlpha = renderer.getClearAlpha();

  renderer.autoClear = false;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x808080, 0);
  target.scissorTest = false;
  target.viewport.set(0, 0, target.width, target.height);
  renderer.clear();
  target.scissorTest = true;

  for (let clipId = 0; clipId < CLIP_COUNT; clipId++) {
    const clip = low.clips[clipId];
    if (!clip) throw new Error(`Unit asset is missing clip ${clipId}`);
    for (let sprite = 0; sprite < IMPOSTOR_FRAMES; sprite++) {
      const frame = clip.loop
        ? Math.floor((sprite * clip.frames) / IMPOSTOR_FRAMES)
        : Math.round((sprite * (clip.frames - 1)) / (IMPOSTOR_FRAMES - 1));
      material.uniforms['uFrame']!.value = clip.start + frame;
      const row = clipId * IMPOSTOR_FRAMES + sprite;
      for (let dir = 0; dir < IMPOSTOR_DIRECTIONS; dir++) {
        material.uniforms['uHeading']!.value = (dir * 2 * Math.PI) / IMPOSTOR_DIRECTIONS;
        for (let layer = 0; layer < 2; layer++) {
          material.uniforms['uMask']!.value = layer;
          const x = (dir + layer * IMPOSTOR_DIRECTIONS) * CELL;
          const y = row * CELL;
          target.viewport.set(x, y, CELL, CELL);
          target.scissor.set(x, y, CELL, CELL);
          // The renderer copies viewport and scissor when the target is set, so set it again.
          renderer.setRenderTarget(target);
          renderer.render(scene, camera);
        }
      }
    }
  }

  renderer.setRenderTarget(prevTarget);
  renderer.autoClear = prevAutoClear;
  renderer.setClearColor(prevClear, prevAlpha);
  material.dispose();
  geometry.dispose();
  return {
    target,
    dispose: () => target.dispose(),
  };
}

export interface ImpostorMaterialOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  readonly atlas: DataTexture;
  readonly clips: Float32Array;
}

const impostorVertex = /* glsl */ `
${HEIGHT_GLSL}
${ANIM_GLSL}
attribute vec4 aPos;
attribute vec4 aMeta;
attribute vec4 aAnim;

uniform float uAlpha;
uniform vec3 uTeam[8];

varying vec2 vUv;
varying vec3 vTeam;
varying vec3 vWorld;

void main() {
  vec2 xz = mix(aPos.xy, aPos.zw, uAlpha);

  // Heading in brads, shortest way round; each of the 8 directions covers 8,192 brads.
  float d = mod(aMeta.y - aMeta.x + 32768.0, 65536.0) - 32768.0;
  float heading = aMeta.x + d * uAlpha;
  float dir = mod(floor(heading / 8192.0 + 0.5), 8.0);

  // Sprite frame: the clip's 4 cells cover its frames; one-shots end on the last cell.
  vec4 clip = clipOf(aAnim.x);
  float frame = clipFrame(clip, aAnim.y, aMeta.w);
  float sprite = clip.w > 0.5
      ? floor(frame * 4.0 / clip.y)
      : floor(frame * 3.0 / max(clip.y - 1.0, 1.0) + 0.5);
  float row = floor(aAnim.x + 0.5) * 4.0 + sprite;

  // Camera-facing quad: offset in view space so it always faces the (fixed) camera.
  vWorld = vec3(xz.x, heightAt(xz), xz.y);
  vec4 view = viewMatrix * vec4(vWorld, 1.0);
  view.xy += position.xy * ${HALF_SIZE.toFixed(2)} + vec2(0.0, ${(HALF_SIZE - FEET_OFFSET).toFixed(2)});
  gl_Position = projectionMatrix * view;

  // Inset by half a texel so linear filtering does not bleed from the neighbouring cell.
  vec2 local = mix(vec2(0.5 / 32.0), vec2(1.0 - 0.5 / 32.0), position.xy * 0.5 + 0.5);
  vUv = vec2((dir + local.x) / 16.0, (row + local.y) / 16.0);
  vTeam = uTeam[int(aMeta.z + 0.5)];
}
`;

const impostorFragment = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec3 vTeam;
varying vec3 vWorld;
void main() {
  vec4 albedo = texture2D(uAtlas, vUv);
  if (albedo.a < 0.5) discard;
  float team = texture2D(uAtlas, vUv + vec2(0.5, 0.0)).r;
  // The atlas holds gamma-encoded lit colour scaled down by ${BAKE_SCALE.toFixed(1)} (see the bake).
  vec3 lit = pow(albedo.rgb, vec3(2.2)) * ${BAKE_SCALE.toFixed(1)} * mix(vec3(1.0), vTeam, team);
  lit *= mix(1.0, cloudShadow(vWorld.xz), 0.5);
  // The atlas is lit by the open sun: take the direct share away in baked shadow.
  vec2 baked = bakedLight(vWorld.xz);
  lit *= (0.4 + 0.6 * mix(1.0, baked.x, 0.85)) * mix(0.8, 1.0, baked.y);
  gl_FragColor = vec4(applyHaze(lit, vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

/** Instanced impostor material; same per-instance layout as the mesh material. */
export function createImpostorMaterial(options: ImpostorMaterialOptions): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: impostorVertex,
    fragmentShader: impostorFragment,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
      uClips: { value: clipUniform(options.clips) },
      uFrameStep: { value: 1 },
      uTeam: { value: TEAM_COLOURS },
      uAtlas: { value: options.atlas },
      ...options.look.uniforms,
    },
  });
}

/** Unit quad (two triangles) in [-1, 1] for impostors and squad icons. */
export function createQuadGeometry(): { positions: Float32Array; indices: Uint16Array } {
  return {
    positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}

const iconVertex = /* glsl */ `
${HEIGHT_GLSL}
attribute vec4 aIcon; // x, z, owner, soldier count
uniform float uIconSize; // half size in view-space metres: constant pixels at any zoom
uniform vec3 uTeam[8];
varying vec3 vColour;
varying vec2 vQuad;
void main() {
  vec4 view = viewMatrix * vec4(aIcon.x, heightAt(aIcon.xy), aIcon.y, 1.0);
  view.xy += position.xy * uIconSize;
  gl_Position = projectionMatrix * view;
  vColour = uTeam[int(aIcon.z + 0.5)];
  vQuad = position.xy;
}
`;

const iconFragment = /* glsl */ `
precision highp float;
varying vec3 vColour;
varying vec2 vQuad;
void main() {
  // A filled diamond with a dark rim.
  float r = abs(vQuad.x) + abs(vQuad.y);
  if (r > 1.0) discard;
  gl_FragColor = vec4(r > 0.78 ? vec3(0.006) : vColour, 1.0);
#include <colorspace_fragment>
}
`;

export interface IconMaterialOptions {
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
}

/** Squad icon material for L3. `uniforms.uIconSize.value` is set from the zoom each frame. */
export function createIconMaterial(options: IconMaterialOptions): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: iconVertex,
    fragmentShader: iconFragment,
    // Icons are a flat overlay: the billboard sits on the terrain surface, so depth testing
    // would clip its lower half.
    depthTest: false,
    depthWrite: false,
    // A flat overlay in the team's own colours: output transform only, no tone curve.
    toneMapped: false,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uIconSize: { value: 1 },
      uTeam: { value: TEAM_COLOURS },
    },
  });
}
