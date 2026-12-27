# Towerlink change log

## One-direction-per-pair and route display fix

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

