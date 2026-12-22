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
const page = globals => harness(sources, raw, true, { EnchantItems: require('../web/items.js'), ...globals });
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
};
