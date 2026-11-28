# 02 Factions

Three factions ship at launch. They are built in this order: Halden Compact
(M7), Skein (M10), Kilnborn (M11). A fourth is outlined at the end.

All names, units and mechanics here are original to Hostfall. Numbers are
starting values for the Builder to implement as data; balance tuning happens
in M12.

## How they differ at a glance

| | Halden Compact | Skein | Kilnborn |
| --- | --- | --- | --- |
| Fantasy | A drilled, supplied field army | A living tide that grows over the map | A few kiln-fired constructs that run hot |
| Bodies on field (1v1, War tier) | Many (about 2,000) | Huge (about 5,000) | Few (about 200) |
| Control | Direct orders, formations, facings | Indirect: paint Currents, place Beacons | Direct orders plus active heat management |
| Economy | Stockpile via Depots and Convoys | Territory is the economy (Rootmat) | No stockpile; live power Draw |
| Production | Built at structures, marches from base | Spawns automatically from Heartknots | Assembled at a mobile Foundry |
| Base | Fixed structures, fieldworks | The mat itself, grown not built | One to three walking Foundries |
| Failure state | Morale breaks, squad routs | Wither away from the mat | Overheat, squad quenches |
| Strong at | Holding ground, combined arms, sustained war | Map control, attrition, overwhelming one point | Decisive single fights, mobility, comebacks |
| Weak at | Being raided, fighting unformed or unsupplied | Precision, retreating, burst defence | Being in two places, long fights, losing a Foundry |
| Anchor | Bastion (structure) | Heartknots (structures) | Foundries (mobile units) |
| Actions needed | Medium | Low | Medium-high, few squads |

---

## Halden Compact

**Identity.** A professional army of a mountain republic: shield lines,
massed rifles, field guns, signal banners. Its power comes from formation and
supply. A Compact army that is formed up and in supply beats anything of
equal value head-on. One that is flanked, strung out or cut off collapses.

### Core mechanics

1. **Supply.** Depots and the Bastion project a supply radius. Depots must be
   linked to the Bastion by a chain of overlapping supply radii or by a road.
   Squads in supply reinforce lost soldiers automatically (costs Flux),
   recover Morale, and fight at full rate of fire. Out of supply, squads have
   a 90 second ammunition reserve, then fire at half rate and cannot
   reinforce.
2. **Convoys.** Flux captured at a Depot is carried to the Bastion by Convoy
   units that drive the supply route automatically. Flux only counts when
   delivered. Convoys are visible, slow and killable. Cutting a route starves
   the Compact without ever fighting its army.
3. **Formation doctrine.** Squads pick a formation: *Line* (full firepower
   forward, weak flanks), *Column* (fast movement, poor fighting), *Square*
   (no flanks or rear, half firepower, cannot move). Adjacent Compact squads
   in Line whose flanks touch form a *battle line*: each covers the other's
   flank arc and both gain +15% Morale resistance.
4. **Morale.** Each squad has Morale 0 to 100. It falls from casualties, from
   rear and flank attacks (double), from nearby friendly routs, and from
   being out of supply. At 0 the squad routs. A routed squad that reaches
   supply and is not attacked for 10 seconds rallies at 40 Morale.
5. **Fieldworks.** Sappers build trenches (cover anywhere), stakes (slow and
   damage melee chargers) and Depots.

### Roster

| Unit | Squad size | Role | Damage / Armour | Notes |
| --- | --- | --- | --- | --- |
| Wardens | 20 | Shield infantry, front line | Crush / Plated | *Brace*: immobile, +50% frontal armour |
| Fusiliers | 24 | Ranged line infantry | Pierce / Light | *Volley*: burst that deals bonus Morale and state damage |
| Outriders | 12 | Fast mounted flankers | Crush / Light | Bonus charge damage into flank or rear; convoy hunters |
| Sappers | 8 | Engineers | Pierce / Light | Build fieldworks and Depots, clear obstacles |
| Field Battery | 4 guns | Artillery | Crush shells / Light | Must deploy; minimum range; friendly fire |
| Bulwark | 2 | Armoured siege walkers | Crush / Massive | Slow; breaks structures and lines |
| Ensign | 1 (attached) | Officer | none | Attaches to a squad; Morale aura; lets the squad rally in place |
| Convoy | 3 wagons | Logistics | none / Light | Automatic; not directly orderable except "halt" |

**Structures.** Bastion (Anchor, produces Sappers and Convoys), Muster Yard
(infantry), Stables (Outriders), Gun Foundry (Battery, Bulwark), Depot,
Watchtower (vision, light defence), Signal Mast (extends supply radius).

**How it wins.** Take ground steadily, protect the routes, bring combined
arms to a prepared fight.

**How it loses.** Convoys raided, line flanked or split, drawn into fights
beyond supply.

---

## Skein

**Identity.** A single weaving organism that spreads a living mat across the
map and pours small creatures out of it. The Skein player is a gardener and a
hydrologist, not a general: they shape where the tide flows.

### Core mechanics

1. **Rootmat.** A ground cover that spreads outward from Heartknots and from
   Weaver broods. Mat area is stored on the navigation grid. A Wellspring
   under mat feeds Biomass into the mat. The Biomass cap is proportional to
   mat area, so territory is both income and bank. Enemies can burn mat back
   by killing the Weavers and Heartknots that sustain it; unsupported mat
   recedes.
2. **Automatic spawning.** Heartknots spawn broods continuously while
   Biomass is available, with no build queue. The player sets each
   Heartknot's *brood mix* (three sliders: Threadlings, Spitters, Weavers)
   and nothing else.
3. **Currents.** The player does not order ordinary broods. They paint
   *Currents*: paths on the ground that broods flow along from spawn to the
   Current's end. A Current ends in a *Beacon* with a mode: *Gather* (pool
   here), *Assault* (attack-move onward to a target), *Guard* (patrol
   radius). Up to 8 Currents exist at once. Broods join the nearest Current
   whose start is on their mat. Painting is one drag gesture, which makes the
   Skein the natural phone faction.
4. **Merge and Unravel.** Broods gathered at a Beacon can be merged into
   larger forms for Biomass: 4 Threadling broods become a Knot; 2 Knots and
   2 Spitter broods become a Loom. Merged forms are directly orderable like
   any other faction's squads. Unravel reverses a merge at a loss.
5. **Wither.** Broods off the mat gain Wither over time; at the limit they
   lose soldiers every second. Broods on mat regenerate. The Skein therefore
   attacks in pulses along mat it has grown toward the enemy, or accepts that
   an assault wave is disposable.
6. **No retreat, no morale.** Ordinary broods never rout and cannot be
   recalled once past a Beacon in Assault mode.

### Roster

| Unit | Squad size | Role | Damage / Armour | Notes |
| --- | --- | --- | --- | --- |
| Threadlings | 48 | Tiny melee swarm | Crush / Light | Cheap, fast, surrounds; current-driven |
| Spitters | 30 | Short-range ranged | Burn / Light | Current-driven; strong against Plated lines in numbers |
| Weavers | 10 | Mat spreaders, healers | none / Light | Current-driven; lay Rootmat where they stand; priority target |
| Burrowers | 16 | Ambushers | Crush / Light | Travel under mat unseen; surface at a Beacon; directly orderable |
| Knot | 3 | Merged brute | Crush / Plated | Directly orderable; breaks lines; from 4 Threadling broods |
| Loom | 1 | Merged colossus | Crush shells / Massive | Directly orderable; spawns Threadlings as it takes damage |
| Driftspore | 20 | Floating harassers | Burn / Light | Ignore terrain; slow; directly orderable; convoy and artillery hunters |

**Structures (grown, not built).** Heartknot (Anchor and spawner; a new one
can be grown on any mat-covered Wellspring), Thornbed (static defence grown on
mat), Deepwell (raises Biomass cap).

**How it wins.** Covers the map, wins by Dominion or by drowning one point
after another in bodies it can afford to lose.

**How it loses.** Weavers sniped so the mat stalls, artillery and area damage
against packed Currents, a fast strike on a Heartknot that the tide cannot
turn around to defend.

---

## Kilnborn

**Identity.** Ceramic and brass constructs with furnace hearts, built by a
walking Foundry. Very few, very strong, and governed by heat. The Kilnborn
player has perhaps ten squads and plays each one actively.

### Core mechanics

1. **Draw.** A Foundry deployed on a Wellspring generates *Draw*, a live
   power capacity. Every active construct consumes Draw. There is no
   stockpile: if capacity falls below consumption (a Foundry packs up or
   dies), constructs go *dim*, lowest priority first, at half speed and half
   damage. Strength is what you can power right now.
2. **Mobile Foundries.** The Foundry is the Anchor, the factory and the
   harvester. It walks, slowly. It takes 12 seconds to deploy or pack and is
   vulnerable while doing so. A Kilnborn player has 1 at start and at most 3.
   Relocating the whole base is a normal, expected play.
3. **Heat.** Every squad has Heat 0 to 100. Attacking and abilities raise it;
   idling lowers it. Heat tiers:
   - 0 to 39 *Cold*: baseline.
   - 40 to 79 *Fired*: +30% damage, +15% speed.
   - 80 to 99 *Brittle*: +60% damage, but takes +40% damage.
   - 100 *Quench*: squad shuts down for 6 seconds, then restarts at 30.
   Every unit has **Vent**: dump all Heat instantly as a Burn area attack
   around the squad scaled by Heat dumped, then 4 seconds of Cold with no
   attacks. Riding the Fired band and venting at the right moment is the
   faction's skill.
4. **Cores.** A destroyed construct leaves a Core on the ground for 60
   seconds. A Glazier or Foundry that reaches it recovers it; rebuilding from
   a Core costs half the time and no extra Draw allocation. Holding the field
   after a fight matters more to the Kilnborn than to anyone.
5. **Assembly.** Constructs are assembled at a deployed Foundry one at a
   time. Assembly costs time only; the limit is Draw.

### Roster

| Unit | Squad size | Role | Damage / Armour | Notes |
| --- | --- | --- | --- | --- |
| Cinders | 6 | Scout drones | Burn / Light | Fast, cheap Draw; spot for Arbalests |
| Kilnguard | 4 | Heavy melee | Crush / Massive | *Slam*: knockback cone, big Heat cost |
| Arbalests | 3 | Long-range lancers | Pierce / Plated | Outrange all but artillery; Heat rises fast |
| Glaziers | 2 | Support | none / Plated | Repair, recover Cores, *Glaze*: temporary shield that also cools |
| Crucible | 1 | Siege engine | Burn shells / Massive | Lobbed molten area attack; must brace |
| Emberwake | 3 | Fast strikers | Burn / Plated | Leave a burning trail; convoy and Weaver hunters |
| Foundry | 1 | Mobile base, Anchor | Crush / Massive | Deploys on Wellspring for Draw; assembles constructs |

**How it wins.** Picks one decisive fight at a time, wins it completely,
recovers Cores, relocates before the enemy can trade elsewhere.

**How it loses.** Stretched across two fronts, swarmed until every squad is
Brittle or quenched, a Foundry caught while packing.

---

## Matchup intent

These are design intents for the balance pass, not guarantees.

- **Compact vs Skein.** Line and artillery grind the tide if supply holds;
  the Skein wins by spreading mat around the line and sending Burrowers and
  Driftspores at Convoys and Batteries.
- **Compact vs Kilnborn.** Kilnborn cannot break a braced, supplied line
  head-on without overheating; they win by cutting routes with Emberwake and
  hitting the line's end. Compact wins by forcing long fights and using
  massed Volley to push Heat-stressed squads into Brittle.
- **Skein vs Kilnborn.** Bodies force Heat up; Vent clears bodies. The Skein
  wins by attacking in waves timed to post-Vent cooldown and by taking the
  Wellsprings the Kilnborn cannot cover. Kilnborn win by killing Weavers and
  striking Heartknots faster than Currents can be redrawn.

## Post-launch outline: the Vagrant Courts

Not in scope for the first release; recorded so the architecture leaves room.

A nomad faction with no structures and no territory. Its economy is
*Plunder*: Flux is gained only by killing, by razing enemy economy, and by
briefly "tapping" a Wellspring that then goes dry for a while. Its squads
gain *Fervour* while moving and fighting and lose it while idle; the whole
army is strongest on the turn after a successful raid. Its Anchor is a
caravan that must keep moving.

Architectural requirement this implies: faction economy, production and
failure-state must each be a pluggable sim system, never hard-coded into the
shared core. See [03-technical-architecture.md](03-technical-architecture.md)
section 6.
