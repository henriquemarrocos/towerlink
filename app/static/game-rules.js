/**
 * Pure game-rule functions shared by the browser game and automated tests.
 *
 * A "pure" rule function calculates a result from its arguments. It does not
 * read the DOM, draw anything, make network requests or modify the live board.
 * That makes these rules predictable and easy to test with Node.js.
 *
 * The browser loads this file before game.js. Node tests can also load it with
 * require('../app/static/game-rules.js'). The small wrapper at the bottom makes
 * the same functions available in both places.
 *
 * Core rules live here rather than being duplicated across the interface:
 * - Tower strength is its level and is clamped between 1 and 60.
 * - An unconnected owned tower can grow; a connected tower does not passively grow.
 * - Friendly arrivals increase level up to 60; overflow passes through immediately.
 * - Enemy arrivals reduce level or capture the tower.
 * - Levels 20 and 30 unlock the second and third outgoing links.
 * - Dispatch creates one new soldier for every active route without reducing
 *   the source tower's level. Level-60 arrivals are forwarded immediately.
 * - Same-team pairs keep only their newest route direction; enemy pairs can
 *   keep one route per team so attacks and counterattacks can flow together.
 * - The rival AI plans routes for every red tower and fills all currently
 *   available outgoing slots, including the second and third links unlocked
 *   at levels 20 and 30.
 */
(function attachTowerlinkRules(root, factory) {
  const rules = factory();
  if (typeof module === "object" && module.exports) module.exports = rules;
  if (root) root.TowerlinkRules = rules;
})(typeof globalThis !== "undefined" ? globalThis : this, function createTowerlinkRules() {
  "use strict";

  const MAX_TOWER_LEVEL = 60;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  // Tower level is also its strength. There is no separate soldier stockpile.
  /** Convert a level-like value to a whole number from 1 through 60. */
  function normalizeLevel(level) {
    return clamp(Math.floor(Number(level) || 1), 1, MAX_TOWER_LEVEL);
  }

  /** True only when a tower has no incoming/outgoing link and is below 60. */
  function shouldGrowIdleTower(level, hasConnection) {
    return !Boolean(hasConnection) && normalizeLevel(level) < MAX_TOWER_LEVEL;
  }

  /** Add growth ticks to an idle tower, stopping exactly at level 60. */
  function growIdleLevel(level, ticks = 1) {
    const current = normalizeLevel(level);
    const count = Math.max(0, Math.floor(Number(ticks) || 0));
    return Math.min(MAX_TOWER_LEVEL, current + count);
  }

  /**
   * Apply a friendly arrival. Any amount that cannot fit below level 60 is
   * returned as relayUnits so a maximum-level tower can forward it onward.
   */
  function applyFriendlyArrival(level, arrivingUnits) {
    const current = normalizeLevel(level);
    const incoming = Math.max(0, Math.floor(Number(arrivingUnits) || 0));
    const accepted = Math.min(incoming, MAX_TOWER_LEVEL - current);
    return {
      level: current + accepted,
      accepted,
      relayUnits: incoming - accepted,
    };
  }

  /**
   * Apply an enemy arrival. A smaller attack lowers the current level; an
   * attack equal to or larger than the level captures the tower.
   */
  function applyAttack(level, arrivingUnits) {
    const current = normalizeLevel(level);
    const incoming = Math.max(0, Math.floor(Number(arrivingUnits) || 0));
    if (incoming >= current) {
      return { captured: true, level: normalizeLevel(incoming - current || 1) };
    }
    return { captured: false, level: current - incoming };
  }

  /** Return the number of outgoing links unlocked by the tower's level. */
  function maxOutgoingLinks(level) {
    const safeLevel = normalizeLevel(level);
    if (safeLevel >= 30) return 3;
    if (safeLevel >= 20) return 2;
    return 1;
  }

  /** Check whether another outgoing route can be added at this level. */
  function canAddLink(level, currentLinkCount) {
    return Math.max(0, Math.floor(Number(currentLinkCount) || 0)) < maxOutgoingLinks(level);
  }

  /**
   * Distribute one team's starting strength across the opposing team's
   * starting towers.
   *
   * Campaign levels 5 and 6 use this to stop the red side starting with a much
   * larger total strength than blue. The total of all source-team tower levels
   * is split as evenly as possible between the target-team towers. Any
   * remainder is assigned one point at a time to the first target towers in
   * map order. For example, 27 blue strength across two red towers becomes
   * 14 and 13; 30 across three becomes 10, 10 and 10.
   *
   * Neutral towers and source-team towers are unchanged. The input array and
   * its tower objects are not modified. If either team is missing, the
   * original starting values are returned as shallow copies.
   */
  function balanceStartingTeamStrength(towers, sourceTeam = "blue", targetTeam = "red") {
    const safeTowers = Array.isArray(towers) ? towers : [];
    const copiedTowers = safeTowers.map((tower) => ({ ...tower }));
    const sourceTotal = copiedTowers
      .filter((tower) => tower.team === sourceTeam)
      .reduce((sum, tower) => sum + normalizeLevel(tower.level ?? tower.units), 0);
    const targetIndexes = copiedTowers
      .map((tower, index) => tower.team === targetTeam ? index : -1)
      .filter((index) => index >= 0);

    if (!sourceTotal || targetIndexes.length === 0) return copiedTowers;

    // Each tower must start at level 1 or higher. In normal campaign maps the
    // source strength is greater than the number of target towers, so this
    // minimum does not change the total distributed strength.
    const distributableTotal = Math.max(sourceTotal, targetIndexes.length);
    const baseLevel = Math.floor(distributableTotal / targetIndexes.length);
    const remainder = distributableTotal % targetIndexes.length;

    targetIndexes.forEach((towerIndex, position) => {
      const balancedLevel = baseLevel + (position < remainder ? 1 : 0);
      copiedTowers[towerIndex].level = normalizeLevel(balancedLevel);
      // `units` is retained as a compatibility mirror of the tower's level.
      copiedTowers[towerIndex].units = copiedTowers[towerIndex].level;
    });

    return copiedTowers;
  }

  /**
   * Plan the rival AI's missing outgoing connections for every eligible tower.
   *
   * Earlier versions made only one expansion choice each time the AI timer
   * fired. That could leave a level-20 tower using only one of its two links,
   * or a level-30 tower using only one or two of its three links. This planner
   * scans every owned tower and fills every currently available slot in one
   * planning pass.
   *
   * The planner does not modify the live game. It returns route objects for
   * game.js to install using setLatestRoute(), which applies the normal route
   * and in-flight-soldier rules.
   *
   * Target preference:
   * 1. Enemy towers (attack the player first), preferring weaker targets.
   * 2. Neutral towers (capture more of the map), preferring weaker targets.
   * 3. Friendly towers (build a support/relay network when no better target is
   *    available).
   *
   * A tower pair that already has a route from this AI team in either
   * direction is considered occupied. This prevents the AI from creating a
   * same-team two-way loop. An opposing team's route does NOT block an AI
   * counterattack, so enemy pairs can still carry traffic in both directions.
   *
   * @param {object} options Planning inputs.
   * @param {Array} options.towers All towers on the current map.
   * @param {Array} options.edges All allowed neighbour pairs.
   * @param {Array} options.routes Routes already active on the map.
   * @param {string} [options.team='red'] Team controlled by the AI.
   * @param {number} [options.now=0] Current time in milliseconds.
   * @param {number} [options.minimumSourceLevel=1] Minimum level to start routes.
   * @returns {Array<{from:number,to:number,team:string,nextSendAt:number}>} New routes.
   */
  function planAiConnections({
    towers = [],
    edges = [],
    routes = [],
    team = 'red',
    now = 0,
    minimumSourceLevel = 1,
  } = {}) {
    if (!Array.isArray(towers) || !Array.isArray(edges)) return [];

    const safeRoutes = Array.isArray(routes) ? routes.slice() : [];
    const plannedRoutes = [];
    const towerById = new Map(towers.map((tower) => [Number(tower?.id), tower]));
    const safeNow = Number.isFinite(Number(now)) ? Number(now) : 0;
    const minimumLevel = Math.max(1, Math.floor(Number(minimumSourceLevel) || 1));

    // A same-team connection uses the whole tower pair, regardless of which
    // endpoint is currently sending. An enemy route is allowed to coexist.
    function pairAlreadyUsedByAi(fromId, toId) {
      return safeRoutes.concat(plannedRoutes).some((route) =>
        String(route?.team || '') === String(team)
        && ((Number(route?.from) === fromId && Number(route?.to) === toId)
          || (Number(route?.from) === toId && Number(route?.to) === fromId)));
    }

    function outgoingCount(sourceId) {
      return safeRoutes.concat(plannedRoutes).filter((route) =>
        Number(route?.from) === sourceId && String(route?.team || '') === String(team)).length;
    }

    // Process stronger towers first. All towers are considered, not just the
    // single strongest tower, so one busy base cannot starve another base.
    const sources = towers
      .filter((tower) => tower && String(tower.team) === String(team)
        && normalizeLevel(tower.level ?? tower.units) >= minimumLevel)
      .slice()
      .sort((a, b) => normalizeLevel(b.level ?? b.units) - normalizeLevel(a.level ?? a.units)
        || Number(a.id) - Number(b.id));

    for (const source of sources) {
      const sourceId = Number(source.id);
      let openSlots = maxOutgoingLinks(source.level ?? source.units) - outgoingCount(sourceId);
      if (openSlots <= 0) continue;

      // Read the map as an undirected neighbour list, while active routes stay
      // directional. Duplicate map edges cannot create duplicate targets.
      const neighbourIds = new Set();
      for (const edge of edges) {
        const from = Number(edge?.from);
        const to = Number(edge?.to);
        if (from === sourceId && towerById.has(to)) neighbourIds.add(to);
        else if (to === sourceId && towerById.has(from)) neighbourIds.add(from);
      }

      const candidates = [...neighbourIds]
        .filter((targetId) => targetId !== sourceId && !pairAlreadyUsedByAi(sourceId, targetId))
        .map((targetId) => towerById.get(targetId))
        .filter(Boolean)
        .sort((a, b) => {
          const priority = (tower) => tower.team === team ? 0 : tower.team === 'neutral' ? 1 : 2;
          const priorityDifference = priority(b) - priority(a);
          if (priorityDifference) return priorityDifference;
          return normalizeLevel(a.level ?? a.units) - normalizeLevel(b.level ?? b.units)
            || Number(a.id) - Number(b.id);
        });

      for (const target of candidates) {
        if (openSlots <= 0) break;
        const targetId = Number(target.id);
        // Re-check after every planned route. This also protects against a
        // future change that might add the same edge twice to the map data.
        if (pairAlreadyUsedByAi(sourceId, targetId)) continue;
        const newRoute = {
          from: sourceId,
          to: targetId,
          team: String(team),
          nextSendAt: safeNow + 350,
        };
        plannedRoutes.push(newRoute);
        openSlots -= 1;
      }
    }

    return plannedRoutes;
  }

  /**
   * Keep the newest route direction for each pair AND sending team.
   *
   * The sending team's identity is stored on every route. This creates the
   * distinction the game needs:
   *
   * - Same-team pair: both possible directions have the same team value, so
   *   the newest route wins and the old opposite direction is removed.
   * - Enemy pair: A -> B is sent by one team and B -> A by the other team.
   *   Those two routes have different team values and are both allowed.
   *
   * Route arrays are stored in creation order. The latest entry for a given
   * unordered tower pair and sending team wins. Invalid/self routes are
   * ignored; the live game separately validates ownership and map adjacency.
   */
  function keepLatestRoutePerPair(routes) {
    if (!Array.isArray(routes)) return [];
    const latestByPairAndTeam = new Map();
    routes.forEach((route, index) => {
      const from = Number(route?.from);
      const to = Number(route?.to);
      if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return;
      const pairKey = from < to ? `${from}:${to}` : `${to}:${from}`;
      const teamKey = String(route?.team || "unknown");
      latestByPairAndTeam.set(`${pairKey}:${teamKey}`, { route, index });
    });
    return [...latestByPairAndTeam.values()]
      .sort((a, b) => a.index - b.index)
      .map(({ route }) => route);
  }

  /**
   * Cancel flights travelling in a same-team direction that has been replaced.
   * The team check is important: when blue attacks red, red must still be able
   * to send its own soldiers back toward blue at the same time.
   */
  function removeReverseDirectionFlights(flights, newRoute) {
    if (!Array.isArray(flights)) return [];
    const from = Number(newRoute?.from);
    const to = Number(newRoute?.to);
    const team = String(newRoute?.team || "");
    return flights.filter((flight) => !(
      Number(flight?.from) === to
      && Number(flight?.to) === from
      && String(flight?.team || "") === team
    ));
  }

  /**
   * Install the latest route for one sender team on a tower pair.
   *
   * A same-team reversal replaces the previous route and cancels its in-flight
   * soldiers. An enemy pair may have both A -> B and B -> A at once because
   * those routes belong to different sending teams. Routes on other pairs are
   * never changed.
   */
  function replaceRouteForPair(routes, flights, newRoute) {
    const from = Number(newRoute?.from);
    const to = Number(newRoute?.to);
    const team = String(newRoute?.team || "");
    const currentRoutes = Array.isArray(routes) ? routes : [];
    // Only routes created by this same sending team participate in the
    // replacement rule. The opponent's reverse route is deliberately kept.
    const previousRoutes = currentRoutes.filter((route) =>
      ((Number(route?.from) === from && Number(route?.to) === to)
        || (Number(route?.from) === to && Number(route?.to) === from))
      && String(route?.team || "") === team);
    const directionWasReversed = previousRoutes.some((route) =>
      Number(route.from) === to && Number(route.to) === from);
    const nextRoutes = currentRoutes.filter((route) => !(
      ((Number(route?.from) === from && Number(route?.to) === to)
        || (Number(route?.from) === to && Number(route?.to) === from))
      && String(route?.team || "") === team
    ));
    nextRoutes.push(newRoute);
    return {
      routes: nextRoutes,
      flights: directionWasReversed
        ? removeReverseDirectionFlights(flights, newRoute)
        : (Array.isArray(flights) ? flights : []),
      replaced: previousRoutes.length > 0,
      directionWasReversed,
      preservedOpposingTeamRoute: currentRoutes.some((route) =>
        ((Number(route?.from) === from && Number(route?.to) === to)
          || (Number(route?.from) === to && Number(route?.to) === from))
        && String(route?.team || "") !== team),
    };
  }

  /*
   * Every connected tower creates one new soldier for EACH active route on a
   * normal dispatch beat. These are generated troops; they do not reduce the
   * tower's level. Level-60 incoming soldiers use planImmediateRelay() below
   * and are never stored for a later beat.
   */
  /**
   * Plan a normal production beat for one connected tower.
   *
   * Each active route receives one generated soldier at the same time. This
   * function does not consume the source tower's level or store incoming
   * soldiers. The same next-send time is applied to every route so a tower
   * with two or three links dispatches them together.
   */
  function planDispatch({ sourceId, routes = [], cursor = 0, now = 0, intervalMs = 1000 }) {
    if (!Array.isArray(routes) || routes.length === 0) return null;
    if (!routes.some((route) => Number(route.nextSendAt) <= now)) return null;

    const start = ((Math.floor(Number(cursor) || 0) % routes.length) + routes.length) % routes.length;
    const orderedIndexes = routes.map((_, index) => (start + index) % routes.length);
    const dispatches = orderedIndexes.map((routeIndex) => ({
      routeIndex,
      units: 1,
      visited: [Number(sourceId)],
    }));

    return {
      dispatches,
      nextSendAt: now + Math.max(100, Number(intervalMs) || 1000),
      nextCursor: (start + 1) % routes.length,
    };
  }

  /**
   * Plan an immediate pass-through for soldiers arriving at a level-60 tower.
   *
   * This helper is deliberately stateless: it accepts only the soldiers that
   * arrived in the current simulation tick. It has no queue or saved balance,
   * so soldiers that arrive while there is no safe outgoing route are dropped
   * rather than being accumulated and released later in a huge batch.
   *
   * If there are multiple eligible outgoing routes, the incoming soldiers are
   * distributed as evenly as possible across them. The total number sent is
   * always exactly the number received (never multiplied). A route is eligible
   * only when its destination is not already in the packet's visited path.
   */
  function planImmediateRelay({ sourceId, arrivingUnits, visited = [], routes = [], cursor = 0 }) {
    const incoming = clamp(Math.floor(Number(arrivingUnits) || 0), 0, 500);
    const baseVisited = [...new Set([
      ...(Array.isArray(visited) ? visited.map(Number).filter(Number.isInteger) : []),
      Number(sourceId),
    ])];
    const emptyResult = {
      dispatches: [],
      forwardedUnits: 0,
      droppedUnits: incoming,
      nextCursor: Math.max(0, Math.floor(Number(cursor) || 0)),
    };
    if (incoming <= 0 || !Array.isArray(routes) || routes.length === 0) return emptyResult;

    const routeCount = routes.length;
    const start = ((Math.floor(Number(cursor) || 0) % routeCount) + routeCount) % routeCount;
    const eligibleIndexes = routes
      .map((route, index) => ({ route, index }))
      .filter(({ route }) => {
        const destination = Number(route?.to);
        return Number.isInteger(destination)
          && destination !== Number(sourceId)
          && !baseVisited.includes(destination);
      })
      .map(({ index }) => index)
      .sort((a, b) => ((a - start + routeCount) % routeCount) - ((b - start + routeCount) % routeCount));

    if (eligibleIndexes.length === 0) return emptyResult;

    // Allocate every incoming soldier once. Round-robin distribution prevents
    // one route from receiving the entire batch when several exits are open.
    const allocations = new Map();
    for (let soldier = 0; soldier < incoming; soldier += 1) {
      const routeIndex = eligibleIndexes[soldier % eligibleIndexes.length];
      allocations.set(routeIndex, (allocations.get(routeIndex) || 0) + 1);
    }

    const dispatches = [...allocations.entries()].map(([routeIndex, units]) => ({
      routeIndex,
      units,
      visited: baseVisited,
    }));
    const forwardedUnits = dispatches.reduce((sum, dispatch) => sum + dispatch.units, 0);
    const lastRouteIndex = eligibleIndexes[(incoming - 1) % eligibleIndexes.length];

    return {
      dispatches,
      forwardedUnits,
      droppedUnits: incoming - forwardedUnits,
      nextCursor: (lastRouteIndex + 1) % routeCount,
    };
  }


  /**
   * Add a flight created during this simulation tick, merging it with another
   * same-tick flight on the exact same route when one already exists.
   *
   * This is how a tower can show/send its own new soldier plus soldiers that
   * arrived at that same tick as one visible group. The tick identifier stops
   * this from becoming a stockpile: flights from earlier ticks are never
   * merged, even when they use the same route.
   */
  function addOrMergeSameTickFlight(flights, newFlight, tickId) {
    const nextFlights = Array.isArray(flights) ? flights.slice() : [];
    const newFrom = Number(newFlight?.from);
    const newTo = Number(newFlight?.to);
    const newTeam = String(newFlight?.team || "");
    const newUnits = clamp(Math.floor(Number(newFlight?.units) || 1), 1, 500);
    const newVisited = Array.isArray(newFlight?.visited) ? newFlight.visited.map(Number) : [newFrom];
    const existingIndex = nextFlights.findIndex((flight) =>
      Number(flight?.createdAtTick) === Number(tickId)
      && Number(flight?.from) === newFrom
      && Number(flight?.to) === newTo
      && String(flight?.team || "") === newTeam);

    if (existingIndex < 0) {
      nextFlights.push({ ...newFlight, units: newUnits, visited: [...new Set(newVisited)].slice(0, 20), createdAtTick: tickId });
      return nextFlights;
    }

    const existing = nextFlights[existingIndex];
    const existingUnits = clamp(Math.floor(Number(existing.units) || 1), 1, 500);
    nextFlights[existingIndex] = {
      ...existing,
      units: Math.min(500, existingUnits + newUnits),
      visited: [...new Set([
        ...(Array.isArray(existing.visited) ? existing.visited.map(Number) : []),
        ...newVisited,
      ])].slice(0, 20),
    };
    return nextFlights;
  }

  /**
   * Convert saved flight sizes while upgrading an old saved game.
   *
   * In save version 4, level-60 towers could accumulate relay packets for
   * a long time and later save them as one oversized flight. A normal generated
   * flight from such a tower contained exactly one soldier. On the first load
   * after this fix, reduce an old level-60 flight to that one generated soldier
   * so a historic relay backlog cannot still hit a tower as (for example) 276.
   * Current version-5 flights keep their saved size because they represent an
   * immediate pass-through packet from a particular arrival tick.
   */
  function normalizeSavedFlightUnits(units, sourceLevel, saveVersion) {
    const safeUnits = clamp(Math.floor(Number(units) || 1), 1, 500);
    const version = Math.max(0, Math.floor(Number(saveVersion) || 0));
    if (version === 4 && normalizeLevel(sourceLevel) >= MAX_TOWER_LEVEL && safeUnits > 1) return 1;
    return safeUnits;
  }

  return Object.freeze({
    MAX_TOWER_LEVEL,
    normalizeLevel,
    shouldGrowIdleTower,
    growIdleLevel,
    applyFriendlyArrival,
    applyAttack,
    maxOutgoingLinks,
    canAddLink,
    balanceStartingTeamStrength,
    planAiConnections,
    keepLatestRoutePerPair,
    removeReverseDirectionFlights,
    replaceRouteForPair,
    planDispatch,
    planImmediateRelay,
    addOrMergeSameTickFlight,
    normalizeSavedFlightUnits,
  });
});
