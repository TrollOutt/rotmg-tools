'use strict';
const assert = require('assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, 'web/training', file), 'utf8');
const { readTrainingCatalog, projectTraining } = require('../tools/training-catalog');
const catalog = readTrainingCatalog(root);
const combat = require('../web/training/index-combat');
const { Game: Base } = require('../web/training/engine').createEngine({ walls: [], water: [], tendrils: [], shades: [] });
class Quiet extends Base { shootTendril() {} }
const Game = combat.createGame(Quiet, catalog);
const options = { hp: 1000, def: 43, spd: 57, chases: 100, classId: 'class:Paladin' };
const hit = (g, dmg = 2) => g.onHit({ dmg, kind: 'ab', hit: false });

// Every projected item: compatible slot, no worn stats, no protection at start,
// real trigger/strict thresholds, every active tick, first expired tick and cooldown.
for (const item of catalog.equipment) {
  const cl = catalog.classes.find(c => c.slots.includes(item.slot));
  assert(['ability', 'armor', 'ring'].includes(item.hand));
  const g = new Game(42, { ...options, classId: cl.id, swaps: { [item.hand]: item.id } });
  assert.deepEqual([g.maxHp, g.hp, g.def, g.spdStat, g.invuln], [1000, 1000, 43, 57, 0]);
  if (item.simulation === 'manual') {
    g.mana = item.cost - 1; assert(!g.activateAbility());
    g.mana = item.cost; assert(g.activateAbility()); assert.equal(g.mana, 0);
  } else {
    g.hp = 1000 * item.below + item.damageThreshold; hit(g, item.damageThreshold);
    assert.equal(g.activeUntil, 0, item.name + ': strict threshold');
    g.hp = 100; hit(g, item.damageThreshold - 1); assert.equal(g.activeUntil, 0);
    hit(g, item.damageThreshold);
  }
  const duration = Math.round(item.duration * 60), cd = item.cooldown * 60;
  assert.equal(g.activeUntil, duration); assert.equal(g.cooldownUntil[item.id], cd);
  const hp = g.hp;
  for (let t = 0; t < duration; t++) {
    hit(g); assert.equal(g.hp, hp, item.name + ': protects tick ' + t);
    g.tick(0, 0);
  }
  assert.equal(g.healed, 0, item.name + ': no secondary healing');
  hit(g); assert.equal(g.hp, hp - 2); assert.equal(g.activeUntil, duration);
  // Set the clock to each boundary; the longer paths are already exercised by TG2.
  g.frames = g.indexTick = cd - 1;
  if (item.simulation === 'manual') { g.mana = item.cost; assert(!g.activateAbility()); }
  else { hit(g); assert.equal(g.activeUntil, duration); }
  g.frames = g.indexTick = cd;
  if (item.simulation === 'manual') assert(g.activateAbility());
  else hit(g);
  assert.equal(g.activeUntil, cd + duration, item.name + ': ready exactly at cooldown');
}
const armor = catalog.equipment.find(it => it.id === 'item:Heavy Protective Matrix');
const ring = catalog.equipment.find(it => it.hand === 'ring');
const ability = catalog.equipment.find(it => it.hand === 'ability');
const all = { ring: ring.id, armor: armor.id, ability: ability.id };
const g = new Game(42, { ...options, swaps: all });
assert.deepEqual(g.selectedItems.map(it => it.hand), ['ability', 'armor', 'ring']);
g.hp = 150; hit(g);
assert.equal(g.events.length, 2, 'both same-hit procs are evaluated');
assert(g.events[0].text.startsWith(armor.name) && g.events[1].text.startsWith(ring.name));
assert.equal(g.activeUntil, 120, 'overlap takes latest end, never sums');
assert.equal(g.cooldownUntil[armor.id], 10800); assert.equal(g.cooldownUntil[ring.id], 108000);
assert.equal(g.cooldown(ability), 0, 'passive procs do not consume ability cooldown');
assert(g.activateAbility()); assert.equal(g.activeUntil, 132);
const protectedHp = g.hp; hit(g); assert.equal(g.hp, protectedHp);
assert.equal(g.cooldownUntil[armor.id], 10800, 'blocked hits do not retrigger passives');
g.frames = g.indexTick = 10800;
hit(g);
assert.equal(g.cooldownUntil[armor.id], 21600, 'Armor is ready while Ring is still on cooldown');
assert.equal(g.cooldownUntil[ring.id], 108000);
for (const ctl of ['equip', 'unequip', 'useSlot']) assert.equal(g[ctl]('armor', false), false);
assert.deepEqual(g.eq, { armor: false, ring: false, nild: false });
const reordered = combat.createGame(Quiet, { ...catalog, equipment: [...catalog.equipment].reverse() });
assert.deepEqual(new reordered(42, { ...options, swaps: all }).selectedItems, g.selectedItems);
const alone = new Game(42, options); alone.hp = 150; hit(alone);
assert.equal(alone.events.length, 0); assert.equal(alone.activeUntil, 0);
const boosted = new Game(42, { ...options, swaps: { armor: armor.id }, consumableId: 'item:Tincture of Life' });
const unboosted = new Game(42, { ...options, swaps: { armor: armor.id } });
for (const attempt of [boosted, unboosted]) { attempt.hp = 532; hit(attempt); }
assert.equal(boosted.activeUntil, 84, 'hit threshold uses the temporary maximum');
assert.equal(unboosted.activeUntil, 0);
assert.equal(combat.selection(catalog, { swaps: all }).equipment.length, 0, 'no fallback class');
assert.equal(combat.selection(catalog, { classId: 'missing', swaps: all }).character, undefined);

// A weapon with copied, otherwise admissible declarations must not enter the projection.
const index = require('../data/Index/index.json');
const original = index.records.find(r => r.id === ability.id);
const fakeWeapon = { ...original, hand: 'weapon', slot: 1 };
assert.equal(projectTraining({ ...index, records: [...index.records.filter(r => r.kind === 'class'), fakeWeapon] }).equipment.length, 0);

// Minimal settings harness: real UI functions over boxes that only remember what is put in them, and their own storage.
const prefix = 'rotmg:training:patience:';
function settings(saved, version = 'v2') {
  const storage = new Map(saved ? [[prefix + 'settings:' + version, JSON.stringify(saved)]] : []);
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { textContent: '', innerHTML: '', value: '', hidden: false, dataset: {}, childNodes: [], names: new Set(),
      get classList() { const { names } = this; return { add: n => names.add(n), remove: n => names.delete(n), toggle: (n, on) => { if (on) names.add(n); else names.delete(n); } }; },
      setAttribute() {}, contains: () => false, addEventListener(type, cb) { this[type] = cb; }, focus() { this.focused = true; },
      querySelector: s => node(id + ' ' + s), querySelectorAll: () => [],
      replaceChildren() { this.childNodes = []; }, appendChild(p) { this.childNodes.push(p); } });
    return nodes.get(id);
  };
  const ctx = { TRAINING_CATALOG: catalog, CLASS_ART: { rows: {} }, ASSETS: {}, URLSearchParams, location: { search: '' }, cv: node('c'),
    Roster: { picture: () => '', sprite: () => '', lookHtml: () => '', store: () => ({ list: () => [], get: () => null, active: () => null, subscribe() {} }) },
    document: { getElementById: node, querySelector: s => node(s.replace(/^#/, '')), querySelectorAll: () => [], createElement: () => ({}), addEventListener() {} },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), get length() { return storage.size; }, key: i => [...storage.keys()][i] }, addEventListener() {} };
  vm.createContext(ctx);
  vm.runInContext(read('ui_code.js') + '\n' + read('ui_gear.js') + '\n' + read('ui_game.js') +
    '\nclampSettings();save();globalThis.setup=SETTINGS;', ctx);
  return { ctx, storage, node, run: s => vm.runInContext(s, ctx),
    slot: hand => node('.slot[data-slot="' + hand + '"]'), list: hand => node('.pop[data-pop="' + hand + '"]').innerHTML };
}
const fresh = settings();
assert.equal(fresh.ctx.setup.classId, '');
fresh.run('refreshMenu()');
assert.equal(fresh.node('startWords').textContent, 'Choose a class');
assert.equal(fresh.run('startGame()'), false, 'launch refused before constructing a Game');
assert(fresh.node('classList').names.has('asked') && fresh.node('classList [data-id]').focused, 'the classes light up and take the keyboard');
assert.match(fresh.node('selectionNotice').innerHTML, /Choose a class first/);
assert(['ability', 'armor', 'ring'].every(hand => fresh.slot(hand).hidden) && !fresh.slot('boost').hidden, 'no class, no equipment to choose');
const oldSave = { classId: options.classId, equipment: { ...all, weapon: 'item:irrelevant' }, hp: 987, consumableId: catalog.consumables[0].id };
const migrated = settings(oldSave);
assert.equal(migrated.ctx.setup.classId, options.classId); assert.equal(migrated.ctx.setup.hp, 987);
assert.deepEqual(JSON.parse(JSON.stringify(migrated.ctx.setup.swaps)), all);
assert.equal(migrated.ctx.setup.consumableId, oldSave.consumableId);
assert.equal(migrated.storage.get(prefix + 'settings:v2'), JSON.stringify(oldSave));
assert(migrated.storage.has(prefix + 'settings:v3')); assert.match(migrated.run('selectionMessage'), /Taken off, not for this class: irrelevant/);
migrated.run('buildGear();refreshMenu();');
assert.equal(migrated.node('startWords').textContent, 'Enter the fight');
assert(['ability', 'armor', 'ring'].every(hand => !migrated.slot(hand).hidden));
const shown = html => html.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ');
assert.match(shown(migrated.list('ability')), /Nothing .*Seal of Blasphemous Prayer Space 120 MP 2\.2 s invulnerable 5 s cooldown/);
assert.match(shown(migrated.list('armor')), /Heavy Protective Matrix 50\+ hit < 50% HP 1\.4 s invulnerable 3 min cooldown/);
assert.match(shown(migrated.list('boost')), /Minor Teal Nildrop \+66 HP 5 min lasts/);
assert.match(migrated.list('ability'), /index-icon/);
assert.match(migrated.node('[data-drawer="armor"]').innerHTML, /Heavy Protective Matrix/, 'the belt names what is worn');
migrated.run("wearItem('ring','')"); assert.equal(migrated.ctx.setup.swaps.ring, undefined);
migrated.run("wearItem('ring','" + ring.id + "')"); assert.equal(migrated.ctx.setup.swaps.ring, ring.id);
migrated.run("chooseClass('class:Wizard')");
assert.equal(migrated.ctx.setup.swaps.ability, undefined); assert.equal(migrated.ctx.setup.swaps.armor, undefined);
assert.equal(migrated.ctx.setup.swaps.ring, ring.id); assert(migrated.slot('ability').hidden);
assert.match(migrated.node('selectionNotice').innerHTML, /Taken off, not for this class: .*Heavy.*Seal/);
assert.equal(migrated.ctx.setup.consumableId, oldSave.consumableId, 'class change leaves consumable independent');
const wizard = catalog.classes.find(c => c.id === 'class:Wizard').stats;
assert.deepEqual(['hp', 'def', 'spd'].map(k => migrated.ctx.setup[k]), [wizard.hpTop, wizard.defTop, wizard.spdTop], 'one click on a class: its caps');
migrated.run('SETTINGS.hp=700;refreshMenu();chooseClass(SETTINGS.classId)'); assert.equal(migrated.ctx.setup.hp, 700, 'the class already chosen leaves the stats alone');
// What the lobby says a shot takes is what the engine takes.
const { Game: Real } = require('../web/training/engine').createEngine(require('../web/training/room.json'));
for (const o of [{ hard: false, def: 43 }, { hard: true, def: 120 }, { hard: false, def: 43, dmgMult: 1.5 }]) {
  const said = migrated.run('hitDamage(' + JSON.stringify(o) + ')'), more = o.hard ? 20 : 0;
  for (const [kind, base, key] of [['ab', 45, 'blueArrow'], ['ar', 20, 'redArrow'], ['sb', 70, 'blueSpike'], ['sr', 100, 'redSpike']]) {
    const fight = new Real(42, { hp: 10000, ...o }); fight.onHit({ kind, dmg: base + more, hit: false });
    assert.equal(Math.round(10000 - fight.hp), Math.round(said[key]), key + ' ' + JSON.stringify(o));
  }
  // The arrows every tendril looses together (they live 260 frames, the others 600): 45 whatever the difficulty.
  const fight = new Real(42, { hp: 10000, ...o }); for (let i = 0; i < 40; i++) fight.tick(0, 0);
  const volley = fight.projs.find(p => p.life < 300); assert.equal(volley.kind, 'ab');
  fight.hp = 10000; fight.curse = 0; fight.onHit(volley); assert.equal(10000 - fight.hp, said.volley, 'volley ' + JSON.stringify(o));
}
// How many blue spikes end the run, and the HP the handicap ends it at.
for (const [hp, loseAt] of [[700, 0], [710, 0], [1420, 0], [1980, 0], [800, .2], [1245, .5]]) {
  const fight = new Real(42, { hp, loseAt }); let spikes = 0;
  while (loseAt ? fight.hp > hp * loseAt : fight.hp >= 0) { fight.onHit({ kind: 'sb', dmg: 70, hit: false }); spikes++; }
  assert.equal(migrated.run('spikesToLose(' + hp + ',' + Math.round(hp * loseAt) + ',hitDamage({hard:false,def:0}).blueSpike)'), spikes, hp + ' HP, out at ' + loseAt);
}
{
  const boost = catalog.consumables[0], limited = settings({ classId: options.classId, hp: 800, hLose: true, loseAt: 20, consumableId: boost.id }, 'v3');
  const fight = new Game(42, { ...limited.run('recordOptions()') });
  assert.equal(limited.run('outAt()'), Math.round(fight.maxHp * .2), 'the limit is a share of the boosted maximum, as in the fight');
}
// A class's frames are padded to the right: its figure alone stands on the stone and in its tile. A skin's are its own size.
const pictured = migrated.run("[figure({s:'theory',f:[[304,829,16,8]]}),figure({s:'skins',f:[[0,0,32,16]]}),figure(null)]");
assert.deepEqual(JSON.parse(JSON.stringify(pictured)), [{ s: 'theory', f: [[304, 829, 8, 8]] }, { s: 'skins', f: [[0, 0, 32, 16]] }, null]);
// The character that trained last had its class changed in Characters since: the lobby follows, once.
{
  const one = { id: 'c1', name: 'Zed', klass: 'Wizard', skin: '', pet: null, stats: { hp: 777, def: 33, spd: 44 }, art: null };
  const back = settings({ classId: options.classId, swaps: all, hp: 500 }, 'v3');
  let heard = null;
  const store = { list: () => [one], get: id => (id === one.id ? one : null), active: () => one, subscribe: run => { heard = run; }, setActive() { if (heard) heard(); } };
  back.ctx.Roster.store = () => store; back.storage.set(prefix.replace('patience:', 'who'), one.id);
  back.run('buildGear()');
  assert.deepEqual([back.ctx.setup.classId, back.ctx.setup.hp, back.ctx.setup.swaps.armor], ['class:Wizard', 777, undefined]);
  back.run('SETTINGS.hp=600'); heard(); assert.equal(back.ctx.setup.hp, 600, 'the same class leaves the stats alone');
  one.klass = 'Knight'; heard(); assert.equal(back.ctx.setup.classId, 'class:Knight', 'changed in another window');
  one.klass = 'Nobody'; heard(); assert.equal(back.ctx.setup.classId, 'class:Knight');
}
const invalid = settings({ classId: 'unavailable', equipment: all });
assert.equal(invalid.ctx.setup.classId, ''); assert.equal(Object.keys(invalid.ctx.setup.swaps).length, 0);
const persisted = settings({ classId: options.classId, swaps: all }, 'v3');
assert.equal(persisted.ctx.setup.classId, options.classId);

const record = { ...options, ...migrated.run('selectionOptions()') };
const currentKey = migrated.ctx.recKey(record);
for (const diff of [{ classId: options.classId }, { swaps: {} }, { consumableId: '' }, { seedKey: '42' }, { dmgMult: 2 }])
  assert.notEqual(migrated.ctx.recKey({ ...record, ...diff }), currentKey);
for (const hand of ['ability', 'armor', 'ring']) {
  const swaps = { ...all }; delete swaps[hand];
  assert.notEqual(migrated.ctx.recKey({ ...record, swaps }), migrated.ctx.recKey({ ...record, swaps: all }));
}
assert.equal(migrated.ctx.recKey({ ...record, swaps: all }), migrated.ctx.recKey({ ...record, swaps: { ability: ability.id, armor: armor.id, ring: ring.id } }));
const tg3 = migrated.ctx.recKey({ ...options, rules: 'index-v2-postHit', equipment: all });
assert.notEqual(tg3, migrated.ctx.recKey({ ...options, rules: 'index-v3-swaps-postHit', swaps: all }));
const v1 = prefix + 'best:v1:normal:legacy';
for (const key of [v1, tg3, currentKey]) migrated.storage.set(key, JSON.stringify({ frames: 60, goal: 600 }));
migrated.ctx.showLegacyRecords();
assert.equal(migrated.node('legacyRecords').childNodes.length, 2, 'v1 and TG3 records remain visible; current records separate');
assert(!migrated.node('legacyOpen').hidden); fresh.ctx.showLegacyRecords(); assert(fresh.node('legacyOpen').hidden, 'no old record, no button');
for (const key of [v1, tg3, currentKey]) assert(migrated.storage.has(key));
assert.equal(migrated.ctx.loadBest(record).frames, 60);

const ui = read('ui.html') + read('ui_gear.js') + read('ui_code.js');
assert(!/Currently Worn|Swap In|When to equip|At start|when equipped|data-hand="weapon"/.test(ui));
assert(read('ui.html').includes('Invulnerability swaps'));
assert(!/[\u00c2][\u00b7]|[\u00c3][\u201a]/.test(read('ui_gear.js') + read('ui_game.js')), 'UI separators remain UTF-8');
assert(!/\.gcur|\.gmode|\.gwait|\.gear-grid/.test(read('ui.css') + read('shell.css')));
console.log('Training swaps: required class, all 8 triggers/durations/cooldowns, MP, no secondary effects, simultaneous independent procs, slots, saves and legacy records passed.');
