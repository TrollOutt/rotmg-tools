'use strict';
/*
 * What one use of an ability throws, read again into the Index and the gear effects that are there.
 *
 *   node tools/refresh-casts.js && node tools/build-theorycraft.js
 *
 * An ability that throws in several Activates was counted by the first: four
 * bolts of the Hyper Sigil's sixteen; and a sigil's animal by its Subattack
 * alone: one of the Rhino's five. For the same reason as
 * tools/refresh-enchant-shots.js this reads the client for those items only,
 * by the functions the next ordinary update calls (extract-index-mechanics.js
 * for the Index, build-gear-effects.js for the bolts beside its own).
 *
 * The client at hand may be older than the one the published files were read
 * from. An item is changed only where everything they already say of its throw
 * is what this client says, down to the bolts it makes, which the Index holds as
 * objects of their own; one for which it is not is left as it is and named.
 */
const fs = require('fs');
const path = require('path');
const client = require('./client-objects');
const { shotOf, castOf, otherForms } = require('./extract-index-mechanics');
const { effectsOf, besideOf, namesOf, OUT } = require('./build-gear-effects');
const { parse, stringify, sorted, withField } = require('./index-json');

const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
// What each figure of a cast is called in an Activate.
const SAID = { shots: 'numShots', from: 'statModScalingMin', dmg: 'statModDamage', more: 'statModNumShots' };

/* What this client says the item throws, in the hand and as its animal, or why it is not taken. */
function reread(record, body, typed) {
  const cast = castOf(body, typed), forms = otherForms(body, typed);
  if (same(cast, record.cast) && same(forms, record.forms)) return null;
  if (!same((shotOf(body) || [])[0], (record.fires || [])[0])) return { why: 'its shot is not the one this client has' };
  if (record.mp !== undefined && record.mp !== Number(client.tag(body, 'MpCost'))) return { why: 'it costs something else in this client' };
  const activates = [...body.matchAll(/<Activate\s+([^>]*)>/g)].map(m => client.attributes(m[1]));
  if (!same(cast, record.cast)) for (const [field, tag] of Object.entries(SAID)) {
    const had = (record.cast || {})[field];
    if (had !== undefined && !activates.some(one => Number(one[tag]) === had)) return { why: 'no Activate of this client says ' + field + ' ' + had };
  }
  for (const form of record.forms || []) for (const one of form.fires) {
    if (!(forms || []).some(now => now.name === form.name && now.fires.some(shot => same(shot, one)))) return { why: 'its ' + form.name + ' throws something else in this client' };
  }
  return { cast, forms };
}

function refresh(index, effects, objects) {
  const changed = [], left = [];
  // An object an ability names, and whether its shot is the one the Index holds for it.
  const held = new Map(index.records.filter(one => one.kind === 'item' && one.from).map(one => [Number(one.from[1]), one]));
  let strange;
  const typed = type => {
    const { id, body } = objects.byType.get(type) || {}, [shot] = body && shotOf(body) || [];
    if (shot && !same(shot, ((held.get(type) || {}).fires || [])[0])) strange = id;
    return body;
  };
  index.records = index.records.map(record => {
    const body = record.kind === 'item' && record.hand === 'ability' && objects.byId.get(record.clientId || record.name);
    strange = undefined;
    const now = body && reread(record, body, typed);
    if (!now) return record;
    if (now.why || strange) { left.push(record.id + ': ' + (now.why || strange + ' is another bolt in this client')); return record; }
    changed.push(record.id);
    return withField(withField(record, 'cast', now.cast, 'activate'), 'forms', now.forms, 'fires');
  });
  const nameOfType = namesOf(index, objects), count = { other: 0, noProjectile: 0 }, items = { ...effects.items };
  for (const record of index.records) {
    if (record.kind !== 'item' || !record.bench) continue;
    const body = objects.byId.get(record.clientId || record.name);
    if (!body) continue;
    const now = effectsOf(body, objects, nameOfType, count), had = effects.items[record.name] || {};
    if (same(now, had)) continue;
    strange = undefined;
    castOf(body, typed);
    if (strange) { left.push(record.id + ': ' + strange + ' is another bolt in this client'); continue; }
    // Without the bolts beside its own, and without what is said of the animal, it is what is published: only those are new.
    const beside = besideOf(body, objects).length;
    const plain = ({ needs, ...one }) => {
      const { other, ...rest } = needs || {}, kept = (other || []).filter(why => !/^in its /.test(why));
      if (kept.length) rest.other = kept;
      return Object.keys(rest).length ? { ...one, needs: rest } : one;
    };
    const was = { ...now };
    for (const key of ['procs', 'boosts', 'gains', 'statuses']) if (was[key]) was[key] = (key === 'procs' ? was[key].slice(beside) : was[key]).map(plain);
    for (const key of Object.keys(was)) if (Array.isArray(was[key]) && !was[key].length) delete was[key];
    if (!same(was, had)) { left.push(record.id + ': this client gives it other effects'); continue; }
    items[record.name] = now;
    changed.push(record.name + ' (effects)');
  }
  effects.items = Object.fromEntries(Object.entries(items).sort((a, b) => a[0].localeCompare(b[0])));
  return { changed, left };
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const files = ['data/Index/index.json', 'web/assets/index/index.json'].map(file => path.join(root, file));
  const text = fs.readFileSync(files[0], 'utf8');
  if (fs.readFileSync(files[1], 'utf8') !== text) throw new Error('the two copies of the Index differ');
  const index = parse(text), effects = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const done = refresh(index, effects, client.load());
  for (const file of files) fs.writeFileSync(file, stringify(index));
  fs.writeFileSync(OUT, JSON.stringify(effects) + '\n');
  console.log(done.changed.length + ' casts read again: ' + done.changed.join(', '));
  for (const one of done.left) console.log('  left as it was: ' + one);
}

module.exports = { refresh, reread };
