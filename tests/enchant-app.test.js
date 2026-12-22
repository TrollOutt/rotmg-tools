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

console.log('enchant calculator page contract: ok');
