'use strict';

/*
 * What's New: the data the page reads and the page it draws from it.
 *
 * The update says what came, changed and left; the seasonal modes - the
 * Crucible's every season and the Blood Ritual's - travel beside it in the same
 * file, written from data/Updates. The page must draw from that file alone when
 * the Index cannot be read (the kept copy), and must say nothing about a Blood
 * Ritual a season did not have.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = JSON.parse(read('web/assets/whats-new/index.json'));

/* ---- the data ---- */
assert(Array.isArray(index.crucible) && index.crucible.length > 1, 'the update carries the Crucible\'s seasons');
assert.deepStrictEqual(
  JSON.parse(read('data/Updates/crucible.json')).seasons, index.crucible,
  'the Crucible\'s seasons in the page are the ones in data/Updates'
);
{
  const { built, tool, from, ...kept } = JSON.parse(read('data/Updates/ritual.json'));
  assert(built && tool && from, 'the ritual file carries its provenance');
  assert.deepStrictEqual(kept, index.ritual, 'the Blood Ritual in the page is the one in data/Updates');
}

for (const [i, season] of index.crucible.entries()) {
  const at = 'Crucible period ' + i;
  assert(Number.isInteger(season.season), at + ' has a season');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(season.from) && /^\d{4}-\d{2}-\d{2}$/.test(season.to), at + ' has dates');
  assert(season.from < season.to, at + ' runs forwards');
  assert(Array.isArray(season.stats) && Array.isArray(season.rules) && season.bonuses, at + ' has stats, rules and bonuses');
  for (const stat of season.stats) {
    assert(['HP', 'MP', 'ATT', 'DEF', 'SPD', 'DEX', 'VIT', 'WIS'].includes(stat.stat), at + ' names a stat: ' + stat.stat);
    assert(Number.isFinite(stat.value), at + ' gives ' + stat.stat + ' a value');
  }
  if (i > 0) {
    const later = index.crucible[i - 1];
    assert(season.from <= later.from, at + ' is older than the one before it in the list');
  }
}
const told = index.crucible.findIndex(c => c.from === index.notes.date);
assert(told >= 0, 'the update the account tells is a Crucible period, so its full record attaches to it');
assert(index.crucible.slice(0, told).every(c => c.from > index.notes.date),
  'a Crucible period newer than the account is one whose client has not been read yet');

assert.strictEqual(index.ritual.name, 'Blood Ritual');
assert(Array.isArray(index.ritual.gear) && Array.isArray(index.ritual.seasons), 'the ritual lists its gear and its seasons');
for (const season of index.ritual.seasons) {
  assert(index.crucible.some(c => c.season === season.season && (c.part || null) === (season.part || null)),
    'a ritual season is one the Crucible knows: ' + season.season);
}

/* ---- cumulative set bonuses, using the page's own renderer ---- */
{
  const vm = require('vm');
  const source = read('web/whats-new.js');
  const marker = '  return { init };';
  assert.strictEqual(source.split(marker).length, 2, 'the renderer test has one export marker');
  const exported = { exports: {} };
  vm.runInNewContext(source.replace(marker,
    '  return { setBlock, setIndex(value) { ix = value; } };'),
  { module: exported, window: { addEventListener() {} }, document: {}, console });
  const news = exported.exports;
  function render(steps, bonusOnly = true) {
    news.setIndex({ all: new Map([['set:Test', { name: 'Test', steps, pieces: ['Piece'] }]]) });
    return news.setBlock('Test', bonusOnly);
  }
  const cells = row => [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m => m[1]);
  const rows = html => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].slice(1).map(m => cells(m[1]));
  const positive = render({ 2: { MAXHP: 10, ATT: 2 }, 3: { MAXMP: 5, ATT: 3 }, 4: { MAXHP: 20, DEF: 0 } });
  assert.deepStrictEqual(rows(positive), [
    ['2 pieces', '+10', '', '+2', ''],
    ['3 pieces', '', '+5', '+3', ''],
    ['Full set', '+20', '', '', ''],
    ['Total set bonus', '+30', '+5', '+5', '']
  ], 'HP/MP keys, partial sums and zero cells preserve every ordinary row');
  assert.strictEqual((positive.match(/class="is-total"/g) || []).length, 1);
  assert(positive.indexOf('class="is-total"') > positive.indexOf('Full set'), 'the total is last');
  const negative = render({ 2: { ATT: -2 }, 3: { ATT: -3, DEF: -1 }, 4: { DEF: -4 } }, false);
  assert.deepStrictEqual(rows(negative), [
    ['Two worn', '\u22122', ''], ['Three worn', '\u22123', '\u22121'], ['Four worn', '', '\u22124'], ['In all', '\u22125', '\u22125']
  ]);
  assert(negative.includes('is-price') && negative.includes('Each line adds to the one above it.'));
  assert(!negative.includes('st-things'), 'a price still omits the pieces');
  for (const steps of [{}, { 4: { MAXHP: 10 } }, { 2: { ATT: -2 } }]) {
    assert(!render(steps).includes('is-total'), 'zero or one step has no total');
  }
  assert.deepStrictEqual(rows(render({ 2: { ATT: 2, DEF: null }, 3: { ATT: -2, DEF: 0 } })), [
    ['2 pieces', '+2', ''], ['3 pieces', '\u22122', ''], ['Total set bonus', '', '']
  ], 'cancellation, zero and null values stay blank, as in ordinary cells');
  assert(render({ 2: { ATT: 1 }, 4: { ATT: 2 } }, false).includes('Piece'), 'ordinary pieces remain visible');
  assert(!positive.includes('st-things'), 'bonusOnly still omits the pieces');
  const css = read('web/style.css').replace(/\r\n/g, '\n');
  assert(css.includes('.st-bonus tr.is-total td { border-top: 1px solid rgb(var(--s-lo) / .5); font-weight: 650; padding-top: 6px; }\n'
    + '.st-bonus tr.is-total td:first-child { color: var(--text); }'), 'the total has the requested separator and emphasis');
}

/* ---- the words of a rework, and what a name finds in the Index ---- */
{
  const source = read('web/whats-new.js').replace(/\r\n/g, '\n'), marker = '  return { init };';
  const exported = { exports: {} };
  require('vm').runInNewContext(source.replace(marker, '  return { diff, indexLookups, wallPlan, toneOf, blurbOf, sourceOf, dated, crucibleBlock, setWakes(map) { wakes = map; } };'),
    { module: exported, window: { addEventListener() {} }, document: {}, console });
  const news = exported.exports;
  const diff = (moved, facts) => JSON.parse(JSON.stringify(news.diff({ id: 'Test', facts: facts || {}, moved })));

  assert.deepStrictEqual(diff([
    { fact: 'rate of fire', was: 1.3, now: 0.4 }, { fact: 'damage', was: '450-550', now: '90-120' }, { fact: 'on equip MAXHP', was: 120, now: null },
    { fact: 'pierces', was: true, now: null }, { fact: 'soulbound', was: null, now: true }, { fact: 'arc gap', was: null, now: 0 }, { fact: 'power', was: 147, now: null }
  ]), [
    ['Rate of fire', '130%', '40%'], ['Damage', '450–550', '90–120'], ['HP', '+120', '0'],
    ['No longer pierces', null, ''], ['Soulbound', null, ''], ['Power', '147', '—']
  ], 'a rate is a percentage, a stat goes to 0, a yes or no is said in words, and nothing to 0 is not a change');
  assert.deepStrictEqual(diff([{ fact: 'labels', was: 'ORG_KOGBOLD,POWERTIER_B,TRADEABLE,UT', now: 'JOTUNNDROP,POWERTIER_S,STATMOD,UT' }]), [
    ['Power tier', 'B', 'S'], ['Origin', 'Kogbold', '—'], ['Now', null, 'Jotunn drop'], ['No longer', null, 'Tradeable']
  ], 'a label is told in words, and one no player sees is not told');
  assert.deepStrictEqual(diff([{ fact: 'labels', was: 'UT,ORB', now: 'ORB,UT' }]), [], 'the same labels in another order are no change');
  assert.deepStrictEqual(diff([{ fact: 'labels', was: 'KATANA,UT', now: 'JOTUNNDROP,UT,WAND' }]), [['Now', null, 'Jotunn drop']], 'the kind of weapon is what its slot says');
  news.setWakes(new Map([['FUNGALBREASTPLATE', ['Endemic Adaptation']]]));
  assert.deepStrictEqual(diff([{ fact: 'labels', was: 'UT', now: 'UT,FUNGALBREASTPLATE' }]), [['Can awaken', null, 'Endemic Adaptation']],
    'a label an awakened enchantment asks for names the enchantment');

  const portal = (name, alias) => ['portal:' + name, { id: 'portal:' + name, kind: 'portal', name, alias, labels: [], about: '', art: [0, 0, 8, 8] }];
  const look = news.indexLookups({ all: new Map([portal('Primordial Cavern', 'Primordial Cavern Portal'), portal('Destroyed Crystal')]), slots: {}, difficulty: () => null });
  const cavern = look.find('Primordial Cavern Portal');
  assert(cavern && cavern.id === 'portal:Primordial Cavern', 'an entrance named by its portal finds the place the Index calls by its name');
  assert.strictEqual(look.viewOf({}, cavern).__kind, 'Dungeon');
  assert.strictEqual(look.viewOf({}, look.find('Destroyed Crystal')).__kind, 'Portal', 'a portal that opens on nothing is not called a dungeon');

  assert.strictEqual(news.toneOf('-30% HP Healing from external sources').trim(), 'is-cost');
  assert.strictEqual(news.toneOf('+33% MP Healing from all sources').trim(), 'is-gain');
  assert.strictEqual(news.toneOf('10% chance to get Berserk on hit for 3 seconds').trim(), 'is-gain');
  assert.strictEqual(news.toneOf('+20% Damage Taken').trim(), 'is-cost', 'more damage taken is no gain, for all its plus');
  assert.strictEqual(news.toneOf('Masked Party God can drop Beachzone (emote)').trim(), '');
  assert.strictEqual(news.crucibleBlock({ season: 33, stats: [], rules: [], bonuses: {} }), '', 'a Crucible nothing is known of has no heading over nothing');

  const fix = { blurb: 'The fix release of 10 December (hub.realmofthemadgod.com/news0/updates0/decfix2), read against the client of 9 December (build 27b86e6e).' };
  assert.strictEqual(news.blurbOf(fix), 'The fix release of 10 December, read against the client of 9 December.');
  assert(news.sourceOf(fix).includes('href="https://hub.realmofthemadgod.com/news0/updates0/decfix2"') && news.sourceOf(fix).includes('rel="noopener noreferrer"'));
  assert.strictEqual(news.sourceOf({ blurb: 'Two UTs of its own.' }), '', 'a story read nowhere else links nowhere');

  /* The wall: every kind has a row, and it never asks for more height than there is. */
  const kinds = [['Weapons', 13], ['Abilities', 16], ['Armour', 4], ['Rings', 4], ['Skins', 7], ['Consumables', 28], ['Places', 3]]
    .map(([say, n]) => ({ g: say.toLowerCase(), say, count: n + ' new', all: Array(n).fill(0), show: Array(n).fill(0) }));
  for (const [wide, high] of [[735, 560], [600, 400], [600, 0], [340, 0]]) {
    const plan = news.wallPlan(kinds, wide, high), at = wide + 'x' + high;
    assert.deepStrictEqual(Array.from(plan.lines, l => Array.from(l.kinds, k => k.say)).flat().sort(), kinds.map(k => k.say).sort(), 'every kind is on the wall at ' + at);
    assert(plan.lines.every(l => l.wide <= wide), 'no line is wider than the wall at ' + at);
    if (high) assert(plan.lines.reduce((sum, l) => sum + 25 + l.rows * (plan.side + 6) - 6 + 12, -12) <= high, 'the wall fits its height at ' + at);
    else assert(plan.lines.every(l => l.rows <= 2) && plan.side >= 44, 'a page that scrolls has pictures a finger can press at ' + at);
  }
}

/* ---- the styles ---- */
{
  const source = read('web/whats-new.js');
  const names = file => new Set([...read(file).matchAll(/\.(pc-[a-z0-9-]+)/g)].map(m => m[1]));
  const card = names('web/fiches-c.css');
  assert.deepStrictEqual([...names('web/style.css')].filter(n => card.has(n)), [], "What's New does not style the classes of the Index's cards");
  assert.deepStrictEqual([...new Set([...source.matchAll(/\b(pc-[a-z0-9-]+)/g)].map(m => m[1]))], ['pc-bag'], "nor wears them, but for the card's loot bags");
  const css = read('web/style.css').replace(/\r\n/g, '\n'), own = css.slice(css.indexOf("* What's New: one place"), css.indexOf('* Realm Atlas '));
  assert(own.length > 1000 && !/border-left: *[2-9]px/.test(own), 'no box is marked by a strip on its edge');
}

/* ---- the page, drawn from that file alone ---- */
function element(id) {
  return { id, innerHTML: '', textContent: '', hidden: false, dataset: {}, listeners: {},
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    contains() { return true; }, querySelector() { return null; }, querySelectorAll() { return []; } };
}

async function drawn(pick, tab) {
  const els = {};
  for (const id of ['newsApp', 'newsTitle', 'newsHead', 'newsUpd', 'pageNews']) els[id] = element(id);
  const oldDocument = global.document;
  global.document = {
    getElementById: id => els[id] || null,
    addEventListener() {},
    activeElement: null
  };
  const modulePath = require.resolve('../web/whats-new.js');
  delete require.cache[modulePath];
  try {
    const news = require(modulePath);
    assert.strictEqual(await news.init({ index, art: null }), true, 'the page starts from the file alone');
    if (pick !== undefined) {
      const choose = { dataset: { upd: String(pick) }, matches: () => false };
      els.newsApp.listeners.click[0]({ target: { closest: () => choose }, preventDefault() {} });
    }
    if (tab !== undefined) {
      const choose = { dataset: { page: tab }, matches: () => false };
      els.newsApp.listeners.click[0]({ target: { closest: () => choose }, preventDefault() {} });
    }
    return els;
  } finally {
    delete require.cache[modulePath];
    if (oldDocument === undefined) delete global.document;
    else global.document = oldDocument;
  }
}

/*
 * ---- the page, opened at an address ----
 * The address names the update, the page and the story, so a link holds once
 * another update has come, and Back undoes a change of update.
 */
const settle = () => new Promise(done => setTimeout(done, 20));

async function opened(hash, use, fetched) {
  const els = {}, steps = [], heard = {};
  for (const id of ['newsApp', 'newsTitle', 'newsHead', 'newsUpd', 'pageNews']) els[id] = element(id);
  const move = (how, url) => { steps.push(how); location.hash = url.slice(url.indexOf('#')); };
  const location = { pathname: '/web/', search: '', hash };
  const put = {
    document: { getElementById: id => els[id] || null, addEventListener() {}, activeElement: null }, location,
    window: { addEventListener(type, fn) { heard[type] = fn; } },
    history: { pushState: (a, b, url) => move('push', url), replaceState: (a, b, url) => move('replace', url) },
    fetch: fetched || (async file => ({ ok: true, json: async () => JSON.parse(read('web/' + file)) }))
  };
  const had = Object.fromEntries(Object.keys(put).map(k => [k, Object.getOwnPropertyDescriptor(global, k)]));
  for (const k of Object.keys(put)) Object.defineProperty(global, k, { value: put[k], configurable: true, writable: true });
  const modulePath = require.resolve('../web/whats-new.js');
  delete require.cache[modulePath];
  try {
    assert.strictEqual(await require(modulePath).init({ index, art: null }), true, 'the page opens at ' + hash);
    const press = async dataset => {
      els.newsApp.listeners.click[0]({ target: { closest: () => ({ dataset, matches: () => false }) }, preventDefault() {} });
      await settle();
    };
    await use({ els, steps, location, press, page: () => els.newsApp.innerHTML, title: () => els.newsTitle.innerHTML.replace(/<[^>]*>/g, ''),
      go: async to => { location.hash = to; heard.hashchange(); await settle(); } });
  } finally {
    delete require.cache[modulePath];
    for (const k of Object.keys(put)) if (had[k]) Object.defineProperty(global, k, had[k]); else delete global[k];
  }
}
const isOn = (page, name) => new RegExp('data-page="' + name + '" class="[^"]*is-on').test(page);

async function addresses() {
  const RealmRoutes = require('../web/router-contract.js');
  const date = index.notes.date, told = index.crucible.findIndex(c => c.from === date), old = index.archive[0];
  const alone = index.crucible.findIndex(c => c.from < index.archive[index.archive.length - 1].date), season = index.crucible[alone];
  const second = index.notes.parts[1].title, slug = second.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  await opened('#news', async p => {
    assert(isOn(p.page(), 'overview'), '#news alone opens on the overview');
    if (told !== 0) return;
    const [y, m, d] = date.split('-').map(Number), month = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[m - 1];
    assert(p.els.newsHead.innerHTML.includes(d + ' ' + month + ' ' + y), 'the line under the title says the day it came out');
    assert.strictEqual(/updated/.test(p.els.newsHead.innerHTML), index.made > date, 'and that the client was read again since, only if it was');
    await p.press({ page: 'rings' });
    assert.strictEqual(p.location.hash, '#news?u=' + date + '&p=rings', 'a page is named with its update');
    await p.press({ page: 'summary' });
    await p.press({ story: '1' });
    assert.strictEqual(p.location.hash, '#news?u=' + date + '&p=summary&s=' + slug, 'a story by its title');
    assert(p.steps.every(s => s === 'replace'), 'turning the pages of an update leaves nothing for Back to undo');
    await p.press({ upd: String(alone) });
    assert.strictEqual(p.location.hash, '#news?u=' + season.from);
    assert.strictEqual(p.steps.filter(s => s === 'push').length, 1, 'another update is one step of Back');
    await p.go('#news?u=' + date + '&p=summary&s=' + slug);
    assert(isOn(p.page(), 'summary') && p.page().includes('<h2>' + second), 'Back returns to the story');
    await p.go('#news');
    assert(isOn(p.page(), 'overview') && p.title() === index.notes.title, "the menu's News opens the latest update");
    const route = RealmRoutes.parse('#news?u=' + date + '&p=rings');
    assert(route && JSON.stringify(route).includes('news'), 'the router reads the address as the News page');
  });

  await opened('#news?u=' + season.from, async p => {
    assert(p.title().includes('Season ' + season.season), 'a link to a season opens that season');
    assert(p.page().includes('Only its Crucible is known.') && !p.page().includes('data-page='), 'one known by its Crucible alone has one page, and no tabs');
    for (const c of index.crucible) assert(p.page().includes('Season ' + c.season), 'its Crucible is read against the one of season ' + c.season);
    assert.strictEqual((p.page().match(/pl-row is-on/g) || []).length, 1, 'and one of them is its own');
  });

  await opened('#news?u=1999-01-01&p=nowhere', async p => assert(isOn(p.page(), 'overview'), 'an address that names nothing opens the latest overview'));

  await opened('#news?u=' + old.date + '&p=weapons', async p => {
    assert(isOn(p.page(), 'weapons') && p.title() === old.title, 'a link to a past update opens it, at its page');
  });

  await opened('#news', async p => {
    const was = p.title();
    await p.press({ upd: String(index.crucible.findIndex(c => c.from === old.date)) });
    assert.strictEqual(p.title(), was, 'an update that does not come is not shown under its name');
    assert(p.els.newsHead.innerHTML.includes('did not load') && p.els.newsHead.innerHTML.includes('Try again'), 'and the page says so');
    assert.strictEqual(p.location.hash, '#news', 'and the address stays where the page is');
  }, async () => ({ ok: false }));

  let down = true;
  await opened('#news?u=' + old.date + '&p=weapons', async p => {
    assert(p.els.newsHead.innerHTML.includes('did not load'), 'a link whose update does not come says so');
    down = false;
    await p.press({ upd: String(index.crucible.findIndex(c => c.from === old.date)) });
    assert(isOn(p.page(), 'weapons') && p.title() === old.title, 'tried again, it opens at the page the link asked for');
    assert.strictEqual(p.location.hash, '#news?u=' + old.date + '&p=weapons');
    assert.deepStrictEqual(p.steps, [], 'and that is no new step for Back');
  }, async file => down ? { ok: false } : { ok: true, json: async () => JSON.parse(read('web/' + file)) });
}

const latest = index.crucible[0];
/* The notes the newest update is told by: the account of its client, or what was written ahead of a client not read yet. */
const ahead = (index.upcoming || []).find(n => n.date === latest.from);
const notes = ahead || (latest.from === index.notes.date ? index.notes : null);
const ritualOf = c => index.ritual.seasons.some(r => r.season === c.season && (r.part || null) === (c.part || null));
const quiet = index.crucible.findIndex(c => !ritualOf(c));

drawn().then(els => {
  /* The newest update, by default: whatever its client has or has not yet given. */
  const page = els.newsApp.innerHTML;
  assert(page.includes('Overview') && page.includes('Crucible'), "the newest update opens on its overview, with the Crucible");
  assert(els.newsTitle.innerHTML.includes(notes ? notes.title : 'Season ' + latest.season), "the title names the newest update");
  assert.strictEqual(page.includes('Blood Ritual'), ritualOf(latest), "the Blood Ritual is drawn as written, and only for a season that had one");
  assert(els.newsUpd.innerHTML.includes('Latest'), "the selector says which update is the latest");
  if (ahead) assert(page.includes('data-page="summary"') && !page.includes('data-page="weapons"'),
    "an update ahead of its client tells its notes, and has no tables of things it has not read");
  else if (notes) {
    assert(page.includes('Summary'), "the tabs open with the Overview and the Summary");
    for (const word of ['Weapons', 'Abilities', 'Armour', 'Rings', 'Skins', 'Consumables', 'Places']) {
      assert(page.includes('data-page="' + (word === 'Armour' ? 'armour' : word.toLowerCase()) + '"'), 'a tab for ' + word);
    }
    assert(!/data-page="pets"|data-page="equipment"/.test(page), 'pets and "other gear" are not kinds of their own');
  }
  assert(!/next season/i.test(page), "the page never speaks of a season that has not come");
  return drawn(0, 'summary');
}).then(els => {
  /* The notes, read in the Summary. */
  const page = els.newsApp.innerHTML;
  if (notes) assert(page.includes(notes.parts[0].title), "the Summary tells the notes");
  for (const n of index.upcoming || []) for (const file of [].concat(n.images || [], ...n.parts.map(p => p.images || [])).map(i => i.file)) {
    assert(fs.existsSync(path.join(root, 'web/assets/whats-new/upcoming', file)), 'the picture ' + file + ' is kept beside the index');
    assert(fs.existsSync(path.join(root, 'data/Updates/upcoming/images', file)), 'the picture ' + file + ' is kept in data/Updates');
  }
  assert.strictEqual(els.newsApp.listeners.click.length, 1, "one click listener on the page");
  return quiet > 0 ? drawn(quiet) : els;
}).then(els => {
  /* An older update, picked from the selector: a season without a Blood Ritual says nothing about one. */
  const page = els.newsApp.innerHTML;
  if (quiet > 0) {
    assert(!page.includes('Blood Ritual'), "a season without a Blood Ritual says nothing about one");
    assert(!els.newsUpd.innerHTML.includes('Latest'), "an older update is not called the latest");
  }
  return addresses();
}).then(() => {
  console.log("What's New: " + index.crucible.length + ' Crucible periods, the Blood Ritual per season, drawn from the update alone; every address opens where it says.');
}).catch(error => { console.error(error); process.exit(1); });
