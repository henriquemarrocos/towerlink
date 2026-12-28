# Towerlink — browser strategy game

**Project version: 0.4.6 (pre-1.0 playable build).** Towerlink is still under active development; this is an early playable version, not a finished 1.0 release.

**Updated build:** later-level starting-strength balancing, capacity-aware rival AI, tower link-capacity badges, immediate level-60 relays, team-aware coloured routes, welcome-screen instructions and a live top-five leaderboard (Towerlink version 0.4.6).

Towerlink is a small, mobile-friendly strategy game that runs in a web browser. The player connects towers, sends soldiers along directional routes, captures neutral and rival towers, and works through a six-sector campaign.

This project is intended to be understandable and maintainable by someone who is not a professional developer. The Python backend (`app/main.py`) contains detailed explanations, and the `docs/` folder includes plain-English guides to the code and rules.

## Start here

**You do not need to edit code to play the game.** The easiest way to run it is with Docker Desktop.

1. Install and open Docker Desktop.
2. Extract the Towerlink ZIP file.
3. Open a terminal/command prompt in the extracted `Towerlink` folder (the folder containing `docker-compose.yml`).
4. Run:

   ```bash
   docker compose up --build -d
   ```

5. Open [http://localhost:8080](http://localhost:8080) in your browser.
6. Enter a player name. Use the same name when you return to load the saved profile.

To stop the game, run this from the same folder:

```bash
docker compose down
```

**Important:** Do not add `-v` to that command unless you intentionally want to erase the saved player database. `docker compose down -v` deletes the Docker volume containing player profiles, scores and saved games.

## Documentation for non-developers

The most useful guides are:

1. [Project guide — where everything lives](docs/PROJECT_GUIDE.md)
2. [Understanding `main.py` — detailed beginner walkthrough](docs/MAIN_PY_GUIDE.md)
3. [Game rules — tower growth, 1/2/3 link badges, connections and immediate level-60 relays](docs/GAME_RULES.md)
4. [API reference — server URLs and examples](docs/API_REFERENCE.md)
5. [Rival AI guide — how the enemy fills its routes](docs/AI_ROUTE_PLANNER.md)

The file `app/main.py` also contains extensive inline comments and Python docstrings. In particular, the comments explain what each group of functions does, what the database columns mean, how saves are handled, and what each API endpoint is for.

## What is in the game

- Responsive browser interface for desktop, tablet and mobile.
- Six campaign sectors. In levels 5 and 6, the combined starting strength of the red towers is balanced to match the combined starting strength of the blue starting towers, then split evenly across the red towers.
- Blue player versus a red AI opponent that scans every red tower and fills all currently available outgoing connections, including the second route at level 20 and third route at level 30.
- Player profiles, scores, wins/losses and saved campaign position.
- Automatic periodic saves of the active board so a player can resume a sector.
- Restart control to reset the current sector without deleting the profile or campaign score.

### Current tower rules

| Rule | Behaviour |
|---|---|
| Tower level | Is also its strength; sending soldiers does not reduce it. |
| Maximum level | 60. Levels cannot exceed this cap. |
| Unconnected owned tower | Gains one level per growth interval until level 60. |
| Connected tower | Does not passively grow; friendly arrivals can increase its level. |
| Outgoing links | 1 below level 20, 2 from level 20, 3 from level 30. |
| Dispatch | One generated soldier per active outgoing route on the same dispatch beat. |
| Route direction | Same-team pairs allow one direction only (newest wins). Enemy pairs allow both teams to send attacks and counterattacks simultaneously. |
| Level-60 tower | Stops growing, creates its own outgoing soldiers and immediately forwards each friendly arrival through safe outgoing routes. Incoming soldiers are never stored; if no safe exit exists, they are discarded. |
| Enemy attack | Reduces the tower's strength or captures it if the attack is strong enough. |

For the complete explanation, including the tower capacity badges, immediate level-60 forwarding, same-team route replacement and enemy counterattacks, see [GAME_RULES.md](docs/GAME_RULES.md).

## Project folder map

```text
Towerlink/
├── app/
│   ├── main.py                 # Python web server, API and SQLite save/load
│   └── static/
│       ├── index.html          # Browser page structure
│       ├── styles.css          # Visual appearance and mobile layout
│       ├── game-rules.js       # Testable tower and dispatch rule functions
│       └── game.js             # Campaign, game loop, AI, interaction and drawing
├── tests/
│   ├── game-rules.test.cjs     # Automated checks for important game rules
│   └── test_leaderboard.py     # Automated checks for the top-five API
├── docs/
│   ├── PROJECT_GUIDE.md        # Beginner-friendly map of the project
│   ├── MAIN_PY_GUIDE.md        # Detailed explanation of app/main.py
│   ├── GAME_RULES.md           # Current gameplay rules
│   ├── AI_ROUTE_PLANNER.md     # How the rival AI fills its link capacity
│   └── API_REFERENCE.md        # API URLs and example calls
├── data/                       # Local database folder when not using Docker
├── Dockerfile                  # Instructions for building the app container
├── docker-compose.yml          # Starts the app and keeps the database volume
└── requirements.txt            # Python packages used by the server
```

## Saving and database location

When running in Docker, the database is stored inside the container at `/data/towerlink.sqlite3`. The `/data` folder is connected to a named Docker volume, so player data survives normal container restarts and rebuilding the application image.

The default volume name in this package is `towerlink-v3_towerlink_data` so an existing v3/v4 installation using the supplied configuration can continue using that volume. If your previous installation used a different volume name, set it in a `.env` file next to `docker-compose.yml`:

```text
TOWERLINK_DATA_VOLUME=your_existing_volume_name
```

When upgrading from an earlier project folder, stop the old stack with `docker compose down` (without `-v`) before starting the new folder. Do not delete the volume if you want to keep your saved players.

## Optional: run without Docker

This is only needed if you want to run the Python server directly. It requires Python 3.12 or newer.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
DATABASE_PATH=./data/towerlink.sqlite3 uvicorn app.main:app --reload
```

Then open [http://localhost:8000](http://localhost:8000).

## Run the gameplay rule tests (optional)

The tests use Node.js and its built-in test runner. From the project folder:

```bash
node --test tests/game-rules.test.cjs
python -m unittest discover -s tests -p "test_*.py"
```

The JavaScript suite contains 34 checks for tower growth, campaign starting balance, link limits, rival-AI route expansion, route direction and immediate level-60 forwarding. The Python suite checks that the welcome-screen leaderboard sorts by points, shows no more than five players, returns fewer when fewer profiles exist, and does not expose private save data.

## Important limitations

- This is a single-player game against a basic AI. It does not include online multiplayer.
- Player names are profile identifiers, not secure accounts. There are no passwords or user permissions. Keep the app on your own computer or a trusted private network unless authentication is added.
- The game is a playable MVP. Testing on different physical phones and further AI/game-balance tuning are still recommended.

## Troubleshooting

**The browser cannot open `localhost:8080`.** Make sure Docker Desktop is running, then run `docker compose ps` in the project folder. The Towerlink service should show as running. You can inspect messages with `docker compose logs -f`.

**The game starts but saved profiles are missing.** You may be using a different Docker volume from the previous installation. Check the `TOWERLINK_DATA_VOLUME` value in `.env`. Do not delete old volumes while trying to find the right one.

**The server reports that port 8080 is already in use.** Another application may already be using that port. Stop the other application, or change the left side of the port mapping in `docker-compose.yml` (for example, change `8080:8000` to `8081:8000`) and then open `http://localhost:8081`.

**You want to inspect the backend API.** With the server running, open [http://localhost:8080/docs](http://localhost:8080/docs). For a plain-English explanation, read [MAIN_PY_GUIDE.md](docs/MAIN_PY_GUIDE.md).
