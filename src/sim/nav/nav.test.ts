import { describe, expect, it } from 'vitest';
import { CellClass, CHOKE_POINTS, MAPS, OPEN_FIELD, type MapDef } from '../../data/maps';
import { buildNavGrid, cellOfMetres, COST_BLOCKED, COST_OPEN, COST_ROUGH } from './grid';
import { validateMap, walkDistances } from './validate';

function withFeatures(map: MapDef, features: MapDef['features']): MapDef {
  return { ...map, features };
}

describe('nav grid', () => {
  it('rasterizes rects with an exclusive upper edge and circles by cell centre', () => {
    const map: MapDef = {
      ...OPEN_FIELD,
      features: [
        { kind: CellClass.Blocked, shape: 'rect', x0: 10, z0: 10, x1: 14, z1: 12 },
        { kind: CellClass.Rough, shape: 'circle', x: 101, z: 101, r: 3 },
      ],
    };
    const g = buildNavGrid(map);
    const at = (x: number, z: number) => g.cls[cellOfMetres(g, x, z)];
    // Cells are 2 m: rect covers cells x 5..6, z 5.
    expect(at(10, 10)).toBe(CellClass.Blocked);
    expect(at(13, 11)).toBe(CellClass.Blocked);
    expect(at(14, 10)).toBe(CellClass.Open);
    expect(at(10, 12)).toBe(CellClass.Open);
    expect(at(101, 101)).toBe(CellClass.Rough);
    expect(g.cost[cellOfMetres(g, 101, 101)]).toBe(COST_ROUGH);
    expect(g.cost[cellOfMetres(g, 10, 10)]).toBe(COST_BLOCKED);
    expect(g.cost[cellOfMetres(g, 300, 300)]).toBe(COST_OPEN);
  });

  it('later features overwrite earlier ones', () => {
    const g = buildNavGrid(
      withFeatures(OPEN_FIELD, [
        { kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: 0, x1: 20, z1: 20 },
        { kind: CellClass.Cover, shape: 'rect', x0: 0, z0: 0, x1: 10, z1: 10 },
      ]),
    );
    expect(g.cls[cellOfMetres(g, 4, 4)]).toBe(CellClass.Cover);
    expect(g.cls[cellOfMetres(g, 15, 15)]).toBe(CellClass.Blocked);
  });

  it('is deterministic', () => {
    expect(buildNavGrid(CHOKE_POINTS).cls).toEqual(buildNavGrid(CHOKE_POINTS).cls);
  });

  it('cellOfMetres is -1 outside the map', () => {
    const g = buildNavGrid(OPEN_FIELD);
    expect(cellOfMetres(g, -1, 5)).toBe(-1);
    expect(cellOfMetres(g, 768, 5)).toBe(-1);
    expect(cellOfMetres(g, 767, 767)).toBe(g.cells * g.cells - 1);
  });
});

describe('map validator', () => {
  it.each(MAPS.map((m) => [m.id, m] as const))('ships a valid map: %s', (_id, map) => {
    expect(validateMap(map)).toEqual([]);
  });

  it('rejects an unreachable start position', () => {
    const walled = withFeatures(OPEN_FIELD, [
      ...OPEN_FIELD.features,
      { kind: CellClass.Blocked, shape: 'rect', x0: 60, z0: 60, x1: 140, z1: 64 },
      { kind: CellClass.Blocked, shape: 'rect', x0: 60, z0: 136, x1: 140, z1: 140 },
      { kind: CellClass.Blocked, shape: 'rect', x0: 60, z0: 60, x1: 64, z1: 140 },
      { kind: CellClass.Blocked, shape: 'rect', x0: 136, z0: 60, x1: 140, z1: 140 },
    ]);
    expect(validateMap(walled)).toContain('start 1 is unreachable from start 0');
  });

  it('rejects a start on impassable ground or outside the map', () => {
    const blocked = validateMap({
      ...OPEN_FIELD,
      features: [{ kind: CellClass.Blocked, shape: 'circle', x: 100, z: 100, r: 10 }],
    });
    expect(blocked).toContain('start 0 (100, 100) is on impassable ground');
    const outside = validateMap({ ...OPEN_FIELD, starts: [{ x: -5, z: 0 }, ...OPEN_FIELD.starts] });
    expect(outside[0]).toMatch(/outside the map/);
  });

  it('rejects a Wellspring that one player cannot reach', () => {
    const errors = validateMap({
      ...OPEN_FIELD,
      features: [
        { kind: CellClass.Blocked, shape: 'rect', x0: 150, z0: 150, x1: 170, z1: 154 },
        { kind: CellClass.Blocked, shape: 'rect', x0: 150, z0: 166, x1: 170, z1: 170 },
        { kind: CellClass.Blocked, shape: 'rect', x0: 150, z0: 150, x1: 154, z1: 170 },
        { kind: CellClass.Blocked, shape: 'rect', x0: 166, z0: 150, x1: 170, z1: 170 },
      ],
      wellsprings: [{ x: 160, z: 160 }, ...OPEN_FIELD.wellsprings.slice(1)],
    });
    expect(errors.join('\n')).toMatch(/wellspring 0 is unreachable/);
  });

  it('rejects Wellsprings that favour one player', () => {
    const errors = validateMap({
      ...OPEN_FIELD,
      wellsprings: [
        { x: 120, z: 120 },
        { x: 140, z: 120 },
      ],
    });
    expect(errors.join('\n')).toMatch(/not symmetric/);
  });

  it('walk distances go around walls', () => {
    const g = buildNavGrid(CHOKE_POINTS);
    const a = cellOfMetres(g, 100, 100);
    const b = cellOfMetres(g, 668, 668);
    const d = walkDistances(g, a)[b]!;
    // Manhattan distance is 284 cells; the wall forces a detour through a gap.
    expect(d).toBeGreaterThanOrEqual(284);
  });
});
