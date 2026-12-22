'use strict';
/*
 * The shots of the enchantments, read again into the Index that is there.
 *
 *   node tools/refresh-enchant-shots.js && node tools/build-theorycraft.js
 *
 * For a change in how extract-index-mechanics.js reads them, and nothing else.
 * A full build would also bring in everything else the client at hand says,
 * and that client may be older than the one the Index was built from. The next
 * ordinary update writes the same records by itself: it calls the same
 * function, enchantShots.
 *
 * Nothing is taken on that client's word. An enchantment must say and fit what
 * its record says, every shot written must already be in the record, figure for
 * figure, and what a shot inflicts must be what the Index says of an object:
 * only which shot goes where can change. Otherwise nothing is written. Where a
 * shot starts is the one thing the Index does not hold elsewhere.
 */
const fs = require('fs');
const path = require('path');
const client = require('./client-objects');
const { enchantShots } = require('./extract-index-mechanics');

const FIGURES = ['low', 'high', 'fast', 'reach', 'pierce', 'through', 'amp', 'freq', 'moves', 'rate'];
const hurts = shot => Boolean(shot.low || shot.high);
/* The keys in the order the published Index keeps them. */
const sorted = value => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => [k, sorted(value[k])]))
    : value);

const inflicted = ({ projectile, ...one }) => JSON.stringify(sorted(one));

/* What stops `now` from replacing `before`, or nothing. `known` is what the objects of the Index inflict. */
function objection(before, now, known = new Set()) {
  if (!now || now.map(one => one.how).join() !== before.map(one => one.how).join()) return 'other sub-attacks than the record has';
  const had = before.flatMap(one => one.shots);
  for (const shot of now.flatMap(one => one.shots)) {
    // A blank is written as such; the reading before this one left it out.
    if (!hurts(shot)) continue;
    if (!had.some(old => FIGURES.every(key => old[key] === shot[key])
      && JSON.stringify(sorted(old.burst)) === JSON.stringify(sorted(shot.burst))
      && (old.volley || old.many === shot.many))) return 'a shot the record does not have: ' + JSON.stringify(shot);
  }
  const strange = now.flatMap(one => one.shots).flatMap(shot => shot.conditions || []).find(one => !known.has(inflicted(one)));
  if (strange) return 'a status no object of the Index inflicts: ' + JSON.stringify(strange);
  return '';
}

function refresh(text, enchantments, byName) {
  const index = JSON.parse(text);
  const tag = (body, name) => (new RegExp('<' + name + '[^>]*>([^<]*)</' + name + '>').exec(body) || [])[1];
  const said = new Map([...enchantments.matchAll(/<Enchantment id="([^"]+)"[^>]*>([\s\S]*?)<\/Enchantment>/g)].map(m => [m[1], m[2]]));
  const known = new Set(index.records.flatMap(r => (r.conditions || []).map(inflicted)));
  let changed = 0;
  for (const record of index.records) {
    if (record.kind !== 'enchant' || !record.sub) continue;
    const body = said.get(record.clientId);
    if (!body) throw new Error(record.clientId + ' is not in this client');
    if ((tag(body, 'Description') || '').trim() !== (record.about || '') || (tag(body, 'CompatibleWithItemLabels') || '').trim() !== (record.fits || '')) {
      throw new Error(record.clientId + ' does not say in this client what its record says');
    }
    const now = sorted(enchantShots((/<Mutators>([\s\S]*?)<\/Mutators>/.exec(body) || [])[1] || '', byName));
    const why = objection(record.sub, now, known);
    if (why) throw new Error(record.clientId + ': ' + why);
    // In place, after the record's own name: the rest of the file keeps its bytes.
    const was = '"sub":' + JSON.stringify(record.sub), named = '"clientId":' + JSON.stringify(record.clientId) + ',';
    const from = text.indexOf(named), at = text.indexOf(was, from);
    if (from < 0 || at < 0 || text.slice(from + 1, at).includes('"clientId":')) throw new Error(record.clientId + ': its shots are not where they should be in the file');
    if (JSON.stringify(now) !== JSON.stringify(record.sub)) changed++;
    text = text.slice(0, at) + '"sub":' + JSON.stringify(now) + text.slice(at + was.length);
  }
  return { text, changed };
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const files = ['data/Index/index.json', 'web/assets/index/index.json'].map(file => path.join(root, file));
  const byName = new Map([...client.load().byId].map(([id, body]) => [id, { id, body }]));
  const enchantments = fs.readFileSync(path.join(client.CLIENT, 'Enchantments.xml'), 'utf8');
  const done = files.map(file => refresh(fs.readFileSync(file, 'utf8'), enchantments, byName));
  files.forEach((file, i) => fs.writeFileSync(file, done[i].text));
  console.log(done[0].changed + ' enchantments whose shots are read differently');
}

module.exports = { refresh, objection };
