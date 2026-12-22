'use strict';
/*
 * What a weapon fires once an enchantment changes it.
 *
 * The client names one sub-attack of an object for each change, says which of
 * the weapon's it replaces or that it comes on top, and gives each its own
 * damage, count, rate and bursts. The figures here are worked out by hand from
 * client-data/Enchantments.xml and the object XML, at 75 ATT and 75 DEX with
 * nothing in the way: a shot lands for twice its roll (0.5 + 75/50), and a
 * weapon at 100% rate fires 1.5 + 6.5 = 8 times a second.
 */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const { enchantShots } = require('../tools/extract-index-mechanics');
const { refresh, objection } = require('../tools/refresh-enchant-shots');
const { shotKinds } = require('../web/engine');
const TheoryEngine = require('../web/theory-engine');
const { sourceSlice } = require('./source-slice');
const near = (got, want, why) => assert(Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)), `${why}: ${got} is not ${want}`);

/* ---------------- reading the client ---------------- */
const shot = (id, low, high, more = '') => `<Projectile id="${id}"><Speed>100</Speed><MinDamage>${low}</MinDamage><MaxDamage>${high}</MaxDamage><LifetimeMS>600</LifetimeMS>${more}</Projectile>`;
const objects = new Map(Object.entries({
  // Consuming Void's object: a massive slow shot, and two small ones at the full pace.
  Void: shot(0, 700, 800) + shot(1, 40, 60)
    + '<Subattack index="0" projectileId="0"><NumProjectiles>1</NumProjectiles><RateOfFire>0.15</RateOfFire></Subattack>'
    + '<Subattack index="1" projectileId="1"><NumProjectiles>2</NumProjectiles><RateOfFire>1</RateOfFire></Subattack>',
  // One object for several weapons, as the Paths and Buzzing Bullets have.
  Shared: shot(4, 10, 20) + shot(9, 80, 80, '<ArmorPiercing/>')
    + '<Subattack index="2" projectileId="4"><NumProjectiles>3</NumProjectiles><RateOfFire>0.7</RateOfFire></Subattack>'
    + '<Subattack index="5" projectileId="9"><NumProjectiles>1</NumProjectiles><RateOfFire>1</RateOfFire><BurstCount>4</BurstCount><BurstDelay>1.8</BurstDelay><BurstMinDelay>0.8</BurstMinDelay></Subattack>',
  // A combo: a punch, a pause, two punches at once, a heavy one. And a blank.
  Combo: shot(0, 300, 400) + shot(1, 975, 1350) + shot(2, 0, 0)
    + '<Subattack index="0" projectileId="0"><RateOfFire>0.65</RateOfFire>'
    + '<ProjectilePattern projectileId="0"><NumProjectiles>1</NumProjectiles></ProjectilePattern><ProjectilePattern projectileId="2"><NumProjectiles>0</NumProjectiles></ProjectilePattern>'
    + '<ProjectilePattern projectileId="0"><NumProjectiles>2</NumProjectiles></ProjectilePattern><ProjectilePattern projectileId="1"><NumProjectiles>1</NumProjectiles></ProjectilePattern></Subattack>'
    + '<Subattack index="1" projectileId="2"><NumProjectiles>1</NumProjectiles><RateOfFire>0.0001</RateOfFire></Subattack>',
  // Fractured Blade's splinters leave from three tiles ahead; Bone Claws' claw bleeds.
  Ahead: shot(0, 30, 45) + shot(1, 70, 105, '<ConditionEffect duration="3" bleedDamage="30">Bleeding</ConditionEffect>')
    + '<Subattack index="0" projectileId="0"><NumProjectiles>1</NumProjectiles><PosOffset>0,3</PosOffset><RateOfFire>1</RateOfFire></Subattack>'
    + '<Subattack index="1" projectileId="1"><NumProjectiles>1</NumProjectiles><PosOffset>0.5,0</PosOffset><RateOfFire>0.7</RateOfFire></Subattack>'
}).map(([id, body]) => [id, { id, body }]));
const said = mutators => enchantShots(mutators, objects);
const brief = part => [part.how, part.at, part.shots.map(one => [one.many, one.low, one.high, one.rate])];

{
  const read = said('<SetSubAttack subAttackIndex="0" subAttackObject="Void">0</SetSubAttack><AddSubAttack subAttackIndex="1" subAttackObject="Void">1</AddSubAttack>');
  assert.deepEqual(read.map(brief), [['set', 0, [[1, 700, 800, 0.15]]], ['add', undefined, [[2, 40, 60, 1]]]], 'each names one sub-attack and has its own rate');
  // The attribute is the object's sub-attack, the text the weapon's.
  const shared = said('<SetSubAttack subAttackIndex="2" subAttackObject="Shared">1</SetSubAttack><AddSubAttack subAttackIndex="5" subAttackObject="Shared">5</AddSubAttack>');
  assert.deepEqual(shared.map(brief), [['set', 1, [[3, 10, 20, 0.7]]], ['add', undefined, [[1, 80, 80, 1]]]]);
  assert.equal(shared[1].shots[0].pierce, true);
  assert.deepEqual(shared[1].shots[0].burst, { many: 4, wait: 1.8, rush: 0.8 });
  assert.equal(shared[0].shots[0].burst, undefined, 'the bursts of the other sub-attack are not its own');
  const [combo, blank] = said('<SetSubAttack subAttackIndex="0" subAttackObject="Combo">0</SetSubAttack><SetSubAttack subAttackIndex="1" subAttackObject="Combo">1</SetSubAttack>');
  assert.deepEqual(brief(combo), ['set', 0, [[0.75, 300, 400, 0.65], [0.25, 975, 1350, 0.65]]], 'three light and one heavy over four steps');
  assert.deepEqual(blank.shots.map(one => one.high), [0], 'the blank keeps its place');
  const [splinter, claw] = said('<AddSubAttack subAttackIndex="0" subAttackObject="Ahead">0</AddSubAttack><SetSubAttack subAttackIndex="1" subAttackObject="Ahead">0</SetSubAttack>').map(one => one.shots[0]);
  assert.deepEqual([splinter.ahead, splinter.reach, splinter.conditions], [3, 6, undefined], 'where it starts, and how far it flies from there');
  assert.equal(claw.ahead, undefined, 'a shot beside the fighter is not ahead of him');
  assert.deepEqual(claw.conditions, [{ on: 'hit', effect: 'Bleeding', target: 'enemy', duration: '3', bleedDamage: '30' }]);
  assert.equal(said('<Nothing/>'), undefined);
  assert.equal(said('<SetSubAttack subAttackIndex="3" subAttackObject="Void">0</SetSubAttack>'), undefined, 'a sub-attack the object does not have');
}

/* ---------------- the figures, by hand ---------------- */
const catalogue = JSON.parse(read('data/TheoryCraft/theorycraft.json'));
const weapon = name => catalogue.items.find(one => one.name === name);
const enchant = id => catalogue.enchants.find(one => one.id === id);
const full = { att: 75, dex: 75 };
const fired = (name, ...ids) => TheoryEngine.weaponRate(weapon(name), full, 0, null, ids.flatMap(id => enchant(id).sub));
const HAND = [
  // 750 x2 x8 x15%, and 2 of 50 x2 x8.
  ['Void Blade', 'CONSUMING_VOID', 1800 + 1600],
  // Six of 60, x2, at 65% of 8.
  ['Staff of Extreme Prejudice', 'ARTIFICIAL_CORE', 6 * 120 * 5.2],
  // 87.5 x2 at 70%, set and added.
  ['Bone Dagger', 'BONE_CLAWS', 2 * 175 * 5.6],
  ['Crystal Sword', 'FRACTURED_BLADE', 420 * 8 + 2 * 75 * 8],
  // 207.5 at the full pace, 42.5 at one and a half times it.
  ['Chocsicle', 'MOLECULAR_BLADE', 415 * 8 + 85 * 12],
  ['Demon Blade', 'AWAKENED_DEMON_BLADE', 2 * 230 * 8 + 230 * 8],
  // Fourteen steps: 3 of 350, 5 of 400 and 1 of 1162.5, at 65%.
  ['The Right Hook', 'BAR_BRAWLER', (3 * 700 + 5 * 800 + 2325) / 14 * 5.2],
  // The slash (115-170) goes on; the lunge is 300 at 33%.
  ['Arcane Rapier', 'SPELLSWORD_MASTERY', 285 * 8 + 600 * 8 * 0.33],
  // Beside the Leaf Bow's own shots: two of 25 in bursts of 4 every 0.8 s, so 5 a second.
  ['Leaf Bow', 'SWARM_TREE_WRATH', 3304 + 2 * 50 * 5],
  // One of 80 in the same bursts - 60 on the Leaf Bow, which has its own sub-attack.
  ['Ashen Talon', 'BUZZING_BULLETS_STINGER', 2688 + 160 * 5],
  ['Leaf Bow', 'BUZZING_BULLETS_LEAF_BOW', 3304 + 120 * 5],
  // One, two, three, two of 15: two on average, at 125%.
  ['Arctic Bow', 'CORAL_VOLLEY', 3400 + 2 * 30 * 10],
  ["Cupid's Bow", 'VALENTINES_ADONIS_SHOT_BOW', 2880 + 120 * 4],
  ["Cupid's Bow", 'VALENTINES_APHRODITE_SHOT_BOW', 2880 + 160 * 4],
  ['Bow of Nightmares', 'HALLOWEEN_WEAPON_SOUL_COLLECTOR', 2880 + 130 * 3.6],
  // A swap of the single shot.
  ['Bow of the Morning Star', 'AWAKENED_DOOM_BOW', 2222 * 8 * 0.18],
  ['Acidic Slasher', 'AWAKENED_ACIDIC_SLASHER', 750 * 8 * 0.66],
  ['Neo Acidic Slasher', 'AWAKENED_NEO_ACIDIC_SLASHER', 1350 * 8 * 0.44],
  // The Paths share an object, so each weapon has its own numbers in it.
  ["Aspirant's Staff", 'PATH_OF_THE_MAGUS_STAFF', 2 * 60 * 8 + 700 * 8 * 0.33],
  ["Aspirant's Bow", 'PATH_OF_THE_SNIPER_BOW', 620 * 8 * 0.4 + 2 * 100 * 8 * 0.8],
  ["Aspirant's Dagger", 'PATH_OF_THE_MAGUS_DAGGER', 235 * 6 + 275 * 6],
  ["Aspirant's Sword", 'PATH_OF_THE_SWIFTBLADE_SWORD', 330 * 14],
  ["Aspirant's Blade", 'PATH_OF_THE_MAGUS_KATANA', 220 * 8 + 2 * 180 * 4]
];
for (const [name, id, dps] of HAND) near(fired(name, id).dps, dps, `${name} with ${id}`);
// Snowflakes that slow and hurt nobody.
near(fired('Aurora Tachi', 'ORYXMAS_FROZEN_BLAST').dps, fired('Aurora Tachi').dps, 'Frozen Blast');
// Armour is taken off each shot by itself, and not off the ones that ignore it: 1500 - 50 and 100 - 50; 120 through anything.
near(TheoryEngine.weaponRate(weapon('Void Blade'), full, 50, null, enchant('CONSUMING_VOID').sub).dps, 1450 * 1.2 + 2 * 50 * 8, 'Consuming Void against 50 armour');
near(TheoryEngine.weaponRate(weapon('Staff of Extreme Prejudice'), full, 50, null, enchant('ARTIFICIAL_CORE').sub).dps, 3744, 'Artificial Core against 50 armour');
// From 7.5 tiles the big shot (9.1) arrives and the two small ones (6) do not.
near(TheoryEngine.weaponRate(weapon('Void Blade'), full, 0, null, enchant('CONSUMING_VOID').sub, null, 7.5).dps, 1800, 'Consuming Void from a distance');
{
  // Fractured Blade: the blade gets to 5 tiles; its splinters start 3 ahead and fly 1.8, so they are past what stands nearer.
  const at = (d, radius) => TheoryEngine.weaponRate(weapon('Crystal Sword'), full, 0, null, enchant('FRACTURED_BLADE').sub, null, { d, radius, gap: Math.max(0, d - radius) }).dps;
  near(at(1, 0.5), 3360, 'the splinters are past it');
  near(at(3, 0.5), 3360 + 1200, 'where they split');
  near(at(5.2, 0.5), 3360 + 1200, 'at 4.7 tiles they still land');
  near(at(5.4, 0.5), 3360, 'at 4.9 tiles the blade alone does');
  near(at(1, 2), 3360 + 1200, 'a target two tiles wide reaches out to them');
  near(at(0, 0.5), 3360 + 1200, 'with no distance chosen every shot lands');
}
{
  // "MultiplyRateOfFire" and "MultiplyMinDamage" name every sub-attack (-1): the shots an enchantment gives get them too.
  const by = { dmg: 1.1, rate: 1.2, life: 1, fast: 1 };
  near(TheoryEngine.weaponRate(weapon('Void Blade'), full, 0, by, enchant('CONSUMING_VOID').sub).dps, 3400 * 1.1 * 1.2, 'scaled');
  // What an enchantment adds leaves the weapon's own pace alone, for whatever goes off "on shooting".
  const bow = fired("Cupid's Bow", 'VALENTINES_ADONIS_SHOT_BOW');
  assert.equal(bow.rate, fired("Cupid's Bow").rate);
  assert.equal(fired("Cupid's Bow").fires, undefined);
  assert.deepEqual(bow.fires.at(-1), { each: 120, many: 1, hits: 1, often: 4, turn: false });
}

/* ---------------- how it is said ---------------- */
const kinds = id => shotKinds(enchant(id).sub).map(kind => [kind.set, kind.many, kind.shots.map(one => [one.low, one.high])]);
assert.deepEqual(kinds('CONSUMING_VOID'), [[true, 1, [[700, 800]]], [false, 2, [[40, 60]]]]);
assert.deepEqual(kinds('ARTIFICIAL_CORE'), [[true, 6, [[50, 70]]]], 'six alike are one kind');
assert.deepEqual(kinds('AWAKENED_DEMON_BLADE'), [[true, 3, [[105, 125]]]]);
assert.deepEqual(kinds('ORYXMAS_FROZEN_BLAST'), []);
assert.equal(kinds('BAR_BRAWLER').length, 1, 'a combo is one kind, and its blank none');
{
  const t = require('./theory-harness')({}, catalogue, true);
  assert.deepEqual([...t.doesEnch(enchant('CONSUMING_VOID'))], ['shoots 700-800 at 15% rate', 'adds 2 x 40-60']);
  assert.deepEqual([...t.doesEnch(enchant('ARTIFICIAL_CORE'))], ['shoots 6 x 50-70 at 65% rate']);
  assert.equal([...t.doesEnch(enchant('SPELLSWORD_MASTERY'))].at(-1), 'attack 2 shoots 300 at 33% rate', 'the lunge alone is replaced');
  assert.deepEqual([...t.doesEnch(enchant('CORAL_VOLLEY'))], ['+5 DEX', 'adds 1/2/3/2 x 10-20 at 125% rate']);
  assert.deepEqual([...t.doesEnch(enchant('BAR_BRAWLER'))], ['+15% of bonus VIT as ATT', 'shoots 300-400/350-450/975-1350 in a combo at 65% rate']);
}

/* ---------------- what the shots put on whom they hit ---------------- */
{
  const t = require('./theory-harness')({}, catalogue, true), [free, never] = catalogue.bosses.filter(one => !one.base).map(one => one.name);
  t.setStatusInfo({ byName: new Map(), immune: new Map([[never, new Set(['Bleeding'])]]) });
  const bleed = (name, id, boss = free, range = 0) => {
    const state = t.fresh(catalogue.classes.find(one => one.slots.includes(weapon(name).slot)).name);
    Object.assign(state, { boss, range, gear: { ...state.gear, weapon: { name, slots: 4, ench: [null, id, null, null] } } });
    const got = t.numbersFor(state, 0);
    near(got.total, got.gun.dps + got.spell.dps + got.bleed, 'the bleeding is in the total');
    return got.bleed;
  };
  assert.equal(bleed('Bone Dagger', null), 0);
  assert.equal(bleed('Bone Dagger', 'BONE_CLAWS'), 30, 'two claws, one bleeding');
  assert.equal(bleed('Poison Fang Dagger', 'AWAKENED_POISON_FANG_DAGGER'), 12);
  assert.equal(bleed('Bone Dagger', 'BONE_CLAWS', never), 0, 'a target that cannot bleed');
  assert.equal(bleed('Bone Dagger', 'BONE_CLAWS', free, 10), 0, 'claws that do not get there');
}

/* ---------------- the Enchant tool counts the same ---------------- */
(async () => {
  const state = {}, slice = sourceSlice(read('web/app.js').replace(/\r\n/g, '\n'), 'web/app.js');
  const box = { state, TheoryEngine, console, BUNDLE: { sources: { theoryText: read('data/TheoryCraft/theorycraft.json') } }, TIER_NUMERAL: ['', 'I', 'II', 'III', 'IV'] };
  const tool = new Function(...Object.keys(box), slice('const ITEM_OPTIMIZER_OF_STAT', 'function itemOptimizerFits(') + '\nreturn { load: loadItemOptimizerTheory, score: itemOptimizerScore, stats: itemOptimizerStats };')(...Object.values(box));
  state.theory = await tool.load();
  const figure = (name, ...names) => tool.score('dps', state.theory.byItem.get(name), names);
  // It counts what the item and its enchantment add to 75 and 75; where that is nothing, the figures are the ones above.
  const same = HAND.filter(([name, id]) => { const adds = tool.stats(state.theory.byItem.get(name), [enchant(id).name]); return !adds.att && !adds.dex; });
  assert(same.length >= 10, 'only ' + same.length + ' to compare');
  for (const [name, id, dps] of same) near(figure(name, enchant(id).name), dps, `Enchant: ${name} with ${id}`);
  // Void Blade costs 5 DEX: 70 of it is 7.5667 shots a second.
  near(figure('Void Blade', 'Consuming Void'), 3400 / 8 * (1.5 + 6.5 * 70 / 75), 'Enchant: Consuming Void');
  // One name on many pieces of gear, and an armour takes the one that fires nothing.
  near(figure('Aspirant\'s Hide', 'Path of the Magus') / figure('Aspirant\'s Hide'), 1, 'the Path of the Magus on armour');

  /* ---------------- the enchantment's card ---------------- */
  {
    const { run } = require('./fiches-harness');
    const { extras } = run({ bundle: {}, answer: () => Promise.reject(new Error('no file here')), dataModule: read('web/engine.js') + '\n' + read('web/fiches-data.js') });
    const rows = id => [...extras.enchantFires(enchant(id))], card = id => rows(id).map(one => [one.title, one.damage.replace(/<[^>]*>/g, ''), one.how]);
    assert.equal(rows('BAR_BRAWLER')[0].damage, '3 × <span class="fc2-range">300–400</span>', 'a range is kept on one line');
    assert.match(read('web/fiches-c.css'), /\.fc2-range \{ white-space: nowrap; \}/);
    assert.deepEqual(card('SPELLSWORD_MASTERY').map(one => one.slice(0, 2)), [['Fires instead of its second attack', '300']], 'the slash goes on');
    assert.deepEqual(card('FRACTURED_BLADE')[1], ['Fires as well', '2 × 30–45', 'at 100% rate of fire · ignores defense · from 3 to 4.8 tiles away']);
    assert.deepEqual(card('CONSUMING_VOID'), [['Fires instead', '700–800', 'at 15% rate of fire · hits multiple targets · 9.1 tiles'], ['Fires as well', '2 × 40–60', 'at 100% rate of fire · 6 tiles']]);
    assert.deepEqual(card('BAR_BRAWLER').map(one => one[1]), ['3 × 300–400', '5 × 350–450', '1 × 975–1,350'], 'the nine shots of its cycle');
    assert.deepEqual(card('SWARM_TREE_WRATH'), [['Fires as well', '2 × 25', 'in bursts of 4 · at 100% rate of fire · ignores defense · 7 tiles']]);
    assert.deepEqual(card('ORYXMAS_FROZEN_BLAST'), []);
  }

  /* ---------------- the refresh of the published Index ---------------- */
  {
    const sub = said('<SetSubAttack subAttackIndex="0" subAttackObject="Void">0</SetSubAttack>'), all = shots => [{ how: 'set', shots }];
    const [big] = sub[0].shots, small = said('<AddSubAttack subAttackIndex="1" subAttackObject="Void">1</AddSubAttack>')[0].shots[0];
    assert.equal(objection(all([big, small]), sub), '');
    assert.match(objection(all([{ ...big, high: 900 }]), sub), /does not have/);
    assert.match(objection([{ how: 'add', shots: [big] }], sub), /other sub-attacks/);
    const poison = { on: 'hit', effect: 'Bleeding', target: 'enemy', duration: '4.0', bleedDamage: '12' }, bleeds = [{ ...sub[0], shots: [{ ...big, conditions: [poison] }] }];
    assert.match(objection(all([big]), bleeds), /no object of the Index inflicts/, 'a status is not taken on the word of one client');
    const known = JSON.stringify({ records: [{ conditions: [{ ...poison, projectile: '0' }] }, { about: 'Boom', clientId: 'X', fits: 'WEAPON', kind: 'enchant', sub: all([{ ...big }]) }] });
    const biter = new Map([['Void', { id: 'Void', body: objects.get('Void').body.replace('</LifetimeMS>', '</LifetimeMS><ConditionEffect duration="4.0" bleedDamage="12">Bleeding</ConditionEffect>') }]]);
    const text = '<Enchantment id="X"><Description>Boom</Description><CompatibleWithItemLabels>WEAPON</CompatibleWithItemLabels><Mutators><SetSubAttack subAttackIndex="0" subAttackObject="Void">0</SetSubAttack></Mutators></Enchantment>';
    assert.deepEqual(JSON.parse(refresh(known, text, biter).text).records[1].sub[0].shots[0].conditions, [poison]);
    const index = JSON.stringify({ records: [{ about: 'Boom', clientId: 'X', fits: 'WEAPON', kind: 'enchant', sub: all([big, small]) }] }) + '\n';
    const client = (about, fits = 'WEAPON') => `<Enchantment id="X"><Description>${about}</Description><CompatibleWithItemLabels>${fits}</CompatibleWithItemLabels><Mutators><SetSubAttack subAttackIndex="0" subAttackObject="Void">0</SetSubAttack></Mutators></Enchantment>`;
    const done = refresh(index, client('Boom'), objects);
    assert.equal(done.changed, 1);
    assert.deepEqual(JSON.parse(done.text).records[0].sub.map(brief), [['set', 0, [[1, 700, 800, 0.15]]]]);
    assert.equal(refresh(done.text, client('Boom'), objects).text, done.text, 'a second run changes nothing');
    assert.throws(() => refresh(index, client('Bang'), objects), /does not say/);
    assert.throws(() => refresh(index, '', objects), /not in this client/);
  }

  /* ---------------- every one of them, against the client itself ---------------- */
  const oracle = require('./theory-oracle');
  let pairs = 0;
  if (oracle.available()) {
    const bodies = oracle.load(), { tag, CLIENT } = require('../tools/client-objects');
    const mutators = new Map([...fs.readFileSync(path.join(CLIENT, 'Enchantments.xml'), 'utf8').matchAll(/<Enchantment id="([^"]+)"[^>]*>([\s\S]*?)<\/Enchantment>/g)].map(m => [m[1], m[2]]));
    const labels = said => String(said || '').split(',').map(one => one.trim()).filter(Boolean);
    const bodyOf = new Map([...bodies].map(([id, body]) => [tag(body, 'DisplayId') || id, body]));
    for (const one of catalogue.enchants) {
      if (!one.sub || !mutators.has(one.id)) continue;
      for (const item of catalogue.items) {
        const body = bodies.get(item.name) || bodyOf.get(item.name);
        if (item.hand !== 'weapon' || !item.shots || !body || !labels(one.fits).every(label => labels(item.labels).includes(label))) continue;
        for (const [att, dex, def] of [[75, 75, 0], [50, 30, 40]]) {
          const want = oracle.dps(oracle.enchantedChannelsOf(body, mutators.get(one.id), bodies), att, dex, def);
          const got = TheoryEngine.weaponRate(item, { att, dex }, def, null, one.sub).dps;
          assert(Math.abs(got - want) <= 0.002 * want, `${item.name} with ${one.id} at ${att}/${dex} against ${def}: ${got} is not ${want}`);
        }
        pairs++;
      }
    }
    assert(pairs > 90, 'only ' + pairs + ' weapon and enchantment pairs were checked');
  }
  console.log(`Enchantment shot tests passed (${HAND.length} figures by hand; ${pairs ? pairs + ' pairs against the client' : 'no client data here'}).`);
})().catch(error => { console.error(error); process.exit(1); });
