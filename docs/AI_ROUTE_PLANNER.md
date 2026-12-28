# How the rival AI uses tower connections

This guide explains the red opponent's connection behaviour in everyday language.

## What changed in this version?

The rival commander no longer makes just one connection and then ignores the other available slots. Each time its expansion timer runs, it checks **every red tower**, including newly captured low-level towers, and tries to fill every outgoing connection slot that tower has earned.

| Red tower level | Maximum outgoing routes | What the AI checks for |
|---|---:|---|
| 1–19 | 1 | One available neighbouring tower |
| 20–29 | 2 | Up to two different neighbouring towers |
| 30–60 | 3 | Up to three different neighbouring towers |

For example, a level-30 red tower with one route already active has two empty slots. On the next AI planning turn, it looks for two more valid neighbouring towers and connects to them when they are available.

## Which tower does the AI connect to?

The AI considers neighbouring towers that are directly connected by a possible map edge. It prefers targets in this order:

1. **Blue towers:** the player's towers. Weaker blue towers are preferred because they are easier to attack.
2. **Neutral towers:** capturing these expands the red side's territory. Weaker neutral towers are preferred.
3. **Other red towers:** these can receive friendly soldiers and act as support or relay destinations when there are not enough enemy or neutral neighbours to fill the available slots.

The AI does not invent connections across the map. A target must be a neighbour shown by a possible map edge. Even a newly captured level-1 red tower can use its one available route; it does not have to wait until level 5.

## How it avoids illegal or duplicate routes

- The AI counts only active outgoing red routes when checking a red tower's link capacity.
- It never plans more routes than the tower's level allows.
- If a pair of towers already has a red route in either direction, the AI does not create a second red route in the opposite direction. This preserves the one-way rule for same-team towers.
- If a blue route already exists between enemy towers, the red AI may still create its red counterattack. The two enemy directions are allowed to operate together.
- If no neighbouring target is available, the tower keeps its unused slot. The AI checks again on its next expansion turn.

## When does the AI check?

The AI has a regular expansion timer of roughly two seconds. When that timer fires, it scans all red towers in one planning pass. A tower that has just reached level 20 or level 30 will therefore be checked on the next AI turn, rather than waiting for the player to do anything.

## Where is this implemented?

- `app/static/game-rules.js` contains `planAiConnections()`, the helper that finds the missing routes. It is kept separate so automated tests can check its decisions.
- `app/static/game.js` contains `makeAiMove()`, which passes the live map into the helper and installs every route it returns.
- `tests/game-rules.test.cjs` includes tests for level-20 expansion, level-30 expansion, scanning multiple red towers, friendly support links, counterattacks and connection limits.

You do not need to edit these files to play the game. This guide is here to explain the opponent's behaviour and help with future maintenance.
