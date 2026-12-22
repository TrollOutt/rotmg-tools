'use strict';

// The shared list of characters (web/roster.js): what every tool reads and writes.
const assert = require('assert/strict');
const Roster = require('../web/roster.js');

function memory(initial) {
  const values = new Map(Object.entries(initial || {}));
  return {
    values,
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)); }
  };
}

{
  // A broken save starts empty rather than throwing.
  const store = Roster.create(memory({ [Roster.KEY]: '{not json' }));
  assert.deepEqual(store.list(), []);
  assert.equal(store.active(), null);
}

{
  const storage = memory();
  const store = Roster.create(storage);
  let heard = 0;
  store.subscribe(() => { heard += 1; });

  const first = store.add({ klass: 'Wizard' });
  assert.equal(first.name, 'Character 1', 'a new character gets the lowest free name');
  assert.equal(store.active().id, first.id, 'the character just made is the active one');
  const second = store.add({ name: '  Main Knight  ', klass: 'Knight' });
  assert.equal(second.name, 'Main Knight');
  assert.equal(heard, 2, 'every change is announced');

  // Every change is written at once, and read back the same.
  const again = Roster.create(storage);
  assert.deepEqual(again.list().map(one => one.name), ['Character 1', 'Main Knight']);

  // Bad values take their defaults.
  store.update(first.id, { fame: -5, pet: { look: 'Black Cat', rarity: 'Mythic' }, links: { enchant: 'stolen' } });
  assert.equal(store.get(first.id).fame, 0);
  assert.deepEqual(store.get(first.id).pet, { look: 'Black Cat', rarity: 'Common', abilities: [] });
  // A pet's abilities follow its rarity: a Common opens one, at most level 30, each named once.
  store.update(first.id, { pet: { look: 'Black Cat', rarity: 'Common', abilities: [{ name: 'Heal', level: 99 }, { name: 'Decoy', level: 5 }] } });
  assert.deepEqual(store.get(first.id).pet.abilities, [{ name: 'Heal', level: 30 }]);
  store.update(first.id, { pet: { look: '', rarity: 'Divine', abilities: [{ name: 'Heal', level: 0 }, { name: 'Heal', level: 50 }, { name: 'Electric' }] } });
  assert.deepEqual(store.get(first.id).pet.abilities, [{ name: 'Heal', level: 1 }, { name: 'Electric', level: 100 }]);
  assert.equal(store.get(first.id).links.enchant, null, 'update never changes links');

  // One record belongs to one character.
  store.link(first.id, 'enchant', 'tab-1');
  store.link(second.id, 'enchant', 'tab-1');
  assert.equal(store.get(first.id).links.enchant, null, 'the record leaves whoever had it');
  assert.equal(store.linkedTo('enchant', 'tab-1').id, second.id);
  assert.equal(store.link(first.id, 'nowhere', 'x'), false, 'only the known tools');
  assert.equal(store.unlink('enchant', 'tab-1'), true);
  assert.equal(store.linkedTo('enchant', 'tab-1'), null);

  // Theory Crafting's totals go to the character wearing the build, and nowhere else.
  const stats = { hp: 900, mp: 385, att: 75, def: 60, spd: 66, dex: 75, vit: 70, wis: 75 };
  assert.equal(store.noteStats('theory', 'build-1', stats, 'Wizard build'), false, 'a build nobody wears');
  store.link(first.id, 'theory', 'build-1');
  assert.equal(store.noteStats('theory', 'build-1', stats, 'Wizard build'), true);
  assert.deepEqual(store.get(first.id).stats, stats);
  assert.equal(store.noteStats('theory', 'build-1', stats, 'Wizard build'), false, 'the same totals are not written twice');
  assert.equal(store.noteStats('theory', 'build-1', { hp: 1 }, 'x'), false, 'incomplete totals are refused');

  // A removed character comes back where it was, links and all.
  store.setActive(first.id);
  const removed = store.remove(first.id);
  assert.equal(store.list().length, 1);
  assert.equal(store.active(), null, 'the active character can be removed');
  store.restore(removed);
  assert.deepEqual(store.list().map(one => one.id), [first.id, second.id]);
  assert.equal(store.linkedTo('theory', 'build-1').id, first.id);
  assert.equal(store.active().id, first.id, 'and it is the active one again');
  const gone = store.remove(first.id);
  store.setActive(second.id);
  store.restore(gone);
  assert.equal(store.active().id, second.id, 'unless another was chosen since');
  const turns = store.turns();
  store.update(second.id, { fame: 3 });
  assert.equal(store.turns(), turns, 'a change is not a choice');
  store.setActive(second.id);
  assert.equal(store.turns(), turns + 1, 'the active one chosen again is');
}

{
  // A save where two characters claim the same record keeps it with the first.
  const raw = { characters: [
    { id: 'a', name: 'A', links: { fame: 'f1' } },
    { id: 'b', name: 'B', links: { fame: 'f1' } },
    { id: 'a', name: 'duplicate' },
    'junk'
  ], active: 'b' };
  const clean = Roster.normalize(raw);
  assert.deepEqual(clean.characters.map(one => one.id), ['a', 'b']);
  assert.equal(clean.characters[0].links.fame, 'f1');
  assert.equal(clean.characters[1].links.fame, null);
  assert.equal(clean.active, 'b');
}

{
  // Opening a character in a tool: its own record, else one made for it.
  const store = Roster.create(memory());
  const one = store.add({ name: 'Rogue' });
  // openWanted reads the page's own list; point it at this one.
  const shared = Roster.store();
  const made = shared.add({ name: 'Opened' });
  Roster.want('enchant', made.id);
  const shown = [];
  assert.equal(Roster.openWanted('enchant', { exists: () => false, go: id => shown.push(id), make: () => 'tab-new' }), true);
  assert.equal(shared.get(made.id).links.enchant, 'tab-new', 'a record made for it is joined to it');
  Roster.want('enchant', made.id);
  Roster.openWanted('enchant', { exists: id => id === 'tab-new', go: id => shown.push(id), make: () => 'unused' });
  assert.deepEqual(shown, ['tab-new'], 'its own record is shown');
  assert.equal(Roster.openWanted('enchant', { exists: () => true, go: () => {}, make: () => 'x' }), false, 'asked once only');
  assert.ok(one.id);
}

{
  // A new class leaves the build of the old one: kept joined, it put the old class back or left its gear behind.
  const store = Roster.create(memory());
  const stats = { hp: 780, mp: 330, att: 80, def: 30, spd: 60, dex: 55, vit: 45, wis: 55 };
  const gear = { weapon: 'Shortbow', ability: 'Magic Quiver', armor: 'Wolfskin Armor' };
  const bob = store.add({ name: 'Bob', klass: 'Archer', skin: 'Archer - Cyber Cop' });
  store.link(bob.id, 'theory', 'build-1');
  store.link(bob.id, 'fame', 'sweep-1');
  // Theory Crafting listens, and writes the build on show to whoever wears it at every change.
  store.subscribe(() => { store.noteStats('theory', 'build-1', stats, 'Bow', { klass: 'Archer', gear }); });
  store.update(bob.id, { fame: 10 });
  assert.equal(store.get(bob.id).gear.weapon, 'Shortbow');
  store.setClass(bob.id, 'Archer');
  assert.equal(store.get(bob.id).skin, 'Archer - Cyber Cop', 'the same class changes nothing');
  store.setClass(bob.id, 'Wizard');
  const now = store.get(bob.id);
  assert.equal(now.klass, 'Wizard', 'the class chosen stays');
  assert.deepEqual([now.skin, now.stats, now.gear, now.links.theory], ['', null, {}, null], 'and nothing of the Archer is left');
  assert.equal(now.links.fame, 'sweep-1', 'the other tools keep theirs');

  // A build joined by hand brings its class and gear; its totals wait for Theory Crafting. Let go, it takes them back.
  const other = store.add({ name: 'Ann', klass: 'Knight' });
  store.link(other.id, 'theory', 'build-2', { klass: 'Priest', gear: { weapon: 'Fire Wand', ring: null } });
  assert.deepEqual([store.get(other.id).klass, store.get(other.id).gear, store.get(other.id).stats], ['Priest', { weapon: 'Fire Wand' }, null]);
  store.noteStats('theory', 'build-2', stats, 'Wand', { klass: 'Priest', gear: { weapon: 'Fire Wand' } });
  store.unlink('theory', null);
  assert.equal(store.get(other.id).stats.hp, 780, 'letting nothing go takes nothing');
  store.unlink('theory', 'build-2');
  assert.deepEqual([store.get(other.id).stats, store.get(other.id).gear, store.get(other.id).klass], [null, {}, 'Priest']);
}

{
  // Only a build brings gear: an enchanting setup or a sweep joined by hand (it has a label, no gear) leaves what is worn alone.
  const store = Roster.create(memory());
  const one = store.add({ name: 'Bob', klass: 'Archer', skin: 'Archer - Cyber Cop', gear: { weapon: 'Shortbow' } });
  store.link(one.id, 'enchant', 'setup-1', { label: 'Superior', item: 'Superior' });
  store.link(one.id, 'fame', 'sweep-1', { label: 'Bob', base: 12 });
  assert.deepEqual([store.get(one.id).gear, store.get(one.id).klass, store.get(one.id).skin], [{ weapon: 'Shortbow' }, 'Archer', 'Archer - Cyber Cop']);
}

{
  // A Fame Sweep started for a character begins at the fame it holds (web/fame-page.js, run without its page).
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const file = path.join(__dirname, '../web/fame-page.js');
  const hook = 'return { init, render, openWanted };';
  const source = fs.readFileSync(file, 'utf8');
  assert(source.includes(hook), 'the place the test looks in from');
  const nothing = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
  const page = { module: { exports: {} }, console, window: {}, document: nothing, localStorage: memory(), setTimeout, clearTimeout };
  vm.runInNewContext(source.replace(hook, 'render = () => {}; return { sweepFor, state };'), page, { filename: file });
  const fame = page.module.exports;
  const id = fame.sweepFor({ name: 'Bob', fame: 12345 });
  assert.equal(fame.state.characters.find(one => one.id === id).base, 12345, 'the sweep starts with it');
  assert.equal(fame.state.base, 12345, 'and shows it');
  const empty = fame.sweepFor({ name: 'New', fame: 0 });
  assert.equal(fame.state.characters.find(one => one.id === empty).base, 0, 'none held, none given');
}

{
  // A class's frame is 16 wide with its body in the first 8: only the body is kept, in an old save too.
  const saved = { s: 'theory', v: '1', wide: 1024, tall: 860, f: [[304, 797, 16, 8], [320, 797, 16, 8]] };
  assert.deepEqual(Roster.character({ art: { hero: saved } }).art.hero.f, [[304, 797, 8, 8], [320, 797, 8, 8]]);
  const skin = { ...saved, s: 'skins' };
  assert.deepEqual(Roster.character({ art: { hero: skin } }).art.hero.f, skin.f, 'a skin keeps its own frame');
}

/* The Characters page itself (web/characters-page.js), its events sent by hand to a root that only keeps what is drawn. */
function charactersPage(characters, theoryText, kept = {}) {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const file = path.join(__dirname, '../web/characters-page.js');
  const store = Roster.create(memory({ [Roster.KEY]: JSON.stringify({ active: characters[0].id, characters }) }));
  const heard = {}, timers = [];
  const listen = (type, hear) => { (heard[type] = heard[type] || []).push(hear); };
  let drawn = '', draws = 0;
  const root = { addEventListener: listen, contains: () => false, querySelector: () => null, querySelectorAll: () => [],
    get innerHTML() { return drawn; }, set innerHTML(value) { drawn = value; draws++; } };
  const world = { module: { exports: {} }, console, innerWidth: 1280, addEventListener: listen, setTimeout: run => timers.push(run), CSS: { escape: String },
    Roster: { ...Roster, store: () => store }, fetch: () => Promise.resolve({ ok: false }), localStorage: memory(kept),
    ROTMG_BUNDLE: { sources: { theoryText } },
    document: { activeElement: null, body: { dataset: { page: 'characters' } }, querySelector: () => null,
      getElementById: id => (id === 'charactersRoot' ? root : null) } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), world, { filename: file });
  return { store, start: world.module.exports.start, draws: () => draws, drawn: () => drawn,
    /* `on` is the data- marks round what the event is sent to, `field` the one it is typed in. */
    send(type, on = {}, field = '', value = '') {
      const target = { dataset: { field }, value, matches: () => Boolean(field),
        closest: what => (on[what.slice(6, -1)] == null ? null : { dataset: on }) };
      for (const hear of heard[type] || []) hear({ type, target });
    },
    rest() { for (const run of timers.splice(0)) run(); } };
}

{
  // A build brings what it was saved with, and says it again only to a character that has nothing yet.
  const store = Roster.create(memory());
  const one = store.add({ klass: 'Wizard' });
  const stats = { hp: 700, mp: 400, att: 60, def: 25, spd: 50, dex: 75, vit: 40, wis: 60 };
  store.link(one.id, 'theory', 'b1', { klass: 'Archer', gear: { weapon: 'Doom Bow' }, stats, label: 'Bow' });
  assert.deepEqual([store.get(one.id).klass, store.get(one.id).gear.weapon, store.get(one.id).stats, store.get(one.id).statsFrom], ['Archer', 'Doom Bow', stats, 'Bow']);
  store.link(one.id, 'theory', 'b1', { klass: 'Archer', gear: { weapon: 'Coral Bow' }, stats: { ...stats, hp: 1 }, label: 'Bow' });
  assert.equal(store.get(one.id).gear.weapon, 'Doom Bow', 'what it has stays');
}

(async () => {
  const theory = JSON.stringify({ classes: [{ name: 'Archer', pic: 'archer' }], items: [],
    sheet: { wide: 64, tall: 64, pics: { archer: { x: 0, y: 0, w: 16, h: 8 } } } });
  const worn = { s: 'skins', v: '', wide: 64, tall: 64, f: [[8, 8, 8, 8]] };
  const { store, start, draws, drawn, send, rest } = charactersPage([
    { id: 'c1', name: 'Bob', klass: 'Archer', skin: 'Archer - Cyber Cop', art: { hero: worn } }, { id: 'c2', name: 'Ann', klass: 'Knight' }], theory);
  await start();
  assert.deepEqual(store.get('c1').art.hero, worn, 'the skins could not be read: he keeps the picture he had');

  // A number typed is kept at once, and nothing is drawn under the button pressed next until it is let go.
  const before = draws();
  send('pointerdown', { done: '' });
  send('change', { character: 'c1' }, 'fame', '999');
  rest();
  assert.deepEqual([store.get('c1').fame, draws()], [999, before], 'kept, and the button pressed is still there');
  send('pointerup', { done: '' });
  rest();
  assert.equal(draws(), before + 1, 'then the page shows it');

  // A name emptied letter by letter is the one it was, not its last letter left.
  send('focusin', { character: 'c1' }, 'name', 'Bob');
  for (const value of ['Bo', 'B', '']) send('input', { character: 'c1' }, 'name', value);
  assert.equal(store.get('c1').name, 'Bob');

  // Joined to a build on the older site, which kept neither its gear nor its totals: the page fills them in once.
  const totals = { hp: 730, mp: 430, att: 65, def: 33, spd: 55, dex: 80, vit: 45, wis: 65 };
  const old = charactersPage([{ id: 'c1', name: 'Bob', klass: 'Archer', links: { theory: 'b1' } }], theory,
    { 'rotmg.theorycraft.v1': JSON.stringify({ tabs: [{ id: 'b1', name: 'Bow', klass: 'Archer', gear: { weapon: { name: 'Doom Bow' } }, totals }], onTab: 0 }) });
  await old.start();
  assert.deepEqual([old.store.get('c1').gear, old.store.get('c1').stats, old.store.get('c1').statsFrom], [{ weapon: 'Doom Bow' }, totals, 'Bow']);

  // With another on show, the active one chosen again (in the search) is the one shown.
  send('click', { show: 'c2' });
  assert(drawn().includes('data-character="c2"'));
  store.setActive('c1');
  assert(drawn().includes('data-character="c1"'));

  console.log('roster: ok');
})().catch(error => { console.error(error); process.exitCode = 1; });
