import { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import {
  FLAG_FRESH,
  SnapshotReader,
  SnapshotWriter,
  createSnapshotBuffer,
} from '../../sim/snapshot';
import { createUnitRenderer } from './unitRenderer';

interface Soldier {
  uid: number;
  x: number;
  z: number;
  fresh?: boolean;
}

function setup() {
  const renderer = createUnitRenderer({
    heightTexture: new DataTexture(new Uint16Array(4), 2, 2),
    samples: 2,
    cellSize: 100,
    capacity: 64,
  });
  const buffer = createSnapshotBuffer(64);
  const writer = new SnapshotWriter(buffer);
  const reader = new SnapshotReader(buffer);
  const apply = (tick: number, soldiers: Soldier[]) => {
    writer.begin(tick);
    for (const s of soldiers) {
      writer.addSoldier(s.x, s.z, 0, 0, 0, 1, 0, 0, s.fresh ? FLAG_FRESH : 0, s.uid);
    }
    writer.finish();
    reader.refresh();
    renderer.applySnapshot(reader);
  };
  // Returns [prevX, currX] for instance j of unit type 0.
  const pair = (j: number): [number, number] => {
    const d = renderer.instanceData(0);
    return [d[j * 8]!, d[j * 8 + 2]!];
  };
  return { apply, pair };
}

describe('uid-paired interpolation', () => {
  it('snaps every soldier in the first snapshot, then interpolates from the last one', () => {
    const { apply, pair } = setup();
    apply(10, [
      { uid: 1, x: 10, z: 0 },
      { uid: 2, x: 20, z: 0 },
    ]);
    expect(pair(0)).toEqual([10, 10]);
    apply(11, [
      { uid: 1, x: 11, z: 0 },
      { uid: 2, x: 21, z: 0 },
    ]);
    expect(pair(0)).toEqual([10, 11]);
    expect(pair(1)).toEqual([20, 21]);
  });

  it('a soldier leaving the snapshot does not snap or mix up the others', () => {
    const { apply, pair } = setup();
    apply(1, [
      { uid: 5, x: 10, z: 0 },
      { uid: 6, x: 20, z: 0 },
      { uid: 7, x: 30, z: 0 },
    ]);
    apply(2, [
      { uid: 5, x: 11, z: 0 },
      { uid: 7, x: 31, z: 0 }, // uid 6 died; uid 7 moves into slot 1
    ]);
    expect(pair(0)).toEqual([10, 11]);
    expect(pair(1)).toEqual([30, 31]);
  });

  it('a soldier returning after being out of view snaps instead of blending from stale data', () => {
    const { apply, pair } = setup();
    apply(1, [{ uid: 3, x: 10, z: 0 }]);
    apply(2, []);
    apply(3, [{ uid: 3, x: 90, z: 0 }]);
    expect(pair(0)).toEqual([90, 90]);
  });

  it('a fresh soldier on a reused uid snaps even though the uid was seen last snapshot', () => {
    const { apply, pair } = setup();
    apply(1, [{ uid: 4, x: 10, z: 0 }]);
    apply(2, [{ uid: 4, x: 200, z: 0, fresh: true }]);
    expect(pair(0)).toEqual([200, 200]);
    apply(3, [{ uid: 4, x: 201, z: 0 }]);
    expect(pair(0)).toEqual([200, 201]);
  });
});
