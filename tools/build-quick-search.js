/*
 * The names the site-wide search box reads (web/site-nav.js).
 *
 *   node tools/build-quick-search.js
 *
 * The Index itself is thirteen megabytes, which is right for the page that
 * shows it and far too much for a box that opens over any page. This keeps,
 * for each thing a reader could be looking for, its id, its name, what it is
 * and where its picture is on the Index's sheet - and leaves out what nobody
 * types: hidden records, folded copies, and objects the client never drew.
 *
 *   web/assets/index/quick.json   { from, sheet, statusSheet, kinds, rows: [id, name, kind, x, y, w, h] }
 *
 * Every value is copied from web/assets/index/index.json and its two
 * companions (statuses, events), so it is rebuilt with them by `npm run
 * index-extras`, and tests/quick-search.test.js fails when it is behind them.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { readPng } = require('./png');

const root = path.join(__dirname, '..');
const DIR = path.join(root, 'web', 'assets', 'index');
const OUT = path.join(DIR, 'quick.json');
const json = name => JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8'));

/* What a row can be, in the order the file names them. */
const KINDS = ['Dungeon', 'Biome', 'Class', 'Status effect', 'Event', 'Set', 'Boss', 'Enemy', 'Gear', 'Skin', 'Enchantment', 'Item'];

function kindOf(r) {
  if (r.kind === 'portal') return 'Dungeon';
  if (r.kind === 'place') return 'Biome';
  if (r.kind === 'class') return 'Class';
  if (r.kind === 'set') return 'Set';
  if (r.kind === 'skin') return 'Skin';
  if (r.kind === 'enchant') return 'Enchantment';
  if (r.kind === 'enemy') {
    const labels = r.labels || [];
    return r.role || r.god || labels.some(l => /^(HERO|BOSS|MINIBOSS)$|ENCOUNTER$/.test(l)) ? 'Boss' : 'Enemy';
  }
  if (r.kind === 'item') return !r.use && !r.family && r.slot !== undefined && r.slot !== 10 ? 'Gear' : 'Item';
  return null;
}

function build() {
  const index = json('index.json'), statuses = json('status-effects.json'), events = json('realm-events.json');
  const sheet = readPng(fs.readFileSync(path.join(DIR, 'sheet.png')));
  const drawn = rect => {
    if (!rect) return false;
    const [x, y, w, h] = rect;
    for (let j = 0, seen = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (sheet.pixels[((y + j) * sheet.width + x + i) * 4 + 3] > 24 && ++seen >= 3) return true;
    }
    return false;
  };
  const art = new Map(index.records.map(r => [r.id, r.art]));
  const rows = [];
  const add = (id, name, kind, rect) => rows.push([id, name, KINDS.indexOf(kind), ...(rect || [])]);
  for (const r of index.records) {
    if (r.hidden || r.folded || r.dev || r.communityOnly) continue;
    const kind = kindOf(r);
    if (!kind) continue;
    // An enemy or a portal with no picture is machinery (index-browse.js, isTechnical).
    if ((r.kind === 'enemy' || r.kind === 'portal') && !drawn(r.art)) continue;
    if (r.spawns || /Spawner/i.test(r.name)) continue;
    add(r.id, r.said || r.name, kind, drawn(r.art) ? r.art : null);
  }
  for (const e of statuses.effects || []) if (e.player || e.enemy) add('status:' + e.name, e.name, 'Status effect', e.icon);
  for (const e of events.events || []) add('event:' + e.id, e.name, 'Event', art.get(e.art));
  return { from: index.from, sheet: { wide: index.sheet.wide, tall: index.sheet.tall }, statusSheet: statuses.sheet, kinds: KINDS, rows };
}

module.exports = { build, OUT };
if (require.main === module) {
  const said = build();
  fs.writeFileSync(OUT, JSON.stringify(said));
  console.log(`quick search: ${said.rows.length} names, ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
}
