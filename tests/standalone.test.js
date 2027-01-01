'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert/strict'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
function bundle(file) {
  const html = read(file);
  const match = /<script>window\.ROTMG_BUNDLE=([\s\S]*?);<\/script>/.exec(html);
  assert(match, file + ': no embedded bundle');
  for (const script of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    new vm.Script(script[1]); // Compile only; do not run a browser or contact a service.
  }
  return { html, data: JSON.parse(match[1]) };
}
const served = bundle('docs/index.html'), offline = bundle('docs/Realm-Tools.html');
// The standard HTTP build always includes the independent training page.
assert(fs.existsSync(path.join(root, 'docs/training/index.html')), 'standard build emits Training Ground');
assert(served.html.includes('class="training-entry"'), 'standard home offers Training Ground');
assert(!offline.html.includes('class="training-entry"'), 'single-file download cannot load the HTTP training page');
assert(!served.html.includes('var PatienceEngine'), 'training engine must not increase home startup');
{
  const training = read('docs/training/index.html');
  assert(training.includes('Seed (blank = random)') && !training.includes('<!--TRAINING_UI-->'));
  // Every part is requested under a digest of its served bytes, so a browser never mixes two builds.
  for (const match of training.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css))\?v=([0-9a-f]{10})"/g)) {
    const digest = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(root, 'docs/training', match[1]))).digest('hex');
    assert.equal(match[2], digest.slice(0, 10), match[1] + ' version matches its content');
  }
  assert(!/(?:src|href)="[\w.-]+\.(?:js|css)"/.test(training), 'no unversioned training script or stylesheet');
  for (const match of training.matchAll(/<script src="([^"?]+)\?v=[0-9a-f]{10}"/g)) {
    const source = read('docs/training/' + match[1]);
    new vm.Script(source);
    // roster.js (the shared characters) and ui-style.js (the reader's look) are the site's own, copied beside the training page.
    const from = ['roster.js', 'ui-style.js'].includes(match[1]) ? 'web/' + match[1] : 'web/training/' + match[1];
    if (!['data.js', 'catalog.js'].includes(match[1])) assert.equal(source, read(from).replace(/\r\n/g, '\n'));
  }
  const sourceCatalog = require('../tools/training-catalog').readTrainingCatalog(root);
  const projected = read('docs/training/catalog.js');
  assert(Buffer.byteLength(projected) < 65536, 'training catalogue stays under 64 KiB');
  const context = vm.createContext({});
  vm.runInContext(projected + ';globalThis.catalog=TRAINING_CATALOG;', context);
  const generatedCatalog = JSON.parse(JSON.stringify(context.catalog));
  const { readPng } = require('../tools/png');
  const originalIcons = readPng(fs.readFileSync(path.join(root, 'web/assets/index/sheet.png')));
  const smallIcons = readPng(fs.readFileSync(path.join(root, 'docs/training/icons.png')));
  for (const list of ['equipment', 'consumables', 'excluded']) {
    for (let i = 0; i < generatedCatalog[list].length; i++) {
      // Icon coordinates are deliberately repacked into the small training sheet.
      assert.equal(!!generatedCatalog[list][i].icon, !!sourceCatalog[list][i].icon);
      const a = generatedCatalog[list][i].icon, b = sourceCatalog[list][i].icon;
      if (a) for (let y = 0; y < b[3]; y++) {
        const from = ((b[1] + y) * originalIcons.width + b[0]) * 4;
        const to = ((a[1] + y) * smallIcons.width + a[0]) * 4;
        assert.deepEqual(smallIcons.pixels.subarray(to, to + b[2] * 4), originalIcons.pixels.subarray(from, from + b[2] * 4), 'Index icon pixels are preserved');
      }
      generatedCatalog[list][i].icon = sourceCatalog[list][i].icon;
    }
  }
  assert.deepEqual(generatedCatalog, sourceCatalog, 'served training is the exact Index projection');
  assert(!served.html.includes('const TRAINING_CATALOG='), 'home does not load training catalogue');
}
// Generated HTTP artifacts are checked here, after build-standalone.js writes docs/.
const skinDataTag = '<script src="skin-viewer-data.js"></script>';
const skinAnimationTag = '<script src="skin-viewer-animation.js"></script>';
const skinModuleTag = '<script type="module" src="skins/app.js"></script>';
const servedSkinHtml = served.html;
assert(servedSkinHtml.indexOf(skinAnimationTag) > servedSkinHtml.indexOf(skinDataTag)
  && servedSkinHtml.indexOf(skinAnimationTag) < servedSkinHtml.indexOf(skinModuleTag),
  'HTTP build preserves playback script order');
assert.equal(read('docs/skin-viewer-animation.js'), read('web/skin-viewer-animation.js'),
  'HTTP build serves the exact playback module');
assert(servedSkinHtml.indexOf(skinDataTag) >= 0
  && servedSkinHtml.indexOf(skinDataTag) < servedSkinHtml.indexOf(skinModuleTag),
  'HTTP build preserves catalogue script order');
assert.equal(read('docs/skin-viewer-data.js'), read('web/skin-viewer-data.js'),
  'HTTP build serves the exact catalogue module');
assert.deepEqual(fs.readFileSync(path.join(root, 'docs/assets/home/white-snake.png')),
  fs.readFileSync(path.join(root, 'web/assets/home/white-snake.png')),
  'HTTP build serves the client White Snake sprite');
const atlasBuilt = read('web/assets/atlas/index.html');
assert.equal(read('docs/assets/atlas/index.html'), atlasBuilt,
  'HTTP build serves the current generated Atlas page');
console.log('HTTP build: 5 Skin Viewer script order, exact module and Atlas page checks passed.');
const { modulesFor } = require('./home-navigation.test');
for (const [version, skins] of [[served, true], [offline, false]]) {
  const ring = modulesFor(version.html, version.html);
  assert.equal(ring.some(m => m.go === 'skins'), skins,
    'The built home ring must agree with the Skin Viewer page availability');
  assert.equal(ring.some(m => m.walk), skins,
    'Only the served home ring may request the Skin Viewer walking strip');
}
for (const name of ['indexText', 'wikiText', 'theoryText', 'realmLootText', 'clientForgeText']) {
  assert(!served.data.sources[name], name + ' must not increase calculator startup');
  assert(offline.data.sources[name], name + ' missing from the downloadable copy');
}
assert.equal(offline.data.sources.clientForgeText.trim(), read('web/assets/index/client-forge.json').trim());
assert(!served.data.cardFiles && !served.data.cardImages, 'Card extras must stay out of served startup');
assert(offline.data.cardImages['assets/ui/backgrounds/facets.webp'], 'The default Style background must travel with the download');
assert.deepEqual(Buffer.from(offline.data.homeSnake.split(',')[1], 'base64'),
  fs.readFileSync(path.join(root, 'web/assets/home/white-snake.png')),
  'The downloadable copy carries the White Snake sprite');
for (const file of ['assets/index/projectiles.json', 'assets/index/collection-icons.json',
  'assets/realm-monster-animations/index.json', 'assets/realm-biomes/index.json',
  'assets/skins/generated/looks.json', 'assets/skins/generated/skins.json', 'assets/skins/generated/dyes.json']) {
  assert(offline.data.cardFiles[file], file + ': card and browse loaders need an embedded copy');
}
for (const [file, text] of Object.entries(offline.data.cardFiles)) {
  assert.equal(text, read('web/' + file).replace(/\r\n/g, '\n'), file + ': exact card payload');
}
for (const [file, url] of Object.entries(offline.data.cardImages)) {
  assert.deepEqual(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'),
    fs.readFileSync(path.join(root, 'web', decodeURIComponent(file))), file + ': exact card image');
}
for (const file of ['assets/index/loot-bags.png', 'assets/index/forge-ui.png', 'assets/index/collection-icons.png']) {
  assert(!offline.html.includes('url(' + file + ')'), file + ': card CSS must work from a single file');
}
for (const version of [served, offline]) {
  const cardDataAt = version.html.indexOf('var FichesData =');
  assert(cardDataAt >= 0 && cardDataAt < version.html.indexOf('const cardData = FichesData.createCardData('));
  assert(!version.html.includes('src="fiches-data.js"'), 'Card data module is embedded in both existing builds');
  const resolverAt = version.html.indexOf('var AppData =');
  assert(resolverAt >= 0 && resolverAt < version.html.indexOf('const appData = AppData.createItemResolver('),
    'Calculator data module is inlined before its adapters in both HTML copies');
  assert(!version.html.includes('src="app-data.js"'), 'Built copies never fetch the calculator data module');
  assert(version.html.includes('var BuildProgression'), 'Progression code missing');
  if (version === offline) {
    const searchAt = version.html.indexOf('var IndexSearch =');
    const filterAt = version.html.indexOf('var IndexFilter =');
    const groupingAt = version.html.indexOf('var IndexGrouping =');
    const familiesAt = version.html.indexOf('var IndexFamilies =');
    assert(familiesAt > groupingAt && familiesAt < version.html.indexOf('const families = IndexFamilies.createFamilies('));
    assert(!version.html.includes('<script data-lazy-src="index-families.js">'));
    assert(groupingAt > filterAt && groupingAt < version.html.indexOf('const grouped = IndexGrouping.createGrouping('));
    assert(!version.html.includes('<script data-lazy-src="index-grouping.js">'));
    assert(filterAt >= 0 && filterAt < version.html.indexOf('const filterModel = IndexFilter.createFilter('));
    assert(!version.html.includes('<script data-lazy-src="index-filter.js">'));
    const browseAt = version.html.indexOf('const searcher = IndexSearch.createSearch(');
    assert(searchAt >= 0 && browseAt > searchAt,
      'Index search must be inlined before the browse interface in both HTML copies');
    assert(!version.html.includes('<script data-lazy-src="index-search.js">'),
      'Built copies must inline Index search rather than fetch it');
    const engineAt = version.html.indexOf('var TheoryEngine =');
    const uiAt = version.html.indexOf('var TheoryCraft =');
    assert(engineAt >= 0 && uiAt > engineAt,
      'Pure theory engine must be inlined before TheoryCraft in both HTML copies');
    assert(!version.html.includes('<script data-lazy-src="theory-engine.js">'),
      'Built copies must inline the theory engine rather than fetch it');
  }
}
/*
 * The served page leaves the scripts web/index.html marks as lazy outside itself (ROT-C-04):
 * one placeholder each, in the source order, versioned by a digest of the file served beside it,
 * which is the exact (normalised) source and compiles. None of them is inlined.
 */
{
  const lazy = ['theory-engine.js', 'theorycraft.js', 'index-search.js', 'index-filter.js', 'index-grouping.js', 'index-families.js',
    'index-page.js', 'index-browse.js', 'pet-fame-engine.js', 'pet-fame-data.js', 'pet-fame.js'];
  const holders = [...served.html.matchAll(/<script data-lazy-src="([\w.-]+)" data-version="([0-9a-f]{10})"><\/script>/g)];
  assert.deepEqual(holders.map(m => m[1]), lazy, 'served page keeps every lazy placeholder, in order');
  for (const [, name, version] of holders) {
    const beside = read('docs/' + name);
    assert.equal(beside, read('web/' + name).replace(/\r\n/g, '\n'), name + ': served file is the exact source');
    assert.equal(version, require('crypto').createHash('sha256').update(beside, 'utf8').digest('hex').slice(0, 10), name + ': version matches its content');
    new vm.Script(beside);
  }
  for (const marker of ['var TheoryEngine =', 'var TheoryCraft =', 'var IndexSearch =', 'var IndexFilter =', 'var IndexGrouping =', 'var IndexFamilies =', 'const searcher = IndexSearch.createSearch(']) {
    assert(!served.html.includes(marker), 'served startup must not inline ' + marker);
  }
}
/* The served page carries a Content-Security-Policy before any script (ROT-A-11); the kept copy, opened from disk, does not. */
{
  const at = served.html.indexOf('<meta http-equiv="Content-Security-Policy"');
  assert(at > 0 && at < served.html.indexOf('<script'), 'served page declares its CSP before any script');
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(served.html)[1];
  for (const part of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-src 'self'"]) {
    assert(policy.includes(part), 'CSP keeps ' + part);
  }
  const voteOrigin = /const VOTE_ORIGIN = '([^']*)';/.exec(read('web/look-vote.js'))[1];
  const connect = /connect-src ([^;]+)/.exec(policy)[1].split(' ');
  assert.equal(connect.filter(source => source.startsWith('https://')).length, voteOrigin ? 4 : 3, 'CSP lets the page reach exactly three remote services, and the vote once it has one');
  assert(connect.includes('https://docs.google.com'), 'CSP lets the White Snake leaderboard read its Google Sheet');
  assert(!offline.html.includes('Content-Security-Policy'), 'the downloadable copy carries no CSP');
}
assert(JSON.parse(offline.data.sources.realmLootText).creatures, 'Biome loot evidence missing');
assert.equal(read('docs/assets/theory/progression.json').trim(), offline.data.sources.realmLootText);
const privateIndex = JSON.parse(read('data/Index/index.json'));
const publicIndex = JSON.parse(offline.data.sources.indexText);
const servedIndex = JSON.parse(read('docs/assets/index/index.json'));

function publicIndexProjection(source) {
  const out = JSON.parse(JSON.stringify(source));

  delete out.files;
  delete out.from;
  delete out.statBoostSource;

  for (const one of out.records || []) {
    delete one.from;
    delete one.also;
    for (const fold of one.folds || []) delete fold.from;
  }

  return out;
}

assert(
  privateIndex.records.some(one => one.from),
  'Private local Index must retain client provenance'
);

assert.deepEqual(
  publicIndex,
  publicIndexProjection(privateIndex),
  'Download must contain only the public Index projection'
);

assert.deepEqual(
  servedIndex,
  publicIndex,
  'Served and downloadable public Index projections must match'
);

for (const [where, index] of [
  ['download', publicIndex],
  ['served', servedIndex]
]) {
  assert(!Object.hasOwn(index, 'files'), where + ': client file table must stay private');
  assert(!Object.hasOwn(index, 'from'), where + ': build source metadata must stay private');
  assert(!Object.hasOwn(index, 'statBoostSource'), where + ': boost extraction metadata must stay private');

  for (const one of index.records || []) {
    assert(!Object.hasOwn(one, 'from'), where + ': record source address must stay private');
    assert(!Object.hasOwn(one, 'also'), where + ': duplicate source addresses must stay private');

    for (const fold of one.folds || []) {
      assert(!Object.hasOwn(fold, 'from'), where + ': folded source address must stay private');
    }
  }

  assert(
    !/Objects\.\d+\.xml/i.test(JSON.stringify(index)),
    where + ': client document names must never be published'
  );
}

const theory = read('data/TheoryCraft/theorycraft.json').replace(/\r\n/g, '\n');
assert.equal(offline.data.sources.theoryText.trim(), theory.trim());
assert.equal(read('docs/assets/theory/theorycraft.json').trim(), theory.trim());
assert(offline.data.theorySheet.startsWith('data:image/png;base64,'));
// The served page fetches the bench's sheet and the front page's name instead
// of carrying them; the kept copy, with nothing beside it, still carries both.
assert.equal(served.data.theorySheet, '', 'the served page leaves the theory sheet beside itself');
assert(Buffer.from(offline.data.theorySheet.split(',')[1], 'base64').equals(fs.readFileSync(path.join(root, 'docs/assets/theory/sheet.png'))),
  'the sheet beside the served page is the one the kept copy carries');
assert(!served.data.whatsNew.art['realm-tools.png'], 'the served page leaves its name beside itself');
assert(Buffer.from(offline.data.whatsNew.art['realm-tools.png'].split(',')[1], 'base64')
  .equals(fs.readFileSync(path.join(root, 'docs/assets/ring/realm-tools.png'))), 'the name beside the served page is the kept copy\'s');
const servedName = (/<link rel="preload" as="image" href="(assets\/ring\/realm-tools\.(?:webp|png)\?v=[0-9a-f]{10})">/.exec(served.html) || [])[1];
assert(servedName, 'the served page asks for its name early');
assert(served.html.includes('<img class="ring-drift" src="' + servedName + '"'),
  'the name asked for early is the one its picture shows, so it comes down once');
assert(!offline.html.includes('rel="preload" as="image" href="assets/ring/'), 'the kept copy has nothing beside it to ask for');
// A link to the site carries a line and a picture; both must be whole addresses in the head, and the picture there.
{
  const head = served.html.slice(0, served.html.indexOf('<style>'));
  assert.match(head, /<meta name="description" content="[^"]{40,160}">/, 'the page says what it is');
  const picture = /<meta property="og:image" content="https:\/\/[^"]+\/(assets\/share\/[^"/]+\.png)">/.exec(head);
  assert(picture, 'and names its picture by a whole address');
  const card = fs.readFileSync(path.join(root, 'docs', picture[1]));
  assert.deepEqual([card.readUInt32BE(16), card.readUInt32BE(20)], [1200, 630], 'the size it says');
  assert(card.length < 512 * 1024, 'and small enough to be asked for by a chat');
  assert(!offline.html.includes('property="og:'), 'the kept copy has no address to be linked by');
}
/*
 * What left the served page stands beside it, and the kept copy still has all
 * of it inside: no picture, text or table may be in neither.
 */
{
  const digest = file => require('crypto').createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex').slice(0, 10);
  const beside = (url, what) => {
    const [, file, version] = /^([^?]+)\?v=([0-9a-f]{10})$/.exec(url) || [];
    assert(file, what + ': an address with the digest of its bytes: ' + url);
    assert.equal(digest('docs/' + decodeURIComponent(file)), version, what + ': the file beside the page is the one it names');
    return file;
  };
  const named = Object.entries(served.data.assets).filter(([, url]) => !url.startsWith('data:'));
  assert.deepEqual(Object.keys(served.data.assets), Object.keys(offline.data.assets), 'both copies know the same pictures');
  assert(named.length > 80, 'the front page\'s and the dungeons\' pictures are files beside the served page');
  for (const [key, url] of named) beside(url, key);
  for (const [key, url] of Object.entries(offline.data.assets)) assert(url.startsWith('data:'), key + ' is inside the kept copy');
  for (const [key, url] of Object.entries(served.data.beside)) beside(url, key);
  beside(served.data.indexSheet, 'the Index sheet');
  assert.equal(served.data.itemArt, null, 'the table of item pictures is read by the tools that draw items');
  assert(Object.keys(offline.data.itemArt.art).length > 1000, 'and is inside the kept copy');
  assert.deepEqual(JSON.parse(read('docs/assets/index/item-art.json')), offline.data.itemArt);

  /* A lighter copy is served only while it was made from the picture as it is
     today; a client update that redraws one is served the original until
     `npm run pack-pictures` is run again. */
  const lighter = JSON.parse(read('web/assets/home/lighter.json'));
  const addresses = [...named.map(([, url]) => url), ...Object.values(served.data.beside), served.data.indexSheet].map(url => url.split('?')[0]);
  for (const [source, one] of Object.entries(lighter)) {
    assert.equal(addresses.includes(one.file), digest(source) === one.of, source + ': its lighter copy stands for it only while it is the same picture');
  }

  // What's New: the bell's three lines here, the update and its pictures beside.
  const news = offline.data.whatsNew;
  assert.equal(served.data.whatsNew.index, null);
  assert.deepEqual(served.data.whatsNew.bell, { made: news.index.made,
    notes: { date: news.index.notes.date, title: news.index.notes.title, subtitle: news.index.notes.subtitle } });
  const { archiveDocs, ...latest } = news.index;
  assert.deepEqual(JSON.parse(read('docs/assets/whats-new/index.json')), latest, 'the update beside the page is the kept copy\'s');
  for (const [date, doc] of Object.entries(archiveDocs)) {
    assert.deepEqual(JSON.parse(read('docs/assets/whats-new/archive/' + date + '/index.json')), doc, date + ': the frozen update stands beside the served page');
  }
  assert.deepEqual(served.data.whatsNew.art, {});
  for (const [file, url] of Object.entries(news.art)) {
    if (file === 'realm-tools.png') continue;
    assert(Buffer.from(url.split(',')[1], 'base64').equals(fs.readFileSync(path.join(root, 'docs/assets/whats-new', file))), file + ' stands beside the served page');
  }

  // The site is read in English (web/i18n.js fixes it): only that catalogue travels with the served page.
  assert(read('web/i18n.js').includes("const locale = 'en';"), 'another language would have to reach the served page');
  const languages = html => Object.keys(JSON.parse(/window\.REALM_TOOLS_LOCALES=(\{.*\});?\s*$/m.exec(html)[1]));
  assert.deepEqual(languages(served.html), ['en']);
  assert.deepEqual(languages(offline.html).sort(), fs.readdirSync(path.join(root, 'web/locales')).sort());

  // The first frame is settled for the page with an atlas beside it, and only there.
  assert.equal((served.html.match(/<script data-first-frame>/g) || []).length, 2);
  assert(!offline.html.includes('<script data-first-frame'), 'the kept copy has no ring to make room for');

  // How much a tool waits for, as its loading picture says it.
  for (const [url, size] of Object.entries(served.data.sizes)) assert.equal(fs.statSync(path.join(root, 'docs', url)).size, size, url + ': size given to the loading picture');
}
/* Theory Crafting's own small file says exactly what the whole Index and RealmEye's archive would have. */
{
  const P = require('../web/progression.js');
  const text = read('docs/assets/theory/access.json'), got = P.unpack(JSON.parse(text)), from = offline.data.sources;
  assert.equal(from.theoryAccessText, text, 'the kept copy carries the same');
  assert(!served.data.sources.theoryAccessText, 'the served page leaves it beside itself');
  assert(Buffer.byteLength(text) < 400000, 'it is small, which is the reason for it');
  const index = JSON.parse(from.indexText), items = JSON.parse(from.theoryText).items, community = JSON.parse(from.realmeyeEnrichmentText);
  const whole = P.catalogue(index, JSON.parse(from.wikiText), items, JSON.parse(from.realmLootText), from.dungeonText, community);
  assert.deepEqual(got.catalogue.zones, JSON.parse(JSON.stringify(whole.zones)));
  assert.deepEqual(got.catalogue.sources, whole.sources);
  assert.deepEqual(got.catalogue.starter, whole.starter);
  const aliases = P.itemAliases(index), limited = P.limitedFrom(community);
  for (const { name } of items) {
    assert.deepEqual(got.aliases.get(name), aliases.get(name), name + ': what else the client calls it');
    assert.equal(got.limited.has(name), limited.has(name), name + ': Limited or not');
  }
}
assert(offline.data.indexSheet.startsWith('data:image/png;base64,'));
assert(Buffer.byteLength(served.html) <= 5256587, 'Calculator startup exceeds the measured pre-migration size');
assert(Buffer.byteLength(served.html) <= 2600000, 'The served page is read whole before anything runs: what one tool needs belongs beside it');

/*
 * The Skin Viewer is served and not downloaded.
 *
 * It is the one tool that is not inlined: it is a module, and it reads
 * seventy-five megabytes of the client's character and object sheets from
 * beside the page. A file opened from disk can do neither, so the card it
 * offered in the downloadable copy opened a page that stayed empty. The
 * downloadable copy leaves it out and says so instead.
 */
assert(served.html.includes('<script type="module" src="skins/app.js">'),
  'The served page must still load the Skin Viewer module');
assert(served.html.includes('data-go="skins"'),
  'The served page must still offer the Skin Viewer');
for (const absent of ['skin-viewer-data.js', 'var SkinViewerData =', 'skin-viewer-animation.js', 'var SkinViewerAnimation =', 'skins/app.js', 'data-go="skins"', 'id="skinViewerRoot"']) {
  assert(!offline.html.includes(absent),
    'The downloadable copy must not carry ' + absent + ': it cannot load it from disk');
}
assert(offline.html.includes('home-elsewhere'),
  'The downloadable copy must say where the Skin Viewer went');

// Ensure the Dropped by table and .pc card integration are included in both builds.
{
  assert(served.html.includes('fc2-drop-table') && served.html.includes('data-drop-toggle'), 'served page must include Dropped By table styles and toggle');
  assert(served.html.includes('fc2-loc-biome'), 'served page must include biome stack above rank/role tag');
  assert(served.html.includes('alt="Difficulty"') && served.html.includes('fc2-grave-ico'), 'served page must include gravestone difficulty icon with Difficulty alt text');
  assert(served.html.includes('fc2-bp-section') && served.html.includes('fc2-bp-word'), 'served page must include dark-blue Blueprint section and word highlight');
  assert(served.html.includes('fc2-tier-ico'), 'served page must include ladder icon class for tiered drops');
  assert(served.html.includes('Tiered drop - may drop other item types of the same tier'), 'served page must include tiered drop alt text');
  assert(read('docs/index-page.js').includes('isRealWikiDropper') && offline.html.includes('isRealWikiDropper'), 'built Index must filter bogus wiki drop backlinks');
  assert(!served.html.includes('inkOf(r, z)'), 'art() must pass numeric zoom to inkOf, never the record object');
  assert(served.html.includes('Beacon Guardian') && served.html.includes('Realm · Beacon Guardians'), 'served page must classify Beacon Guardians separately');
  assert(served.html.includes('tier grouped drops|drop location'), 'served page must exclude raw Tier Grouped Drops and Drop Location from Other data');
  assert(served.html.includes('hasOwnPlace'), 'served page must preserve distinct folded bosses with their own dungeon placements');
  assert(served.html.includes('tierGroupedHtml'), 'served page must synthesize Dropped by rows from tier_grouped_drops fallback');
  assert(read('docs/index-page.js').includes('canHaveTierDrops') && offline.html.includes('canHaveTierDrops'), 'built Index must include tierDropLocations for (SB) and LOOTABLE tiered gear');
  assert.equal((read('web/fiches-c.js').match(/const inkOf = /g) || []).length, 2, 'both fiches-c.js closures must declare inkOf');
  assert(served.html.includes('sourceSection'), 'served page must integrate Dropped by table into .pc cards via sourceSection');
}

console.log('Built scripts compile; download embeds index, theory, wiki and sheets; served startup stays below baseline.');
console.log('The Skin Viewer is offered by the served page only, and the kept copy says where it went.');
