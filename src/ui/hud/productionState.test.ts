import { describe, expect, it } from 'vitest';
import {
  canTrain,
  formatFlux,
  structureStatus,
  type ProductionOption,
  type StructureInfo,
} from './productionState';

const option: ProductionOption = {
  unitType: 1,
  name: 'Fusiliers',
  cost: 120,
  cp: 4,
  available: true,
};
const base: StructureInfo = {
  id: 7,
  name: 'Muster Hall',
  complete: true,
  build: 100,
  hp: 100,
  linked: true,
  producing: false,
  queued: 0,
  options: [option],
};

describe('structureStatus', () => {
  it('reports construction first, then damage, supply, training, then ready', () => {
    expect(structureStatus({ ...base, complete: false, build: 42.4 })).toEqual({
      label: 'Building 42%',
      tone: 'warn',
    });
    expect(structureStatus({ ...base, hp: 20, linked: false }).tone).toBe('danger');
    expect(structureStatus({ ...base, linked: false }).label).toBe('No supply link');
    expect(structureStatus({ ...base, producing: true, queued: 3 })).toEqual({
      label: 'Training 3',
      tone: 'ok',
    });
    expect(structureStatus(base)).toEqual({ label: 'Ready', tone: 'ok' });
  });
});

describe('canTrain', () => {
  it('needs a finished structure and an available option', () => {
    expect(canTrain(base, option)).toBe(true);
    expect(canTrain(base, { ...option, available: false })).toBe(false);
    expect(canTrain({ ...base, complete: false }, option)).toBe(false);
  });
});

describe('formatFlux', () => {
  it('keeps small numbers whole and shortens large ones', () => {
    expect(formatFlux(0)).toBe('0');
    expect(formatFlux(1250.9)).toBe('1,250');
    expect(formatFlux(12_400)).toBe('12.4k');
    expect(formatFlux(-5)).toBe('0');
  });
});
