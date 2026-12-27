# Towerlink change log

## Welcome-screen instructions and top-five leaderboard (v4.4.0)

- Added brief first-screen instructions explaining tower growth, connecting towers, link capacity, counterattacks and the sector victory condition.
- Added a responsive welcome-screen leaderboard showing up to five player names, their currently saved campaign level and total campaign points.
- The leaderboard loads from the existing SQLite player database when the welcome screen opens and refreshes when returning to the menu.
- The API ranks by `total_score` (descending), then highest unlocked level and best score to break ties.
- Databases with fewer than five profiles return only the profiles that exist; an empty database shows a friendly first-player message.
- The public leaderboard does not expose usernames or saved game snapshots.
- Added Python tests for empty, short and full leaderboards, score sorting and public-field privacy.
- Updated static asset cache version to `4.4.0`.

## Link-capacity badges and immediate level-60 forwarding (v4.3.0)

- Added a small 1/2/3 badge to every tower (blue, red and neutral). It shows the maximum outgoing connection capacity unlocked by the tower's current level.
- Added a legend explaining that the badge number means maximum outgoing links.
- Removed the persistent level-60 relay queue. A level-60 tower now forwards only the friendly group arriving in the current event/tick.
- If a level-60 tower has multiple safe exits, it spreads the incoming soldiers across those routes without creating or duplicating soldiers. The total forwarded count equals the incoming count.
- If there is no safe outgoing route, the incoming soldiers are discarded rather than stored for a future connection.
- Kept the tower's normal production separate: it continues to generate one soldier per outgoing route on its own dispatch timer. If a normal soldier and relayed soldiers leave on the same route in the same simulation tick, they appear as one combined flight; the combination is not carried into a later tick.
- Added save version 5. On loading a v4 save, old level-60 relay backlog flights are reduced to the one normal generated soldier, and old stored relay queues are discarded.
- Added regression tests for no accumulation, immediate forwarding, conservation of soldier counts, three-route distribution, same-tick own-plus-relay merging, legacy-save cleanup and the visible capacity badge.
- Updated static asset cache version to `4.3.0`.

## Team-aware routes and route colour fix (v4.2.0)

- Same-team tower pairs still allow only one active direction; the latest same-team command replaces the previous direction.
- Enemy pairs can now carry blue attacks and red counterattacks at the same time.
- Reversing a same-team route only cancels flights from that same team, never the opponent's flights.
- Saved-game normalization preserves both opposing-team routes while removing duplicate same-team directions.
- Blue and red SVG route strokes now set their colours directly, use explicit team-colour CSS rules and no longer rely on the optional SVG glow filter.
- When an enemy pair has traffic in both directions, the solid coloured routes are offset slightly so both colours and arrowheads remain visible.
- Added regression tests for same-team exclusivity, enemy counterflows, flight cancellation by team and explicit SVG route colours.
- Updated static asset cache version to `4.2.0`.

## Previous v4.1.0 behaviour (superseded by v4.2.0)

- Enforced one active route per unordered pair of towers. Creating B → A replaces A → B.
- Cancelled soldiers that were still travelling along a direction that has just been replaced, so both directions cannot visibly flow at once.
- Applied the same exclusive-route rule to the rival AI.
- Cleaned up older saved games that contain both A → B and B → A; the latest saved command is retained.
- Made active route lines thicker, solid and clearly separated from the dashed possible-connection lines.
- Added a dark route outline to improve contrast over the map grid and background edges.
- Increased CSS and JavaScript asset version strings so browsers fetch the corrected files instead of reusing cached v4.0.0 assets.
- Added regression tests for route replacement and cancellation of reverse-direction flights.

## Documentation refresh for Towerlink v4

This package retains the extensive beginner-friendly documentation created for the v4 project.

- `app/main.py` includes module, section, function and endpoint explanations.
- `docs/MAIN_PY_GUIDE.md`, `docs/PROJECT_GUIDE.md`, `docs/GAME_RULES.md` and `docs/API_REFERENCE.md` explain the project in plain English.
- The README includes installation, data-preservation and troubleshooting instructions.

