'use strict';
/*
 * Behavioral checks for the unified Dropped by table, drop location classifier,
 * wiki dropper filtering, and the second IIFE (.pc) card layout integration.
 *
 *   node tests/fiches-dropped-by.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.resolve(root, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };

function decodeHtml(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

// Minimal DOMParser stub for buildDroppedByTable's flat chip rows (<button|a|span|em>).
class MiniDOMParser {
  parseFromString(html) {
    const inner = String(html || '').replace(/^<div>/, '').replace(/<\/div>$/, '');
    const children = [];
    const re = /<(button|a|span|em)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = re.exec(inner))) {
      const tag = m[1].toUpperCase();
      const attrs = m[2] || '';
      const body = m[3] || '';
      const clsMatch = /\bclass="([^"]*)"/.exec(attrs);
      const classes = (clsMatch ? clsMatch[1] : '').split(/\s+/).filter(Boolean);
      const openMatch = /\bdata-open="([^"]*)"/.exec(attrs);
      const hrefMatch = /\bhref="([^"]*)"/.exec(attrs);
      const artMatch = /<span\b[^>]*class="[^"]*\bix-art\b[^"]*"[^>]*><\/span>|<img\b[^>]*>/i.exec(body);
      const text = decodeHtml(body.replace(/<[^>]+>/g, ''));
      children.push({
        tagName: tag,
        dataset: openMatch ? { open: decodeHtml(openMatch[1]) } : {},
        textContent: text,
        getAttribute: name => name === 'href' && hrefMatch ? decodeHtml(hrefMatch[1]) : null,
        matches: sel => sel.split(',').some(part => {
          const want = part.trim();
          return want.startsWith('.') ? classes.includes(want.slice(1)) : tag === want.toUpperCase();
        }),
        querySelector: sel => (/\bix-art\b|\bimg\b/.test(sel) && artMatch) ? { outerHTML: artMatch[0] } : null
      });
    }
    return { body: { firstChild: { children } } };
  }
}

async function loadIndexPage() {
  const pageMarker = 'return { start, show, open, card, door, close, data, __test: { createOpenController } };';
  const page = read('web/index-page.js');
  assert(page.includes(pageMarker), 'Index data-loader export marker moved');
  const en = JSON.parse(read('web/locales/en/common.json'));
  const i18n = { t: key => en[key] || key };
  const outline = { filter: z => 'url(#rt-ink-' + Math.max(1, Math.round(z)) + ')' };
  const ctx = {
    window: { RealmI18n: i18n, RealmOutline: outline },
    RealmI18n: i18n, RealmOutline: outline,
    document: { dispatchEvent() {} },
    CustomEvent: class { constructor(type) { this.type = type; } },
    setTimeout: () => 0, clearTimeout() {},
    module: { exports: {} },
    fetch: async file => {
      const resolved = path.resolve(root, 'web', file);
      const ok = fs.existsSync(resolved);
      return { ok, text: async () => read(resolved), json: async () => JSON.parse(read(resolved)) };
    }
  };
  vm.runInNewContext(page.replace(pageMarker, `return {
    async prepare() {
      await load(); await loadStatuses(); await loadEvents();
      await loadRealmEyeArchive(); await loadWiki(); await loadDungeonDifficulties();
      return {
        all, sheet: all.sheet, slots: all.slots, difficulty: dungeonDifficultyOf,
        archive: () => realmeyeArchive,
        drawCommunity
      };
    }
  };`), ctx, { filename: 'web/index-page.js' });
  return ctx.module.exports.prepare();
}

async function loadFiches(indexData) {
  const source = read('web/fiches-c.js');
  const tail = '})();';
  assert(source.trimEnd().endsWith(tail), 'fiches-c.js closure tail moved');
  const instrumented = source
    .replace('\n' + tail, '\nwindow.__fiches = { getDropLocator, buildDroppedByTable, tierGroupedHtml };\n' + tail)
    .trimEnd().slice(0, -tail.length)
    + '\nwindow.__layout = { inkOf, art, rowsOf, rowIds, sourceSection, setData(d) { D = d; } };\n' + tail;
  const element = () => ({
    style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild() {}, setAttribute() {}, addEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ width: 0, height: 0 })
  });
  const observer = class { observe() {} unobserve() {} disconnect() {} };
  const enrichmentText = read('web/assets/index/realmeye-enrichment.json');
  const forgeText = read('web/assets/index/client-forge.json');
  const indexJson = JSON.parse(read('data/Index/index.json'));
  const page = {
    DOMParser: MiniDOMParser,
    document: {
      createElement: element, head: { appendChild() {} }, body: element(), documentElement: element(),
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, createTextNode: () => ({}), fonts: { ready: Promise.resolve() }
    },
    window: {
      ROTMG_BUNDLE: { sources: { realmeyeEnrichmentText: enrichmentText, clientForgeText: forgeText } },
      ROTMG_SHARED_DATA: { index: indexJson },
      RealmOutline: { filter: z => 'url(#rt-ink-' + Math.max(1, Math.round(z)) + ')' },
      RealmIndex: { data: () => indexData },
      addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
      devicePixelRatio: 1, innerWidth: 1280, innerHeight: 800
    },
    RealmIndex: { data: () => indexData },
    RealmOutline: { filter: z => 'url(#rt-ink-' + Math.max(1, Math.round(z)) + ')' },
    fetch: () => Promise.reject(new TypeError('offline')),
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    MutationObserver: observer, ResizeObserver: observer, IntersectionObserver: observer,
    JSON, console, Math, Object, Map, Set, WeakMap, WeakSet, Promise, RegExp, String, Number, Array, Date, Boolean, Error, TypeError
  };
  page.window.document = page.document;
  page.globalThis = page.window;
  vm.runInNewContext(read('web/fiches-data.js'), page, { filename: 'web/fiches-data.js' });
  vm.runInNewContext(instrumented, page, { filename: 'web/fiches-c.js' });
  page.window.RealmCardExtras.warm();
  await flush();
  page.window.__layout.setData(indexData);
  return { fiches: page.window.__fiches, layout: page.window.__layout };
}

(async () => {
  const indexData = await loadIndexPage();
  const { fiches, layout } = await loadFiches(indexData);
  const byId = id => indexData.all.get(id);
  const locator = fiches.getDropLocator();

  // 1. Second IIFE inkOf and art() work cleanly without ReferenceError.
  assert.equal(layout.inkOf(3), 'filter:url(#rt-ink-3);', 'second IIFE inkOf formats outline filter');
  const sword = byId('item:Sword of Acclaim');
  assert(sword, 'Sword of Acclaim must exist');
  const heroArt = layout.art(sword, 96);
  assert(heroArt.includes('class="pc-art ') && heroArt.includes('filter:url(#rt-ink-'), 'second IIFE art() renders outlined sprite');

  // 2. Real-data location classification: Beacon Guardian, Alien Reactor Encounter, Oryx 1/2/3.
  const colonel = byId('enemy:Legion Colonel');
  const colLoc = plain(locator.classify(colonel, colonel.name));
  assert.equal(colLoc.group, 'beacon', 'Legion Colonel is classified as a Beacon Guardian');
  assert.equal(colLoc.groupTitle, 'Realm · Beacon Guardians');
  assert.equal(colLoc.locText, 'Veteran Beacon Guardian');
  assert(colLoc.biomePlaces && colLoc.biomePlaces.length > 0, 'Beacon Guardian lists its home biome(s)');

  const reactor = byId('enemy:Alien Reactor (Veteran)');
  assert(reactor, 'Alien Reactor (Veteran) should be merged from RealmEye archive');
  const reactorLoc = plain(locator.classify(reactor, reactor.name));
  assert.equal(reactorLoc.group, 'encounter', 'Alien Reactor (Veteran) is classified as an Encounter');
  assert.equal(reactorLoc.locText, 'Veteran Encounter');
  assert.equal(reactorLoc.biomeText, 'All Veteran Biomes');

  const o1 = byId('enemy:Oryx the Mad God#Oryx the Mad God 1');
  const o2 = byId('enemy:Oryx the Mad God');
  const o3 = byId('enemy:Oryx the Mad God#Oryx the Mad God 3');
  const o1Loc = plain(locator.classify(o1, o1.said || o1.name));
  const o2Loc = plain(locator.classify(o2, o2.said || o2.name));
  const o3Loc = plain(locator.classify(o3, o3.said || o3.name));
  assert.equal(o1Loc.locText, "Oryx's Chamber", 'Oryx 1 maps to Oryx\'s Chamber');
  assert.equal(o1Loc.diff, 4.5, 'Oryx\'s Chamber has difficulty 4.5');
  assert.equal(o2Loc.locText, 'Wine Cellar', 'Oryx 2 maps to Wine Cellar');
  assert.equal(o2Loc.diff, 6, 'Wine Cellar has difficulty 6');
  assert.equal(o3Loc.locText, "Oryx's Sanctuary", 'Oryx 3 maps to Oryx\'s Sanctuary');
  assert.equal(o3Loc.diff, 9.5, 'Oryx\'s Sanctuary has difficulty 9.5');

  const hero = byId('enemy:Lantern Holder');
  const heroLoc = plain(locator.classify(hero, hero.name));
  assert.equal(heroLoc.group, 'hero', 'Lantern Holder is classified as a Hero of Oryx');

  const crystal = byId('enemy:Crystal Prisoner#New Crystal Prisoner');
  const crystalLoc = plain(locator.classify(crystal, crystal.name));
  assert.equal(crystalLoc.group, 'hero', 'Crystal Prisoner is classified as a Hero of Oryx');

  assert(colLoc.order < heroLoc.order && heroLoc.order < reactorLoc.order && reactorLoc.order < o1Loc.order
    && o1Loc.order === o2Loc.order && o2Loc.order === o3Loc.order
    && o1Loc.subOrder < o2Loc.subOrder && o2Loc.subOrder < o3Loc.subOrder,
    'Sort order progresses Beacon Guardian < Hero < Encounter < Dungeon by difficulty');

  // 3. Index wikiRows filtering & Oryx 1/2/3 disambiguation on real items.
  const acclaimHtml = indexData.drawCommunity(sword);
  assert(acclaimHtml.includes('Tier drop locations'), 'Sword of Acclaim includes Tier drop locations');
  assert(!/Loot Containers|Dungeon Modifiers|List:/i.test(acclaimHtml), 'Bogus wiki backlinks are filtered out');

  const luteHtml = indexData.drawCommunity(byId('item:Battle Lute'));
  assert(luteHtml.includes('Tier drop locations'), 'Battle Lute includes Tier drop locations');
  assert(luteHtml.includes('data-open="enemy:Oryx the Mad God#Oryx the Mad God 1"'), 'Battle Lute resolves Oryx the Mad God wiki page to Oryx 1');

  const concertinaHtml = indexData.drawCommunity(byId('item:Wavecrest Concertina'));
  assert(concertinaHtml.includes('data-open="enemy:Oryx the Mad God"'), 'Wavecrest Concertina keeps Oryx 2 as dropper');
  assert(!concertinaHtml.includes('data-open="enemy:Oryx the Mad God#Oryx the Mad God 1"'), 'Wavecrest Concertina does not attribute Oryx 1');

  const divinityHtml = indexData.drawCommunity(byId('item:Divinity'));
  assert(divinityHtml.includes('data-open="enemy:Oryx the Mad God#Oryx the Mad God 3"'), 'Divinity keeps Oryx 3 as dropper');

  const snowman = byId("item:Snowman's Sheath");
  assert(snowman, "Snowman's Sheath must exist");
  assert(fiches.tierGroupedHtml(snowman).includes('data-open="enemy:'), "Snowman's Sheath synthesizes droppers from tier_grouped_drops");

  // 4. buildDroppedByTable sorting, grouping, direct-vs-tiered dedup, icons, aria-hidden monogram, and expand toggle.
  const directHtml = [
    '<button type="button" class="ix-jump" data-open="enemy:Oryx the Mad God#Oryx the Mad God 3">Oryx the Mad God (3)</button>',
    '<button type="button" class="ix-jump" data-open="enemy:Legion Colonel">Legion Colonel</button>',
    '<span class="ix-data-chip">Mystery Unlisted Dropper</span>'
  ].join('');
  const tierHtml = [
    '<button type="button" class="ix-jump" data-open="enemy:Legion Colonel">Legion Colonel</button>',
    '<button type="button" class="ix-jump" data-open="enemy:Lantern Holder">Lantern Holder</button>',
    '<button type="button" class="ix-jump" data-open="enemy:Oryx the Mad God#Oryx the Mad God 1">Oryx the Mad God</button>'
  ].join('');
  const tableHtml = fiches.buildDroppedByTable('Dropped by', directHtml, 2, { tierHtml });
  assert(tableHtml, 'buildDroppedByTable renders HTML');
  assert(tableHtml.includes('data-drop-toggle'), 'Expand/collapse toggle renders when rows exceed previewMax');
  assert(tableHtml.includes('fc2-drop-extra'), 'Extra rows beyond previewMax carry fc2-drop-extra');
  assert(tableHtml.includes('alt="Difficulty"') && tableHtml.includes('4.5 / 10') && tableHtml.includes('9.5 / 10'),
    'Dungeons render gravestone Difficulty icon and N / 10 badge');
  assert(tableHtml.includes('alt="Tiered drop - may drop other item types of the same tier"'),
    'Tier-only droppers render the wooden ladder icon with descriptive alt text');
  assert(tableHtml.includes('<span class="fc2-mono" aria-hidden="true"'),
    'Monogram fallback marks decorative initials aria-hidden="true"');
  // Direct dropper dedup: Legion Colonel appears once without a ladder icon, while Lantern Holder gets the ladder.
  const colonelMatches = tableHtml.match(/<span class="fc2-drop-name">Legion Colonel<\/span>/g) || [];
  assert.equal(colonelMatches.length, 1, 'Duplicate direct + tiered dropper is deduplicated');
  const colRow = /<tr class="fc2-drop-row[^"]*">[\s\S]*?Legion Colonel[\s\S]*?<\/tr>/.exec(tableHtml)[0];
  const heroRow = /<tr class="fc2-drop-row[^"]*">[\s\S]*?Lantern Holder[\s\S]*?<\/tr>/.exec(tableHtml)[0];
  assert(!colRow.includes('fc2-tier-ico'), 'Direct dropper does not get tiered ladder icon');
  assert(heroRow.includes('fc2-tier-ico'), 'Tier-only dropper gets tiered ladder icon');
  assert(tableHtml.indexOf('Legion Colonel') < tableHtml.indexOf('Lantern Holder')
    && tableHtml.indexOf('Lantern Holder') < tableHtml.indexOf("Oryx's Chamber")
    && tableHtml.indexOf("Oryx's Chamber") < tableHtml.indexOf("Oryx's Sanctuary"),
    'Table rows are sorted by category and dungeon difficulty');

  // 5. Second IIFE rowsOf / rowIds only reads .fc2-drop-who inside .is-droptable (never Location column links).
  const mockWho = { dataset: { open: 'enemy:Medusa' } };
  const mockBiome = { dataset: { open: 'place:Dead Church' } };
  const mockDungeon = { dataset: { open: 'portal:Abyss of Demons' } };
  const dropTableRow = {
    classList: { contains: c => c === 'is-droptable' },
    querySelector: sel => sel === 'i' ? { textContent: 'Dropped by' } : null,
    querySelectorAll: sel => sel === '.fc2-drop-who[data-open]' ? [mockWho]
      : sel === '[data-open]' ? [mockWho, mockBiome, mockDungeon] : []
  };
  const mockRoot = { querySelectorAll: sel => sel === '.ix-link-row' ? [dropTableRow] : [] };
  assert.deepEqual(plain(layout.rowIds(mockRoot, /Dropped by/i)), ['enemy:Medusa'],
    'rowIds ignores biome and dungeon links inside .is-droptable rows');
  assert.deepEqual(plain(layout.rowsOf(mockRoot)[0].ids), ['enemy:Medusa'],
    'rowsOf ignores biome and dungeon links inside .is-droptable rows');

  console.log('Dropped by table & .pc card integration: all behavioral checks passed.');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
