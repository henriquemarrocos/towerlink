/**
 * Regression tests for the pure rules in app/static/game-rules.js.
 *
 * Run from the project folder with:
 *     node --test tests/game-rules.test.cjs
 *
 * These tests intentionally avoid starting the web server or browser. They
 * check that the most important economy/dispatch rules remain predictable.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../app/static/game-rules.js');

test('tower level is also its strength and is always capped at 60', () => {
  assert.equal(Rules.normalizeLevel(61), 60);
  assert.equal(Rules.normalizeLevel(999), 60);
  assert.equal(Rules.normalizeLevel(18), 18);
  assert.equal(Rules.normalizeLevel(0), 1);
});

test('only towers with no incoming or outgoing connection grow passively', () => {
  assert.equal(Rules.shouldGrowIdleTower(18, false), true);
  assert.equal(Rules.shouldGrowIdleTower(18, true), false);
  assert.equal(Rules.shouldGrowIdleTower(60, false), false);
});

test('an unconnected tower grows one level per tick but never passes level 60', () => {
  assert.equal(Rules.growIdleLevel(18, 1), 19);
  assert.equal(Rules.growIdleLevel(18, 2), 20);
  assert.equal(Rules.growIdleLevel(59, 1), 60);
  assert.equal(Rules.growIdleLevel(60, 10), 60);
});

test('friendly reinforcements raise tower level, with overflow becoming relay traffic at 60', () => {
  assert.deepEqual(Rules.applyFriendlyArrival(18, 1), {
    level: 19, accepted: 1, relayUnits: 0,
  });
  assert.deepEqual(Rules.applyFriendlyArrival(59, 3), {
    level: 60, accepted: 1, relayUnits: 2,
  });
  assert.deepEqual(Rules.applyFriendlyArrival(60, 4), {
    level: 60, accepted: 0, relayUnits: 4,
  });
});

test('enemy attacks reduce tower level and capture it when the attack meets its level', () => {
  assert.deepEqual(Rules.applyAttack(18, 1), { captured: false, level: 17 });
  assert.deepEqual(Rules.applyAttack(18, 18), { captured: true, level: 1 });
  assert.deepEqual(Rules.applyAttack(18, 23), { captured: true, level: 5 });
});

test('link capacity unlocks exactly at levels 20 and 30', () => {
  assert.equal(Rules.maxOutgoingLinks(19), 1);
  assert.equal(Rules.maxOutgoingLinks(20), 2);
  assert.equal(Rules.maxOutgoingLinks(29), 2);
  assert.equal(Rules.maxOutgoingLinks(30), 3);
  assert.equal(Rules.maxOutgoingLinks(60), 3);
  assert.equal(Rules.canAddLink(20, 1), true);
  assert.equal(Rules.canAddLink(20, 2), false);
  assert.equal(Rules.canAddLink(30, 2), true);
});

test('connected level-20 tower dispatches one soldier on BOTH routes without consuming its level', () => {
  const plan = Rules.planDispatch({
    sourceId: 0,
    routes: [
      { to: 1, nextSendAt: 100 },
      { to: 2, nextSendAt: 100 },
    ],
    now: 150,
    intervalMs: 900,
  });
  assert.ok(plan);
  assert.deepEqual(plan.dispatches.map((item) => [item.routeIndex, item.units]), [[0, 1], [1, 1]]);
  // planDispatch has no stock-decrement output: the game's tower level remains unchanged.
  assert.equal(plan.nextSendAt, 1050);
});


test('the newest route command is the only active direction for a tower pair', () => {
  const aToB = { from: 1, to: 2, team: 'blue', nextSendAt: 100 };
  const cToD = { from: 3, to: 4, team: 'red', nextSendAt: 110 };
  const bToA = { from: 2, to: 1, team: 'blue', nextSendAt: 120 };

  assert.deepEqual(
    Rules.keepLatestRoutePerPair([aToB, cToD, bToA]),
    [cToD, bToA],
  );
});

test('reversing a route replaces the old route and preserves unrelated tower pairs', () => {
  const oldRoute = { from: 1, to: 2, team: 'blue', nextSendAt: 100 };
  const otherRoute = { from: 2, to: 3, team: 'blue', nextSendAt: 110 };
  const newRoute = { from: 2, to: 1, team: 'blue', nextSendAt: 120 };
  const result = Rules.replaceRouteForPair(
    [oldRoute, otherRoute],
    [{ from: 1, to: 2, units: 1 }, { from: 2, to: 3, units: 1 }],
    newRoute,
  );

  assert.deepEqual(result.routes, [otherRoute, newRoute]);
  assert.deepEqual(result.flights, [{ from: 2, to: 3, units: 1 }]);
  assert.equal(result.replaced, true);
  assert.equal(result.directionWasReversed, true);
});

test('reversing a route cancels soldiers still travelling in the old direction only', () => {
  const flights = [
    { from: 1, to: 2, units: 2 }, // Superseded A -> B movement.
    { from: 2, to: 1, units: 1 }, // Already moving in the new B -> A direction.
    { from: 2, to: 3, units: 4 }, // Unrelated tower pair.
  ];

  assert.deepEqual(
    Rules.removeReverseDirectionFlights(flights, { from: 2, to: 1 }),
    [flights[1], flights[2]],
  );
});

test('level-60 relay bundles its own soldier plus an incoming friendly soldier', () => {
  const plan = Rules.planDispatch({
    sourceId: 1,
    relayPackets: [{ units: 1, visited: [0, 1] }],
    routes: [{ to: 2, nextSendAt: 100 }],
    now: 150,
    intervalMs: 560,
  });
  assert.ok(plan);
  assert.deepEqual(plan.dispatches, [{ routeIndex: 0, units: 2, visited: [1, 0] }]);
  assert.deepEqual(plan.relayPacketsLeft, []);
});

test('relay packets do not loop back to a tower already visited', () => {
  const plan = Rules.planDispatch({
    sourceId: 1,
    relayPackets: [{ units: 3, visited: [0, 1] }],
    routes: [{ to: 0, nextSendAt: 100 }],
    now: 150,
    intervalMs: 560,
  });
  assert.ok(plan);
  assert.deepEqual(plan.dispatches, [{ routeIndex: 0, units: 1, visited: [1] }]);
  assert.deepEqual(plan.relayPacketsLeft, [{ units: 3, visited: [0, 1] }]);
});

test('relay packets spread across available routes while own soldiers use every route', () => {
  const plan = Rules.planDispatch({
    sourceId: 0,
    relayPackets: [
      { units: 2, visited: [8, 0] },
      { units: 3, visited: [9, 0] },
    ],
    routes: [
      { to: 1, nextSendAt: 0 },
      { to: 2, nextSendAt: 0 },
    ],
    now: 1,
    intervalMs: 900,
  });
  assert.deepEqual(plan.dispatches.map((item) => item.units), [3, 4]);
  assert.deepEqual(plan.relayPacketsLeft, []);
});

test('all outgoing links dispatch together when the source beat arrives', () => {
  const plan = Rules.planDispatch({
    sourceId: 0,
    routes: [
      { to: 1, nextSendAt: 10 },
      { to: 2, nextSendAt: 1000 },
      { to: 3, nextSendAt: 1000 },
    ],
    now: 20,
    intervalMs: 800,
  });
  assert.ok(plan);
  assert.equal(plan.dispatches.length, 3);
  assert.deepEqual(plan.dispatches.map((item) => item.units), [1, 1, 1]);
  assert.equal(plan.nextSendAt, 820);
});
