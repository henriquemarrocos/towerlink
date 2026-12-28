"""Towerlink's web server and small SQLite data layer.

This file is the Python/backend half of Towerlink.  It has three jobs:

1. Serve the browser game (``app/static/index.html`` and its CSS/JavaScript).
2. Provide a small HTTP API that the browser uses to create/load player profiles,
   save a campaign, and read the leaderboard.
3. Store player information in a local SQLite database so it survives a browser
   refresh and a Docker container restart.

A few important design choices for anyone maintaining this project:

* **The browser owns the live game simulation.** Tower movement, tower levels,
  links, AI decisions and the visual display are implemented in ``app/static``.
  This Python file does not calculate who wins a battle.
* **The database owns long-term player progress.** The API receives the current
  progress and a JSON snapshot of the active game, then stores them in SQLite.
* **Names are profile identifiers, not secure accounts.** There is no password,
  login token, or access control. Keep this service on your own computer or a
  trusted private network unless authentication is added.

Beginner's map of the file:

* ``connect_db`` / ``db_session``: open and safely close database connections.
* ``init_db``: create the database table the first time the app starts.
* ``CreatePlayerRequest`` / ``ProgressRequest``: validate data sent by the game.
* ``player_to_dict`` / ``get_player_or_404``: convert and retrieve player data.
* Functions decorated with ``@app.get``, ``@app.post`` or ``@app.put``: API URLs.
* The final ``app.mount`` and ``index`` route: serve the browser files.

You can read ``docs/MAIN_PY_GUIDE.md`` for a plain-English walkthrough.
"""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator


# -----------------------------------------------------------------------------
# 1. Folders, database location, and the FastAPI application
# -----------------------------------------------------------------------------

# BASE_DIR is the folder containing this file (the app/ folder).
BASE_DIR = Path(__file__).resolve().parent

# All browser-facing files live here: HTML, CSS, and JavaScript.
STATIC_DIR = BASE_DIR / "static"

# DATABASE_PATH can be changed without editing Python code. Docker Compose sets
# it to /data/towerlink.sqlite3, where /data is a persistent Docker volume.
# When running locally without Docker, the default is ./data/towerlink.sqlite3.
DB_PATH = Path(os.getenv("DATABASE_PATH", "./data/towerlink.sqlite3"))

# Create the parent folder if needed. This makes a first local run work even
# when the data/ folder does not exist yet.
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

# FastAPI turns the functions decorated with @app.get/@app.post/@app.put below
# into HTTP endpoints. The built-in API documentation is available at /docs.
app = FastAPI(
    title="Towerlink",
    version="0.4.6",
    description=(
        "Local browser game server. Serves the game and stores player progress "
        "in SQLite. The game simulation itself runs in the browser."
    ),
)


# -----------------------------------------------------------------------------
# 2. Small database helpers
# -----------------------------------------------------------------------------


def connect_db() -> sqlite3.Connection:
    """Open and configure one connection to the Towerlink SQLite database.

    SQLite is a database stored in a file, so there is no separate database
    server to install. Each call opens a connection to DB_PATH.

    Settings explained:

    * ``timeout=10`` gives SQLite up to 10 seconds to wait if another operation
      is briefly writing to the database.
    * ``row_factory = sqlite3.Row`` allows rows to be read by column name, such
      as ``row["display_name"]``, instead of remembering column positions.
    * ``journal_mode=WAL`` helps readers and writers work alongside one another.
    * ``foreign_keys=ON`` asks SQLite to enforce any foreign-key rules defined
      by the database schema (the current schema has no foreign-key columns).

    The caller is responsible for closing the returned connection. Most code
    should use ``db_session()`` instead, which handles that automatically.
    """
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    """Provide a database connection and automatically finish the transaction.

    Use this helper around a group of related SQL commands:

    * If the block finishes normally, ``commit()`` saves its changes.
    * If an error occurs, ``rollback()`` cancels partial changes and the error
      is re-raised so FastAPI can report it.
    * ``close()`` always runs, whether the operation succeeds or fails.

    Example::

        with db_session() as conn:
            conn.execute("SELECT * FROM players")

    The ``with`` block is important: it prevents connections being left open.
    """
    conn = connect_db()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def utc_now() -> str:
    """Return the current time as an ISO-formatted UTC timestamp.

    UTC avoids storing different local time zones in the database. The result
    is used for the player's creation and last-update timestamps.
    """
    return datetime.now(timezone.utc).isoformat()


# -----------------------------------------------------------------------------
# 3. Database setup
# -----------------------------------------------------------------------------


def init_db() -> None:
    """Create the player table and leaderboard index if they do not exist.

    This is safe to run every time the application starts. ``IF NOT EXISTS``
    tells SQLite to leave an existing table/index in place, so a normal restart
    does not erase saved players.

    The ``players`` table stores one row per player name:

    * ``username``: normalized, lowercase key used to find the profile.
    * ``display_name``: the name shown in the game.
    * ``current_level`` / ``highest_level``: campaign position and progress.
    * ``best_score`` / ``total_score``: score records.
    * ``wins`` / ``losses``: lifetime results.
    * ``active_game``: JSON text containing the current in-progress board, or
      NULL when there is no saved active game.
    * ``created_at`` / ``updated_at``: UTC timestamps for the profile.

    The index makes sorting players by total score quicker as the table grows.
    """
    with db_session() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS players (
                username TEXT PRIMARY KEY,
                display_name TEXT NOT NULL,
                current_level INTEGER NOT NULL DEFAULT 1,
                highest_level INTEGER NOT NULL DEFAULT 1,
                best_score INTEGER NOT NULL DEFAULT 0,
                total_score INTEGER NOT NULL DEFAULT 0,
                wins INTEGER NOT NULL DEFAULT 0,
                losses INTEGER NOT NULL DEFAULT 0,
                active_game TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_players_score ON players(total_score DESC)"
        )


@app.on_event("startup")
def on_startup() -> None:
    """Prepare the database once, when FastAPI starts accepting requests."""
    init_db()


# -----------------------------------------------------------------------------
# 4. Request models: rules for data accepted from the browser
# -----------------------------------------------------------------------------


class CreatePlayerRequest(BaseModel):
    """The data required when a player enters their name on the welcome screen.

    Pydantic checks incoming JSON before the API function uses it. Keeping this
    validation here means invalid names are rejected consistently.
    """

    name: str = Field(
        min_length=2,
        max_length=18,
        description="Player display name (2–18 characters).",
    )

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        """Trim extra spaces and allow only letters, numbers, spaces, - and _."""
        cleaned = " ".join(value.split())
        if len(cleaned) < 2 or not any(char.isalnum() for char in cleaned):
            raise ValueError("Enter a name with at least two letters or numbers.")
        if any(not (char.isalnum() or char in " -_") for char in cleaned):
            raise ValueError("Names can use letters, numbers, spaces, hyphens and underscores.")
        return cleaned


class ProgressRequest(BaseModel):
    """The progress fields the browser sends when saving a player's game.

    The limits are guardrails against malformed or unexpectedly huge values.
    ``active_game`` is a JSON object containing the board snapshot created by
    the browser. The backend stores that object as JSON text; it does not try
    to interpret the tower rules inside the snapshot.
    """

    current_level: int = Field(ge=1, le=20, description="Campaign level currently being played.")
    highest_level: int = Field(ge=1, le=20, description="Furthest campaign level unlocked.")
    best_score: int = Field(ge=0, le=2_000_000_000, description="Highest score recorded.")
    total_score: int = Field(ge=0, le=2_000_000_000, description="Campaign score total.")
    wins: int = Field(ge=0, le=2_000_000, description="Number of victories.")
    losses: int = Field(ge=0, le=2_000_000, description="Number of defeats.")
    active_game: dict[str, Any] | None = Field(
        default=None,
        description="Saved board state, or null when there is no active game.",
    )


# -----------------------------------------------------------------------------
# 5. Convert database rows into API-friendly player objects
# -----------------------------------------------------------------------------


def player_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    """Convert one SQLite player row into a JSON-ready Python dictionary.

    SQLite stores ``active_game`` as text because the database has no special
    JSON column type. This function converts that text back into a Python
    dictionary before the API sends it to the browser.

    If an older or manually edited database contains invalid JSON, the profile
    itself can still be opened; its active game is treated as empty instead.
    """
    active_game = None
    if row["active_game"]:
        try:
            active_game = json.loads(row["active_game"])
        except json.JSONDecodeError:
            # Do not make the entire player profile inaccessible because one
            # saved-game snapshot is damaged. The browser can start a new game.
            active_game = None
    return {
        "username": row["username"],
        "display_name": row["display_name"],
        "current_level": row["current_level"],
        "highest_level": row["highest_level"],
        "best_score": row["best_score"],
        "total_score": row["total_score"],
        "wins": row["wins"],
        "losses": row["losses"],
        "active_game": active_game,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def get_player_or_404(username: str) -> dict[str, Any]:
    """Find a player by name, or stop the request with HTTP 404 if absent.

    ``casefold()`` makes profile lookup case-insensitive for ordinary names:
    entering ``Nova``, ``NOVA`` or ``nova`` finds the same normalized key.
    The SQL placeholder ``?`` is important: it safely passes the value to SQL
    instead of joining user input into the SQL command string.
    """
    key = username.strip().casefold()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM players WHERE username = ?", (key,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Player profile not found.")
    return player_to_dict(row)


# -----------------------------------------------------------------------------
# 6. HTTP API used by the browser game
# -----------------------------------------------------------------------------
# These URLs can be viewed in a browser-friendly API reference at /docs while
# the game server is running. The frontend calls them from app/static/game.js.
# -----------------------------------------------------------------------------


@app.get("/api/health", summary="Check that the game server is running")
def health() -> dict[str, str]:
    """Return a small status response for local troubleshooting."""
    return {"status": "ok", "database": "sqlite"}


@app.post("/api/players", summary="Create a player profile or load an existing one")
def create_or_load_player(payload: CreatePlayerRequest) -> dict[str, Any]:
    """Create a new profile, or return the existing profile with the same name.

    The browser calls this when the player submits the welcome-screen form.
    ``INSERT OR IGNORE`` means an existing username is not overwritten: the
    player's saved scores and active game are preserved when they return.
    """
    display_name = payload.name
    username = display_name.casefold()
    now = utc_now()
    with db_session() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO players
                (username, display_name, current_level, highest_level, best_score,
                 total_score, wins, losses, active_game, created_at, updated_at)
            VALUES (?, ?, 1, 1, 0, 0, 0, 0, NULL, ?, ?)
            """,
            (username, display_name, now, now),
        )
        row = conn.execute("SELECT * FROM players WHERE username = ?", (username,)).fetchone()
    return {"player": player_to_dict(row), "created": row["created_at"] == now}


@app.get("/api/players/{username}", summary="Read a player's complete profile")
def get_player(username: str) -> dict[str, Any]:
    """Return one player's profile, scores and saved game state."""
    return get_player_or_404(username)


@app.get("/api/players/{username}/progress", summary="Read campaign progress")
def get_progress(username: str) -> dict[str, Any]:
    """Return only the progress fields needed to continue a campaign.

    This is a smaller response than the complete profile route. The game uses
    it when it needs scores, campaign position and the saved active board.
    """
    player = get_player_or_404(username)
    return {
        "username": player["username"],
        "current_level": player["current_level"],
        "highest_level": player["highest_level"],
        "best_score": player["best_score"],
        "total_score": player["total_score"],
        "wins": player["wins"],
        "losses": player["losses"],
        "active_game": player["active_game"],
    }


@app.put("/api/players/{username}/progress", summary="Save campaign progress and the active game")
def save_progress(username: str, payload: ProgressRequest) -> dict[str, Any]:
    """Save the browser's latest campaign values and current board snapshot.

    Important behaviour:

    * The player must already exist; otherwise the API returns HTTP 404.
    * ``active_game`` is serialized as compact JSON text for the SQLite row.
    * A 400 KB limit prevents a single save from becoming unexpectedly large.
    * Lifetime values (scores, wins, losses, highest level) never go backwards.
      This protects a good record if an older browser tab sends a stale save.
    * ``current_level`` and ``active_game`` can move backwards because a player
      is allowed to restart or retry an earlier sector.

    The SQL values are passed separately from the SQL statement. This is the
    safe parameterized-query pattern; do not replace it with string formatting.
    """
    key = username.strip().casefold()
    active_game_json = None
    if payload.active_game is not None:
        active_game_json = json.dumps(payload.active_game, separators=(",", ":"))
        if len(active_game_json.encode("utf-8")) > 400_000:
            raise HTTPException(status_code=413, detail="Saved game state is too large.")

    now = utc_now()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM players WHERE username = ?", (key,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Player profile not found.")

        # Keep lifetime records monotonic (they can increase, never decrease).
        # In contrast, current_level/active_game are intentionally replaceable:
        # the player may restart a sector or load an earlier campaign position.
        best_score = max(row["best_score"], payload.best_score)
        total_score = max(row["total_score"], payload.total_score)
        wins = max(row["wins"], payload.wins)
        losses = max(row["losses"], payload.losses)
        highest_level = max(row["highest_level"], payload.highest_level)
        current_level = min(payload.current_level, max(1, highest_level))
        conn.execute(
            """
            UPDATE players
            SET current_level = ?, highest_level = ?, best_score = ?, total_score = ?,
                wins = ?, losses = ?, active_game = ?, updated_at = ?
            WHERE username = ?
            """,
            (
                current_level,
                highest_level,
                best_score,
                total_score,
                wins,
                losses,
                active_game_json,
                now,
                key,
            ),
        )
        updated = conn.execute("SELECT * FROM players WHERE username = ?", (key,)).fetchone()
    return player_to_dict(updated)


@app.get("/api/leaderboard", summary="Read the top five player scores")
def leaderboard() -> list[dict[str, Any]]:
    """Return up to five players, ordered by their campaign points.

    The welcome screen calls this endpoint before a player enters a name. The
    list is intentionally limited to five rows, but SQLite naturally returns
    fewer than five when fewer player profiles exist.

    ``total_score`` is the points value shown in the table. ``current_level``
    tells visitors which sector the player is currently playing or last saved;
    ``highest_level`` shows the furthest sector they have unlocked. Only public
    ranking fields are returned. Names, scores and levels are safe to display,
    while usernames and private saved-game snapshots are deliberately omitted.
    """
    with db_session() as conn:
        rows = conn.execute(
            "SELECT display_name, current_level, highest_level, total_score, best_score, wins "
            "FROM players "
            "ORDER BY total_score DESC, highest_level DESC, best_score DESC, display_name COLLATE NOCASE ASC "
            "LIMIT 5"
        ).fetchall()
    return [dict(row) for row in rows]


# -----------------------------------------------------------------------------
# 7. Serve the browser game
# -----------------------------------------------------------------------------

# This makes files in app/static available under URLs such as /static/game.js
# and /static/styles.css. The name "static" is used internally by FastAPI.
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", summary="Open the Towerlink game")
def index() -> FileResponse:
    """Send the main HTML page to the player's browser."""
    return FileResponse(STATIC_DIR / "index.html")
