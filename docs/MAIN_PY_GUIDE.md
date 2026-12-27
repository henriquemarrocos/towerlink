# `app/main.py` — beginner-friendly walkthrough

This guide explains the Python file that runs Towerlink's local web server. You do **not** need to understand every line to run the game. This is here so that you, or someone helping you later, can see what the backend does and where to make safe changes.

## The job of `main.py`

`main.py` is the small server behind the browser game. It:

1. Sends the game page and its static files to your browser.
2. Creates or finds a player profile by name.
3. Saves and loads player scores, campaign progress and the active board.
4. Returns up to five players for the welcome-screen leaderboard.

**It does not run the battle.** The tower simulation, AI, connections, travelling soldiers, animations and game rules are in the JavaScript files under `app/static/`.

A simple picture of the data flow:

```text
Your browser
   |
   | 1. Opens the game page
   v
FastAPI in app/main.py  --------->  app/static/index.html, styles.css, game.js
   |
   | 2. Player/profile and save requests
   v
SQLite database file  <----------  Player name, scores, campaign level,
                                   active game snapshot
```

## Read the file in this order

### 1. Imports and settings

At the top, Python imports the tools it needs:

- `json` converts a saved game between Python data and JSON text.
- `os` reads environment settings supplied by Docker or your computer.
- `sqlite3` reads and writes the local database file.
- `datetime` creates save timestamps.
- `Path` builds file and folder paths.
- `FastAPI`, `HTTPException` and response classes create the web server and its URLs.
- `BaseModel`, `Field` and `field_validator` validate information received from the browser.

`DB_PATH` is the database location. Docker sets it to `/data/towerlink.sqlite3`. The `/data` folder is connected to a Docker volume, which is why data can survive when the container stops. When you run without Docker, the default is `./data/towerlink.sqlite3`.

### 2. Database helpers

| Function | What it does |
|---|---|
| `connect_db()` | Opens one connection to the SQLite file and applies SQLite settings. |
| `db_session()` | Wraps database work in a safe transaction. It commits on success, rolls back on an error, and always closes the connection. |
| `utc_now()` | Creates a timestamp in UTC so saved times use one consistent time zone. |

Most database code uses `with db_session() as conn:`. This is intentional. It prevents a connection from being forgotten and makes sure partial database changes are cancelled if a command fails.

### 3. Database setup

`init_db()` creates the `players` table and the score index if they do not already exist. The SQL uses `CREATE TABLE IF NOT EXISTS`, so restarting the game does not recreate or erase an existing table.

The `players` table contains:

| Column | Meaning |
|---|---|
| `username` | Lowercase profile key. It is the primary key, so two profiles cannot use the same name with different capitalization. |
| `display_name` | Name displayed in the game. |
| `current_level` | Campaign sector the player is currently playing. |
| `highest_level` | Furthest campaign sector unlocked. |
| `best_score` | Best score recorded. |
| `total_score` | Saved campaign score. |
| `wins`, `losses` | Lifetime match results. |
| `active_game` | The in-progress game board saved as JSON text. |
| `created_at`, `updated_at` | UTC timestamps. |

`on_startup()` calls `init_db()` automatically when FastAPI starts. You do not need to run a separate database setup command.

### 4. Request models (input checks)

FastAPI receives JSON from the browser. The two Pydantic classes describe which data is allowed:

- `CreatePlayerRequest` validates a player name. It must contain 2–18 characters and can use letters, numbers, spaces, hyphens and underscores.
- `ProgressRequest` validates the scores, campaign level, wins/losses and optional active-game snapshot before a save is accepted.

These classes are guardrails. They help reject malformed requests before they reach the database.

### 5. Player conversion and lookup

- `player_to_dict()` converts a database row into a normal Python dictionary that FastAPI can send as JSON. It also parses the saved `active_game` text back into an object.
- `get_player_or_404()` finds the profile using a case-insensitive name. If no profile exists, it returns HTTP 404 (not found).

SQL uses `?` placeholders with values supplied separately. Keep this pattern. Do not build SQL commands by joining player names or other user input into the SQL string.

### 6. The API URLs

These endpoints are called by `app/static/game.js`. You can also view an interactive API reference while the game is running by opening `http://localhost:8080/docs`.

| Method | URL | Purpose |
|---|---|---|
| `GET` | `/api/health` | Check whether the server responds. |
| `POST` | `/api/players` | Create a new profile or load the profile with the entered name. |
| `GET` | `/api/players/{username}` | Read the complete profile. |
| `GET` | `/api/players/{username}/progress` | Read campaign progress and saved active game. |
| `PUT` | `/api/players/{username}/progress` | Save scores, campaign position and active game. |
| `GET` | `/api/leaderboard` | Read up to five players, their current level and campaign points. |

#### Example: create or load a player

The browser sends:

```json
{
  "name": "NovaPilot"
}
```

The server returns the player profile. If that name already exists, it returns the existing profile and does not replace saved progress.

#### Example: save progress

A simplified save looks like this:

```json
{
  "current_level": 2,
  "highest_level": 3,
  "best_score": 450,
  "total_score": 450,
  "wins": 1,
  "losses": 0,
  "active_game": {
    "level": 2,
    "nodes": [],
    "routes": [],
    "flights": []
  }
}
```

The empty arrays above are only placeholders for this example. The real browser sends the complete board data needed to resume the match.

`active_game` is stored as compact JSON text. The backend does not interpret the tower positions or run any combat rules; it simply stores and returns the snapshot.

### 7. Important save behaviour

Inside `save_progress()`:

- A save is rejected if the player profile does not exist.
- A saved-game snapshot larger than 400 KB is rejected with HTTP 413.
- Best score, total score, wins, losses and highest unlocked level can increase, but cannot be reduced by an older save arriving late.
- Current level and active game can change backwards because restarting or retrying a sector is allowed.

This distinction protects lifetime achievements while still allowing the player to restart their current level.

### 8. Serving the game

At the bottom of the file:

- `app.mount("/static", ...)` makes files such as `game.js` and `styles.css` available to the browser.
- `index()` sends `index.html` when someone opens the root address `/`.

## Safe places to make changes

| What you want to change | File to look at |
|---|---|
| Player name length or allowed characters | `CreatePlayerRequest` in `app/main.py` |
| Which profile values are saved | `ProgressRequest`, `save_progress()` and the `players` table in `app/main.py` |
| Tower level, links, growth or combat rules | `app/static/game-rules.js` |
| Campaign maps, AI, simulation timing or interactions | `app/static/game.js` |
| Text, buttons, screen structure and element IDs | `app/static/index.html` |
| Colours, spacing and mobile appearance | `app/static/styles.css` |
| Automated rule checks | `tests/game-rules.test.cjs` |
| Container setup and database volume | `Dockerfile` and `docker-compose.yml` |

## Important security note

A player name is only a profile label. There are no passwords or user permissions in this MVP. Anyone who can reach the server can request or update a profile by name. Use it locally or on a private, trusted network. Do not expose it directly to the public internet without adding proper authentication and other security protections.

## Welcome-screen leaderboard

`GET /api/leaderboard` returns up to five players ordered by campaign points. Each public entry includes the display name, current level, highest unlocked level and score. The API returns fewer than five entries when fewer profiles exist and never returns private saved-game data. The browser displays the currently saved level (`current_level`) and points (`total_score`).
