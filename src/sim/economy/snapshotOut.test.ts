import { describe, expect, it } from 'vitest';
import { TEST_STRUCTURES } from '../../data/structures';
import { TEST_UNITS } from '../../data/units';
import { createSim } from '../core/tick';
import { createSnapshotBuffer, SnapshotReader, SnapshotWriter, StructureFlag } from '../snapshot';
import { createEconomy, placeFinished, placeStructure, registerEconomy } from './economy';
import { writeStructureSnapshot } from './snapshotOut';

const M = 256;

describe('structure snapshot', () => {
  it('writes finished and unfinished structures with percents and flags', () => {
    const sim = createSim({ seed: 1, mapX: 400 * M, mapZ: 400 * M });
    const econ = createEconomy({
      players: 2,
      units: TEST_UNITS,
      structures: TEST_STRUCTURES,
      builders: [0],
    });
    registerEconomy(sim, econ);
    const w = sim.world;
    econ.flux[0] = 100_000_000;
    const keep = placeFinished(w, econ, 0, 0, 50 * M, 50 * M);
    const site = placeStructure(w, econ, sim, 0, 1, 80 * M, 50 * M);
    expect(site).toBeGreaterThanOrEqual(0);
    w.structures.hp[keep] = Math.trunc((econ.structHp[0] as number) / 2);

    const buffer = createSnapshotBuffer(4, 4, 8);
    const writer = new SnapshotWriter(buffer, 4, 8);
    writer.begin(w.tick);
    expect(writeStructureSnapshot(w, econ, writer)).toBe(2);
    writer.finish();
    const r = new SnapshotReader(buffer);
    expect(r.structureCount).toBe(2);
    expect(r.structId(0)).toBe(keep);
    expect(r.structKind(0)).toBe(0);
    expect(r.structOwner(0)).toBe(0);
    expect(r.structX(0)).toBe(50);
    expect(r.structHp(0)).toBe(50);
    expect(r.structFlags(0) & StructureFlag.Complete).toBe(StructureFlag.Complete);
    expect(r.structBuild(0)).toBe(100);
    expect(r.structId(1)).toBe(site);
    expect(r.structFlags(1) & StructureFlag.Complete).toBe(0);
    expect(r.structBuild(1)).toBe(0);
    expect(r.structHp(1)).toBeGreaterThan(0);
  });
});
