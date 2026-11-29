import {
  BufferAttribute,
  type DataArrayTexture,
  type DataTexture,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  type ShaderMaterial,
  type WebGLRenderer,
} from 'three';
import { FLAG_FRESH, MAX_SOLDIERS, type SnapshotReader } from '../../sim/snapshot';
import { createUnitDepthMaterial, createUnitMaterial } from '../materials/unitMaterial';
import {
  MAX_SQUADS,
  SquadBounds,
  createRect,
  expandRect,
  rectContains,
  type Rect,
} from './culling';
import {
  bakeImpostorAtlas,
  createIconMaterial,
  createImpostorMaterial,
  createQuadGeometry,
  type ImpostorBake,
} from './impostor';
import {
  LOD_L0,
  LOD_L1,
  LOD_L2,
  LOD_L3,
  STANDARD_LOD,
  pickLod,
  soldierHeightPx,
  type Lod,
  type LodThresholds,
} from './lod';
import type { Look } from '../look/look';
import { createSquadMotion, type SquadMotion } from '../fx/fx';
import {
  buildShadowAsset,
  buildUnitAsset,
  ROLES_PER_FACTION,
  UNIT_TYPE_COUNT,
  UNIT_TYPES,
} from './unitTypes';
import { clipTable, createDetailTexture, createVatTexture, type UnitAsset } from './vat';
import { STANDARD_FLOATS, createBlobShadows, createStandards } from './grounding';

/** Camera layer of the shadow casters: the sun's camera sees only this layer. */
export const SHADOW_LAYER = 2;

/** Floats per instance: aPos (4), aMeta (4), aAnim (clip id, start time, 2 spare). */
const FLOATS = 12;
const UID_MASK = MAX_SOLDIERS - 1;

/** Culling margin beyond the view: this fraction of the view width, plus a fixed allowance. */
const CULL_PAD_FRACTION = 0.25;
/** At L0 every extra soldier costs a detailed mesh twice (colour and shadow), so the margin is tighter. */
const CULL_PAD_FRACTION_L0 = 0.08;
/** Soldiers move at most this far between snapshots (metres), and a squad's bounds lag it. */
const MOVE_ALLOWANCE = 6;
/** Terrain relief shifts a soldier on screen by up to about this many ground metres along z. */
const ELEVATION_ALLOWANCE = 20;
/** Squad icon half-size in CSS pixels (L3). */
const ICON_HALF_PX = 7;

export interface UnitRendererStats {
  /** Snapshots written into the instance buffers since start. One write per snapshot. */
  snapshotWrites: number;
  /** Soldiers in the last snapshot. */
  soldiers: number;
  /** Soldiers in squads that survived culling (what the GPU holds). */
  drawn: number;
  /** Squads in the last snapshot. */
  squads: number;
  /** Squads that were culled. */
  culledSquads: number;
  /** Current level of detail, 0 to 3. */
  lod: Lod;
  /** Blob shadow quads drawn (one per drawn soldier while blobs are shown). */
  blobs: number;
  /** Squad standards drawn (squads that survived culling). */
  standards: number;
}

/** The visible ground rectangle and zoom, supplied every frame by the stage. */
export interface UnitView extends Rect {
  /** CSS pixels per ground metre across the screen width. */
  readonly pixelsPerMetre: number;
}

interface TypeBatch {
  /** Full per-soldier instance data of the last snapshot, never uploaded directly. */
  readonly master: Float32Array;
  readonly masterSquad: Uint16Array;
  total: number;
  /** The culled, compacted data that the GPU draws. Shared by all LODs of the type. */
  readonly buffer: InstancedInterleavedBuffer;
  readonly data: Float32Array;
  drawn: number;
  /** Meshes for L0, L1 and L2; L2 is absent when no WebGL renderer was supplied. */
  readonly meshes: (Mesh<InstancedBufferGeometry, ShaderMaterial> | undefined)[];
  /** Depth-only twins of the L0 and L1 meshes for the sun shadow pass (layer {@link SHADOW_LAYER}). */
  readonly casters: Mesh<InstancedBufferGeometry, ShaderMaterial>[];
  /** Replaced when the type's art is swapped (`setUnitAssets`). */
  owned: {
    textures: (DataTexture | DataArrayTexture)[];
    geometries: InstancedBufferGeometry[];
    materials: ShaderMaterial[];
    bakes: ImpostorBake[];
  };
}

/** The three meshes of one unit type: L0, L1 and the L1 shadow proxy (what an imported model gives). */
export interface UnitAssetSet {
  readonly l0: UnitAsset;
  readonly l1: UnitAsset;
  readonly proxy: UnitAsset;
}

export interface UnitRenderer {
  /**
   * Swaps the art of one unit type (an imported model replacing its procedural recipe): builds
   * the L0, L1, L2 and shadow meshes from `assets` and frees the old ones. The instance data is
   * untouched, so soldiers of the type keep their places.
   */
  setUnitAssets(unitType: number, assets: UnitAssetSet): void;
  /** Add to the scene. One draw call per unit type for the active LOD, plus icons at L3. */
  readonly group: Group;
  readonly stats: UnitRendererStats;
  /** Upload version of each unit type's instance buffer; changes only when it is rewritten. */
  bufferVersions(): number[];
  /** Soldiers each unit type draws after culling. */
  drawnCounts(): number[];
  /** Squad centres and per-snapshot movement, for effects emitters (rewritten once per snapshot). */
  readonly squads: SquadMotion;
  /** The interleaved instance data of a unit type (read it, never write it): for tests and debugging. */
  instanceData(unitType: number): Float32Array;
  /**
   * Writes a snapshot into the instance buffers. Call once per snapshot (10 Hz): this and
   * culling are the only things that touch the buffers. Soldiers are paired with their
   * previous position by uid (architecture doc 4.5), so a death or a soldier entering or
   * leaving view affects only that soldier. `nowSeconds` stamps clips that start here.
   */
  applySnapshot(reader: SnapshotReader, nowSeconds: number): void;
  /**
   * Per-frame input: how far the view is between the previous and current snapshot (0 to 1)
   * and the current time in seconds, on the same clock as `applySnapshot`.
   */
  setFrame(alpha: number, nowSeconds: number): void;
  /**
   * Per-frame view: picks the level of detail and, when the view leaves the padded culling
   * rectangle, re-culls. Buffers are rewritten only in that case or on a snapshot.
   */
  setView(view: UnitView): void;
  /** Replaces the LOD thresholds, for quality presets and the governor. */
  setLodThresholds(thresholds: LodThresholds): void;
  /** Whether L0 and L1 soldiers cast into the sun shadow map (the stage turns this on with it). */
  setShadowCasting(on: boolean): void;
  /** True while at least one L0 or L1 soldier is drawn (so the shadow pass has work). */
  hasShadowCasters(): boolean;
  dispose(): void;
}

export interface UnitRendererOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  readonly capacity?: number;
  /** Needed to bake L2 impostor atlases at load; without it L2 falls back to the L1 mesh. */
  readonly renderer?: WebGLRenderer;
}

function createInstancedGeometry(
  positions: Float32Array,
  normals: Float32Array | undefined,
  indices: Uint16Array,
  buffer: InstancedInterleavedBuffer,
  surface?: { colours: Float32Array; surf: Float32Array; uvs?: Float32Array },
): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (normals) geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  if (surface) {
    geometry.setAttribute('aColour', new BufferAttribute(surface.colours, 3));
    geometry.setAttribute('aSurf', new BufferAttribute(surface.surf, 2));
    if (surface.uvs) geometry.setAttribute('aDetail', new BufferAttribute(surface.uvs, 3));
  }
  geometry.setAttribute('aPos', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aMeta', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('aAnim', new InterleavedBufferAttribute(buffer, 4, 8));
  geometry.instanceCount = 0;
  return geometry;
}

/**
 * Instanced soldier renderer: one draw call per unit type for the active LOD. All motion is
 * interpolated in the vertex shader between the two most recent snapshots, so the CPU does
 * no per-soldier work in the frame loop; instance buffers change only inside
 * {@link UnitRenderer.applySnapshot} and when the view leaves the padded culling rectangle.
 */
export function createUnitRenderer(options: UnitRendererOptions): UnitRenderer {
  const capacity = options.capacity ?? MAX_SOLDIERS;
  const group = new Group();
  const batches: TypeBatch[] = [];
  /** Materials shared by every unit type (grounding); each type's own are in `batch.owned`. */
  const materials: ShaderMaterial[] = [];
  let lastAlpha = 0;
  let lastTime = 0;
  const quad = createQuadGeometry();

  const common = {
    look: options.look,
    heightTexture: options.heightTexture,
    samples: options.samples,
    cellSize: options.cellSize,
  };

  /** What one unit type's meshes own, so a replacement can free exactly that. */
  type Owned = TypeBatch['owned'];

  function disposeOwned(owned: Owned): void {
    for (const g of owned.geometries) g.dispose();
    for (const m of owned.materials) m.dispose();
    for (const t of owned.textures) t.dispose();
    for (const b of owned.bakes) b.dispose();
  }

  /**
   * Builds the L0, L1 and L2 meshes and the shadow casters of one unit type from its assets
   * (the procedural recipe unless a set is given, which is how imported models replace it).
   */
  function buildTypeMeshes(
    type: (typeof UNIT_TYPES)[number],
    buffer: InstancedInterleavedBuffer,
    assets: UnitAssetSet | undefined,
  ): { meshes: TypeBatch['meshes']; casters: TypeBatch['casters']; owned: Owned } {
    const meshes: TypeBatch['meshes'] = [];
    const casters: TypeBatch['casters'] = [];
    const owned: Owned = { textures: [], geometries: [], materials: [], bakes: [] };

    // L0 and L1: baked meshes with vertex animation textures; L1 at half frame rate.
    for (const detail of [0, 1] as const) {
      const asset = assets ? (detail === 0 ? assets.l0 : assets.l1) : buildUnitAsset(type, detail);
      const vat = createVatTexture(asset);
      owned.textures.push(vat);
      const geometry = createInstancedGeometry(
        asset.positions,
        asset.normals,
        asset.indices,
        buffer,
        asset,
      );
      owned.geometries.push(geometry);
      // Only L0 draws with detail; its atlas is uploaded here and freed with the type.
      const detailTexture =
        detail === 0 && asset.uvs && asset.detail ? createDetailTexture(asset.detail) : undefined;
      if (detailTexture) owned.textures.push(detailTexture);
      const material = createUnitMaterial({
        ...common,
        vat,
        clips: clipTable(asset),
        frameStep: detail === 0 ? 1 : 2,
        ...(detailTexture ? { detail: detailTexture } : {}),
      });
      owned.materials.push(material);
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false; // instance positions live in the buffer
      mesh.visible = false;
      group.add(mesh);
      meshes.push(mesh);

      // Shadow twins share the instance buffer and the time and blend uniforms. L0 soldiers
      // cast from the L1 mesh at full frame rate: at shadow-map resolution its silhouette is the
      // same and it costs a third of the triangles. L1 soldiers cast from a body-and-legs proxy
      // of a few dozen triangles, which keeps the shadow pass cheap across a whole army.
      if (detail === 1) {
        const proxy = assets ? assets.proxy : buildShadowAsset(type);
        const proxyVat = createVatTexture(proxy);
        owned.textures.push(proxyVat);
        const proxyGeometry = createInstancedGeometry(
          proxy.positions,
          proxy.normals,
          proxy.indices,
          buffer,
        );
        owned.geometries.push(proxyGeometry);
        const twins = [
          { geometry, overrides: { frameStep: 1 } },
          { geometry: proxyGeometry, overrides: { frameStep: 2, vat: proxyVat } },
        ];
        for (const twin of twins) {
          const depthMaterial = createUnitDepthMaterial(material, twin.overrides);
          owned.materials.push(depthMaterial);
          const caster = new Mesh(twin.geometry, depthMaterial);
          caster.frustumCulled = false;
          caster.visible = false;
          caster.layers.set(SHADOW_LAYER);
          group.add(caster);
          casters.push(caster);
        }
      }

      // L2: baked from the L1 mesh, so reuse its asset and texture while they are in hand.
      if (detail === 1 && options.renderer) {
        const bake = bakeImpostorAtlas(options.renderer, options.look, asset, vat);
        owned.bakes.push(bake);
        const impostorGeometry = createInstancedGeometry(
          quad.positions,
          undefined,
          quad.indices,
          buffer,
        );
        owned.geometries.push(impostorGeometry);
        const impostorMaterial = createImpostorMaterial({
          ...common,
          atlas: bake.target.texture as unknown as DataTexture,
          clips: clipTable(asset),
        });
        owned.materials.push(impostorMaterial);
        const impostor = new Mesh(impostorGeometry, impostorMaterial);
        impostor.frustumCulled = false;
        impostor.visible = false;
        group.add(impostor);
        meshes.push(impostor);
      }
    }
    return { meshes, casters, owned };
  }

  for (const type of UNIT_TYPES) {
    const data = new Float32Array(capacity * FLOATS);
    const buffer = new InstancedInterleavedBuffer(data, FLOATS, 1);
    const { meshes, casters, owned } = buildTypeMeshes(type, buffer, undefined);
    batches.push({
      master: new Float32Array(capacity * FLOATS),
      masterSquad: new Uint16Array(capacity),
      total: 0,
      buffer,
      data,
      drawn: 0,
      meshes,
      casters,
      owned,
    });
  }

  // L3 squad icons: one instanced diamond per squad, written once per snapshot.
  const iconData = new Float32Array(MAX_SQUADS * 4);
  const iconBuffer = new InstancedInterleavedBuffer(iconData, 4, 1);
  const iconGeometry = new InstancedBufferGeometry();
  iconGeometry.setIndex(new BufferAttribute(quad.indices, 1));
  iconGeometry.setAttribute('position', new BufferAttribute(quad.positions, 3));
  iconGeometry.setAttribute('aIcon', new InterleavedBufferAttribute(iconBuffer, 4, 0));
  iconGeometry.instanceCount = 0;
  const iconMaterial = createIconMaterial(common);
  const iconMesh = new Mesh(iconGeometry, iconMaterial);
  iconMesh.frustumCulled = false;
  iconMesh.renderOrder = 10; // after terrain and units
  // Layer 1: the stage draws icons after the post pass, so tone mapping never touches them.
  iconMesh.layers.set(1);
  iconMesh.visible = false;
  group.add(iconMesh);

  // Grounding (A-T6): blob shadows for Low and L2, squad standards at L0 to L2.
  const blobs = createBlobShadows(common, capacity);
  group.add(blobs.mesh);
  const standards = createStandards(common, MAX_SQUADS);
  group.add(standards.mesh);
  standards.caster.layers.set(SHADOW_LAYER);
  group.add(standards.caster);
  materials.push(blobs.material, standards.material);
  let blobCount = 0;
  let standardCount = 0;
  // Per-squad standard state: where the centre was and is, and the last snapshot that held it.
  const standMaster = new Float32Array(MAX_SQUADS * STANDARD_FLOATS);
  const standSquad = new Uint16Array(MAX_SQUADS);
  /** Most soldiers each squad has had since it appeared: the banner's health bar is count over this. */
  const standPeak = new Uint16Array(MAX_SQUADS);
  const standCurX = new Float32Array(MAX_SQUADS);
  const standCurZ = new Float32Array(MAX_SQUADS);
  const standSeen = new Uint32Array(MAX_SQUADS);
  // Faction of each squad's last-written soldier, and the effects table built from it.
  const squadFaction = new Uint8Array(MAX_SQUADS);
  const squads = createSquadMotion(MAX_SQUADS);
  let standTotal = 0;

  const starts = new Int32Array(UNIT_TYPE_COUNT);
  const counts = new Int32Array(UNIT_TYPE_COUNT);
  const stats: UnitRendererStats = {
    snapshotWrites: 0,
    soldiers: 0,
    drawn: 0,
    squads: 0,
    culledSquads: 0,
    lod: LOD_L2,
    blobs: 0,
    standards: 0,
  };

  // Per-uid previous state, allocated once. seenIn holds tick + 1 of the last applied
  // snapshot containing the uid (0 = never seen).
  const prevX = new Float32Array(MAX_SOLDIERS);
  const prevZ = new Float32Array(MAX_SOLDIERS);
  const prevHeading = new Float32Array(MAX_SOLDIERS);
  const seenIn = new Uint32Array(MAX_SOLDIERS);
  const animState = new Uint8Array(MAX_SOLDIERS);
  const animStart = new Float32Array(MAX_SOLDIERS);
  let lastApplied = 0xffffffff; // tick + 1 of the previously applied snapshot; no match at start

  // Culling and LOD state.
  const bounds = new SquadBounds();
  const squadVisible = new Uint8Array(MAX_SQUADS);
  const viewRect = createRect();
  const cullRect = createRect();
  let culling = false; // false until the first setView: everything is drawn
  let culledPad = CULL_PAD_FRACTION; // pad fraction of the current culling rectangle
  let haveSnapshot = false;
  let lod: Lod = LOD_L2;
  let thresholds = STANDARD_LOD;
  let shadowCasting = false;

  /** Shows the mesh for the current LOD where something is drawn. */
  function applyLodVisibility(): void {
    for (const batch of batches) {
      const [l0, l1, l2] = batch.meshes;
      const coarse = l2 ?? l1; // no impostors: L2 uses the L1 mesh
      const active =
        lod === LOD_L0 ? l0 : lod === LOD_L1 ? l1 : lod === LOD_L2 ? coarse : undefined;
      for (const mesh of batch.meshes) {
        if (mesh) mesh.visible = mesh === active && batch.drawn > 0;
      }
      // Casters are L0 and L1 only: L2 impostors and L3 icons keep blob shadows (A-T6).
      batch.casters[0]!.visible = shadowCasting && active === l0 && batch.drawn > 0;
      batch.casters[1]!.visible = shadowCasting && active === l1 && batch.drawn > 0;
    }
    iconMesh.visible = lod === LOD_L3 && iconGeometry.instanceCount > 0;
    // Blob shadows: under every L2 impostor, and under L0/L1 soldiers where there is no sun
    // shadow map (Low); never under L3 icons. Standards stand at L0 to L2 and cast with the map.
    blobs.mesh.visible =
      blobCount > 0 && (lod === LOD_L2 || ((lod === LOD_L0 || lod === LOD_L1) && !shadowCasting));
    standards.mesh.visible = standardCount > 0 && lod !== LOD_L3;
    standards.caster.visible =
      shadowCasting && standardCount > 0 && (lod === LOD_L0 || lod === LOD_L1);
  }

  /** Compacts the soldiers of visible squads into the GPU buffers. One upload per type. */
  function cull(): void {
    let drawnTotal = 0;
    let culledSquads = 0;
    for (let k = 0; k < bounds.present; k++) {
      const s = bounds.active[k]!;
      const visible = !culling || bounds.visible(s, cullRect);
      squadVisible[s] = visible ? 1 : 0;
      if (!visible) culledSquads++;
    }
    let nb = 0;
    const blobData = blobs.data;
    for (const batch of batches) {
      const { master, masterSquad, data } = batch;
      let n = 0;
      for (let j = 0; j < batch.total; j++) {
        if (squadVisible[masterSquad[j]! & (MAX_SQUADS - 1)] === 0) continue;
        const from = j * FLOATS;
        const to = n * FLOATS;
        for (let f = 0; f < FLOATS; f++) data[to + f] = master[from + f]!;
        // Blob: the same previous and current positions (the first four floats).
        const b = nb * 4;
        blobData[b] = master[from]!;
        blobData[b + 1] = master[from + 1]!;
        blobData[b + 2] = master[from + 2]!;
        blobData[b + 3] = master[from + 3]!;
        nb++;
        n++;
      }
      batch.drawn = n;
      for (const mesh of batch.meshes) if (mesh) mesh.geometry.instanceCount = n;
      for (const caster of batch.casters) caster.geometry.instanceCount = n;
      batch.buffer.clearUpdateRanges();
      if (n > 0) {
        batch.buffer.addUpdateRange(0, n * FLOATS);
        batch.buffer.needsUpdate = true;
      }
      drawnTotal += n;
    }
    blobCount = nb;
    blobs.mesh.geometry.instanceCount = nb;
    blobs.buffer.clearUpdateRanges();
    if (nb > 0) {
      blobs.buffer.addUpdateRange(0, nb * 4);
      blobs.buffer.needsUpdate = true;
    }
    // Standards of the squads that survived culling.
    let ns = 0;
    for (let k = 0; k < standTotal; k++) {
      if (squadVisible[standSquad[k]!] === 0) continue;
      const from = k * STANDARD_FLOATS;
      const to = ns * STANDARD_FLOATS;
      for (let f = 0; f < STANDARD_FLOATS; f++) standards.data[to + f] = standMaster[from + f]!;
      ns++;
    }
    standardCount = ns;
    standards.mesh.geometry.instanceCount = ns;
    standards.buffer.clearUpdateRanges();
    if (ns > 0) {
      standards.buffer.addUpdateRange(0, ns * STANDARD_FLOATS);
      standards.buffer.needsUpdate = true;
    }
    stats.blobs = nb;
    stats.standards = ns;
    stats.drawn = drawnTotal;
    stats.culledSquads = culledSquads;
    applyLodVisibility();
  }

  function writeIcons(): void {
    const n = bounds.present;
    for (let k = 0; k < n; k++) {
      const s = bounds.active[k]!;
      const o = k * 4;
      iconData[o] = (bounds.minX[s]! + bounds.maxX[s]!) / 2;
      iconData[o + 1] = (bounds.minZ[s]! + bounds.maxZ[s]!) / 2;
      iconData[o + 2] = bounds.owner[s]!;
      iconData[o + 3] = bounds.count[s]!;
    }
    iconGeometry.instanceCount = n;
    iconBuffer.clearUpdateRanges();
    if (n > 0) {
      iconBuffer.addUpdateRange(0, n * 4);
      iconBuffer.needsUpdate = true;
    }
  }

  return {
    group,
    stats,
    squads,
    bufferVersions: () => batches.map((b) => b.buffer.version),
    drawnCounts: () => batches.map((b) => b.drawn),
    instanceData: (t) => batches[t]!.data,
    applySnapshot(reader, nowSeconds) {
      const tickPlusOne = (reader.tick + 1) >>> 0;
      reader.typeRanges(starts, counts, UNIT_TYPE_COUNT);
      bounds.reset();
      let total = 0;
      for (let t = 0; t < UNIT_TYPE_COUNT; t++) {
        const batch = batches[t];
        if (!batch) continue;
        const n = Math.min(counts[t] ?? 0, capacity);
        const first = starts[t] ?? 0;
        const data = batch.master;
        for (let j = 0; j < n; j++) {
          const i = first + j;
          const o = j * FLOATS;
          const uid = reader.uid(i) & UID_MASK;
          const x = reader.x(i);
          const z = reader.z(i);
          const heading = reader.heading(i);
          const owner = reader.owner(i);
          const squad = reader.squadId(i);
          const continuous = seenIn[uid] === lastApplied && (reader.flags(i) & FLAG_FRESH) === 0;
          data[o] = continuous ? prevX[uid]! : x;
          data[o + 1] = continuous ? prevZ[uid]! : z;
          data[o + 4] = continuous ? prevHeading[uid]! : heading;
          data[o + 2] = x;
          data[o + 3] = z;
          data[o + 5] = heading;
          data[o + 6] = owner;
          data[o + 7] = reader.animSeed(i);
          // A clip's start time is when its state first appeared for this uid; an unchanged
          // state keeps it, and a snap (new, returning or fresh soldier) restarts it.
          const state = reader.animState(i);
          if (!continuous || animState[uid] !== state) animStart[uid] = nowSeconds;
          animState[uid] = state;
          data[o + 8] = state;
          data[o + 9] = animStart[uid]!;
          prevX[uid] = x;
          prevZ[uid] = z;
          prevHeading[uid] = heading;
          seenIn[uid] = tickPlusOne;
          batch.masterSquad[j] = squad;
          bounds.add(squad, x, z, owner);
          squadFaction[squad] = (t / ROLES_PER_FACTION) | 0;
        }
        batch.total = n;
        total += n;
      }
      // Standards: one per squad at the middle of its bounds, paired with where it stood in the
      // previous snapshot so the banner glides like the soldiers do.
      standTotal = bounds.present;
      squads.count = standTotal;
      squads.serial++;
      for (let k = 0; k < standTotal; k++) {
        const sq = bounds.active[k]!;
        const cx = (bounds.minX[sq]! + bounds.maxX[sq]!) / 2;
        const cz = (bounds.minZ[sq]! + bounds.maxZ[sq]!) / 2;
        const continuous = standSeen[sq] === lastApplied;
        const o = k * STANDARD_FLOATS;
        standMaster[o] = continuous ? standCurX[sq]! : cx;
        standMaster[o + 1] = continuous ? standCurZ[sq]! : cz;
        standMaster[o + 2] = cx;
        standMaster[o + 3] = cz;
        standMaster[o + 4] = bounds.owner[sq]!;
        // Health: soldiers standing over the most the squad has had. A squad that was absent from
        // the previous snapshot starts again, so a reused id does not inherit an old peak.
        const alive = bounds.count[sq]!;
        standPeak[sq] = continuous ? Math.max(standPeak[sq]!, alive) : alive;
        standMaster[o + 5] = standPeak[sq]! > 0 ? alive / standPeak[sq]! : 1;
        standMaster[o + 6] = (sq * 0.6180339887) % 1; // sway phase, fixed per squad
        // Morale (0 to 1) is not in the snapshot yet, so banners read steady until it is.
        standMaster[o + 7] = 1;
        standSquad[k] = sq;
        squads.x[k] = cx;
        squads.z[k] = cz;
        squads.stepX[k] = continuous ? cx - standCurX[sq]! : 0;
        squads.stepZ[k] = continuous ? cz - standCurZ[sq]! : 0;
        squads.faction[k] = squadFaction[sq]!;
        squads.owner[k] = bounds.owner[sq]!;
        standCurX[sq] = cx;
        standCurZ[sq] = cz;
        standSeen[sq] = tickPlusOne;
      }
      lastApplied = tickPlusOne;
      haveSnapshot = true;
      stats.soldiers = total;
      stats.squads = bounds.present;
      writeIcons();
      cull();
      stats.snapshotWrites++;
    },
    setFrame(alpha, nowSeconds) {
      const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
      lastAlpha = a;
      lastTime = nowSeconds;
      for (const m of materials) {
        m.uniforms['uAlpha']!.value = a;
        m.uniforms['uTime']!.value = nowSeconds;
      }
      for (const batch of batches) {
        for (const m of batch.owned.materials) {
          m.uniforms['uAlpha']!.value = a;
          m.uniforms['uTime']!.value = nowSeconds;
        }
      }
    },
    setView(view) {
      viewRect.minX = view.minX;
      viewRect.maxX = view.maxX;
      viewRect.minZ = view.minZ;
      viewRect.maxZ = view.maxZ;

      const heightPx = soldierHeightPx(view.pixelsPerMetre, 1);
      const next = pickLod(heightPx, thresholds, lod);
      if (next !== lod) {
        lod = next;
        stats.lod = lod;
        applyLodVisibility();
      }
      iconMaterial.uniforms['uIconSize']!.value =
        ICON_HALF_PX / Math.max(1e-6, view.pixelsPerMetre);

      // Re-cull when the view leaves the padded rectangle, or has shrunk so far inside it
      // (zooming in) that most of what is uploaded is wasted.
      const padFraction = lod === LOD_L0 ? CULL_PAD_FRACTION_L0 : CULL_PAD_FRACTION;
      const pad = (view.maxX - view.minX) * padFraction + MOVE_ALLOWANCE;
      const idealWidth = view.maxX - view.minX + 2 * pad;
      const stale = cullRect.maxX - cullRect.minX > 2 * idealWidth || padFraction !== culledPad;
      if (!culling || stale || !rectContains(cullRect, viewRect)) {
        culledPad = padFraction;
        expandRect(viewRect, pad, pad + ELEVATION_ALLOWANCE, cullRect);
        culling = true;
        if (haveSnapshot) cull();
      }
    },
    setLodThresholds(next) {
      thresholds = next;
    },
    hasShadowCasters() {
      if (!shadowCasting) return false;
      for (const b of batches) if (b.casters[0]!.visible || b.casters[1]!.visible) return true;
      return standards.caster.visible;
    },
    setShadowCasting(on) {
      if (on === shadowCasting) return;
      shadowCasting = on;
      applyLodVisibility();
    },
    setUnitAssets(unitType, assets) {
      const batch = batches[unitType];
      const type = UNIT_TYPES[unitType];
      if (!batch || !type) throw new Error(`No unit type ${unitType}`);
      for (const mesh of [...batch.meshes, ...batch.casters]) if (mesh) group.remove(mesh);
      disposeOwned(batch.owned);
      const built = buildTypeMeshes(type, batch.buffer, assets);
      batch.meshes.length = 0;
      batch.meshes.push(...built.meshes);
      batch.casters.length = 0;
      batch.casters.push(...built.casters);
      batch.owned = built.owned;
      for (const m of built.owned.materials) {
        if (m.uniforms['uAlpha']) m.uniforms['uAlpha'].value = lastAlpha;
        if (m.uniforms['uTime']) m.uniforms['uTime'].value = lastTime;
      }
      // New geometry starts at zero instances: carry the current count so the type stays
      // visible until the next snapshot (and while paused).
      for (const mesh of batch.meshes) if (mesh) mesh.geometry.instanceCount = batch.drawn;
      for (const caster of batch.casters) caster.geometry.instanceCount = batch.drawn;
      applyLodVisibility();
    },
    dispose() {
      for (const batch of batches) disposeOwned(batch.owned);
      iconGeometry.dispose();
      blobs.dispose();
      standards.dispose();
      for (const m of materials) m.dispose();
      iconMaterial.dispose();
    },
  };
}
