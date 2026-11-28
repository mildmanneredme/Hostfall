import {
  type BufferGeometry,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  type ShaderMaterial,
  type DataTexture,
} from 'three';
import { FLAG_FRESH, MAX_SOLDIERS, type SnapshotReader } from '../../sim/snapshot';
import { createUnitMaterial } from '../materials/unitMaterial';
import { UNIT_TYPE_COUNT, UNIT_TYPES } from './unitTypes';

/** Floats per instance: prevX, prevZ, currX, currZ, prevHeading, currHeading, owner, seed. */
const FLOATS = 8;

export interface UnitRendererStats {
  /** Snapshots written into the instance buffers since start. One write per snapshot. */
  snapshotWrites: number;
  /** Soldiers in the last snapshot. */
  soldiers: number;
}

interface TypeBatch {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly buffer: InstancedInterleavedBuffer;
  readonly data: Float32Array;
  count: number;
}

export interface UnitRenderer {
  /** Add to the scene: one mesh, so one draw call, per unit type. */
  readonly group: Group;
  readonly stats: UnitRendererStats;
  /** Upload version of each unit type's instance buffer; changes only when a snapshot is applied. */
  bufferVersions(): number[];
  /** The 8-float instance data of a unit type (read it, never write it): for tests and debugging. */
  instanceData(unitType: number): Float32Array;
  /**
   * Writes a snapshot into the instance buffers. Call once per snapshot (10 Hz): this and
   * nothing else touches the buffers. Soldiers are paired with their previous position by
   * uid (architecture doc 4.5), so a death or a soldier entering or leaving view affects
   * only that soldier.
   */
  applySnapshot(reader: SnapshotReader): void;
  /** Sets how far the view is between the previous and current snapshot, 0 to 1. */
  setAlpha(alpha: number): void;
  dispose(): void;
}

export interface UnitRendererOptions {
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  readonly capacity?: number;
}

/**
 * Instanced soldier renderer: one draw call per unit type. All motion is interpolated in
 * the vertex shader between the two most recent snapshots, so the CPU does no per-soldier
 * work in the frame loop; instance buffers change only inside {@link UnitRenderer.applySnapshot}.
 */
export function createUnitRenderer(options: UnitRendererOptions): UnitRenderer {
  const capacity = options.capacity ?? MAX_SOLDIERS;
  const group = new Group();
  const batches: TypeBatch[] = [];
  const geometries: BufferGeometry[] = [];
  const materials: ShaderMaterial[] = [];

  for (const type of UNIT_TYPES) {
    const source = type.createGeometry();
    geometries.push(source);
    const geometry = new InstancedBufferGeometry();
    geometry.index = source.index;
    geometry.setAttribute('position', source.getAttribute('position'));
    geometry.setAttribute('normal', source.getAttribute('normal'));

    const data = new Float32Array(capacity * FLOATS);
    const buffer = new InstancedInterleavedBuffer(data, FLOATS, 1);
    geometry.setAttribute('aPos', new InterleavedBufferAttribute(buffer, 4, 0));
    geometry.setAttribute('aMeta', new InterleavedBufferAttribute(buffer, 4, 4));
    geometry.instanceCount = 0;

    const material = createUnitMaterial({
      heightTexture: options.heightTexture,
      samples: options.samples,
      cellSize: options.cellSize,
      baseColour: type.baseColour,
    });
    materials.push(material);

    const mesh = new Mesh(geometry, material);
    // Instance positions live in the buffer, so CPU bounds are meaningless; M1-T4 adds
    // per-squad culling against a padded view rectangle.
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    batches.push({ mesh, buffer, data, count: 0 });
  }

  const starts = new Int32Array(UNIT_TYPE_COUNT);
  const counts = new Int32Array(UNIT_TYPE_COUNT);
  const stats: UnitRendererStats = { snapshotWrites: 0, soldiers: 0 };

  // Per-uid previous state, allocated once. seenIn holds tick + 1 of the last applied
  // snapshot containing the uid (0 = never seen).
  const uidMask = MAX_SOLDIERS - 1;
  const prevX = new Float32Array(MAX_SOLDIERS);
  const prevZ = new Float32Array(MAX_SOLDIERS);
  const prevHeading = new Float32Array(MAX_SOLDIERS);
  const seenIn = new Uint32Array(MAX_SOLDIERS);
  let lastApplied = 0xffffffff; // tick + 1 of the previously applied snapshot; no match at start

  return {
    group,
    stats,
    bufferVersions: () => batches.map((b) => b.buffer.version),
    instanceData: (t) => batches[t]!.data,
    applySnapshot(reader) {
      const tickPlusOne = (reader.tick + 1) >>> 0;
      reader.typeRanges(starts, counts, UNIT_TYPE_COUNT);
      let total = 0;
      for (let t = 0; t < UNIT_TYPE_COUNT; t++) {
        const batch = batches[t];
        if (!batch) continue;
        const n = Math.min(counts[t] ?? 0, capacity);
        const first = starts[t] ?? 0;
        const data = batch.data;
        for (let j = 0; j < n; j++) {
          const i = first + j;
          const o = j * FLOATS;
          const uid = reader.uid(i) & uidMask;
          const x = reader.x(i);
          const z = reader.z(i);
          const heading = reader.heading(i);
          const continuous = seenIn[uid] === lastApplied && (reader.flags(i) & FLAG_FRESH) === 0;
          data[o] = continuous ? prevX[uid]! : x;
          data[o + 1] = continuous ? prevZ[uid]! : z;
          data[o + 4] = continuous ? prevHeading[uid]! : heading;
          data[o + 2] = x;
          data[o + 3] = z;
          data[o + 5] = heading;
          data[o + 6] = reader.owner(i);
          data[o + 7] = reader.animSeed(i);
          prevX[uid] = x;
          prevZ[uid] = z;
          prevHeading[uid] = heading;
          seenIn[uid] = tickPlusOne;
        }
        batch.count = n;
        batch.mesh.geometry.instanceCount = n;
        batch.mesh.visible = n > 0;
        batch.buffer.clearUpdateRanges();
        if (n > 0) {
          batch.buffer.addUpdateRange(0, n * FLOATS);
          batch.buffer.needsUpdate = true;
        }
        total += n;
      }
      lastApplied = tickPlusOne;
      stats.soldiers = total;
      stats.snapshotWrites++;
    },
    setAlpha(alpha) {
      const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
      for (const m of materials) m.uniforms['uAlpha']!.value = a;
    },
    dispose() {
      for (const b of batches) b.mesh.geometry.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
