/**
 * Structure data (docs/03 section 7). Constant, typed and validated by `validateStructureDefs`,
 * so a balance change is a data-only PR. Lengths are fixed point (1/256 m), times are sim ticks
 * (10 per second), costs are whole Flux.
 */

export interface StructureDef {
  /** `faction.name`, unique. */
  id: string;
  faction: string;
  /** Hit points of the finished structure. */
  hp: number;
  /** Flux paid when it is placed. */
  cost: number;
  /** Builder-ticks needed to finish it. */
  buildTicks: number;
  /** Footprint radius, fixed point. Builders must be within it plus {@link BUILD_REACH}. */
  radius: number;
  /** Destroying every finished anchor of a player defeats them (Annihilation). */
  anchor: boolean;
  /** Claims a Wellspring within {@link CAPTURE_REACH} of it once finished. */
  captures: boolean;
  /** Projects supply out to this radius once finished, fixed point. Absent or 0: no supply. */
  supplyRadius?: number;
  /** Flux from Wellsprings it captures waits here until a Convoy delivers it to an anchor. */
  convoyed?: boolean;
  render: { mesh: string };
}

/** How close a builder squad's centre must be to the structure's edge, fixed point (6 m). */
export const BUILD_REACH = 6 * 256;
/** How close a finished capturing structure must be to a Wellspring to own it, fixed point (8 m). */
export const CAPTURE_REACH = 8 * 256;

/** A neutral anchor and a neutral depot for the economy tests. Not any faction's final roster. */
export const TEST_STRUCTURES: readonly StructureDef[] = [
  {
    id: 'test.keep',
    faction: 'test',
    hp: 3000,
    cost: 0,
    buildTicks: 100,
    radius: 5 * 256,
    anchor: true,
    captures: false,
    render: { mesh: 'keep' },
  },
  {
    id: 'test.depot',
    faction: 'test',
    hp: 600,
    cost: 150,
    buildTicks: 50,
    radius: 3 * 256,
    anchor: false,
    captures: true,
    render: { mesh: 'depot' },
  },
];

/** Returns a list of problems with `defs`; empty when they are sound. */
export function validateStructureDefs(defs: readonly StructureDef[]): string[] {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const d of defs) {
    if (seen.has(d.id)) bad.push(`${d.id}: duplicate id`);
    seen.add(d.id);
    if (!d.id.startsWith(`${d.faction}.`)) bad.push(`${d.id}: id must start with its faction`);
    if (!(d.hp >= 1 && d.hp <= 32_767)) bad.push(`${d.id}: hp out of range`);
    if (!(d.cost >= 0 && d.cost <= 1_000_000)) bad.push(`${d.id}: cost out of range`);
    if (!(d.buildTicks >= 1 && d.buildTicks <= 32_767))
      bad.push(`${d.id}: buildTicks out of range`);
    if (!(d.radius >= 256 && d.radius <= 20 * 256)) bad.push(`${d.id}: radius out of range`);
    const sr = d.supplyRadius ?? 0;
    if (!(sr >= 0 && sr <= 100 * 256)) bad.push(`${d.id}: supplyRadius out of range`);
    if (d.render.mesh === '') bad.push(`${d.id}: no mesh`);
  }
  return bad;
}
