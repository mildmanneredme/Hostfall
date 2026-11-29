import {
  CMD_QUEUE,
  CommandType,
  frontageFlags,
  MAX_COMMAND_SQUADS,
  type Command,
} from '../sim/commands';
import type { Selection } from './selection';
import { MAX_TRACKED_ORDERS, OrderKind, type OrderKindId, type OrderTracker } from './orderTracker';
import type { HitKind, Intent, Point } from './types';

/**
 * Order control (M4-T4): turns order intents into sim commands for the selected squads.
 * Squads are the unit of control: every command names squads, never soldiers. Commands leave
 * without a tick; the worker stamps them on receipt (INPUT_DELAY_TICKS ahead), so a command is
 * never late however far the snapshots lag behind the sim.
 */

/** A command as the main thread builds it; the worker adds the tick. */
export type OrderCommand = Omit<Command, 'tick'>;

export interface OrderContext {
  readonly selection: Selection;
  readonly tracker: OrderTracker;
  /** Screen point to ground metres. */
  toWorld(p: Point, out: { x: number; z: number }): void;
  hit(p: Point): HitKind;
  localPlayer(): number;
  /** Map size in metres, to keep targets on the map. */
  mapSize(): number;
  send(command: OrderCommand): void;
}

export interface OrderControl {
  handle(intent: Intent): void;
}

const Q8 = 256;
/** A face-drag shorter than this (metres) keeps the formation's natural width. */
const MIN_FRONTAGE_M = 2;
/** Most waypoints a painted path sends. */
export const MAX_PATH_WAYPOINTS = MAX_TRACKED_ORDERS;

/** Brads (65,536 per turn, 0 faces -z, clockwise from above) of the direction (dx, dz). */
export function bradsOf(dx: number, dz: number): number {
  const turns = Math.atan2(dx, -dz) / (2 * Math.PI);
  return Math.round(turns * 65536) & 0xffff;
}

export function createOrderControl(ctx: OrderContext): OrderControl {
  const tmp = { x: 0, z: 0 };
  const tmp2 = { x: 0, z: 0 };

  function clampM(v: number): number {
    const max = ctx.mapSize();
    return v < 0 ? 0 : v > max ? max : v;
  }

  function selected(): number[] {
    const ids: number[] = [];
    for (let i = 0; i < ctx.selection.size; i++) ids.push(ctx.selection.at(i));
    return ids;
  }

  /** Sends one command per MAX_COMMAND_SQUADS squads, so a big selection is never refused. */
  function send(
    ids: readonly number[],
    type: number,
    x: number,
    z: number,
    arg: number,
    flags: number,
  ): void {
    for (let i = 0; i < ids.length; i += MAX_COMMAND_SQUADS) {
      ctx.send({
        playerId: ctx.localPlayer(),
        type,
        squadIds: ids.slice(i, i + MAX_COMMAND_SQUADS),
        x: Math.round(x * Q8),
        z: Math.round(z * Q8),
        arg,
        flags,
      });
    }
  }

  function go(
    type: number,
    kind: OrderKindId,
    x: number,
    z: number,
    arg: number,
    queued: boolean,
    extraFlags = 0,
  ): void {
    const ids = selected();
    if (ids.length === 0) return;
    const cx = clampM(x);
    const cz = clampM(z);
    send(ids, type, cx, cz, arg, (queued ? CMD_QUEUE : 0) | extraFlags);
    ctx.tracker.record(ids, kind, cx, cz, queued);
  }

  return {
    handle(intent) {
      switch (intent.type) {
        case 'contextCommand': {
          ctx.toWorld(intent.point, tmp);
          // Smart order: an enemy under the point is attacked, anything else is a move.
          if (ctx.hit(intent.point) === 'enemy') {
            go(CommandType.AttackMove, OrderKind.AttackMove, tmp.x, tmp.z, 0xffff, intent.queued);
          } else {
            go(CommandType.Move, OrderKind.Move, tmp.x, tmp.z, 0xffff, intent.queued);
          }
          break;
        }
        case 'attackMove':
          ctx.toWorld(intent.point, tmp);
          go(CommandType.AttackMove, OrderKind.AttackMove, tmp.x, tmp.z, 0xffff, intent.queued);
          break;
        case 'faceDrag': {
          ctx.toWorld(intent.from, tmp);
          ctx.toWorld(intent.to, tmp2);
          const dx = tmp2.x - tmp.x;
          const dz = tmp2.z - tmp.z;
          const length = Math.hypot(dx, dz);
          if (length < 1e-3) {
            go(CommandType.Move, OrderKind.Move, tmp.x, tmp.z, 0xffff, intent.queued);
            break;
          }
          // Docs/05: move to the start of the drag and form up facing along it, as wide as it is long.
          go(
            CommandType.Face,
            OrderKind.Face,
            tmp.x,
            tmp.z,
            bradsOf(dx, dz),
            intent.queued,
            length < MIN_FRONTAGE_M ? 0 : frontageFlags(length),
          );
          break;
        }
        case 'paintPath': {
          const pts = intent.points;
          if (pts.length === 0) break;
          const n = Math.min(pts.length, MAX_PATH_WAYPOINTS);
          // Evenly spaced waypoints along the stroke, always ending on its last point.
          for (let k = 0; k < n; k++) {
            const idx = n === 1 ? pts.length - 1 : Math.round((k * (pts.length - 1)) / (n - 1));
            ctx.toWorld(pts[idx] as Point, tmp);
            go(CommandType.Move, OrderKind.Move, tmp.x, tmp.z, 0xffff, intent.queued || k > 0);
          }
          break;
        }
        case 'stance': {
          const ids = selected();
          if (ids.length > 0) send(ids, CommandType.Stance, 0, 0, intent.id, 0);
          break;
        }
        case 'formation': {
          const ids = selected();
          if (ids.length > 0) send(ids, CommandType.Formation, 0, 0, intent.id, 0);
          break;
        }
        case 'train':
          structureCommand(CommandType.Train, intent.structure, 0, 0, intent.unitType);
          break;
        case 'cancelTrain':
          structureCommand(CommandType.CancelTrain, intent.structure, 0, 0, 0);
          break;
        case 'rally':
          ctx.toWorld(intent.point, tmp);
          structureCommand(CommandType.Rally, intent.structure, clampM(tmp.x), clampM(tmp.z), 0);
          break;
        case 'halt': {
          const ids = selected();
          if (ids.length > 0) send(ids, CommandType.Halt, 0, 0, 0, 0);
          break;
        }
        case 'ability': {
          // `id` is the ability slot (0 or 1) of each selected squad's unit; the sim looks up what
          // that slot does for the squad's own type, so a mixed selection works.
          const ids = selected();
          if (ids.length > 0) send(ids, CommandType.Ability, 0, 0, intent.id, 0);
          break;
        }
        default:
          break;
      }
    },
  };

  /** Train, CancelTrain and Rally name one structure (in `squadIds`), not a squad selection. */
  function structureCommand(type: number, structure: number, x: number, z: number, arg: number) {
    send([structure], type, x, z, arg, 0);
  }
}

/** The Hold order (the H hotkey and the Hold button in T5): stand and fight where you are. */
export function holdSelected(
  ctx: Pick<OrderContext, 'selection' | 'tracker' | 'localPlayer' | 'send'>,
): void {
  const ids: number[] = [];
  for (let i = 0; i < ctx.selection.size; i++) ids.push(ctx.selection.at(i));
  for (let i = 0; i < ids.length; i += MAX_COMMAND_SQUADS) {
    ctx.send({
      playerId: ctx.localPlayer(),
      type: CommandType.Hold,
      squadIds: ids.slice(i, i + MAX_COMMAND_SQUADS),
      x: 0,
      z: 0,
      arg: 0xffff,
      flags: 0,
    });
  }
  if (ids.length > 0) ctx.tracker.stop(ids);
}
