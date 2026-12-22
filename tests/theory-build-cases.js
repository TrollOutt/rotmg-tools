'use strict';
/*
 * The build on the page: what may be on it, what is kept of it, and what a
 * link says of it. Run by tests/theory.test.js.
 */
const assert = require('assert/strict'), fs = require('fs'), path = require('path');
const harness = require('./theory-harness');
const root = path.join(__dirname, '..');
const raw = require('../data/TheoryCraft/theorycraft.json');
const read = file => fs.readFileSync(path.join(root, 'data', file), 'utf8');
const sources = {
  clientModText: read('Enchantment documents/client-enchantments.txt'),
  clientItemText: read('Items/client-items.txt'),
  clientArtifactText: read('Artifacts/client-artifacts.txt'),
  awakenText: read('Awakened Items/awakenedItems.txt')
};
const plain = value => JSON.parse(JSON.stringify(value));
const page = globals => harness(sources, raw, true, { EnchantItems: require('../web/items.js'),
  RealmI18n: { number: value => Number(value).toLocaleString('en-US') }, ...globals });
const goal = (t, id) => t.GOALS.find(one => one.id === id);

module.exports = function buildCases() {
  /* What the game does not let be enchanted carries no enchantment: none is offered, none is counted by the search. */
  {
    const t = page(), scythe = "Ferryman's Scythe";
    assert.equal(t.enchantsFor(scythe, [], 0).length, 0, 'the Scythe cannot be enchanted in the game');
    assert.equal(t.enchantsFor('Energy Staff', [], 0).length, 0, 'nor can the starter gear');
    assert.ok(t.enchantsFor('Staff of Iceblast', [], 0).length > 50, 'an ordinary staff still can');
    // The Scythe is the best Wizard weapon found, and stays it with nothing on it.
    const state = t.fresh('Wizard');
    state.boss = 'Marble Colossus'; state.against = 50;
    state.banned = {}; t.use(state);
    const found = t.optimise(t.bareOf(state), goal(t, 'dps'));
    for (const worn of Object.values(found.state.gear)) {
      assert.ok(t.enchantsFor(worn.name, [], 0).length || !worn.ench.some(Boolean), worn.name + ' is enchanted and cannot be');
    }
    // Set aside, it leaves the search an enchantable weapon: with it back in, the answer may only be better.
    state.banned = { [scythe]: true };
    const without = t.optimise(t.bareOf(state), goal(t, 'dps'));
    assert.ok(found.score >= without.score - 1e-6, 'a bare item is worn only when it beats an enchanted one');
    assert.equal(without.state.gear.weapon.ench.filter(Boolean).length, 4);
  }

  /* Fewer slots, fewer enchantments: what is no longer on the card is no longer counted, whichever way the copy came. */
  {
    const t = page(), state = t.fresh('Wizard'), dps = goal(t, 'dps');
    state.boss = 'Marble Colossus'; state.against = 50;
    state.gear.weapon.name = 'Staff of Iceblast';
    t.use(state);
    const bare = t.scoreOf(state, dps);
    const strong = t.enchantsFor('Staff of Iceblast', [], 0).find(one => one.mul && one.mul.dmg > 1);
    const dressed = plain(state);
    dressed.gear.weapon.ench = [null, strong.id, null, null];
    dressed.locked = { weapon: true, 'weapon:1': true };
    const worth = t.scoreOf(dressed, dps);
    assert.ok(worth > bare);
    t.use(dressed); t.setSlots(dressed, 'weapon', 2);
    assert.equal(t.scoreOf(dressed, dps), worth, 'a slot the copy still has keeps its enchantment');
    t.setSlots(dressed, 'weapon', 1);
    assert.equal(t.scoreOf(dressed, dps), bare, 'a slot the copy lost takes its enchantment with it');
    assert.deepEqual(plain(dressed.locked), { weapon: true }, 'and its padlock');
    // A build saved before that rule, and one saved with enchantments the item cannot carry.
    const saved = plain(state);
    saved.gear.weapon = { name: 'Staff of Iceblast', slots: 1, ench: [null, strong.id, null, null] };
    saved.locked = { 'weapon:1': true };
    saved.gear.ability.ench = [t.enchantsFor('Cobra Serpentis Scroll', [], 0)[0].id, null, null, null];
    const read = t.mended(saved);
    assert.deepEqual(plain(read.gear.weapon.ench), [null, null, null, null]);
    assert.deepEqual(plain(read.locked), {});
    assert.deepEqual(plain(read.gear.ability.ench), [null, null, null, null], 'the starter spell carries none');
    // A copy kept with no slot at all goes into the search, and comes out of it, with none.
    dressed.gear.weapon = { name: 'Staff of Iceblast', slots: 0, ench: [null, null, null, null] };
    assert.equal(t.bareOf(dressed).gear.weapon.slots, 0);
    assert.equal(t.optimise(t.bareOf(dressed), dps).state.gear.weapon.ench.filter(Boolean).length, 0);
  }

  /* A card says what an enchantment does, all of it, and what each piece brings. */
  {
    const t = page();
    const named = name => raw.enchants.find(one => one.name === name);
    const says = name => plain(t.doesEnch(named(name), null)).join(' · ');
    assert.equal(says('Overwhelming Strikes'), '+35% dmg · -20% rate');
    assert.equal(says('Kogbold Spirit'), '-5 DEF · on shot: +4 ATT +4 DEX');
    assert.equal(says('Attack -Life Tradeoff IV'), '+5 ATT -30 HP');
    assert.equal(says('OnHit Attack Boost IV'), '50% when hit: +8 ATT');
    assert.equal(says('OnShoot Heal IV'), '3% on shot: +50 HP');
    assert.equal(says('Hydroshock'), '+3 WIS · on ability: 500 dmg');
    assert.equal(says('N.O.V.A.'), '+5 WIS · on enemy hit: 40 dmg');
    assert.equal(says('Ice Rush'), '+4 ATT · +20% range · when hit: Berserk');
    for (const one of raw.enchants) for (const part of t.doesEnch(one, null)) {
      assert.ok(!/undefined|NaN|\$\d/.test(part), one.name + ' says ' + part);
    }
    assert.equal(t.shortEnch('Attack -Life Tradeoff IV'), 'ATT -HP IV');
    assert.equal(t.shortEnch('Attack to Dexterity Bonus III'), 'ATT to DEX III');
    assert.equal(t.shortEnch('Percentage Mana Regeneration IV'), 'MP regen % IV');
    assert.equal(t.shortEnch('Neo Alien OnShoot Vitality Boost'), 'Neo Alien VIT on shot');
    assert.equal(t.shortEnch('OnHit Berserk II'), 'Berserk when hit II');
    assert.equal(t.shortEnch("Adonis' Shot"), "Adonis' Shot", 'a name that is a name stays');

    const state = t.fresh('Wizard'), dps = goal(t, 'dps');
    state.boss = 'Marble Colossus'; state.against = 50;
    state.gear.weapon = { name: 'Staff of Iceblast', slots: 4, ench: [named('Damage Bonus IV').id, named('Damage Resistance IV').id, null, null] };
    t.use(state);
    const with_ = t.scoreOf(state, dps), measure = t.goalMeasure(state);
    const gone = plain(state); gone.gear.weapon.ench[0] = null;
    const share = -measure.change(t.withoutPiece(state, 'weapon', 0));
    assert.ok(Math.abs(share - (1 - t.scoreOf(gone, dps) / with_)) < 1e-12 && share > 0.04);
    assert.equal(measure.change(t.withoutPiece(state, 'weapon', 1)), 0, 'it brings nothing to the damage');
    assert.equal(measure.change(t.withoutPiece(state, 'weapon')), -1, 'with no weapon there is none');
    // Killing it is the same thing said in seconds: the same share.
    state.goals = ['kill'];
    assert.ok(Math.abs(-t.goalMeasure(state).change(t.withoutPiece(state, 'weapon', 0)) - share) < 1e-9);
  }

  /* A link reads as its sender read it, and a link from before reads as it always did. */
  {
    const base64 = { btoa: value => Buffer.from(value, 'binary').toString('base64'),
      atob: value => Buffer.from(value, 'base64').toString('binary') };
    const said = token => JSON.parse(base64.atob(token.replace(/-/g, '+').replace(/_/g, '/')));
    const kept = new Map(), location = { hash: '#theory' };
    const history = { state: null, replaceState(_, __, to) { location.hash = to; } };
    const t = page({ ...base64, location, history,
      localStorage: { getItem: key => kept.get(key) || null, setItem: (key, value) => kept.set(key, value) } });
    const state = t.fresh('Wizard');
    assert.deepEqual(Object.keys(said(t.packBuild(state))).sort(), ['e', 'g', 'k', 'm', 'r', 't', 'v'],
      'a build with nothing special about it makes the link it always made');
    state.name = 'My DPS wizard'; state.damage = 'all'; state.boss = 'Marble Colossus';
    state.assume = { Berserk: true, Damaging: true, Curse: false };
    state.goals = ['dps', 'stat:hp']; state.share = { dps: 70, 'stat:hp': 30 }; state.pinned = { 'stat:hp': true };
    const staff = t.enchantsFor('Staff of Iceblast', [], 0).find(one => one.mul);
    state.gear.weapon = { name: 'Staff of Iceblast', slots: 2, ench: [null, staff.id, null, null] };
    const back = t.unpackBuild(t.packBuild(state));
    for (const key of ['name', 'damage', 'goals', 'share', 'pinned', 'boss', 'gear', 'maxed', 'exalt'])
      assert.deepEqual(plain(back[key]), plain(state[key]), key);
    assert.deepEqual(plain(back.assume), { Berserk: true, Damaging: true });
    const read = one => t.numbersFor(one, 50).chosen;
    assert.equal(read(back), read(state), 'the reader sees the number the sender saw');
    // Nothing in a link is taken on trust.
    const odd = t.unpackBuild(base64.btoa(JSON.stringify({ v: 1, k: 'Wizard', g: [], n: 7, d: 'constructor',
      a: ['Berserk', 'Nonsense', 4], o: [['nope', 50], 'x', ['dps', 900], ['dps', 5]], s: [9, -1, 'a'] })));
    assert.equal(odd.name, 'Wizard build'); assert.equal(odd.damage, undefined);
    assert.deepEqual(plain(odd.assume), { Berserk: true });
    assert.deepEqual([plain(odd.goals), plain(odd.share)], [['dps'], {}]);
    assert.ok(Object.values(odd.gear).every(worn => worn.slots === 4));

    // Followed with the page already open: a tab of its own, shown, and read once.
    const mine = t.fresh('Knight');
    kept.set('rotmg.theorycraft.v1', JSON.stringify({ tabs: [mine], onTab: 0 }));
    t.recall(); t.recalled();
    location.hash = '#theory?build=' + t.packBuild(state);
    assert.equal(t.takeAddress(false), true);
    let now = t.tabsNow();
    assert.deepEqual([now.tabs.length, now.onTab, now.build.klass, now.build.name], [2, 1, 'Wizard', 'My DPS wizard']);
    assert.equal(location.hash, '#theory', 'a reload must not bring the sent build back over what was changed');
    now.build.gear.weapon.ench[1] = null; t.keep();
    assert.equal(t.takeAddress(false), false);
    assert.equal(t.tabsNow().tabs.length, 2);
    // The same link again, while its tab is as it was sent, shows that tab.
    now.build.gear.weapon.ench[1] = staff.id; t.keep();
    location.hash = '#theory?build=' + t.packBuild(state);
    t.takeAddress(false);
    assert.equal(t.tabsNow().tabs.length, 2);
    // A first visitor has the build that was sent, and no empty one beside it.
    location.hash = '#theory?build=' + t.packBuild(state);
    t.takeAddress(true);
    assert.deepEqual([t.tabsNow().tabs.length, t.tabsNow().build.klass], [1, 'Wizard']);
  }

  /* How a figure is said: a time as a time, a change as times over once a per cent says nothing. */
  {
    const t = page();
    assert.deepEqual([9.93, 119, 120, 2058.6, 3600, 7530, Infinity].map(t.lasting),
      ['9.9s', '119s', '2m 00s', '34m 19s', '1h 00m', '2h 05m', '\u2014']);
    assert.deepEqual([t.movedBy(91, 15107), t.movedBy(100, 108), t.movedBy(-2058, -12), t.movedBy(-12, -13), t.movedBy(0, 5), t.movedBy(5, 5)],
      ['×166', '+8%', '×172', '-8%', '', '']);
  }

  /* What an item would do to the build, in the picker and in the row of what comes next. */
  {
    const t = page(), state = t.fresh('Wizard'), dps = goal(t, 'dps');
    state.boss = 'Marble Colossus'; state.against = 50;
    const attack = raw.enchants.find(one => one.name === 'Attack Bonus IV');
    state.gear.weapon = { name: 'Staff of Iceblast', slots: 4, ench: [null, attack.id, null, null] };
    t.use(state);
    const measure = t.goalMeasure(state), was = plain(state);
    const scythe = t.wearing(state, 'weapon', "Ferryman's Scythe");
    assert.deepEqual(plain(scythe.gear.weapon.ench), [null, null, null, null], 'it cannot carry the enchantment');
    assert.deepEqual(plain(state), was, 'and the build on the page is not touched by asking');
    const gain = t.gainOf(measure, scythe);
    assert.ok(Math.abs(gain.share - (t.scoreOf(scythe, dps) / t.scoreOf(state, dps) - 1)) < 1e-12);
    assert.equal(gain.tone, 'up'); assert.match(gain.says, /^\+[\d.]+%$/);
    assert.equal(t.gainOf(measure, state).says, '=');
    assert.equal(t.gainOf(measure, t.wearing(state, 'weapon', null)).says, '-100%');

    const next = t.upgradesFrom(state);
    assert.ok(next.length > 2);
    for (let i = 1; i < next.length; i++) assert.ok(next[i - 1].share >= next[i].share, 'the best comes first');
    for (const hand of ['weapon', 'ability', 'armor', 'ring']) assert.ok(next.filter(one => one.hand === hand).length <= 2);
    for (const one of next) assert.ok(one.share > 0 && one.name !== state.gear[one.hand].name);
    // The first of a slot is the most any single item can do there.
    const ring = next.find(one => one.hand === 'ring');
    const most = Math.max(...t.compatibleItemsFor('ring', 'Wizard', state).map(one => measure.change(t.wearing(state, 'ring', one.name))));
    assert.ok(Math.abs(ring.share - most) < 1e-9);
    // Neither a kept slot nor an item set aside is ever offered.
    state.locked = { weapon: true }; state.banned = { [ring.name]: true };
    assert.ok(!t.upgradesFrom(state).some(one => one.hand === 'weapon' || one.name === ring.name));
  }

  /* Two builds side by side are measured on the one on screen: its target, its distance, its damage, its effects. */
  {
    const t = page(), mine = t.fresh('Wizard'), other = t.fresh('Knight');
    Object.assign(mine, { boss: 'Marble Colossus', against: 50, range: 0, damage: 'all', assume: { Berserk: true } });
    Object.assign(other, { boss: 'Void Emperor', against: 90, range: 6, damage: 'weapon', assume: {} });
    t.use(mine);
    const held = t.measuredLike(other);
    assert.deepEqual([held.klass, held.boss, held.against, held.range, held.damage, plain(held.assume)],
      ['Knight', 'Marble Colossus', 50, 0, 'all', { Berserk: true }]);
    assert.equal(other.boss, 'Void Emperor', 'the other tab keeps its own');
    const figures = t.fightFigures(held);
    assert.equal(figures.damage, t.numbersFor(held, 50).chosen);
    assert.ok(Math.abs(figures.kill - 187500 / figures.damage) < 1e-9);
    const worn = (name, ...ench) => ({ name, slots: 4, ench });
    assert.equal(t.slotApart(worn('A', 'x', null, 'y'), worn('A', 'y', 'x', null)), null, 'the order of the slots is not a difference');
    assert.deepEqual(plain(t.slotApart(worn('A', 'x'), worn('B', 'x'))), { item: 'B' });
    assert.deepEqual(plain(t.slotApart(worn('A', 'x', 'y'), worn('A', 'x', null))), { many: 1 });
    assert.deepEqual(plain(t.slotApart(worn('A', 'x', 'x'), worn('A', 'x', 'z', 'w'))), { many: 2 });
  }
};
