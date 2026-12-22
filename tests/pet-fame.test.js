'use strict';
/*
 * The Pet Fame Calculator's numbers against what the game and RealmEye say.
 *
 * The arithmetic (web/pet-fame-engine.js) has to reproduce RealmEye's own totals
 * for the feed power each stretch of levels takes, and its prices have to be the
 * ones written down in data/Pets/realmeye-pets.json, which the client's yard
 * upgraders agree with. The data the page draws with (web/pet-fame-data.js) has
 * to hold every pet skin and only real food.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const E = require(path.join(root, 'web', 'pet-fame-engine.js'));
const wiki = require(path.join(root, 'data', 'Pets', 'realmeye-pets.json'));
const D = vm.runInNewContext(fs.readFileSync(path.join(root, 'web', 'pet-fame-data.js'), 'utf8') + ';PetFameData');

/* RealmEye's table of the feed power each stretch takes, to within a point of rounding. */
const near = (got, want, what) => assert(Math.abs(got - want) <= 1.5, `${what}: ${Math.round(got)} is not ${want}`);
const t = wiki.feedPowerNeeded.wikiCumulative;
for (const [range, want] of Object.entries(t.ability1)) {
  if (range === 'total') continue;
  const [a, z] = range.split('-').map(Number);
  near(E.fpTo(0, a, z), want, 'ability 1 ' + range);
}
for (const [range, want] of Object.entries(t.ability2)) {
  if (range === 'total') continue;
  const [a, z] = range.split('-').map(Number);
  near(E.fpTo(1, a, z), want, 'ability 2 ' + range);
}
for (const [range, want] of Object.entries(t.ability3)) {
  if (range === 'total') continue;
  const [a, z] = range.split('-').map(Number);
  near(E.fpTo(2, a, z), want, 'ability 3 ' + range);
}

/* The prices are RealmEye's, and the yard's are the client's too. */
E.RARITY.forEach((name, k) => {
  assert.deepEqual(E.FEED[k], wiki.feedCost[name], 'feeding cost at ' + name);
  if (k < 4) assert.deepEqual(E.FUSE[k], wiki.fuseCost[name], 'fusing cost at ' + name);
  if (k > 0) assert.deepEqual(E.YARD[k], wiki.yardUpgrade[name], 'yard upgrade to ' + name);
});
assert.deepEqual(E.CAP, E.RARITY.map(n => wiki.abilityCap[n]));
assert.deepEqual(D.costs.feed, wiki.feedCost);
const client = require(path.join(root, 'data', 'Pets', 'pets.json')).yardUpgraders.filter(u => u.yardType);
for (const u of client) {
  const mine = E.YARD[u.yardType - 1];
  assert.equal(mine.fame, u.fame, 'yard fame for type ' + u.yardType);
  assert.equal(mine.gold, u.gold, 'yard gold for type ' + u.yardType);
}

/* A pet fed from an egg reaches the cap of each rarity in turn, and the third ability opens at Legendary. */
const road = E.road(0, [1, 1, 1], 3);
assert.equal(road.length, 5);
road.forEach((seg, k) => {
  assert.equal(seg.open, E.unlocked(k), 'abilities open at ' + E.RARITY[k]);
  assert(seg.fp > 0, 'the road has something to feed at ' + E.RARITY[k]);
});
assert.deepEqual([0, 1, 2, 3, 4].map(k => E.unlocked(k)), [1, 2, 2, 3, 3]);
// Each stage ends on its cap exactly, so the next one never charges a level twice: Divine for all
// three is the third ability's 90-100, RealmEye's 911,147, and not one level more.
road.forEach((seg, k) => assert.deepEqual(seg.end, [0, 1, 2].map(n => (n < seg.open ? E.CAP[k] : 0)), 'levels at the end of ' + E.RARITY[k]));
near(road[4].fp, t.ability3['90-100'], 'the Divine stage');
assert.deepEqual(E.cheapest(0, 'max', 3, 0, 'fame', { fp: 750, gold: 0 }).levels, [90, 90, 90], 'a maxed Legendary is 90 in all three');
// Aiming only at the first ability asks for no more than aiming at all three.
const first = E.road(0, [1, 1, 1], 1).reduce((s, g) => s + g.fp, 0), all = road.reduce((s, g) => s + g.fp, 0);
assert(first < all, 'maxing only the first ability costs less than maxing all three');
// And a level asks for the right rarity.
assert.deepEqual([1, 30, 31, 50, 51, 70, 71, 90, 91, 100].map(E.rarityOfLevel), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);

/* Every effect is mapped from level 1 to 100 and rises with the level. */
for (const name of E.ABILITIES) {
  for (const stat of E.EFFECT[name].stats) {
    assert.equal(stat[2].length, 6, name + ' ' + stat[0] + ' has a value at each of the six levels');
  }
  const low = E.effect(name, 1), high = E.effect(name, 100);
  assert.equal(low.length, high.length);
}
assert.equal(E.effect('Heal', 100)[0].value, 90, 'a level 100 Heal heals 90 HP');
assert.equal(E.effect('Heal', 1)[0].value, 10, 'a level 1 Heal heals 10 HP');

/* What the page draws with. */
// All but the client's 'Disabled Pet' placeholder, which has no rarity and no family.
const skins = require(path.join(root, 'data', 'Pets', 'pets.json')).skins.filter(s => s.rarity && s.family);
assert.equal(D.pets.list.length, skins.length, 'every pet skin of the client is on the page');
for (const p of D.pets.list) {
  assert(p.a.length === p.fw.length && p.a.length > 0, p.n + ' has frames');
  assert(['Common', 'Rare', 'Divine'].includes(p.r), p.n + ' has a look');
}
assert(D.foods.list.length > 100, 'the foods are there');
for (const f of D.foods.list) {
  assert(f.fp > 0, f.name + ' feeds something');
  assert(!/admin|test/i.test(f.name) && f.name !== 'Feed', f.name + ' is not a debug item');
}
const ambrosia = D.foods.list.find(f => f.name === 'Ambrosia');
assert.equal(ambrosia.fp, 5000);
assert.equal(ambrosia.gold, 1000);
for (const file of ['pets.png', 'foods.png']) assert(fs.existsSync(path.join(root, 'web', 'assets', 'pets', file)), file + ' is next to the page');

/* The eggs and the yard, under the food on its sheet: node tools/build-pet-yard.js puts them back when a build has not. */
{
  const { height } = require(path.join(root, 'tools', 'png.js')).readPng(fs.readFileSync(path.join(root, 'web', 'assets', 'pets', 'foods.png')));
  const { cell, cols, list } = D.foods, cells = height / cell * cols, Y = D.yard;
  const there = (bit, name) => assert(Array.isArray(bit) && bit[0] >= list.length && bit[0] < cells && bit[1] <= cell && bit[2] <= cell, name + ' is on the sheet');
  for (const family of new Set(D.pets.list.map(p => p.f))) {
    assert.equal(Y.eggs[family].length, 4, family + ' has an egg of each rarity but Divine');
    Y.eggs[family].forEach((bit, k) => there(bit, E.RARITY[k] + ' ' + family + ' egg'));
  }
  there(Y.dummy, 'the dummy'); there(Y.gate, 'the pet yard portal');
  [...Y.ground, ...Y.props, ...Y.hero.idle, ...Y.hero.walk].forEach((bit, i) => there(bit, 'yard picture ' + i));
}

/* A fusion eats a second pet, and the road pays for it: sixteen Common eggs under one Divine. */
{
  const food = { fp: 750, gold: 0 }, from = { k: 0, fp: 0 }, to = { k: 4, fp: road[4].fp };
  const one = E.bill(road, from, to, { food }), all = E.bill(road, from, to, { food, all: true });
  const items = road.map(g => Math.ceil(g.fp / 750)), many = k => Math.pow(2, 4 - k);
  assert.equal(one.feed, items.reduce((s, n, k) => s + n * E.FEED[k].fame, 0));
  assert.equal(all.feed, items.reduce((s, n, k) => s + many(k) * n * E.FEED[k].fame, 0), 'every one of the sixteen is fed');
  assert.equal(all.fuse, E.FUSE.reduce((s, f, k) => s + many(k + 1) * f.fame, 0), 'fifteen fusions');
  assert.equal(all.items, items.reduce((s, n, k) => s + many(k) * n, 0));
  assert.equal(one.yard, all.yard, 'the yard is bought once');
  // Any point cuts the road in two without losing or paying anything twice (a food that divides each stage).
  const exact = { fp: 1e-3, gold: 0 }, mid = { k: 2, fp: road[2].fp / 2 };
  const whole = E.bill(road, from, to, { food: exact, all: true }), a = E.bill(road, from, mid, { food: exact, all: true }), b = E.bill(road, mid, to, { food: exact, all: true });
  assert(Math.abs(a.fuse + b.fuse - whole.fuse) < 1 && Math.abs(a.fp + b.fp - whole.fp) < 1);
  assert.equal(E.bill(road, from, to, { food, yard: 4 }).yard, 0, 'a yard already owned is not paid again');
}

/* A character's own pet starts where it stands: what it has passed costs nothing, its own levels shorten the stage it is in. */
{
  const own = E.roadOf(2, [70, 50, 0], 3), food = { fp: 750, gold: 0 }, to = { k: 4, fp: own[4].fp };
  assert.deepEqual(own.map(g => Boolean(g.past)), [true, true, false, false, false]);
  assert.deepEqual(own[2].start, [70, 50, 0], 'the road starts from its real levels');
  assert.equal(own[2].fp, E.fpTo(1, 50, 70), 'only the 2nd ability is left to feed');
  const alone = E.bill(own, { k: 2, fp: 0 }, to, { food }), all = E.bill(own, { k: 2, fp: 0 }, to, { food, all: true, std: road });
  assert.equal(alone.fuse, E.FUSE[2].fame + E.FUSE[3].fame);
  assert.equal(alone.yard, E.YARD[3].fame + E.YARD[4].fame, 'the yard it was fused in is behind it');
  // The other Rare and the other Legendary still come from Common eggs, four and eight of them: three fusions and seven.
  assert.equal(all.fuse - alone.fuse, (2 * 525 + 1750) + (4 * 525 + 2 * 1750 + 7000));
  const maxed = E.roadOf(4, [100, 100, 100], 3);
  assert.equal(maxed[4].fp, 0, 'a maxed Divine has nothing left');
  assert.equal(E.bill(road, { k: 0, fp: 0 }, { k: 1, fp: .01 }, { food }).items, Math.ceil(road[0].fp / 750), 'a point just past a fusion is not one more item to buy');
}

/* Where a pet stands on a road: a character's never goes before its own levels, and let go of, it keeps its rarity and its 1st level. */
{
  const own = E.roadOf(2, [61, 52, 0], 3), base = own[0].fp + own[1].fp;
  assert.deepEqual(E.locate(own, base, base).lv, [61, 52, 0], 'the road opens on its real levels');
  assert.equal(E.reach(own, base, 0, 40), base, 'a level it has passed is where it stands');
  assert.equal(E.locate(own, base, E.reach(own, base, 1, 65)).lv[1], 65);
  // Fed to its cap and not fused: its stage has nothing left in it, and a level it already has must not step into the next one.
  const fed = E.roadOf(2, [70, 70, 0], 3), end = fed[0].fp + fed[1].fp;
  assert.equal(fed[2].fp, 0);
  assert.equal(E.locate(fed, end, E.reach(fed, end, 0, 65)).k, 2, 'still a Rare');
  assert.equal(E.locate(fed, end, E.stageStart(fed, 3)).k, 3, 'a hair further it is fused');
  // Nobody's pet, from a character's: the same rarity, the same 1st ability.
  for (const [k, level] of [[0, 1], [0, 30], [1, 42], [2, 61], [2, 50], [3, 71], [4, 97]]) {
    const at = E.locate(road, 0, E.stand(road, k, level));
    assert.deepEqual([at.k, at.lv[0]], [k, level], E.RARITY[k] + ' ' + level + ' stands where it was');
  }
  const hatched = E.locate(road, 0, E.stand(road, 3, 1));
  assert.deepEqual([hatched.k, hatched.lv[0]], [3, 70], 'one hatched at that rarity stands at its beginning');
}

/* The food ranked first in gold is the one that makes the rest of the road cheapest, fees and all. */
for (const all of [false, true]) for (let k = 0; k < 5; k++) {
  const options = { pay: 'gold', all }, gold = f => E.bill(road, { k, fp: 0 }, { k: 4, fp: road[4].fp }, { pay: 'gold', all, food: f }).feed;
  const sold = D.foods.list.filter(f => f.gold).map(f => ({ f, worth: E.worth(f, road, k, options), gold: gold(f) })).sort((a, b) => b.worth - a.worth);
  assert.equal(sold[0].gold, Math.min(...sold.map(x => x.gold)), 'the best food at ' + E.RARITY[k] + ' is the cheapest road');
  assert.notEqual(sold[0].f.name, 'Soft Drink', 'a 15 gold drink pays the feeding fee thousands of times');
}
assert.equal(E.worth({ fp: 750, gold: 0 }, road, 1, { pay: 'fame' }), 15, 'fame counts the fee of the stage the pet is at');
assert.equal(E.worth({ fp: 750, gold: 0 }, road, 1, { pay: 'gold' }), null, 'what the shop does not sell has no worth in gold');

console.log('Pet Fame: the arithmetic reproduces RealmEye\'s totals; prices, yard, skins and food match the data.');

/* The cheapest Legendary: RealmEye's prices put together by hand for a 750 FP food, in fame. */
{
  const food = { fp: 750, gold: 0 };
  const items = fp => Math.ceil(fp / 750);
  // A Legendary egg needs only a Rare yard to hatch, and nothing fed for the full cap.
  const egg = E.cheapest(3, 'cap', 1, 0, 'fame', food);
  assert.strictEqual(egg.total, 525 + 3500, 'a Legendary egg costs the yard up to Rare');
  assert.strictEqual(egg.next, 0, 'a second Legendary egg costs nothing more');
  // Two Rare eggs, each fed 1 → 70 at Rare, fused in a Legendary yard.
  const rare = E.cheapest(2, 'cap', 1, 0, 'fame', food);
  assert.strictEqual(rare.yard, 525 + 3500 + 43750, 'fusing two Rares needs the Legendary yard');
  assert.strictEqual(rare.fuse, 7000);
  assert.strictEqual(rare.feed, 2 * items(E.fpTo(0, 1, 70)) * 175);
  assert.strictEqual(rare.levels[0], 70, 'two Rares at 70 give a Legendary at 70');
  assert.strictEqual(rare.levels.length, 3, 'the third ability opens at Legendary');
  assert.strictEqual(rare.cap, 90);
  // Unfed, the fusion's cap is the parents' first ability + 20: a weak Legendary.
  const unfed = E.cheapest(0, 'any', 1, 0, 'fame', food);
  assert.strictEqual(unfed.feed, 0);
  assert.strictEqual(unfed.fuse, 4 * 525 + 2 * 1750 + 7000, 'seven fusions from eight Common eggs');
  assert.strictEqual(unfed.cap, 21);
  // A yard already owned is not paid again.
  assert.strictEqual(E.cheapest(2, 'cap', 1, 3, 'fame', food).yard, 0);
  // Fed to 90: the levels before 70 are cheaper at Rare, so farming from Rare eggs beats the Legendary egg's feeding.
  const maxEgg = E.cheapest(3, 'max', 1, 3, 'fame', food), maxRare = E.cheapest(2, 'max', 1, 3, 'fame', food);
  assert.strictEqual(maxEgg.feed, items(E.fpTo(0, 1, 90)) * 625);
  assert(maxRare.next < maxEgg.next, 'two Rares fed to 70 then fused are cheaper to take to 90 than a Legendary egg');
}
