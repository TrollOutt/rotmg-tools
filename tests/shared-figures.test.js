'use strict';
/*
 * The figures two tools of the site both print, held to the same value.
 *
 * What an item throws in one use (the Index, Theory and the News), at what
 * rate, and what a sigil throws in the hand rather than as the animal. The
 * client's own words are written out here, so nothing needs client-data/.
 */
const fs = require('fs'), path = require('path'), assert = require('assert/strict'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = JSON.parse(read('data/Index/index.json'));
const raw = JSON.parse(read('data/TheoryCraft/theorycraft.json'));
const items = new Map(index.records.filter(one => one.kind === 'item').map(one => [one.name, one]).reverse());
const { shotOf, otherForms, formsOf } = require('../tools/extract-index-mechanics');
const { factsOf } = require('../tools/diff-client');
const indexJson = require('../tools/index-json');
const { sourceSlice } = require('./source-slice');

/* ---------------- one form at a time ---------------- */
const bolt = (id, low, high) => `<Projectile id="${id}"><Speed>130</Speed><MinDamage>${low}</MinDamage><MaxDamage>${high}</MaxDamage><LifetimeMS>650</LifetimeMS></Projectile>`;
const sub = (index, id, many, arc) => `<Subattack index="${index}" projectileId="${id}"><RateOfFire>1</RateOfFire><NumProjectiles>${many}</NumProjectiles>${arc === undefined ? '' : `<ArcGap>${arc}</ArcGap>`}</Subattack>`;
{
  const silken = bolt(0, 285, 385) + sub(0, 0, 3, 18) + sub(1, 0, 6, 9)
    + '<Ability name="Normal Ability" attackIndex="0"></Ability><Ability name="Spider Form" attackIndex="1"></Ability>';
  assert.deepEqual(shotOf(silken).map(one => [one.many, one.fan]), [[3, 18]], 'in the hand, the normal form alone');
  assert.deepEqual(otherForms(silken).map(one => [one.name, one.fires[0].many, one.fires[0].fan]), [['Spider Form', 6, 9]]);
  // The first Ability is what counts, whichever Subattack it names: the Trick Star's names the second.
  const star = bolt(0, 400, 500) + bolt(1, 550, 650) + sub(0, 0, 1) + sub(1, 1, 2)
    + '<Ability name="Throw" attackIndex="1"></Ability><Ability name="Spawn Unicorns"></Ability>';
  assert.deepEqual(shotOf(star).map(one => [one.low, one.many]), [[550, 2]]);
  assert.equal(otherForms(star), undefined, 'what no Ability throws is no form');
  // A weapon's channels are all fired together, and keep no arc of their own.
  const ball = bolt(0, 1000, 1200) + bolt(1, 210, 230) + sub(0, 0, 1) + sub(1, 1, 2, 4);
  assert.deepEqual(shotOf(ball).map(one => [one.low, one.many, one.fan]), [[1000, 1, undefined], [210, 2, undefined]]);
  assert.equal(formsOf(ball), undefined);
}
{
  const forms = index.records.filter(one => one.forms);
  assert(forms.length >= 20, 'the published sigils carry their other form');
  for (const one of forms) assert.equal(one.fires.length, 1, one.id + ' throws one kind of shot in the hand');
  const [rhino, silken, star] = ['Sigil of the Rhino', 'Silken Sigil', 'Trick Star'].map(name => items.get(name));
  assert.deepEqual([rhino.shots, silken.shots, silken.fires[0].fan, silken.forms[0].fires[0].many], [1, 3, 18, 6]);
  assert.deepEqual([star.shots, star.fires[0].low, star.fires[0].high], [2, 550, 650]);
}

/* ---------------- the ability a second counts every bolt ---------------- */
const t = require('./theory-harness')({}, raw, true), byName = new Map(raw.items.map(one => [one.name, one]));
{
  t.setGearInfo(new Map(Object.entries(JSON.parse(read('web/assets/index/gear-effects.json')).items)));   // the Trick Star's price is there
  const stats = { att: 75, wis: 80 }, cast = (name, gap) => t.abilityRate(byName.get(name), stats, 50, null, 100, 1, 0, gap);
  for (const [name, many] of [['Silken Sigil', 3], ['Jurassic Sigil', 2], ['Mechraptor Sigil', 2], ['Sigil of the Rhino', 1], ['Trick Star', 2]]) {
    const got = cast(name);
    assert.equal(got.many, many, name + ' throws ' + many);
    assert(Math.abs(got.dps - got.each * many / got.every) < 1e-9, name + ': what each lands for, times how many');
  }
  // Eighteen degrees apart, six tiles away, only the middle one of the three touches a small target.
  assert.equal(cast('Silken Sigil', { d: 6, gap: 5.6, radius: 0.4 }).many, 1);
}

/* ---------------- how many leave, beside the damage of the first ---------------- */
const slice = sourceSlice(read('web/fiches-c.js'), 'web/fiches-c.js');
const card = vm.runInNewContext('(() => {' + slice('  const channelsOf = r =>', '  function cycleOf(')
  + slice('  const shotsOf = r =>', '  const peersMemo =').replace(/^\s*const rateOf = .*$/m, 'const rateOf = r => ownRate(r, channelsOf(r)[0]);')
  + ' return { shotsSay, rateSay }; })()');
const newsText = read('web/whats-new.js').replace(/\r\n/g, '\n'), newsMarker = '  return { init };';
const news = { exports: {} };
vm.runInNewContext(newsText.replace(newsMarker, '  return { indexLookups, figures };'), { module: news, window: { addEventListener() {} }, document: {}, console });
const lookups = news.exports.indexLookups({ all: new Map(index.records.map(one => [one.id, one])), slots: index.slots });
for (const [name, onCard, rate, inTheory, inNews] of [
  // Damnation's ball is one shot; its two chains are others, of another damage.
  ['Damnation', '1 shot +2 others', '20%', '+2 shots', '1 +2'],
  ['Bow of Covert Havens', '1 shot +2 others', '100%', '+2 shots', '1 +2'],
  // Five shots of one damage, each at its own rate.
  ['Cold Front', '5 shots', '20–90%', '5 shots', '5'],
  ['Phantom Sickle', '1–5 shots', '45%', '1 / 3 / 5 shots in turn', '1–5'],
  ['Doom Bow', '1 shot', '33%', '', undefined],
  ['Icebreaker Maul', '1 shot', '65%', '', undefined]
]) {
  const record = items.get(name), item = byName.get(name);
  assert.equal(card.shotsSay(record), onCard, name + ' on its card');
  assert.equal(card.rateSay(record), rate, name + '\'s rate on its card');
  assert.equal(t.firesAtOnce(item), inTheory, name + ' in Theory');
  assert.equal(t.rateSays(item), rate === '100%' ? '' : rate + ' rate', name + '\'s rate in Theory');
  const said = Object.fromEntries(Array.from(news.exports.figures(lookups.viewOf({ id: name }, record)), one => Array.from(one)));
  assert.equal(said.Shots, inNews, name + ' in the News');
  assert.equal(said.Rate, rate, name + '\'s rate in the News');
}

/* ---------------- the rate a rework is told by ---------------- */
{
  const own = '<RateOfFire>1</RateOfFire>', first = '<Subattack projectileId="0"><RateOfFire>0.4</RateOfFire></Subattack>';
  assert.equal(factsOf(own + first)['rate of fire'], 0.4, 'its Subattack\'s, not the one nothing fires at');
  assert.equal(factsOf('<RateOfFire>0.33</RateOfFire>')['rate of fire'], 0.33);
  assert.equal(factsOf(own + '<Subattack projectileId="0"></Subattack>')['rate of fire'], 1, 'a Subattack that says none fires at the object\'s');
  const latest = JSON.parse(read('web/assets/whats-new/index.json'));
  for (const thing of (latest.drawers.weapons || { changed: [] }).changed) {
    const record = index.records.find(one => one.kind === 'item' && (one.clientId || one.name) === (thing.clientId || thing.id));
    if (!record || !record.fires) continue;
    const shot = record.fires[0], now = shot.subattack && shot.rate !== undefined ? shot.rate : record.rate;
    assert.equal(thing.facts['rate of fire'], now, thing.id + ' fires in the News at the Index\'s rate');
    const moved = (thing.moved || []).find(one => one.fact === 'rate of fire');
    if (moved) assert.equal(moved.now, now, thing.id);
  }
}

/* ---------------- the published Index keeps its bytes ---------------- */
assert.equal(indexJson.stringify({ b: 1e-6, a: { 11: 1, 2: 0.25, x: [null, 'é'] } }), '{"b":1e-06,"a":{"11":1,"2":0.25,"x":[null,"é"]}}\n');
indexJson.parse(read('data/Index/index.json'));

console.log('Figures two tools share: forms, bolts, rates and counts agree.');
