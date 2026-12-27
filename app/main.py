from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = Path(os.getenv("DATABASE_PATH", "./data/towerlink.sqlite3"))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Towerlink", version="1.0.0")


def connect_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def db_session():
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
    return datetime.now(timezone.utc).isoformat()


def init_db() -> None:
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
    init_db()


class CreatePlayerRequest(BaseModel):
    name: str = Field(min_length=2, max_length=18)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2 or not any(char.isalnum() for char in cleaned):
            raise ValueError("Enter a name with at least two letters or numbers.")
        if any(not (char.isalnum() or char in " -_") for char in cleaned):
            raise ValueError("Names can use letters, numbers, spaces, hyphens and underscores.")
        return cleaned


class ProgressRequest(BaseModel):
    current_level: int = Field(ge=1, le=20)
    highest_level: int = Field(ge=1, le=20)
    best_score: int = Field(ge=0, le=2_000_000_000)
    total_score: int = Field(ge=0, le=2_000_000_000)
    wins: int = Field(ge=0, le=2_000_000)
    losses: int = Field(ge=0, le=2_000_000)
    active_game: dict[str, Any] | None = None


def player_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    active_game = None
    if row["active_game"]:
        try:
            active_game = json.loads(row["active_game"])
        except json.JSONDecodeError:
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
    key = username.strip().casefold()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM players WHERE username = ?", (key,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Player profile not found.")
    return player_to_dict(row)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "database": "sqlite"}


@app.post("/api/players")
def create_or_load_player(payload: CreatePlayerRequest) -> dict[str, Any]:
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


@app.get("/api/players/{username}")
def get_player(username: str) -> dict[str, Any]:
    return get_player_or_404(username)


@app.get("/api/players/{username}/progress")
def get_progress(username: str) -> dict[str, Any]:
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


@app.put("/api/players/{username}/progress")
def save_progress(username: str, payload: ProgressRequest) -> dict[str, Any]:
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

        # Scores and lifetime results are monotonic; current_level and active_game
        # are allowed to move backwards when a player retries a level.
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


@app.get("/api/leaderboard")
def leaderboard() -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT display_name, total_score, best_score, wins FROM players "
            "ORDER BY total_score DESC, best_score DESC LIMIT 10"
        ).fetchall()
    return [dict(row) for row in rows]


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")
