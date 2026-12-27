/* Deterministic Towerlink mechanics shared by the browser game and Node tests. */
(function attachTowerlinkRules(root, factory) {
  const rules = factory();
  if (typeof module === "object" && module.exports) module.exports = rules;
  if (root) root.TowerlinkRules = rules;
})(typeof globalThis !== "undefined" ? globalThis : this, function createTowerlinkRules() {
  "use strict";

  const MAX_TOWER_LEVEL = 60;
  const MAX_TOWER_XP = (MAX_TOWER_LEVEL - 1) * 10;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function normalizeProgress(level, xp) {
    const safeLevel = clamp(Math.floor(Number(level) || 1), 1, MAX_TOWER_LEVEL);
    let safeXp = clamp(Math.floor(Number(xp) || 0), 0, MAX_TOWER_XP);
    safeXp = Math.max(safeXp, (safeLevel - 1) * 10);
    if (safeLevel >= MAX_TOWER_LEVEL || safeXp >= MAX_TOWER_XP) {
      return { level: MAX_TOWER_LEVEL, xp: MAX_TOWER_XP };
    }
    return {
      level: clamp(1 + Math.floor(safeXp / 10), 1, MAX_TOWER_LEVEL),
      xp: safeXp,
    };
  }

  function maxOutgoingLinks(level) {
    const safeLevel = clamp(Math.floor(Number(level) || 1), 1, MAX_TOWER_LEVEL);
    if (safeLevel >= 30) return 3;
    if (safeLevel >= 20) return 2;
    return 1;
  }

  function canAddLink(level, currentLinkCount) {
    return Math.max(0, Math.floor(Number(currentLinkCount) || 0)) < maxOutgoingLinks(level);
  }

  /*
   * Schedule a whole source tower at once. If at least one outgoing link is
   * due, every link gets a dispatch opportunity on that same beat. This avoids
   * consuming the source's last unit on the first link and starving the second.
   * Relay packets are combined with the tower's own unit(s) into one flight per
   * destination. Packets cannot be sent back to a tower already in their path.
   */
  function planDispatch({ sourceId, sourceUnits, relayPackets = [], routes = [], cursor = 0, now = 0, intervalMs = 1000 }) {
    if (!Array.isArray(routes) || routes.length === 0) return null;
    if (!routes.some((route) => Number(route.nextSendAt) <= now)) return null;

    const start = ((Math.floor(Number(cursor) || 0) % routes.length) + routes.length) % routes.length;
    const orderedIndexes = routes.map((_, index) => (start + index) % routes.length);
    const dispatchByIndex = new Map();
    for (const index of orderedIndexes) {
      dispatchByIndex.set(index, { routeIndex: index, units: 0, visited: new Set([Number(sourceId)]) });
    }

    let unitsLeft = Math.max(0, Math.floor(Number(sourceUnits) || 0));
    const ownUnitsToSend = Math.min(unitsLeft, routes.length);
    for (let i = 0; i < ownUnitsToSend; i += 1) {
      const index = orderedIndexes[i];
      dispatchByIndex.get(index).units += 1;
      unitsLeft -= 1;
    }

    const packetsLeft = [];
    for (const rawPacket of Array.isArray(relayPackets) ? relayPackets : []) {
      const packetUnits = Math.max(1, Math.floor(Number(rawPacket?.units) || 1));
      const visited = [...new Set([...(Array.isArray(rawPacket?.visited) ? rawPacket.visited.map(Number) : []), Number(sourceId)])];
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
    const dispatches = [...dispatchByIndex.values()]
      .filter((dispatch) => dispatch.units > 0)
      .map((dispatch) => ({
        routeIndex: dispatch.routeIndex,
        units: dispatch.units,
        visited: [...dispatch.visited],
      }));

    return {
      unitsLeft,
      relayPacketsLeft: packetsLeft,
      dispatches,
      nextSendAt,
      nextCursor: (start + 1) % routes.length,
    };
  }

  return Object.freeze({
    MAX_TOWER_LEVEL,
    MAX_TOWER_XP,
    normalizeProgress,
    maxOutgoingLinks,
    canAddLink,
    planDispatch,
  });
});
