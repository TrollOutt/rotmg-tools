'use strict';
/*
 * The creatures a build is stood in front of, and which object each of them is.
 *
 * The client declares a boss once for every place and difficulty it is fought
 * in, under one name: Davy Jones with 26,250 life and with 80,000. Theory took
 * the one with the most life and the Index another, so the card and the fight
 * its "Fight it" opened were two objects. The Index's row decides now, once
 * everything is folded (tools/index-rows.js); a harder copy is offered beside
 * it under the Index's own label, "Davy Jones (mgm2)", as an item's colours
 * are. The plain name stays the row's: saved builds are kept by it.
 */
const fs = require('fs');
const path = require('path');
const { retiredIn, replacedBy } = require('./index-rows');

/*
 * The realm's own cast, as the atlas lists it: its Heroes of Oryx and its
 * encounters, by the name the game shows. A Hero of Oryx is a role the realm
 * gives a creature, not a label the client writes on it - half of them carry
 * no labels at all - so this list is the only thing that can say which they
 * are. It picks which client creatures are offered and says which group each
 * falls in; everything fought (life, armour, picture) is still the client's.
 */
const castKey = name => String(name || '').toLowerCase().replace(/[‘’`]/g, "'")
  .replace(/\s+/g, ' ').trim();
function realmCast(root) {
  const heroes = new Set(), encounters = new Set();
  try {
    const realm = JSON.parse(fs.readFileSync(path.join(root, 'web', 'realmeye-data.json'), 'utf8'));
    for (const biome of Object.values(realm.biomes || {})) {
      const groups = biome.groups || {};
      for (const one of groups.heroes || []) heroes.add(castKey(one.name));
      for (const one of groups.encounters || []) encounters.add(castKey(one.name));
    }
  } catch (error) { /* no realm list: the client's own labels still decide */ }
  return { heroes, encounters };
}

/*
 * The ones that come round once a year. This is the one filter here the client
 * does not make for me: it labels a snowball chest and a marble colossus
 * identically, so the seasons are recognised by name, which is where the game
 * itself puts the difference.
 */
const YEARLY = /(^|[^a-z])(retro|snowball|present|chicken|bunny|carnival|party|beach bum|cupcake|effigy|lol|easter|santa|turkey|pumpkin|valentine|nostalgi)/i;
// Halloween's copies wear the name of the boss they copy; only the working id says so.
const YEARLY_COPY = /(^|[^a-z])infested/i;
/* What anything has to have to be worth building against, unless the realm lists it. */
const LEAST = 1000;

/*
 * A portrait for whatever has one. The site already carries a folder of
 * them, filed under the object's own id rather than the name the game
 * shows, so both are tried - and what has none is drawn as a plain shape
 * and says so in the list, rather than being hidden.
 */
function portraits(root) {
  const read = (...at) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'web', 'assets', ...at), 'utf8')); } catch (e) { return null; } };
  const have = read('realm-monsters', 'index.json');
  if (!have) return () => ({});
  /*
   * The atlas is the better source where it has one - it cuts the whole
   * run of poses, so the thing being hit can move - and the portrait
   * folder covers the rest.
   */
  const moving = new Map(), said = read('atlas', 'atlas.json') || {};
  for (const owner of [...(said.zones || []), ...(said.biomes || [])]) {
    for (const alive of owner.lives || []) {
      if (alive.sprite && !moving.has(alive.name)) moving.set(alive.name, alive.sprite);
    }
  }
  return one => {
    const strip = moving.get(one.name) || moving.get(one.id);
    return strip ? { strip } : have[one.name] ? { art: one.name } : have[one.id] ? { art: one.id } : {};
  };
}

/* The creature as Theory holds it, or null for one it does not offer. */
function boutOf({ id, name, hp, def, labels, quest }, cast) {
  const key = castKey(name);
  const listed = cast.heroes.has(key) ? 'hero' : cast.encounters.has(key) ? 'encounter' : '';
  if (!hp || (hp < LEAST && !listed)) return null;
  /*
   * Only the two kinds of thing anybody builds against, and the client names
   * them itself rather than leaving it to be inferred: an ENCOUNTER is what
   * turns up in the realm, and a BOSS is what waits at the end of a dungeon.
   * Quest was the wrong question - it marks anything that counts towards one,
   * which is two and a half thousand things including every minion.
   */
  const named = labels.includes('ENCOUNTER') || labels.includes('BOSS');
  if (!named && !listed) return null;
  // A name never resolved out of the localisation table, "{cave.Golden_Oryx_Effigy}", is not a target anybody picked.
  if (/^[{]/.test(name)) return null;
  // Unless the realm lists it: a seasonal encounter the atlas shows in a zone
  // is one somebody meets there, and so one somebody builds against.
  if (!listed && YEARLY.test(name)) return null;
  /*
   * And not the loot. Nine things in the moonlight village are chests the
   * client files as bosses so that a fight can drop them - MV Fishing Loot 3
   * and its kind - with a working name, no name on screen and a picture of a
   * crate. Nobody has ever fought one.
   */
  if (/\bloot\b/i.test(id)) return null;
  return { ...asBout({ id, name, hp, def, labels, quest }, listed
    || (labels.includes('ENCOUNTER') ? 'encounter' : 'boss')), named: named || undefined };
}

/*
 * `role` is which of the three it is, for the target picker's groups: a Hero of
 * Oryx by the realm's list, an encounter by the client's ENCOUNTER label or the
 * realm's list, and otherwise the boss at the end of a dungeon.
 */
function asBout({ id, name, hp, def, labels, quest }, role) {
  return {
    name,
    // The portrait folder is filed under the object's own id, which is often
    // not the name the game shows - "Oryx the Mad God 2" against "Oryx".
    id, hp, def: def || 0,
    god: labels.includes('GOD') || undefined,
    hero: labels.includes('HERO') || undefined,
    quest: quest || undefined,
    role
  };
}

/* The placeholder life the client gives a shell nobody can hurt. */
const SHELL = 300000;
/* The one fought where no row says which: the harder of two dungeons' bosses.
   A Hero of Oryx is often two objects under one name, an untouchable shell with
   a placeholder three hundred thousand life and the body you actually hit
   ("Actual Ghost King", five thousand): there it is the one with the least. */
const fought = here => here.reduce((best, one) =>
  ((one.role === 'hero' ? one.hp < best.hp : one.hp > best.hp) ? one : best));

/*
 * A row a person chose by the pictures, or one a rework's "New ..." took, can
 * be what the creature wears and not what is hit: a hero's untouchable shell
 * (the Ghost King's), or a part the client labels no boss beside one it does
 * (the Rock Dragon's body). The card keeps it; the fight is with the creature.
 */
const cover = (row, usual) => (usual.role === 'hero' && row.hp === SHELL && usual.hp < SHELL)
  || Boolean(usual.named && !(row.labels || []).some(label => label === 'BOSS' || label === 'ENCOUNTER') && /^new\s/i.test(row.alias || ''));

/*
 * Out of every declaration Theory could offer (`all`, in the client's order),
 * the ones it does, the most life first, and the Index's rows marked as having
 * a fight. `boutFor(record, role)` gives a row that is none of them itself.
 */
function settle(records, all, boutFor) {
  const byWorkingName = new Map();
  for (const record of records.values()) {
    if (record.kind !== 'enemy') continue;
    record.fight = undefined;
    byWorkingName.set(record.alias || record.name, record);
  }
  const rowOf = record => { while (record && record.folded) record = records.get(record.folded); return record; };
  const names = new Map();
  for (const one of all) (names.get(one.name) || names.set(one.name, []).get(one.name)).push(one);
  const out = [];
  for (const [name, here] of names) {
    const row = rowOf(byWorkingName.get(here[0].id));
    const own = row.name === name && row.hp >= LEAST ? row.alias || row.name : null;
    const usual = fought(here);
    const its = own && !cover(row, usual) && (here.find(one => one.id === own) || boutFor(row, usual.role));
    const main = its || usual;
    out.push(main);
    row.fight = 1;
    /*
     * And the harder copies: more life than the row, figures of their own, and
     * a boss by the client's label. Not a hero's shell, nor what a rework
     * replaced, nor what comes round once a year.
     */
    if (main.role === 'hero') continue;
    const kin = [...records.values()].filter(one => one.kind === 'enemy' && one.name === name);
    const lost = retiredIn(kin), replaced = replacedBy(kin);
    const figures = new Set([main.hp + '/' + main.def]);
    for (const one of here) {
      const record = byWorkingName.get(one.id);
      const variant = record.said && record.said.startsWith(name + ' (') ? record.said.slice(name.length + 2, -1) : '';
      if (one === main || !one.named || one.hp <= main.hp || !variant || figures.has(one.hp + '/' + one.def)) continue;
      if (lost.has(record) || replaced.has(one.id.toLowerCase()) || YEARLY.test(one.id) || YEARLY_COPY.test(one.id)) continue;
      figures.add(one.hp + '/' + one.def);
      record.fight = 1;
      out.push({ ...one, variant });
    }
  }
  return out.map(({ named, ...one }) => one).sort((a, b) => b.hp - a.hp);
}

module.exports = { realmCast, portraits, boutOf, asBout, settle };
