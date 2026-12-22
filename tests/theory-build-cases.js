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
};
