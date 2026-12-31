'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const app = read('web/app.js');
const sourceHtml = read('web/index.html');
const skinDataTag = '<script src="skin-viewer-data.js"></script>';
const skinAnimationTag = '<script src="skin-viewer-animation.js"></script>';
const skinModuleTag = '<script type="module" src="skins/app.js"></script>';
assert(sourceHtml.indexOf(skinAnimationTag) > sourceHtml.indexOf(skinDataTag)
  && sourceHtml.indexOf(skinAnimationTag) < sourceHtml.indexOf(skinModuleTag),
  'Skin playback module executes after catalogue data and before its adapter');
assert(sourceHtml.indexOf(skinDataTag) >= 0
  && sourceHtml.indexOf(skinDataTag) < sourceHtml.indexOf(skinModuleTag),
  'Skin Viewer catalogue module executes before its ES module adapter');
assert.equal((read('web/skins/app.js').match(/SkinViewerData\.createCatalogueData\(/g) || []).length, 1,
  'Each viewer mount creates one shared catalogue factory');
assert(sourceHtml.indexOf('<script src="app-data.js"></script>') >= 0
  && sourceHtml.indexOf('<script src="app-data.js"></script>') < sourceHtml.indexOf('<script src="app.js"></script>'),
  'Calculator data module loads before its adapters');
assert.equal((app.match(/AppData\.createItemResolver\(/g) || []).length, 1,
  'Calculator adapters create one shared item resolver');

assert(sourceHtml.indexOf('<script src="fiches-data.js"></script>') >= 0
  && sourceHtml.indexOf('<script src="fiches-data.js"></script>') < sourceHtml.indexOf('<script src="fiches-c.js"></script>'),
  'Card data module loads before both card layouts');
assert.equal((read('web/fiches-c.js').match(/FichesData\.createCardData\(/g) || []).length, 1,
  'Card layouts share one data factory');

const spriteAnimationTag = '<script src="sprite-animation.js"></script>';
assert(sourceHtml.indexOf(spriteAnimationTag) >= 0
  && sourceHtml.indexOf(spriteAnimationTag) < sourceHtml.indexOf('<script data-lazy-src="theorycraft.js"></script>')
  && sourceHtml.indexOf(spriteAnimationTag) < sourceHtml.indexOf('<script src="fiches-c.js"></script>'),
  'Sprite animation loads before Theory Crafting and the cards that animate with it');

const atlasTemplate = read('tools/atlas-viewer.html');
const atlasGeometrySource = read('web/atlas-geometry.js').replace(/\r\n/g, '\n');
const atlasSpatialSource = read('web/atlas-spatial.js').replace(/\r\n/g, '\n');
const atlasDataSource = read('web/atlas-data.js').replace(/\r\n/g, '\n');
const spriteAnimationSource = read('web/sprite-animation.js').replace(/\r\n/g, '\n');
const css = read('web/style.css');
const indexPageSource = read('web/index-page.js');
const atlasBuilt = read('web/assets/atlas/index.html');

/* ------------------------------------------------------------------ *
 * Host <-> Atlas message boundary                                     *
 * ------------------------------------------------------------------ */

assert(
  app.includes(
    "if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return;"
  ),
  'LINK-001 host accepts Atlas messages only from realmFrame'
);

assert(
  app.includes("frame.contentWindow.postMessage(what, '*');"),
  'LINK-002 host sends Atlas commands to the iframe window itself'
);

const templateListeners =
  (atlasTemplate.match(/window\.addEventListener\('message'/g) || []).length;

const templateGuards =
  (atlasTemplate.match(/event\.source !== window\.parent/g) || []).length;

assert.equal(
  templateListeners,
  5,
  'LINK-003 Atlas template has five message channels (settle, clear-sky, pace, bare, panel-width)'
);

assert.equal(
  templateGuards,
  templateListeners,
  'LINK-003 every Atlas template message channel authenticates its parent'
);

const builtListeners =
  (atlasBuilt.match(/window\.addEventListener\('message'/g) || []).length;

const builtGuards =
  (atlasBuilt.match(/event\.source !== window\.parent/g) || []).length;

assert.equal(
  builtListeners,
  5,
  'LINK-004 published Atlas has the expected message channels'
);

assert.equal(
  builtGuards,
  builtListeners,
  'LINK-004 published Atlas preserves every parent-source guard'
);

/* ------------------------------------------------------------------ *
 * Atlas template -> published page projection                         *
 * ------------------------------------------------------------------ */

function normalizedPublishedAtlas(source) {
  let out = source.replace(/\r\n/g, '\n');

  const cuts = [
    /<aside id="bench">[\s\S]*?<\/aside>\n/,
    /  \/\* The bench, for trying things[\s\S]*?#bench p \{[^}]*\}\n/,
    /\/\* -+ the bench, wired up -+ \*\/[\s\S]*?\n\}\n\n(?=(?:requestAnimationFrame|startFrame))/
  ];

  for (const cut of cuts) {
    assert(
      cut.test(out),
      'LINK-005 published Atlas bench projection marker remains present'
    );
    out = out.replace(cut, '');
  }

  return out.replace('/*OUTLINE*/', '__OUTLINE__').replace('/*ATLAS_DATA*/', '__ATLAS_DATA__').replace('/*ATLAS_GEOMETRY*/', '__ATLAS_GEOMETRY__').replace('/*ATLAS_SPATIAL*/', '__ATLAS_SPATIAL__').replace('/*SPRITE_ANIMATION*/', '__SPRITE_ANIMATION__').replace('/*CLASSPICS*/null', '__CLASSPICS__').replace('/*INDEXART*/null', '__INDEXART__').replace('/*ATLAS*/null', '__ATLAS__').replace('/*LOOTKIN*/null', '__LOOTKIN__');
}

// The one line every page lays round a character (web/outline.js), carried inside the page.
const outlineSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'outline.js'), 'utf8').replace(/\r\n/g, '\n');

function normalizedBuiltAtlas(source) {
  return source
    .replace(/\r\n/g, '\n')
    .replace(outlineSource, '__OUTLINE__')
    .replace(atlasDataSource, '__ATLAS_DATA__')
    .replace(atlasGeometrySource, '__ATLAS_GEOMETRY__')
    .replace(atlasSpatialSource, '__ATLAS_SPATIAL__')
    .replace(spriteAnimationSource, '__SPRITE_ANIMATION__')
    // Where each class stands on the Theory sheet, from the Index: a table, or null without one.
    .replace(/^const CLASS_PICS = (?:\{.*\}|null);$/m, 'const CLASS_PICS = __CLASSPICS__;')
    // The pictures on the map's switches and the players' names for its creatures, from the Index.
    .replace(/^const INDEX_ART = (?:\{.*\}|null);$/m, 'const INDEX_ART = __INDEXART__;')
    .replace(
      /^const A = \{.*\};$/m,
      'const A = __ATLAS__;'
    )
    // The kinds of drop the build reads from the Index: a table, or null without one.
    .replace(/^const KIN = (?:\{.*\}|null);$/m, 'const KIN = __LOOTKIN__;');
}

assert.equal(
  normalizedBuiltAtlas(atlasBuilt),
  normalizedPublishedAtlas(atlasTemplate),
  'LINK-005 published Atlas must be exactly the template minus local bench plus inlined data'
);

const atlasFunctionalMarkers = [
  'body.unheard #map',
  'let tripFrom = 0, tripFor = 0, tripAt = null;',
  'if (tripFor > 0) return 0;',
  'if (said.over > 0)',
  "window.parent.postMessage({ rotmg: 'sky' }, '*')",
  "window.parent.postMessage({ rotmg: 'hello' }, '*')",
  "document.body.classList.remove('unheard')"
];

for (const token of atlasFunctionalMarkers) {
  assert(
    atlasTemplate.includes(token),
    `LINK-006 Atlas functional bridge survives in template: ${token}`
  );

  assert(
    atlasBuilt.includes(token),
    `LINK-006 Atlas functional bridge survives publication: ${token}`
  );
}

assert(
  !atlasTemplate.includes('RealmI18n'),
  'LINK-007 Atlas template keeps the English-only runtime independent of RealmI18n'
);

assert(
  !atlasBuilt.includes('RealmI18n'),
  'LINK-007 published Atlas keeps the English-only runtime independent of RealmI18n'
);

/* ------------------------------------------------------------------ *
 * Atlas clear sky: the cloud is skipped, not drawn transparent        *
 * ------------------------------------------------------------------ */

for (const [where, source] of [['template', atlasTemplate], ['published', atlasBuilt]]) {
  assert(
    source.includes('<button id="skyKnob" type="button" aria-pressed="false"'),
    `LINK-020 ${where} Atlas has the clear-sky switch`
  );
  assert(
    source.includes('if (weatherOn) stepSky(delta, box);')
      && source.includes('if (weatherOn) drawSky(box, now);'),
    `LINK-021 ${where} Atlas skips both of the sky's steps under a clear sky`
  );
  assert.equal((source.match(/(?<!function )\bdrawSky\(box, now\)/g) || []).length, 1,
    `LINK-021 ${where} Atlas draws the sky from the frame only`);
  assert(
    source.includes('stepBirds(delta);\n  drawBirds(box);')
      || source.includes('stepBirds(delta);\r\n  drawBirds(box);'),
    `LINK-022 ${where} Atlas keeps the birds out of the clear-sky gate`
  );
  assert(source.includes('const skyShown = () => !clearSky || bare;'),
    `LINK-023 ${where} Atlas keeps its weather when framed as scenery`);
  const knob = source.slice(source.indexOf("document.getElementById('skyKnob')"),
    source.indexOf('How often to draw at all.'));
  assert(knob.length > 0 && !/requestAnimationFrame|setInterval/.test(knob),
    `LINK-024 ${where} Atlas clear-sky switch starts no loop of its own`);
}

/* ------------------------------------------------------------------ *
 * Atlas -> Index: only through records the Index holds               *
 * ------------------------------------------------------------------ */

{
  const vm = require('vm');
  const start = atlasTemplate.indexOf('let known = null, knownAsked = false;');
  const end = atlasTemplate.indexOf('/* Whichever panel is open is drawn again once all of that arrives. */');
  assert(start >= 0 && end > start, 'LINK-030 Atlas Index join helpers remain extractable');
  const asked = [];
  const files = {
    '/web/assets/atlas/../index/wiki.json': { ids: ["portal:Davy Jones' Locker", 'enemy:Sea Dragon',
      'enemy:Sea Dragon#Phase Two', "item:Pirate King's Cutlass", 'item:Health Potion'] },
    '/web/assets/atlas/../../realmeye-data.json': { creatures: { '/wiki/sea-dragon': { name: 'Sea Dragon',
      detail: { drops: [{ name: 'Health Potion' }, { name: 'Tier 8 Weapons' }, { name: 'Tier 10 Weapons' }, { name: 'Unjoined Relic' }] } } } },
    '/web/assets/atlas/../index/item-art.json': { sheet: { wide: 1024, tall: 1280 }, art: { 'Health Potion': [424, 976, 8, 8] } }
  };
  const context = {
    BASE: '/web/assets/atlas/', window: {}, Map, String, Promise, Object, Math, Number, JSON,
    fetch: url => { asked.push(url); return Promise.resolve({ ok: !!files[url], json: () => Promise.resolve(files[url]) }); },
    panelBody: { addEventListener() {} }, module: { exports: {} }
  };
  context.window.parent = context.window;
  vm.runInNewContext(atlasDataSource + '\n' + atlasTemplate.slice(start, end)
    + '\nmodule.exports = { askKnown, knownId, indexButton, dropsOf };', context);
  const k = context.module.exports;
  assert.equal(k.indexButton('Sea Dragon', ['enemy']), '', 'LINK-031 nothing is offered before the Index has been read');
  new Promise(resolve => k.askKnown(resolve)).then(() => {
    assert.deepEqual([...asked].sort(), Object.keys(files).sort(), 'LINK-032 the Atlas reads the files the site publishes beside it');
    assert.equal(k.knownId('Sea Dragon', ['enemy']), 'enemy:Sea Dragon', 'LINK-033 a creature the Index holds is found');
    assert.equal(k.knownId('Davy Jones’ Locker', ['portal']), "portal:Davy Jones' Locker",
      'LINK-034 the curly apostrophe of the reference matches the client name');
    assert.equal(k.knownId('Sea Dragon', ['item']), '', 'LINK-035 a name is only found under the kind it was asked as');
    assert.equal(k.knownId('Phase Two', ['enemy']), '', 'LINK-036 variants are not names');
    assert.equal(k.indexButton('Unjoined Thing', ['enemy', 'item', 'portal']), '',
      'LINK-037 a thing the Index does not hold gets no button rather than a guessed one');
    assert.match(k.indexButton('Sea Dragon', ['enemy']), /data-index="enemy:Sea Dragon"/, 'LINK-038 the button carries the record id');
    const drops = k.dropsOf('Sea Dragon');
    assert.match(drops, /data-index="item:Health Potion"[^>]*title="Health Potion"/, 'LINK-039 a named drop opens its item');
    assert.match(drops, /background-position:-/, 'LINK-039 a named drop is drawn with its Index picture');
    assert(!/T8|Tier 8|weapons/i.test(drops), 'LINK-040 the tiers are said once for the zone, not under every creature');
    assert.match(drops, /<span class="tier-run">[^<]*Unjoined Relic/, 'LINK-041 a drop with no picture is said by name');
    assert(!/data-index="[^"]*Unjoined Relic/.test(drops), 'LINK-041 and a drop the Index does not hold is not linked');
    assert(!/realmeye\.com/.test(atlasTemplate.slice(start, end)), 'LINK-042 the panel sends nobody to RealmEye');
  }).catch(error => { console.error(error); process.exitCode = 1; });
  /*
   * With the kinds of drop written in by the page build: the health and magic
   * potions are left out, a kind turns through its members, a blueprint is
   * framed with the item named after it and opens its own Index record even
   * without a wiki page, and a dungeon it opens is drawn as its portal.
   */
  {
    const kin = { groups: { 'Common Pet Eggs': ['Common Feline Egg', 'Common Canine Egg'] }, mundane: ['Health Potion'] };
    const kinFiles = {
      '/web/assets/atlas/../index/wiki.json': { ids: ['enemy:Sigma Werewolf', 'item:Helm of the Juggernaut', 'item:Health Potion', 'portal:The Tavern'] },
      '/web/assets/atlas/../../realmeye-data.json': { creatures: { one: { name: 'Sigma Werewolf', detail: { drops: [
        { name: 'Health Potion' }, { name: 'Tier 9 Armor' }, { name: 'Common Pet Eggs' }, { name: 'Juggernaut Blueprint' },
        { name: 'Helm of the Juggernaut' }, { name: 'The Tavern' }] } } } },
      '/web/assets/atlas/../index/item-art.json': { sheet: { wide: 1024, tall: 1280 }, art: {
        'Health Potion': [424, 976, 8, 8], 'Juggernaut Blueprint': [496, 928, 8, 8], 'Helm of the Juggernaut': [8, 8, 8, 8],
        'Common Feline Egg': [16, 16, 8, 8], 'Common Canine Egg': [24, 16, 8, 8] } }
    };
    const kinContext = {
      BASE: '/web/assets/atlas/', window: {}, Map, Set, String, Promise, Object, Math, Number, JSON,
      A: { zones: [{ loot: { dungeons: [{ name: 'The Tavern', art: 'the-tavern.png' }] } }] },
      asset: file => '/' + file,
      fetch: url => Promise.resolve({ ok: !!kinFiles[url], json: () => Promise.resolve(kinFiles[url]) }),
      panelBody: { addEventListener() {} }, module: { exports: {} }
    };
    kinContext.window.parent = kinContext.window;
    assert(atlasTemplate.includes('const KIN = /*LOOTKIN*/null;'), 'LINK-045 the page build has a place to write the kinds of drop');
    vm.runInNewContext(atlasDataSource + '\n' + atlasTemplate.slice(start, end).replace('/*LOOTKIN*/null', JSON.stringify(kin))
      + '\nmodule.exports = { askKnown, dropsOf };', kinContext);
    const kk = kinContext.module.exports;
    new Promise(resolve => kk.askKnown(resolve)).then(() => {
      const drops = kk.dropsOf('Sigma Werewolf');
      assert(!/Health Potion/.test(drops), 'LINK-045 health and magic potions are left out');
      assert(/data-roll="[^"]+;[^"]+"/.test(drops), 'LINK-046 a kind of drop turns through its members');
      assert.match(drops, /<span class="pair"><button[^>]*data-index="item:Helm of the Juggernaut"[^]*?data-index="item:Juggernaut Blueprint"[^>]*unlocks Helm of the Juggernaut/,
        'LINK-047 a blueprint stands framed with the item it unlocks and opens its own Index record');
      assert.match(drops, /class="drop portal" data-index="portal:The Tavern"[^>]*><img src="\/loot\/the-tavern.png"/,
        'LINK-048 a dungeon it opens is drawn as its portal');
    }).catch(error => { console.error(error); process.exitCode = 1; });
  }
  assert(app.includes("if (said.rotmg === 'index') {") && app.includes('if (!RealmRoutes.indexHash(said.id)) return;')
    && app.includes('window.openIndexRecord(said.id);'), 'LINK-043 the host opens an Atlas record through the checked Index route');
  // The clouds are put away from the Atlas's own row of switches now, not from beside the host's cross.
  assert(/<button id="skyKnob" type="button" aria-pressed="false" data-key="c"/.test(atlasTemplate)
    && /c: \(\) => \{ if \(!skyKnob\.disabled\) setClearSky\(!clearSky\); \}/.test(atlasTemplate)
    && !app.includes("'clear-sky'") && !atlasTemplate.includes("rotmg: 'clouds'"), 'LINK-044 the clouds switch is one of the map\'s own');
  // While the atlas is open out, a record it points at is shown over its
  // panel from the Index's own card, and the map is not left.
  assert(app.includes("if (atlasOpenOut()) { openAtlasIndex(said.id, true); return; }")
    && app.includes('RealmIndex.card(id)') && indexPageSource.includes('box.innerHTML = cardHtml(one);')
    && indexPageSource.includes('html: cardHtml(one)'),
    'LINK-049 the Atlas opens a record in a drawer drawn from the Index card itself');
  assert(atlasTemplate.includes("window.parent.postMessage({ rotmg: 'panel', open, wide }, '*')")
    && /if \(said\.rotmg === 'panel'\) \{\s*besideAtlasPanel\(said\);/.test(app)
    && css.includes('.globe-box.has-atlas-panel .globe-shut { right: calc(var(--atlas-panel, 0px) + 18px); }'),
    "LINK-050 the host's cross stands beside the Atlas panel, not on it");
  assert(atlasTemplate.includes(`'<span class="gates">' + portals.join('') + '</span>'`),
    'LINK-051 the dungeons a creature opens stand apart from what it drops');
}

/* ------------------------------------------------------------------ *
 * What is laid over the Atlas: Escape, the keys, the search, the names *
 * ------------------------------------------------------------------ */
{
  const vm = require('vm');
  const cutFrom = (source, from, to) => {
    const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
    assert(start >= 0 && end > start, 'Atlas source keeps its marker: ' + from);
    return source.slice(start, end);
  };

  // One layer to a press, the last laid on top first.
  const layers = { record: 'enemy:Oryx', framed: true, list: true, open: true, found: {}, watch: { on: true }, did: [] };
  Object.assign(layers, {
    tellHost: said => layers.did.push(said.rotmg), showRecord: id => { layers.record = id; },
    shutFinds: () => { const was = layers.list; layers.list = false; if (was) layers.did.push('list'); return was; },
    panel: { classList: { contains: () => layers.open } }, shutPanel: () => { layers.open = false; layers.did.push('panel'); },
    setFound: one => { layers.found = one; layers.did.push('found'); }, setWatch: on => { layers.watch.on = on; layers.did.push('watch'); }
  });
  vm.createContext(layers);
  vm.runInContext(cutFrom(atlasTemplate, 'function backOut() {', '\nconst heldKeys') + '\nfor (let i = 0; i < 6; i++) backOut();', layers);
  assert.deepEqual([...layers.did], ['index-close', 'list', 'panel', 'found', 'watch', 'sky'], 'LINK-060 Escape closes one layer at a time, and the Atlas last');

  // The same, from the page's side: a window over the Atlas answers for itself, then the record, then the Atlas is asked.
  const host = { over: true, atlasIndex: { hidden: false }, atlasHeard: true, did: [], document: null };
  host.document = { querySelector: () => host.over ? {} : null, getElementById: () => host.atlasIndex };
  host.shutAtlasIndex = () => { host.atlasIndex.hidden = true; host.did.push('record'); };
  host.tellAtlas = said => host.did.push(said.rotmg);
  host.setGlobe = on => host.did.push('globe ' + on);
  vm.createContext(host);
  vm.runInContext(cutFrom(app, 'function escapeAtlas() {', '\n/*')
    + '\nescapeAtlas(); over = false; escapeAtlas(); escapeAtlas(); atlasHeard = false; escapeAtlas();', host);
  assert.deepEqual([...host.did], ['record', 'escape', 'globe false'], 'LINK-061 the page passes Escape down one layer at a time');

  // "Find it on the map" waits for an Atlas that is still loading, and is said once.
  const finder = { window: {}, said: [], wide: false, location: { hash: '' }, HashChangeEvent: class { } };
  finder.window.dispatchEvent = () => { finder.wide = true; };
  finder.atlasOpenOut = () => finder.wide;
  finder.tellAtlas = what => finder.said.push(what);
  vm.createContext(finder);
  vm.runInContext(cutFrom(app, "let atlasHeard = false, atlasWanted = '';", '\nwindow.findOnAtlas')
    + "\nfindOnAtlas('Runic Tundra'); const early = said.length; atlasHeard = true; sayAtlasWanted(); sayAtlasWanted(); globalThis.early = early;", finder);
  assert.equal(finder.early, 0);
  assert.equal(finder.location.hash, 'realm');
  assert.equal(JSON.stringify(finder.said), '[{"rotmg":"find","name":"Runic Tundra"}]', 'LINK-062 the Index hands the Atlas the name to look for');
  assert(indexPageSource.includes("if (where === 'atlas') window.findOnAtlas(one.name);"), 'LINK-062 the door passes the name of its record');

  // The two keys either side of W, by where they are: Q and E on one keyboard, A and E on another.
  const keys = { turned: [], bare: false, watch: { on: false }, TURN_STEP: 1, PANS: {}, SWITCHES: {}, heldKeys: new Set(), asked: 0 };
  keys.turnBy = by => keys.turned.push(by);
  keys.findInput = { focus: () => { keys.asked++; } };
  keys.addEventListener = (kind, run) => { keys.press = run; };
  vm.createContext(keys);
  vm.runInContext(cutFrom(atlasTemplate, "addEventListener('keydown', event => {\n  if (bare) return;", "\naddEventListener('keyup'"), keys);
  const press = (key, code, tagName = 'BODY') => keys.press({ key, code, target: { tagName }, preventDefault() { } });
  press('q', 'KeyQ'); press('a', 'KeyQ'); press('e', 'KeyE'); press('a', 'KeyA'); press('/', 'Slash'); press('q', 'KeyQ', 'INPUT');
  assert.deepEqual(keys.turned, [-1, -1, 1], 'LINK-063 the map turns by the place of the key, not its letter, and never while something is typed');
  assert.equal(keys.asked, 1, 'LINK-063 / goes to the search');

  // The search: every word somewhere in the name, the ones that start with it first, and each place counted once.
  const zones = [
    { id: 1, name: 'Runic Tundra', rank: 'Veteran', loot: { dungeons: [{ name: 'Snake Pit', art: 'a' }], gear: [], items: ['Health Potion'] }, regular: [{ name: 'Great Coil Snake' }, { name: 'Snake' }] },
    { id: 2, name: 'Beach', loot: { dungeons: [{ name: 'Snake Pit', art: 'a' }] }, regular: [{ name: 'Snake' }] }];
  const search = { BY_SIZE: zones, knownName: name => String(name).toLowerCase().replace(/[‘’]/g, "'").trim(), kinOf: { mundane: name => /Health Potion/.test(name) } };
  vm.createContext(search);
  vm.runInContext(cutFrom(atlasTemplate, 'let findables = null;', '\nconst findPic') + '\nglobalThis.matching = matching;', search);
  assert.deepEqual([...search.matching('snake')].map(one => one.name + ' ' + one.zones.length), ['Snake 2', 'Snake Pit 2', 'Great Coil Snake 1'], 'LINK-064 the best match first, with its places');
  assert.deepEqual([...search.matching('pit sna')].map(one => one.name), ['Snake Pit'], 'LINK-064 words in any order');
  assert.equal(search.matching('health').length, 0, 'LINK-064 what falls everywhere is nowhere to look for');
  assert.equal(search.matching('  ').length, 0);

  // Whoever walks there is on the map too, by the Index's name for them, and one of the cast already is one line.
  const walked = { BY_SIZE: [
    { id: 1, name: 'Low Forest', heroes: [{ name: 'Elf Wizard', art: 'a' }], lives: [{ name: 'New Elf Mage' }, { name: 'Elf Wizard' }] },
    { id: 2, name: 'Mid Desert', lives: [{ name: 'Elf Wizard' }, { name: 'New Elf Mage' }] }, { id: 3, name: 'High Desert' }],
  knownName: search.knownName, kinOf: search.kinOf, lifeName: kind => kind.name.replace(/^New /, ''),
  asked: '', bare: false, mask: {}, settleFor: 0, tripFor: 0, got: [], setFound: one => walked.got.push(one), findInput: { focus() { walked.got.push('typed'); } }, openFinds() {} };
  vm.createContext(walked);
  vm.runInContext(cutFrom(atlasTemplate, 'let findables = null;', '\nconst findPic') + '\nglobalThis.matching = matching;'
    + cutFrom(atlasTemplate, 'function findAsked() {', '\n/* ---'), walked);
  assert.deepEqual([...walked.matching('elf')].map(one => one.say + ' ' + one.name + ' ' + one.zones), ['Hero of Oryx Elf Wizard 1,2', 'Monster Elf Mage 1,2'],
    'LINK-071 the search knows everything that walks on the map, once');
  const ask = name => { walked.got.length = 0; walked.asked = name; walked.findAsked(); return walked.got; };
  assert.deepEqual([...ask('Elf Mage')[0].zones], [1, 2]);
  assert.deepEqual([...ask('Desert')[0].zones], [2, 3], 'LINK-072 one record of the Index may be several places here');
  assert.equal(ask('Oryx Castle').at(-1), 'typed');

  // The tint and the shade are the map's: on the front page the world is scenery.
  const over = { bare: true, rankOn: true, found: null, foundMark: 0, view: { scale: 0.2 }, overFades: () => 1, laid: 0, B: {}, toScreen: () => ({ x: 0, y: 0 }), OVER: 2,
    drawRanks: () => ({ width: 1, height: 1 }), drawFound: () => null, ctx: { save() {}, restore() {}, drawImage() { over.laid++; } } };
  vm.createContext(over);
  vm.runInContext(cutFrom(atlasTemplate, 'function drawOver(box) {', '\n/* ---') + '\nglobalThis.overKey = overKey;', over);
  over.drawOver({}); assert.equal(over.laid, 0, 'LINK-073 the difficulty left on does not colour the front page');
  assert.equal(over.overKey(), '');
  over.bare = false; over.drawOver({}); assert.equal(over.laid, 1);
  assert.equal(over.overKey(), 'r');

  // The box over the creatures is as tall as the fullest of them needs, whichever is looked at.
  const box = { style: {}, innerHTML: '', get offsetHeight() { return Number(this.innerHTML); } };
  const steady = { document: { getElementById: () => box }, castTab: 'Monsters', cast: [{ say: 'Monsters', list: [92, 144, 102] }], looked: 102, lookAt: one => String(one) };
  vm.createContext(steady);
  vm.runInContext(cutFrom(atlasTemplate, 'function steadyLook() {', '\nfunction lookAt') + '\nsteadyLook();', steady);
  assert.equal(box.style.minHeight, '144px', 'LINK-074 nothing under the box moves while the creatures are pointed at');
  assert.equal(box.innerHTML, '102');

  // Back is offered while somebody watched before is still standing, and goes to them.
  const one = { down: 0, target: 'Ghoul' }, two = { down: 0, target: 'Medusa' };
  const seat = { watch: { on: true, subject: one }, folk: [one, two], fightWorth: () => 1, watchSubject: who => { seat.watch.subject = who; } };
  vm.createContext(seat);
  vm.runInContext(cutFrom(atlasTemplate, 'const fightsSeen = [];', '\ndocument.getElementById') + '\nglobalThis.canGoBack = () => fightsSeen.some(standsYet);', seat);
  assert.equal(seat.canGoBack(), false, 'LINK-075 there is nothing to go back to at first');
  seat.nextFight(1); assert.equal(seat.watch.subject, two); assert.equal(seat.canGoBack(), true);
  one.down = 2; assert.equal(seat.canGoBack(), false); one.down = 0;
  seat.nextFight(-1); assert.equal(seat.watch.subject, one); assert.equal(seat.canGoBack(), false);
  assert(atlasTemplate.includes('fightBack.disabled = !back;'));
  assert(/'pointerleave', \(\) => \{[^}]*sayZone\(null, null\); \}/.test(atlasTemplate), 'LINK-076 the corner stops naming a place the pointer has left');

  // A name stands in its own place: the middle of a ring is somebody else's.
  const ring = { id: 7, at: [50, 50], box: [0, 0, 100, 100] };
  const naming = { mask: {}, zoneOf: (x, y) => { const far = Math.hypot(x - 50, y - 50); return far <= 50 && far > 30 ? 7 : far <= 30 ? 8 : 0; } };
  vm.createContext(naming);
  vm.runInContext(cutFrom(atlasTemplate, 'const spots = new Map();', '\nconst BY_SIZE') + '\nglobalThis.spotOf = spotOf;', naming);
  assert.equal(naming.zoneOf(...ring.at), 8);
  assert.equal(naming.zoneOf(...naming.spotOf(ring)), 7, 'LINK-065 a place that goes round another is named inside itself');

  // A beacon answers a press only from as close as it answers the pointer; a place counts its own beacons.
  assert(atlasTemplate.includes('const near = view.scale >= BEACON_NEAR ? beaconUnder(event.offsetX, event.offsetY, box) : null;'),
    'LINK-066 a press from far off opens the place it lands on');
  assert(atlasTemplate.includes('.filter(([one]) => one.zone === zone.id);'), 'LINK-067 a place lists the beacons that are its own');
  assert(!/countAt|whereAt|guardians met|Nothing was met here/.test(atlasTemplate), 'LINK-068 no builder readouts in what a player reads');

  // The eight statistics by the names and in the colours they have on every other page.
  assert.deepEqual([...cutFrom(atlasTemplate, 'const STAT_NAMES = [', '];').matchAll(/'([A-Z]{2,3})'/g)].map(one => one[1]),
    ['HP', 'MP', 'ATT', 'DEF', 'SPD', 'DEX', 'VIT', 'WIS']);
  for (const [stat, ink] of Object.entries({ hp: '#58cfda', mp: '#f4d24c', att: '#ca46dd', def: '#8b9cb3', spd: '#58da6e', dex: '#ff5f2a', vit: '#dd0c32', wis: '#4b9be7' })) {
    assert(atlasTemplate.includes('--' + stat + ': ' + ink) && atlasTemplate.includes('.t-' + stat + ' { --tone: var(--' + stat + '); }'), 'LINK-069 ' + stat + ' wears its colour');
  }

  // Every boss the map offers to train is a fight the trainer has, and only a plain name is let through.
  const trained = [...cutFrom(atlasTemplate, 'const TRAINS = {', '};').matchAll(/: '([^']+)'/g)].map(one => one[1]);
  assert(trained.length >= 5 && trained.every(name => /^[a-z-]+$/.test(name)));
  assert(app.includes('if (!/^[a-z-]+$/.test(String(fight))) return;'), 'LINK-070 the page opens a fight by a plain name only');
}

/* ------------------------------------------------------------------ *
 * Index cross-module open contract                                    *
 * ------------------------------------------------------------------ */

const RealmIndex = require('../web/index-page.js');
const createOpenController = RealmIndex.__test.createOpenController;

async function run() {
  // Index search is a lazy dependency too: load it once before either adapter,
  // share concurrent loads, and keep completed stages when retrying a failure.
  {
    const vm = require('vm');
    const page = read('web/index.html');
    assert(/<script data-lazy-src="index-search\.js"><\/script>\r?\n<script data-lazy-src="index-filter\.js"><\/script>\r?\n<script data-lazy-src="index-grouping\.js"><\/script>\r?\n<script data-lazy-src="index-families\.js"><\/script>\r?\n<script data-lazy-src="index-page\.js"><\/script>\r?\n<script data-lazy-src="index-browse\.js"><\/script>/.test(page));
    const begin = app.indexOf('let indexScriptLoading = null;');
    const end = app.indexOf('\n}', app.indexOf('function ensureIndexPage(', begin)) + 2;
    assert(begin >= 0 && end > begin, 'Index lazy loader remains extractable');
    const stages = ['index-search.js', 'index-filter.js', 'index-grouping.js', 'index-families.js', 'index-page.js', 'index-browse.js'];
    for (const failure of [null, ...stages]) {
      const pending = [];
      const context = {
        document: { body: { dataset: { page: 'index' } },
          querySelector: selector => ({ dataset: { lazySrc: /"([^"]+)"/.exec(selector)[1] } }) },
        loadLateScript: (placeholder, loaded, failed) => pending.push({ src: placeholder.dataset.lazySrc, loaded, failed })
      };
      vm.createContext(context);
      vm.runInContext(app.slice(begin, end), context);
      const open = () => vm.runInContext('ensureIndexPage()', context);
      const flush = () => new Promise(resolve => setImmediate(resolve));
      const succeed = name => {
        if (name === stages[0]) vm.runInContext(read('web/index-search.js'), context);
        if (name === stages[1]) vm.runInContext(read('web/index-filter.js'), context);
        if (name === stages[2]) vm.runInContext(read('web/index-grouping.js'), context);
        if (name === stages[3]) vm.runInContext(read('web/index-families.js'), context);
        if (name === stages[4]) context.RealmIndex = { start: async () => true };
        if (name === stages[5]) context.RealmIndexBrowse = { mount: async () => true };
        pending.shift().loaded();
      };
      assert.equal(pending.length, 0);
      const first = open(), concurrent = open();
      const failureIndex = failure ? stages.indexOf(failure) : stages.length;
      for (let i = 0; i < failureIndex; i++) {
        assert.equal(pending.length, 1);
        assert.equal(pending[0].src, stages[i]);
        succeed(stages[i]); await flush();
      }
      if (failure) {
        assert.equal(pending[0].src, failure);
        const rejected = [assert.rejects(first, /Could not load/), assert.rejects(concurrent, /Could not load/)];
        pending.shift().failed(); await Promise.all(rejected);
        const retry = open(); await flush();
        for (let i = failureIndex; i < stages.length; i++) {
          assert.equal(pending.length, 1);
          assert.equal(pending[0].src, stages[i]);
          succeed(stages[i]); await flush();
        }
        assert.equal(await retry, true);
      } else {
        assert.equal(await first, true); assert.equal(await concurrent, true);
      }
      assert.equal(await open(), true);
      assert.equal(pending.length, 0, 'revisit reuses every Index dependency');
    }
  }
  // A versioned lazy script is downloaded once: its address changes with its
  // bytes, so no revalidating fetch before the tag (L06 V-03). Unversioned
  // (the raw web/ page) still revalidates; a copy opened from disk never fetches.
  {
    const vm = require('vm');
    const begin = app.indexOf('function loadLateScript(');
    const end = app.indexOf('\n}', begin) + 2;
    assert(begin >= 0 && end > begin, 'loadLateScript remains extractable');
    const attempt = async (protocol, version) => {
      const fetched = [], added = [];
      const context = {
        location: { protocol },
        fetch: (url, options) => { fetched.push([url, options && options.cache]); return Promise.resolve({}); },
        document: { createElement: () => ({ remove() {} }) },
        encodeURIComponent
      };
      vm.createContext(context);
      vm.runInContext(app.slice(begin, end), context);
      const placeholder = { dataset: { lazySrc: 'index-page.js', ...(version ? { version } : {}) }, before: script => added.push(script.src) };
      context.loadLateScript(placeholder, () => {}, () => {});
      await new Promise(resolve => setImmediate(resolve));
      return { fetched, added };
    };
    assert.deepEqual(await attempt('https:', '0123456789'), { fetched: [], added: ['index-page.js?v=0123456789'] },
      'a versioned script is requested once, by its tag');
    assert.deepEqual(await attempt('http:', undefined), { fetched: [['index-page.js', 'no-cache']], added: ['index-page.js'] },
      'an unversioned script is revalidated before its tag');
    assert.deepEqual(await attempt('file:', undefined), { fetched: [], added: ['index-page.js'] },
      'a copy from disk never fetches');
  }

  // A tool whose scripts could not be fetched says so and offers to try again,
  // instead of standing on "Loading" (L06 V-06). Real code, fake DOM.
  {
    const vm = require('vm');
    for (const page of ['index', 'theory', 'pets']) {
      assert(app.includes(`ensure${page === 'index' ? 'Index' : page === 'theory' ? 'Theory' : 'Pets'}Page().catch(lateToolFailed('${page}'))`),
        `showPage reports a ${page} load failure on the page`);
    }
    assert(app.includes("ensureIndexPage(route.open).catch(lateToolFailed('index'))"), 'an Index record link reports it too');
    assert(app.includes("ensureSkinPage().catch(lateToolFailed('skins'))"), 'showPage reports a skins load failure on the page');
    assert(/pageLoading = Promise\.resolve\(\);\s*clearLateToolFailure\(page\);/.test(app), 'each visit starts without the old note');
    const begin = app.indexOf('const LATE_TOOLS = {');
    const end = app.indexOf('\n}', app.indexOf('function clearLateToolFailure(', begin)) + 2;
    assert(begin >= 0 && end > begin, 'late tool failure helpers remain extractable');

    const element = (tag, props = {}) => {
      const node = { tag, children: [], parent: null, hidden: false, attrs: {}, listeners: {}, className: '', ...props };
      node.setAttribute = (key, value) => { node.attrs[key] = value; };
      node.addEventListener = (type, fn) => { node.listeners[type] = fn; };
      const place = (child, at) => { if (child.parent) child.remove(); child.parent = node; node.children.splice(at, 0, child); };
      node.prepend = child => place(child, 0);
      node.after = child => { const p = node.parent; if (child.parent) child.remove(); child.parent = p; p.children.splice(p.children.indexOf(node) + 1, 0, child); };
      node.remove = () => { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = null; };
      node.replaceChildren = (...items) => { node.children = items.map(item => (typeof item === 'string' ? { text: item } : item)); };
      node.querySelector = selector => {
        const cls = selector.slice(1);
        const walk = list => { for (const child of list) { if (child.className && child.className.split(' ').includes(cls)) return child; const found = child.children ? walk(child.children) : null; if (found) return found; } return null; };
        return walk(node.children);
      };
      node.text = () => node.children.map(child => typeof child.text === 'string' ? child.text : child.textContent || '').join('');
      return node;
    };
    const build = (page, here = {}) => {
      const host = element('div', { id: 'page' });
      const head = element('header', { className: 'masthead' });
      host.prepend(head);
      const mid = element('section', { id: 'ixbMid' });
      const waiting = element('p', { className: 'ixb-none' });
      mid.prepend(waiting);
      if (page === 'index') head.after(mid);
      const ids = { pageIndex: host, pageTheory: host, pagePets: host, pageSkins: host, ixbMid: page === 'index' ? mid : null };
      const errors = [];
      const focused = [];
      let routed = 0;
      const context = {
        PAGES: { index: 'pageIndex', theory: 'pageTheory', pets: 'pagePets', skins: 'pageSkins', home: 'pageHome' },
        skinViewerUp: false, window: { SkinViewer: {} },
        $: id => ids[id] || null,
        document: { body: { dataset: { page } }, createElement: tag => Object.assign(element(tag), { focus() { focused.push(tag); } }) },
        console: { error: error => errors.push(error) },
        routeFromHash: () => { routed++; },
        ...here
      };
      vm.createContext(context);
      vm.runInContext(app.slice(begin, end), context);
      return { context, host, head, waiting, errors, focused, routed: () => routed };
    };

    for (const [page, name] of [['index', 'The Index'], ['theory', 'Theory Crafting'], ['pets', 'The Pet Fame Calculator'], ['skins', 'The Skin Viewer']]) {
      const t = build(page);
      const failed = vm.runInContext(`lateToolFailed('${page}')`, t.context);
      assert.equal(failed(new Error('Could not load x.js.')), false, 'the navigation settles');
      assert.equal(t.errors.length, 1, 'the error still reaches the console');
      const note = t.host.querySelector('.late-failed');
      assert(note, `${page}: a failed load is shown on the page`);
      assert.equal(note.attrs.role, 'alert');
      assert.equal(t.host.children[1], note, 'the note stands under the masthead');
      assert.match(note.text(), new RegExp('^' + name + ' could not be loaded\\. Check your connection, then Try again\\.$'));
      if (page === 'index') assert.equal(t.waiting.hidden, true, 'the Index list no longer says Loading');
      failed(new Error('again'));
      assert.equal(t.host.children.filter(child => child.className === 'late-failed').length, 1, 'one note, however many rejections');
      const again = t.host.querySelector('.late-failed').children.find(child => child.tag === 'button');
      assert.equal(again.textContent, 'Try again');
      again.listeners.click();
      assert.equal(t.routed(), 1, 'Try again asks for the page again');
      // Refused again: the keyboard is on the new button, not back at the top of the page. An arrival never takes it.
      t.context.document.activeElement = t.context.document.body;
      assert.equal(t.focused.length, 0);
      failed(new Error('again'));
      failed(new Error('the second route of the same click'));
      assert.deepEqual(t.focused, ['button']);
      vm.runInContext(`clearLateToolFailure('${page}')`, t.context);
      assert.equal(t.host.querySelector('.late-failed'), null, 'a new attempt puts the note away');
      assert.equal(t.waiting.hidden, false);
    }
    // The viewer is a module, and a module that failed is not fetched twice by one page.
    {
      let reloads = 0;
      const t = build('skins', { window: {}, location: { reload: () => { reloads++; } } });
      vm.runInContext("lateToolFailed('skins')", t.context)(new Error('Could not load the Skin Viewer.'));
      t.host.querySelector('.late-failed').children.find(child => child.tag === 'button').listeners.click();
      assert.deepEqual([reloads, t.routed()], [1, 0], 'without its module, Try again asks for the whole page');
    }
    // A missing module, or a viewer that could not read its data, is a failure and not a quiet false.
    {
      const from = app.indexOf('let skinPageLoading = null;');
      const source = app.slice(from, app.indexOf('\n}\n', app.indexOf('function ensureSkinPage()', from)) + 2);
      const viewer = { setActive() {} };
      const answers = [() => Promise.reject(new Error('data')), () => Promise.resolve(viewer)];
      const context = { window: {}, $: () => ({}), document: { readyState: 'complete', body: { dataset: { page: 'skins' } } } };
      vm.createContext(context);
      vm.runInContext(source, context);
      const ask = () => vm.runInContext('ensureSkinPage()', context);
      await assert.rejects(ask(), /Skin Viewer/, 'a module that never came is a failure');
      context.window.SkinViewer = { mount: () => answers.shift()() };
      await assert.rejects(ask(), /data/, 'and so is a viewer without its data');
      assert.equal(vm.runInContext('skinViewerUp', context), false);
      assert.equal(await ask(), true, 'asked again, it opens');
      assert.equal(vm.runInContext('skinViewerUp', context), true);
    }
    // A tool that did load, or a page left meanwhile: console only, as before.
    const loaded = build('index', { RealmIndex: {}, RealmIndexBrowse: {} });
    vm.runInContext("lateToolFailed('index')", loaded.context)(new Error('render failed'));
    assert.equal(loaded.host.querySelector('.late-failed'), null, 'an error after loading is not a load failure');
    assert.equal(loaded.errors.length, 1);
    // The scripts are here and the data they cannot open without is not: the same note, and it can be asked again.
    for (const [page, here] of [['index', { RealmIndex: {}, RealmIndexBrowse: {} }], ['theory', { TheoryCraft: {} }]]) {
      const bare = build(page, here);
      vm.runInContext(`lateToolFailed('${page}')`, bare.context)(Object.assign(new Error('HTTP 503'), { missingData: true }));
      const note = bare.host.querySelector('.late-failed');
      assert(note && note.children.some(child => child.textContent === 'Try again'), page + ': missing data is said on the page');
    }
    const theorySource = fs.readFileSync(path.join(root, 'web', 'theorycraft.js'), 'utf8');
    assert(/error\.missingData = true/.test(theorySource) && (theorySource.match(/throw missing\(/g) || []).length === 2, 'Theory says which failures are missing data');
    assert(!/innerHTML = [^\n]*node tools\//.test(theorySource), 'a player is never told to run a command');
    const left = build('index');
    left.context.document.body.dataset.page = 'home';
    vm.runInContext("lateToolFailed('index')", left.context)(new Error('Could not load index-page.js.'));
    assert.equal(left.host.querySelector('.late-failed'), null, 'nothing is drawn on a page already left');
  }

  // Exercise the real lazy loader with controlled script completion, including
  // concurrent navigation and retry after either dependency fails.
  const vm = require('vm');
  const page = read('web/index.html');
  assert(/<script data-lazy-src="theory-engine\.js"><\/script>\r?\n<script data-lazy-src="theorycraft\.js"><\/script>/.test(page),
    'Theory engine and UI must both remain lazy, in dependency order');
  const begin = app.indexOf('let theoryScriptLoading = null;');
  const end = app.indexOf('\n/*', begin);
  assert(begin >= 0 && end > begin, 'Theory lazy loader remains extractable');
  for (const failure of [null, 'theory-engine.js', 'theorycraft.js']) {
    const pending = [];
    const context = {
      document: {
        body: { dataset: { page: 'theory' } },
        querySelector: selector => ({ dataset: { lazySrc: /"([^"]+)"/.exec(selector)[1] } })
      },
      loadLateScript: (placeholder, loaded, failed) => pending.push({
        src: placeholder.dataset.lazySrc, loaded, failed
      })
    };
    vm.createContext(context);
    vm.runInContext(app.slice(begin, end), context);
    const open = () => vm.runInContext('ensureTheoryPage()', context);
    assert.equal(pending.length, 0, 'Theory scripts wait for navigation');
    const first = open(), concurrent = open();
    assert.equal(pending.length, 1, 'Concurrent navigation shares the dependency load');
    assert.equal(pending[0].src, 'theory-engine.js');
    if (failure === 'theory-engine.js') {
      pending.shift().failed();
      await assert.rejects(first, /Could not load Theory Crafting/);
      await assert.rejects(concurrent, /Could not load Theory Crafting/);
    } else {
      vm.runInContext(read('web/theory-engine.js'), context);
      pending.shift().loaded();
      assert.equal(pending.length, 1);
      assert.equal(pending[0].src, 'theorycraft.js', 'UI loads only after its engine executes');
      if (failure) {
        pending.shift().failed();
        await assert.rejects(first, /Could not load Theory Crafting/);
        await assert.rejects(concurrent, /Could not load Theory Crafting/);
      } else {
        context.TheoryCraft = { start: () => true };
        pending.shift().loaded();
        assert.equal(await first, true);
        assert.equal(await concurrent, true);
        assert.equal(await open(), true);
        assert.equal(pending.length, 0, 'Revisit reuses both scripts');
      }
    }
    if (failure) {
      const retry = open();
      assert.equal(pending[0].src,
        failure === 'theory-engine.js' ? 'theory-engine.js' : 'theorycraft.js',
        'Retry keeps an already loaded engine');
      if (!context.TheoryEngine) {
        vm.runInContext(read('web/theory-engine.js'), context);
        pending.shift().loaded();
      }
      context.TheoryCraft = { start: () => true };
      pending.shift().loaded();
      assert.equal(await retry, true);
      assert.equal(pending.length, 0);
    }
  }

  let starts = 0;
  let lookups = 0;
  let shows = 0;

  const open = createOpenController(
    async () => {
      starts++;
      return true;
    },
    id => {
      lookups++;
      return id === 'item:Known';
    },
    id => {
      shows++;
      return id === 'item:Known';
    }
  );

  for (const bad of [
    '',
    null,
    undefined,
    'item',
    ' item:Known',
    'item:Known ',
    'not a route'
  ]) {
    assert.equal(
      await open(bad),
      false,
      `LINK-010 malformed Index id is rejected: ${String(bad)}`
    );
  }

  assert.equal(
    starts,
    0,
    'LINK-010 malformed ids are rejected before starting the Index'
  );

  assert.equal(
    lookups,
    0,
    'LINK-010 malformed ids never reach record lookup'
  );

  assert.equal(
    shows,
    0,
    'LINK-010 malformed ids never reach display'
  );

  assert.equal(
    await open('item:Known'),
    true,
    'LINK-011 a valid known record opens'
  );

  assert.equal(starts, 1, 'LINK-011 valid open starts the Index');
  assert.equal(lookups, 1, 'LINK-011 valid open verifies the record');
  assert.equal(shows, 1, 'LINK-011 valid open displays the record');

  assert.equal(
    await open('item:Missing'),
    false,
    'LINK-012 a well-formed unknown record is rejected'
  );

  assert.equal(
    shows,
    1,
    'LINK-012 an unknown record is never displayed'
  );

  let checkedAfterFailure = false;

  const unavailable = createOpenController(
    async () => false,
    () => {
      checkedAfterFailure = true;
      return true;
    },
    () => true
  );

  assert.equal(
    await unavailable('item:Known'),
    false,
    'LINK-013 failed Index startup aborts the handoff'
  );

  assert.equal(
    checkedAfterFailure,
    false,
    'LINK-013 failed startup performs no record lookup'
  );

  const falseShow = createOpenController(
    async () => true,
    () => true,
    () => 0
  );

  assert.equal(
    await falseShow('item:Known'),
    false,
    'LINK-014 display result is normalized to a boolean'
  );

  console.log('module link contract: ok');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

assert.equal((atlasTemplate.match(/AtlasData\.createPanelData\(/g) || []).length, 1,
  'Atlas panel adapters share one data factory');
assert(atlasTemplate.indexOf('/*ATLAS_DATA*/') < atlasTemplate.indexOf('AtlasData.createPanelData('),
  'Atlas data executes before its adapter');
assert.equal((atlasTemplate.match(/AtlasGeometry\.createProjection\(/g) || []).length, 1,
  'Atlas camera adapters share one geometry factory');
assert(atlasTemplate.indexOf('/*ATLAS_GEOMETRY*/') < atlasTemplate.indexOf('AtlasGeometry.createProjection('),
  'Atlas geometry executes before its adapter');
assert.equal((atlasTemplate.match(/AtlasSpatial\.createGrid\(/g) || []).length, 2,
  'Atlas simulation owns one ordered grid per searched population');
assert(atlasTemplate.indexOf('/*ATLAS_SPATIAL*/') < atlasTemplate.indexOf('AtlasSpatial.createGrid('),
  'Atlas spatial module executes before its simulation adapters');
