'use strict';

/*
 * How a fight in the Atlas goes, held to the rules it was given.
 *
 * tests/atlas-spatial.test.js pins that the indexed realm steps exactly as a
 * linear one does; it says nothing about whether what is stepped is a fight
 * anybody would believe. This does: each rule below was a thing the realm got
 * wrong, measured, before it was written - a shot that hurt three times, a
 * creature that backed away from a sword, a character typing under fire, one
 * bow against a hundred thousand life. The functions are the template's own,
 * cut out of it and run; only the world round them is stood in for.
 */
const assert = require('assert/strict'), fs = require('fs'), path = require('path');
const vm = require('vm');
const { sourceSlice } = require('./source-slice');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('tools/atlas-viewer.html');
const slice = sourceSlice(source, 'tools/atlas-viewer.html');
const { markers } = require('./atlas-spatial-corpus.json');
const STEP = 1 / 30;

function seeded(seed) {
  const math = Object.create(Math);
  math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return math;
}

const gun = { id: 'bolt', fast: 12, life: 1, reach: 6, low: 10, high: 10, hurt: 10, many: 1, flags: [] };
const someone = (x, y, more) => Object.assign({ x, y, vx: 0, vy: 0, phase: 0,
  hp: 500, full: 500, mp: 0, mpFull: 0, down: 0, kills: 0, level: 10, cool: 0, spell: 9,
  name: 'kept', kind: { weapon: { shot: gun } },
  at: { vit: 0, wis: 0, pace: 40, dex: 30, att: 40, def: 0 },
  beacon: { x, y }, roamZone: 1, roam: null, target: null }, more);
const creature = (x, y, more) => Object.assign({ x, y, vx: 0, vy: 0, phase: 0,
  hp: 1000, full: 1000, down: 0, dying: 0, home: 1,
  kind: { type: 9, hp: 1000, def: 0, shots: [] } }, more);

/* The stepping itself - the three pieces the spatial corpus names - in a world of stand-ins. */
function realm(seed = 7) {
  const c = { Math: seeded(seed), alive: [], folk: [], shots: [], sparks: [], litter: [],
    view: { scale: 10 }, SHOW_LIFE: 3, FOLK_BACK: 9, FOLK_HOLD: 0.78,
    DODGE_SEE: 3.2, DYING: 0.36, observedCombat: new Map(),
    // Nothing mends by itself here, so every point of life is accounted for.
    HEAL_AT: () => 0, MANA_AT: () => 0, PACE_AT: () => 6, SHOTS_AT: () => 4,
    ensureCombat() {}, refile() {}, finishSpeech(one) { one.spoke = true; },
    zoneOf: () => 1, zoneById: new Map([[1, {}]]),
    canStand: () => true, walkable: () => true, atTile: () => ({}),
    pointBy: () => ({ x: 0, y: 0 }),
    // Nowhere to wander to: whoever has nothing to do stays where they are.
    distributedRoam: one => ({ x: one.x, y: one.y }), beaconFor: () => ({ x: 0, y: 0 }),
    graveFor() {}, speak() {}, sparePreyNear: () => true, usefulLootFor: () => null,
    reinforcementFor: () => null, stepCalls() {}, bornAs: kind => kind, preyFor: () => null,
    // Whether somebody is alone at a set piece is read elsewhere (tried below, with preyFor); here a test says so.
    leftAlone: one => !!one.saidAlone,
    hurtOf: shot => shot.hurt,
    burst(beast) { beast.dying = 0; beast.down = 5; },
    dropFrom() {}, reward(one) { one.kills++; },
    stepSparks() {}, stepLitter() {}, balancePopulation() {} };
  c.nearTo = () => c.alive;
  c.newFolk = () => someone(0, 0);
  vm.createContext(c);
  vm.runInContext(read('web/atlas-spatial.js'), c);
  vm.runInContext(read('web/sprite-animation.js'), c);
  vm.runInContext(slice('/* Atlas local search indices.', '/*\n * What a character is at a given level.'), c);
  vm.runInContext(markers.map(([from, to]) => slice(from, to)).join('\n')
    + '\nthis.api={stepLife,stepFolk,stepShots,fire};', c);
  c.the = name => vm.runInContext(name, c);
  c.step = (many = 1) => { for (let i = 0; i < many; i++) { c.api.stepLife(STEP); c.api.stepFolk(STEP); } };
  return c;
}
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/* ---- a shot that carries through hurts each thing once ---- */
{
  const c = realm();
  const first = creature(3, 0), second = creature(6, 0);
  c.alive.push(first, second);
  c.folk.push(someone(-200, -200));
  c.api.stepLife(STEP);
  c.api.fire({ x: 0, y: 0 }, first, { fast: 3, life: 4, hurt: 10, through: true }, 10, true, null, 0);
  for (let i = 0; i < 130; i++) c.api.stepShots(STEP);
  assert.equal(first.hp, 990, 'a shot crossing a creature for a dozen steps takes its damage once');
  assert.equal(second.hp, 990, 'and goes on to the next thing in its way');
  assert.equal(first.took, 10, 'what a creature has just lost is kept for the number drawn over it');
  assert.equal(c.shots.length, 0, 'a shot that has run out is taken off the list');

  c.api.fire({ x: 0, y: 0 }, first, { fast: 3, life: 4, hurt: 10 }, 10, true, null, 0);
  for (let i = 0; i < 130; i++) c.api.stepShots(STEP);
  assert.deepEqual([first.hp, second.hp], [980, 990], 'an ordinary shot stops in the first thing it hits');
}

/* ---- only what has somebody near it looks, and nothing near is missed ---- */
{
  const c = realm(11);
  const random = seeded(99).random;
  for (let i = 0; i < 40; i++) c.folk.push(someone((random() - 0.5) * 900, (random() - 0.5) * 900));
  c.folk[0].down = 5;                                  // lying dead: nobody is near a grave
  for (let i = 0; i < 1500; i++) {
    c.alive.push(creature((random() - 0.5) * 1000, (random() - 0.5) * 1000, { stationary: true }));
  }
  c.api.stepLife(STEP);
  const up = c.folk.filter(one => !(one.down > 0));
  let near = 0;
  for (const beast of c.alive) {
    const nearest = Math.min(...up.map(one => apart(one, beast)));
    const square = Math.min(...up.map(one => Math.max(Math.abs(one.x - beast.x), Math.abs(one.y - beast.y))));
    if (nearest <= 26) assert.equal(beast.near, true, 'a creature within twenty-six tiles of a character is awake');
    if (square > 39) assert.equal(beast.near, false, 'and one with nobody for three squares round is left asleep');
    if (beast.near) near++;
  }
  assert(near > 20 && near < c.alive.length / 2, `most of the realm has nobody near it (${near} awake)`);
}

/* ---- unseen and alone, a creature is walked one step in four, as far as four ---- */
{
  const c = realm();
  c.folk.push(someone(0, 0));
  const far = creature(300, 300, { vx: 1, vy: 0, wanderer: true });
  c.alive.push(far);
  let moved = 0;
  for (let i = 0; i < 120; i++) {
    const was = far.x;
    c.api.stepLife(STEP);
    if (far.x !== was) moved++;
  }
  assert.equal(moved, 30, 'one step in four');
  assert(Math.abs(apart(far, { x: 300, y: 300 }) - 4) < 0.05, 'and no slower for it');
  c.the('sight').x0 = 290; c.the('sight').x1 = 320; c.the('sight').y0 = 290; c.the('sight').y1 = 320;
  moved = 0;
  for (let i = 0; i < 120; i++) {
    const was = far.x;
    c.api.stepLife(STEP);
    if (far.x !== was) moved++;
  }
  assert.equal(moved, 120, 'on every step again the moment the window is on it');
}

/* ---- a creature closes to its distance and holds there; it does not back off ---- */
{
  const c = realm(3);
  const player = someone(0, 0);
  c.folk.push(player);
  const long = { fast: 8, life: 2, reach: 14, hurt: 10 };
  const comes = creature(10, 0, { wanderer: true, kind: { type: 9, hp: 500, def: 0, shots: [long] } });
  const stays = creature(0, 2, { wanderer: true, kind: { type: 9, hp: 500, def: 0, shots: [long] } });
  c.alive.push(comes, stays);
  const most = c.the('BEAST_HOLD') * 1.1 + 1.5;
  let furthest = 0;
  for (let i = 0; i < 240; i++) {
    c.api.stepLife(STEP);
    furthest = Math.max(furthest, apart(stays, player));
  }
  assert.equal(comes.foe, player, 'it has noticed the character');
  assert(apart(comes, player) < most, `it comes in to its distance (${apart(comes, player).toFixed(1)} tiles)`);
  assert(furthest < most, `and one already inside it is never driven out to its shot's reach (${furthest.toFixed(1)} tiles)`);
}

/* ---- a creature shoots at what has come close, whatever its shot could reach ---- */
{
  const c = realm();
  const player = someone(20, 0);
  c.folk.push(player);
  c.alive.push(creature(0, 0, { stationary: true,
    kind: { type: 9, hp: 1000, def: 0, shots: [{ fast: 8, life: 12, reach: 100, hurt: 1 }] } }));
  c.step(120);
  assert.equal(c.shots.length, 0, 'twenty tiles is not close, though the shot flies a hundred');
  player.x = 10; player.beacon.x = 10; player.roam = null;
  c.step(120);
  assert(c.shots.some(shot => !shot.mine), 'ten tiles is');
  assert(player.stung > 0 || player.hp === player.full, 'and whoever it hits knows it');
}

/* ---- hurt, they back off and drink, and go back in ---- */
{
  const c = realm();
  const target = creature(4, 0, { hp: 1e6, full: 1e6 });
  const player = someone(0, 0, { hp: 100, target });
  c.alive.push(target); c.folk.push(player);
  c.step();
  assert.equal(player.fleeing, true, 'under a quarter of their life they are out');
  assert.equal(player.hp, 100 + c.the('POTION_HEALS'), 'and drink at once');
  assert.equal(player.mended, c.the('POTION_HEALS'), 'which is kept for the number drawn over them');
  c.step(Math.ceil(c.the('POTION_WAIT') / STEP) + 2);
  assert.equal(player.hp, 100 + 2 * c.the('POTION_HEALS'), 'the next one as soon as it can be swallowed');
  assert.equal(player.fleeing, false, 'and past half their life they are back in');
  assert.equal(player.target, target, 'on the fight they left');
}

/* ---- and sooner than that against something that hits hard ---- */
{
  const c = realm();
  const player = someone(0, 0);
  c.folk.push(player);
  const blow = { fast: 10, life: 1, hurt: 180 };
  const hit = () => {
    c.api.fire({ x: player.x + 0.4, y: player.y }, player, blow, 180, false, null, 0);
    c.step();
  };
  hit();
  assert.deepEqual([player.hp, player.hardest, player.took], [320, 180, 180]);
  assert(player.stung > 0, 'a hit is felt for a moment');
  assert(!player.fleeing, 'one such hit is survivable, so they stay');
  hit();
  assert.equal(player.hp, 140);
  c.step();
  assert.equal(player.fleeing, true, 'but not for the one more that would end it, though a quarter is not reached');
  assert(player.hp > 140, 'and they drink');
}

/* ---- nobody stands and types in a fight ---- */
{
  const c = realm();
  const target = creature(4, 0, { hp: 1e6, full: 1e6 });
  const fighting = someone(0, 0, { target, chatPause: 2, pendingSpeech: 'gg' });
  const idle = someone(200, 200, { chatPause: 2, pendingSpeech: 'gg', vx: 3, vy: 0 });
  c.alive.push(target); c.folk.push(fighting, idle);
  c.step();
  assert(c.shots.some(shot => shot.mine && shot.by === fighting), 'the one within reach of their fight shoots while writing');
  assert.deepEqual([idle.vx, idle.vy], [0, 0], 'the one with nothing on stands still to write');
  c.step(64);
  assert(fighting.spoke && idle.spoke, 'and both lines are said when they have been written');
}

/* ---- a fight that is over, or gone, or too far off, is let go ---- */
{
  const c = realm();
  const killed = creature(3, 0, { home: 7, hp: 0, down: 5 });
  const removed = creature(3, 0, { home: 8, hp: 0, down: 1, gone: true });
  const distant = creature(3 + c.the('FOLK_LOST') + 1, 0, { home: 9 });
  const a = someone(0, 0, { target: killed, hardest: 90 });
  const b = someone(0, 40, { target: removed });
  const d = someone(0, 80, { target: distant });
  c.alive.push(killed, distant); c.folk.push(a, b, d);
  c.step();
  assert.deepEqual([a.target, b.target, d.target], [null, null, null]);
  assert.equal(a.roamZone, 7, 'they carry on where the last thing they killed lived');
  assert.equal(b.roamZone, 1, 'but not where something was merely taken off the map');
  assert.equal(d.roamZone, 1);
  assert.equal(a.hardest, 0, 'and how hard that fight hit is not held against the next');
}

/* ---- alone at a set piece nobody comes to, they give the others a few seconds ---- */
{
  const c = realm();
  const giant = creature(4, 0, { hp: 1e6, full: 1e6 });
  const lone = someone(0, 0, { target: giant, saidAlone: true });
  giant.onIt = 1;
  c.alive.push(giant); c.folk.push(lone);
  const waits = c.the('FOLK_WAITS');
  c.step(Math.floor((waits - 1) / STEP));
  assert.equal(lone.target, giant, 'they wait for company first');
  c.step(Math.ceil(2 / STEP));
  assert.equal(lone.target, null, 'and with nobody come they let it go');
  assert.equal(lone.alone, 0, 'the wait starts again at the next one');
  // Somebody who is not alone is never counted as waiting.
  const pair = someone(0, 5, { target: giant, saidAlone: false });
  c.folk.push(pair);
  c.step(Math.ceil((waits + 2) / STEP));
  assert.equal(pair.target, giant, 'whoever has company stays');
}

/* ---- every creature is made with every field it will ever have ---- */
{
  const c = { Math: seeded(1), alive: [] };
  vm.createContext(c);
  vm.runInContext(slice('function newBeast(kind, home, x, y, pace) {', 'function spawnWanderer(')
    + slice('function takeOff(index) {', 'function populate() {')
    + '\nthis.api={newBeast,takeOff};', c);
  const small = c.api.newBeast({ hp: 40 }, 1, 2, 3, 1.5);
  const large = c.api.newBeast({ hp: 90000, role: 'hero' }, 2, 5, 6, 0);
  assert.deepEqual(Object.keys(small), Object.keys(large), 'one shape for all of them');
  assert.deepEqual([small.hp, small.full, large.hp, small.x, small.y], [40, 40, 90000, 2, 3]);
  const given = new Set();
  for (const found of source.matchAll(/\b(?:beast|child|reactor)\.([A-Za-z]+)\s*(?:=(?!=)|\+=|-=)/g)) given.add(found[1]);
  assert(given.size > 20, 'the template still names its creatures as it did');
  for (const name of given) {
    assert(name in small, `a creature is given "${name}" somewhere, so newBeast must make it with one`);
  }

  // And one taken off the map says so, which is what whoever was fighting it reads.
  c.alive.push(small, large);
  small.foe = {}; small.observed = {};
  c.api.takeOff(0);
  assert.deepEqual(Array.from(c.alive), [large]);
  assert(small.gone && small.hp <= 0 && small.down > 0 && small.foe === null && small.observed === null);
}

/* ---- what is worth going for, and who comes when a set piece is called ---- */
{
  const happened = [];
  const c = { Math: seeded(5), folk: [], sparks: [], claimed: [], FOLK_SEEK: 26,
    walkable: () => true, folkSpace: { update() {} }, markNear() {},
    happened(event, who) { happened.push([event, who]); },
    // One square that holds everything: the search is not what is being tried here.
    squares: new Map(), gridW: 1, column: () => 0, rowOf: () => 0 };
  vm.createContext(c);
  vm.runInContext(slice('const SHOTS_AT = ', 'const PACE_AT = ')
    + slice('const BIG_CALL = 44;', 'function sparePreyNear(')
    + '\nthis.api={preyFor,stepCalls,bigOnes,called,aloneFor,BIG_ROOM,BIG_CALL,BIG_DARE,CALL_SAFE,FOLK_LONG,BIG_LONG,CALL_WORTH};', c);
  const { preyFor, stepCalls, bigOnes, called, aloneFor, BIG_ROOM, FOLK_LONG, BIG_LONG, CALL_WORTH } = c.api;
  const world = [];
  c.squares.set(0, world);
  const put = (x, y, kind, more) => {
    const beast = Object.assign({ x, y, hp: kind.hp, full: kind.hp, down: 0, dying: 0, onIt: 0, kind }, more);
    world.push(beast);
    if (kind.role || beast.reactorCore) bigOnes.push(beast);
    return beast;
  };
  const recount = () => {
    for (const beast of world) beast.onIt = 0;
    for (const one of c.folk) if (one.target) one.target.onIt++;
  };
  const clear = () => { world.length = 0; bigOnes.length = 0; called.length = 0; c.folk.length = 0; happened.length = 0; };

  // Not what would put them down in two hits - unless it has already turned on them.
  // (Eight hundred life: a fight short enough that only its danger is being read.)
  const brute = put(5, 0, { hp: 800, shots: [{ hurt: 200 }] });
  const slight = someone(0, 0, { full: 400 }), sturdy = someone(0, 0, { full: 600 });
  assert.equal(preyFor(slight), null, 'two hundred a hit is not for somebody with four hundred life');
  assert.equal(preyFor(sturdy), brute, 'it is for somebody with six hundred');
  brute.foe = slight;
  assert.equal(preyFor(slight), brute, 'and anybody fights what is already on them');
  clear();

  // Nor what they would be at for minutes: a fight is read for its length as well as its danger.
  {
    const quick = put(5, 0, { hp: 800, def: 0, shots: [{ hurt: 10 }] });
    const endless = put(4, 0, { hp: 60000, def: 0, shots: [{ hurt: 10 }] });
    const novice = someone(0, 0, { full: 700 });
    assert(aloneFor(novice, quick) < FOLK_LONG && aloneFor(novice, endless) > FOLK_LONG, 'the two the rule is tried on');
    assert.equal(preyFor(novice), quick, 'the nearer one would take minutes: the other is theirs');
    quick.hp = 0;
    assert.equal(preyFor(novice), null, 'and alone with it they find something else to do');
    endless.foe = novice;
    assert.equal(preyFor(novice), endless, 'unless it has turned on them');
    endless.foe = null;
    // Armour counts: the same life behind a hide their hits barely mark is a longer fight.
    assert(aloneFor(novice, { hp: 800, kind: { def: 1000 } }) > aloneFor(novice, { hp: 800, kind: { def: 0 } }) * 5,
      'a hit keeps fifteen hundredths through any armour');
    clear();
    // A set piece too small for the realm to be called to, and too much for one.
    const lump = put(6, 0, { hp: CALL_WORTH - 1, def: 0, role: 'encounter', name: 'Lump', shots: [{ hurt: 10 }] });
    const lone = someone(0, 0, { full: 700 });
    assert(aloneFor(lone, lump) > BIG_LONG, 'more than one of them can finish');
    assert.equal(preyFor(lone), null, 'nobody settles down in front of it alone');
    lump.onIt = 1;
    assert.equal(preyFor(lone), lump, 'somebody being on it makes it a fight for several');
    lump.onIt = 0; lump.full = CALL_WORTH;
    assert.equal(preyFor(lone), lump, 'and one the realm is called to is started by whoever is there');
    lump.full = CALL_WORTH - 1; lump.hp = 300;
    assert.equal(preyFor(lone), lump, 'as is one with so little left that one of them will do');
    clear();
  }

  // A set piece somebody is on is the one to go to; one nobody has started is only its size.
  const rat = put(5, 0, { hp: 500, shots: [{ hurt: 10 }] });
  const boss = put(40, 0, { hp: 50000, role: 'encounter', name: 'Boss', shots: [{ hurt: 150 }] });
  const passer = someone(0, 0, { full: 700 });
  assert.equal(preyFor(passer), rat, 'forty tiles for a thing nobody has started is too far');
  boss.onIt = 1;
  assert.equal(preyFor(passer), boss, 'forty tiles for one that is being fought is not');
  boss.onIt = BIG_ROOM;
  assert.equal(preyFor(passer), rat, 'until it has all the company it takes');
  clear();

  // The call: one more every second or two out of the air, beside whoever is there.
  const event = put(100, 100, { hp: 50000, role: 'encounter', name: 'Event', shots: [{ hurt: 150 }] });
  const caller = someone(101, 100, { full: 700, hp: 700, target: event });
  const able = Array.from({ length: 9 }, (_, i) => someone(1000 + i * 60, -500, { full: 700, hp: 700 }));
  const weak = someone(2000, 0, { full: 300, hp: 300 });
  const hurt = someone(2100, 0, { full: 700, hp: 300 });
  const fled = someone(2200, 0, { full: 700, hp: 700, fleeing: true });
  const shot = someone(2300, 0, { full: 700, hp: 700, stung: 1 });
  const other = put(3000, 3000, { hp: 60000, role: 'hero', name: 'Elsewhere', shots: [{ hurt: 10 }] }, { hp: 20000 });
  const taken = someone(3001, 3000, { full: 700, hp: 700, target: other });
  c.folk.push(caller, ...able, weak, hurt, fled, shot, taken);
  let most = 0;
  for (let i = 0; i < 900; i++) {
    recount();
    most = Math.max(most, event.onIt);
    stepCalls(0.1);
  }
  recount();
  assert.equal(event.onIt, BIG_ROOM, 'it fills to what it takes');
  assert.equal(most, BIG_ROOM, 'and never past it');
  assert.deepEqual(happened, [['event_boss_spotted', caller]], 'it is called once, by whoever was on it');
  for (const one of able.filter(one => one.target === event)) {
    assert(apart(one, caller) <= 5.01, 'whoever answers steps out beside the one who called');
  }
  for (const one of [weak, hurt, fled, shot, taken]) {
    assert.notEqual(one.target, event, 'not the weak, the hurt, the fleeing, the shot-at or the busy');
  }
  assert.equal(other.onIt, 1, 'and one already half done is not called at all');
  event.hp = 0; event.down = 5;
  recount(); stepCalls(5);
  assert.equal(called.length, 0, 'the call ends with the thing');
  clear();

  // A reactor in its ring is nobody's to walk up to: it is called first.
  const alien = { hp: 7000, shots: [{ hurt: 150 }] };
  const core = put(20, 0, { hp: 50000, name: 'Reactor', shots: [{ hurt: 80 }] }, { reactorCore: true, guards: [alien] });
  const guard = put(14, 0, alien, { reactor: core });
  const veteran = someone(0, 0, { full: 700, hp: 700 });
  c.folk.push(veteran);
  assert.equal(preyFor(veteran), null, 'neither the reactor nor its ring is ordinary prey');
  guard.foe = veteran;
  assert.equal(preyFor(veteran), guard, 'though a guard that has come for them is fought');
  guard.foe = null;
  for (let i = 0; i < 100 && veteran.target !== core; i++) { recount(); stepCalls(0.1); }
  assert.equal(veteran.target, core, 'somebody near enough who can stand it calls it and sets off');
  recount();
  assert.equal(preyFor(someone(0, 3, { full: 700, hp: 700 })), core, 'and then it is everybody\'s');
  const frail = someone(0, 3, { full: 300, hp: 300 });
  assert.equal(preyFor(frail), null, 'except whoever its ring would kill');
}

/* ---- a weapon that goes with the level ---- */
{
  const tiers = Array.from({ length: 13 }, (_, tier) => ({ name: 'Bow T' + tier, slot: 'weapon', tier, shot: {}, uses: 'bow' }));
  const c = { Math, lootItems: new Map([...tiers, { name: 'Staff T12', slot: 'weapon', tier: 12, shot: {}, uses: 'staff' },
    { name: 'Armour T12', slot: 'armor', tier: 12, uses: 'bow' }].map(item => [item.name, item])),
    canEquip: (one, item) => item.uses === one.kind.uses,
    lootValue: item => item.tier,
    statsAt: (kind, level) => ({ hp: 100 + level * 20, mp: 100 }) };
  vm.createContext(c);
  vm.runInContext(slice('const FOLK_TIER = 0.6;', 'function canEquip(one, item) {') + '\nthis.outfit=outfit;', c);
  const archer = { uses: 'bow', weapon: tiers[0] };
  const holds = level => {
    const one = { kind: archer, level, hp: 999, mp: 999, full: 999, mpFull: 999 };
    c.outfit(one);
    return one;
  };
  assert.equal(holds(1).kind.weapon.tier, 0, 'a first-level character keeps what it was born with');
  assert.equal(holds(10).kind.weapon.tier, 6);
  assert.equal(holds(20).kind.weapon.tier, 12, 'the twentieth level carries the twelfth tier');
  assert.equal(holds(20).kind.weapon.uses, 'bow', 'of a weapon its class can use');
  assert.equal(archer.weapon, tiers[0], 'and the class itself is left as the client declares it');
  const found = { kind: { uses: 'bow', weapon: tiers[9] }, level: 5, hp: 50, mp: 50, full: 50, mpFull: 50 };
  c.outfit(found);
  assert.equal(found.kind.weapon, tiers[9], 'what they have found for themselves is not taken away');
  assert.equal(holds(20).hp, 100 + 20 * 20, 'life is what the level says, no more');
}

/* ---- what a hit took, said once over whoever it hit ---- */
{
  const c = { Math: seeded(2), realmClock: 10, view: { scale: 20 }, sparks: [],
    heightOf: () => 2, coloursFor: () => ['#fff'] };
  vm.createContext(c);
  vm.runInContext(slice('const SHOW_HURT = 14;', 'function drawFloats(box) {')
    + '\nthis.api={sayHurt,sayMended,floats,HURT_GATHERS};', c);
  const { sayHurt, sayMended, floats } = c.api;
  const one = { x: 5, y: 5, took: 30, tookAt: 10 };
  assert.equal(sayHurt(one, '#f00'), false, 'hits are gathered for a moment');
  one.took += 12.4;
  c.realmClock = 10 + c.api.HURT_GATHERS;
  assert.equal(sayHurt(one, '#f00'), true);
  assert.deepEqual([floats.length, floats[0].text, one.took], [1, '-42', 0], 'and said as one number');
  one.took = 50; one.tookAt = c.realmClock; c.realmClock += 3;
  assert.equal(sayHurt(one, '#f00'), false, 'what happened seconds ago off the screen is not news');
  assert.deepEqual([floats.length, one.took], [1, 0]);
  c.view.scale = 8; one.took = 50; one.tookAt = c.realmClock; c.realmClock += 0.3;
  sayHurt(one, '#f00');
  assert.deepEqual([floats.length, one.took], [1, 0], 'nor is anything said from too far out to read');
  c.view.scale = 20; one.mended = 100; one.mendedAt = c.realmClock;
  sayMended(one);
  assert.equal(floats[1].text, '+100');
  assert.equal(floats[1].ink, '#58cfda', 'life given back wears the colour of life');
}

/* ---- the chat is about what is there, and is only put on the page when it changes ---- */
{
  const zone = { name: 'Dead Church', loot: { items: ['Potion of Life'], gear: [{ name: 'Doom Bow' }], dungeons: [] },
    heroes: [], encounters: [{ name: 'Skull Shrine' }] };
  const c = { Math: seeded(4), A: { zones: [zone], folk: [] }, folk: [],
    madeName: () => 'Nobody', isBig: beast => !!beast.kind.role,
    zoneOf: () => 1, zoneById: new Map([[1, zone]]) };
  vm.createContext(c);
  vm.runInContext(slice('let chatBits = null;', 'let linesByTag = null;') + '\nthis.fillIn=fillIn;', c);
  for (let i = 0; i < 20; i++) {
    assert(['got potion of life', 'got doom bow'].includes(c.fillIn('got [item]', null)),
      'an item is one the realm drops, whichever of the two lists it is in');
  }
  const onIt = { x: 0, y: 0, target: { kind: { role: 'encounter', name: 'Cube God' } } };
  assert.equal(c.fillIn('[boss] at [location]', onIt), 'cube god at dead church',
    'whoever is on a set piece talks about that one, and says where');
  assert.equal(c.fillIn('[boss] up', { x: 0, y: 0, target: null }), 'skull shrine up');

  let rebuilt = 0, faded = 0;
  const node = () => {
    const made = { style: {}, appendChild() {} };
    let opacity = '';
    Object.defineProperty(made.style, 'opacity', { get: () => opacity, set(value) { opacity = value; faded++; } });
    return made;
  };
  const box = { replaceChildren() { rebuilt++; }, classList: { toggle() {} } };
  const page = { Math, chat: [], view: { scale: 10 }, SHOW_LIFE: 3, chatShy: 0,
    document: { getElementById: () => box, createElement: node, createTextNode: text => text } };
  vm.createContext(page);
  vm.runInContext(slice('const chatShown = [];', 'let chatShy = 0;') + '\nthis.drawChat=drawChat;', page);
  page.chat.push({ who: 'A', said: 'hello', left: 20 }, { who: 'B', said: 'hi', left: 20 });
  for (let frame = 0; frame < 100; frame++) page.drawChat();
  assert.deepEqual([rebuilt, faded], [1, 2], 'a hundred frames of the same two lines build them once');
  page.chat.push({ who: 'C', said: 'gz', left: 20 });
  page.drawChat();
  assert.deepEqual([rebuilt, faded], [2, 3], 'a new line is one more element, not three');
  page.chat[0].left = 2;
  page.drawChat(); page.drawChat();
  assert.deepEqual([rebuilt, faded], [2, 4], 'a line on its way out is only made fainter');
  page.chat.shift();
  page.drawChat();
  assert.equal(rebuilt, 3);
  page.view.scale = 1;
  for (let frame = 0; frame < 10; frame++) page.drawChat();
  assert.equal(rebuilt, 4, 'and from too far out to read it is cleared once, not every frame');
}

console.log('Atlas fights: through-shots, the near mask, creatures that hold their ground, retreat and potions, '
  + 'typing under fire, lost fights, one creature shape, the call to a set piece, weapons by level, '
  + 'hit numbers and the chat feed all behave.');
