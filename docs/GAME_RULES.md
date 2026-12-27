# Towerlink gameplay rules

This file describes the game rules currently implemented by the code. The pure calculations live in `app/static/game-rules.js`; the live browser simulation applies them in `app/static/game.js`.

## Tower level is tower strength

A tower has one strength value, displayed as its level. There is no separate pool of soldiers that is spent when the tower sends a group.

- The lowest possible level is 1.
- The highest possible level is 60.
- Sending soldiers never subtracts from the source tower's level.
- The compatibility field named `units` mirrors `level`; it does not represent a separate reserve.
- The old XP field is no longer used and remains zero for compatibility with older saves.

## Passive growth

An owned tower with no incoming or outgoing active routes is unconnected. It gains one level each growth interval until it reaches 60.

A tower that has an incoming or outgoing route is connected. It does not passively grow. Friendly soldiers arriving at it increase its level, up to 60.

A connected tower can therefore stay at the same level while sending. It only grows through friendly arrivals.

## Outgoing link limits

| Tower level | Maximum outgoing routes |
|---|---:|
| 1–19 | 1 |
| 20–29 | 2 |
| 30–60 | 3 |

These are outgoing routes, not total routes. A tower may also have incoming routes from other towers.

A route is directional. Connecting A to B means A sends to B; it does not automatically create a route from B back to A. The map edge only says that the two towers are neighbours and may be connected.

**Only one direction can be active between a pair of towers.** For example, if A is currently sending to B and the player then selects B followed by A, the command changes the route to B → A. The old A → B route is removed. Soldiers that were still travelling A → B are cancelled when the direction changes, so the board never shows simultaneous flows in both directions. The newest route command wins. The rival AI follows the same rule, and older saved games are cleaned up when they are loaded.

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

If the tower reaches level 60 and some soldiers would overflow the cap, the overflow becomes relay traffic instead of increasing the level past 60.

## Level-60 relay towers

A level-60 tower:

- stays at level 60 permanently;
- continues to generate one of its own soldiers for each outgoing route on a dispatch beat;
- queues friendly soldiers it receives;
- adds queued friendly soldiers to outgoing flights as extra soldiers;
- spreads queued traffic over eligible routes; and
- avoids sending a packet to a tower that packet has already visited.

Example: if one level-60 tower has one outgoing route, it generates its own soldier and can add one queued incoming soldier to the same flight. The destination receives a group of two. With multiple routes, newly generated soldiers still go to every route, while relay traffic is assigned to an eligible route.

If there is no safe outgoing route for a relay packet, it stays queued until a safe route becomes available.

## Enemy attacks and capture

An enemy flight reduces the target tower's level by the number of soldiers in the flight. If the attack is equal to or larger than the tower's current level, the attacking team captures it. The remaining attack strength becomes the captured tower's new level, with a minimum of 1.

When ownership changes, routes that were sent by the former owner are removed if their source no longer belongs to that team.

## Winning and losing

- Blue wins the sector when every tower belongs to blue.
- Blue loses when no blue towers remain.
- A victory unlocks the next campaign sector (up to the final sector).
- Restarting a sector rebuilds that sector's initial map but keeps the player's profile and campaign score.

## Timing note

The simulation checks for changes approximately every 100 milliseconds. Production and dispatch use their own per-tower timers, so a visible action does not necessarily happen on every 100 ms simulation frame.

## Route appearance

Every active route is drawn as a solid, thick team-coloured line with an arrow. Dashed lines are only possible map connections; they are not active soldier routes. The route highlight and soldier dispatch both read from the same active route list. If an active route exists, its solid line should remain visible while the route is active. The static asset version in `index.html` is increased whenever these visuals change so the browser does not keep using an older cached copy.
