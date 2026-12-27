"""Focused tests for the public top-five leaderboard API.

Run from the project root with:
    python -m unittest discover -s tests -p "test_*.py"

The tests use a temporary SQLite file, so they never touch real player saves.
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from app import main


class LeaderboardTests(unittest.TestCase):
    """Verify that the welcome-screen ranking is safe, sorted and limited."""

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_db_path = main.DB_PATH
        main.DB_PATH = Path(self.temp_dir.name) / "leaderboard-test.sqlite3"
        main.init_db()

    def tearDown(self) -> None:
        main.DB_PATH = self.original_db_path
        self.temp_dir.cleanup()

    def add_player(
        self,
        name: str,
        points: int,
        current_level: int,
        highest_level: int,
    ) -> None:
        """Insert one test profile using the same columns as a real player."""
        with main.db_session() as conn:
            conn.execute(
                """
                INSERT INTO players (
                    username, display_name, current_level, highest_level,
                    best_score, total_score, wins, losses, active_game,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?)
                """,
                (
                    name.casefold(), name, current_level, highest_level,
                    points, points, main.utc_now(), main.utc_now(),
                ),
            )

    def test_empty_database_returns_empty_list(self) -> None:
        """A brand-new game should show its friendly no-players message."""
        self.assertEqual(main.leaderboard(), [])

    def test_fewer_than_five_players_returns_every_available_player(self) -> None:
        """The API must not invent blank rows to fill the table."""
        self.add_player("Nova", 120, 3, 4)
        self.add_player("Orion", 75, 2, 2)

        results = main.leaderboard()

        self.assertEqual(len(results), 2)
        self.assertEqual([row["display_name"] for row in results], ["Nova", "Orion"])
        self.assertEqual(results[0]["current_level"], 3)
        self.assertEqual(results[0]["highest_level"], 4)
        self.assertEqual(results[0]["total_score"], 120)

    def test_leaderboard_is_sorted_by_points_and_returns_at_most_five(self) -> None:
        """Only the five highest point totals should be returned."""
        for index, points in enumerate([10, 500, 40, 300, 200, 100, 5], start=1):
            self.add_player(f"Player{index}", points, index, index + 1)

        results = main.leaderboard()

        self.assertEqual(len(results), 5)
        self.assertEqual(
            [row["total_score"] for row in results],
            [500, 300, 200, 100, 40],
        )
        self.assertTrue(all("current_level" in row for row in results))
        self.assertTrue(all("highest_level" in row for row in results))
        self.assertTrue(all("active_game" not in row for row in results))
        self.assertTrue(all("username" not in row for row in results))


if __name__ == "__main__":
    unittest.main()
