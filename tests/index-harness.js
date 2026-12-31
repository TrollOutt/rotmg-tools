'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const assert = require('assert/strict');
const { normalizeSource } = require('./source-slice');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.resolve(root, file), 'utf8');

// Reach the existing data loaders and browse closure, as the Theory harness does.
// No duplicate search, filtering, sorting or family implementation lives here.
// loadArchive=false models the true pre-overlay catalogue; archive=false alone
// retains the historical aggregate-map suppression used by the older corpora.
module.exports = async function (engine, browseSource = read('web/index-browse.js'), { archive = false, loadArchive = true } = {}) {
  browseSource = normalizeSource(browseSource);
  const pageMarker = 'return { start, show, open, card, door, close, data, __test: { createOpenController } };';
  const page = read('web/index-page.js');
  assert(page.includes(pageMarker), 'Index data-loader export marker moved');
  const context = {
    window: {}, module: { exports: {} },
    fetch: async file => {
      const resolved = path.resolve(root, 'web', file);
      return { ok: fs.existsSync(resolved), text: async () => read(resolved) };
    }
  };
  vm.runInNewContext(page.replace(pageMarker, `return {
    async prepare() {
      await load(); await loadStatuses(); await loadEvents();
      ${loadArchive ? 'await loadRealmEyeArchive();' : ''} await loadDungeonDifficulties();
      return { all, slots: all.slots, difficulty: dungeonDifficultyOf, archive: () => ${archive ? 'realmeyeArchive' : 'null'} };
    }
  };`), context);
  const data = await context.module.exports.prepare();
  const marker = 'window.RealmIndexBrowse = { mount };';
  const resultMarker = 'results(box, { d, g, all, rows });';
  // The search page reads "ut" and "wizard" as properties (IX.ask); the corpora below hold the matching by name alone.
  const askMarker = 'const asked = IX.ask(S.q, 800), hits = asked.hits;';
  assert(browseSource.includes(marker) && browseSource.includes(resultMarker), 'Index browse harness markers moved');
  assert(!browseSource.includes('IX.ask(') || browseSource.includes(askMarker), 'Index search page harness marker moved');
  let captured;
  let filterDependencies;
  let creations = 0, filterCreations = 0, groupingCreations = 0, familyCreations = 0, familyDependencies;
  const browse = {
    window: {}, document: { getElementById: () => null }, module: { exports: {} }, clearTimeout, URLSearchParams, location: { hash: '' },
    // What another version or a hand left behind: a list was expected, the Index opens all the same.
    localStorage: { getItem: () => '{"weapon":1}' },
    IndexSearch: { createSearch(deps) { creations++; return engine.createSearch(deps); } },
    IndexFilter: { createFilter(deps) { filterCreations++; filterDependencies = deps; return require('../web/index-filter').createFilter(deps); } },
    IndexGrouping: { createGrouping(deps) { groupingCreations++; return require('../web/index-grouping').createGrouping(deps); } },
    IndexFamilies: { createFamilies(deps) { familyCreations++; familyDependencies = deps; return require('../web/index-families').createFamilies(deps); } },
    capture: value => { captured = value; }
  };
  vm.runInNewContext(browseSource.replace("box.dataset.fam = '';", '').replace('function landing(box) {', 'function landing(box) { capture({ all: [], rows: [] }); return;')
    .replace(resultMarker, 'capture({ d, g, all, rows });')
    .replace(askMarker, 'const asked = { narrows: [], near: [] }, hits = IX.search(S.q, 800);')
    .replace(/(const fams = \[...per.keys\(\)\];)\n[\s\S]*?(    const parts = new Map\(\);)/, '$1\n$2')
    .replace('    const ctx = { d: null };', '    capture({ all: hits, rows: shownHits, groups: pending }); return; const ctx = { d: null };')
    .replace(marker, `window.RealmIndexBrowse = {
      IX, facetOptions: prepareFacets, grouped, groupsFor, buildDomains, readRecords, readArchive,
      dungeonGives, gaveTo, classHolds, sampleOf, isKind,
      ...(typeof placeOpen === 'function' ? { place(id) { for (const k of KEYS) S[k] = ''; S.open = id; const found = placeOpen(); return { found, f: S.f, s: S.s }; } } : {}),
      ...(typeof SORTS === 'object' ? { sortOf(hash) { location.hash = hash; readHash(); return S.sort; } } : {}),
      familyMembership: families.familyMembership, eventFaces: families.eventFaces,
      configure(data) { D = data; readRecords(); buildDomains(); },
      select(state) {
        for (const k of KEYS) S[k] = '';
        S.tags = new Set(); S.tech = false;
        Object.assign(S, state); mid();
      }
    };`), browse);
  const api = browse.window.RealmIndexBrowse;
  api.configure(data);
  return { ...api, window: browse.window, select(state) { api.select(state); return captured; }, filterDependencies: () => filterDependencies, familyDependencies: () => familyDependencies, familyCreations: () => familyCreations, groupingCreations: () => groupingCreations, filterCreations: () => filterCreations, creations: () => creations };
};
