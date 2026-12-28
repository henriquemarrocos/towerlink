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
const fs = require('node:fs');
const path = require('node:path');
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

test('27 blue starting strength is split as 14 and 13 across two red towers', () => {
  const startingTowers = [
    { id: 0, team: 'blue', level: 27, units: 27 },
    { id: 1, team: 'red', level: 16, units: 16 },
    { id: 2, team: 'neutral', level: 10, units: 10 },
    { id: 3, team: 'red', level: 23, units: 23 },
  ];
  const balanced = Rules.balanceStartingTeamStrength(startingTowers);
  const redLevels = balanced.filter((tower) => tower.team === 'red').map((tower) => tower.level);

  assert.deepEqual(redLevels, [14, 13]);
  assert.equal(redLevels.reduce((sum, level) => sum + level, 0), 27);
  assert.equal(balanced.find((tower) => tower.team === 'blue').level, 27);
  assert.equal(balanced.find((tower) => tower.team === 'neutral').level, 10);
  assert.deepEqual(startingTowers.filter((tower) => tower.team === 'red').map((tower) => tower.level), [16, 23]);
});

test('30 blue starting strength is split evenly across three red towers', () => {
  const startingTowers = [
    { id: 0, team: 'blue', level: 30 },
    { id: 1, team: 'red', level: 17 },
    { id: 2, team: 'red', level: 19 },
    { id: 3, team: 'red', level: 24 },
  ];
  const balanced = Rules.balanceStartingTeamStrength(startingTowers);
  const redLevels = balanced.filter((tower) => tower.team === 'red').map((tower) => tower.level);

  assert.deepEqual(redLevels, [10, 10, 10]);
  assert.equal(redLevels.reduce((sum, level) => sum + level, 0), 30);
});

test('starting strength can be distributed across more than one blue tower', () => {
  const balanced = Rules.balanceStartingTeamStrength([
    { id: 0, team: 'blue', level: 18 },
    { id: 1, team: 'blue', level: 12 },
    { id: 2, team: 'red', level: 1 },
    { id: 3, team: 'red', level: 1 },
  ]);
  assert.deepEqual(balanced.filter((tower) => tower.team === 'red').map((tower) => tower.level), [15, 15]);
});

test('campaign applies starting-strength balancing only to levels 5 and 6', () => {
  const gameSource = fs.readFileSync(path.join(__dirname, '../app/static/game.js'), 'utf8');
  assert.equal((gameSource.match(/balanceRedStartToBlueStrength: true/g) || []).length, 2);
  assert.match(gameSource, /config\.balanceRedStartToBlueStrength\s*\?\s*Rules\.balanceStartingTeamStrength/);
  assert.match(gameSource, /\[7, 690, 185, "red", 14, "Forward Base"\]/);
  assert.match(gameSource, /\[9, 890, 310, "red", 13, "Rival HQ"\]/);
  assert.match(gameSource, /\[5, 430, 265, "red", 10, "Redoubt"\]/);
  assert.match(gameSource, /\[9, 805, 260, "red", 10, "Fortress"\]/);
  assert.match(gameSource, /\[10, 930, 465, "red", 10, "Rival HQ"\]/);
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

test('AI fills the unused second route of a level-20 enemy tower', () => {
  const planned = Rules.planAiConnections({
    towers: [
      { id: 1, team: 'red', level: 20 },
      { id: 2, team: 'neutral', level: 8 },
      { id: 3, team: 'blue', level: 12 },
      { id: 4, team: 'blue', level: 7 },
    ],
    edges: [
      { from: 1, to: 2 },
      { from: 1, to: 3 },
      { from: 1, to: 4 },
    ],
    routes: [{ from: 1, to: 2, team: 'red', nextSendAt: 10 }],
    team: 'red',
    now: 1000,
  });

  assert.equal(planned.length, 1);
  assert.deepEqual(planned.map((route) => [route.from, route.to]), [[1, 4]]);
  assert.equal(planned[0].nextSendAt, 1350);
});

test('AI fills both unused routes of a level-30 enemy tower', () => {
  const planned = Rules.planAiConnections({
    towers: [
      { id: 1, team: 'red', level: 30 },
      { id: 2, team: 'neutral', level: 8 },
      { id: 3, team: 'blue', level: 15 },
      { id: 4, team: 'blue', level: 6 },
      { id: 5, team: 'neutral', level: 10 },
    ],
    edges: [
      { from: 1, to: 2 },
      { from: 1, to: 3 },
      { from: 1, to: 4 },
      { from: 1, to: 5 },
    ],
    routes: [{ from: 1, to: 2, team: 'red', nextSendAt: 10 }],
    team: 'red',
    now: 2000,
  });

  assert.equal(planned.length, 2);
  assert.deepEqual(planned.map((route) => route.to), [4, 3]);
  assert.equal(new Set(planned.map((route) => route.to)).size, 2);
});

test('AI plans connections for every eligible red tower in the same planning pass', () => {
  const towers = [
    { id: 1, team: 'red', level: 20 },
    { id: 2, team: 'neutral', level: 8 },
    { id: 3, team: 'blue', level: 9 },
    { id: 10, team: 'red', level: 30 },
    { id: 11, team: 'neutral', level: 7 },
    { id: 12, team: 'blue', level: 8 },
    { id: 13, team: 'neutral', level: 6 },
  ];
  const planned = Rules.planAiConnections({
    towers,
    edges: [
      { from: 1, to: 2 }, { from: 1, to: 3 },
      { from: 10, to: 11 }, { from: 10, to: 12 }, { from: 10, to: 13 },
    ],
    routes: [],
    team: 'red',
    now: 500,
  });

  assert.equal(planned.filter((route) => route.from === 1).length, 2);
  assert.equal(planned.filter((route) => route.from === 10).length, 3);
  assert.equal(planned.length, 5);
});

test('AI can use a friendly red tower as a support target when no enemy or neutral target is adjacent', () => {
  const planned = Rules.planAiConnections({
    towers: [
      { id: 1, team: 'red', level: 20 },
      { id: 2, team: 'red', level: 12 },
    ],
    edges: [{ from: 1, to: 2 }],
    routes: [],
    team: 'red',
    now: 100,
  });

  assert.deepEqual(planned.map((route) => [route.from, route.to]), [[1, 2]]);
});

test('AI also uses a low-level red tower instead of leaving its first route unused', () => {
  const planned = Rules.planAiConnections({
    towers: [
      { id: 1, team: 'red', level: 1 },
      { id: 2, team: 'blue', level: 15 },
    ],
    edges: [{ from: 1, to: 2 }],
    routes: [],
    team: 'red',
    now: 100,
  });

  assert.deepEqual(planned.map((route) => [route.from, route.to]), [[1, 2]]);
});

test('AI does not create a reverse same-team route on an already connected pair', () => {
  const planned = Rules.planAiConnections({
    towers: [
      { id: 1, team: 'red', level: 20 },
      { id: 2, team: 'red', level: 20 },
      { id: 3, team: 'blue', level: 8 },
    ],
    edges: [{ from: 1, to: 2 }, { from: 1, to: 3 }],
    routes: [{ from: 2, to: 1, team: 'red', nextSendAt: 10 }],
    team: 'red',
    now: 100,
  });

  assert.deepEqual(planned.map((route) => [route.from, route.to]), [[1, 3]]);
});

test('AI can create a red counterattack opposite an existing blue route', () => {
  const planned = Rules.planAiConnections({
    towers: [
      { id: 1, team: 'red', level: 20 },
      { id: 2, team: 'blue', level: 12 },
      { id: 3, team: 'neutral', level: 8 },
    ],
    edges: [{ from: 1, to: 2 }, { from: 1, to: 3 }],
    routes: [{ from: 2, to: 1, team: 'blue', nextSendAt: 10 }],
    team: 'red',
    now: 100,
  });

  assert.deepEqual(planned.map((route) => [route.from, route.to, route.team]), [
    [1, 2, 'red'],
    [1, 3, 'red'],
  ]);
});

test('AI never plans more outgoing routes than the source tower has unlocked', () => {
  const towers = [
    { id: 1, team: 'red', level: 19 },
    { id: 2, team: 'neutral', level: 1 },
    { id: 3, team: 'neutral', level: 2 },
    { id: 4, team: 'neutral', level: 3 },
    { id: 5, team: 'neutral', level: 4 },
  ];
  const planned = Rules.planAiConnections({
    towers,
    edges: [
      { from: 1, to: 2 }, { from: 1, to: 3 },
      { from: 1, to: 4 }, { from: 1, to: 5 },
    ],
    routes: [],
    team: 'red',
    now: 100,
  });

  assert.equal(planned.length, 1);
  assert.equal(planned.filter((route) => route.from === 1).length, Rules.maxOutgoingLinks(19));
});

test('live rival AI uses the shared planner and installs every planned route', () => {
  const gameSource = fs.readFileSync(path.join(__dirname, '../app/static/game.js'), 'utf8');
  assert.match(gameSource, /Rules\.planAiConnections\(/);
  assert.match(gameSource, /for \(const route of plannedRoutes\)/);
  assert.match(gameSource, /setLatestRoute\(route\)/);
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


test('same-team towers keep only the newest direction, while enemy towers may flow both ways', () => {
  const sameTeamOld = { from: 1, to: 2, team: 'blue', nextSendAt: 100 };
  const sameTeamNew = { from: 2, to: 1, team: 'blue', nextSendAt: 120 };
  const blueAttack = { from: 3, to: 4, team: 'blue', nextSendAt: 130 };
  const redCounterattack = { from: 4, to: 3, team: 'red', nextSendAt: 140 };

  assert.deepEqual(
    Rules.keepLatestRoutePerPair([sameTeamOld, sameTeamNew, blueAttack, redCounterattack]),
    [sameTeamNew, blueAttack, redCounterattack],
  );
});

test('reversing a same-team route replaces the previous direction and cancels its old flights', () => {
  const oldRoute = { from: 1, to: 2, team: 'blue', nextSendAt: 100 };
  const otherRoute = { from: 2, to: 3, team: 'blue', nextSendAt: 110 };
  const newRoute = { from: 2, to: 1, team: 'blue', nextSendAt: 120 };
  const result = Rules.replaceRouteForPair(
    [oldRoute, otherRoute],
    [
      { from: 1, to: 2, team: 'blue', units: 1 },
      { from: 2, to: 3, team: 'blue', units: 1 },
    ],
    newRoute,
  );

  assert.deepEqual(result.routes, [otherRoute, newRoute]);
  assert.deepEqual(result.flights, [{ from: 2, to: 3, team: 'blue', units: 1 }]);
  assert.equal(result.replaced, true);
  assert.equal(result.directionWasReversed, true);
  assert.equal(result.preservedOpposingTeamRoute, false);
});

test('enemy towers can keep blue attack and red counterattack routes at the same time', () => {
  const blueAttack = { from: 1, to: 2, team: 'blue', nextSendAt: 100 };
  const redCounterattack = { from: 2, to: 1, team: 'red', nextSendAt: 110 };
  const flights = [
    { from: 1, to: 2, team: 'blue', units: 2 },
    { from: 2, to: 1, team: 'red', units: 3 },
  ];

  const result = Rules.replaceRouteForPair(
    [blueAttack],
    flights,
    redCounterattack,
  );

  assert.deepEqual(result.routes, [blueAttack, redCounterattack]);
  assert.deepEqual(result.flights, flights);
  assert.equal(result.replaced, false);
  assert.equal(result.directionWasReversed, false);
  assert.equal(result.preservedOpposingTeamRoute, true);
});

test('reversing a same-team route does not cancel an enemy flight travelling the same way', () => {
  const flights = [
    { from: 1, to: 2, team: 'blue', units: 2 }, // Superseded blue flow.
    { from: 1, to: 2, team: 'red', units: 3 },  // Enemy flow; must remain.
    { from: 2, to: 1, team: 'blue', units: 1 }, // New direction; must remain.
    { from: 2, to: 3, team: 'blue', units: 4 }, // Unrelated pair.
  ];

  assert.deepEqual(
    Rules.removeReverseDirectionFlights(flights, { from: 2, to: 1, team: 'blue' }),
    [flights[1], flights[2], flights[3]],
  );
});

test('active route SVG strokes explicitly use the blue/red team colour', () => {
  const gameSource = fs.readFileSync(path.join(__dirname, '../app/static/game.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../app/static/styles.css'), 'utf8');
  assert.match(gameSource, /style="stroke:\$\{routeColor\};stroke-width:5\.8;filter:none"/);
  assert.match(gameSource, /const routeColor = route\.team === TEAM\.BLUE \? "#4db7ff" : "#ff6e85"/);
  assert.match(css, /\.route-line\.blue \{ stroke: #4db7ff !important;/);
  assert.match(css, /\.route-line\.red \{ stroke: #ff6e85 !important;/);
  assert.match(gameSource, /function routeVisualOffset\(fromId, toId, team\)/);
  assert.match(gameSource, /const offset = routeVisualOffset\(flight\.from, flight\.to, flight\.team\)/);
  assert.match(gameSource, /pointer-events:\$\{route\.team === TEAM\.BLUE \? "stroke" : "none"\}/);
});

test('a level-60 tower immediately forwards the arriving group without adding a generated soldier', () => {
  const plan = Rules.planImmediateRelay({
    sourceId: 1,
    arrivingUnits: 2,
    visited: [0, 1],
    routes: [{ to: 2 }],
    cursor: 0,
  });
  assert.deepEqual(plan.dispatches, [{ routeIndex: 0, units: 2, visited: [0, 1] }]);
  assert.equal(plan.forwardedUnits, 2);
  assert.equal(plan.droppedUnits, 0);
});

test('immediate relay splits an incoming group across exits without multiplying soldiers', () => {
  const plan = Rules.planImmediateRelay({
    sourceId: 1,
    arrivingUnits: 5,
    visited: [0, 1],
    routes: [{ to: 2 }, { to: 3 }, { to: 4 }],
    cursor: 0,
  });
  assert.deepEqual(plan.dispatches.map((item) => item.units), [2, 2, 1]);
  assert.equal(plan.forwardedUnits, 5);
  assert.equal(plan.dispatches.reduce((sum, item) => sum + item.units, 0), 5);
  assert.equal(plan.droppedUnits, 0);
});

test('level-60 tower drops arrivals immediately when it has no safe outgoing route', () => {
  const noConnection = Rules.planImmediateRelay({
    sourceId: 1, arrivingUnits: 4, visited: [0, 1], routes: [], cursor: 0,
  });
  const onlyLoopsBack = Rules.planImmediateRelay({
    sourceId: 1, arrivingUnits: 3, visited: [0, 1], routes: [{ to: 0 }], cursor: 0,
  });
  assert.deepEqual(noConnection.dispatches, []);
  assert.equal(noConnection.droppedUnits, 4);
  assert.deepEqual(onlyLoopsBack.dispatches, []);
  assert.equal(onlyLoopsBack.droppedUnits, 3);
});

test('arrivals from earlier ticks are not accumulated for a route added later', () => {
  // Nine earlier arrivals have no outgoing route and are discarded at once.
  const earlierArrivals = Array.from({ length: 9 }, () => Rules.planImmediateRelay({
    sourceId: 7, arrivingUnits: 1, visited: [7], routes: [], cursor: 0,
  }));
  assert.equal(earlierArrivals.reduce((sum, item) => sum + item.droppedUnits, 0), 9);

  // A new arrival after a route is created forwards only its own one soldier.
  const afterConnection = Rules.planImmediateRelay({
    sourceId: 7, arrivingUnits: 1, visited: [8, 7], routes: [{ to: 9 }], cursor: 0,
  });
  assert.deepEqual(afterConnection.dispatches.map((item) => item.units), [1]);
  assert.equal(afterConnection.forwardedUnits, 1);
});

test('nine current-tick incoming soldiers remain nine when spread over three routes', () => {
  const plan = Rules.planImmediateRelay({
    sourceId: 7,
    arrivingUnits: 9,
    visited: [7],
    routes: [{ to: 8 }, { to: 9 }, { to: 10 }],
    cursor: 0,
  });
  assert.deepEqual(plan.dispatches.map((item) => item.units), [3, 3, 3]);
  assert.equal(plan.forwardedUnits, 9);
  assert.notEqual(plan.forwardedUnits, 276);
});


test('a tower combines its own soldier and same-tick arrivals without carrying counts into later ticks', () => {
  const firstTick = Rules.addOrMergeSameTickFlight([], {
    from: 1, to: 2, team: 'blue', units: 1, progress: 0, visited: [1],
  }, 10);
  const sameTick = Rules.addOrMergeSameTickFlight(firstTick, {
    from: 1, to: 2, team: 'blue', units: 2, progress: 0, visited: [0, 1],
  }, 10);
  assert.equal(sameTick.length, 1);
  assert.equal(sameTick[0].units, 3);
  assert.deepEqual(sameTick[0].visited, [1, 0]);

  const nextTick = Rules.addOrMergeSameTickFlight(sameTick, {
    from: 1, to: 2, team: 'blue', units: 1, progress: 0, visited: [1],
  }, 11);
  assert.equal(nextTick.length, 2);
  assert.deepEqual(nextTick.map((flight) => flight.units), [3, 1]);
});

test('save-format v4 level-60 backlog flights are reduced while save-format v5 immediate flights are kept', () => {
  assert.equal(Rules.normalizeSavedFlightUnits(276, 60, 4), 1);
  assert.equal(Rules.normalizeSavedFlightUnits(5, 59, 4), 5);
  assert.equal(Rules.normalizeSavedFlightUnits(5, 60, 3), 5);
  assert.equal(Rules.normalizeSavedFlightUnits(5, 60, 5), 5);
});

test('every tower renders a visible 1/2/3 outgoing-link capacity badge', () => {
  const gameSource = fs.readFileSync(path.join(__dirname, '../app/static/game.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../app/static/styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../app/static/index.html'), 'utf8');
  assert.match(gameSource, /const linkCapacity = maxOutgoingLinks\(tower\)/);
  assert.match(gameSource, /class="tower-link-capacity"/);
  assert.match(gameSource, /\$\{linkCapacity\}/);
  assert.match(css, /\.tower-link-capacity text/);
  assert.match(html, /Max outgoing links/);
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
