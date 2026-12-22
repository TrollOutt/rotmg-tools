'use strict';
/*
 * The latest update's rates of fire and notes, read again into What's New.
 *
 *   node tools/refresh-whats-new.js
 *
 * For a change in how tools/diff-client.js reads them, or in the notes of
 * data/Updates, and nothing else: a full run needs both clients and cuts every
 * picture again. client-data/ must be the build the update started from, which
 * the published file names; what a thing fires at now is the Index's, read
 * from the build it ended on. An update in archive/ is never opened.
 */
const fs = require('fs');
const path = require('path');
const { factsOf, latestNotes } = require('./diff-client');

const RATE = 'rate of fire';

/* `bodies`: the objects of the build before, by id. `records`: the Index's items, by client id. */
function refresh(news, bodies, records, notes) {
  const changed = [];
  for (const drawer of Object.values(news.drawers)) for (const thing of drawer.changed) {
    const id = thing.clientId || thing.id, body = bodies.get(id), record = records.get(id);
    if (!thing.facts || !body || !record || !record.fires) continue;
    const was = factsOf(body), before = thing.moved || [];
    // The build at hand must be the one the published changes started from.
    const other = before.find(one => one.fact !== 'labels' && one.fact !== RATE && String(was[one.fact] ?? '') !== String(one.was ?? ''));
    if (other) throw new Error(id + ': its ' + other.fact + ' was ' + other.was + ', and is ' + was[other.fact] + ' in this client');
    const shot = record.fires[0], now = shot.subattack && shot.rate !== undefined ? shot.rate : record.rate;
    const facts = {};
    for (const key of Object.keys(thing.facts)) facts[key] = key === RATE && now !== undefined ? now : thing.facts[key];
    const keys = [...new Set([...Object.keys(was), ...Object.keys(facts)])];
    const moved = before.filter(one => one.fact !== RATE);
    if (String(was[RATE] ?? '') !== String(facts[RATE] ?? '')) moved.push({ fact: RATE, was: was[RATE] ?? null, now: facts[RATE] ?? null });
    const place = one => (one.fact === 'labels' ? keys.length : keys.indexOf(one.fact));
    moved.sort((a, b) => place(a) - place(b));
    if (JSON.stringify([facts, moved]) !== JSON.stringify([thing.facts, before])) changed.push(id);
    thing.facts = facts;
    if (thing.moved) thing.moved = moved;
  }
  if (notes && news.notes && notes.date === news.notes.date) news.notes = notes;
  return changed;
}

if (require.main === module) {
  const root = path.join(__dirname, '..'), file = path.join(root, 'web/assets/whats-new/index.json');
  const client = require('./client-objects');
  const text = fs.readFileSync(file, 'utf8'), news = JSON.parse(text);
  if (JSON.stringify(news, null, 1) + '\n' !== text) throw new Error('this file was not written by diff-client.js');
  const build = JSON.parse(fs.readFileSync(path.join(client.CLIENT, 'provenance.json'), 'utf8')).from.build;
  if (build !== news.before) throw new Error('client-data is build ' + build + ', and the update starts from ' + news.before);
  const index = JSON.parse(fs.readFileSync(path.join(root, 'data/Index/index.json'), 'utf8'));
  const records = new Map(index.records.filter(one => one.kind === 'item').map(one => [one.clientId || one.name, one]));
  const changed = refresh(news, client.load().byId, records, latestNotes());
  fs.writeFileSync(file, JSON.stringify(news, null, 1) + '\n');
  console.log(changed.length + ' reworked things whose rate is read differently: ' + changed.join(', '));
}

module.exports = { refresh };
