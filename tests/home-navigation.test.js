'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { sourceSlice } = require('./source-slice');
const root = path.join(__dirname, '..');

// Run the real ring catalogue against the pages in each HTML document.
function modulesFor(app, html) {
  const pages = app.match(/const PAGES = \{[\s\S]*?\};/);
  const start = app.indexOf('const MODULES = [');
  const end = app.indexOf('const NS = ', start);
  assert(pages && start >= 0 && end > start, 'Home navigation declarations are extractable');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  return vm.runInNewContext(pages[0] + '\n' + app.slice(start, end) + '\nMODULES', {
    document: { getElementById: id => ids.has(id) ? { id } : null },
    RealmI18n: { t: key => key }
  });
}
module.exports = { modulesFor };

if (require.main === module) {
  const app = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
  const destinations = markup => Array.from(modulesFor(app, markup), m => m.go).filter(Boolean);
  assert.deepEqual(destinations(html), ['enchant', 'theory', 'fame', 'index', 'skins', 'pets']);
  const kept = html.replace('id="pageSkins"', 'id="omittedSkinPage"');
  assert.deepEqual(destinations(kept), ['enchant', 'theory', 'fame', 'index', 'pets'],
    'A kept HTML must not recreate a link to the omitted Skin Viewer');
  assert(!modulesFor(app, kept).some(m => m.walk),
    'The omitted viewer must not request its external walking strip');
  assert(!modulesFor(app, html).some(m => m.soon),
    'Every module on the way in leads somewhere: the Pet Fame Calculator took the last placeholder');

  const cut = sourceSlice(app, 'web/app.js');
  const same = (got, want, say) => assert.deepEqual(JSON.parse(JSON.stringify(got === undefined ? null : got)), want, say);

  /* ---- the day the data says, and the three pictures of the update ---- */
  const news = vm.runInNewContext(cut('function newsMadeOn(', '/*\n * The way into What')
    + cut('/* Three pictures of what the update brought', '/*\n * The free voucher on the way in.') + '\n({ newsMadeOn, newsFaces })', {});
  assert.equal(news.newsMadeOn({ made: '2026-12-15', notes: { date: '2026-12-01' } }), '2026-12-15',
    'The day the client was read, not the day its season began');
  assert.equal(news.newsMadeOn({ notes: { date: '2026-12-01' } }), '2026-12-01');
  assert.equal(news.newsMadeOn(null), null);
  const thing = (file, more) => ({ id: file, sprite: { clips: { stand: { file, tile: 8, height: 8, frames: 1, ...more } } } });
  const faces = drawers => Array.from(news.newsFaces({ drawers }), one => one.file);
  same(faces({ weapons: { added: [thing('staff'), thing('wand')] }, armour: { added: [thing('coat')] }, abilities: { added: [thing('gem')] } }),
    ['staff', 'gem', 'coat'], 'One of each kind of gear before a second of any');
  same(faces({ weapons: { added: [thing('staff'), thing('staff'), thing('wand'), { id: 'no picture' }] } }), ['staff', 'wand'], 'No picture twice');
  same(faces({}), [], 'An update with nothing in it draws nothing');
  same(news.newsFaces(null), []);
  const files = JSON.parse(fs.readFileSync(path.join(root, 'web/assets/whats-new/index.json'), 'utf8'));
  for (const one of news.newsFaces(files)) assert(fs.existsSync(path.join(root, 'web/assets/whats-new', one.file)), one.file + ': beside the page');

  /* ---- the map and the Training Ground have an address, and give it back ---- */
  const under = (page, start) => {
    const stack = [{ hash: start, state: null }], calls = [];
    let at = 0;
    const location = { get hash() { return stack[at].hash; }, pathname: '/', search: '' };
    const hashOf = url => (url.includes('#') ? url.slice(url.indexOf('#')) : '');
    const history = {
      get state() { return stack[at].state; },
      pushState(state, _, url) { stack.length = at + 1; stack.push({ hash: hashOf(url), state }); at++; },
      replaceState(state, _, url) { stack[at] = { hash: hashOf(url), state }; },
      back() { at = Math.max(0, at - 1); }
    };
    const api = vm.runInNewContext(cut('const layerOf = ', '/* Behind the ring the map is scenery') + cut('function closeGlobe() {', 'let globeSettling = 0;')
      + '\n({ layerOf, pushLayer, leaveLayer, closeGlobe })',
      { history, location, window: {}, document: { body: { dataset: { page } } }, setGlobe: open => calls.push(open) });
    return Object.assign(api, { location, calls, depth: () => stack.length, at: () => at });
  };
  let shell = under('home', '');
  shell.pushLayer('#realm');
  assert.equal(shell.location.hash, '#realm', 'The open map is a step of its own');
  shell.closeGlobe();
  same(shell.calls, [false]);
  assert.equal(shell.location.hash, '', 'Closing it takes that step back: Back from a tool must not reopen the map');
  assert.equal(shell.at(), 0);
  shell = under('fame', '#fame');
  shell.pushLayer('#training?character=c1');
  assert.equal(shell.layerOf(shell.location.hash), 'training');
  shell.leaveLayer('realm');
  assert.equal(shell.layerOf(shell.location.hash), 'training', 'The map does not close the Training Ground');
  shell.leaveLayer('training');
  assert.equal(shell.location.hash, '#fame', 'Closed over a tool, the Training Ground returns to that tool');
  shell = under('home', '#realm');
  shell.closeGlobe();
  assert.equal(shell.location.hash, '', 'A link straight to the map has no step to go back to: the address is rewritten');
  assert.equal(shell.depth(), 1);
  assert.equal(shell.layerOf('#realm-of-fire') + shell.layerOf('#index') + shell.layerOf(''), '', 'Nothing else is a layer');

  /* The hall may say twice that it is closed (a double press): one step back, not two. */
  {
    const node = () => ({ classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, addEventListener() {}, remove() { this.isConnected = false; }, contentWindow: 'hall' });
    const waiting = [], heard = {};
    let back = 0;
    vm.runInNewContext(cut('function openTrainingOverlay(', "document.addEventListener('click', event => {\n  const link = event.target instanceof Element") + '\nopenTrainingOverlay("/bosses/", true);', {
      document: { querySelector: () => null, activeElement: null, createElement: node, addEventListener() {}, removeEventListener() {},
        body: { classList: node().classList, appendChild: one => { one.isConnected = true; } } },
      window: { addEventListener: (type, run) => { heard[type] = run; }, removeEventListener() {} },
      location: { origin: 'here' }, setTimeout: run => waiting.push(run), clearTimeout() {}, leaveLayer: () => { back++; }
    });
    waiting.length = 0;
    for (let i = 0; i < 2; i++) heard.message({ origin: 'here', source: 'hall', data: { type: 'realm-tools/training-close' } });
    for (const run of waiting) run();
    assert.equal(back, 1, 'Closing the Training Ground gives its address back once');
  }

  /* ---- where the reader left each tool ---- */
  const left = kept => vm.runInNewContext(cut('let dungeonsInAll = 0', 'function countDungeons() {') + '\ndungeonsInAll = 77; leftAt', {
    TABS_KEY: 'tabs', SAVE_KEY: 'setup', count: String, localStorage: { getItem: key => (key in kept ? kept[key] : null) },
    labelForSetup: setup => (setup && setup.item) || 'Empty setup'
  });
  const sweep = 'rotmg-enchant-calculator/fame/characters', bench = 'rotmg.theorycraft.v1';
  for (const kept of [{}, { tabs: '{', [sweep]: 'null', [bench]: '[]' }, { tabs: '{"tabs":[null]}', [sweep]: '{"characters":[7]}', [bench]: '{"tabs":"x"}' }]) {
    for (const go of ['enchant', 'theory', 'fame', 'index', 'skins', 'pets']) same(left(kept)(go), null, go + ': nothing kept, or nothing readable, keeps the line');
  }
  const mine = left({
    tabs: JSON.stringify({ active: 'b', tabs: [{ id: 'a', setup: { item: 'Leaf Bow' } }, { id: 'b', setup: { item: 'Doom Bow' } }] }),
    [bench]: JSON.stringify({ onTab: 1, tabs: [{ name: 'Wizard build' }, { name: 'Glass cannon' }] }),
    [sweep]: JSON.stringify({ active: 'two', characters: [{ id: 'one', done: ['x'], base: 1 }, { id: 'two', done: ['x', 'y', 'z'], base: 4300 }] })
  });
  same(mine('enchant'), [['Doom Bow']], 'The item of the open tab');
  same(mine('theory'), [['Glass cannon']], 'The open build');
  same(mine('fame'), [['3 / 77', 'dungeons'], ['4300', 'base fame', 'is-fame']], 'The active character\'s sweep');
  same(left({ tabs: '{"tabs":[{"id":"a","setup":{}}]}', [sweep]: '{"characters":[{"id":"c","done":[],"base":0}]}' })('fame'), null, 'A sweep not begun says nothing');
  const starter = more => ({ [bench]: JSON.stringify({ onTab: 0, tabs: [{ name: 'Wizard build', klass: 'Wizard', gear: { weapon: { name: 'Energy Staff', ench: [null, null] } }, ...more }] }) });
  same(left(starter())('theory'), null, 'The build that opening Theory Crafting saves by itself is nobody\'s');
  same(left(starter({ name: 'Mine' }))('theory'), [['Mine']], 'Named,');
  same(left(starter({ gear: { weapon: { name: 'Energy Staff', ench: ['x', null] } } }))('theory'), [['Wizard build']], 'or enchanted, it is the reader\'s');
  same(left({ [sweep]: '{"characters":[{"id":"c","done":["x","x",null,"y"]}]}' })('fame'), [['2 / 77', 'dungeons']], 'Counted as Fame Sweep counts it: no dungeon twice');
  same(left({ setup: '{"item":"Leaf Bow"}' })('enchant'), [['Leaf Bow']], 'The one setup kept before there were tabs');
  same(left({ 'rotmg-enchant-calculator/fame/done': '["x","y"]', 'rotmg-enchant-calculator/fame/base': '1500' })('fame'), [['2 / 77', 'dungeons'], ['1500', 'base fame', 'is-fame']],
    'And the one sweep kept before there were characters');

  /* ---- less motion asked of the system ---- */
  const press = reduce => {
    const done = [];
    const went = vm.runInNewContext("let went = 'x';" + cut('const lessMotion = ', '/*\n * How long the cover waits') + cut('function chose(go) {', '  went = go;\n  walk(one') + '  walk(one);\n}\nchose("fame");', {
      window: { matchMedia: () => ({ matches: reduce }) }, location: {}, parts: [{ go: 'fame' }],
      walk: () => done.push('journey'), routeFromHash: () => done.push('page')
    });
    assert.equal(went, undefined);
    return done;
  };
  same(press(true), ['page'], 'The page is changed at once');
  same(press(false), ['journey'], 'And the ring keeps its journey for everybody else');

  /* ---- the map behind the ring takes no keyboard stop ---- */
  const stops = (home, wide) => {
    const box = { tabIndex: 0 }, corner = { inert: false };
    vm.runInNewContext(cut('function reachGlobe() {', 'function closeGlobe() {') + '\nreachGlobe();',
      { document: { body: { dataset: { home, page: 'home' } }, getElementById: () => box, querySelectorAll: () => [corner] }, globeWide: () => wide });
    assert.equal(corner.inert, wide, 'The buttons the open map covers are out of the keyboard\'s reach, and only those');
    return box.tabIndex;
  };
  same([stops('ring', false), stops('ring', true), stops('cards', false)], [-1, 0, 0], 'Out of reach only while it is scenery');

  console.log('Home navigation: only pages present in the document are offered; layers, the reader\'s own lines and less motion hold.');
}
