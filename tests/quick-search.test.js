'use strict';
/* The names the site-wide search reads (tools/build-quick-search.js): in step with the Index, and only what a reader looks for. */
const assert = require('assert/strict');
const fs = require('fs');
const { build, OUT } = require('../tools/build-quick-search');
const IndexSearch = require('../web/index-search.js');

const kept = fs.readFileSync(OUT, 'utf8');
const said = build();
// Compared as text: a deepEqual that fails on fourteen thousand rows takes minutes to say so.
assert(kept === JSON.stringify(said), 'quick.json is behind the Index: node tools/build-quick-search.js');
assert(said.rows.length > 10000, 'the Index is in it: ' + said.rows.length);
assert(Buffer.byteLength(kept) < 1.5e6, 'and it stays a fraction of the Index');

const ids = new Set();
for (const row of said.rows) {
  assert(row[1] && said.kinds[row[2]], row[0] + ': has a name and a kind');
  assert(row.length === 3 || row.length === 7, row[0] + ': has a whole picture or none');
  assert(!ids.has(row[0]), row[0] + ': once');
  ids.add(row[0]);
}

const records = said.rows.map(([id, name, kind]) => ({ id, name, say: said.kinds[kind], kind: { Dungeon: 'portal', 'Status effect': 'status', Boss: 'enemy', Enemy: 'enemy' }[said.kinds[kind]] || 'item' }));
const { search } = IndexSearch.createSearch({ getRecords: () => records, isTechnical: () => false, kindSay: r => r.say, isGear: r => r.say === 'Gear' });
const first = term => (search(term, 1)[0] || {}).id;
assert.equal(first('shatters'), 'portal:The Shatters');
assert.equal(first('lh'), 'portal:Lost Halls', 'the shorthands players type');
assert.equal(first('curse'), 'status:Curse');
assert.equal(first('cosmic whole staff'), 'item:Staff of the Cosmic Whole');

console.log('quick search: ok');
