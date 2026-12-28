# Towerlink gameplay rules

This file describes the rules implemented in the current game. The pure calculations live in `app/static/game-rules.js`; the live browser simulation applies them in `app/static/game.js`.

## Starting-strength balance in campaign levels 5 and 6

The later sectors use a simple starting-strength budget so the red side does not begin with a much larger combined tower level than blue. The game adds together the levels of all blue starting towers, then divides that total as evenly as possible between all red starting towers. Neutral towers are not changed.

- **Level 5 — Overload:** Blue starts with one level-27 Command tower. Red starts with two towers at levels **14 and 13**. Both teams therefore begin with 27 total owned-tower levels.
- **Level 6 — Final Convergence:** Blue starts with one level-30 Command tower. Red starts with three towers at level **10 each**. Both teams therefore begin with 30 total owned-tower levels.

When the total cannot be divided evenly, the remainder is assigned one level at a time to the first red towers in map order. This changes only the initial red tower levels for a new game or a restarted level; neutral tower strengths and existing saved games are not rewritten. The aim is to give both teams a comparable starting strength budget while preserving the different map layouts and neutral objectives.

## Tower level is tower strength

A tower has one strength value, displayed as its level. There is no separate pool of soldiers that is spent when the tower sends a group.

- The lowest possible level is 1.
- The highest possible level is 60.
- Sending soldiers never subtracts from the source tower's level.
- The compatibility field named `units` mirrors `level`; it does not represent a separate reserve.
- The old XP field is no longer used and remains zero for compatibility with older saves.

## The small number on each tower: outgoing-link capacity

Every tower has a small circular number badge near its upper-right edge. The number tells you how many different outgoing connections that tower can have at its current level. The badge appears on blue, red and neutral towers.

| Number in badge | Tower level | Maximum outgoing connections |
|---:|---:|---:|
| **1** | 1–19 | 1 tower |
| **2** | 20–29 | 2 different towers |
| **3** | 30–60 | 3 different towers |

The number is the maximum number of routes the tower can send soldiers through. It is not the number of routes currently in use. The selected-tower information panel shows the number currently used as `used / maximum`.

## Passive growth

An owned tower with no incoming or outgoing active routes is unconnected. It gains one level each growth interval until it reaches 60.

A tower that has an incoming or outgoing route is connected. It does not passively grow. Friendly soldiers arriving at it increase its level, up to 60.

A connected tower can therefore stay at the same level while sending. It only grows through friendly arrivals.

## Outgoing link limits

These are outgoing routes, not total routes. A tower may also have incoming routes from other towers.

A route is directional. Connecting A to B means A sends to B; it does not automatically create a route from B back to A. The map edge only says that the two towers are neighbours and may be connected.

The direction rule depends on who owns the two towers:

- **Same-team pair (blue-to-blue or red-to-red):** only one direction is active. If A sends to B and a new command connects B to A, the new direction replaces the old one. Any soldiers still travelling along the superseded same-team route are cancelled. The newest direction wins.
- **Enemy pair (blue-to-red):** both directions may be active at once. Blue can send A → B while red sends B → A as a counterattack. These routes and their soldiers do not cancel one another because they belong to different teams.

The same rule is applied to the player and rival AI. When an older saved game is loaded, duplicate directions from the same sending team are reduced to that team's newest direction, while a blue attack and red counterattack are preserved together.

## Rival AI uses all unlocked connections

The red commander checks every red tower whenever its expansion timer runs. It does not choose only one tower and stop after making one connection. Instead, it scans all eligible red towers and fills every outgoing connection slot that is currently available:

- A red tower at any level from 1 to 19 can use up to one outgoing route.
- At level 20, the AI looks for and adds a second route if an unused neighbouring target exists.
- At level 30, the AI looks for and adds a second and third route as needed.
- A red tower that already uses all of its outgoing slots is left alone until it gains another slot or the map changes.
- The AI can also use an adjacent friendly red tower as a support/relay destination when there are not enough enemy or neutral targets available.

The AI prefers weaker blue (player) towers first, then weaker neutral towers, and uses friendly red towers as a support option. It checks the map for adjacent towers and skips a pair that already has a red route in either direction, so it never creates a same-team two-way loop. An existing blue route does not block a red counterattack on that enemy pair.

All connections created by the AI use the same route-installation function as player connections. They therefore obey the normal capacity, route-direction, soldier-flight and rendering rules. The AI expansion planner is in `app/static/game-rules.js` as `planAiConnections()` and is covered by automated tests.

## Sending soldiers

Each connected source tower has a dispatch interval based on its level. Higher-level towers dispatch more quickly, with a minimum interval of 520 milliseconds.

When a dispatch beat arrives:

1. Every active outgoing route from that source gets one newly generated soldier.
2. All of the source's routes dispatch together on the same beat.
3. The source tower's level stays unchanged; sending does not consume its strength.

For example, a level-20 tower with two outgoing routes sends one soldier on the top route and one soldier on the bottom route during the same dispatch beat. Its level stays at 20 unless friendly soldiers arrive or enemy soldiers attack it.

## Friendly arrivals

A friendly soldier group arriving at a tower increases the tower's level by the number of arriving soldiers, but never beyond 60.

Example: a level-18 tower receiving a group of 3 becomes level 21.

If an arrival raises a tower from below 60 to level 60 and includes extra soldiers beyond the cap, only those extra soldiers pass through the new level-60 relay. The part needed to reach level 60 becomes the tower's strength.

## Level-60 relay towers — immediate pass-through, no stockpile

A level-60 tower:

- stays at level 60 permanently;
- continues to generate one of its own soldiers for each outgoing route on its normal dispatch beat;
- immediately forwards each friendly group that arrives, using only the soldiers in that arriving group;
- splits an arriving group across safe outgoing routes when it has more than one exit, without creating or duplicating soldiers;
- never saves incoming soldiers in a tower-side queue; and
- does not forward a group back to a tower that appears earlier in that group's visited path.

The tower's own production and relay traffic are separate. Its regular dispatch creates one new soldier per outgoing route on its own timer. Incoming friendly soldiers are forwarded immediately when they arrive; they do not wait for the next production timer. If its own generated soldier and an incoming group leave through the same route during the same simulation tick, the game combines them into one visible flight. That combination lasts only for that tick; it is not a saved stockpile.

**If there is no safe outgoing route, the arriving soldiers stop there and are discarded. They are not stored for later.** If you connect the tower to a new destination afterward, only soldiers arriving after that connection exists can pass through. Old arrivals cannot build up into a giant attack.

### Example: nine towers feeding one level-60 forward base

Suppose nine friendly towers send soldiers toward a level-60 forward base:

- If the forward base has a safe outgoing route when a group arrives, that group is immediately sent onward.
- If it has no safe outgoing route, that arriving group is discarded.
- If you connect the forward base to the rival HQ later, it does not release soldiers received earlier.
- If nine soldiers arrive in one incoming group while the outgoing route is active, exactly nine are forwarded—not 18, 81 or 276.
- If the tower also generates its own soldier on that same route during that exact tick, the visible flight contains ten soldiers.
- If an incoming group is split across two or three safe exits, the numbers across all exits still add up to the original incoming count.

This rule prevents a forward base from accumulating soldiers for a long time and releasing them all in one oversized attack. It also prevents relay loops from multiplying soldiers. A game using save format v4 is migrated when first opened: old relay queues are discarded and an already-saved oversized flight from a level-60 tower is reduced to its single normal generated soldier.

## Enemy attacks and capture

An enemy flight reduces the target tower's level by the number of soldiers in the flight. If the attack is equal to or larger than the tower's current level, the attacking team captures it. The remaining attack strength becomes the captured tower's new level, with a minimum of 1.

When ownership changes, routes that were sent by the former owner are removed if their source no longer belongs to that team.

## Winning and losing

- Blue wins the sector when every tower belongs to blue.
- Blue loses when no blue towers remain.
- A victory unlocks the next campaign sector (up to the final sector).
- Restarting a sector rebuilds that sector's initial map but keeps the player's profile and campaign score.

## Timing note

The simulation checks for changes approximately every 100 milliseconds. Production and dispatch use their own per-tower timers, so a visible action does not necessarily happen on every 100 ms simulation frame. Level-60 relay forwarding is triggered by the arrival itself, not by the tower's normal production timer.

## Route appearance

Every active route is drawn as a solid, thick team-coloured line with an arrow: blue for blue routes and red for red routes. Dashed lines are only possible map connections; they are not active soldier routes. On an enemy pair with traffic in both directions, the two coloured lines and their travelling soldier packets use slightly offset lanes so both directions are visible. The route highlight and soldier dispatch both read from the same active route list. SVG route strokes set their team colour directly and do not depend on the optional glow filter. The static asset version in `index.html` is increased whenever these visuals change so the browser does not keep using an older cached copy.
