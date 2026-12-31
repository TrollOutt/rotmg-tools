/*
 * Builds a single self-contained HTML file that runs with no server and no
 * install: download it, double-click it, done.
 *
 *   node tools/build-standalone.js        ->  docs/
 *
 * Everything is inlined, because a page opened through file:// is not allowed
 * to fetch anything next to it:
 *   - the original enchantment / artifact / awakened-item text files,
 *   - every sprite the interface can ask for, as data: URIs,
 *   - style.css, engine.js and app.js.
 *
 * The result is handed to the page as window.ROTMG_BUNDLE; web/app.js detects
 * it and skips its fetch() path entirely.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const web = path.join(root, 'web');
const dataRoot = path.join(root, 'data');
const gui = path.join(dataRoot, 'GUI Files');
// The only output. GitHub Pages serves this folder: index.html is the page
// under the name a web server looks for, and the copy under its download name
// is what the "keep a copy" link on the served page points at, so the offline
// file is the very one being served rather than a second build of it.
const pagesDir = path.join(root, 'docs');

/*
 * The atlas is a folder of pictures rather than something that can be inlined,
 * so it is copied across whole. Twenty-four megabytes of ground at five scales
 * is more than the rest of the page put together, and it is only read when the
 * atlas is actually opened.
 */
/*
 * A copy that waits for the virus scanner to let go.
 *
 * A freshly written PNG is opened by the scanner the moment it lands, and
 * for a fraction of a second Windows answers any attempt to read it with an
 * error that names no cause. There is nothing wrong with the file and the
 * next attempt works; the whole publish used to fail on a random one of four
 * hundred pictures.
 */
function patiently(work) {
  for (let go = 0; ; go++) {
    try { return work(); } catch (e) {
      if (go >= 40 || (e.code !== 'UNKNOWN' && e.code !== 'EBUSY' && e.code !== 'EPERM')) throw e;
      const until = Date.now() + 50;
      while (Date.now() < until) { /* the only way to wait without going async */ }
    }
  }
}

/*
 * `leave` names what stays behind. The atlas keeps a PNG of every chunk of
 * ground for the tools and a lossless WebP of the same pixels for the page
 * (tools/pack-atlas.py); the page asks only for the second, so the first is
 * a hundred megabytes nobody would ever fetch and is not published.
 */
function carryAcross(from, to, leave) {
  if (!fs.existsSync(from)) return { copied: 0, dropped: 0 };
  fs.mkdirSync(to, { recursive: true });
  let copied = 0, dropped = 0;
  const mine = new Set();
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const here = path.join(from, entry.name), there = path.join(to, entry.name);
    if (leave && leave(here, entry)) continue;
    mine.add(entry.name);
    if (entry.isDirectory()) {
      const inner = carryAcross(here, there, leave);
      copied += inner.copied; dropped += inner.dropped;
      continue;
    }
    const older = !fs.existsSync(there)
      || fs.statSync(there).mtimeMs < fs.statSync(here).mtimeMs
      || fs.statSync(there).size !== fs.statSync(here).size;
    if (older) { patiently(() => fs.copyFileSync(here, there)); copied++; }
  }
  /*
   * And what is no longer on this side goes.
   *
   * Copying alone made docs a place things could only ever arrive at. Every
   * sprite ever generated and later dropped was still being published: by
   * the time this was noticed the atlas was carrying thirty-five creature
   * sprites nothing pointed at, from several generations back. A published
   * copy that cannot lose a file is not a copy of anything.
   */
  for (const entry of fs.readdirSync(to, { withFileTypes: true })) {
    if (mine.has(entry.name)) continue;
    fs.rmSync(path.join(to, entry.name), { recursive: true, force: true });
    dropped++;
  }
  return { copied, dropped };
}
const outFile = path.join(pagesDir, 'index.html');

/*
 * Line endings are normalised on the way in. These files are embedded verbatim
 * in the bundle, and git hands them to a Windows checkout with CRLF and to the
 * CI runner with LF — which produced two builds that behaved identically but
 * differed by 7,670 bytes, so the published page could never be checked against
 * a local one. The parser strips \r anyway; dropping it here makes the build
 * depend on the repository rather than on the machine.
 */
const readText = (...parts) =>
  fs.readFileSync(path.join(dataRoot, ...parts), 'utf8').replace(/\r\n/g, '\n');

/* ---------------------------------------------------------------- *
 * 1. Data                                                           *
 * ---------------------------------------------------------------- */

/*
 * Public Index projection.
 *
 * Client document names and numeric object/type addresses are build-time
 * provenance only. They remain in data/Index/index.json for local tooling but
 * must never be embedded in, or copied to, the published site.
 */
function publicIndexText() {
  const index = JSON.parse(readText('Index', 'index.json'));

  delete index.files;
  delete index.from;
  delete index.statBoostSource;

  for (const one of index.records || []) {
    delete one.from;
    delete one.also;

    for (const fold of one.folds || []) {
      delete fold.from;
    }
  }

  return JSON.stringify(index);
}

const servedIndexText = publicIndexText();

const sources = {
  clientModText: readText('Enchantment documents', 'client-enchantments.txt'),
  clientItemText: readText('Items', 'client-items.txt'),
  fameText: readText('Fame', 'client-fame.txt'),
  dungeonText: readText('Fame', 'dungeon-pages.txt'),
  overrideText: readText('Fame', 'availability-overrides.txt'),
  clientArtifactText: readText('Artifacts', 'client-artifacts.txt'),
  awakenText: readText('Awakened Items', 'awakenedItems.txt'),
  realmTerrain: readText('Realm', 'realm-terrain.txt'),
  realmBeacons: readText('Realm', 'realm-beacons.txt'),
  // Every class, item, enchantment, set and thing worth hitting, as taken out
  // of the installed client by tools/build-theorycraft.js.
  theoryText: readText('TheoryCraft', 'theorycraft.json'),
  /*
   * And the index, which is what every other page's list is a subset of. It
   * is some twelve megabytes of records - so the offline
   * copy carries it and the served page fetches it only when somebody opens
   * that page. One file that works with no server is the whole point of the
   * offline copy; a page in it that cannot answer is worse than the weight.
   */
  indexText: servedIndexText,
  /*
   * And the community join beside it: which of our records has a page on the
   * wiki, and what players have written down about where things come from.
   * Same bargain as the index - carried by the kept copy, fetched by the
   * served one - because it is only ever wanted on the same page.
   */
  wikiText: readText('Index', 'wiki.json'),
  statusText: fs.existsSync(path.join(web, 'assets', 'index', 'status-effects.json'))
    ? fs.readFileSync(path.join(web, 'assets', 'index', 'status-effects.json'), 'utf8') : '',
  // Only the downloadable copy carries the client forge data for Index cards.
  clientForgeText: fs.existsSync(path.join(web, 'assets', 'index', 'client-forge.json'))
    ? fs.readFileSync(path.join(web, 'assets', 'index', 'client-forge.json'), 'utf8') : '',
  gearText: fs.existsSync(path.join(web, 'assets', 'index', 'gear-effects.json'))
    ? fs.readFileSync(path.join(web, 'assets', 'index', 'gear-effects.json'), 'utf8') : '',
  eventsText: fs.existsSync(path.join(web, 'assets', 'index', 'realm-events.json'))
    ? fs.readFileSync(path.join(web, 'assets', 'index', 'realm-events.json'), 'utf8') : '',
  realmeyeEnrichmentText: fs.existsSync(path.join(dataRoot, 'Index', 'realmeye-enrichment.json'))
    ? readText('Index', 'realmeye-enrichment.json') : '',
  // Compact, existing Atlas evidence for biome populations and tiered loot.
  realmLootText: JSON.stringify((() => {
    const source = JSON.parse(fs.readFileSync(path.join(root, 'web', 'realmeye-data.json'), 'utf8'));
    return { generatedAt: source.generatedAt, source: source.source,
      biomes: Object.fromEntries(Object.entries(source.biomes).map(([key, b]) =>
        [key, { id: b.id, slug: b.slug, rank: b.rank }])),
      creatures: Object.fromEntries(Object.entries(source.creatures).map(([key, c]) =>
        // The name too: the Atlas finds a creature's drops by the name its panel shows.
        [key, { name: c.name, groups: c.groups, detail: { drops: (c.detail || {}).drops || [] } }])) };
  })()),
};

/*
 * What Theory Crafting asks of the Index and of RealmEye's archive - where an
 * item falls, what else the client calls it, whether it is Limited - worked
 * out here by the page's own functions, so that opening it does not mean
 * reading the whole of both (web/progression.js, pack). Only for the gear the
 * bench has: nothing asks about the rest.
 */
sources.theoryAccessText = (() => {
  const BuildProgression = require(path.join(web, 'progression.js'));
  const index = JSON.parse(sources.indexText), items = JSON.parse(sources.theoryText).items;
  const community = sources.realmeyeEnrichmentText ? JSON.parse(sources.realmeyeEnrichmentText) : null;
  const known = new Set(items.map(item => item.name));
  return JSON.stringify(BuildProgression.pack({
    catalogue: BuildProgression.catalogue(index, JSON.parse(sources.wikiText), items, JSON.parse(sources.realmLootText), sources.dungeonText, community),
    aliases: new Map([...BuildProgression.itemAliases(index)].filter(([name]) => known.has(name))),
    limited: new Set([...BuildProgression.limitedFrom(community)].filter(name => known.has(name)))
  }));
})();

/* ---------------------------------------------------------------- *
 * 2. Sprites                                                        *
 * ---------------------------------------------------------------- */

// Keyed exactly the way web/app.js builds a path with asset(), so the lookup
// in the browser is a plain map hit.
const assets = {};
let assetBytes = 0;

function embed(folder, file) {
  const absolute = path.join(gui, folder, file);
  if (!fs.existsSync(absolute)) return false;
  const bytes = fs.readFileSync(absolute);
  assetBytes += bytes.length;
  const kind = /.gif$/i.test(file) ? 'gif' : 'png';
  assets[`GUI Files/${folder}/${file}`] = `data:image/${kind};base64,${bytes.toString('base64')}`;
  return true;
}

function embedAll(folder, filter) {
  let added = 0;
  // Sorted explicitly: NTFS hands readdirSync a case-insensitive order and
  // ext4 does not, which put the same assets in a different order in the
  // bundle and made two correct builds differ.
  for (const file of fs.readdirSync(path.join(gui, folder)).sort()) {
    // The dungeon portals are animated where the game animates them, and an
    // animated PNG is not a thing the wiki serves, so GIFs come in too.
    if (!/.(png|gif)$/i.test(file)) continue;
    if (filter && !filter(file)) continue;
    if (embed(folder, file)) added++;
  }
  return added;
}

const counts = {
  // Artifact rows use the half-scale icons only.
  'Artifact Icons': embedAll('Artifact Icons', file => file.endsWith('-div2.png')),
  'Enchantment Icons': embedAll('Enchantment Icons'),
  'Dungeon Icons': embedAll('Dungeon Icons'),
  'Awakenable Items': embedAll('Awakenable Items'),
  'Dust Types': embedAll('Dust Types'),
  'Item Types': embedAll('Item Types'),
  // Rarity uses the 8x upscales.
  'Item Rarities': embedAll('Item Rarities', file => file.includes('_scaled_8x'))
};

/*
 * The pictures on the home page's way-in cards, whatever they happen to be.
 *
 * They are the one place the interface asks for an artifact icon at full size,
 * and the rule above embeds only the half-scale ones. A card whose picture is
 * missing from the bundle does not fall back to a relative path — app.js
 * removes the image — so the card simply lost its sprite on the published
 * site while still showing it from the repository. Reading the tags rather
 * than listing the files means changing a card's picture cannot bring that
 * back, and the build stops if one of them names a file that is not there.
 */
const homeArt = [...fs.readFileSync(path.join(web, 'index.html'), 'utf8')
  .matchAll(/data-art="([^"/]+)\/([^"]+)"/g)]
  /* Except the ones under assets/, which are the site's own pictures rather
     than the client's: they are carried beside the page or in the bundle, and
     there is no GUI Files folder for them to be missing from. */
  .filter(([, folder]) => folder !== 'assets')
  .map(([, folder, file]) => { embed(folder, file); return `GUI Files/${folder}/${file}`; });

/* ---------------------------------------------------------------- *
 * 2b. Item pictures                                                 *
 * ---------------------------------------------------------------- */

/*
 * Where each item sits on the index's sheet, projected out of the index by
 * tools/generate-item-art.js. It used to be sixteen hundred separate renders
 * downloaded from the wiki, inlined one base64 string at a time, which was a
 * megabyte and a half of the served page and still left two hundred items
 * without a picture. One sheet and a table of rectangles covers four thousand.
 */
let itemArt = null;
{
  const at = path.join(root, 'data', 'Index', 'item-art.json');
  if (fs.existsSync(at)) itemArt = JSON.parse(fs.readFileSync(at, 'utf8'));
}

// Realm Atlas creature portraits are individual, lazy-loaded files while the
// site is served. An offline copy has no directory beside it, so carry the
// same id -> data URI lookup the item picker already uses. They are small
// pixel sprites and are only read if the optional extraction has been run.
/*
 * One sheet for theory crafting: every target with the poses the client keeps
 * for it, and every bolt a weapon throws. An offline copy has no folder
 * beside it, so it travels as a data URI like everything else.
 */
let theorySheet = '';
{
  const at = path.join(web, 'assets', 'theory', 'sheet.png');
  if (fs.existsSync(at)) {
    theorySheet = 'data:image/png;base64,' + fs.readFileSync(at).toString('base64');
  }
}

/*
 * And one for the index: a still frame of every thing it holds, cut from the
 * client, since the client's own art is the only art that settles which of
 * three things called Doom Bow is the one in your hand. The kept copy carries
 * it; the served page fetches it beside the index it belongs to.
 */
let indexSheet = '';
{
  const at = path.join(web, 'assets', 'index', 'sheet.png');
  if (fs.existsSync(at)) {
    indexSheet = 'data:image/png;base64,' + fs.readFileSync(at).toString('base64');
  }
}

/*
 * The status effects' catalogue and their icons: carried by the kept copy,
 * fetched by the served page from assets/index like the index they join.
 */
let statusSheet = '';
{
  const at = path.join(web, 'assets', 'index', 'status-icons.png');
  if (fs.existsSync(at)) statusSheet = 'data:image/png;base64,' + fs.readFileSync(at).toString('base64');
}

const realmMonsterSprites = {};
const realmSpriteDir = path.join(web, 'assets', 'realm-monsters');
const realmSpriteIndex = path.join(realmSpriteDir, 'index.json');
if (fs.existsSync(realmSpriteIndex)) {
  const index = JSON.parse(fs.readFileSync(realmSpriteIndex, 'utf8'));
  for (const [id, file] of Object.entries(index)) {
    const absolute = path.join(realmSpriteDir, file);
    if (!fs.existsSync(absolute)) continue;
    realmMonsterSprites[id] = `data:image/png;base64,${fs.readFileSync(absolute).toString('base64')}`;
  }
}

/*
 * The biome floor tiles, cut from the client's own groundTiles sheet by
 * tools/build-realm-tiles.js. Small enough to carry whole: nineteen strips of
 * six tiles each, none of them larger than a favicon.
 */
const realmTiles = { index: null, monuments: null, art: {} };
const realmTileDir = path.join(web, 'assets', 'realm-tiles');
const realmTileIndex = path.join(realmTileDir, 'index.json');
if (fs.existsSync(realmTileIndex)) {
  realmTiles.index = JSON.parse(fs.readFileSync(realmTileIndex, 'utf8'));
  // Two strips a biome: the ground, and what the client says stands on it.
  for (const entry of Object.values(realmTiles.index)) {
    for (const strip of [entry.ground, entry.props]) {
      if (!strip) continue;
      const absolute = path.join(realmTileDir, strip.file);
      if (!fs.existsSync(absolute)) continue;
      realmTiles.art[strip.file] = 'data:image/png;base64,' + fs.readFileSync(absolute).toString('base64');
    }
  }
}

/*
 * And the monuments, which are one arrangement rather than a bag of tiles:
 * the plate every beacon stands on, laid out cell by cell.
 */
/*
 * What the last update brought, with its pictures.
 *
 * A megabyte and a half of small sprites, some of them animation strips. The
 * served copy loads them from disk when the page is opened; the standalone
 * file has nowhere to load them from, so it carries them.
 */
const whatsNew = { index: null, art: {} };
const newsDir = path.join(web, 'assets', 'whats-new');
const newsIndex = path.join(newsDir, 'index.json');
if (fs.existsSync(newsIndex)) {
  whatsNew.index = JSON.parse(fs.readFileSync(newsIndex, 'utf8'));
  /* And every update the archive kept, with its pictures: a past season is told offline too. */
  const frozenDocs = {};
  for (const entry of whatsNew.index.archive || []) {
    const doc = JSON.parse(fs.readFileSync(path.join(newsDir, entry.path), 'utf8'));
    frozenDocs[entry.date] = doc;
    for (const file of require('./whats-new-archive').filesOf(doc)) {
      const absolute = path.join(newsDir, file);
      if (fs.existsSync(absolute) && !whatsNew.art[file]) whatsNew.art[file] = 'data:image/png;base64,' + fs.readFileSync(absolute).toString('base64');
    }
  }
  if (Object.keys(frozenDocs).length) whatsNew.index = Object.assign({}, whatsNew.index, { archiveDocs: frozenDocs });
  for (const drawer of Object.values(whatsNew.index.drawers || {})) {
    for (const why of ['added', 'changed']) {
      for (const thing of drawer[why] || []) {
        if (!thing.sprite) continue;
        for (const clip of Object.values(thing.sprite.clips)) {
          const absolute = path.join(newsDir, clip.file);
          if (!fs.existsSync(absolute) || whatsNew.art[clip.file]) continue;
          whatsNew.art[clip.file] = 'data:image/png;base64,'
            + fs.readFileSync(absolute).toString('base64');
        }
      }
    }
  }
}

/*
 * And the front page's own signwriting, which is neither a client sprite nor a
 * What's New frame: one picture, carried beside them because they are already
 * the road by which a picture asked for as `assets/...` reaches the page, and
 * because a name at the top of the front page is the last thing that should
 * depend on there being a disk to read it from.
 */
const ringDir = path.join(web, 'assets', 'ring');
/** The front page's own pictures, by file name: only the kept copy carries them inside. */
const ringArt = {};
if (fs.existsSync(ringDir)) {
  for (const file of fs.readdirSync(ringDir).sort()) {
    if (!file.endsWith('.png')) continue;
    ringArt[file] = 'data:image/png;base64,'
      + fs.readFileSync(path.join(ringDir, file)).toString('base64');
  }
}
/*
 * Two pictures the served page no longer carries inside itself.
 *
 * The name at the top of the front page and the theory bench's sheet were
 * seven hundred kilobytes of base64 in a page everybody downloads whole - a
 * sixth of it for the name alone, which could not be drawn until the last
 * byte of the page had arrived, and a tenth for a sheet only the bench reads.
 * A file beside the page is fetched on its own, in parallel, and kept by the
 * browser between visits. The page already asks for both by their path when
 * the bundle does not hold them (dressArt in web/app.js, theorySheetUrl in
 * web/theorycraft.js), so the served page leaves them out and the kept copy,
 * which has nothing beside it, carries them as before.
 */
const keptNews = Object.assign({}, whatsNew, { art: Object.assign({}, whatsNew.art, ringArt) });

const realmMonuments = path.join(realmTileDir, 'monuments.json');
if (fs.existsSync(realmMonuments)) {
  realmTiles.monuments = JSON.parse(fs.readFileSync(realmMonuments, 'utf8'));
  for (const built of Object.values(realmTiles.monuments)) {
    const absolute = path.join(realmTileDir, built.file);
    if (!fs.existsSync(absolute)) continue;
    realmTiles.art[built.file] = 'data:image/png;base64,' + fs.readFileSync(absolute).toString('base64');
  }
}

// Imported reference sprites cover encounter creatures that are absent from
// this installed client snapshot. They stay local just like client portraits.
const realmCatalogSprites = {};
const realmCatalogDir = path.join(web, 'assets', 'realm-catalog');
if (fs.existsSync(realmCatalogDir)) {
  for (const file of fs.readdirSync(realmCatalogDir).sort()) {
    if (!/\.(png|gif|webp)$/i.test(file)) continue;
    const kind = path.extname(file).slice(1).toLowerCase();
    realmCatalogSprites[file] = `data:image/${kind};base64,${fs.readFileSync(path.join(realmCatalogDir, file)).toString('base64')}`;
  }
}

// Animated Realm portraits are pre-cropped, lossless WebP loops. Shipping
// only those tiny loops keeps the offline page much smaller than embedding the
// full client character atlas.
const realmMonsterAnimations = {};
const realmAnimationDir = path.join(web, 'assets', 'realm-monster-animations');
const realmAnimationIndex = path.join(realmAnimationDir, 'index.json');
if (fs.existsSync(realmAnimationIndex)) {
  const index = JSON.parse(fs.readFileSync(realmAnimationIndex, 'utf8'));
  for (const [id, file] of Object.entries(index)) {
    const absolute = path.join(realmAnimationDir, file);
    if (!fs.existsSync(absolute)) continue;
    realmMonsterAnimations[id] = `data:image/webp;base64,${fs.readFileSync(absolute).toString('base64')}`;
  }
}

/* ---------------------------------------------------------------- *
 * 3. Check the bundle covers everything the UI can ask for          *
 * ---------------------------------------------------------------- */

// Parsing with the real engine keeps this check honest: if a new enchantment
// or artifact turns up in the data, a missing sprite fails the build.
const readWeb = file => fs.readFileSync(path.join(web, file), 'utf8').replace(/\r\n/g, '\n');
const outlineSource = readWeb('outline.js');
const spriteAnimationSource = readWeb('sprite-animation.js');
const engineSource = readWeb('engine.js');
const itemsSource = readWeb('items.js');
const fameSource = readWeb('fame.js');
const famePageSource = readWeb('fame-page.js');
const theoryEngineSource = readWeb('theory-engine.js');
const theorySource = readWeb('theorycraft.js');
const progressionSource = readWeb('progression.js');
const indexSearchSource = readWeb('index-search.js');
const indexFilterSource = readWeb('index-filter.js');
const indexGroupingSource = readWeb('index-grouping.js');
const indexFamiliesSource = readWeb('index-families.js');
const indexSource = readWeb('index-page.js');
const browseSource = readWeb('index-browse.js');
// The Pet Fame Calculator: its arithmetic, what the client says about pets and food, and the page.
const petEngineSource = readWeb('pet-fame-engine.js');
const petDataSource = readWeb('pet-fame-data.js');
const petPageSource = readWeb('pet-fame.js');
const petCss = readWeb('pet-fame.css');
const petStyleTag = '<link rel="stylesheet" href="pet-fame.css">';
// The White Snake Invasion leaderboard on the home page: its look and the script that reads DECA's sheet.
const snakeBoardCss = readWeb('snake-board.css');
const snakeBoardSource = readWeb('snake-board.js');
const snakeStyleTag = '<link rel="stylesheet" href="snake-board.css">';
const snakeScriptTag = '<script src="snake-board.js"></script>';
// The winter home scene: its look, its script and the client's pictures it draws (tools/build-winter-sprites.js).
const winterCss = readWeb('winter-scene.css');
const winterSource = readWeb('winter-scene.js');
const winterStyleTag = '<link rel="stylesheet" href="winter-scene.css">';
const winterScriptTag = '<script src="winter-scene.js"></script>';
const winterData = JSON.parse(fs.readFileSync(path.join(web, 'assets', 'winter', 'winter.json'), 'utf8'));
const winterBundle = { pics: winterData.pics, sheet: 'data:image/png;base64,'
  + fs.readFileSync(path.join(web, 'assets', 'winter', winterData.sheet)).toString('base64') };
// Its two sheets of pictures. The kept copy carries them inside; the served page fetches them from assets/pets.
const petImages = {
  pets: 'data:image/png;base64,' + fs.readFileSync(path.join(web, 'assets', 'pets', 'pets.png')).toString('base64'),
  foods: 'data:image/png;base64,' + fs.readFileSync(path.join(web, 'assets', 'pets', 'foods.png')).toString('base64')
};
const routerSource = readWeb('router-contract.js');
const rosterSource = readWeb('roster.js');
const charactersPageSource = readWeb('characters-page.js');
const whatsNewSource = readWeb('whats-new.js');
const localesSource = readWeb('locales.js');
const i18nSource = readWeb('i18n.js');
const engine = require(path.join(web, 'engine.js'));
const dataset = engine.buildDataset(sources);

function iconFor(mod) {
  if (mod.tags.has('AWAKENED')) return mod.name;
  if (mod.tags.has('UNIQUE')) return mod.weight === 750 ? 'UNIQUEFROZEN' : 'UNIQUE';
  for (const tag of ['NEO_ALIEN', 'ALIEN', 'SINGLESTAT', 'DUALSTAT', 'PROC', 'REWARDBONUS', 'DAMAGE', 'WEAPONRANGE', 'CASTING', 'MANAREGEN', 'LIFEREGEN', 'DAMAGERESISTANCE', 'DUALREWARDBONUS']) {
    if (mod.tags.has(tag)) return tag;
  }
  return null;
}

const required = new Set();

/*
 * Artwork only exists for the 25 artifacts the original Qt assets covered. The
 * client defines 51, and the 26 it does not draw are still ranked, priced and
 * explained — the table simply shows them without a picture. Requiring an icon
 * for those would stop the build over something cosmetic, so they are listed
 * instead, and the interface leaves the space empty rather than breaking.
 */
const ARTIFACT_ART_ALIAS = { 'Premium Silver Card': 'Premium Silver Tarot Card' };
const withoutArt = [];
for (const artifact of dataset.artifacts) {
  const key = `GUI Files/Artifact Icons/${ARTIFACT_ART_ALIAS[artifact.name] || artifact.name}-div2.png`;
  if (assets[key]) required.add(key);
  else if (artifact.name !== 'No Artifact') withoutArt.push(artifact.name);
}
// Same as the artifacts: artwork covers what the Qt assets covered, and the
// client has since added enchantments that were never drawn here. They are
// listed and shown without a picture rather than stopping the build.
const enchantsWithoutArt = [];
for (const mod of dataset.enchants) {
  const icon = iconFor(mod);
  if (!icon) continue;
  const key = `GUI Files/Enchantment Icons/${icon}.png`;
  if (assets[key]) required.add(key);
  else enchantsWithoutArt.push(mod.name);
}
// Group artwork exists only for the names the Qt file lists; the wiki mapping
// adds a hundred items that carry their own sprite instead, and the interface
// never asks for a group picture for those.
for (const item of dataset.awokenArt) required.add(`GUI Files/Awakenable Items/${dataset.spriteAlias[item] || item}.png`);
for (const dust of ['Green', 'Red', 'Purple']) {
  required.add(`GUI Files/Dust Types/${dust}.png`);
  required.add(`GUI Files/Dust Types/${dust}-div2.png`);
}
for (const type of ['weapon', 'ability', 'armor', 'ring', 'SUMMONPOWERED', 'ALIEN', 'NEO_ALIEN']) required.add(`GUI Files/Item Types/${type}.png`);
for (const rarity of ['uncommon', 'rare', 'legendary', 'divine']) required.add(`GUI Files/Item Rarities/${rarity}_scaled_8x.png`);
for (const key of homeArt) required.add(key);

if (enchantsWithoutArt.length) {
  console.log(`  ${enchantsWithoutArt.length} enchantments have no artwork and render without one: ${enchantsWithoutArt.join(', ')}`);
}
if (withoutArt.length) {
  console.log(`  ${withoutArt.length} artifacts have no artwork in the Qt asset set and render without one:`);
  console.log(`    ${withoutArt.join(', ')}`);
}

const missing = [...required].filter(key => !assets[key]);

/* ---------------------------------------------------------------- *
 * 4. Assemble                                                       *
 * ---------------------------------------------------------------- */

// A literal "</script" inside an inlined source would close the surrounding tag.
const safe = text => text.replace(/<\/script/gi, '<\\/script');

// In the JSON blob "<" is escaped so no "</script" can form at all. U+2028 and
// U+2029 are legal inside a JSON string but are line terminators in JavaScript
// source, so they have to be escaped too.
const LINE_SEPARATORS = new RegExp('[\\u2028\\u2029]', 'g');
const jsonForScript = value => JSON.stringify(value)
  .replace(/</g, '\\u003c')
  .replace(LINE_SEPARATORS, ch => ch.charCodeAt(0) === 0x2028 ? '\\u2028' : '\\u2029');

const css = readWeb('style.css');
const appDataSource = readWeb('app-data.js');
const appSource = readWeb('app.js');
const homeSnakeSource = readWeb('home-snake.js');
const homeSnakeImage = 'data:image/png;base64,'
  + fs.readFileSync(path.join(web, 'assets', 'home', 'white-snake.png')).toString('base64');
// The Index card, drawn over the one index-page.js writes: inlined like the rest.
const cardCss = readWeb('fiches-c.css');
// The redesigned cards read these alongside the Index. The kept HTML needs
// their exact committed bytes too; the served startup pays for none of them.
const cardFiles = Object.fromEntries([
  'assets/index/quick.json', 'assets/index/projectiles.json', 'assets/index/collection-icons.json',
  'assets/realm-monster-animations/index.json',
  'assets/skins/generated/looks.json', 'assets/skins/generated/skins.json',
  'assets/skins/generated/dyes.json', 'assets/realm-biomes/index.json'
].map(file => [file, readWeb(file)]));
const cardImages = Object.fromEntries([
  'assets/index/projectiles.png', 'assets/index/collection-icons.png',
  'assets/index/loot-bags.png', 'assets/index/forge-ui.png',
  'assets/skins/textures/looks.png', 'assets/skins/generated/walk.png'
].map(file => [file, 'data:image/png;base64,' + fs.readFileSync(path.join(web, file)).toString('base64')]));
cardImages['assets/index/status-icons.png'] = statusSheet;
for (const [id, file] of Object.entries(JSON.parse(cardFiles['assets/realm-monster-animations/index.json']))) {
  if (realmMonsterAnimations[id]) cardImages['assets/realm-monster-animations/' + encodeURIComponent(file)] = realmMonsterAnimations[id];
}
for (const beacon of Object.values(JSON.parse(cardFiles['assets/realm-biomes/index.json']).beacons)) {
  const file = 'assets/realm-biomes/' + beacon.file;
  cardImages[file] = 'data:image/png;base64,' + fs.readFileSync(path.join(web, file)).toString('base64');
}
for (const folder of ['assets/ui/backgrounds', 'assets/ui/backgrounds/thumbs']) {
  for (const name of fs.readdirSync(path.join(web, folder)).filter(name => name.endsWith('.webp')).sort()) {
    const file = folder + '/' + name;
    cardImages[file] = 'data:image/webp;base64,' + fs.readFileSync(path.join(web, file)).toString('base64');
  }
}
const cardDataSource = readWeb('fiches-data.js');
const cardSource = readWeb('fiches-c.js');
const cardStyleTag = '<link rel="stylesheet" href="fiches-c.css">';
const cardDataTag = '<script src="fiches-data.js"></script>';
const cardScriptTag = '<script src="fiches-c.js"></script>';
// The reader's look (ui-style.js). Its style keeps the data-ui-style mark: the script copies the
// stylesheet into the Skin Viewer's shadow root and the atlas's frame from whichever element has it.
const lookCss = readWeb('ui-style.css');
const lookSource = readWeb('ui-style.js');
const lookStyleTag = '<link rel="stylesheet" href="ui-style.css" data-ui-style>';
const lookScriptTag = '<script src="ui-style.js"></script>';
// The menu of the tools and the search box over any page. Its pictures are one small strip, written into its style.
const navCss = readWeb('site-nav.css').replace('url(assets/ui/nav.png)', () => 'url(data:image/png;base64,'
  + fs.readFileSync(path.join(web, 'assets', 'ui', 'nav.png')).toString('base64') + ')');
const navSource = readWeb('site-nav.js');
const navStyleTag = '<link rel="stylesheet" href="site-nav.css">';
const navScriptTag = '<script src="site-nav.js"></script>';
/*
 * The vote on the new interfaces: the proposal being tried (look-loader.js, before
 * anything is drawn) and the ballot (look-vote.js). Neither is published, nor the
 * proposals themselves, while look-vote.js names no place to count votes;
 * --looks publishes them all the same, to try them on a built copy.
 */
const loaderSource = readWeb('look-loader.js'), poll = JSON.parse(fs.readFileSync(path.join(root, 'proposals', 'looks', '_poll.json'), 'utf8'));
const voteSource = `var LOOK_POLL = ${JSON.stringify(poll)};\n${readWeb('look-vote.js')}`;
const loaderTag = '  <script src="look-loader.js"></script>\n', voteTag = '<script src="look-vote.js"></script>\n';
const voteOrigin = /const VOTE_ORIGIN = '(https:\/\/[^/']+)?';/.exec(voteSource);
if (!voteOrigin) {
  console.error('Build failed: web/look-vote.js no longer declares VOTE_ORIGIN for the Content-Security-Policy.');
  process.exit(1);
}
const voting = Boolean(voteOrigin[1]) || process.argv.includes('--looks');
// The themes it can switch to (web/themes): whole stylesheets, each under html[data-ui-theme]. They
// keep the data-ui-theme-sheet mark, from which the script copies them into the Skin Viewer's shadow root.
const themeNames = ['old-school', 'slate'];
const themeStyleTag = name => `<link rel="stylesheet" href="themes/${name}.css" data-ui-theme-sheet>`;
const themeCss = Object.fromEntries(themeNames.map(name => [name, readWeb(`themes/${name}.css`)]));
let page = readWeb('index.html');

const styleTag = '<link rel="stylesheet" href="style.css">';
const scriptTags = "<script src=\"locales.js\"></script>\n<script src=\"i18n.js\"></script>\n<script src=\"outline.js\"></script>\n<script src=\"sprite-animation.js\"></script>\n<script src=\"engine.js\"></script>\n<script src=\"items.js\"></script>\n<script src=\"fame.js\"></script>\n<script src=\"fame-page.js\"></script>\n<script src=\"whats-new.js\"></script>\n<script src=\"progression.js\"></script>\n<script data-lazy-src=\"theory-engine.js\"></script>\n<script data-lazy-src=\"theorycraft.js\"></script>\n<script data-lazy-src=\"index-search.js\"></script>\n<script data-lazy-src=\"index-filter.js\"></script>\n<script data-lazy-src=\"index-grouping.js\"></script>\n<script data-lazy-src=\"index-families.js\"></script>\n<script data-lazy-src=\"index-page.js\"></script>\n<script data-lazy-src=\"index-browse.js\"></script>\n<script data-lazy-src=\"pet-fame-engine.js\"></script>\n<script data-lazy-src=\"pet-fame-data.js\"></script>\n<script data-lazy-src=\"pet-fame.js\"></script>\n<script src=\"roster.js\"></script>\n<script src=\"characters-page.js\"></script>\n<script src=\"router-contract.js\"></script>\n<script src=\"app-data.js\"></script>\n<script src=\"app.js\"></script>\n<script src=\"home-snake.js\"></script>";
// The front page's name, as web/index.html asks for it.
const nameTag = 'src="assets/ring/realm-tools.png" data-art="assets/ring/realm-tools.png"';
if (!page.includes(styleTag) || !page.includes(scriptTags) || !page.includes(nameTag) || (page.match(/<script data-first-frame>/g) || []).length !== 2
  || !page.includes(cardDataTag) || !page.includes(cardStyleTag) || !page.includes(cardScriptTag)
  || !page.includes(lookStyleTag) || !page.includes(lookScriptTag) || !page.includes(navStyleTag) || !page.includes(navScriptTag) || !page.includes(loaderTag) || !page.includes(voteTag) || !page.includes(petStyleTag)
  || !page.includes(snakeStyleTag) || !page.includes(snakeScriptTag)
  || !page.includes(winterStyleTag) || !page.includes(winterScriptTag)) {
  console.error('Build failed: web/index.html no longer contains the tags this script replaces.');
  process.exit(1);
}

/*
 * The tab icon, inlined like everything else so the file still depends on
 * nothing. A picture put there by tools/tab-icon.js wins; the client's own
 * icon is what it falls back to, which is what it was for years.
 */
const iconPng = path.join(dataRoot, 'appicon.png');
const faviconTag = fs.existsSync(iconPng)
  ? `<link rel="icon" type="image/png" href="data:image/png;base64,${fs.readFileSync(iconPng).toString('base64')}">`
  : `<link rel="icon" href="data:image/x-icon;base64,${fs.readFileSync(path.join(dataRoot, 'appicon.ico')).toString('base64')}">`;

const built = new Date().toISOString().slice(0, 10);

// What tools/read-client.js last saw in an installed game client. Carried into
// the file so an offline copy can still say which build its numbers were
// checked against; absent if nobody has run the reader yet.
const changesPath = path.join(dataRoot, 'client-changes.txt');
/*
 * With the line endings settled, the same way every other text the build reads
 * is settled. A clone that checks out CRLF was baking carriage returns into
 * the page, so a rebuild on one machine differed from a rebuild on another for
 * no reason anybody could see.
 */
const changes = fs.existsSync(changesPath)
  ? fs.readFileSync(changesPath, 'utf8').replace(/\r\n/g, '\n') : '';

/*
 * Two copies, one difference.
 *
 * The served page leaves the index outside itself and fetches it from
 * assets/ if somebody opens that page; the file you download to keep
 * carries it inside, because a kept file that cannot answer without a
 * server is not a kept file. The same twelve or so megabytes either
 * way - the question is only who pays for it, and when.
 */
const served = Object.assign({}, sources);
delete served.indexText;
delete served.wikiText;
delete served.statusText;
delete served.eventsText;
delete served.gearText;
delete served.realmeyeEnrichmentText;
delete served.clientForgeText;
// The refreshed bench catalogue is paid for when the bench is opened.
// The downloadable copy still embeds it, together with its sheet.
delete served.theoryText;
delete served.theoryAccessText;
delete served.realmLootText;

// Two tables of the realm's ground that only the retired map (web/realm-map.js) ever read.
delete served.realmTerrain;
delete served.realmBeacons;

/*
 * What a first visit is not made to wait for.
 *
 * The served page is downloaded whole before its last script can run, so what
 * it carries is paid for by everybody, on every page. It carries what the
 * calculator opens with. These are asked for by whoever needs them instead:
 *
 *   - the pictures of the front page and of Fame Sweep's dungeons, each a file
 *     beside the page (assets/gui, or a lighter copy: tools/pack-pictures.py);
 *   - where each item sits on the Index's sheet, which app.js reads from
 *     assets/index/item-art.json when the bundle has none (ensureItemArt);
 *   - What's New, which reads assets/whats-new itself; the page keeps the
 *     headline its bell says and the date the calculator's status line says;
 *   - every language but the one the site is written in.
 *
 * An address carries a digest of the file it names, so a browser never shows
 * a kept picture for a new one. The copy made to be downloaded has nothing
 * beside it, and carries all of it as before.
 */
const digestOf = data => require('crypto').createHash('sha256').update(data).digest('hex').slice(0, 10);
const LIGHTER = JSON.parse(fs.readFileSync(path.join(web, 'assets', 'home', 'lighter.json'), 'utf8'));
/** @type {[string, string][]} What has to stand beside the page: from the repository, to docs/. */
const beside = [];
function addressOf(source, at) {
  const bytes = fs.readFileSync(path.join(root, source));
  const light = LIGHTER[source];
  const fresh = light && light.of === digestOf(bytes);
  if (light && !fresh) console.log(`  ${source} has changed since its lighter copy was made: the original is served (npm run pack-pictures)`);
  const from = fresh ? 'web/' + light.file : source, to = fresh ? light.file : at;
  beside.push([from, to]);
  return to.split('/').map(part => encodeURIComponent(part).replace(/[!'()*]/g, ch => '%' + ch.charCodeAt(0).toString(16))).join('/')
    + '?v=' + digestOf(fs.readFileSync(path.join(root, from)));
}
const servedAssets = Object.fromEntries(Object.entries(assets).map(([key, data]) => {
  const [, folder, file] = key.split('/');
  return [key, ['Page Art', 'Dungeon Icons'].includes(folder)
    ? addressOf('data/' + key, 'assets/gui/' + folder.toLowerCase().replace(/ /g, '-') + '/' + file) : data];
}));
const servedName = addressOf('web/assets/ring/realm-tools.png', 'assets/ring/realm-tools.png');
const servedSheet = indexSheet ? addressOf('web/assets/index/sheet.png', 'assets/index/sheet.png') : '';
const notes = (whatsNew.index && whatsNew.index.notes) || {};
const servedNews = { index: null, art: {},
  bell: { notes: { date: notes.date, title: notes.title, subtitle: notes.subtitle }, made: whatsNew.index && whatsNew.index.made } };
/* How large the files a tool waits for are once they are unpacked, for its loading picture (LOADS in web/app.js). */
const servedSizes = {
  'assets/index/index.json': Buffer.byteLength(servedIndexText + '\n'),
  'assets/theory/theorycraft.json': fs.statSync(path.join(root, 'data', 'TheoryCraft', 'theorycraft.json')).size,
  'assets/theory/access.json': Buffer.byteLength(sources.theoryAccessText)
};
const servedLocales = localesSource.replace(/=(\{.*\});\s*$/, (whole, all) => '=' + JSON.stringify({ en: JSON.parse(all).en }) + ';\n');
if (servedLocales.length >= localesSource.length || !servedLocales.includes('{"en":{')) {
  console.error('Build failed: web/locales.js has changed shape; its English half could not be taken out for the served page.');
  process.exit(1);
}

/*
 * The one tool that cannot come with you.
 *
 * The Skin Viewer is not inlined like everything else: it is a module, and it
 * reads seventy-five megabytes of the client's own character and object sheets
 * beside the page. A file opened from disk may not fetch what sits next to it
 * and may not load a module at all, so in the downloadable copy its card
 * opened a page that stayed empty and said nothing about why.
 *
 * So it is not in the downloadable copy at all, and the front page says where
 * it went rather than leaving a reader to count four cards and wonder. The
 * served page is untouched.
 *
 * Each removal is checked, because a card silently failing to be removed is
 * exactly the bug this exists to prevent.
 */
const SKIN_VIEWER_PARTS = [
  ['the sequence playback it uses',
    /\n<script src="skin-viewer-animation\.js"><\/script>/],
  ['the catalogue projection it uses',
    /\n<script src="skin-viewer-data\.js"><\/script>/],
  ['the card on the front page',
    /\n\s*<button type="button" class="home-card" data-go="skins"[\s\S]*?<\/button>\n/],
  ['the page it opens',
    /\n<!-- Skin Viewer -+ -->\n<div id="pageSkins"[\s\S]*?\n<\/div>\n/],
  ['the module that draws it',
    /\n<script type="module" src="skins\/app\.js"><\/script>/]
];

const SKIN_VIEWER_MOVED = `
  <!-- Put here by tools/build-standalone.js, in the kept copy only. -->
  <p class="home-elsewhere">The <b>Skin Viewer</b> and the <b>Realm Atlas</b> are not in
  this file. They draw out of the client's own sheets, far too heavy to carry,
  so they stay on
  <a href="https://trolloutt.github.io/rotmg-tools/#skins">the website</a>.</p>
`;

function withoutSkinViewer(html) {
  for (const [what, pattern] of SKIN_VIEWER_PARTS) {
    if (!pattern.test(html)) {
      console.error(`Build failed: could not find ${what} to leave out of the downloadable copy.`);
      console.error('web/index.html has changed shape; tools/build-standalone.js must be told how.');
      process.exit(1);
    }
    html = html.replace(pattern, what === 'the card on the front page' ? '\n' : '\n');
  }
  return html.replace('\n  </div>\n\n  <!--\n    The realm, on this page.',
    `\n  </div>\n${SKIN_VIEWER_MOVED}\n  <!--\n    The realm, on this page.`);
}

/*
 * The scripts web/index.html already marks as lazy (data-lazy-src): Theory
 * Crafting, the Index and the Pet Fame Calculator. app.js loads them the first
 * time their page is opened. The downloadable copy has no server to load them
 * from, so it carries them inline; the served page used to carry them inline
 * too, which made every visitor of the home page download and parse them
 * (ROT-C-04). The served page now leaves the placeholder and serves each file
 * beside it, with a digest of its bytes (data-version, sent as ?v=) so a
 * browser never runs an old copy against a new page.
 */
const LAZY_SCRIPTS = [
  ['theory-engine.js', theoryEngineSource], ['theorycraft.js', theorySource],
  ['index-search.js', indexSearchSource], ['index-filter.js', indexFilterSource],
  ['index-grouping.js', indexGroupingSource], ['index-families.js', indexFamiliesSource],
  ['index-page.js', indexSource], ['index-browse.js', browseSource],
  ['pet-fame-engine.js', petEngineSource], ['pet-fame-data.js', petDataSource], ['pet-fame.js', petPageSource]
];
const lazyOrInline = (name, source, served) => served
  ? `<script data-lazy-src="${name}" data-version="${digestOf(source)}"></script>`
  : `<script>\n${safe(source)}\n</script>`;

/*
 * A Content-Security-Policy for the served page (ROT-A-11). GitHub Pages cannot
 * send headers, so it is a <meta>, placed before anything it governs.
 *
 * It limits where the page may reach: scripts and data from the site itself,
 * the visit counter and the contact relay for requests, Google Fonts for the
 * card font, no plugins, no <base> rewrite, no form posted elsewhere. Scripts
 * stay 'unsafe-inline': the page is one document of inline scripts and the
 * interface draws pictures with inline onerror handlers, which a hash cannot
 * allow. Images may come from any https address, as RealmEye-sourced data may
 * name one. The downloadable copy, opened from disk, gets none.
 */
/*
 * The two remote services the page talks to, read from app.js itself (the
 * counter's fetch calls and the contact relay) so the policy follows the code
 * and the counter's address stays named in its three guarded places only.
 */
const remoteOrigins = [...new Set([
  ...appSource.matchAll(/fetch\('(https:\/\/[^/']+)\//g),
  /const SAY_RELAY = '(https:\/\/[^/']+)\//.exec(appSource)
].filter(Boolean).map(match => match[1]))];
if (remoteOrigins.length !== 2) {
  console.error('Build failed: expected the counter and the contact relay in web/app.js, found ' + remoteOrigins.join(', '));
  process.exit(1);
}
// The White Snake leaderboard reads DECA's Google Sheet from this one origin.
const sheetOrigin = /const SHEET_ORIGIN = '(https:\/\/[^/']+)';/.exec(snakeBoardSource);
if (!sheetOrigin) {
  console.error('Build failed: web/snake-board.js no longer declares SHEET_ORIGIN for the Content-Security-Policy.');
  process.exit(1);
}
remoteOrigins.push(sheetOrigin[1]);
if (voteOrigin[1]) remoteOrigins.push(voteOrigin[1]);
/*
 * The local preview has no policy, so a remote call added to any other script
 * works there, in every test and in the pull request's pictures, and is then
 * refused online with its error swallowed by a .catch. Every page script is
 * read for one here: a fetch of an https address, or of a constant holding
 * one, that connect-src does not open stops the build.
 */
{
  const scripts = [];
  for (const dir of ['', 'skins', 'training']) {
    const folder = path.join(root, 'web', dir);
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder)) {
      if (/\.(js|mjs)$/.test(name) && name !== 'locales.js' && name !== 'realm-data.js') scripts.push(path.join(folder, name));
    }
  }
  const unlisted = [];
  for (const file of scripts) {
    const source = fs.readFileSync(file, 'utf8');
    const reached = [...source.matchAll(/\bfetch\(\s*['"`](https:\/\/[^/'"`]+)/g)].map(match => match[1]);
    for (const held of source.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*['"`](https:\/\/[^/'"`]+)/g)) {
      if (new RegExp('\\b(?:fetch|sendBeacon|WebSocket|EventSource)\\(\\s*' + held[1].replace(/\$/g, '\\$') + '\\b').test(source)) reached.push(held[2]);
    }
    for (const origin of new Set(reached)) {
      if (!remoteOrigins.includes(origin)) unlisted.push(path.relative(root, file) + ' -> ' + origin);
    }
  }
  if (unlisted.length) {
    console.error('Build failed: the served page\'s Content-Security-Policy would block these calls (open the origin in connect-src here, and count it in tests/standalone.test.js):\n  '
      + unlisted.join('\n  '));
    process.exit(1);
  }
}
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob: " + remoteOrigins.join(' '),
  "frame-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');
const cspTag = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;

/*
 * What a link to the site shows where it is pasted (Discord, reddit). Those
 * sites read the head of the page and nothing else, and ask for the picture
 * by its whole address: every tool shares this one page, so they share the
 * card. The kept copy has no address to be linked by, and goes without.
 */
const SITE = 'https://trolloutt.github.io/rotmg-tools/';
const SITE_SAYS = 'Every item, boss and dungeon of Realm of the Mad God, with calculators for builds, enchantments, fame and pets.';
const shareCard = path.join(web, 'assets', 'share', 'card.png');
const shareTags = [
  `<meta name="description" content="${SITE_SAYS}">`,
  '<meta property="og:type" content="website">',
  '<meta property="og:site_name" content="Realm Tools">',
  '<meta property="og:title" content="Realm Tools">',
  `<meta property="og:description" content="${SITE_SAYS}">`,
  `<meta property="og:url" content="${SITE}">`,
  ...(fs.existsSync(shareCard) ? [
    `<meta property="og:image" content="${SITE}assets/share/card.png">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="The Realm Tools sign over the realm, with ten classes standing round its edge">',
    '<meta name="twitter:card" content="summary_large_image">'
  ] : [])
].join('\n  ');
/* The served page without the comments its scripts and styles were written with (tools/strip-comments.js). */
const { stripScript, stripStyle } = require('./strip-comments');
const leaner = html => html
  .replace(/(<script(?: data-first-frame)?>\n)([\s\S]*?)(\n<\/script>)/g, (whole, open, source, close) => open + stripScript(source) + close)
  .replace(/(<style(?: [^>]*)?>\n)([\s\S]*?)(\n<\/style>)/g, (whole, open, source, close) => open + stripStyle(source) + close);

const dress = (bundleSources, { skins = true } = {}) =>
  (skins ? readWeb('index.html') : withoutSkinViewer(readWeb('index.html')))
  .replace('<meta charset="utf-8">', whole => skins ? `${whole}\n  ${cspTag}` : whole)
  // The front page's name by its own address, and what its first frame needs; the kept copy shows the cards, whole at once.
  .replace(nameTag, () => skins ? `src="${servedName}"` : nameTag.replace(/^src="[^"]*" /, ''))
  .replace(/<script data-first-frame>[\s\S]*?<\/script>\n/g, whole => skins ? whole : '')
  .replace('<!--TRAINING_ENTRY-->', () => skins
    ? `<style>${readWeb('training/entry.css')}</style>\n${readWeb('training/entry.html')}` : '')
  .replace('</title>', () => `</title>\n  ${skins ? shareTags + '\n  ' : ''}${faviconTag}`
    + (skins ? `\n  <link rel="preload" as="image" href="${servedName}">` : ''))
  .replace(styleTag, () => `<style>\n${css}\n</style>`)
  .replace(cardStyleTag, () => `<style>\n${bundleSources.indexText
    ? cardCss.replace(/url\(([^)]+)\)/g, (whole, file) => cardImages[file] ? 'url(' + cardImages[file] + ')' : whole)
    : cardCss}\n</style>`)
  .replace(petStyleTag, () => `<style>\n${petCss}\n</style>`)
  .replace(snakeStyleTag, () => `<style>\n${snakeBoardCss}\n</style>`)
  .replace(snakeScriptTag, () => `<script>\n${safe(snakeBoardSource)}\n</script>`)
  .replace(winterStyleTag, () => `<style>\n${winterCss}\n</style>`)
  .replace(winterScriptTag, () => `<script>\n${safe(winterSource)}\n</script>`)
  .replace(cardDataTag, () => `<script>\n${safe(cardDataSource)}\n</script>`)
  .replace(cardScriptTag, () => `<script>\n${safe(cardSource)}\n</script>`)
  .replace(navStyleTag, () => `<style>\n${navCss}\n</style>`)
  .replace(navScriptTag, () => `<script>\n${safe(navSource)}\n</script>`)
  .replace(loaderTag, () => skins && voting ? `<script>\n${safe(loaderSource)}\n</script>\n` : '')
  .replace(voteTag, () => skins && voting ? `<script>\n${safe(voteSource)}\n</script>\n` : '')
  .replace(lookStyleTag, () => `<style data-ui-style>\n${lookCss}\n</style>`)
  .replace(themeStyleTag('old-school'), () => `<style data-ui-theme-sheet>\n${themeCss['old-school']}\n</style>`)
  .replace(themeStyleTag('slate'), () => `<style data-ui-theme-sheet>\n${themeCss.slate}\n</style>`)
  .replace(lookScriptTag, () => `<script>\n${safe(lookSource)}\n</script>`)
  .replace(scriptTags, () => [
    `<script>window.ROTMG_BUNDLE=${jsonForScript({ built, changes, sources: bundleSources,
      assets: skins ? servedAssets : assets, itemArt: skins ? null : itemArt,
      whatsNew: skins ? servedNews : keptNews,
      ...(skins ? { sizes: servedSizes, beside: { 'assets/ring/realm-tools.png': servedName,
        'assets/atlas/index.html': addressOf('web/assets/atlas/index.html', 'assets/atlas/index.html') } } : {}),
      theorySheet: skins ? '' : theorySheet, indexSheet: skins ? servedSheet : indexSheet,
      statusSheet: bundleSources.statusText ? statusSheet : '',
      homeSnake: bundleSources.indexText ? homeSnakeImage : '',
      winter: winterBundle,
      ...(bundleSources.indexText ? { cardFiles, cardImages, petImages } : {}) })};</script>`,
    `<script>\n${safe(skins ? servedLocales : localesSource)}\n</script>`,
    `<script>\n${safe(i18nSource)}\n</script>`,
    `<script>\n${safe(outlineSource)}\n</script>`,
    `<script>\n${safe(spriteAnimationSource)}\n</script>`,
    `<script>\n${safe(engineSource)}\n</script>`,
    `<script>\n${safe(itemsSource)}\n</script>`,
    `<script>\n${safe(fameSource)}\n</script>`,
    `<script>\n${safe(famePageSource)}\n</script>`,
    `<script>\n${safe(whatsNewSource)}\n</script>`,
    `<script>\n${safe(progressionSource)}\n</script>`,
    lazyOrInline('theory-engine.js', theoryEngineSource, skins),
    lazyOrInline('theorycraft.js', theorySource, skins),
    lazyOrInline('index-search.js', indexSearchSource, skins),
    lazyOrInline('index-filter.js', indexFilterSource, skins),
    lazyOrInline('index-grouping.js', indexGroupingSource, skins),
    lazyOrInline('index-families.js', indexFamiliesSource, skins),
    lazyOrInline('index-page.js', indexSource, skins),
    lazyOrInline('index-browse.js', browseSource, skins),
    lazyOrInline('pet-fame-engine.js', petEngineSource, skins),
    lazyOrInline('pet-fame-data.js', petDataSource, skins),
    lazyOrInline('pet-fame.js', petPageSource, skins),
    `<script>\n${safe(rosterSource)}\n</script>`,
    `<script>\n${safe(charactersPageSource)}\n</script>`,
    `<script>\n${safe(routerSource)}\n</script>`,
    `<script>\n${safe(appDataSource)}\n</script>`,
    `<script>\n${safe(appSource)}\n</script>`,
    `<script>\n${safe(homeSnakeSource)}\n</script>`
  ].join('\n'))
  .replace('</head>', () => `  <meta name="generator" content="rotmg-enchant-calculator standalone build ${built}">\n</head>`);

page = leaner(dress(served));
const kept = dress(sources, { skins: false });

// Refuse before writing, so a failed build never leaves a broken artifact
// behind for someone to pick up and ship.
if (missing.length) {
  console.error(`\nBuild failed: ${missing.length} sprite(s) the interface can request are not in the bundle:`);
  for (const key of missing) console.error(`  - ${key}`);
  console.error('\nNothing was written.\n');
  process.exit(1);
}

fs.mkdirSync(pagesDir, { recursive: true });
fs.writeFileSync(outFile, page, 'utf8');
fs.writeFileSync(path.join(pagesDir, 'Realm-Tools.html'), kept, 'utf8');
require('./build-training').buildTraining(root, pagesDir);
// Without this GitHub Pages runs Jekyll over the folder, which ignores files
// and folders starting with an underscore and rewrites some content.
fs.writeFileSync(path.join(pagesDir, '.nojekyll'), '');

/*
 * Where an old link lands.
 *
 * This folder is published as the root of the site, so docs/index.html *is*
 * the front page and there is no docs/ below it. It was not always so: while
 * Pages was building the branch instead, the root was the whole repository and
 * the signpost there forwarded every arrival to /docs/. Nobody ever landed on
 * the address that works - the one that went into browser histories, into
 * bookmarks and into search results was the one with /docs/ in it, and every
 * one of those now returns a page saying File not found.
 *
 * GitHub Pages hands any missing path to 404.html, so that is where the old
 * shape gets undone: a /docs/ segment in the path is exactly one level of
 * nesting that no longer exists, and taking it out maps every old address onto
 * its own new one - /rotmg-tools/docs/ to /rotmg-tools/, and anything deeper
 * along with it. The query and the hash travel too, so a link that pointed at
 * one of the tools still opens that tool.
 *
 * Anything else is a genuine miss and is told so, with a way home rather than
 * a dead end. The rewrite is only followed when it actually changes the
 * address, which is what keeps a page that cannot be found from asking for
 * itself for ever.
 */
fs.writeFileSync(path.join(pagesDir, '404.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Realm Tools</title>
<meta name="robots" content="noindex">
<style>
  html { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: .75rem;
         text-align: center; background: #0d0c13; color: #d8d3e6; padding: 24px;
         font: 16px/1.6 system-ui, -apple-system, Segoe UI, sans-serif; }
  a { color: #ca7aff; }
  small { color: #8a83a0; }
</style>
<p id="said">Looking for that page…</p>
<p><a id="home" href="/">Realm Tools</a></p>
<script>
(function () {
  var here = location.pathname;
  /*
   * The site root: a project page hangs off the first segment of the path, a
   * user page and a folder opened locally do not.
   */
  var parts = here.split('/').filter(Boolean);
  var root = (/\\.github\\.io$/.test(location.hostname) && parts.length) ? '/' + parts[0] + '/' : '/';
  document.getElementById('home').href = root;

  /*
   * The one level of nesting that stopped existing - undone once, and once
   * only.
   *
   * Once only because the thing this is rescuing people from is a forwarding
   * page, and a forwarding page can sit in a browser cache long after it has
   * been deleted from the site. If a stale copy of that page is still sending
   * somebody to /docs/ while this one sends them back, the two of them will
   * throw the reader between them for ever. One mark in the session settles
   * it: the first miss is mended, and a second one in the same tab is told
   * plainly what is happening instead of bouncing again.
   */
  var mended = here.replace(/\\/docs(\\/|$)/, '/');
  var tried = false;
  try { tried = sessionStorage.getItem('mended') === '1'; } catch (e) { /* private mode */ }
  if (mended !== here && !tried && mended.slice(0, 2) !== '//') {
    try { sessionStorage.setItem('mended', '1'); } catch (e) { /* no matter */ }
    location.replace(mended + location.search + location.hash);
    return;
  }
  if (mended !== here) {
    document.getElementById('said').innerHTML =
      'Your browser is holding on to an old copy of this address.<br>' +
      '<small>Reload with Ctrl+Shift+R (Cmd+Shift+R on a Mac), or open the link below.</small>';
    document.getElementById('home').href = mended;
    return;
  }
  document.getElementById('said').innerHTML =
    'That page is not here.<br><small>' +
    here.replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }) +
    '</small>';
})();
</script>
`, 'utf8');

/* ---------------------------------------------------------------- *
 * 5. Report                                                         *
 * ---------------------------------------------------------------- */

const kb = bytes => `${(bytes / 1024).toFixed(0)} KB`;
console.log(`\nStandalone build -> ${path.relative(root, pagesDir)}/\n`);
for (const [folder, added] of Object.entries(counts)) console.log(`  ${String(added).padStart(3)} sprites  ${folder}`);
console.log(`\n  ${dataset.enchants.length} enchantments - ${dataset.artifacts.length} artifacts - ${dataset.awakenings.size} awakenable items`);
console.log(`  sprites ${kb(assetBytes)} raw -> ${kb(JSON.stringify(assets).length)} inlined`);
  console.log(`  items   ${Object.keys((itemArt && itemArt.art) || {}).length} pictures on the index sheet, ${kb(JSON.stringify(itemArt || {}).length)} of rectangles`);
console.log(`  realm   ${Object.keys(realmMonsterSprites).length} client sprites + ${Object.keys(realmCatalogSprites).length} imported sprites + ${Object.keys(realmMonsterAnimations).length} animated loops inlined`);
console.log(`  total   ${kb(fs.statSync(outFile).size)}`);
console.log(`  every sprite the interface can request is embedded, or one of ${beside.length} pictures beside the page.`);
const carried = carryAcross(path.join(web, 'assets', 'atlas'), path.join(pagesDir, 'assets', 'atlas'),
  (here, entry) => entry.isFile() && /^z\d+$/.test(path.basename(path.dirname(here)))
    && entry.name.endsWith('.png') && fs.existsSync(here.replace(/\.png$/, '.webp')));
/*
 * And the index, which the served page fetches rather than carries. It is the
 * one thing on the site that lives beside the page instead of inside it.
 */
carryAcross(path.join(web, 'assets', 'index'), path.join(pagesDir, 'assets', 'index'));
carryAcross(path.join(web, 'assets', 'home'), path.join(pagesDir, 'assets', 'home'));
// What's New, which the served page reads when it is opened: its index, its pictures and the updates before it.
carryAcross(path.join(web, 'assets', 'whats-new'), path.join(pagesDir, 'assets', 'whats-new'));
// And each picture the served page asks for by an address of its own (addressOf).
for (const [from, to] of beside) {
  fs.mkdirSync(path.dirname(path.join(pagesDir, to)), { recursive: true });
  fs.copyFileSync(path.join(root, from), path.join(pagesDir, to));
}

/*
 * carryAcross copied the development Index. Replace it with the public
 * projection before anything can be uploaded by Pages.
 */
fs.writeFileSync(
  path.join(pagesDir, 'assets', 'index', 'index.json'),
  servedIndexText + '\n'
);

/*
 * Skin Viewer stays modular on the served site. Copy both its runtime modules
 * and the generated client data/textures beside the generated Pages document.
 */
fs.copyFileSync(path.join(web, 'skin-viewer-data.js'), path.join(pagesDir, 'skin-viewer-data.js'));
fs.copyFileSync(path.join(web, 'skin-viewer-animation.js'), path.join(pagesDir, 'skin-viewer-animation.js'));
carryAcross(path.join(web, 'skins'), path.join(pagesDir, 'skins'));
carryAcross(path.join(web, 'assets', 'skins'), path.join(pagesDir, 'assets', 'skins'));
fs.copyFileSync(path.join(web, 'locales.js'), path.join(pagesDir, 'locales.js'));
// The lazy page scripts the served page loads on demand (LAZY_SCRIPTS), in the
// same normalised bytes their data-version digest was computed from.
for (const [name, source] of LAZY_SCRIPTS) fs.writeFileSync(path.join(pagesDir, name), source, 'utf8');
fs.copyFileSync(path.join(web, 'i18n.js'), path.join(pagesDir, 'i18n.js'));
carryAcross(path.join(web, 'assets', 'realm-biomes'), path.join(pagesDir, 'assets', 'realm-biomes'));
// The pet and food pictures the Pet Fame Calculator draws with.
carryAcross(path.join(web, 'assets', 'pets'), path.join(pagesDir, 'assets', 'pets'));
// The creatures' walking loops, which an Index card fetches by their index.json.
carryAcross(path.join(web, 'assets', 'realm-monster-animations'), path.join(pagesDir, 'assets', 'realm-monster-animations'));
// The stone the boxes are laid on by default: five small pictures, one per shape of box.
carryAcross(path.join(web, 'assets', 'ui'), path.join(pagesDir, 'assets', 'ui'));
// The interfaces up for the vote (proposals/looks), and the ground tiles they draw their scenes with.
{
  const looksDir = path.join(root, 'proposals', 'looks'), there = path.join(pagesDir, 'looks'), tiles = path.join(pagesDir, 'assets', 'realm-tiles');
  if (voting) {
    // Not the bench's notes, nor a proposal that is not up for the vote.
    const stays = name => { const look = /^([a-z]+)-([a-c])\.(css|js|webp)$/.exec(name); return name.endsWith('.json') || Boolean(look && !(poll.modules[look[1]] || {})[look[2]]); };
    carryAcross(looksDir, there, (here, entry) => entry.isFile() && stays(entry.name));
    // The page that tries them runs the ballot's own file, under the site's own policy.
    fs.writeFileSync(path.join(there, 'try.html'), fs.readFileSync(path.join(looksDir, 'try.html'), 'utf8').replace('<meta charset="utf-8">', whole => `${whole}\n  ${cspTag}`));
    fs.writeFileSync(path.join(pagesDir, 'look-vote.js'), voteSource);
    const said = fs.readdirSync(there).filter(name => /\.(css|js)$/.test(name)).map(name => fs.readFileSync(path.join(there, name), 'utf8')).join('\n');
    carryAcross(realmTileDir, tiles, (here, entry) => !said.includes(path.basename(entry.name, '.png')));
  } else {
    fs.rmSync(there, { recursive: true, force: true });
    fs.rmSync(tiles, { recursive: true, force: true });
    fs.rmSync(path.join(pagesDir, 'look-vote.js'), { force: true });
  }
}
fs.mkdirSync(path.join(pagesDir, 'assets', 'theory'), { recursive: true });
fs.writeFileSync(path.join(pagesDir, 'assets', 'theory', 'progression.json'), sources.realmLootText + '\n');
fs.writeFileSync(path.join(pagesDir, 'assets', 'theory', 'access.json'), sources.theoryAccessText);

/*
 * The Atlas normally receives this through its parent bundle. Keep the same
 * compact Realm data at its standalone HTTP fallback too, so the served Atlas
 * does not depend on parent timing or an old cached host page.
 */
fs.writeFileSync(path.join(pagesDir, 'realmeye-data.json'), sources.realmLootText + '\n');

fs.copyFileSync(path.join(root, 'data', 'TheoryCraft', 'theorycraft.json'),
  path.join(pagesDir, 'assets', 'theory', 'theorycraft.json'));
// The bench's sheet and the front page's name, beside the served page that no
// longer carries them inside (see keptNews above). One file each, copied by
// name: the rest of web/assets/theory is the development catalogue.
if (theorySheet) {
  fs.copyFileSync(path.join(web, 'assets', 'theory', 'sheet.png'), path.join(pagesDir, 'assets', 'theory', 'sheet.png'));
}
fs.mkdirSync(path.join(pagesDir, 'assets', 'ring'), { recursive: true });
for (const file of Object.keys(ringArt)) {
  fs.copyFileSync(path.join(ringDir, file), path.join(pagesDir, 'assets', 'ring', file));
}
if (fs.existsSync(shareCard)) {
  fs.mkdirSync(path.join(pagesDir, 'assets', 'share'), { recursive: true });
  fs.copyFileSync(shareCard, path.join(pagesDir, 'assets', 'share', 'card.png'));
}
/*
 * Reported whether or not anything moved: the point is what the page will
 * find beside it, not what this run happened to copy.
 */
{
  const beside = path.join(pagesDir, 'assets', 'index', 'index.json');
  if (fs.existsSync(beside)) {
    console.log('  index   ' + kb(fs.statSync(beside).size)
      + ' beside the page, fetched only when that page is opened');
  }
  const join = path.join(pagesDir, 'assets', 'index', 'wiki.json');
  if (fs.existsSync(join)) {
    console.log('  wiki    ' + kb(fs.statSync(join).size) + ' of community links beside it');
  }
}
if (carried.copied || carried.dropped) {
  console.log(`  atlas   ${carried.copied} files copied to docs/assets/atlas`
    + (carried.dropped ? `, ${carried.dropped} no longer there removed` : ''));
}
console.log('  served as index.html, downloadable as Realm-Tools.html\n');
