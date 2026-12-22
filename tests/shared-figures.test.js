'use strict';
/*
 * The figures two tools of the site both print, held to the same value.
 *
 * What an item throws in one use (the Index, Theory and the News), at what
 * rate, and what a sigil throws in the hand rather than as the animal; and the
 * life of a boss, on its card, in Theory and on the map. The client's own words
 * are written out here, so nothing needs client-data/.
 */
const fs = require('fs'), path = require('path'), assert = require('assert/strict'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = JSON.parse(read('data/Index/index.json'));
const raw = JSON.parse(read('data/TheoryCraft/theorycraft.json'));
const items = new Map(index.records.filter(one => one.kind === 'item').map(one => [one.name, one]).reverse());
const { shotOf, otherForms, formsOf, castOf } = require('../tools/extract-index-mechanics');
const { effectsOf } = require('../tools/build-gear-effects');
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

/* ---------------- one use throws what all its Activates throw ---------------- */
{
  const shot = (low, high) => bolt(0, low, high).replace(' id="0"', '');
  const throws = (many, more) => `<Activate numShots="${many}" statModScalingMin="50" ${more}>BulletCreate</Activate>`;
  const objects = { byId: new Map(), byType: new Map([[0x10, { id: 'twin', body: shot(100, 120) }], [0x11, { id: 'bee', body: shot(10, 30) }], [0x12, { id: 'harmless', body: shot(0, 0) }]]) };
  const typed = type => (objects.byType.get(type) || {}).body, effects = body => effectsOf(body, objects, () => null, { other: 0, noProjectile: 0 });
  // Four, then eight more by an object whose shot does the same: twelve, and a share of a shot from each.
  const cube = shot(100, 120) + throws(4, 'scalingStat="ATT" statModDamage="2" statModNumShots="0.1"') + throws(8, 'type="0x10" scalingStat="ATT" statModDamage="2" statModNumShots="0.1"') + throws(2, 'type="0x12"');
  assert.deepEqual(castOf(cube, typed), { shots: 12, from: 50, dmg: 2, more: 0.2, stat: 'ATT' });
  assert.equal(effects(cube).procs, undefined, 'nothing thrown beside its own');
  // Bees first, its own shot second: two of its own, that grow as they do; the four bees apart, as they are. The animal's throw is another cast.
  const swarm = shot(100, 120) + '<Ability name="Normal Ability">' + throws(4, 'type="0x11" scalingStat="ATT" statModDamage="1"') + throws(2, 'scalingStat="DEX" statModDamage="3"') + '</Ability>'
    + '<Ability name="Bee Form">' + throws(10, 'type="0x11"') + '<OnSwitchAbilityActivate meterCost="650">SelfTransform</OnSwitchAbilityActivate>'
    + '<OnEnemyHitActivate type="0x11" cooldown="0.4">BulletCreate</OnEnemyHitActivate></Ability>';
  assert.deepEqual(castOf(swarm, typed), { shots: 2, from: 50, dmg: 3, stat: 'DEX' });
  const [bees, sting] = effects(swarm).procs;
  assert.deepEqual([bees.on, bees.shots, bees.low, bees.high, bees.by, bees.per], ['ability', 4, 10, 30, 'ATT', 1]);
  assert.deepEqual([effects(swarm).procs.length, sting.on, sting.needs], [2, 'hit', { other: ['in its Bee Form'] }], 'what the animal does is not done in the hand');
  assert.deepEqual(otherForms(swarm, typed).map(one => [one.name, one.fires.map(x => [x.low, x.many])]), [['Bee Form', [[10, 10]]]]);
  // An animal's Subattack, and beside it what its Ability makes: more of the same are added to it, small ones stand apart.
  const rhino = bolt(0, 100, 120) + sub(0, 0, 1) + sub(1, 0, 3) + '<Ability name="Normal Ability" attackIndex="0"><Activate x="1">Shoot</Activate></Ability>'
    + '<Ability name="Rhino Form" attackIndex="1"><Activate x="1">Shoot</Activate>' + throws(2, 'type="0x11"') + throws(2, 'type="0x11"') + throws(1, 'type="0x10"') + '</Ability>';
  assert.deepEqual(otherForms(rhino, typed).map(one => one.fires.map(x => [x.low, x.many])), [[[100, 4], [10, 4]]]);
  // An item whose first Ability throws nothing of its own is read as it was; a plain Shoot throws what the item says.
  assert.deepEqual(castOf(shot(100, 120) + throws(6, 'type="0x11"'), typed), { shots: 6, from: 50 });
  assert.equal(castOf(shot(100, 120) + '<Activate x="1">Shoot</Activate>', typed), undefined);

  // The correction of the published files touches only what this client and they agree on.
  const { reread } = require('../tools/refresh-casts');
  const record = { fires: shotOf(cube), cast: { shots: 4, from: 50, dmg: 2, more: 0.1, stat: 'ATT' } };
  assert.equal(reread(record, cube, typed).cast.shots, 12);
  assert.equal(reread({ ...record, cast: castOf(cube, typed) }, cube, typed), null, 'once is enough');
  assert.match(reread({ ...record, cast: { ...record.cast, dmg: 3 } }, cube, typed).why, /dmg 3/);
  assert.match(reread({ ...record, fires: [{ ...record.fires[0], high: 130 }] }, cube, typed).why, /its shot/);
  assert.match(reread({ ...record, forms: [{ name: 'Bee Form', fires: [{ low: 1, high: 2 }] }] }, cube, typed).why, /Bee Form/);
}

/* ---------------- the ability a second counts every bolt ---------------- */
const t = require('./theory-harness')({}, raw, true), byName = new Map(raw.items.map(one => [one.name, one]));
{
  t.setGearInfo(new Map(Object.entries(JSON.parse(read('web/assets/index/gear-effects.json')).items)));   // the Trick Star's price is there
  const stats = { att: 75, def: 20, dex: 50, wis: 80 }, cast = (name, gap) => t.abilityRate(byName.get(name), stats, 50, null, 100, 1, 0, gap);
  for (const [name, many] of [['Silken Sigil', 3], ['Jurassic Sigil', 2], ['Mechraptor Sigil', 2], ['Sigil of the Rhino', 1], ['Trick Star', 2]]) {
    const got = cast(name);
    assert.equal(got.many, many, name + ' throws ' + many);
    assert(Math.abs(got.dps - got.each * many / got.every) < 1e-9, name + ': what each lands for, times how many');
  }
  // Bolts of another kind land for what they do, not for what the first one does: 650–750 and two of 220–300; two of 680–720 and four bees.
  for (const [name, many, each, beside, theirs] of [['Hyper Sigil', 16, 125 - 50, 0, 0], ['Crystalline Sigil', 1, 700 - 50, 2, 260 - 50], ['Swarmlord\'s Sigil', 2, 700 - 50, 4, 120 + 25 * 2.25 - 50]]) {
    const got = cast(name), [bolts] = got.hits.list;
    assert.deepEqual([got.many, got.each], [many, each + (name === 'Hyper Sigil' ? 15 * 2.5 : 0)], name);
    assert.deepEqual(bolts ? [bolts.count, bolts.each] : [0, 0], [beside, theirs], name + ' beside its own');
    assert(Math.abs(got.dps * got.every - got.each * many - beside * theirs) < 1e-9, name + ' in all');
  }
  // Eighteen degrees apart, six tiles away, only the middle one of the three touches a small target.
  assert.equal(cast('Silken Sigil', { d: 6, gap: 5.6, radius: 0.4 }).many, 1);
}

/* ---------------- how many leave, beside the damage of the first ---------------- */
const slice = sourceSlice(read('web/fiches-c.js'), 'web/fiches-c.js');
const card = vm.runInNewContext('(() => {' + slice('  const channelsOf = r =>', '  function cycleOf(')
  + slice('  const shotsOf = r =>', '  const peersMemo =').replace(/^\s*const rateOf = .*$/m, 'const rateOf = r => ownRate(r, channelsOf(r)[0]);')
  + ' const n = v => v.toLocaleString(\'en-US\'); return { shotsSay, rateSay, castSay, inHand }; })()');
const effects = JSON.parse(read('web/assets/index/gear-effects.json')).items;
for (const [name, said] of [['Hyper Sigil', '16 shots · 2,000 in all'], ['Swarmlord\'s Sigil', '2 shots +4 others · 1,880 in all'], ['Crystalline Sigil', '1 shot +2 others · 1,220 in all'],
  ['Silken Sigil', '3 shots · 1,005 in all'], ['Sigil of the Rhino', ''], ['Huntsman\'s Volley', '1 shot +21 others · 2,890 in all'], ['Wandering Souls Spell', '6 shots · 2,535 in all']]) {
  assert.equal(card.castSay(card.inHand(items.get(name), (effects[name] || {}).procs)), said, name + ' on its card');
}
for (const [name, form, low, said] of [['Sigil of the Rhino', 'Rhino Form', 1140, '1 shot +4 others · 2,920 in all'], ['Sigil of the Reindeer', 'Reindeer Form', 990, '3 shots +4 others · 4,630 in all'],
  ['Crystalline Sigil', 'Golem Form', 650, '3 shots +4 others · 3,140 in all'], ['Swarmlord\'s Sigil', 'Bee Form', 680, '4 shots +10 others · 4,000 in all'], ['Silken Sigil', 'Spider Form', 285, '6 shots · 2,010 in all'],
  ['Hyper Sigil', 'Cube Form', 115, '16 shots · 2,000 in all']]) {
  const [animal] = items.get(name).forms;
  assert.deepEqual([animal.name, animal.fires[0].low, card.castSay(animal.fires)], [form, low, said], name + '\'s animal on its card');
}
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

// An ability's count is on what it does, not on its projectile: Theory's slot says it as the Index does.
for (const [name, said] of [['Fire Spray Spell', '16 shots'], ['Primal Arcana', '8 shots'], ["Swarmlord's Sigil", '2 shots'], ['Magic Quiver', '2 shots'], ['Bottled Medusozoan', '']]) {
  assert.equal(t.firesAtOnce(byName.get(name)), said, name + ' in Theory');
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

/* ---------------- a boss is one object in the Index and in Theory ---------------- */
const { settle, boutOf, asBout } = require('../tools/index-fights');
const { pick } = require('../tools/index-rows');
{
  const cast = { heroes: new Set(['shell king']), encounters: new Set() };
  const told = (alias, hp, labels, extra) => ({ id: 'enemy:' + (extra.name || 'Kraken') + (extra.said ? '#' + alias : ''), kind: 'enemy', name: 'Kraken', alias, hp, def: 30, labels, ...extra });
  const run = list => {
    const records = new Map(list.map(one => [one.id, one]));
    const facts = one => ({ id: one.alias, name: one.name, hp: one.hp, def: one.def, labels: one.labels });
    const out = settle(records, list.map(one => boutOf(facts(one), cast)).filter(Boolean), (one, role) => asBout(facts(one), role));
    return { out: out.map(one => [one.id, one.hp, one.variant]), doors: list.filter(one => one.fight).map(one => one.id) };
  };
  // The one the row is, and the harder copy beside it by name; not the weaker, the unlabelled nor Halloween's.
  const row = 'enemy:Kraken', copy = (alias, hp, labels) => told(alias, hp, labels, { said: 'Kraken (' + alias + ')', folded: row });
  assert.deepEqual(run([told('kr', 20000, ['BOSS'], {}), copy('hard', 80000, ['BOSS']), copy('weak', 5000, ['BOSS']),
    copy('shell', 300000, ['ENEMY']), copy('Infested Kraken', 90000, ['BOSS']), copy('twin', 80000, ['BOSS'])]),
  { out: [['hard', 80000, 'hard'], ['kr', 20000, undefined]], doors: [row, 'enemy:Kraken#hard'] });
  // A row with no life to fight leaves the choice as it was: the most life there is.
  assert.deepEqual(run([told('husk', undefined, ['BOSS'], {}), copy('a', 5000, ['BOSS']), copy('b', 9000, ['BOSS'])]),
    { out: [['b', 9000, undefined]], doors: [row] });
  // A hero's shell is no harder copy of it.
  const king = { name: 'Shell King' };
  assert.deepEqual(run([told('body', 5000, [], king), told('shell', 300000, ['BOSS'], { ...king, said: 'Shell King (shell)', folded: 'enemy:Shell King' })]).out, [['body', 5000, undefined]]);

  // The row a person chose, the untouchable shell: the card keeps it, the fight is with the body.
  assert.deepEqual(run([told('shell', 300000, [], king), told('body', 5000, [], { ...king, said: 'Shell King (body)', folded: 'enemy:Shell King' })]),
    { out: [['body', 5000, undefined]], doors: ['enemy:Shell King'] });
  // A rework's New object carries the row; when it is a part the client labels no boss, the fight stays with the creature.
  const part = (alias, hp, boss) => ({ id: 'enemy:Wyrm#' + alias, kind: 'enemy', name: 'Wyrm', alias, hp, def: 30, boss, labels: boss ? ['BOSS'] : [] });
  assert.equal(pick([part('Wyrm Head', 36000, 1), part('New Wyrm Body', 8000)]).alias, 'New Wyrm Body');
  assert.deepEqual(run([part('New Wyrm Body', 8000), { ...part('Wyrm Head', 36000, 1), said: 'Wyrm (Head)', folded: 'enemy:Wyrm#New Wyrm Body' }]).out, [['Wyrm Head', 36000, undefined]]);
}
{
  const records = new Map(index.records.map(one => [one.id, one])), offered = index.views.theory.bosses.map(id => records.get(id));
  const rows = new Map(index.records.filter(one => one.kind === 'enemy' && !one.folded).map(one => [one.name, one]));
  // Decided by the pictures on 2026-11-16 (tools/validation-review.json): these two cards show the shell and the New body, not what is hit.
  const shown = new Set(['Ghost King', 'Rock Dragon']);
  assert.equal(new Set(raw.bosses.map(one => one.name)).size, raw.bosses.length, 'a saved build finds one boss by its name');
  assert.equal(raw.bosses.length, offered.length);
  for (const one of raw.bosses) {
    const row = rows.get(one.base || one.name);
    if (!row) continue;                                    // folded under a namesake spelled otherwise
    assert(row.fight, one.name + ' has "Fight it" on its card');
    if (one.base) {
      const own = offered.find(record => record.name === one.base && record.said === one.name);
      assert(own && own.fight && own.hp === one.hp && own.said === one.base + ' (' + own.variant + ')', one.name + ' is the object whose card has that name');
      assert(one.hp > row.hp, one.name + ' is a harder copy');
    } else if (row.hp >= 1000 && !shown.has(one.name)) assert.deepEqual([one.hp, one.def], [row.hp, row.def || 0], one.name + ' has the life its card says');
  }
  const life = name => { const one = raw.bosses.find(boss => boss.name === name); return one && [one.hp, one.def]; };
  assert.deepEqual([life('Ghost King'), life('Oryx the Mad God'), life('Davy Jones'), life('Rock Dragon')], [[5000, 7], [80000, 45], [26250, 35], [36000, 50]]);
  // Every boss kept by the name it had: the plain ones are all still offered.
  assert.deepEqual([life('Cube God'), life('Cube God (Rework)')], [[16000, 40], [60000, 40]]);
}

/* ---------------- and so it is on the map ---------------- */
{
  const page = read('web/assets/atlas/index.html');
  const cast = JSON.parse(/const INDEX_ART = (\{.*\});/.exec(page)[1]).cast, rebuilt = ': run node tools/realm-atlas-build.js --page-only --publish';
  const records = new Map(index.records.map(one => [one.id, one]));
  const atlas = JSON.parse(read('web/assets/atlas/atlas.json')), bound = JSON.parse(read('web/assets/atlas/combat.json')).landmarkBindings;
  const byType = new Map();
  for (const one of index.records) if (one.kind === 'enemy' && one.from && (!byType.has(Number(one.from[1])) || !one.id.includes('#'))) byType.set(Number(one.from[1]), one);
  for (const zone of atlas.zones) for (const said of [...(zone.encounters || []), ...(zone.heroes || [])]) {
    const now = { ...said, ...cast[said.name] }, one = records.get(now.id) || byType.get(Number(bound[said.name]));
    if (!said.hp || !one || !one.hp) continue;
    assert.deepEqual([now.hp, now.def || 0], [one.hp, one.def || 0], now.name + ' has another life on the map than on its card' + rebuilt);
    assert.equal(now.name.replace(/\W/g, '').toLowerCase(), one.name.replace(/\W/g, '').toLowerCase(), said.name + ' has another name on the map than on its card' + rebuilt);
  }
}

/* ---------------- a creature the game retired is not named for the one it plays ---------------- */
{
  const enrichment = JSON.parse(read('data/Index/realmeye-enrichment.json')), wiki = JSON.parse(read('data/Index/wiki.json'));
  const { pages, slugs } = require('../tools/reworked.json'), held = new Set(index.records.map(one => one.id));
  const joined = new Set(wiki.page.map(([id]) => wiki.ids[id]));
  for (const [was, now] of Object.entries(pages)) {
    if (!held.has(now)) continue;
    assert(!joined.has(was) && !(enrichment.records[was] || { pages: [] }).pages.length, was + ' still has the page of ' + now);
  }
  for (const [page, id] of Object.entries(slugs)) if (held.has(id) && enrichment.pageIndex[page]) assert.deepEqual(enrichment.pageIndex[page], [id], page);
}

/* ---------------- the published Index keeps its bytes ---------------- */
assert.equal(indexJson.stringify({ b: 1e-6, a: { 11: 1, 2: 0.25, x: [null, 'é'] } }), '{"b":1e-06,"a":{"11":1,"2":0.25,"x":[null,"é"]}}\n');
indexJson.parse(read('data/Index/index.json'));

console.log('Figures two tools share: forms, bolts, rates, counts and lives agree.');
