import { BUILD_REACH, CAPTURE_REACH, type StructureDef } from '../../data/structures';
import type { UnitDef } from '../../data/units';
import { MAX_PLAYERS } from '../commands';
import { mix } from '../core/hash';
import { Phase, registerSystem, type Sim } from '../core/tick';
import {
  addStructure,
  removeStructure,
  MAX_SQUADS,
  MAX_STRUCTURES,
  MAX_WELLSPRINGS,
  type World,
} from '../core/world';

/**
 * The shared economy and match rules (docs/01 sections 2 and 6, docs/03 section 4.3): Flux
 * emitted by Wellsprings, Command Points and the soldier cap, structures (placement,
 * construction, destruction) and the Annihilation and Dominion win conditions. Nothing here
 * knows a specific faction: factions bring structure definitions, builder units and their own
 * systems through the contract in `sim/factions/contract.ts`.
 *
 * All state is integers in typed arrays. Flux is banked in thousandths so a per-tick emission
 * rate stays whole. State outside the World joins the state hash through `sim.hashers`.
 */

/** `Wellsprings.owner` value for an unclaimed Wellspring. */
export const NO_OWNER = 255;
/** One Flux in banked units. */
export const FLUX_SCALE = 1000;
/** Dominion: ticks (120 s) a player must hold more than half the Wellsprings continuously. */
export const DOMINION_TICKS = 1200;
/** Supply: ticks (90 s) of ammunition a squad carries once it is out of supply. */
export const AMMO_TICKS = 900;
/** Default emission: 2 Flux per second per owned Wellspring, in banked units per tick. */
export const DEFAULT_EMIT_PER_TICK = 200;
/** Squads a structure can have queued at once. */
export const QUEUE_LEN = 5;
/** Ownership is re-derived from the structures this often (ticks). */
const OWNER_REFRESH = 5;

/** `Economy.winner` values: a player id, or one of these. */
export const MatchResult = { Undecided: -1, Draw: -2 } as const;

export const PlaceResult = {
  BadKind: -1,
  BadPlayer: -2,
  CannotAfford: -3,
  NoSlot: -4,
  OutOfMap: -5,
} as const;

export interface EconomyOptions {
  readonly players: number;
  /** In the same order as the combat unit table: a squad's `unitType` indexes this. */
  readonly units: readonly UnitDef[];
  /** A structure's `kind` indexes this. */
  readonly structures: readonly StructureDef[];
  /** Indices into `units` of the unit types that construct structures. */
  readonly builders?: readonly number[];
  readonly emitPerTick?: number;
}

export interface Economy {
  readonly players: number;
  readonly emitPerTick: number;
  /** Ids in table order, so a faction can find its own indices in a merged match. */
  readonly unitIds: readonly string[];
  readonly structureIds: readonly string[];
  /** Banked Flux per player, in 1/{@link FLUX_SCALE}. */
  readonly flux: Int32Array;
  /** Command Points allowed and in use (refreshed every tick) per player. */
  readonly cpCap: Int32Array;
  readonly cpUsed: Int32Array;
  /** Per unit type: Command Points of a full squad, its soldiers, and whether it builds. */
  readonly unitCp: Int32Array;
  readonly unitSquad: Int32Array;
  readonly builder: Uint8Array;
  /** Per unit type: soldier hit points, Flux cost, production ticks, and `unit * kinds + kind` buildability. */
  readonly unitHp: Int32Array;
  readonly unitCost: Int32Array;
  readonly unitBuild: Int32Array;
  readonly canBuild: Uint8Array;
  /** Production per structure slot: queued unit types, how many, ticks on the head, rally point. */
  readonly queue: Uint16Array;
  readonly queueLen: Uint8Array;
  readonly queueTicks: Uint16Array;
  readonly rallySet: Uint8Array;
  readonly rallyX: Int32Array;
  readonly rallyZ: Int32Array;
  /** Per structure kind. */
  readonly structHp: Int32Array;
  readonly structCost: Int32Array;
  readonly structBuild: Int32Array;
  readonly structRadius: Int32Array;
  readonly structAnchor: Uint8Array;
  readonly structCaptures: Uint8Array;
  /** Supply radius per structure kind (Q8, 0 for none). */
  readonly structSupply: Int32Array;
  /** Supply (see supply.ts): per structure slot, 1 when linked to an anchor by overlapping radii. */
  readonly linked: Uint8Array;
  /** Per squad: 1 when inside the radius of a linked structure of its owner, and ticks of ammunition left. */
  readonly supplied: Uint8Array;
  readonly ammo: Int32Array;
  /** Per player: 1 once they have had a supply source. Supply only matters to them from then on. */
  readonly supplyOn: Uint8Array;
  /** Scratch: linked structure slots, for the supply refresh. Not state. */
  readonly supplyList: Int32Array;
  /** Convoys (see convoy.ts). Per structure kind: Flux from Wellsprings it captures waits in its stock. */
  readonly structConvoyed: Uint8Array;
  /** Per unit type: 1 for a unit that carries Flux. */
  readonly unitConvoy: Uint8Array;
  /** Per Wellspring: the structure that captured it this refresh, or -1. */
  readonly wsCapturer: Int16Array;
  /** Per structure slot: undelivered Flux (1/{@link FLUX_SCALE}) and the Convoy squad on its way. */
  readonly depotStock: Int32Array;
  readonly depotCarrier: Uint16Array;
  /** Per squad: 0 idle, 1 driving to a depot, 2 carrying to an anchor; target structure; cargo; halted. */
  readonly convPhase: Uint8Array;
  readonly convTarget: Uint16Array;
  readonly convCargo: Int32Array;
  readonly convHalt: Uint8Array;
  /** Wellsprings held per player this refresh, and consecutive ticks holding more than half. */
  readonly held: Int32Array;
  readonly dominion: Int32Array;
  /** Scratch: finished anchors per player, recounted by the win check. Not state. */
  readonly anchors: Int32Array;
  /** Whether the player has ever had a finished anchor, and whether they are out of the match. */
  readonly hadAnchor: Uint8Array;
  readonly defeated: Uint8Array;
  /** A player id, {@link MatchResult.Draw}, or {@link MatchResult.Undecided}. */
  winner: number;
  /** Faction-specific defeat rule per player (a faction's failure state), if any. Not state. */
  readonly defeatRule: (((w: World, e: Economy, player: number) => boolean) | null)[];
}

export function createEconomy(o: EconomyOptions): Economy {
  const nu = o.units.length;
  const ns = o.structures.length;
  const e: Economy = {
    players: o.players,
    emitPerTick: o.emitPerTick ?? DEFAULT_EMIT_PER_TICK,
    unitIds: o.units.map((u) => u.id),
    structureIds: o.structures.map((s) => s.id),
    flux: new Int32Array(MAX_PLAYERS),
    cpCap: new Int32Array(MAX_PLAYERS),
    cpUsed: new Int32Array(MAX_PLAYERS),
    unitCp: new Int32Array(nu),
    unitSquad: new Int32Array(nu),
    builder: new Uint8Array(nu),
    unitHp: new Int32Array(nu),
    unitCost: new Int32Array(nu),
    unitBuild: new Int32Array(nu),
    canBuild: new Uint8Array(nu * ns),
    queue: new Uint16Array(MAX_STRUCTURES * QUEUE_LEN),
    queueLen: new Uint8Array(MAX_STRUCTURES),
    queueTicks: new Uint16Array(MAX_STRUCTURES),
    rallySet: new Uint8Array(MAX_STRUCTURES),
    rallyX: new Int32Array(MAX_STRUCTURES),
    rallyZ: new Int32Array(MAX_STRUCTURES),
    structHp: new Int32Array(ns),
    structCost: new Int32Array(ns),
    structBuild: new Int32Array(ns),
    structRadius: new Int32Array(ns),
    structAnchor: new Uint8Array(ns),
    structCaptures: new Uint8Array(ns),
    structSupply: new Int32Array(ns),
    linked: new Uint8Array(MAX_STRUCTURES),
    supplied: new Uint8Array(MAX_SQUADS),
    ammo: new Int32Array(MAX_SQUADS).fill(AMMO_TICKS),
    supplyOn: new Uint8Array(MAX_PLAYERS),
    supplyList: new Int32Array(MAX_STRUCTURES),
    structConvoyed: new Uint8Array(ns),
    unitConvoy: new Uint8Array(nu),
    wsCapturer: new Int16Array(MAX_WELLSPRINGS).fill(-1),
    depotStock: new Int32Array(MAX_STRUCTURES),
    depotCarrier: new Uint16Array(MAX_STRUCTURES).fill(0xffff),
    convPhase: new Uint8Array(MAX_SQUADS),
    convTarget: new Uint16Array(MAX_SQUADS),
    convCargo: new Int32Array(MAX_SQUADS),
    convHalt: new Uint8Array(MAX_SQUADS),
    held: new Int32Array(MAX_PLAYERS),
    dominion: new Int32Array(MAX_PLAYERS),
    anchors: new Int32Array(MAX_PLAYERS),
    hadAnchor: new Uint8Array(MAX_PLAYERS),
    defeated: new Uint8Array(MAX_PLAYERS),
    winner: MatchResult.Undecided,
    defeatRule: Array.from({ length: MAX_PLAYERS }, () => null),
  };
  for (let i = 0; i < nu; i++) {
    const d = o.units[i]!;
    e.unitCp[i] = d.commandPoints;
    e.unitSquad[i] = d.squadSize;
    e.unitHp[i] = d.hp;
    e.unitCost[i] = d.cost;
    e.unitBuild[i] = d.buildTicks;
    e.unitConvoy[i] = d.convoy ? 1 : 0;
    for (const at of d.builtAt) {
      const kind = o.structures.findIndex((st) => st.id === at);
      if (kind >= 0) e.canBuild[i * ns + kind] = 1;
    }
  }
  for (const b of o.builders ?? []) e.builder[b] = 1;
  for (let i = 0; i < ns; i++) {
    const d = o.structures[i]!;
    e.structHp[i] = d.hp;
    e.structCost[i] = d.cost;
    e.structBuild[i] = d.buildTicks;
    e.structRadius[i] = d.radius;
    e.structAnchor[i] = d.anchor ? 1 : 0;
    e.structCaptures[i] = d.captures ? 1 : 0;
    e.structSupply[i] = d.supplyRadius ?? 0;
    e.structConvoyed[i] = d.convoyed ? 1 : 0;
  }
  return e;
}

/** Index of a unit type in this match's table; throws for an id that is not in the match. */
export function unitTypeOf(e: Economy, id: string): number {
  const at = e.unitIds.indexOf(id);
  if (at < 0) throw new Error(`unit ${id} is not in this match`);
  return at;
}

/** Index of a structure kind in this match's table; throws for an id that is not in the match. */
export function structureKindOf(e: Economy, id: string): number {
  const at = e.structureIds.indexOf(id);
  if (at < 0) throw new Error(`structure ${id} is not in this match`);
  return at;
}

/** Adds a Wellspring at (x, z), Q8, unclaimed. Returns its index, or -1 when the map is full. */
export function addWellspring(w: World, x: number, z: number): number {
  const wp = w.wellsprings;
  if (wp.count >= MAX_WELLSPRINGS) return -1;
  const i = wp.count++;
  wp.posX[i] = x;
  wp.posZ[i] = z;
  wp.owner[i] = NO_OWNER;
  wp.remaining[i] = 0x7fffffff;
  return i;
}

/** Banked whole Flux of a player. */
export const fluxOf = (e: Economy, player: number): number =>
  Math.trunc((e.flux[player] as number) / FLUX_SCALE);

export function grantFlux(e: Economy, player: number, whole: number): void {
  e.flux[player] = (e.flux[player] as number) + whole * FLUX_SCALE;
}

/** Spends `whole` Flux if the player has it. */
export function spendFlux(e: Economy, player: number, whole: number): boolean {
  const need = whole * FLUX_SCALE;
  if ((e.flux[player] as number) < need) return false;
  e.flux[player] = (e.flux[player] as number) - need;
  return true;
}

/** Command Points a squad of `count` soldiers of `unitType` uses (rounded up). */
export function squadCp(e: Economy, unitType: number, count: number): number {
  const full = e.unitSquad[unitType] as number;
  if (full <= 0) return 0;
  return Math.ceil(((e.unitCp[unitType] as number) * count) / full);
}

/** Whether `player` has the Command Points to field `count` more soldiers of `unitType`. */
export function canFieldSquad(
  e: Economy,
  player: number,
  unitType: number,
  count: number,
): boolean {
  return (e.cpUsed[player] as number) + squadCp(e, unitType, count) <= (e.cpCap[player] as number);
}

/** A structure slot starts with an empty queue and no rally point, whatever stood there before. */
function resetProduction(e: Economy, i: number): void {
  e.queueLen[i] = 0;
  e.queueTicks[i] = 0;
  e.rallySet[i] = 0;
  e.rallyX[i] = 0;
  e.rallyZ[i] = 0;
  e.depotStock[i] = 0;
  e.depotCarrier[i] = 0xffff;
}

export const isComplete = (w: World, e: Economy, i: number): boolean =>
  (w.structures.progress[i] as number) >= (e.structBuild[w.structures.kind[i] as number] as number);

/**
 * Places a structure for `player` at (x, z), Q8, paying its cost. It starts at zero progress and
 * is finished by builders. Returns the structure index, or a negative {@link PlaceResult}.
 */
export function placeStructure(
  w: World,
  e: Economy,
  sim: Sim,
  player: number,
  kind: number,
  x: number,
  z: number,
): number {
  if (kind < 0 || kind >= e.structHp.length) return PlaceResult.BadKind;
  if (player < 0 || player >= e.players) return PlaceResult.BadPlayer;
  if (x < 0 || z < 0 || x >= sim.mapX || z >= sim.mapZ) return PlaceResult.OutOfMap;
  const cost = e.structCost[kind] as number;
  if ((e.flux[player] as number) < cost * FLUX_SCALE) return PlaceResult.CannotAfford;
  const i = addStructure(w, kind, player, x, z, e.structHp[kind] as number);
  if (i < 0) return PlaceResult.NoSlot;
  e.flux[player] = (e.flux[player] as number) - cost * FLUX_SCALE;
  resetProduction(e, i);
  return i;
}

/** Places an already finished structure, free of charge (starting bases, tests). */
export function placeFinished(
  w: World,
  e: Economy,
  player: number,
  kind: number,
  x: number,
  z: number,
): number {
  const i = addStructure(w, kind, player, x, z, e.structHp[kind] as number);
  if (i >= 0) {
    w.structures.progress[i] = e.structBuild[kind] as number;
    // Recorded now, not at the next win check: losing it before then must still count.
    if (e.structAnchor[kind] === 1 && player >= 0 && player < MAX_PLAYERS) e.hadAnchor[player] = 1;
    resetProduction(e, i);
  }
  return i;
}

/** Applies damage to a structure. Returns true when it was destroyed (and is now removed). */
export function damageStructure(w: World, i: number, damage: number): boolean {
  const s = w.structures;
  if (s.alive[i] === 0) return false;
  const hp = (s.hp[i] as number) - damage;
  if (hp > 0) {
    s.hp[i] = hp;
    return false;
  }
  s.hp[i] = 0;
  removeStructure(w, i);
  return true;
}

/** Re-derives each Wellspring's owner from the finished capturing structures near it. */
function refreshOwners(w: World, e: Economy): void {
  const wp = w.wellsprings;
  const st = w.structures;
  e.held.fill(0);
  for (let k = 0; k < wp.count; k++) {
    let owner = NO_OWNER;
    let by = -1;
    for (let i = 0; i < st.alive.length && owner === NO_OWNER; i++) {
      if (st.alive[i] === 0 || e.structCaptures[st.kind[i] as number] === 0) continue;
      if (!isComplete(w, e, i)) continue;
      const dx = (st.posX[i] as number) - (wp.posX[k] as number);
      const dz = (st.posZ[i] as number) - (wp.posZ[k] as number);
      if (dx * dx + dz * dz <= CAPTURE_REACH * CAPTURE_REACH) {
        owner = st.owner[i] as number;
        by = i;
      }
    }
    wp.owner[k] = owner;
    e.wsCapturer[k] = by;
    if (owner < MAX_PLAYERS) e.held[owner] = (e.held[owner] as number) + 1;
  }
}

function economySystem(w: World, e: Economy): void {
  const wp = w.wellsprings;
  if (w.tick % OWNER_REFRESH === 0) refreshOwners(w, e);
  for (let k = 0; k < wp.count; k++) {
    const o = wp.owner[k] as number;
    if (o >= e.players) continue;
    const by = e.wsCapturer[k] as number;
    if (by >= 0 && e.structConvoyed[w.structures.kind[by] as number] === 1) {
      // Held by a Depot: the Flux waits there until a Convoy delivers it.
      e.depotStock[by] = (e.depotStock[by] as number) + e.emitPerTick;
    } else {
      e.flux[o] = (e.flux[o] as number) + e.emitPerTick;
    }
  }
  e.cpUsed.fill(0);
  const q = w.squads;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const o = q.owner[id] as number;
    if (o < MAX_PLAYERS) {
      e.cpUsed[o] =
        (e.cpUsed[o] as number) + squadCp(e, q.unitType[id] as number, q.count[id] as number);
    }
  }
}

/** Builder squads in reach advance unfinished structures, one tick of progress each. */
function constructionSystem(w: World, e: Economy): void {
  const st = w.structures;
  const q = w.squads;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0) continue;
    const kind = st.kind[i] as number;
    const need = e.structBuild[kind] as number;
    if ((st.progress[i] as number) >= need) continue;
    const reach = (e.structRadius[kind] as number) + BUILD_REACH;
    let work = 0;
    for (let n = 0; n < w.squadOrderLen; n++) {
      const id = w.squadOrder[n] as number;
      if (q.owner[id] !== st.owner[i] || e.builder[q.unitType[id] as number] === 0) continue;
      const dx = (q.centreX[id] as number) - (st.posX[i] as number);
      const dz = (q.centreZ[id] as number) - (st.posZ[i] as number);
      if (dx * dx + dz * dz <= reach * reach) work++;
    }
    if (work > 0) {
      st.progress[i] = Math.min(need, (st.progress[i] as number) + work);
      const o = st.owner[i] as number;
      if (st.progress[i] === need && e.structAnchor[kind] === 1 && o < MAX_PLAYERS)
        e.hadAnchor[o] = 1;
    }
  }
}

/** Annihilation, faction failure states and Dominion. */
function winSystem(w: World, e: Economy): void {
  if (e.winner !== MatchResult.Undecided) return;
  const st = w.structures;
  const anchorCount = e.anchors;
  anchorCount.fill(0);
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0) continue;
    const o = st.owner[i] as number;
    if (o < MAX_PLAYERS && e.structAnchor[st.kind[i] as number] === 1 && isComplete(w, e, i)) {
      anchorCount[o] = (anchorCount[o] as number) + 1;
    }
  }
  for (let p = 0; p < e.players; p++) {
    if ((anchorCount[p] as number) > 0) e.hadAnchor[p] = 1;
    if (e.defeated[p] === 1) continue;
    const rule = e.defeatRule[p];
    if ((e.hadAnchor[p] === 1 && anchorCount[p] === 0) || (rule !== null && rule!(w, e, p))) {
      e.defeated[p] = 1;
    }
  }

  const total = w.wellsprings.count;
  for (let p = 0; p < e.players; p++) {
    const holds = total > 0 && (e.held[p] as number) * 2 > total && e.defeated[p] === 0;
    e.dominion[p] = holds ? (e.dominion[p] as number) + 1 : 0;
    if ((e.dominion[p] as number) >= DOMINION_TICKS) {
      e.winner = p;
      return;
    }
  }

  let alive = 0;
  let last = -1;
  for (let p = 0; p < e.players; p++) {
    if (e.defeated[p] === 0) {
      alive++;
      last = p;
    }
  }
  if (alive === 0) e.winner = MatchResult.Draw;
  else if (alive === 1 && e.players > 1) e.winner = last;
}

/** Registers the economy systems and joins the economy's state to the sim hash. */
export function registerEconomy(sim: Sim, e: Economy): void {
  registerSystem(sim, 'economy', Phase.Economy, (w) => economySystem(w, e));
  registerSystem(sim, 'construction', Phase.Production, (w) => constructionSystem(w, e));
  registerSystem(sim, 'win-check', Phase.WinCheck, (w) => winSystem(w, e));
  sim.hashers.push((_w, h) => {
    for (let p = 0; p < MAX_PLAYERS; p++) {
      h = mix(h, e.flux[p] as number);
      h = mix(h, e.cpCap[p] as number);
      h = mix(h, e.dominion[p] as number);
      h = mix(h, e.hadAnchor[p] as number);
      h = mix(h, e.supplyOn[p] as number);
      h = mix(h, e.defeated[p] as number);
    }
    for (let k = 0; k < _w.squadOrderLen; k++) {
      const id = _w.squadOrder[k] as number;
      h = mix(mix(h, e.ammo[id] as number), e.supplied[id] as number);
      h = mix(
        mix(h, e.convPhase[id] as number),
        mix(e.convCargo[id] as number, e.convHalt[id] as number),
      );
      h = mix(h, e.convTarget[id] as number);
    }
    for (let i = 0; i < MAX_STRUCTURES; i++) {
      h = mix(mix(h, e.linked[i] as number), e.depotStock[i] as number);
      h = mix(h, e.depotCarrier[i] as number);
      const n = e.queueLen[i] as number;
      h = mix(mix(h, n), e.queueTicks[i] as number);
      for (let k = 0; k < n; k++) h = mix(h, e.queue[i * QUEUE_LEN + k] as number);
      h = mix(mix(mix(h, e.rallySet[i] as number), e.rallyX[i] as number), e.rallyZ[i] as number);
    }
    return mix(h, e.winner);
  });
}
