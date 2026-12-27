# Towerlink API reference

The API is provided by FastAPI in `app/main.py`. It is mainly used by the browser game; most players do not need to call it manually.

When the server is running, FastAPI also provides an interactive reference at:

- `http://localhost:8080/docs` when using Docker Compose.
- `http://localhost:8000/docs` when running the Python server directly.

## Endpoints

| Method | URL | What it does |
|---|---|---|
| GET | `/api/health` | Basic server/database status. |
| POST | `/api/players` | Create or load a profile by name. |
| GET | `/api/players/{username}` | Read the complete profile. |
| GET | `/api/players/{username}/progress` | Read campaign progress and active game. |
| PUT | `/api/players/{username}/progress` | Save campaign progress and active game. |
| GET | `/api/leaderboard` | Return up to five players, their current level and campaign points. |

## Examples

### Health check

```bash
curl http://localhost:8080/api/health
```

Example response:

```json
{
  "status": "ok",
  "database": "sqlite"
}
```

### Create or load a profile

```bash
curl -X POST http://localhost:8080/api/players \
  -H "Content-Type: application/json" \
  -d '{"name":"NovaPilot"}'
```

The same name loads the existing profile. Names are case-insensitive profile identifiers; they are not passwords.

### Read the top-five leaderboard

```bash
curl http://localhost:8080/api/leaderboard
```

The response contains up to five public records, ordered by campaign points
(`total_score`, highest first). Each entry includes `display_name`,
`current_level`, `highest_level`, `total_score`, `best_score` and `wins`. The
welcome screen displays the saved current level and campaign points.
If only two players have profiles, the API returns two entries; it does not
create placeholder players. Private usernames and saved game snapshots are
never included in this public list.

## HTTP errors you may encounter

| Status | Meaning |
|---|---|
| 404 | The requested player profile does not exist. |
| 413 | The supplied saved-game snapshot is larger than 400 KB. |
| 422 | The request data failed validation, for example an invalid player name or out-of-range score. |

For more detail about how each endpoint works internally, see [MAIN_PY_GUIDE.md](MAIN_PY_GUIDE.md).
