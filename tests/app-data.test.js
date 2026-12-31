'use strict';
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const AppData = require('../web/app-data'), engine = require('../web/engine'), items = require('../web/items');
const harness = require('./app-harness');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const corpus = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'app-data-corpus.json.gz'))));
// This corpus was frozen from app.js at the recorded base, before extraction.
// Encode undefined/non-finite values too, rather than losing object properties.
const plain = x => JSON.parse(JSON.stringify(x, (_, v) => v === undefined ? { $undefined: true }
  : typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)) ? { $number: String(v) } : v));
const capture = fn => { try { return { value: plain(fn()) }; } catch (error) { return { error: error.name }; } };
const sources = {
  clientModText: read('data/Enchantment documents/client-enchantments.txt'),
  clientItemText: read('data/Items/client-items.txt'),
  clientArtifactText: read('data/Artifacts/client-artifacts.txt'),
  awakenText: read('data/Awakened Items/awakenedItems.txt')
};
const data = engine.buildDataset(sources);
items.loadClient(sources.clientItemText);
const state = { data };
let catalogue = items;
const api = AppData.createItemResolver({ getData: () => state.data, getItems: () => catalogue });
const source = read('web/app.js').replace(/\r\n/g, '\n');
const adapters = [source, source.replace(/\n/g, '\r\n')].map(text => harness(state, () => catalogue, text));
const [adapter] = adapters;
let cases = 0;
// The corpus predates the tier a sent enchantment now carries: everything else
// about a hand-over is compared with it, and the tiers are checked below.
function apart(answer) {
  for (const slot of (answer.value && answer.value.setup.slots) || []) delete slot.tiers;
  return answer;
}
function parity(actual, expected, label) { assert.deepEqual(actual, expected, label); cases++; }
for (const [name, expected] of corpus.resolve) parity(capture(() => api.resolveItem(name)), expected, 'item: ' + name);
for (const [name, expected] of corpus.enchant) parity(capture(() => api.handoverEnchantName(name)), expected, 'enchant: ' + name);
for (const [said, expected] of corpus.handover) parity(apart(capture(() => api.handoverSetup(said))), expected, 'handover: ' + said.item);
parity(plain(api.knownItemNames()), corpus.names, 'ordered, deduplicated picker names');
// Both line endings retain all frozen results and exactly one shared factory.
for (const adapter of adapters) {
  for (const [name, expected] of corpus.resolve) {
    assert.deepEqual(capture(() => adapter.resolveItem(name)), expected);
  }
  for (const [said, expected] of corpus.handover) {
    assert.deepEqual(apart(capture(() => adapter.handoverSetup(said))), expected);
  }
  for (const [name, expected] of corpus.enchant) {
    assert.deepEqual(capture(() => adapter.handoverEnchantName(name)), expected);
  }
  assert.deepEqual(plain(adapter.knownItemNames()), corpus.names);
  assert.equal(adapter.creations(), 1);
}

// Fresh results, original awakening arrays, and no memoized names or lookups.
for (const [name, awakening] of data.awakenings) {
  const a = api.resolveItem(name), b = api.resolveItem(name);
  assert.notStrictEqual(a, b);
  assert.strictEqual(a.awoken, awakening);
  assert.strictEqual(b.awoken, awakening);
  assert.strictEqual(adapter.resolveItem(name).awoken, awakening);
}
const wikiOnly = [...items.index.keys()].find(n => !data.awakenings.has(n) && api.resolveItem(n)?.source === 'wiki');
assert.notStrictEqual(api.resolveItem(wikiOnly).awoken, api.resolveItem(wikiOnly).awoken);
assert.notStrictEqual(api.knownItemNames(), api.knownItemNames());
const name = data.byName.keys().next().value;
const repeated = api.handoverSetup({ item: wikiOnly, slots: [name, name, name, name, name] });
assert.equal(repeated.setup.slots.length, 4);
assert(repeated.setup.slots.every(s => s.name === name && s.locked === false));
assert.notStrictEqual(repeated.setup.slots[0], repeated.setup.slots[1]);

// A build sent with its tiers is asked for with them: this one, or better.
{
  const slots = api.handoverSetup({ item: 'Staff of the Cosmic Whole',
    slots: ['Attack Bonus IV', 'Dexterity Bonus II', 'Attack -Mana Tradeoff I', 'Unholy Spirits'] }).setup.slots;
  assert.deepEqual(slots, [
    { name: 'Attack Bonus', locked: false, tiers: [4] },
    { name: 'Dexterity Bonus', locked: false, tiers: [2, 3, 4] },
    { name: 'Attack -Mana Tradeoff', locked: false, tiers: [1, 2, 3, 4] },
    { name: 'Unholy Spirits', locked: false }
  ], 'the tier of a sent enchantment is the lowest its slot accepts');
  assert.deepEqual(api.handoverSetup({ item: 'Staff of the Cosmic Whole', slots: ['Attack Bonus'] }).setup.slots,
    [{ name: 'Attack Bonus', locked: false }], 'a name without a tier asks for any of them');
}

// What the client says an item is, and what a search finds it by.
{
  const of = name => { const { rank, tier, family, familyName } = api.itemKind(name); return [rank, tier, family, familyName]; };
  assert.deepEqual(of('Staff of the Cosmic Whole'), ['T12', 12, 'STAFF', 'Staves'], 'a tiered item is its tier, not "Untiered"');
  assert.deepEqual(of('Abyssal Insignia').slice(0, 2), ['ST', -1], 'a set item is ST');
  assert.deepEqual(of('Acidic Slasher').slice(0, 2), ['UT', -1], 'an untiered item is UT');
  assert.deepEqual(of('Tier 9 Weapon'), ['T9', 9, '', 'Other weapons'], 'a placeholder is the tier in its name');
  const seen = { T: 0, ST: 0, UT: 0, '': 0 };
  for (const item of api.knownItemNames()) { const kind = api.itemKind(item); seen[kind.tier >= 0 ? 'T' : kind.rank]++; }
  assert(seen.T > 300 && seen.ST > 300 && seen.UT > 300 && seen[''] < 5, 'nearly every item has a tier or a kind');

  const finds = query => api.knownItemNames().filter(item => AppData.itemMatches(api.itemKind(item), query));
  assert.deepEqual(finds('t12 staff'), ['Staff of the Cosmic Whole', 'Staff of the Cosmic Whole (SB)']);
  assert(finds('ut bow').length > 20 && finds('UT bow').every(item => api.itemKind(item).rank === 'UT'), '"ut" is a kind, not letters in a name');
  assert(finds('t1').every(item => api.itemKind(item).rank === 'T1'), '"t1" is not T12');
  assert.deepEqual(finds('st abraham'), ["St. Abraham's Wand"], 'a kind that is a word of the name finds it');
  assert(finds('cosmic').includes('Staff of the Cosmic Whole') && finds('red staff').includes('Staff of the Cosmic Whole'));
}

const edgeCases = [
  ['missing', null, null], ['empty', { awakenings: new Map(), byName: new Map() }, null], ['partial', {}, null],
  ['fallback', { awakenings: new Map([['Neo Épée', ['alien']], ['Épée', []], ['épée', ['missing']], ['Empty', null], ['Duplicate', ['alien', 'alien']]]),
    byName: new Map([['alien', { tags: new Set(['ALIEN']), itemTags: new Set(['ABILITY', 'WEAPON']) }], ['Oryx’s Rage IV', {}], ['Oryx-Rage II', {}], ['Oryx Rage I', {}], ['Oryx Rage III', {}]]) }, null],
  ['incomplete-known', { awakenings: new Map([['Neo Épée', ['alien']]]), byName: new Map([['alien', { tags: new Set(['ALIEN']), itemTags: new Set() }]]) },
    { index: new Map([['Neo Épée', {}], ['Known', { name: 'Known', type: 'RING', dust: 'Red', tiered: true, note: 'kept', base: 'NEO_ALIEN' }]]), lookup(n) { return this.index.get(n); } }]
];
const edges = [];
for (const [label, d, c] of edgeCases) {
  state.data = d; catalogue = c === null ? undefined : c;
  for (const q of ['', ' ', 'Neo Épée', 'NEO ÉPÉE', ' ÉPÉE ', 'épée', 'Epee', 'Empty', 'Duplicate', 'Known', null, undefined, NaN, Infinity, -Infinity, 0, 1])
    edges.push([label, 'resolve', String(q), capture(() => api.resolveItem(q))]);
  edges.push([label, 'names', '', capture(() => api.knownItemNames())]);
  for (const q of ['', null, undefined, 0, 1, NaN, Infinity, 'oryx rage', 'oryx rage IV', 'oryx rage V', 'Oryx’s Rage IV', 'oryx-rage II', 'ÉPÉE'])
    edges.push([label, 'enchant', String(q), capture(() => api.handoverEnchantName(q))]);
  for (const said of [{ item: '' }, { item: 'Neo Épée', slots: [] }, { item: 'Known', slots: ['oryx rage IV', 'oryx rage V', 'oryx rage', null, 'oryx rage', 'oryx rage'] }, { item: 'Neo Épée', slots: 'invalid' }])
    edges.push([label, 'handover', JSON.stringify(said), capture(() => api.handoverSetup(said))]);
}
parity(edges, corpus.edge, 'missing/partial sources, case, accents, ranks, duplicates, empty and non-finite inputs');
cases += edges.length - 1;

// Dependencies are live, including mid-call replacement by a catalogue lookup.
const old = ['old'], next = ['new'];
state.data = { awakenings: new Map([['Live', old]]), byName: new Map() };
catalogue = undefined;
assert.strictEqual(api.resolveItem('Live').awoken, old);
state.data = { awakenings: new Map([['Live', next]]), byName: new Map() };
assert.strictEqual(api.resolveItem('Live').awoken, next);
assert.strictEqual(adapter.resolveItem('Live').awoken, next);
state.data.awakenings.set('Added', []);
assert.deepEqual(api.knownItemNames(), ['Added', 'Live']);
catalogue = { index: new Map([['Known live', {}]]), lookup: n => ({ name: n, type: 'RING', dust: 'Red' }) };
assert.equal(api.resolveItem('Live').source, 'both');
assert.equal(api.resolveItem('Live').type, 'RING');
assert.deepEqual(api.knownItemNames(), ['Added', 'Known live', 'Live']);
catalogue.index = new Map([['Rebuilt index', {}]]);
assert.deepEqual(adapter.knownItemNames(), ['Added', 'Live', 'Rebuilt index']);
catalogue.lookup = n => { state.data = { awakenings: new Map([['Live', old]]), byName: new Map() }; return { name: n, type: 'WEAPON', dust: 'Green' }; };
assert.strictEqual(api.resolveItem('Live').awoken, old);
state.data.byName = new Map([['New Charm II', {}]]);
assert.equal(api.handoverEnchantName('new-charm II'), 'New Charm II');
state.data.byName = new Map([['New Charm IV', {}]]);
assert.equal(adapter.handoverEnchantName('new-charm'), 'New Charm IV');
assert.equal(adapter.creations(), 1);
// A present but malformed library is not an absent script: keep its failure.
catalogue = null;
assert.throws(() => api.resolveItem('Live'), TypeError);
assert.throws(() => api.knownItemNames(), TypeError);
assert.throws(() => adapter.resolveItem('Live'), TypeError);
assert.throws(() => adapter.knownItemNames(), TypeError);
// Construction itself must neither read dependencies nor touch a browser API.
const isolated = {};
vm.runInNewContext(read('web/app-data.js'), isolated);
let reads = 0;
const independent = isolated.AppData.createItemResolver({ getData() { reads++; return null; }, getItems() { reads++; return undefined; } });
assert.equal(reads, 0);
assert.equal(independent.resolveItem(''), null);
assert.equal(reads, 0);
assert.deepEqual([...independent.knownItemNames()], []);
assert.equal(reads, 2);
console.log(`App data parity: ${cases} frozen cases identical; references, live sources, one factory and DOM independence verified.`);
