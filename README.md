# Towerlink

A small, mobile-friendly browser strategy game inspired by the tower-linking and territory-capture mechanics described in the project brief. It is an original implementation with its own name, UI and campaign maps.

## What is included

- **Browser game:** responsive layout for desktop, tablet and mobile browsers.
- **Tower linking:** select a blue tower, then tap one of its highlighted, connected neighbours to establish an automatic unit route. A tower can maintain 1 outgoing link before level 20, 2 from level 20, and 3 from level 30. Select a blue route line to disconnect it.
- **Capture and upgrade:** units travel along routes. Reduce a neutral or rival tower's garrison to zero to capture it. Owned towers produce units automatically and gain a level for every 10 generated or friendly reinforcing units. Levels improve production speed and garrison capacity; upgrades stop at level 60.
- **Level-60 relay towers:** a level-60 tower forwards friendly units that arrive at it through an unused outgoing route instead of storing them. Forwarded units are load-balanced across available links and avoid revisiting towers, so cyclic networks do not trap soldiers in endless loops. The tower's own garrison continues to send units normally.
- **Opponent AI:** rival towers expand along connected edges and attack the player's network.
- **Six-level campaign:** each sector introduces a larger network and stronger opposition.
- **Player profiles:** enter a name to create a profile, or enter the same name to load it again.
- **Persistent progress:** the SQLite database stores scores, wins, losses, unlocked level and an in-progress game state. The active board, units, routes and travelling units are saved periodically so a player can resume the same sector.
- **Local deployment:** Docker Compose runs the game and stores the database in a named Docker volume.

## Run with Docker Compose

1. Install Docker Desktop (or Docker Engine with the Compose plugin).
2. Open a terminal in this folder.
3. Start the game:

   ```bash
   docker compose up --build -d
   ```

4. Open [http://localhost:8080](http://localhost:8080) in a browser.
5. Enter a player name. Use the same name next time to load that profile.

To stop the game:

```bash
docker compose down
```

Your SQLite database remains in the `towerlink_data` Docker volume. To remove the game and **all saved player data**, run:

```bash
docker compose down -v
```

## Run without Docker (optional)

Requires Python 3.12 or newer.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .venv\\Scripts\\Activate.ps1
pip install -r requirements.txt
DATABASE_PATH=./data/towerlink.sqlite3 uvicorn app.main:app --reload
```

Then open [http://localhost:8000](http://localhost:8000).

## How to play

1. Tap/click a blue tower to select it. Its valid neighbouring towers glow.
2. Tap/click a glowing neighbour to create an outgoing link. You can keep adding links up to the tower's current limit.
3. Your tower sends units automatically along each active link. A tower has 1 outgoing link before level 20, 2 from level 20, and 3 from level 30.
4. Reduce a neutral or red tower's units to zero to capture it.
5. Capture every tower in the sector to win and unlock the next one.
6. Every 10 generated or friendly received units adds a level. Levels stop at 60; level-60 towers relay incoming friendly units to another connected tower while their own soldiers continue to dispatch.
7. Use the **Restart** control to reset the current sector. Your player profile and campaign score are kept.

A blue link can be disconnected by clicking/tapping the link line. To create a link in a different direction, deselect the current tower by tapping it again, then select another blue tower.

## Data and profile notes

- The database file is `/data/towerlink.sqlite3` inside the container. Compose persists `/data` in the `towerlink_data` named volume.
- Player names are profile identifiers, not passwords. This is intended for a locally hosted game or trusted small group; it does not implement accounts, authentication or online matchmaking.
- The API is served by the same FastAPI process as the game: `/api/health`, `POST /api/players`, `GET /api/players/{name}`, `GET/PUT /api/players/{name}/progress` and `GET /api/leaderboard`.

## Project structure

```text
towerlink/
├── app/
│   ├── main.py              # FastAPI API and SQLite persistence
│   └── static/
│       ├── index.html       # Game UI
│       ├── styles.css       # Responsive visual design
│       └── game.js          # Campaign, tower simulation and client logic
├── data/                    # Local-run database folder (Docker uses a named volume)
├── Dockerfile
├── docker-compose.yml
└── requirements.txt
```

## Known MVP limitations

- Single-player campaign against a basic AI; there is no online multiplayer or real-time networking.
- Profiles are name-based and have no password protection.
- The game is a playable MVP rather than a finished commercial release. The tower-selection flow has been tested with mobile touch events in a browser emulator; testing on physical devices and further balance tuning are still recommended.
