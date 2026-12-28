/**
 * Towerlink browser game: screen, controls, campaign and live simulation.
 *
 * This file runs in the player's browser. The companion game-rules.js file
 * contains small, deterministic rule functions; this file calls those rules
 * while managing the board, animations, AI, saving and user interaction.
 *
 * Main flow:
 * 1. init() wires the page controls and shows the welcome screen.
 * 2. enterGame() asks the Python API for a player profile and restores a save.
 * 3. startLoops() starts the simulation clock and periodic auto-save.
 * 4. tick() updates tower growth, outgoing routes, travelling flights and AI.
 * 5. render() redraws the SVG board and the information panels.
 *
 * Important state fields:
 * - state.nodes: towers (each tower's level is also its strength).
 * - state.edges: map connections where links are allowed to be created.
 * - state.routes: active one-way links that send soldiers automatically.
 * - state.flights: soldier groups currently travelling between towers.
 * - Level-60 arrivals are forwarded immediately; they are never stored on a tower.
 *
 * The game is intentionally local/single-player. The Python API saves profiles;
 * it does not simulate the battle. For a plain-English tour, see docs/PROJECT_GUIDE.md.
 */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const API = "/api";
  const Rules = window.TowerlinkRules;
  if (!Rules) throw new Error("Towerlink game rules did not load.");
  const TEAM = { BLUE: "blue", RED: "red", NEUTRAL: "neutral" };
  // -------------------------------------------------------------------------
  // Campaign map data
  // Each node is [id, x, y, startingTeam, startingLevel, displayName].
  // Each edge is [nodeIdA, nodeIdB]. Edges define possible links; a player
  // creates an active, one-way route from one endpoint to the other in play.
  // -------------------------------------------------------------------------
  const LEVELS = [
    {
      title: "First Contact", subtitle: "Capture the relay chain and take the rival headquarters.",
      nodes: [
        [0, 130, 310, "blue", 18, "Nexus"],
        [1, 340, 170, "neutral", 8, "Astra"],
        [2, 340, 450, "neutral", 8, "Vega"],
        [3, 575, 310, "neutral", 11, "Core"],
        [4, 835, 310, "red", 17, "Rival HQ"],
      ], edges: [[0,1],[0,2],[1,3],[2,3],[3,4]],
    },
    {
      title: "Split Front", subtitle: "Two routes lead east. Build a network before the rival expands.",
      nodes: [
        [0, 105, 310, "blue", 21, "Outpost"],
        [1, 290, 145, "neutral", 8, "North Gate"],
        [2, 290, 310, "neutral", 9, "Crossroads"],
        [3, 290, 475, "neutral", 8, "South Gate"],
        [4, 535, 200, "neutral", 12, "Beacon"],
        [5, 535, 420, "neutral", 12, "Foundry"],
        [6, 855, 310, "red", 19, "Rival HQ"],
      ], edges: [[0,1],[0,2],[0,3],[1,4],[2,4],[2,5],[3,5],[4,6],[5,6]],
    },
    {
      title: "The Long Bridge", subtitle: "A wider sector means more links to manage and defend.",
      nodes: [
        [0, 95, 310, "blue", 23, "Citadel"],
        [1, 280, 145, "neutral", 8, "North One"],
        [2, 280, 310, "neutral", 10, "Central One"],
        [3, 280, 475, "neutral", 8, "South One"],
        [4, 505, 145, "neutral", 11, "North Two"],
        [5, 505, 475, "neutral", 12, "South Two"],
        [6, 720, 310, "neutral", 14, "Midpoint"],
        [7, 900, 310, "red", 22, "Rival HQ"],
      ], edges: [[0,1],[0,2],[0,3],[1,4],[2,4],[2,5],[3,5],[4,6],[5,6],[6,7]],
    },
    {
      title: "Enemy Territory", subtitle: "The rival has a forward base. Capture it before it closes in.",
      nodes: [
        [0, 100, 310, "blue", 25, "Command"],
        [1, 285, 150, "neutral", 9, "North Relay"],
        [2, 285, 310, "neutral", 10, "West Relay"],
        [3, 285, 470, "neutral", 9, "South Relay"],
        [4, 505, 150, "red", 15, "Redoubt"],
        [5, 505, 310, "neutral", 13, "Junction"],
        [6, 505, 470, "neutral", 12, "Depot"],
        [7, 745, 230, "neutral", 14, "East Gate"],
        [8, 875, 420, "red", 20, "Rival HQ"],
      ], edges: [[0,1],[0,2],[0,3],[1,4],[1,5],[2,5],[3,5],[3,6],[4,7],[5,7],[5,6],[6,8],[7,8]],
    },
    {
      title: "Overload", subtitle: "Several routes are open. Expand efficiently and keep your hubs supplied.",
      // Balance the combined starting strength of the red towers to the blue
      // Command tower, then split it evenly between the red starting towers.
      balanceRedStartToBlueStrength: true,
      nodes: [
        [0, 85, 310, "blue", 27, "Command"],
        [1, 260, 125, "neutral", 10, "North Gate"],
        [2, 260, 310, "neutral", 11, "West Hub"],
        [3, 260, 495, "neutral", 10, "South Gate"],
        [4, 470, 125, "neutral", 13, "North Hub"],
        [5, 470, 310, "neutral", 12, "Central Hub"],
        [6, 470, 495, "neutral", 13, "South Hub"],
        [7, 690, 185, "red", 14, "Forward Base"],
        [8, 690, 435, "neutral", 14, "East Hub"],
        [9, 890, 310, "red", 13, "Rival HQ"],
      ], edges: [[0,1],[0,2],[0,3],[1,4],[2,4],[2,5],[2,6],[3,6],[4,7],[4,5],[5,7],[5,8],[6,8],[7,9],[8,9]],
    },
    {
      title: "Final Convergence", subtitle: "The last sector is heavily defended. Take every tower to finish the campaign.",
      // The three red starting towers share the same total starting strength
      // as blue's Command tower, distributed evenly (10 each at this setup).
      balanceRedStartToBlueStrength: true,
      nodes: [
        [0, 75, 310, "blue", 30, "Command"],
        [1, 235, 145, "neutral", 11, "North Gate"],
        [2, 235, 310, "neutral", 12, "West Hub"],
        [3, 235, 475, "neutral", 11, "South Gate"],
        [4, 430, 105, "neutral", 13, "North Relay"],
        [5, 430, 265, "red", 10, "Redoubt"],
        [6, 430, 455, "neutral", 14, "South Relay"],
        [7, 625, 160, "neutral", 14, "Upper Hub"],
        [8, 625, 360, "neutral", 15, "Lower Hub"],
        [9, 805, 260, "red", 10, "Fortress"],
        [10, 930, 465, "red", 10, "Rival HQ"],
      ], edges: [[0,1],[0,2],[0,3],[1,4],[1,5],[2,5],[2,6],[3,6],[4,7],[5,7],[5,8],[6,8],[7,9],[8,9],[8,10],[9,10]],
    },
  ];

  // -------------------------------------------------------------------------
  // Live browser state
  // These values are kept in memory while a match is running. serializeState()
  // converts the parts that need to survive a refresh into a save object.
  // -------------------------------------------------------------------------
  let player = null;
  let profile = null;
  let state = null;
  let paused = false;
  let gameEnded = false;
  let selectedNodeId = null;
  let inspectedNodeId = null;
  let tickHandle = null;
  let saveHandle = null;
  let saveInFlight = false;
  let dirty = false;
  let toastHandle = null;
  let audioEnabled = false;
  let audioContext = null;
  let lastFrame = 0;
  let simulationTickCounter = 0;

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function fmt(value) { return Math.max(0, Math.floor(value || 0)).toLocaleString(); }
  function levelConfig(level) { return LEVELS[clamp(level, 1, LEVELS.length) - 1]; }
  const MAX_TOWER_LEVEL = Rules.MAX_TOWER_LEVEL;
  /**
   * Enforce the single-strength-value rule on a tower object.
   *
   * ``level`` is the authoritative value. ``units`` is mirrored only to keep
   * older save fields and existing display code compatible. Sending soldiers
   * never subtracts from either field. ``xp`` is retained as zero for legacy
   * compatibility; the current game no longer uses experience points.
   */
  function normalizeTowerLevel(tower) {
    // Level is the tower's strength. Keep the legacy `units` field mirrored
    // so older saves and the existing HUD remain compatible.
    const level = Rules.normalizeLevel(tower.level ?? tower.units);
    tower.level = level;
    tower.units = level;
    tower.xp = 0;
    return level;
  }
  /** Change a tower's strength/level without allowing a value above 60. */
  function setTowerLevel(tower, level, team = tower.team) {
    const oldLevel = normalizeTowerLevel(tower);
    const nextLevel = Rules.normalizeLevel(level);
    tower.level = nextLevel;
    tower.units = nextLevel;
    tower.xp = 0;
    if (nextLevel > oldLevel && team === TEAM.BLUE) {
      showToast(`${tower.name} upgraded to level ${nextLevel}.`);
    }
    return nextLevel;
  }
  /**
   * Calculate the tower's growth/dispatch interval in milliseconds.
   * Higher-level towers act more quickly, down to a minimum 520 ms interval.
   */
  function productionMs(tower) { const level = clamp(tower.level, 1, MAX_TOWER_LEVEL); return Math.max(520, 1450 - (level - 1) * 15.75); }
  function sendMs(tower) { return productionMs(tower); }
  function maxOutgoingLinks(tower) { return tower ? Rules.maxOutgoingLinks(tower.level) : 1; }
  function outgoingRoutes(tower, team = tower?.team) {
    if (!tower) return [];
    return state.routes.filter((route) => route.from === tower.id && route.team === team);
  }
  function hasAnyConnection(tower) {
    return Boolean(tower && state.routes.some((route) => route.from === tower.id || route.to === tower.id));
  }
  function ownerLabel(team) { return team === TEAM.BLUE ? "BLUE CONTROL" : team === TEAM.RED ? "RIVAL CONTROL" : "UNCLAIMED"; }

  async function api(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`);
    return payload;
  }

  /**
   * Load and display the five highest campaign scores on the welcome screen.
   * The API returns fewer than five rows when fewer player profiles exist.
   * Dynamic player names are assigned with textContent, never HTML, so a name
   * typed by a player cannot inject markup into the page.
   */
  async function loadLeaderboard() {
    const rows = $("leaderboardRows");
    const status = $("leaderboardStatus");
    if (!rows || !status) return;

    status.textContent = "Loading scores…";
    rows.replaceChildren();
    const loadingRow = document.createElement("tr");
    const loadingCell = document.createElement("td");
    loadingCell.colSpan = 4;
    loadingCell.className = "leaderboard-message";
    loadingCell.textContent = "Loading the leaderboard…";
    loadingRow.append(loadingCell);
    rows.append(loadingRow);

    try {
      const players = await api("/leaderboard");
      rows.replaceChildren();

      if (!Array.isArray(players) || players.length === 0) {
        const emptyRow = document.createElement("tr");
        const emptyCell = document.createElement("td");
        emptyCell.colSpan = 4;
        emptyCell.className = "leaderboard-message";
        emptyCell.textContent = "No players yet. Enter your name and be the first commander on the board!";
        emptyRow.append(emptyCell);
        rows.append(emptyRow);
        status.textContent = "0 players";
        return;
      }

      players.slice(0, 5).forEach((entry, index) => {
        const row = document.createElement("tr");
        const rank = document.createElement("td");
        const name = document.createElement("td");
        const level = document.createElement("td");
        const points = document.createElement("td");

        rank.className = "rank-cell";
        name.className = "player-cell";
        level.className = "level-cell";
        points.className = "points-cell";
        rank.textContent = `#${index + 1}`;
        name.textContent = entry.display_name || "Unknown commander";
        level.textContent = `Level ${Math.max(1, Number(entry.current_level) || 1)}`;
        points.textContent = fmt(entry.total_score);

        row.append(rank, name, level, points);
        rows.append(row);
      });
      status.textContent = `${players.length} ${players.length === 1 ? "player" : "players"} shown`;
    } catch (error) {
      rows.replaceChildren();
      const errorRow = document.createElement("tr");
      const errorCell = document.createElement("td");
      errorCell.colSpan = 4;
      errorCell.className = "leaderboard-message";
      errorCell.textContent = "Scores are temporarily unavailable. Please refresh the page to try again.";
      errorRow.append(errorCell);
      rows.append(errorRow);
      status.textContent = "Could not load scores";
      console.warn("Leaderboard could not be loaded:", error);
    }
  }

  function showScreen(screen) {
    $("welcomeScreen").hidden = screen !== "welcome";
    $("gameScreen").hidden = screen !== "game";
    $("topbarRight").hidden = screen !== "game";
  }

  function showToast(message) {
    const toast = $("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastHandle);
    toastHandle = setTimeout(() => toast.classList.remove("show"), 2100);
  }

  function playTone(frequency = 520, duration = 0.09) {
    if (!audioEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      audioContext ||= new AudioCtx();
      if (audioContext.state === "suspended") audioContext.resume();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.055, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + duration);
    } catch (_) { /* Audio is optional. */ }
  }

  /**
   * Build a fresh board from one of the campaign maps.
   * This is used for a new player, a new sector, and the Restart button.
   * Each tower starts with the level listed in LEVELS; no routes or flights
   * exist until the player or AI creates routes.
   */
  function createNewState(level, score) {
    const config = levelConfig(level);
    const now = Date.now();
    const configuredNodes = config.nodes.map(([id, x, y, team, startingLevel, name]) => {
      const level = Rules.normalizeLevel(startingLevel);
      return {
        id, x, y, team, units: level, name, level, xp: 0,
        dispatchCursor: 0, lastProductionAt: now,
      };
    });
    // Only the later campaign sectors opt into this starting-balance rule.
    // The combined red starting strength is matched to blue's combined
    // starting strength, then distributed evenly across red's starting towers.
    const nodes = config.balanceRedStartToBlueStrength
      ? Rules.balanceStartingTeamStrength(configuredNodes, TEAM.BLUE, TEAM.RED)
      : configuredNodes;
    return {
      version: 5,
      level,
      nodes,
      edges: config.edges.map(([from, to]) => ({ from, to })),
      routes: [],
      flights: [],
      score: Math.max(0, score || 0),
      levelStartScore: Math.max(0, score || 0),
      elapsedMs: 0,
      startedAt: now,
      nextAiAt: now + 1600,
    };
  }

  /**
   * Validate and rebuild a saved board before showing it to the player.
   *
   * The function does not blindly trust stored JSON: it checks the campaign
   * level, tower IDs, teams, map edges, route owners, link limits and flight
   * values. It also migrates older save-format versions 1–4, where ``units`` was the visible
   * strength and ``level`` could be a separate XP counter. The current game uses
   * the old visible strength as the unified level, capped at 60. Version 5 also
   * discards old level-60 relay stockpiles and removes their oversized saved flights.
   *
   * Returns a complete state object, or null if the save cannot be restored.
   */
  function restoreState(saved) {
    if (!saved || !Number.isInteger(saved.level) || saved.level < 1 || saved.level > LEVELS.length) return null;
    const config = levelConfig(saved.level);
    if (!Array.isArray(saved.nodes) || saved.nodes.length !== config.nodes.length) return null;
    const now = Date.now();
    const byId = new Map(saved.nodes.map((node) => [Number(node.id), node]));
    const nodes = config.nodes.map(([id, x, y, _team, _units, defaultName]) => {
      const old = byId.get(id);
      if (!old || ![TEAM.BLUE, TEAM.RED, TEAM.NEUTRAL].includes(old.team)) return null;
      // Migration from v1-v3: the old `units` field represented the tower's
      // visible strength, while `level` was a separate XP counter. The new
      // rules intentionally unify them, so restore from the old strength.
      const restoredLevel = Rules.normalizeLevel(old.units ?? old.level);
      return {
        id, x, y, team: old.team,
        units: restoredLevel,
        name: defaultName,
        level: restoredLevel,
        xp: 0,
        dispatchCursor: Math.max(0, Math.floor(Number(old.dispatchCursor) || 0)),
        lastProductionAt: now - clamp(Number(old.prodElapsed) || 0, 0, 3000),
      };
    });
    if (nodes.some((node) => !node)) return null;
    const savedRoutes = Array.isArray(saved.routes) ? saved.routes.slice(0, 60).map((route) => ({
      from: Number(route.from), to: Number(route.to), team: route.team,
      nextSendAt: now + clamp(Number(route.cooldown) || 0, 0, 4000),
    })).filter((route) => nodes.some((n) => n.id === route.from && n.team === route.team)
      && nodes.some((n) => n.id === route.to)
      && config.edges.some(([a, b]) => (a === route.from && b === route.to) || (a === route.to && b === route.from))
      && [TEAM.BLUE, TEAM.RED].includes(route.team)) : [];
    // Older saves may contain duplicate same-team routes. Keep the latest
    // direction for each sender team, while retaining opposing-team routes on
    // enemy pairs so attacks and counterattacks can continue simultaneously.
    const normalizedSavedRoutes = Rules.keepLatestRoutePerPair(savedRoutes);
    const restoredLinkCounts = new Map();
    const routes = normalizedSavedRoutes.filter((route) => {
      const source = nodes.find((node) => node.id === route.from);
      const used = restoredLinkCounts.get(route.from) || 0;
      if (!source || used >= Rules.maxOutgoingLinks(source.level)) return false;
      restoredLinkCounts.set(route.from, used + 1);
      return true;
    });
    const flights = Array.isArray(saved.flights) ? saved.flights.slice(0, 100).map((flight) => {
      const source = nodes.find((node) => node.id === Number(flight.from));
      return {
        from: Number(flight.from), to: Number(flight.to), team: flight.team,
        // Old save-format v4 games could contain the entire accumulated relay queue as one
        // huge flight. Version 5 removes that historic backlog on first load.
        units: Rules.normalizeSavedFlightUnits(flight.units, source?.level ?? 1, saved.version),
        progress: clamp(Number(flight.progress) || 0, 0, 0.99),
        durationMs: clamp(Number(flight.durationMs) || 1000, 600, 2400),
        visited: Array.isArray(flight.visited)
          ? flight.visited.slice(0, 20).map(Number).filter((id) => nodes.some((n) => n.id === id))
          : [Number(flight.from)],
      };
    }).filter((flight) => nodes.some((n) => n.id === flight.from) && nodes.some((n) => n.id === flight.to) && [TEAM.BLUE, TEAM.RED].includes(flight.team)) : [];
    const elapsedMs = clamp(Number(saved.elapsedMs) || 0, 0, 24 * 60 * 60 * 1000);
    return {
      version: 5,
      level: saved.level,
      nodes,
      edges: config.edges.map(([from, to]) => ({ from, to })),
      routes,
      flights,
      score: Math.max(0, Math.floor(Number(saved.score) || 0)),
      levelStartScore: Math.max(0, Math.floor(Number(saved.levelStartScore) || 0)),
      elapsedMs,
      startedAt: now - elapsedMs,
      nextAiAt: now + 1200,
    };
  }

  /**
   * Create a compact snapshot of the current match for the SQLite save API.
   * Absolute clock times are stored as elapsed/cooldown durations so a saved
   * match can resume correctly after the browser has been closed for a while.
   */
  function serializeState() {
    if (!state || gameEnded) return null;
    const now = Date.now();
    return {
      version: 5,
      level: state.level,
      score: state.score,
      levelStartScore: state.levelStartScore,
      elapsedMs: now - state.startedAt,
      nodes: state.nodes.map((node) => ({
        id: node.id, team: node.team, units: node.level, level: node.level,
        xp: 0, dispatchCursor: node.dispatchCursor || 0,
        prodElapsed: now - node.lastProductionAt,
      })),
      routes: state.routes.map((route) => ({
        from: route.from, to: route.to, team: route.team,
        cooldown: Math.max(0, route.nextSendAt - now),
      })),
      flights: state.flights.map((flight) => ({
        from: flight.from, to: flight.to, team: flight.team,
        units: flight.units || 1, progress: flight.progress, durationMs: flight.durationMs,
        visited: Array.isArray(flight.visited) ? flight.visited.slice(0, 20) : [flight.from],
      })),
    };
  }

  function updateProfileFromState(activeGame) {
    if (!profile || !state) return;
    profile.current_level = state.level;
    profile.highest_level = Math.max(profile.highest_level || 1, state.level);
    profile.total_score = Math.max(profile.total_score || 0, state.score);
    profile.best_score = Math.max(profile.best_score || 0, state.score);
    saveProgress(activeGame);
  }

  /**
   * Send player scores and the current board snapshot to the Python API.
   * Only one save is sent at a time. If another save is requested while one is
   * running, ``dirty`` records that a newer save is needed and it is retried
   * shortly after the current request finishes.
   */
  async function saveProgress(activeGameOverride) {
    if (!player || !profile) return;
    if (saveInFlight) { dirty = true; return; }
    const activeGame = activeGameOverride === undefined ? serializeState() : activeGameOverride;
    const payload = {
      current_level: profile.current_level || (state ? state.level : 1),
      highest_level: profile.highest_level || 1,
      best_score: profile.best_score || 0,
      total_score: profile.total_score || 0,
      wins: profile.wins || 0,
      losses: profile.losses || 0,
      active_game: activeGame,
    };
    dirty = false;
    saveInFlight = true;
    try {
      profile = await api(`/players/${encodeURIComponent(player.username)}/progress`, {
        method: "PUT", body: JSON.stringify(payload),
      });
      $("recordWins").textContent = `${profile.wins} wins · ${profile.losses} losses`;
      $("bestScore").textContent = fmt(profile.best_score);
    } catch (error) {
      dirty = true;
      console.warn("Progress save failed:", error);
    } finally {
      saveInFlight = false;
      if (dirty) setTimeout(() => saveProgress(), 900);
    }
  }

  /**
   * Create/load the player's profile, restore their active game, and start play.
   * Re-entering the same name loads the existing profile from the API.
   */
  async function enterGame(name) {
    $("loginError").textContent = "";
    const submitButton = $("loginForm").querySelector("button[type=submit]");
    submitButton.disabled = true;
    submitButton.innerHTML = "Connecting… <span>◌</span>";
    try {
      const response = await api("/players", { method: "POST", body: JSON.stringify({ name }) });
      player = response.player;
      profile = response.player;
      localStorage.setItem("towerlink.lastPlayer", player.display_name);
      $("playerName").textContent = player.display_name;
      $("recordWins").textContent = `${profile.wins} wins · ${profile.losses} losses`;
      $("bestScore").textContent = fmt(profile.best_score);
      $("topbarRight").hidden = false;
      showScreen("game");
      const restored = restoreState(profile.active_game);
      if (restored) {
        state = restored;
        paused = false;
        gameEnded = false;
        showToast(`Welcome back, ${player.display_name}. Level ${state.level} restored.`);
      } else {
        const nextLevel = clamp(profile.current_level || 1, 1, LEVELS.length);
        state = createNewState(nextLevel, profile.total_score || 0);
        paused = false;
        gameEnded = false;
        showToast(`Welcome, ${player.display_name}. Good luck, commander.`);
        saveProgress();
      }
      selectedNodeId = null;
      inspectedNodeId = null;
      updateLevelHeader();
      render();
      startLoops();
    } catch (error) {
      $("loginError").textContent = error.message || "Could not open your profile. Please try again.";
    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = 'Enter the arena <span>→</span>';
    }
  }

  function updateLevelHeader() {
    if (!state) return;
    const config = levelConfig(state.level);
    $("levelTitle").textContent = config.title;
    $("levelSubtitle").textContent = config.subtitle;
    $("levelNumber").textContent = String(state.level).padStart(2, "0");
    $("levelTotal").textContent = `OF ${String(LEVELS.length).padStart(2, "0")}`;
  }

  /** Start the 100 ms simulation loop and the periodic progress auto-save. */
  function startLoops() {
    if (tickHandle) clearInterval(tickHandle);
    if (saveHandle) clearInterval(saveHandle);
    lastFrame = Date.now();
    tickHandle = setInterval(tick, 100);
    saveHandle = setInterval(() => {
      if (state && !gameEnded) saveProgress();
    }, 4500);
  }

  function nodeById(id) { return state?.nodes.find((node) => node.id === Number(id)); }
  function edgeExists(a, b) {
    return state?.edges.some((edge) => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a));
  }
  function routeId(route) { return `${route.team}-${route.from}-${route.to}`; }
  function sameTowerPair(route, fromId, toId) {
    return (route.from === fromId && route.to === toId)
      || (route.from === toId && route.to === fromId);
  }
  function getRoute(from, to, team = TEAM.BLUE) {
    return state?.routes.find((route) => route.from === from && route.to === to && route.team === team);
  }

  /**
   * Install the newest route for this sending team on a tower pair.
   * Same-team reverse links replace one another. Enemy teams may keep one
   * route each, allowing blue to attack red while red sends a counterattack.
   */
  function setLatestRoute(newRoute) {
    // Keep the route-pair rule in game-rules.js so it is independently tested.
    const replacement = Rules.replaceRouteForPair(state.routes, state.flights, newRoute);
    state.routes = replacement.routes;
    state.flights = replacement.flights;
    return replacement;
  }
  /**
   * Return a small team-specific offset when enemies are exchanging attacks.
   * The route line and its travelling soldier packets use the same offset, so
   * both directions remain visually separate instead of drawing over each other.
   */
  function routeVisualOffset(fromId, toId, team) {
    const hasEnemyCounterRoute = state?.routes.some((route) =>
      route.from === toId && route.to === fromId && route.team !== team);
    const from = nodeById(fromId);
    const to = nodeById(toId);
    if (!hasEnemyCounterRoute || !from || !to) return { x: 0, y: 0 };

    // Always calculate the perpendicular from the lower tower ID to the
    // higher ID, then choose opposite sides for the two travel directions.
    const lowTower = fromId < toId ? from : to;
    const highTower = fromId < toId ? to : from;
    const length = Math.max(1, Math.hypot(highTower.x - lowTower.x, highTower.y - lowTower.y));
    const normalX = -(highTower.y - lowTower.y) / length;
    const normalY = (highTower.x - lowTower.x) / length;
    const side = fromId < toId ? -1 : 1;
    return { x: normalX * side * 5, y: normalY * side * 5 };
  }

  function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  /**
   * Add or remove a one-way route from a blue tower to an adjacent tower.
   * The destination may be blue, neutral or red. The source must be blue and
   * must have an unused outgoing-link slot for its current level.
   */
  function connectTowers(fromId, toId) {
    const from = nodeById(fromId);
    const to = nodeById(toId);
    if (!from || !to || from.team !== TEAM.BLUE) return;
    if (!edgeExists(from.id, to.id)) {
      showToast("Those towers are not directly linked. Choose a neighbouring tower.");
      playTone(180, 0.08);
      return;
    }
    // Only an already-active BLUE route in this exact direction is a toggle.
    // A reverse RED route is a valid enemy counterattack and must not block
    // this player route or be removed when the player creates/toggles a link.
    const existingSameDirection = getRoute(from.id, to.id, TEAM.BLUE);
    if (existingSameDirection) {
      state.routes = state.routes.filter((route) => !(
        sameTowerPair(route, from.id, to.id) && route.team === TEAM.BLUE
      ));
      showToast(`Blue link disconnected: ${from.name} → ${to.name}`);
      playTone(260, 0.06);
    } else {
      // Check the source tower's outgoing-link limit before adding the route.
      // A same-team reverse route will be replaced by setLatestRoute; an
      // opponent's reverse route will remain active as a counterattack.
      const activeLinks = outgoingRoutes(from, TEAM.BLUE).length;
      const linkLimit = maxOutgoingLinks(from);
      if (!Rules.canAddLink(from.level, activeLinks)) {
        showToast(`${from.name} is at its ${linkLimit}-link limit. Upgrade to level 20 or 30 for more links.`);
        playTone(180, 0.08);
        return;
      }
      const replacement = setLatestRoute({
        from: from.id, to: to.id, team: TEAM.BLUE, nextSendAt: Date.now() + 300,
      });
      if (replacement.directionWasReversed) {
        showToast(`Direction changed: ${from.name} → ${to.name}. The previous same-team flow was stopped.`);
      } else if (replacement.preservedOpposingTeamRoute) {
        showToast(`Attack route established: ${from.name} → ${to.name}. The enemy counter-route remains active.`);
      } else if (replacement.replaced) {
        showToast(`Link updated: ${from.name} → ${to.name}`);
      } else {
        showToast(`Link established: ${from.name} → ${to.name} (${activeLinks + 1}/${linkLimit})`);
      }
      playTone(620, 0.08);
    }
    inspectedNodeId = from.id;
    updateProfileFromState();
    render();
  }

  function closestEventElement(event, selector) {
    // SVG clicks (especially on touch browsers) can expose nested SVG elements as
    // the target. Search the composed path first, then fall back to closest().
    if (typeof event.composedPath === "function") {
      for (const item of event.composedPath()) {
        if (item && typeof item.matches === "function" && item.matches(selector)) return item;
      }
    }
    return event.target && typeof event.target.closest === "function"
      ? event.target.closest(selector)
      : null;
  }

  /**
   * Interpret a tap/click on a route or tower in the SVG game board.
   * First tap selects a blue source; the next valid neighbour creates a route.
   * The source stays selected so level-20/30 towers can add further links.
   */
  function onBoardClick(event) {
    if (!state || paused || gameEnded) return;
    if (event.button !== undefined && event.button !== 0) return;
    const routeElement = closestEventElement(event, "[data-route]");
    if (routeElement) {
      const key = routeElement.getAttribute("data-route");
      const route = state.routes.find((item) => routeId(item) === key);
      if (route && route.team === TEAM.BLUE) {
        state.routes = state.routes.filter((item) => item !== route);
        showToast("Link removed.");
        updateProfileFromState();
        render();
      }
      return;
    }
    const towerElement = closestEventElement(event, "[data-node]");
    if (!towerElement) return;
    const id = Number(towerElement.getAttribute("data-node"));
    const clicked = nodeById(id);
    if (!clicked) return;

    if (selectedNodeId === null) {
      if (clicked.team === TEAM.BLUE) {
        selectedNodeId = clicked.id;
        inspectedNodeId = clicked.id;
        const limit = maxOutgoingLinks(clicked);
        const used = outgoingRoutes(clicked, TEAM.BLUE).length;
        $("boardTip").textContent = `Choose a glowing neighbour. ${used}/${limit} outgoing links used.`;
        playTone(440, 0.05);
      } else {
        inspectedNodeId = clicked.id;
        showToast(clicked.team === TEAM.RED ? "Rival tower. Capture it to take control." : "Neutral tower. Send enough units to capture it.");
      }
    } else if (selectedNodeId === clicked.id) {
      selectedNodeId = null;
      inspectedNodeId = clicked.id;
      $("boardTip").textContent = "Tap a blue tower, then a neighbour to connect. Reverse same-team links by tapping the pair in reverse order. Enemy counterattacks can flow both ways.";
    } else if (clicked.team === TEAM.BLUE && !edgeExists(selectedNodeId, clicked.id)) {
      // Tapping a different friendly tower that is not a neighbour changes the
      // source selection instead of leaving the player stuck on the old source.
      selectedNodeId = clicked.id;
      inspectedNodeId = clicked.id;
      const limit = maxOutgoingLinks(clicked);
      const used = outgoingRoutes(clicked, TEAM.BLUE).length;
      $("boardTip").textContent = `Choose a glowing neighbour. ${used}/${limit} outgoing links used.`;
      showToast(`Selected ${clicked.name}: ${limit - used} outgoing link${limit - used === 1 ? "" : "s"} available.`);
    } else {
      connectTowers(selectedNodeId, clicked.id);
      const source = nodeById(selectedNodeId);
      if (source && source.team === TEAM.BLUE) {
        const used = outgoingRoutes(source, TEAM.BLUE).length;
        const limit = maxOutgoingLinks(source);
        $("boardTip").textContent = `${source.name}: ${used}/${limit} outgoing links used. Tap another glowing neighbour to add a route. Reverse a same-team link by selecting the receiving tower then the original source; tap the source again to deselect.`;
      } else {
        $("boardTip").textContent = "Tap a blue tower, then a neighbour to connect. Reverse same-team links by tapping the pair in reverse order. Enemy counterattacks can flow both ways.";
      }
    }
    render();
  }

  /**
   * Let the rival AI fill every currently available outgoing route.
   *
   * The rules helper scans ALL red towers in one pass. This is important when
   * a tower reaches level 20 (two routes) or level 30 (three routes): the AI
   * should not stop after making just one connection and leave unlocked slots
   * unused. It also checks other red towers, so a single powerful source does
   * not prevent the rest of the enemy network from expanding.
   *
   * Target priority is enemy blue towers first, then neutral towers, then
   * friendly red towers as a support/relay option. The helper prevents a second
   * same-team direction on an already connected pair, but it deliberately
   * allows a red counterattack opposite an existing blue route.
   */
  function makeAiMove(now) {
    const plannedRoutes = Rules.planAiConnections({
      towers: state.nodes,
      edges: state.edges,
      routes: state.routes,
      team: TEAM.RED,
      now,
      minimumSourceLevel: 1,
    });

    // Install every planned link through the regular route function. That
    // keeps AI connections subject to the exact same ownership, reversal,
    // flight-cancellation and rendering rules as player connections.
    for (const route of plannedRoutes) {
      setLatestRoute(route);
    }
  }

  /**
   * Change a tower's owner after an attack succeeds.
   * The attacking group's surviving strength becomes the captured tower's
   * new level. Routes whose source no longer belongs to their route owner are
   * removed so a captured tower cannot keep sending the previous team's flow.
   */
  function captureTower(tower, team, remainingUnits = 1) {
    const oldTeam = tower.team;
    tower.team = team;
    const capturedLevel = Rules.normalizeLevel(remainingUnits);
    tower.units = capturedLevel;
    tower.level = capturedLevel;
    tower.xp = 0;
    tower.dispatchCursor = 0;
    tower.lastProductionAt = Date.now();
    if (team === TEAM.BLUE) {
      const points = oldTeam === TEAM.RED ? 100 : 50;
      state.score += points;
      showToast(`${tower.name} captured! +${points} points`);
      playTone(760, 0.16);
    } else {
      showToast(`Rival captured ${tower.name}.`);
      playTone(210, 0.12);
    }
    // Routes are kept only when their source still belongs to the route owner.
    state.routes = state.routes.filter((route) => {
      const source = nodeById(route.from);
      return source && source.team === route.team;
    });
    inspectedNodeId = tower.id;
    checkEndCondition();
    if (!gameEnded) updateProfileFromState();
  }

  /**
   * Add a new outgoing flight. If this same tower already sent soldiers along
   * this same route during the current simulation tick, merge the counts into
   * one visible group. Flights from earlier ticks are never merged.
   */
  function addOutgoingFlight(flight, tickId) {
    state.flights = Rules.addOrMergeSameTickFlight(state.flights, flight, tickId);
  }

  /**
   * Immediately pass a friendly arrival through a level-60 tower.
   *
   * The relay does not keep a stockpile. It considers only this arrival flight,
   * finds safe outgoing routes, and creates the onward flight immediately. If
   * no safe exit exists, the soldiers are discarded; they cannot wait on the
   * tower and later combine into a giant attack. When several exits are open,
   * the incoming group is split across them without creating extra soldiers.
   */
  function forwardRelayArrival(tower, incomingFlight, units, tickId) {
    const packetUnits = Math.max(0, Math.floor(Number(units) || 0));
    if (packetUnits <= 0) return true;

    const routes = outgoingRoutes(tower, tower.team);
    const plan = Rules.planImmediateRelay({
      sourceId: tower.id,
      arrivingUnits: packetUnits,
      visited: incomingFlight.visited || [incomingFlight.from],
      routes: routes.map((route) => ({ to: route.to })),
      cursor: tower.dispatchCursor || 0,
    });
    tower.dispatchCursor = plan.nextCursor;

    // No safe route means the soldiers do not accumulate. They stop here.
    if (plan.forwardedUnits <= 0) return true;

    for (const dispatch of plan.dispatches) {
      const route = routes[dispatch.routeIndex];
      const destination = nodeById(route?.to);
      if (!route || !destination) continue;
      const distanceMs = clamp(distance(tower, destination) * 1.9, 700, 1900);
      addOutgoingFlight({
        from: tower.id,
        to: destination.id,
        team: tower.team,
        units: dispatch.units,
        progress: 0,
        durationMs: distanceMs,
        visited: dispatch.visited,
      }, tickId);
    }
    return true;
  }

  /**
   * Apply a travelling soldier group to the destination tower.
   * Friendly arrivals reinforce the tower below level 60. At level 60 (or
   * when an arrival pushes a tower to 60), overflow is passed through now,
   * rather than saved for a later dispatch. Enemy arrivals reduce strength or
   * capture the tower when the attack is strong enough.
   */
  function resolveFlight(flight, tickId) {
    const target = nodeById(flight.to);
    if (!target) return;
    const arrivingUnits = clamp(Math.floor(Number(flight.units) || 1), 1, 500);
    normalizeTowerLevel(target);

    if (target.team === flight.team) {
      // A tower already at level 60 cannot accept more strength. Forward only
      // the group that arrived in this flight, on this tick, without buffering.
      if (target.level >= MAX_TOWER_LEVEL) {
        forwardRelayArrival(target, flight, arrivingUnits, tickId);
        return;
      }

      const arrival = Rules.applyFriendlyArrival(target.level, arrivingUnits);
      if (arrival.accepted > 0) setTowerLevel(target, arrival.level, flight.team);
      // If the tower reaches 60 during this arrival, pass only the overflow
      // from this same flight onward. No excess soldiers are stored on it.
      if (arrival.relayUnits > 0 && target.level >= MAX_TOWER_LEVEL) {
        forwardRelayArrival(target, flight, arrival.relayUnits, tickId);
      }
      return;
    }

    const attack = Rules.applyAttack(target.level, arrivingUnits);
    if (attack.captured) captureTower(target, flight.team, attack.level);
    else setTowerLevel(target, attack.level, target.team);
  }

  /** Check whether all towers belong to one side and end the sector if so. */
  function checkEndCondition() {
    if (gameEnded) return;
    const blueCount = state.nodes.filter((node) => node.team === TEAM.BLUE).length;
    if (blueCount === state.nodes.length) finishGame(true);
    else if (blueCount === 0) finishGame(false);
  }

  /**
   * Freeze the match, update the player's record and show the result dialog.
   * A victory unlocks the next campaign sector; a defeat records the loss and
   * allows the player to retry the current sector.
   */
  function finishGame(won) {
    if (gameEnded) return;
    gameEnded = true;
    paused = true;
    const level = state.level;
    let levelPoints = 0;
    if (won) {
      levelPoints = 140 + level * 35;
      state.score += levelPoints;
      profile.wins = (profile.wins || 0) + 1;
      profile.current_level = Math.min(level + 1, LEVELS.length);
      profile.highest_level = Math.max(profile.highest_level || 1, Math.min(level + 1, LEVELS.length));
      profile.total_score = Math.max(profile.total_score || 0, state.score);
      profile.best_score = Math.max(profile.best_score || 0, state.score);
      saveProgress(null);
      $("resultBurst").textContent = "✦";
      $("resultEyebrow").textContent = level === LEVELS.length ? "CAMPAIGN COMPLETE" : "SECTOR SECURED";
      $("resultTitle").textContent = level === LEVELS.length ? "Campaign won!" : "Victory!";
      $("resultMessage").textContent = level === LEVELS.length
        ? "Every sector is under your command. You conquered the full map."
        : `${levelConfig(level).title} is yours. Your next sector is ready.`;
      const sectorScore = Math.max(0, state.score - state.levelStartScore);
      $("resultScore").textContent = `+${fmt(sectorScore)}`;
      $("resultTotal").textContent = fmt(state.score);
      $("resultButton").textContent = level === LEVELS.length ? "Play campaign again →" : "Next sector →";
      $("resultButton").dataset.action = level === LEVELS.length ? "replay" : "next";
    } else {
      profile.losses = (profile.losses || 0) + 1;
      profile.current_level = level;
      profile.total_score = Math.max(profile.total_score || 0, state.score);
      profile.best_score = Math.max(profile.best_score || 0, state.score);
      saveProgress(null);
      $("resultBurst").textContent = "↻";
      $("resultEyebrow").textContent = "SIGNAL LOST";
      $("resultTitle").textContent = "Defeat";
      $("resultMessage").textContent = "Your network was overrun. Regroup and try this sector again.";
      $("resultScore").textContent = "—";
      $("resultTotal").textContent = fmt(state.score);
      $("resultButton").textContent = "Retry sector →";
      $("resultButton").dataset.action = "retry";
    }
    $("recordWins").textContent = `${profile.wins} wins · ${profile.losses} losses`;
    $("scoreCount").textContent = fmt(state.score);
    $("bestScore").textContent = fmt(profile.best_score);
    $("arenaStatus").textContent = won ? "SECTOR SECURED" : "SIGNAL LOST";
    $("resultModal").hidden = false;
  }

  /**
   * Advance one simulation frame (called about every 100 milliseconds).
   *
   * The order matters:
   * 1. Normalize tower levels and remove invalid routes.
   * 2. Grow owned towers that have no incoming or outgoing connection.
   * 3. Move existing flights and resolve arrivals, forwarding level-60 relays
   *    immediately without storing arrivals on the tower.
   * 4. Plan each connected source's normal dispatch as a group. Any normal
   *    soldier and relay soldiers sent on the same route in this tick merge.
   * 5. Let the rival AI fill all available outgoing link slots when its timer
   *    is ready; this scans every eligible red tower, not just one tower.
   * 6. Redraw the board and check the win/loss condition.
   */
  function tick() {
    if (!state || paused || gameEnded) return;
    const now = Date.now();
    const tickId = ++simulationTickCounter;
    const dt = clamp(now - lastFrame, 30, 260);
    lastFrame = now;

    // Enforce the hard cap and keep the visible strength equal to tower level.
    for (const tower of state.nodes) {
      normalizeTowerLevel(tower);
    }

    // Remove invalid links before growth so a tower grows only when it has no
    // active outgoing connection. Connected towers hold their level while
    // generating one outbound soldier per route on each dispatch beat.
    state.routes = state.routes.filter((route) => {
      const source = nodeById(route.from);
      const target = nodeById(route.to);
      return Boolean(source && target && source.team === route.team && edgeExists(source.id, target.id));
    });

    // Unconnected owned towers grow by one level per production tick. A
    // connected tower does not gain passive levels; incoming friendly troops
    // are the only way it grows while connected. Level 60 never grows further.
    for (const tower of state.nodes) {
      if (tower.team === TEAM.NEUTRAL) continue;
      if (!Rules.shouldGrowIdleTower(tower.level, hasAnyConnection(tower))) {
        tower.lastProductionAt = now;
        continue;
      }
      const interval = productionMs(tower);
      if (now - tower.lastProductionAt >= interval) {
        const cycles = Math.min(3, Math.floor((now - tower.lastProductionAt) / interval));
        tower.lastProductionAt += cycles * interval;
        setTowerLevel(tower, Rules.growIdleLevel(tower.level, cycles), tower.team);
      }
    }

    // Move the flights that were already travelling at the start of this tick.
    // resolveFlight may create a fresh relay flight at this point. It remains
    // at progress 0 until the next tick, and normal production below can merge
    // with it if both use the same route during this same tick.
    const flightsToMove = state.flights;
    state.flights = [];
    const remainingFlights = [];
    for (const flight of flightsToMove) {
      flight.progress += dt / flight.durationMs;
      if (flight.progress >= 1) resolveFlight(flight, tickId);
      else remainingFlights.push(flight);
      if (gameEnded) break;
    }
    state.flights = remainingFlights.concat(state.flights);

    // After arrivals have been resolved, each connected tower sends one new
    // soldier on every route whose dispatch beat is due. Because this happens
    // after relay arrivals, same-route flights created in this tick can merge.
    if (!gameEnded) {
      const sourceGroups = new Map();
      for (const route of state.routes) {
        const key = `${route.team}:${route.from}`;
        if (!sourceGroups.has(key)) sourceGroups.set(key, []);
        sourceGroups.get(key).push(route);
      }
      for (const routes of sourceGroups.values()) {
        const source = nodeById(routes[0].from);
        if (!source) continue;
        const plan = Rules.planDispatch({
          sourceId: source.id,
          routes: routes.map((route) => ({ to: route.to, nextSendAt: route.nextSendAt })),
          cursor: source.dispatchCursor || 0,
          now,
          intervalMs: sendMs(source),
        });
        if (!plan) continue;
        // Dispatching does not consume level/strength; each active route gets a
        // generated soldier while the source retains its current level.
        source.units = source.level;
        source.dispatchCursor = plan.nextCursor;
        routes.forEach((route) => { route.nextSendAt = plan.nextSendAt; });
        for (const dispatch of plan.dispatches) {
          const route = routes[dispatch.routeIndex];
          const target = nodeById(route?.to);
          if (!route || !target) continue;
          const distanceMs = clamp(distance(source, target) * 1.9, 700, 1900);
          addOutgoingFlight({
            from: source.id, to: target.id, team: route.team,
            units: dispatch.units, progress: 0, durationMs: distanceMs,
            visited: dispatch.visited,
          }, tickId);
        }
      }
    }

    if (selectedNodeId !== null && nodeById(selectedNodeId)?.team !== TEAM.BLUE) {
      selectedNodeId = null;
    }

    // Rival commander chooses a new neighbouring target periodically.
    if (now >= state.nextAiAt && !gameEnded) {
      makeAiMove(now);
      state.nextAiAt = now + 1900 + Math.floor(Math.random() * 900);
    }

    render();
    if (now % 1000 < 110) checkEndCondition();
  }

  function svgDecor() {
    const stars = [
      [74,70,1.3],[177,95,1],[255,57,1.5],[409,84,1],[536,62,1.1],[678,90,1.4],[816,73,1],[936,120,1.2],
      [92,535,1.1],[215,565,1.4],[386,545,1],[625,555,1.4],[790,535,1],[918,555,1.2],[480,300,1],[705,315,1.1],
    ];
    $("mapDecor").innerHTML = stars.map(([x,y,r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#86b5e9" opacity=".34"/>`).join("") +
      '<path d="M0 310 H1000" stroke="#28466c" stroke-width="1" opacity=".08" stroke-dasharray="2 14"/>';
  }

  /** Redraw the SVG layers, statistics, and selected-tower information. */
  function render() {
    if (!state) return;
    const selected = selectedNodeId;
    const selectedTower = selected === null ? null : nodeById(selected);
    const selectedHasSpace = selectedTower
      ? outgoingRoutes(selectedTower, TEAM.BLUE).length < maxOutgoingLinks(selectedTower)
      : false;
    const edgeHtml = state.edges.map((edge) => {
      const a = nodeById(edge.from); const b = nodeById(edge.to);
      const candidate = selected !== null && (edge.from === selected || edge.to === selected);
      return `<line class="edge-line${candidate ? " candidate" : ""}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
    }).join("");
    $("edgeLayer").innerHTML = edgeHtml;

    // Keep the exact routes used by the simulation. There may be two routes
    // on an enemy pair (blue -> red AND red -> blue), but same-team reverse
    // routes are normalized to the newest direction only.
    state.routes = Rules.keepLatestRoutePerPair(state.routes);
    $("routeLayer").innerHTML = state.routes.map((route) => {
      const a = nodeById(route.from); const b = nodeById(route.to);
      if (!a || !b) return "";
      const cls = route.team === TEAM.BLUE ? "blue" : "red";
      const routeColor = route.team === TEAM.BLUE ? "#4db7ff" : "#ff6e85";
      const marker = route.team === TEAM.BLUE ? "arrowBlue" : "arrowRed";
      const key = routeId(route);

      // Offset both enemy directions to opposite sides of the map edge.
      const offset = routeVisualOffset(route.from, route.to, route.team);
      const x1 = a.x + offset.x;
      const y1 = a.y + offset.y;
      const x2 = b.x + offset.x;
      const y2 = b.y + offset.y;
      return `<g class="active-route ${cls}" data-active-route="${key}">
        <line class="route-underlay" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>
        <line class="route-line ${cls}" stroke="${routeColor}" style="stroke:${routeColor};stroke-width:5.8;filter:none" marker-end="url(#${marker})" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>
        <line class="route-hit" data-route="${key}" style="pointer-events:${route.team === TEAM.BLUE ? "stroke" : "none"}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>
      </g>`;
    }).join("");

    $("flightLayer").innerHTML = state.flights.map((flight) => {
      const a = nodeById(flight.from); const b = nodeById(flight.to);
      if (!a || !b) return "";
      // Use the same lane as the active route so opposing soldier packets
      // travel on separate coloured tracks instead of occupying one pixel path.
      const offset = routeVisualOffset(flight.from, flight.to, flight.team);
      const x = a.x + (b.x - a.x) * flight.progress + offset.x;
      const y = a.y + (b.y - a.y) * flight.progress + offset.y;
      const cls = flight.team === TEAM.BLUE ? "blue" : "red";
      const count = Math.max(1, Math.floor(Number(flight.units) || 1));
      const radius = 5.2 + Math.min(4, Math.sqrt(count - 1) * 1.1);
      return `<g class="flight-packet"><circle class="flight-dot ${cls}" data-flight-from="${flight.from}" data-flight-to="${flight.to}" data-flight-team="${flight.team}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}"><title>${count} soldier${count === 1 ? "" : "s"}</title></circle>${count > 1 ? `<text class="flight-count" x="${(x + radius + 4).toFixed(1)}" y="${(y - radius - 2).toFixed(1)}">×${count}</text>` : ""}</g>`;
    }).join("");

    $("towerLayer").innerHTML = state.nodes.map((tower) => {
      const cls = tower.team;
      const isSelected = tower.id === selected;
      const existingLink = selectedTower ? getRoute(selectedTower.id, tower.id, TEAM.BLUE) : null;
      const isConnectTarget = Boolean(selectedTower && tower.id !== selected && edgeExists(selectedTower.id, tower.id) && (selectedHasSpace || existingLink));
      const radius = 27 + Math.min(tower.level - 1, 7) * 1.4;
      const halo = radius + 17;
      const linkCapacity = maxOutgoingLinks(tower);
      const capacityBadgeX = tower.x + radius * 0.72;
      const capacityBadgeY = tower.y - radius * 0.72;
      return `<g class="tower-group ${cls}${isSelected ? " selected" : ""}${isConnectTarget ? " connect-target" : ""}" data-node="${tower.id}" tabindex="0" role="button" aria-label="${tower.name}, level ${tower.level}, up to ${linkCapacity} outgoing connection${linkCapacity === 1 ? "" : "s"}, ${ownerLabel(tower.team)}">
        <circle class="tower-halo" cx="${tower.x}" cy="${tower.y}" r="${halo}"/>
        <circle class="tower-ring" cx="${tower.x}" cy="${tower.y}" r="${radius + 7}"/>
        <circle class="tower-core" cx="${tower.x}" cy="${tower.y}" r="${radius}"/>
        <circle cx="${tower.x}" cy="${tower.y}" r="${radius - 7}" fill="none" stroke="#ffffff" stroke-opacity=".08"/>
        <text class="tower-number" x="${tower.x}" y="${tower.y + 1}">${fmt(tower.units)}</text>
        <text class="tower-name" x="${tower.x}" y="${tower.y + radius + 22}">${tower.name}</text>
        ${tower.team !== TEAM.NEUTRAL ? `<text class="tower-level" x="${tower.x}" y="${tower.y + radius + 34}">LV ${tower.level}</text>` : ""}
        <circle class="tower-hit" data-node="${tower.id}" pointer-events="all" cx="${tower.x}" cy="${tower.y}" r="${halo + 6}"/>
        <g class="tower-link-capacity" pointer-events="none" aria-hidden="true">
          <circle cx="${capacityBadgeX}" cy="${capacityBadgeY}" r="12"/>
          <text x="${capacityBadgeX}" y="${capacityBadgeY + 0.5}">${linkCapacity}</text>
          <title>${linkCapacity} maximum outgoing connection${linkCapacity === 1 ? "" : "s"}</title>
        </g>
      </g>`;
    }).join("");

    updateHud();
    updateTowerDetail();
  }

  /** Refresh the summary statistics shown beside/below the map. */
  function updateHud() {
    const blue = state.nodes.filter((node) => node.team === TEAM.BLUE);
    $("ownedCount").textContent = String(blue.length);
    $("totalCount").textContent = String(state.nodes.length);
    $("unitCount").textContent = fmt(blue.reduce((sum, node) => sum + node.units, 0));
    $("scoreCount").textContent = fmt(state.score);
    $("bestScore").textContent = fmt(Math.max(profile?.best_score || 0, state.score));
    $("remainingCount").textContent = String(state.nodes.length - blue.length);
    const pressure = state.nodes.filter((node) => node.team === TEAM.RED).length;
    $("phaseLabel").textContent = pressure > blue.length ? "UNDER PRESSURE" : pressure === 0 ? "FINAL SWEEP" : "BALANCED";
    $("arenaStatus").textContent = paused ? "BATTLE PAUSED" : "BATTLE IN PROGRESS";
  }

  /** Show the selected tower's owner, level, production and link capacity. */
  function updateTowerDetail() {
    const tower = inspectedNodeId === null ? null : nodeById(inspectedNodeId);
    if (!tower) {
      $("towerEmpty").hidden = false;
      $("towerDetail").hidden = true;
      return;
    }
    $("towerEmpty").hidden = true;
    $("towerDetail").hidden = false;
    $("detailName").textContent = tower.name;
    $("detailOwner").textContent = ownerLabel(tower.team);
    $("detailOwner").style.color = tower.team === TEAM.BLUE ? "#5ebfff" : tower.team === TEAM.RED ? "#ff8799" : "#9aaac3";
    $("detailIcon").textContent = tower.team === TEAM.BLUE ? "⌂" : tower.team === TEAM.RED ? "◆" : "◇";
    $("detailLevel").textContent = `LV. ${tower.level}`;
    $("detailUnits").textContent = `${tower.level} / ${MAX_TOWER_LEVEL}`;
    const linksUsed = outgoingRoutes(tower, tower.team).length;
    const linked = hasAnyConnection(tower);
    const intervalSeconds = (sendMs(tower) / 1000).toFixed(1);
    $("detailRate").textContent = tower.team === TEAM.NEUTRAL
      ? "—"
      : tower.level >= MAX_TOWER_LEVEL
        ? (linksUsed > 0 ? `${linksUsed} + relay / ${intervalSeconds}s` : "MAX · RELAY")
        : linksUsed > 0
          ? `1 / ${intervalSeconds}s per link`
          : linked
            ? "Grows on friendly arrivals"
            : `1 level / ${(productionMs(tower) / 1000).toFixed(1)}s`;
    const linkLimit = maxOutgoingLinks(tower);
    $("detailLinks").textContent = `${linksUsed} / ${linkLimit}`;
    $("upgradeText").textContent = tower.level >= MAX_TOWER_LEVEL ? "MAX LEVEL" : `${tower.level} / ${MAX_TOWER_LEVEL}`;
    $("upgradeBar").style.width = `${(tower.level / MAX_TOWER_LEVEL) * 100}%`;
    $("upgradeHint").textContent = tower.level >= MAX_TOWER_LEVEL
      ? "MAX LEVEL · RELAY · creates its own soldiers and immediately forwards incoming friendly soldiers when a safe outgoing route exists. Incoming soldiers are never stored."
      : linked
        ? "Connected towers hold their level. Outgoing links send one soldier per route each tick; friendly arrivals raise the level."
        : "Unconnected towers gain one level each growth tick. Level 20 unlocks a second link; level 30 unlocks a third.";
  }

  /** Pause or resume the simulation without losing the current board. */
  function togglePause() {
    if (!state || gameEnded) return;
    paused = !paused;
    $("boardOverlay").hidden = !paused;
    $("pauseButton").innerHTML = paused ? "▶ <span>Resume</span>" : "Ⅱ <span>Pause</span>";
    $("mobilePauseButton").textContent = paused ? "▶ Resume" : "Ⅱ Pause";
    $("arenaStatus").textContent = paused ? "BATTLE PAUSED" : "BATTLE IN PROGRESS";
    if (!paused) lastFrame = Date.now();
    saveProgress();
    render();
  }

  /**
   * Replace the current match with a fresh copy of the same campaign sector.
   * The active board is reset, but player profile and campaign score remain.
   */
  function restartCurrentLevel(requireConfirmation = true) {
    if (!state || !player || !profile) return;
    if (requireConfirmation && !window.confirm("Restart this level? The current battle will be replaced, but your profile and campaign score will be kept.")) return;
    const level = state.level;
    const score = state.score;
    state = createNewState(level, score);
    profile.current_level = level;
    selectedNodeId = null;
    inspectedNodeId = null;
    gameEnded = false;
    paused = false;
    $("resultModal").hidden = true;
    $("boardOverlay").hidden = true;
    $("pauseButton").innerHTML = "Ⅱ <span>Pause</span>";
    $("mobilePauseButton").textContent = "Ⅱ Pause";
    $("boardTip").textContent = "Tap a blue tower, then a neighbour to connect. Reverse same-team links by tapping the pair in reverse order. Enemy counterattacks can flow both ways.";
    lastFrame = Date.now();
    updateLevelHeader();
    render();
    saveProgress();
    showToast(`Level ${level} restarted.`);
  }

  function goToNextLevel(action) {
    $("resultModal").hidden = true;
    if (action === "replay") {
      profile.current_level = 1;
      profile.highest_level = Math.max(profile.highest_level || 1, LEVELS.length);
      profile.wins = profile.wins || 0;
      profile.losses = profile.losses || 0;
      state = createNewState(1, profile.total_score || 0);
      selectedNodeId = null;
      inspectedNodeId = null;
      gameEnded = false;
      paused = false;
      saveProgress();
    } else if (action === "next") {
      const nextLevel = Math.min(state.level + 1, LEVELS.length);
      state = createNewState(nextLevel, state.score);
      profile.current_level = nextLevel;
      profile.highest_level = Math.max(profile.highest_level || 1, nextLevel);
      selectedNodeId = null;
      inspectedNodeId = null;
      gameEnded = false;
      paused = false;
      saveProgress();
    } else {
      const retryLevel = state.level;
      state = createNewState(retryLevel, state.score);
      profile.current_level = retryLevel;
      selectedNodeId = null;
      inspectedNodeId = null;
      gameEnded = false;
      paused = false;
      saveProgress();
    }
    $("boardOverlay").hidden = true;
    $("pauseButton").innerHTML = "Ⅱ <span>Pause</span>";
    $("mobilePauseButton").textContent = "Ⅱ Pause";
    updateLevelHeader();
    render();
  }

  async function switchPlayer() {
    // Finish any save already in progress before sending one final up-to-date
    // snapshot. This makes sure the welcome-screen leaderboard includes the
    // score and level from the match the player is leaving.
    if (player && profile && state) {
      if (saveInFlight) {
        await new Promise((resolve) => {
          const waitForCurrentSave = () => {
            if (saveInFlight) window.setTimeout(waitForCurrentSave, 25);
            else resolve();
          };
          waitForCurrentSave();
        });
      }
      await saveProgress(gameEnded ? null : undefined);
    }

    player = null;
    profile = null;
    state = null;
    paused = false;
    gameEnded = false;
    selectedNodeId = null;
    inspectedNodeId = null;
    $("resultModal").hidden = true;
    $("playerInput").value = localStorage.getItem("towerlink.lastPlayer") || "";
    showScreen("welcome");
    await loadLeaderboard();
  }

  /** Connect page buttons, keyboard actions, touch input and save-on-exit. */
  function wireEvents() {
    $("loginForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const name = $("playerInput").value.trim();
      if (name.length < 2) {
        $("loginError").textContent = "Please enter at least two characters.";
        return;
      }
      enterGame(name);
    });
    // Handle the initial pointer press. The SVG is animated/redrawn frequently;
    // waiting for click (pointer-up) can lose a tower target after its SVG node is
    // replaced during a touch gesture.
    $("gameBoard").addEventListener("pointerdown", onBoardClick);
    $("gameBoard").addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        const tower = event.target.closest("[data-node]");
        if (tower) {
          event.preventDefault();
          onBoardClick({ target: tower, composedPath: () => [tower], button: 0 });
        }
      }
    });
    $("pauseButton").addEventListener("click", togglePause);
    $("mobilePauseButton").addEventListener("click", togglePause);
    $("restartButton").addEventListener("click", () => restartCurrentLevel(true));
    $("mobileRestartButton").addEventListener("click", () => restartCurrentLevel(true));
    $("resumeButton").addEventListener("click", togglePause);
    $("switchPlayerButton").addEventListener("click", switchPlayer);
    $("resultButton").addEventListener("click", () => goToNextLevel($("resultButton").dataset.action));
    $("backToMenuButton").addEventListener("click", () => {
      $("resultModal").hidden = true;
      switchPlayer();
    });
    $("soundButton").addEventListener("click", () => {
      audioEnabled = !audioEnabled;
      $("soundButton").textContent = audioEnabled ? "♫" : "♩";
      $("soundButton").title = audioEnabled ? "Sound on" : "Sound off";
      if (audioEnabled) playTone(540, 0.08);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state && !gameEnded) saveProgress();
      if (!document.hidden) lastFrame = Date.now();
    });
    window.addEventListener("beforeunload", () => {
      if (player && profile && state && !gameEnded) {
        const payload = {
          current_level: state.level,
          highest_level: profile.highest_level || state.level,
          best_score: Math.max(profile.best_score || 0, state.score),
          total_score: Math.max(profile.total_score || 0, state.score),
          wins: profile.wins || 0,
          losses: profile.losses || 0,
          active_game: serializeState(),
        };
        fetch(`/api/players/${encodeURIComponent(player.username)}/progress`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload), keepalive: true,
        }).catch(() => {});
      }
    });
  }

  /** One-time browser startup: decorate the map, wire controls, show welcome. */
  function init() {
    svgDecor();
    wireEvents();
    const lastPlayer = localStorage.getItem("towerlink.lastPlayer");
    if (lastPlayer) $("playerInput").value = lastPlayer;
    showScreen("welcome");
    loadLeaderboard();
  }

  init();
})();
