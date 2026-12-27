/* Towerlink: browser-based tower capture strategy game. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const API = "/api";
  const TEAM = { BLUE: "blue", RED: "red", NEUTRAL: "neutral" };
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
      nodes: [
        [0, 85, 310, "blue", 27, "Command"],
        [1, 260, 125, "neutral", 10, "North Gate"],
        [2, 260, 310, "neutral", 11, "West Hub"],
        [3, 260, 495, "neutral", 10, "South Gate"],
        [4, 470, 125, "neutral", 13, "North Hub"],
        [5, 470, 310, "neutral", 12, "Central Hub"],
        [6, 470, 495, "neutral", 13, "South Hub"],
        [7, 690, 185, "red", 16, "Forward Base"],
        [8, 690, 435, "neutral", 14, "East Hub"],
        [9, 890, 310, "red", 23, "Rival HQ"],
      ], edges: [[0,1],[0,2],[0,3],[1,4],[2,4],[2,5],[2,6],[3,6],[4,7],[4,5],[5,7],[5,8],[6,8],[7,9],[8,9]],
    },
    {
      title: "Final Convergence", subtitle: "The last sector is heavily defended. Take every tower to finish the campaign.",
      nodes: [
        [0, 75, 310, "blue", 30, "Command"],
        [1, 235, 145, "neutral", 11, "North Gate"],
        [2, 235, 310, "neutral", 12, "West Hub"],
        [3, 235, 475, "neutral", 11, "South Gate"],
        [4, 430, 105, "neutral", 13, "North Relay"],
        [5, 430, 265, "red", 17, "Redoubt"],
        [6, 430, 455, "neutral", 14, "South Relay"],
        [7, 625, 160, "neutral", 14, "Upper Hub"],
        [8, 625, 360, "neutral", 15, "Lower Hub"],
        [9, 805, 260, "red", 19, "Fortress"],
        [10, 930, 465, "red", 24, "Rival HQ"],
      ], edges: [[0,1],[0,2],[0,3],[1,4],[1,5],[2,5],[2,6],[3,6],[4,7],[5,7],[5,8],[6,8],[7,9],[8,9],[8,10],[9,10]],
    },
  ];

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

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function fmt(value) { return Math.max(0, Math.floor(value || 0)).toLocaleString(); }
  function levelConfig(level) { return LEVELS[clamp(level, 1, LEVELS.length) - 1]; }
  const MAX_TOWER_LEVEL = 60;
  function productionMs(tower) { return Math.max(520, 1450 - (tower.level - 1) * 15.75); }
  function sendMs(tower) { return Math.max(560, 1180 - (tower.level - 1) * 10.5); }
  function unitCap(tower) { return Math.min(500, 34 + (tower.level - 1) * 8); }
  function levelFromXp(xp) { return clamp(1 + Math.floor(Math.max(0, xp || 0) / 10), 1, MAX_TOWER_LEVEL); }
  function maxOutgoingLinks(tower) {
    if (!tower) return 1;
    if (tower.level >= 30) return 3;
    if (tower.level >= 20) return 2;
    return 1;
  }
  function outgoingRoutes(tower, team = tower?.team) {
    if (!tower) return [];
    return state.routes.filter((route) => route.from === tower.id && route.team === team);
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

  function createNewState(level, score) {
    const config = levelConfig(level);
    const now = Date.now();
    const nodes = config.nodes.map(([id, x, y, team, units, name]) => ({
      id, x, y, team, units, name, level: 1, xp: 0, lastProductionAt: now,
    }));
    return {
      version: 2,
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

  function restoreState(saved) {
    if (!saved || !Number.isInteger(saved.level) || saved.level < 1 || saved.level > LEVELS.length) return null;
    const config = levelConfig(saved.level);
    if (!Array.isArray(saved.nodes) || saved.nodes.length !== config.nodes.length) return null;
    const now = Date.now();
    const byId = new Map(saved.nodes.map((node) => [Number(node.id), node]));
    const nodes = config.nodes.map(([id, x, y, _team, _units, defaultName]) => {
      const old = byId.get(id);
      if (!old || ![TEAM.BLUE, TEAM.RED, TEAM.NEUTRAL].includes(old.team)) return null;
      return {
        id, x, y, team: old.team,
        units: clamp(Number(old.units) || 0, 0, 500),
        name: defaultName,
        level: clamp(Math.floor(Number(old.level) || 1), 1, MAX_TOWER_LEVEL),
        xp: clamp(Math.max(Math.floor(Number(old.xp) || 0), (clamp(Math.floor(Number(old.level) || 1), 1, MAX_TOWER_LEVEL) - 1) * 10), 0, (MAX_TOWER_LEVEL - 1) * 10),
        lastProductionAt: now - clamp(Number(old.prodElapsed) || 0, 0, 3000),
      };
    });
    if (nodes.some((node) => !node)) return null;
    const routes = Array.isArray(saved.routes) ? saved.routes.slice(0, 60).map((route) => ({
      from: Number(route.from), to: Number(route.to), team: route.team,
      nextSendAt: now + clamp(Number(route.cooldown) || 0, 0, 4000),
    })).filter((route) => nodes.some((n) => n.id === route.from && n.team === route.team) && nodes.some((n) => n.id === route.to) && [TEAM.BLUE, TEAM.RED].includes(route.team)) : [];
    const flights = Array.isArray(saved.flights) ? saved.flights.slice(0, 100).map((flight) => ({
      from: Number(flight.from), to: Number(flight.to), team: flight.team,
      progress: clamp(Number(flight.progress) || 0, 0, 0.99),
      durationMs: clamp(Number(flight.durationMs) || 1000, 600, 2400),
      visited: Array.isArray(flight.visited)
        ? flight.visited.slice(0, 20).map(Number).filter((id) => nodes.some((n) => n.id === id))
        : [Number(flight.from)],
    })).filter((flight) => nodes.some((n) => n.id === flight.from) && nodes.some((n) => n.id === flight.to) && [TEAM.BLUE, TEAM.RED].includes(flight.team)) : [];
    const elapsedMs = clamp(Number(saved.elapsedMs) || 0, 0, 24 * 60 * 60 * 1000);
    return {
      version: 2,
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

  function serializeState() {
    if (!state || gameEnded) return null;
    const now = Date.now();
    return {
      version: 2,
      level: state.level,
      score: state.score,
      levelStartScore: state.levelStartScore,
      elapsedMs: now - state.startedAt,
      nodes: state.nodes.map((node) => ({
        id: node.id, team: node.team, units: node.units, level: node.level,
        xp: node.xp, prodElapsed: now - node.lastProductionAt,
      })),
      routes: state.routes.map((route) => ({
        from: route.from, to: route.to, team: route.team,
        cooldown: Math.max(0, route.nextSendAt - now),
      })),
      flights: state.flights.map((flight) => ({
        from: flight.from, to: flight.to, team: flight.team,
        progress: flight.progress, durationMs: flight.durationMs,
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
  function getRoute(from, to, team = TEAM.BLUE) {
    return state?.routes.find((route) => route.from === from && route.to === to && route.team === team);
  }
  function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function connectTowers(fromId, toId) {
    const from = nodeById(fromId);
    const to = nodeById(toId);
    if (!from || !to || from.team !== TEAM.BLUE) return;
    if (!edgeExists(from.id, to.id)) {
      showToast("Those towers are not directly linked. Choose a neighbouring tower.");
      playTone(180, 0.08);
      return;
    }
    const existing = getRoute(from.id, to.id, TEAM.BLUE);
    if (existing) {
      state.routes = state.routes.filter((route) => route !== existing);
      showToast(`Link disconnected: ${from.name} → ${to.name}`);
      playTone(260, 0.06);
    } else {
      const activeLinks = outgoingRoutes(from, TEAM.BLUE).length;
      const linkLimit = maxOutgoingLinks(from);
      if (activeLinks >= linkLimit) {
        showToast(`${from.name} is at its ${linkLimit}-link limit. Upgrade to level 20 or 30 for more links.`);
        playTone(180, 0.08);
        return;
      }
      state.routes.push({ from: from.id, to: to.id, team: TEAM.BLUE, nextSendAt: Date.now() + 300 });
      showToast(`Link established: ${from.name} → ${to.name} (${activeLinks + 1}/${linkLimit})`);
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
      $("boardTip").textContent = "Tap a blue tower, then tap one of its glowing neighbours to link it.";
    } else {
      connectTowers(selectedNodeId, clicked.id);
      $("boardTip").textContent = "Tap a blue tower, then a glowing neighbour. Tap a blue link to disconnect it.";
    }
    render();
  }

  function makeAiMove(now) {
    const redTowers = state.nodes.filter((node) => node.team === TEAM.RED && node.units >= 5);
    if (!redTowers.length) return;
    const sources = redTowers.filter((source) => outgoingRoutes(source, TEAM.RED).length < maxOutgoingLinks(source));
    if (!sources.length) return;
    const source = sources.sort((a, b) => b.units - a.units)[0];
    const neighbours = state.edges
      .filter((edge) => edge.from === source.id || edge.to === source.id)
      .map((edge) => nodeById(edge.from === source.id ? edge.to : edge.from))
      .filter((node) => node && node.team !== TEAM.RED && !getRoute(source.id, node.id, TEAM.RED));
    if (!neighbours.length) return;
    neighbours.sort((a, b) => {
      const priorityA = (a.team === TEAM.BLUE ? 100 : 0) - a.units;
      const priorityB = (b.team === TEAM.BLUE ? 100 : 0) - b.units;
      return priorityB - priorityA;
    });
    const target = neighbours[0];
    state.routes.push({ from: source.id, to: target.id, team: TEAM.RED, nextSendAt: now + 350 });
  }

  function captureTower(tower, team) {
    const oldTeam = tower.team;
    tower.team = team;
    tower.units = 1;
    tower.level = 1;
    tower.xp = 0;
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

  function relayThroughMaxTower(tower, incomingFlight) {
    if (tower.level < MAX_TOWER_LEVEL || tower.team !== incomingFlight.team) return false;

    // A level-60 tower forwards arriving units instead of storing them. Avoid
    // immediately bouncing a unit back to the tower it just came from.
    const visited = new Set([...(incomingFlight.visited || [incomingFlight.from]), tower.id]);
    const candidates = outgoingRoutes(tower, incomingFlight.team)
      .filter((route) => !visited.has(route.to));
    if (!candidates.length) return false;

    // Spread relayed traffic across the least-busy outgoing link.
    candidates.sort((a, b) => {
      const loadA = state.flights.filter((flight) => flight.from === a.from && flight.to === a.to && flight.team === a.team).length;
      const loadB = state.flights.filter((flight) => flight.from === b.from && flight.to === b.to && flight.team === b.team).length;
      return loadA - loadB || a.nextSendAt - b.nextSendAt || a.to - b.to;
    });
    const route = candidates[0];
    const next = nodeById(route.to);
    if (!next) return false;
    state.flights.push({
      from: tower.id,
      to: next.id,
      team: incomingFlight.team,
      progress: 0,
      durationMs: clamp(distance(tower, next) * 1.9, 700, 1900),
      visited: [...visited],
    });
    return true;
  }

  function resolveFlight(flight) {
    const target = nodeById(flight.to);
    if (!target) return;
    if (target.team === flight.team) {
      if (relayThroughMaxTower(target, flight)) return;
      if (target.units < unitCap(target)) {
        target.units += 1;
        if (target.level < MAX_TOWER_LEVEL) {
          target.xp = Math.min((MAX_TOWER_LEVEL - 1) * 10, target.xp + 1);
          const upgradedLevel = levelFromXp(target.xp);
          if (upgradedLevel > target.level) {
            target.level = upgradedLevel;
            if (flight.team === TEAM.BLUE) showToast(`${target.name} upgraded to level ${target.level}.`);
          }
        }
      }
      return;
    }
    if (target.units > 0) {
      target.units -= 1;
      if (target.units <= 0) captureTower(target, flight.team);
    } else {
      captureTower(target, flight.team);
    }
  }

  function checkEndCondition() {
    if (gameEnded) return;
    const blueCount = state.nodes.filter((node) => node.team === TEAM.BLUE).length;
    if (blueCount === state.nodes.length) finishGame(true);
    else if (blueCount === 0) finishGame(false);
  }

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

  function tick() {
    if (!state || paused || gameEnded) return;
    const now = Date.now();
    const dt = clamp(now - lastFrame, 30, 260);
    lastFrame = now;

    // Passive income: each owned tower generates units and gains XP.
    for (const tower of state.nodes) {
      if (tower.team === TEAM.NEUTRAL) continue;
      const interval = productionMs(tower);
      if (now - tower.lastProductionAt >= interval) {
        const cycles = Math.min(3, Math.floor((now - tower.lastProductionAt) / interval));
        tower.lastProductionAt += cycles * interval;
        for (let i = 0; i < cycles; i += 1) {
          if (tower.units < unitCap(tower)) {
            tower.units += 1;
            if (tower.level < MAX_TOWER_LEVEL) {
              tower.xp = Math.min((MAX_TOWER_LEVEL - 1) * 10, tower.xp + 1);
            }
            const newLevel = levelFromXp(tower.xp);
            if (newLevel > tower.level) {
              tower.level = newLevel;
              if (tower.team === TEAM.BLUE) showToast(`${tower.name} upgraded to level ${tower.level}.`);
            }
          }
        }
      }
    }

    // Each active link dispatches one unit on its own cadence.
    state.routes = state.routes.filter((route) => {
      const source = nodeById(route.from);
      const target = nodeById(route.to);
      if (!source || !target || source.team !== route.team) return false;
      if (source.units > 1 && now >= route.nextSendAt) {
        source.units -= 1;
        const distanceMs = clamp(distance(source, target) * 1.9, 700, 1900);
        state.flights.push({ from: source.id, to: target.id, team: route.team, progress: 0, durationMs: distanceMs, visited: [source.id] });
        route.nextSendAt = now + sendMs(source);
      }
      return true;
    });

    // Move this tick's flights. resolveFlight may enqueue a new relay flight,
    // so keep that new queue separate from the flights being advanced now.
    const flightsToMove = state.flights;
    state.flights = [];
    const remainingFlights = [];
    for (const flight of flightsToMove) {
      flight.progress += dt / flight.durationMs;
      if (flight.progress >= 1) resolveFlight(flight);
      else remainingFlights.push(flight);
      if (gameEnded) break;
    }
    state.flights = remainingFlights.concat(state.flights);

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

    $("routeLayer").innerHTML = state.routes.map((route) => {
      const a = nodeById(route.from); const b = nodeById(route.to);
      if (!a || !b) return "";
      const cls = route.team === TEAM.BLUE ? "blue" : "red";
      const key = routeId(route);
      return `<g><line class="route-line ${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/><line class="route-hit" data-route="${key}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/></g>`;
    }).join("");

    $("flightLayer").innerHTML = state.flights.map((flight) => {
      const a = nodeById(flight.from); const b = nodeById(flight.to);
      if (!a || !b) return "";
      const x = a.x + (b.x - a.x) * flight.progress;
      const y = a.y + (b.y - a.y) * flight.progress;
      const cls = flight.team === TEAM.BLUE ? "blue" : "red";
      return `<circle class="flight-dot ${cls}" data-flight-from="${flight.from}" data-flight-to="${flight.to}" data-flight-team="${flight.team}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.2"/>`;
    }).join("");

    $("towerLayer").innerHTML = state.nodes.map((tower) => {
      const cls = tower.team;
      const isSelected = tower.id === selected;
      const existingLink = selectedTower ? getRoute(selectedTower.id, tower.id, TEAM.BLUE) : null;
      const isConnectTarget = Boolean(selectedTower && tower.id !== selected && edgeExists(selectedTower.id, tower.id) && (selectedHasSpace || existingLink));
      const radius = 27 + Math.min(tower.level - 1, 7) * 1.4;
      const halo = radius + 17;
      return `<g class="tower-group ${cls}${isSelected ? " selected" : ""}${isConnectTarget ? " connect-target" : ""}" data-node="${tower.id}" tabindex="0" role="button" aria-label="${tower.name}, ${tower.units} units, ${ownerLabel(tower.team)}">
        <circle class="tower-halo" cx="${tower.x}" cy="${tower.y}" r="${halo}"/>
        <circle class="tower-ring" cx="${tower.x}" cy="${tower.y}" r="${radius + 7}"/>
        <circle class="tower-core" cx="${tower.x}" cy="${tower.y}" r="${radius}"/>
        <circle cx="${tower.x}" cy="${tower.y}" r="${radius - 7}" fill="none" stroke="#ffffff" stroke-opacity=".08"/>
        <text class="tower-number" x="${tower.x}" y="${tower.y + 1}">${fmt(tower.units)}</text>
        <text class="tower-name" x="${tower.x}" y="${tower.y + radius + 22}">${tower.name}</text>
        ${tower.team !== TEAM.NEUTRAL ? `<text class="tower-level" x="${tower.x}" y="${tower.y + radius + 34}">LV ${tower.level}</text>` : ""}
        <circle class="tower-hit" data-node="${tower.id}" pointer-events="all" cx="${tower.x}" cy="${tower.y}" r="${halo + 6}"/>
      </g>`;
    }).join("");

    updateHud();
    updateTowerDetail();
  }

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
    $("detailUnits").textContent = fmt(tower.units);
    $("detailRate").textContent = tower.team === TEAM.NEUTRAL ? "—" : `${(1000 / productionMs(tower)).toFixed(1)} / sec`;
    const linksUsed = outgoingRoutes(tower, tower.team).length;
    const linkLimit = maxOutgoingLinks(tower);
    $("detailLinks").textContent = `${linksUsed} / ${linkLimit}`;
    const xp = tower.level >= MAX_TOWER_LEVEL ? 10 : tower.xp % 10;
    $("upgradeText").textContent = tower.level >= MAX_TOWER_LEVEL ? "MAX LEVEL" : `${xp} / 10`;
    $("upgradeBar").style.width = `${tower.level >= MAX_TOWER_LEVEL ? 100 : xp * 10}%`;
    $("upgradeHint").textContent = tower.level >= MAX_TOWER_LEVEL
      ? "MAX LEVEL · PASS-THROUGH RELAY · incoming friendly units flow to another connected tower."
      : tower.level >= 30
        ? "Level 30+: up to 3 outgoing links. Level 60 unlocks pass-through relaying."
        : tower.level >= 20
          ? "Level 20+: up to 2 outgoing links. Level 30 unlocks a third."
          : "Every 10 generated or received friendly units adds a level. Level 20 unlocks a second link.";
  }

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
    $("boardTip").textContent = "Tap a blue tower, then tap one of its glowing neighbours to link it.";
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

  function switchPlayer() {
    if (state && !gameEnded) saveProgress();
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
  }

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

  function init() {
    svgDecor();
    wireEvents();
    const lastPlayer = localStorage.getItem("towerlink.lastPlayer");
    if (lastPlayer) $("playerInput").value = lastPlayer;
    showScreen("welcome");
  }

  init();
})();
