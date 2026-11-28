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
import { MAX_SOLDIERS, type SnapshotReader } from '../../sim/snapshot';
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
  /**
   * Writes a snapshot into the instance buffers. Call once per snapshot (10 Hz): this and
   * nothing else touches the buffers. The previous snapshot's positions become the
   * interpolation start.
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

  return {
    group,
    stats,
    bufferVersions: () => batches.map((b) => b.buffer.version),
    applySnapshot(reader) {
      reader.typeRanges(starts, counts, UNIT_TYPE_COUNT);
      let total = 0;
      for (let t = 0; t < UNIT_TYPE_COUNT; t++) {
        const batch = batches[t];
        if (!batch) continue;
        const n = Math.min(counts[t] ?? 0, capacity);
        const first = starts[t] ?? 0;
        // Index-matched interpolation only holds while the type's soldiers keep their
        // slots; if the count changed, snap (prev = curr) instead of blending strangers.
        const keepPrev = n === batch.count;
        const data = batch.data;
        for (let j = 0; j < n; j++) {
          const i = first + j;
          const o = j * FLOATS;
          const x = reader.x(i);
          const z = reader.z(i);
          const heading = reader.heading(i);
          if (keepPrev) {
            data[o] = data[o + 2] ?? x;
            data[o + 1] = data[o + 3] ?? z;
            data[o + 4] = data[o + 5] ?? heading;
          } else {
            data[o] = x;
            data[o + 1] = z;
            data[o + 4] = heading;
          }
          data[o + 2] = x;
          data[o + 3] = z;
          data[o + 5] = heading;
          data[o + 6] = reader.owner(i);
          data[o + 7] = reader.animSeed(i);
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
