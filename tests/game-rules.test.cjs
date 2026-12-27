const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../app/static/game-rules.js');

test('tower progress is permanently capped at level 60 and 590 XP', () => {
  assert.deepEqual(Rules.normalizeProgress(61, 9999), { level: 60, xp: 590 });
  assert.deepEqual(Rules.normalizeProgress(60, 590), { level: 60, xp: 590 });
  assert.deepEqual(Rules.normalizeProgress(59, 590), { level: 60, xp: 590 });
  assert.deepEqual(Rules.normalizeProgress(59, 589), { level: 59, xp: 589 });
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

test('level-20 tower dispatches one soldier on both outgoing links on the same beat', () => {
  const plan = Rules.planDispatch({
    sourceId: 0,
    sourceUnits: 2,
    routes: [
      { to: 1, nextSendAt: 100 },
      { to: 2, nextSendAt: 100 },
    ],
    now: 150,
    intervalMs: 900,
  });
  assert.ok(plan);
  assert.deepEqual(plan.dispatches.map((item) => [item.routeIndex, item.units]), [[0, 1], [1, 1]]);
  assert.equal(plan.unitsLeft, 0);
  assert.equal(plan.nextSendAt, 1050);
});

test('level-60 relay bundles one own soldier with one received soldier', () => {
  const plan = Rules.planDispatch({
    sourceId: 1,
    sourceUnits: 1,
    relayPackets: [{ units: 1, visited: [0, 1] }],
    routes: [{ to: 2, nextSendAt: 100 }],
    now: 150,
    intervalMs: 560,
  });
  assert.ok(plan);
  assert.deepEqual(plan.dispatches, [{ routeIndex: 0, units: 2, visited: [1, 0] }]);
  assert.equal(plan.unitsLeft, 0);
  assert.deepEqual(plan.relayPacketsLeft, []);
});

test('relay packets do not loop back to a tower already visited', () => {
  const plan = Rules.planDispatch({
    sourceId: 1,
    sourceUnits: 0,
    relayPackets: [{ units: 3, visited: [0, 1] }],
    routes: [{ to: 0, nextSendAt: 100 }],
    now: 150,
    intervalMs: 560,
  });
  assert.ok(plan);
  assert.deepEqual(plan.dispatches, []);
  assert.deepEqual(plan.relayPacketsLeft, [{ units: 3, visited: [0, 1] }]);
});

test('a source with two links synchronizes them when its next dispatch beat arrives', () => {
  const plan = Rules.planDispatch({
    sourceId: 0,
    sourceUnits: 4,
    routes: [
      { to: 1, nextSendAt: 10 },
      { to: 2, nextSendAt: 1000 },
    ],
    now: 20,
    intervalMs: 800,
  });
  assert.ok(plan);
  assert.equal(plan.dispatches.length, 2);
  assert.deepEqual(plan.dispatches.map((item) => item.units), [1, 1]);
  assert.equal(plan.nextSendAt, 820);
});


test('relay packets rotate their preferred route across dispatch beats', () => {
  const routes = [
    { to: 1, nextSendAt: 0 },
    { to: 2, nextSendAt: 0 },
  ];
  const first = Rules.planDispatch({
    sourceId: 0, sourceUnits: 2,
    relayPackets: [{ units: 1, visited: [9, 0] }],
    routes, cursor: 0, now: 1, intervalMs: 900,
  });
  const second = Rules.planDispatch({
    sourceId: 0, sourceUnits: 2,
    relayPackets: [{ units: 1, visited: [9, 0] }],
    routes, cursor: first.nextCursor, now: 2, intervalMs: 900,
  });
  assert.equal(first.dispatches.find((item) => item.units === 2).routeIndex, 0);
  assert.equal(second.dispatches.find((item) => item.units === 2).routeIndex, 1);
});
