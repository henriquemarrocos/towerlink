# Towerlink project guide

This document is for someone who wants to run, understand and maintain Towerlink without being a software developer.

## What runs where?

Towerlink is made from two main parts:

- **Browser side:** the game screen, towers, soldiers, AI and rules run in the web browser using JavaScript.
- **Server side:** a small Python/FastAPI service sends the browser files and stores player records in SQLite.

Docker Compose starts the server in a container and keeps the database in a persistent named volume.

## Project folder map

```text
Towerlink/
│
├── app/
│   ├── main.py                 Python server, API and SQLite save/load
│   ├── __init__.py             Marks app/ as a Python package
│   └── static/
│       ├── index.html          Page layout and button/element structure
│       ├── styles.css         Colours, layout, animation and mobile styling
│       ├── game-rules.js       Testable tower rules and the rival AI route planner
│       └── game.js             Campaign, AI, game loop, controls and rendering
│
├── tests/
│   ├── game-rules.test.cjs     Automated checks for key game rules
│   └── test_leaderboard.py     Checks the welcome-screen top-five list
│
├── docs/
│   ├── MAIN_PY_GUIDE.md        Detailed beginner's guide to main.py
│   ├── GAME_RULES.md           Tower growth, link badges, combat and relay rules
│   ├── AI_ROUTE_PLANNER.md     How the rival AI fills its outgoing routes
│   ├── API_REFERENCE.md        Server URLs and example requests
│   └── PROJECT_GUIDE.md        This overview
│
├── data/                       Database folder for running without Docker
├── Dockerfile                  Instructions to build the game container
├── docker-compose.yml          Port, restart policy and persistent database volume
├── requirements.txt            Python packages needed by the server
└── README.md                   Quick start and common commands
```

## Which file should I edit?

- A tower rule or the enemy AI's connection choices seem wrong: start with `app/static/game-rules.js` and its tests. `planAiConnections()` fills open enemy routes; `game.js` installs those routes into the running match. Read [AI_ROUTE_PLANNER.md](AI_ROUTE_PLANNER.md) for the plain-English explanation. The small number badge is drawn by `game.js` and styled by `styles.css`.
- A rule seems correct but behaves incorrectly in a match: inspect the simulation in `app/static/game.js`, especially `tick()`, `resolveFlight()` and `connectTowers()`.
- The starting strength of campaign levels 5 and 6 seems unbalanced: look at the `balanceRedStartToBlueStrength` setting in `game.js` and the `balanceStartingTeamStrength()` helper in `game-rules.js`. That helper shares the blue starting-strength total evenly across red's initial towers.
- A player profile or save is not working: start with `app/main.py` and `docs/MAIN_PY_GUIDE.md`.
- A button or label is missing: `app/static/index.html` defines the page structure; `game.js` wires up its behaviour. The player instructions and top-five leaderboard are part of the welcome screen.
- The page looks wrong on a phone: start with `app/static/styles.css`.
- The container will not start: check `Dockerfile`, `docker-compose.yml` and the troubleshooting section in `README.md`.

## Important game terms

| Term | Meaning |
|---|---|
| Tower | A point on the map owned by blue, red or nobody (neutral). |
| Level / strength | The same value. Sending soldiers does not reduce it. Maximum is 60. |
| Edge | A possible map connection between two neighbouring towers. |
| Route / link | An active one-way connection from a source tower to a destination tower. Same-team pairs allow one direction (newest command wins); enemy pairs can carry both teams in opposite directions. |
| Flight | A group of soldiers currently travelling along a route. |
| Link-capacity badge | The small 1, 2 or 3 marker showing how many outgoing routes a tower may have. |
| Level-60 relay | A tower that immediately forwards friendly soldiers arriving on the current tick. It never stores them for later. |
| Tick | One small step of the simulation. The browser calls the simulation roughly ten times per second. |
| Dispatch beat | The timed moment when a connected tower sends one newly generated soldier on each of its outgoing routes. |

For exact gameplay behaviour, read [GAME_RULES.md](GAME_RULES.md).

## How a save works

1. The player enters a name.
2. `game.js` asks `main.py` to create or load that profile.
3. The server returns the stored profile and any active game snapshot.
4. The browser rebuilds the board from that snapshot, if one exists.
5. While playing, the browser sends progress to the API periodically and when important events happen.
6. SQLite stores the updated profile and active game in the Docker volume.
7. The welcome screen reads up to five leaderboard entries from the same player table; it refreshes when the app opens and when a player returns to the menu.

The database is not part of the ZIP archive. It lives in Docker's named volume so replacing the application files does not automatically replace player data.

## How to make a safe change

1. Make a copy of the project folder or ZIP before editing.
2. Identify the file responsible for the change using the table above.
3. For a game-rule change, update or add a test in `tests/game-rules.test.cjs`.
4. Run the tests with `node --test tests/game-rules.test.cjs`.
5. Start the game and test it in a browser, including a narrow/mobile window.
6. Keep a backup of the database before changing save formats or database columns.

Avoid changing several unrelated files at once. If something breaks, that makes it much easier to identify which edit caused it.

## Docker data warning

- `docker compose down` stops and removes the app container but keeps the named database volume.
- `docker compose down -v` also deletes the named volume and all player records in it.

Do not use `-v` unless you intentionally want to erase the saved player data.
