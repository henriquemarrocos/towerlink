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
 * - Friendly arrivals increase level up to 60; overflow becomes relay traffic.
 * - Enemy arrivals reduce level or capture the tower.
 * - Levels 20 and 30 unlock the second and third outgoing links.
 * - Dispatch creates one new soldier for every active route without reducing
 *   the source tower's level. Level-60 relay packets are added to those flights.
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
   * Keep only the most recently created route between each pair of towers.
   *
   * A map edge is undirected, but an active route is one-way. For example,
   * [A -> B, B -> A] means the player changed the direction; only B -> A
   * should remain. Route arrays are stored in creation order, so the later
   * entry wins. The returned routes keep the order of their winning entries.
   * Invalid/self routes are ignored here; the game also validates ownership
   * and map adjacency before accepting routes.
   */
  function keepLatestRoutePerPair(routes) {
    if (!Array.isArray(routes)) return [];
    const latestByPair = new Map();
    routes.forEach((route, index) => {
      const from = Number(route?.from);
      const to = Number(route?.to);
      if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return;
      const pairKey = from < to ? `${from}:${to}` : `${to}:${from}`;
      latestByPair.set(pairKey, { route, index });
    });
    return [...latestByPair.values()]
      .sort((a, b) => a.index - b.index)
      .map(({ route }) => route);
  }

  /**
   * Cancel soldier groups travelling along the direction being replaced.
   * When a new route is B -> A, an existing A -> B flight is removed. Flights
   * going B -> A or travelling on other tower pairs are left untouched.
   */
  function removeReverseDirectionFlights(flights, newRoute) {
    if (!Array.isArray(flights)) return [];
    const from = Number(newRoute?.from);
    const to = Number(newRoute?.to);
    return flights.filter((flight) =>
      !(Number(flight?.from) === to && Number(flight?.to) === from));
  }

  /**
   * Replace the active direction for one tower pair and clean up old flights.
   * This is the full rule used by the player and rival AI when making a new
   * connection. Other tower pairs keep their current routes and flights.
   */
  function replaceRouteForPair(routes, flights, newRoute) {
    const from = Number(newRoute?.from);
    const to = Number(newRoute?.to);
    const currentRoutes = Array.isArray(routes) ? routes : [];
    const previousRoutes = currentRoutes.filter((route) =>
      (Number(route?.from) === from && Number(route?.to) === to)
      || (Number(route?.from) === to && Number(route?.to) === from));
    const directionWasReversed = previousRoutes.some((route) =>
      Number(route.from) === to && Number(route.to) === from);
    const nextRoutes = currentRoutes.filter((route) =>
      !((Number(route?.from) === from && Number(route?.to) === to)
        || (Number(route?.from) === to && Number(route?.to) === from)));
    nextRoutes.push(newRoute);
    return {
      routes: nextRoutes,
      flights: directionWasReversed
        ? removeReverseDirectionFlights(flights, newRoute)
        : (Array.isArray(flights) ? flights : []),
      replaced: previousRoutes.length > 0,
      directionWasReversed,
    };
  }

  /*
   * Every connected tower creates one outgoing soldier for EACH active route
   * on a dispatch beat. These are generated troops, not removed from tower
   * level/strength. At level 60, queued friendly arrivals are bundled into an
   * outgoing flight as well. Each relay packet avoids destinations already
   * present in its path so packets cannot circulate forever.
   */
  /**
   * Plan one dispatch beat for a connected tower.
   *
   * The returned object describes flights to create; it does not edit the
   * source tower or consume its level. Each active route receives one newly
   * generated soldier. Relay packets are then added to an eligible route,
   * spreading packets across routes and excluding destinations already visited.
   * If a packet has no safe route, it is returned in relayPacketsLeft to wait
   * for a later connection. ``nextSendAt`` is shared by all routes so a tower
   * with two or three links dispatches those links on the same beat.
   */
  function planDispatch({ sourceId, relayPackets = [], routes = [], cursor = 0, now = 0, intervalMs = 1000 }) {
    if (!Array.isArray(routes) || routes.length === 0) return null;
    if (!routes.some((route) => Number(route.nextSendAt) <= now)) return null;

    const start = ((Math.floor(Number(cursor) || 0) % routes.length) + routes.length) % routes.length;
    const orderedIndexes = routes.map((_, index) => (start + index) % routes.length);
    const dispatchByIndex = new Map();

    // One newly generated soldier per outgoing route, on the same beat.
    for (const index of orderedIndexes) {
      dispatchByIndex.set(index, {
        routeIndex: index,
        units: 1,
        visited: new Set([Number(sourceId)]),
      });
    }

    const packetsLeft = [];
    for (const rawPacket of Array.isArray(relayPackets) ? relayPackets : []) {
      const packetUnits = Math.max(1, Math.floor(Number(rawPacket?.units) || 1));
      const visited = [...new Set([
        ...(Array.isArray(rawPacket?.visited) ? rawPacket.visited.map(Number) : []),
        Number(sourceId),
      ])];
      const candidates = orderedIndexes
        .filter((index) => !visited.includes(Number(routes[index].to)))
        .sort((a, b) => {
          const loadA = dispatchByIndex.get(a).units;
          const loadB = dispatchByIndex.get(b).units;
          return loadA - loadB || orderedIndexes.indexOf(a) - orderedIndexes.indexOf(b);
        });

      if (!candidates.length) {
        packetsLeft.push({ units: packetUnits, visited });
        continue;
      }

      const selected = dispatchByIndex.get(candidates[0]);
      selected.units += packetUnits;
      for (const id of visited) selected.visited.add(id);
    }

    const nextSendAt = now + Math.max(100, Number(intervalMs) || 1000);
    const dispatches = [...dispatchByIndex.values()].map((dispatch) => ({
      routeIndex: dispatch.routeIndex,
      units: dispatch.units,
      visited: [...dispatch.visited],
    }));

    return {
      dispatches,
      relayPacketsLeft: packetsLeft,
      nextSendAt,
      nextCursor: (start + 1) % routes.length,
    };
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
    keepLatestRoutePerPair,
    removeReverseDirectionFlights,
    replaceRouteForPair,
    planDispatch,
  });
});
