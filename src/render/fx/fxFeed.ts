import { FxKind } from '../../sim/snapshot';
import type { Fx, SquadMotion } from './fx';

/** The part of `SnapshotReader` the feed reads: the presentation events of one snapshot. */
export interface FxEventSource {
  readonly fxCount: number;
  fxKind(i: number): number;
  fxOwner(i: number): number;
  fxSquad(i: number): number;
  fxArg(i: number): number;
  fxX(i: number): number;
  fxZ(i: number): number;
  fxX2(i: number): number;
  fxZ2(i: number): number;
}

export interface FxFeed {
  /** Turns the events of one snapshot into effects on the stage clock. Allocates nothing. */
  apply(events: FxEventSource, now: number): void;
}

/** Most squad ids the sim hands out (squad ids are small integers). */
const MAX_SQUAD_IDS = 4096;
/** A hit's defender is the nearest enemy squad within this many metres. */
const DEFENDER_RANGE = 60;
/** Blast sprays per shell impact, and the golden angle that spreads them. */
const BLAST_SPRAYS = 7;
const GOLDEN_ANGLE = 2.399963229728653;

/**
 * Feeds the sim's combat events to the particle effects (art doc 1.8: effects launch to match
 * damage already computed, never to decide it). A Shot gives the direction of the volley, so
 * the Hit that follows it sprays sparks back along it; a Death bursts in its victim's faction
 * style; a ShellImpact is a ring of sprays. Faction comes from the squad table the unit renderer
 * fills, so no game rule runs here and nothing is allocated per event.
 */
export function createFxFeed(fx: Fx, squads: SquadMotion): FxFeed {
  const shotDirX = new Float32Array(MAX_SQUAD_IDS);
  const shotDirZ = new Float32Array(MAX_SQUAD_IDS);
  /** Serial of the apply that last wrote a squad's shot direction, so old shots never leak. */
  const shotSerial = new Uint32Array(MAX_SQUAD_IDS);
  const ownerFaction = new Uint8Array(256);
  let serial = 0;

  function defenderFaction(x: number, z: number, attackerOwner: number): number {
    let best = DEFENDER_RANGE * DEFENDER_RANGE;
    let faction = -1;
    for (let k = 0; k < squads.count; k++) {
      if (squads.owner[k] === attackerOwner) continue;
      const dx = squads.x[k]! - x;
      const dz = squads.z[k]! - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        faction = squads.faction[k]!;
      }
    }
    return faction;
  }

  return {
    apply(events, now) {
      const n = events.fxCount;
      if (n === 0) return;
      serial++;
      for (let k = 0; k < squads.count; k++) ownerFaction[squads.owner[k]!] = squads.faction[k]!;
      for (let i = 0; i < n; i++) {
        const kind = events.fxKind(i);
        const x = events.fxX(i);
        const z = events.fxZ(i);
        if (kind === FxKind.Shot) {
          const sq = events.fxSquad(i) % MAX_SQUAD_IDS;
          shotDirX[sq] = events.fxX2(i) - x;
          shotDirZ[sq] = events.fxZ2(i) - z;
          shotSerial[sq] = serial;
        } else if (kind === FxKind.Hit) {
          const sq = events.fxSquad(i) % MAX_SQUAD_IDS;
          const fresh = shotSerial[sq] === serial;
          const owner = events.fxOwner(i);
          const faction = defenderFaction(x, z, owner);
          fx.hit(
            x,
            z,
            fresh ? shotDirX[sq]! : 0,
            fresh ? shotDirZ[sq]! : 0,
            faction < 0 ? ownerFaction[owner ^ 1]! : faction,
            now,
          );
        } else if (kind === FxKind.Death) {
          fx.death(x, z, ownerFaction[events.fxOwner(i)]!, now);
        } else if (kind === FxKind.ShellImpact) {
          // arg is the blast radius in decimetres; spray outward around the point.
          const radius = events.fxArg(i) * 0.1;
          const faction = defenderFaction(x, z, events.fxOwner(i));
          for (let j = 0; j < BLAST_SPRAYS; j++) {
            const a = j * GOLDEN_ANGLE;
            const dx = Math.cos(a);
            const dz = Math.sin(a);
            const r = radius * (0.25 + 0.75 * ((j + 1) / BLAST_SPRAYS));
            fx.hit(x + dx * r, z + dz * r, dx, dz, faction < 0 ? 0 : faction, now);
          }
          fx.death(x, z, faction < 0 ? 0 : faction, now);
        }
      }
    },
  };
}
