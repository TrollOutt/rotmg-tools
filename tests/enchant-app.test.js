'use strict';

/*
 * What the calculator page works out around the engine: which artifacts it
 * may name, how it writes the tiers a slot accepts, what a plan adds up to.
 * The real functions of web/app.js, run without its page.
 */

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { sourceSlice } = require('./source-slice');
const engine = require('../web/engine.js');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const app = read('web', 'app.js').replace(/\r\n/g, '\n');
const data = engine.buildDataset({
  clientModText: read('data', 'Enchantment documents', 'client-enchantments.txt'),
  clientItemText: read('data', 'Items', 'client-items.txt'),
  clientArtifactText: read('data', 'Artifacts', 'client-artifacts.txt'),
  awakenText: read('data', 'Awakened Items', 'awakenedItems.txt')
});
const slice = sourceSlice(app, 'web/app.js');
function run(parts, names, context) {
  const box = Object.assign({ module: { exports: {} } }, context);
  vm.runInNewContext(parts.map(([from, to]) => slice(from, to)).join('\n') + `\nmodule.exports = { ${names} };`, box, { filename: 'web/app.js (slices)' });
  return box.module.exports;
}
const plain = value => JSON.parse(JSON.stringify(value));

/* ------------------------------------------------------------------ *
 * An artifact you do not have, or a kind you left out, is no answer   *
 * ------------------------------------------------------------------ */
{
  const state = { data, filters: { tarot: true, special: true, engraving: false, premium: false }, artifactBlacklist: new Set() };
  const { tableRows, isAllowedRow } = run([
    ['function artifactKind(artifact)', 'const KIND_LABEL ='],
    ['const TABLE_ROWS = 10;', '/*\n * The artifacts you are willing to use.'],
    ['function blacklistedArtifacts()', 'function markArtifact('],
  ], 'tableRows, isAllowedRow', { state });
  const cfg = { type: 'WEAPON', dust: 'Green', item: '', slots: 1, locks: [], desired: 'Attack Bonus', goals: [], tiers: new Set([1, 2, 3, 4]), subtypes: new Set() };
  const rows = data.artifacts.map(one => engine.evaluate(data, cfg, one)).sort((a, b) => b.odds - a.odds);

  const first = tableRows(rows);
  const best = first.rows.find(row => !first.off.has(row)).artifact.name;
  assert(best !== 'No Artifact' && isAllowedRow(rows.find(row => row.artifact.name === best)), 'APP-001 the best row is a usable artifact');
  assert([...first.off].every(row => ['engraving', 'premium'].some(kind => new RegExp(kind, 'i').test(row.artifact.name) || row.artifact.labels.has(kind.toUpperCase()))),
    'APP-001 only the kinds left out are greyed');

  state.artifactBlacklist.add(best);
  const after = tableRows(rows);
  assert(!after.rows.some(row => row.artifact.name === best), 'APP-002 an artifact marked unavailable leaves the table');
  assert(after.cheapest.artifact.name !== best && !isAllowedRow(rows.find(row => row.artifact.name === best)),
    'APP-002 and is never named the cheapest');
  assert(isAllowedRow(rows.find(row => row.artifact.name === 'No Artifact')), 'APP-002 rolling without an artifact is always allowed');
}

/* ------------------------------------------------------------------ *
 * The picker's filters stay while any of them has something to show    *
 * ------------------------------------------------------------------ */
{
  const chip = dataset => ({ dataset, hidden: false, innerHTML: '', classList: { toggle() {} }, setAttribute() {}, querySelector: () => ({}) });
  const kinds = ['AWAKENED', 'UNIQUE'].map(kind => chip({ kind }));
  const stats = ['ATTACK', 'LIFE'].map(stat => chip({ stat }));
  const gap = { hidden: false };
  const list = selector => (selector.startsWith('[data-kind]') ? kinds : stats).filter(one => !selector.includes(':not([hidden])') || !one.hidden);
  const bar = { hidden: false, querySelector: selector => (selector === '.picker-kinds-gap' ? gap : list(selector)[0] || null), querySelectorAll: list };
  const mods = names => names.map(name => data.byName.get(name));
  const state = { data, picker: null };
  const { renderPickerKinds } = run([['const PICKER_STATS = [', 'function togglePickerStat(']], 'renderPickerKinds', { state, $: () => bar });
  const shown = names => {
    state.picker = { candidates: mods(names), kinds: new Set(), stats: new Set() };
    renderPickerKinds();
    return [bar.hidden, gap.hidden];
  };
  assert.deepEqual(shown(['Attack Bonus', 'Unholy Spirits']), [false, false], 'APP-003 kinds and stats, with a line between');
  assert.deepEqual(shown(['Attack Bonus']), [false, true], 'APP-003 no Unique left: the stats stay');
  assert.deepEqual(shown(['Unholy Spirits']), [false, true], 'APP-003 no stat left: the kinds stay');
  assert.deepEqual(shown([]), [true, true], 'APP-003 nothing to filter: no bar');
}

/* ------------------------------------------------------------------ *
 * What a search gained: a share of damage, points of a stat           *
 * ------------------------------------------------------------------ */
{
  const { gainSaid } = run([['function gainSaid(', 'function undoOptimize()']], 'gainSaid', { RealmI18n: { number: value => String(value) } });
  assert.equal(gainSaid('dps', 1240, 1515), '+22.2%', 'APP-004 damage is said as a share');
  assert.equal(gainSaid('stat:def', 25, 40), '+15', 'APP-004 a stat is said in points');
  assert.equal(gainSaid('dps', 0, 10), '', 'APP-004 a share of nothing is not said');
}

/* ------------------------------------------------------------------ *
 * A card on its way in gives up its turn when the other takes it back *
 * ------------------------------------------------------------------ */
{
  const timers = new Map();
  let next = 0, now = 1000;
  const card = hidden => {
    const has = new Set();
    return { hidden, classList: { add: name => has.add(name), remove: (...names) => names.forEach(name => has.delete(name)), contains: name => has.has(name) } };
  };
  const cards = { artifactCard: card(false), planCard: card(true), buildPlan: {} };
  const { beginResultSwap } = run([
    ['const SWAP_OUT = 300;', 'const SWAP_IN = 420;'],
    ["const RESULT_CARDS = ['artifactCard', 'planCard'];", 'async function runCalculation('],
  ], 'beginResultSwap', {
    $: id => cards[id], state: {}, goalCount: config => config.goals, Date: { now: () => now },
    setTimeout: (what, wait) => { timers.set(++next, { what, at: now + wait }); return next; }, clearTimeout: id => timers.delete(id)
  });
  const pass = ms => {
    now += ms;
    for (const [id, timer] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (timers.has(id) && timer.at <= now) { timers.delete(id); timer.what(); }
  };
  beginResultSwap({ goals: 4 });
  pass(100);
  beginResultSwap({ goals: 1 });
  for (let step = 0; step < 10; step++) pass(100);
  assert.deepEqual([cards.artifactCard.hidden, cards.planCard.hidden], [false, true],
    'APP-005 undone while the plan was on its way in: the table is back, and no empty plan over it');
}

/* ------------------------------------------------------------------ *
 * A tier belongs to an enchantment that has tiers, and leaves with it *
 * ------------------------------------------------------------------ */
{
  const byTier = new Map([
    ['OnShoot Magic', [20, 30, 40, 50].map(mp => `3% Chance On Shoot while below 80% Mp to restore ${mp} Mp, 15 second cooldown`)],
    ['OnHit Armored', [4, 5, 6, 7].map(time => `On Hit for at least 20 damage ${time * 5}% chance to gain Armored for ${time} seconds, Cooldown 20 seconds.`)]
  ]);
  const { wantedName, tierFigures } = run([
    ['const STAT_SPELLINGS = {', '// One accepted option on its chip'],
    ['const ALL_TIERS = [1, 2, 3, 4];', 'function cfg()'],
    ['const A_NUMBER =', '/* A choice of several shows the figure'],
    ['const isTiered = name', '/* The description over the tiers'],
  ], 'wantedName, tierFigures', { html: String, EnchantEngine: engine, itemOptimizerEnchantKey: name => name, state: { data, theory: { byTier } } });
  assert(/tier-mark">IV</.test(wantedName('Attack Bonus', new Set([4]))), 'APP-006 the tier asked for is said');
  assert(!/tier-mark/.test(wantedName('Unholy Spirits', new Set([4]))), 'APP-006 but never of an enchantment that has none');
  assert.deepEqual(plain(tierFigures('OnShoot Magic')[3]), [{ text: '+50', stat: 'mana' }], 'APP-007 "Mp" is Mana too');
  assert.deepEqual(plain(tierFigures('OnHit Armored')[3]), [{ text: '+35%', stat: '' }, { text: '+7s', stat: '' }], 'APP-007 seconds are said as seconds');
}
{
  const slots = [{ index: 1, name: 'Attack Bonus', locked: false, tiers: [4] }, { index: 2, name: 'Gone', locked: true, tiers: [4] }];
  const hint = { hidden: true, textContent: '' }, nothing = () => {};
  let item = 'Staff';
  const { refresh } = run([
    ['function emptySlot(', '/* What one reroll costs'],
    ['/* What left the slots, said until', '/*\n * Runs are coalesced and versioned.'],
  ], 'refresh', {
    $: () => hint, state: { ready: true, data, slots }, cfg: () => ({ slots: 4 }), eligibleForItem: () => true, conflictWith: () => null,
    captureSetup: () => ({ item, slots }), renderSubtypes: nothing, renderHeaderIcons: nothing, renderSlots: nothing,
    renderItemOptimizer: nothing, loadTierValues: nothing, renderCalculateState: nothing, saveSetup: nothing
  });
  refresh();
  assert.deepEqual(plain(slots), [{ index: 1, name: 'Attack Bonus', locked: false, tiers: [4] }, { index: 2, name: '', locked: false, tiers: null }],
    'APP-008 a slot that loses its enchantment asks for no tier');
  assert(!hint.hidden && hint.textContent.includes('Gone'), 'APP-009 what left the slots is said');
  refresh();
  assert(!hint.hidden, 'APP-009 and stays said when the same setup is drawn again');
  item = 'Bow';
  refresh();
  assert(hint.hidden, 'APP-009 until the setup changes');
}

{
  const { baseOf } = run([['function baseOf(item)', '/* ------------------------------------------------------------------ *\n * Configuration read']], 'baseOf',
    { resolveItem: name => (name.trim() === 'Alien item' ? { special: 'ALIEN' } : null) });
  assert.deepEqual([plain(baseOf('Alien item')), plain(baseOf(42)), plain(baseOf(''))], [['ALIEN'], [], []],
    'APP-014 a saved item that is not a name does not stop the page');
}

/* ------------------------------------------------------------------ *
 * The total of a build: a tab saved without its setup is a row too    *
 * ------------------------------------------------------------------ */
{
  const state = { data, filters: {}, activeTab: 'a', tabs: [{ id: 'a', label: 'Bare', group: { id: 'g' } }, { id: 'b', label: 'Bow', setup: { item: 'Bow' }, group: { id: 'g' } }] };
  const { groupTotalRows } = run([['const groupPlans = new Map();', 'function groupTotal(group)']], 'groupTotalRows',
    { state, blacklistedArtifacts: () => new Set(), html: String, itemArt: () => '', dustIcon: () => '', count: String, plural: String, needsHtml: () => '' });
  const rows = groupTotalRows('g');
  assert(rows.includes('Bare') && rows.includes('Bow') && rows.includes('Adding up'), 'APP-010 every tab of the build has its row');
}

/* ------------------------------------------------------------------ *
 * Back on the page: a total cut short goes on, and sprites that       *
 * never came do not keep the items away                               *
 * ------------------------------------------------------------------ */
(async () => {
  const seen = [];
  const state = { ready: true, itemArt: null, openTotal: 'g' };
  const { ensureEnchantPage, openItemPicker, itemFilters } = run([
    ['let itemArtLoading = null;', '/* ------------------------------------------------------------------ *\n * Which client these numbers came from'],
    ['let enchantPageLoading = null;', 'function ensureNewsPage()'],
    ['/* The filters over the items: within', 'const ITEM_RANKS ='],
    ['function clearItemFilters()', 'function toggleItemFilter(button)'],
    ['async function openItemPicker()', '/* The bar is the enchantment picker\'s too'],
  ], 'ensureEnchantPage, openItemPicker, itemFilters', {
    state, appLoading: null, BUNDLE: null, indexSheetStyleUrl: () => '', fetch: () => Promise.reject(new Error('offline')),
    document: { body: { dataset: { page: 'enchant' } }, documentElement: { style: { setProperty() {} } } },
    renderTabs: () => seen.push('tabs'), refresh: () => seen.push('refresh'),
    $: () => ({ focus() {} }), rememberPickerOpener() {}, drawItemFilters() {}, renderItemPickerList() {}
  });
  await ensureEnchantPage();
  assert.deepEqual(seen, ['tabs', 'refresh'], 'APP-011 the total left open is drawn again, which starts it again');
  assert(state.itemArtFailed, 'APP-012 a sheet that did not come is known, so the items are drawn without it');
  itemFilters.type.add('RING');
  await openItemPicker();
  assert.equal(itemFilters.type.size, 0, 'APP-013 the item picker opens on every item');
  console.log('enchant calculator page contract: ok');
})().catch(error => { console.error(error); process.exitCode = 1; });
