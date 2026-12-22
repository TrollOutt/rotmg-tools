'use strict';
/*
 * The items that throw one thing or another, read again into the Index that is there.
 *
 *   node tools/refresh-item-forms.js && node tools/build-theorycraft.js
 *
 * A Druid's sigil declares two Subattacks, its own and its animal's, and the
 * Index held both as thrown together. For the same reason as
 * tools/refresh-enchant-shots.js this reads the client for those items only,
 * by the functions the next ordinary update calls (extract-index-mechanics.js).
 *
 * All the client at hand is asked is which Subattack each Ability throws.
 * Every shot must already be in the record, figure for figure, and the arc
 * and the number of its bolts in projectiles.json; an item for which one of
 * them is not is left as it is and named.
 */
const fs = require('fs');
const path = require('path');
const client = require('./client-objects');
const { shotOf, otherForms, formsOf } = require('./extract-index-mechanics');
const { parse, stringify, sorted, withField } = require('./index-json');

const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const plain = ({ fan, ...shot }) => shot;

/* What the item throws now, or why it cannot be said. `attacks` is its entry in projectiles.json. */
function reread(record, body, attacks) {
  const forms = formsOf(body);
  if (!forms) return null;
  const fires = shotOf(body), others = otherForms(body);
  const thrown = [fires, ...(others || []).map(one => one.fires)];
  if (thrown.some(shots => shots.length !== 1)) return { why: 'a form that throws more than one kind of shot' };
  const had = record.forms ? [...record.fires, ...record.forms.flatMap(one => one.fires)].map(plain) : record.fires || [];
  for (const [shot] of thrown) if (!had.some(one => same(one, plain(shot)))) return { why: 'a shot the record does not have: ' + JSON.stringify(shot) };
  const kept = (attacks || []).length > 1 ? attacks[forms[0].place] : (attacks || [])[0];
  if (!kept || kept.many !== fires[0].many || kept.arc !== fires[0].fan) return { why: 'projectiles.json does not have its bolts' };
  // The animal's arc is beside it, until this has run once.
  if (attacks.length > 1 && (others || []).some((one, i) => { const its = attacks[forms[i + 1].place]; return !its || its.many !== one.fires[0].many || its.arc !== one.fires[0].fan; })) {
    return { why: 'projectiles.json does not have the bolts of its other form' };
  }
  return { fires, forms: others, shots: fires[0].many, attacks: [kept] };
}

function refresh(index, projectiles, bodies) {
  const changed = [], left = [];
  index.records = index.records.map(record => {
    if (record.kind !== 'item' || !record.fires || !record.fires.some(one => one.subattack)) return record;
    const key = record.clientId || record.name, body = bodies.get(key), drawn = projectiles.items[key];
    const now = body && drawn && reread(record, body, drawn.attacks);
    if (!now) return record;
    if (now.why) { left.push(record.id + ': ' + now.why); return record; }
    drawn.attacks = now.attacks;
    let out = withField(record, 'fires', now.fires);
    out = withField(out, 'forms', now.forms, 'fires');
    out = withField(out, 'shots', now.shots);
    if (!same(out, record)) changed.push(record.id);
    return out;
  });
  return { changed, left };
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const files = ['data/Index/index.json', 'web/assets/index/index.json'].map(file => path.join(root, file));
  const drawn = path.join(root, 'web/assets/index/projectiles.json');
  const bodies = new Map(client.load().byId), text = fs.readFileSync(files[0], 'utf8');
  if (fs.readFileSync(files[1], 'utf8') !== text) throw new Error('the two copies of the Index differ');
  const index = parse(text), projectiles = JSON.parse(fs.readFileSync(drawn, 'utf8'));
  const done = refresh(index, projectiles, bodies);
  for (const file of files) fs.writeFileSync(file, stringify(index));
  fs.writeFileSync(drawn, JSON.stringify(projectiles));
  console.log(done.changed.length + ' items whose forms are read apart');
  for (const one of done.left) console.log('  left as it was: ' + one);
}

module.exports = { refresh, reread };
