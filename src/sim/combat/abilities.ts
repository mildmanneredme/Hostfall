import { CommandType } from '../commands';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { MAX_SQUADS, type World } from '../core/world';
import { HALT_LOCKED } from '../nav/movement';
import { AbilityBit } from '../snapshot';
import { AbilityKind } from './units';
import type { Combat } from './targeting';

/**
 * Unit abilities (docs/02, M7-T7): the `Ability` command uses the ability in slot `arg` of a
 * squad's unit definition.
 *
 * - **Brace** (toggle): the squad cannot move, and takes {@link BRACE_FRONT_PCT} percent of the
 *   damage from its front arc (+50% frontal armour).
 * - **Volley** (once per {@link VOLLEY_RECHARGE} ticks): the squad's next attack within
 *   {@link VOLLEY_WINDOW} ticks deals {@link VOLLEY_DAMAGE_PCT} percent damage and costs the
 *   target an extra {@link VOLLEY_MORALE} tenths of a Morale point.
 * - **Deploy** (toggle, artillery): a packed battery does not deploy and cannot fire; unpacked it
 *   deploys as before. Packing resets the deployment.
 *
 * Routed squads cannot use abilities, and a squad that routes drops Brace and any loaded Volley.
 */

/** Share of frontal damage a braced squad still takes (+50% armour is 1 / 1.5). */
export const BRACE_FRONT_PCT = 67;
export const VOLLEY_DAMAGE_PCT = 150;
/** Extra Morale lost by the target of a volley: 10 points. */
export const VOLLEY_MORALE = 100;
/** A loaded volley is lost if no attack uses it within 10 s. */
export const VOLLEY_WINDOW = 100;
/** Ticks before a squad can load another volley: 30 s. */
export const VOLLEY_RECHARGE = 300;

/** Applies the Ability command to each of `player`'s named squads; true when any changed. */
function useAbility(
  w: World,
  c: Combat,
  player: number,
  squads: ArrayLike<number>,
  base: number,
  n: number,
  slot: number,
): boolean {
  if (slot !== 0 && slot !== 1) return false;
  const q = w.squads;
  let any = false;
  for (let i = 0; i < n; i++) {
    const id = squads[base + i] as number;
    if (id >= MAX_SQUADS || q.alive[id] === 0 || q.owner[id] !== player || c.routed[id] === 1) {
      continue;
    }
    const kind = c.units.ability[(q.unitType[id] as number) * 2 + slot] as number;
    switch (kind) {
      case AbilityKind.Brace:
        c.braced[id] = c.braced[id] === 1 ? 0 : 1;
        any = true;
        break;
      case AbilityKind.Volley:
        if (c.volleyLoaded[id] === 0 && w.tick >= (c.volleyReady[id] as number)) {
          c.volleyLoaded[id] = 1;
          c.volleyUntil[id] = w.tick + VOLLEY_WINDOW;
          c.volleyReady[id] = w.tick + VOLLEY_RECHARGE;
          any = true;
        }
        break;
      case AbilityKind.Deploy:
        c.packed[id] = c.packed[id] === 1 ? 0 : 1;
        c.deployed[id] = 0;
        any = true;
        break;
      default:
        break;
    }
  }
  return any;
}

/**
 * The ability state a squad shows the HUD, as {@link AbilityBit} flags: braced, packed, volley
 * loaded, and volley ready (only for units that have a Volley, and off while recharging).
 */
export function abilityBits(c: Combat, tick: number, id: number, type: number): number {
  let bits = 0;
  if (c.braced[id] === 1) bits |= AbilityBit.Braced;
  if (c.packed[id] === 1) bits |= AbilityBit.Packed;
  if (c.volleyLoaded[id] === 1) bits |= AbilityBit.VolleyLoaded;
  const hasVolley =
    c.units.ability[type * 2] === AbilityKind.Volley ||
    c.units.ability[type * 2 + 1] === AbilityKind.Volley;
  if (hasVolley && tick >= (c.volleyReady[id] as number)) bits |= AbilityBit.VolleyReady;
  return bits;
}

/** Holds braced squads in place and expires unused volleys. Runs before movement. */
function abilitySystem(w: World, c: Combat): void {
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    if (c.routed[id] === 1) {
      c.braced[id] = 0;
      c.volleyLoaded[id] = 0;
      continue;
    }
    if (c.volleyLoaded[id] === 1 && w.tick > (c.volleyUntil[id] as number)) c.volleyLoaded[id] = 0;
    if (c.braced[id] === 1) {
      // A hold that ignores both the front order and the stance (`HALT_LOCKED`), kept up every tick,
      // so a braced squad never moves, even in the Skirmish stance or after a stance change.
      c.mv.haltUntil[id] = w.tick + 2;
      c.mv.haltKind[id] = HALT_LOCKED;
      c.mv.haltX[id] = 0;
      c.mv.haltZ[id] = 0;
    }
  }
}

/**
 * Registers the ability system (in the Orders phase, ahead of movement) and the Ability command,
 * chained onto any command extension already installed.
 */
export function registerAbilities(sim: Sim, c: Combat): void {
  registerSystem(sim, 'abilities', Phase.Orders, (w) => abilitySystem(w, c));
  const prev = sim.queue.extension;
  sim.queue.extension = (w, type, player, squads, base, n, x, z, arg, flags) => {
    if (type === CommandType.Ability) return useAbility(w, c, player, squads, base, n, arg);
    return prev !== null ? prev(w, type, player, squads, base, n, x, z, arg, flags) : false;
  };
}
