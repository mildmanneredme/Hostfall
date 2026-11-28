# 01 Game design

## 1. Pillars

Every design and engineering decision is judged against these five. When two
conflict, the earlier one wins.

1. **Squads, not soldiers.** The squad is the smallest selectable, orderable
   thing. Soldiers exist to make battles look and feel enormous. No mechanic
   may require selecting or ordering an individual soldier.
2. **Epic scale that runs everywhere.** A full battle is thousands of soldiers
   on screen. If a feature cannot hold the frame-rate budgets in
   [04-performance.md](04-performance.md), the feature changes, not the budget.
3. **Asymmetry in the rules, not just the stats.** Each faction has its own
   economy, its own way of producing units, its own way of being controlled
   and its own way of failing. Two factions never share a core mechanic with
   different numbers.
4. **Classic readable top-down play.** Fixed camera angle, flat readable
   battlefield, clear silhouettes and team colour. Modern 3D lighting and
   models, but the board reads like a 2D RTS.
5. **One game on every screen.** Phone, foldable and desktop players get the
   same game with the same rules. Controls differ; capability does not. Low
   required actions-per-minute is a design goal, not a compromise.

## 2. Match structure

- **Modes at launch:** Skirmish against AI (1v1, and 2v2 with AI allies), a
  tutorial per faction, and a benchmark/sandbox mode. Online multiplayer is a
  post-launch milestone (M13) that the architecture supports from day one.
- **Length:** 10 to 20 minutes. Tuned by the Dominion win condition below.
- **Map sizes:** Small 384 m square (1v1, phone friendly), Medium 512 m,
  Large 768 m. One world unit is one metre.
- **Win conditions:**
  - *Annihilation*: destroy every enemy Anchor (each faction's core
    structure or unit; see factions doc).
  - *Dominion*: hold more than half of the map's Wellsprings continuously
    for 120 seconds. A visible countdown starts and the opponent is warned.
- **Army size:** set per match by a *scale tier*, chosen from the weakest
  device in the match. See section 7.

## 3. The map

- **Terrain** is a heightmap with three passability classes: open, rough
  (slow, infantry only) and impassable (cliffs, water). The simulation is 2D;
  height affects only range, vision and rendering.
- **Wellsprings** are the only map resource: fixed points that emit *Flux*.
  Each faction exploits a Wellspring in a completely different way
  (see section 6 and the factions doc). A 1v1 map has 9 to 13 Wellsprings.
- **Cover zones** (woods, ruins) reduce incoming ranged damage by 40% for
  squads whose centre is inside, and block line of sight for vision.
- **High ground** gives ranged squads +20% range and +2 cells of vision
  against lower targets.
- **Choke points and open plains** are both required on every map so that
  formation play, swarm play and elite play each have favourable ground.
- **Fog of war:** three states (unexplored, explored, visible), computed on a
  coarse grid from squad vision radii.

## 4. Squads

A squad is a group of 1 to 60 soldiers of one unit type that moves, fights
and takes orders as one.

| Property | Meaning |
| --- | --- |
| Unit type | Defines soldier stats, weapon, armour, size, model |
| Strength | Living soldiers / full size. Damage output scales with it |
| Formation | Slot layout the soldiers hold (line, column, wedge, blob, ring) |
| Facing | Direction the formation points. Attacks into the rear arc hit harder |
| Stance | Aggressive (chase), Hold (fight in place), Skirmish (kite), Passive |
| State resource | The faction's failure-state meter: Morale, Wither or Heat |
| Veterancy | 0 to 3 ranks earned by damage dealt; small stat bonuses |

Rules:

- Orders go to squads. Soldiers find their own formation slot and their own
  target inside the squad's target.
- A squad is destroyed when its last soldier dies. Most squads can be
  reinforced back to full strength by faction-specific means, which keeps
  veterancy. This makes preserving squads matter.
- Squad hit targets on screen are the squad's *banner* (a floating badge above
  the formation) and the formation's footprint. The banner is always at least
  44 CSS px so it is tappable.
- Squads of the same type can be given a shared order as a *group*. Groups
  move in a formation of formations (squads keep relative offsets).

### Orders available to every faction

Move, Attack-move, Attack target, Hold position, Retreat (run to nearest
friendly Anchor ignoring enemies), Face direction (drag to set facing and
frontage), Set stance, Use ability (0 to 2 abilities per unit type), Queue
(shift-click or the queue toggle on touch).

## 5. Combat model

Combat is resolved **squad against squad**, with soldiers as the visible
result. This is what makes ten thousand soldiers affordable.

1. **Targeting.** Each squad picks a target squad every few ticks: nearest
   threat within acquisition range, weighted by stance and by counter value.
2. **Engagement.** Ranged squads fire when the target is within range. Melee
   squads close until formations touch. Soldiers pair off with individual
   soldiers in the target squad for animation and positioning only.
3. **Damage.** Every tick a squad attacks, it produces
   `soldiersInContact x weaponDamage x modifiers / cooldown`. The total is
   distributed across soldiers in the target squad, front first. Soldiers have
   individual hit points so deaths are visible and gradual.
4. **Modifiers.** Multiplicative, in this order: damage type versus armour
   class, rear or flank arc, cover, high ground, veterancy, faction state
   (morale, wither, heat).
5. **Projectiles are visual.** Bullets, bolts and spit are pooled effects
   launched to match the damage already computed. The only simulated
   projectiles are *shells*: artillery and siege attacks that land after a
   delay on a ground position and damage everything in a radius, friend and
   foe alike.

### Damage and armour

|  | Light | Plated | Massive |
| --- | --- | --- | --- |
| **Pierce** (rifles, bolts, spit) | 100% | 50% | 25% |
| **Crush** (melee, shells) | 75% | 100% | 75% |
| **Burn** (heat, acid) | 125% | 75% | 100% |

### Arcs

A squad has a front arc of 180 degrees, two flank arcs and a rear arc of 90
degrees. Damage from the flank is +25%, from the rear +50%. Rear attacks also
deal double state-resource damage (morale loss and so on). Squads in ring or
blob formation have no rear.

### Failure states

Every faction has a different answer to "what happens when a fight goes
wrong". This is a deliberate asymmetry pillar.

| Faction | Meter | What happens at the limit |
| --- | --- | --- |
| Halden Compact | Morale | Squad *routs*: uncontrollable, runs for supply, rallies later |
| Skein | Wither | Brood away from Rootmat loses soldiers over time until gone |
| Kilnborn | Heat | Squad *quenches*: shuts down in place for several seconds |

## 6. Economy

There is one map resource, **Flux**, emitted by Wellsprings at a fixed rate
per Wellspring. Factions differ in how they capture it, whether they can bank
it, and what it becomes.

| | Halden Compact | Skein | Kilnborn |
| --- | --- | --- | --- |
| Capture | Build a Depot on it | Grow Rootmat over it | Park a Foundry on it |
| Transport | Convoys along supply roads to the Bastion | None; value is in the mat itself | None |
| Banked? | Yes, stockpile | Partly; Biomass pools in the mat, capped by mat area | No; *Draw* is a live capacity |
| Spent on | Squads, structures, reinforcement | Automatic spawning, merges, mat growth | Keeping constructs powered, rebuilding from Cores |
| Raid target | Convoys and roads | The mat edge and Weavers | The Foundry while packed or deploying |

Because economies are this different, balance is done on **outcome curves**
(army value fielded over time, measured by the sim in headless matches), not
on matching costs.

## 7. Scale tiers

The total number of living soldiers in a match is capped by tier. The tier is
picked automatically from a start-up benchmark and can be lowered by the
player. In future multiplayer, the match uses the lowest tier among players.

| Tier | Total soldiers in match | Intended devices |
| --- | --- | --- |
| Skirmish | 2,500 | Low-end and older phones |
| Battle | 5,000 | Mid-range phones, tablets, foldables |
| War | 10,000 | Desktop and laptop, high-end tablets |

Each player's share is the tier total divided by the number of players. The
cap is expressed to the player as **Command Points**; each unit type costs
Command Points roughly equal to its soldier count times a weight. Faction
balance means a Skein player fields about 2.5 times the bodies of a Compact
player, and a Kilnborn player about one tenth, at equal Command Points. The
hard soldier cap is enforced by the sim regardless.

## 8. Pacing targets

| Minute | Expected state |
| --- | --- |
| 0 to 2 | Each side claims 2 to 3 Wellsprings; first contact by scouts |
| 2 to 6 | First real fights over contested Wellsprings; 10 to 25 squads each |
| 6 to 12 | Full armies; flanking, raids on economy, faction power spikes |
| 12 to 20 | One side reaches Dominion or breaks the other's Anchor |

## 9. AI opponent

- Runs inside the simulation and issues the same commands a player can, so it
  cannot cheat by construction and works in replays.
- Three difficulty levels, differing in reaction delay, scouting quality and
  economy efficiency, never in hidden bonuses on Normal. Hard may receive a
  disclosed 15% Flux bonus.
- One strategic layer shared by all factions (where to expand, when to
  attack, what to defend) and one faction module each that knows how that
  faction turns intent into commands.

## 10. Non-goals for the first release

- Naval and air layers (flying units are treated as ground units that ignore
  terrain passability).
- A campaign or story mode.
- Destructible terrain, physics-driven ragdolls.
- User-generated maps and a map editor (maps are data files; an editor can
  come later).
- A fourth faction. The Vagrant Courts are outlined in the factions doc so
  that nothing in the architecture precludes them.
