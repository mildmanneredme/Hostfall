import { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import {
  FLAG_FRESH,
  SnapshotReader,
  SnapshotWriter,
  createSnapshotBuffer,
} from '../../sim/snapshot';
import { MOBILE_FLOOR_LOD } from './lod';
import { createLook } from '../look/look';
import { createUnitRenderer } from './unitRenderer';
import { buildShadowAsset, buildUnitAsset, UNIT_TYPES } from './unitTypes';

interface Soldier {
  uid: number;
  x: number;
  z: number;
  fresh?: boolean;
  anim?: number;
  squad?: number;
}

function setup() {
  const renderer = createUnitRenderer({
    look: createLook(384),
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
      writer.addSoldier(
        s.x,
        s.z,
        0,
        0,
        s.squad ?? 0,
        s.anim ?? 1,
        0,
        0,
        s.fresh ? FLAG_FRESH : 0,
        s.uid,
      );
    }
    writer.finish();
    reader.refresh();
    renderer.applySnapshot(reader, tick);
  };
  // Returns [prevX, currX] for instance j of unit type 0.
  const pair = (j: number): [number, number] => {
    const d = renderer.instanceData(0);
    return [d[j * 12]!, d[j * 12 + 2]!];
  };
  // Returns [clip id, clip start time] for instance j of unit type 0.
  const anim = (j: number): [number, number] => {
    const d = renderer.instanceData(0);
    return [d[j * 12 + 8]!, d[j * 12 + 9]!];
  };
  return { apply, pair, anim, renderer };
}

describe('squad banners', () => {
  /** The `aMeta` rows of the standards mesh: owner, health, phase, morale. */
  const banners = (renderer: ReturnType<typeof setup>['renderer']): number[][] => {
    const mesh = renderer.group.children.find((c) => c.name === 'standards') as unknown as {
      geometry: {
        instanceCount: number;
        getAttribute(n: string): { data: { array: Float32Array; stride: number } };
      };
    };
    const { array, stride } = mesh.geometry.getAttribute('aMeta').data;
    const rows: number[][] = [];
    for (let k = 0; k < mesh.geometry.instanceCount; k++) {
      rows.push([
        array[k * stride + 4]!,
        array[k * stride + 5]!,
        array[k * stride + 6]!,
        array[k * stride + 7]!,
      ]);
    }
    return rows;
  };

  it('shows the share of a squad still standing, relative to its largest strength', () => {
    const { apply, renderer } = setup();
    const four = [1, 2, 3, 4].map((uid) => ({ uid, x: uid, z: 0, squad: 3 }));
    apply(1, four);
    expect(banners(renderer)[0]![1]).toBe(1);
    apply(2, four.slice(0, 2));
    expect(banners(renderer)[0]![1]).toBeCloseTo(0.5, 5);
    apply(3, four.slice(0, 1));
    expect(banners(renderer)[0]![1]).toBeCloseTo(0.25, 5);
    expect(banners(renderer)[0]![3]).toBe(1); // morale is steady until the snapshot carries it
  });

  it('starts a squad again when it was absent from the previous snapshot', () => {
    const { apply, renderer } = setup();
    apply(
      1,
      [1, 2, 3, 4].map((uid) => ({ uid, x: uid, z: 0, squad: 3 })),
    );
    apply(2, [{ uid: 9, x: 5, z: 5, squad: 7 }]);
    apply(3, [{ uid: 10, x: 1, z: 0, squad: 3 }]);
    const rows = banners(renderer);
    expect(rows.length).toBe(1);
    expect(rows[0]![1]).toBe(1); // squad 3 came back with 1 soldier: that is its new full strength
  });
});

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

describe('uid-keyed animation', () => {
  it('keeps a clip start time while the state is unchanged, even when slots shift', () => {
    const { apply, anim } = setup();
    apply(1, [
      { uid: 1, x: 0, z: 0, anim: 1 },
      { uid: 2, x: 0, z: 0, anim: 1 },
    ]);
    expect(anim(1)).toEqual([1, 1]);
    apply(2, [{ uid: 2, x: 0, z: 0, anim: 1 }]); // uid 1 died; uid 2 moves to slot 0
    expect(anim(0)).toEqual([1, 1]);
    apply(3, [{ uid: 2, x: 0, z: 0, anim: 2 }]); // state change restarts the clip
    expect(anim(0)).toEqual([2, 3]);
  });

  it('restarts the clip when a soldier snaps (fresh or returning)', () => {
    const { apply, anim } = setup();
    apply(1, [{ uid: 1, x: 0, z: 0 }]);
    apply(5, [{ uid: 1, x: 0, z: 0, fresh: true }]);
    expect(anim(0)).toEqual([1, 5]);
  });
});

describe('per-squad culling', () => {
  const view = (minX: number, maxX: number) => ({
    minX,
    maxX,
    minZ: 0,
    maxZ: 100,
    pixelsPerMetre: 10,
  });

  it('draws only soldiers of squads near the view, and re-culls when the view moves away', () => {
    const { apply, renderer } = setup();
    renderer.setView(view(0, 100));
    apply(1, [
      { uid: 1, x: 50, z: 50, squad: 1 },
      { uid: 2, x: 55, z: 50, squad: 1 },
      { uid: 3, x: 5000, z: 50, squad: 2 }, // far outside the padded rectangle
    ]);
    expect(renderer.stats.soldiers).toBe(3);
    expect(renderer.stats.drawn).toBe(2);
    expect(renderer.stats.squads).toBe(2);
    expect(renderer.stats.culledSquads).toBe(1);

    const versions = renderer.bufferVersions();
    renderer.setView(view(0, 100)); // same view: nothing is rewritten
    expect(renderer.bufferVersions()).toEqual(versions);

    renderer.setView(view(4950, 5050)); // pan over squad 2
    expect(renderer.stats.drawn).toBe(1);
    expect(renderer.stats.culledSquads).toBe(1);
    expect(renderer.bufferVersions()).not.toEqual(versions);
  });

  it('keeps the soldiers it draws interpolating from their own previous position', () => {
    const { apply, pair, renderer } = setup();
    renderer.setView(view(0, 100));
    apply(1, [
      { uid: 1, x: 5000, z: 0, squad: 2 },
      { uid: 2, x: 50, z: 0, squad: 1 },
    ]);
    apply(2, [
      { uid: 1, x: 5001, z: 0, squad: 2 },
      { uid: 2, x: 51, z: 0, squad: 1 },
    ]);
    expect(pair(0)).toEqual([50, 51]); // squad 1 is the only one drawn, in slot 0
  });
});

describe('level of detail', () => {
  it('follows zoom: L3 icons far out, L2 at battle zoom, then real meshes up close', () => {
    const { renderer } = setup();
    const at = (pixelsPerMetre: number) => {
      renderer.setView({ minX: 0, maxX: 100, minZ: 0, maxZ: 100, pixelsPerMetre });
      return renderer.stats.lod;
    };
    expect(at(2)).toBe(3);
    expect(at(8)).toBe(2);
    expect(at(25)).toBe(1);
    expect(at(60)).toBe(0);
    expect(at(2)).toBe(3);
  });

  it('honours replaced thresholds (the mobile floor tier disables L0)', () => {
    const { renderer } = setup();
    renderer.setLodThresholds(MOBILE_FLOOR_LOD);
    renderer.setView({ minX: 0, maxX: 100, minZ: 0, maxZ: 100, pixelsPerMetre: 100 });
    expect(renderer.stats.lod).toBe(1);
  });
});

describe('grounding and standards', () => {
  const squadsAt = (renderer: ReturnType<typeof setup>['renderer']) => {
    const blobs = renderer.group.getObjectByName('blob-shadows')!;
    const standards = renderer.group.getObjectByName('standards')!;
    return { blobs, standards };
  };
  const view = (pixelsPerMetre: number) => ({
    minX: 0,
    maxX: 100,
    minZ: 0,
    maxZ: 100,
    pixelsPerMetre,
  });

  it('draws one blob per drawn soldier and one standard per surviving squad', () => {
    const { apply, renderer } = setup();
    renderer.setView(view(8)); // L2
    apply(1, [
      { uid: 1, x: 50, z: 50, squad: 1 },
      { uid: 2, x: 55, z: 50, squad: 1 },
      { uid: 3, x: 5000, z: 50, squad: 2 }, // culled squad: no blob, no standard
    ]);
    const { blobs, standards } = squadsAt(renderer);
    expect(renderer.stats.blobs).toBe(2);
    expect(renderer.stats.standards).toBe(1);
    expect(blobs.visible).toBe(true);
    expect(standards.visible).toBe(true);
  });

  it('hides both under L3 icons, and blobs under L0 and L1 once a sun shadow map is on', () => {
    const { apply, renderer } = setup();
    renderer.setView(view(2)); // L3
    apply(1, [{ uid: 1, x: 50, z: 50, squad: 1 }]);
    const { blobs, standards } = squadsAt(renderer);
    expect(blobs.visible).toBe(false);
    expect(standards.visible).toBe(false);

    renderer.setView(view(60)); // L0 without a shadow map (Low): blobs stay
    expect(blobs.visible).toBe(true);
    expect(standards.visible).toBe(true);
    renderer.setShadowCasting(true); // Medium and High: the map shadows L0, blobs go
    expect(blobs.visible).toBe(false);
    expect(standards.visible).toBe(true);
    renderer.setView(view(8)); // L2 impostors never cast: blobs on every tier
    expect(blobs.visible).toBe(true);
  });

  it('writes the blob and standard buffers only on a snapshot or a re-cull, with previous positions', () => {
    const { apply, renderer } = setup();
    renderer.setView(view(8));
    apply(1, [{ uid: 1, x: 40, z: 50, squad: 1 }]);
    apply(2, [{ uid: 1, x: 44, z: 50, squad: 1 }]);
    const { blobs, standards } = squadsAt(renderer) as unknown as {
      blobs: {
        geometry: { getAttribute(n: string): { data: { array: Float32Array; version: number } } };
      };
      standards: {
        geometry: { getAttribute(n: string): { data: { array: Float32Array; version: number } } };
      };
    };
    const blob = blobs.geometry.getAttribute('aBlob').data;
    const stand = standards.geometry.getAttribute('aStand').data;
    expect(Array.from(blob.array.subarray(0, 4))).toEqual([40, 50, 44, 50]);
    expect(Array.from(stand.array.subarray(0, 4))).toEqual([40, 50, 44, 50]);
    const versions = [blob.version, stand.version];
    for (let i = 0; i < 5; i++) {
      renderer.setFrame(i / 5, i);
      renderer.setView(view(8));
    }
    expect([blob.version, stand.version]).toEqual(versions);
  });

  it('adds at most 2 draw calls (blobs and standards; the standards depth twin only in the shadow pass)', () => {
    const { renderer } = setup();
    const names = renderer.group.children.map((c) => c.name);
    expect(names.filter((n) => n === 'blob-shadows').length).toBe(1);
    expect(names.filter((n) => n === 'standards').length).toBe(1);
  });
});

describe('swapping the art of a unit type (imported models)', () => {
  const meshFor = (renderer: ReturnType<typeof setup>['renderer'], level: number) =>
    renderer.group.children.filter((c) => (c as { isMesh?: boolean }).isMesh)[level] as unknown as {
      geometry: { getAttribute(n: string): { count: number } };
    };

  it('replaces the meshes of the type, keeps its soldiers and frees the old geometry', () => {
    const { apply, renderer } = setup();
    apply(1, [
      { uid: 1, x: 10, z: 0 },
      { uid: 2, x: 12, z: 0 },
    ]);
    const before = renderer.group.children.length;
    const old = meshFor(renderer, 0) as unknown as {
      geometry: { addEventListener(type: string, listener: () => void): void };
    };
    let disposed = false;
    old.geometry.addEventListener('dispose', () => (disposed = true));
    // Unit type 0 takes the skein-crew art, a different mesh.
    const type = UNIT_TYPES.find((t) => t.name === 'skein-crew')!;
    renderer.setUnitAssets(0, {
      l0: buildUnitAsset(type, 0),
      l1: buildUnitAsset(type, 1),
      proxy: buildShadowAsset(type),
    });
    expect(disposed).toBe(true);
    // The same number of meshes and casters as before: nothing leaks or duplicates.
    expect(renderer.group.children.length).toBe(before);
    // A mesh with the new art's vertex count is now in the group (new meshes are appended).
    const counts = renderer.group.children.map(
      (c) =>
        (
          c as unknown as { geometry?: { getAttribute(n: string): { count: number } | undefined } }
        ).geometry?.getAttribute('position')?.count,
    );
    expect(counts).toContain(buildUnitAsset(type, 0).vertexCount);
    // The soldiers are still there.
    expect(renderer.instanceData(0)[0]).toBeDefined();
    expect(() => renderer.setFrame(0.5, 3)).not.toThrow();
    // The swapped meshes draw the type's current soldiers at once, without waiting for a snapshot.
    const drawn = renderer.drawnCounts()[0]!;
    expect(drawn).toBeGreaterThan(0);
    const newVertices = buildUnitAsset(type, 0).vertexCount;
    const swapped = renderer.group.children
      .map(
        (c) =>
          (
            c as unknown as {
              geometry?: {
                getAttribute(n: string): { count: number } | undefined;
                instanceCount?: number;
              };
            }
          ).geometry,
      )
      .filter((g) => g?.getAttribute('position')?.count === newVertices);
    expect(swapped.length).toBeGreaterThan(0);
    // (Another unit type may share the new art's vertex count and draw nothing.)
    expect(swapped.some((g) => g!.instanceCount === drawn)).toBe(true);
  });

  it('rejects an unknown unit type', () => {
    const { renderer } = setup();
    const type = UNIT_TYPES[0]!;
    expect(() =>
      renderer.setUnitAssets(999, {
        l0: buildUnitAsset(type, 0),
        l1: buildUnitAsset(type, 1),
        proxy: buildShadowAsset(type),
      }),
    ).toThrow();
  });
});
