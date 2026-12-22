'use strict';
/*
 * Which declaration carries the row, and what the others say on its card.
 *
 * The client declares one thing many times (tools/build-index.js, "one thing,
 * however many times the client says it"); these are the rules by which the
 * Index tells the declarations apart, chooses one and folds the rest into it.
 * They stand apart from the build so that a correction can be run again over
 * the published records by the very same rules (tools/refresh-fights.js).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
/* What the folding came to, for the account the build prints. */
const folding = { groups: 0, byRule: {} };

/* Says of every declaration in a group of namesakes what makes it itself; returns how many it told apart. */
function tellApart(group) {
  let told = 0;
  if (group.length < 2) return told;
  for (const one of group) {
    if (!one.alias) continue;                    // the plain one keeps the name
    /*
     * What the working name adds to the shown name, in the order the client
     * wrote it - a leading "Retro", a trailing "Shiny" - and the whole
     * working name where the two have nothing in common.
     */
    const said = one.name.toLowerCase().split(/\s+/);
    const extra = one.alias.split(/\s+/)
      .filter(word => !said.includes(word.toLowerCase()))
      .join(' ');
    one.said = one.name + ' (' + (extra || one.alias) + ')';
    told++;
  }
  return told;
}

/* A tool offers it: the bench or the calculator. */
const offers = one => Boolean(one.bench || one.ench);
/* What says which declaration a record is, rather than what the thing is. */
const identity = new Set(['id', 'name', 'said', 'alias', 'from', 'also',
  'twin', 'folded', 'folds', 'art', 'benchArt', 'benchPic', 'pic', 'in',
  'out', 'clientId', 'bench', 'ench', 'fight']);
/*
 * The one that keeps the row. A catalogue member wins first; otherwise a
 * visible, playable creature wins over an invisible helper carrying the
 * same DisplayId. The final terms make the choice deterministic.
 */
/*
 * And a creature a dungeon rework replaced never wins over its replacement.
 * The client keeps both generations of the Third Dimension under the same
 * names, and the retired one is declared first; tools/reworked.json names
 * the working-id prefix of each generation. Only where both are present.
 */
const GENERATIONS = require('./reworked.json').generations || [];
const retiredIn = here => {
  const lost = new Set();
  for (const { retired, current } of GENERATIONS) {
    const of = (one, prefix) => one.kind === 'enemy' && (one.alias || '').startsWith(prefix);
    if (!here.some(one => of(one, current))) continue;
    for (const one of here) if (of(one, retired)) lost.add(one);
  }
  return lost;
};
/*
 * And the creature RealmEye's page of that name describes wins over its
 * helpers and copies. data/Index/realmeye-stats.json holds the life and
 * defence each page states; the object matching them is the one players
 * call by the name. Only a tie-break: the values shown stay the client's,
 * and a page matching no object, or every object, changes nothing.
 */
const STATED = (() => {
  const file = path.join(root, 'data', 'Index', 'realmeye-stats.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).enemies || {} : {};
})();
/*
 * And the record a person pointed at wins over both: npm run review shows a
 * RealmEye page beside the site, and "not the same thing, it is this one"
 * is written to tools/validation-review.json; tools/reworked.json `slugs`
 * holds the same kind of answer for cases settled by hand, and has the last
 * word on its pages: two objects can wear the picture a person answered by.
 */
const PICKED = (() => {
  const read = file => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
  const slugs = read(path.join(root, 'tools', 'reworked.json')).slugs || {};
  const verdicts = Object.values(read(path.join(root, 'tools', 'validation-review.json')).verdicts || {});
  return new Map([                            // record id -> the page said to be about it
    ...Object.entries(slugs).map(([page, id]) => [id, page]),
    ...verdicts.filter(one => one.verdict === 'error' && one.pick && one.page && !slugs[one.page]).map(one => [one.pick, one.page])
  ]);
})();
/* Only for the row of the page's own name: "5 Leaf Shamrock" is about an
   object the client calls St Patrick's SHamrock, which must not take the
   St Patrick's Shamrock row for it. */
const slugOf = name => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// Not for an item: the version a calculator offers keeps its row, and the page still goes to the pick.
const picked = one => one.kind !== 'item' && PICKED.has(one.id) && slugOf(one.name) === PICKED.get(one.id);
/*
 * And a "New ..." object is the one the game plays: the client keeps the
 * creature a rework replaced under the old working id ("Cyclops God") and
 * names its replacement "New Cyclops God". The new one carries the row,
 * ahead of RealmEye's stated life (the wiki can lag behind a rework). A
 * person's pick outranks it, except a pick of the object the New one
 * replaced.
 */
// A creature of its own: not a "New ... Spawner", controller or shot object.
// Among several New parts, the one with the most life is the creature (a dragon's head, not a body segment).
const isNew = one => (one.kind === 'portal' || (one.kind === 'enemy' && one.hp !== undefined && !one.spawns))
  && /^new\s/i.test(one.alias || '');
/* Unless all that is left under the name is a part of it. A reskin renamed the
   New Rock Dragon's head Wrapped Dragon and left its body and its eyes called
   Rock Dragon: a New object the client does not label a boss is no replacement
   for one it does. */
const renewedIn = here => {
  const made = here.filter(isNew);
  return new Set(made.some(one => one.boss) || !here.some(one => one.boss) ? made : []);
};
const described = one => one.kind === 'enemy' && one.hp !== undefined
  && (STATED[one.name] || []).some(([hp, def]) => hp === one.hp && (def === null || one.def === undefined || def === one.def));
/* A pick of the very object a "New ..." replaced ("Cyclops" beside "New
   Cyclops") is RealmEye showing the old picture: the New one keeps the row.
   Any other pick wins (a "Cube Overseer Rework" over a "New Cube Overseer"). */
const replacedBy = here => new Set([...renewedIn(here)].map(one => one.alias.replace(/^new\s+/i, '').toLowerCase()));
/* A hidden declaration (a proc's machinery, an admin-only old copy) never
   carries the row over a visible one: the row is the door to the thing,
   and the search and the browse lists skip a hidden row with everything
   folded into it. Combcutter Kunai's weapon sat under its Proc A helper. */
const MACHINERY = new Set(['the machinery behind a proc', 'admin only']);
const buried = (one, here) => (one.hidden || []).some(why => MACHINERY.has(why)) && here.some(other => !other.hidden);
const pick = here => { const lost = retiredIn(here); const renewed = renewedIn(here); const replaced = replacedBy(here); return [...here].sort((a, b) => {
  const pickWeight = one => (lost.has(one) || replaced.has(String(one.alias || one.name).toLowerCase()) ? 60000 : 200000);
  const score = one => (buried(one, here) ? -1000000 : 0) + (lost.has(one) ? -100000 : 0) + (described(one) ? 50000 : 0) + (renewed.has(one) ? 80000 + Math.min(9000, Math.floor((one.hp || 0) / 100)) : 0) + (picked(one) ? pickWeight(one) : 0)
    + (offers(one) ? 10000 : 0) + (one.fight ? 5000 : 0)
    + (!one.hidden ? 1000 : 0) + (!one.spawns ? 500 : 0)
    + (!one.alias ? 100 : 0) + (one.hp !== undefined ? 20 : 0)
    + ((one.labels || []).includes('BOSS') ? 10 : 0);
  /* Among the replacements the first declared is the creature itself; its
     decoys and helpers follow it in the file, and an id sorts them first. */
  return score(b) - score(a) || (lost.size ? here.indexOf(a) - here.indexOf(b) : 0)
    || a.id.localeCompare(b.id);
})[0]; };
function fold(here, say, why, rule) {
  here = [...new Set(here)].filter(one => one && !one.folded);
  const into = pick(here);
  if (here.length < 2 || !into) return false;
  /*
   * Facts that vary stay visible on the common card. The full record also
   * remains addressable through an exact working-id search, but the summary
   * must not pretend that a 1,100-life historical Lich and its 300,000-life
   * replacement are numerically identical.
   */
  const fields = new Set(here.flatMap(one => Object.keys(one)));
  const varied = [...fields].filter(key => !identity.has(key)
    && new Set(here.map(one => JSON.stringify(one[key]))).size > 1);
  const label = { hp: 'life', def: 'armour', slot: 'slot', tier: 'tier',
    labels: 'labels', hidden: 'warnings', about: 'description', fires: 'shot',
    worn: 'bonuses', does: 'effects', spawns: 'spawner', came: 'invasion' };
  const brief = (key, value) => {
    if (value === undefined) return (label[key] || key) + ': none';
    if (typeof value === 'number') return (label[key] || key) + ': ' + value.toLocaleString('en-US');
    if (typeof value === 'string' || typeof value === 'boolean') {
      return (label[key] || key) + ': ' + String(value);
    }
    if (key === 'labels' || key === 'hidden') return (label[key] || key) + ': ' + value.join(', ');
    return (label[key] || key) + ' differ';
  };
  /* Named before the survivor is renamed, or it loses its own label. A
     representative may already carry a smaller family; expand it here so
     the final card lists every original declaration, not intermediate rows. */
  into.folds = here.flatMap(one => one.folds?.length ? one.folds : [{
    as: one.said || one.name,
    was: one.alias || undefined, from: one.from,
    why: typeof why === 'function' ? why(one) : undefined,
    diff: varied.length ? varied.slice(0, 5).map(key => brief(key, one[key])).join('; ') : undefined
  }]);
  into.said = say;
  for (const one of here) if (one !== into && !one.folded) one.folded = into.id;
  folding.groups++;
  folding.byRule[rule] = (folding.byRule[rule] || 0) + here.length - 1;
  return true;
}

module.exports = { folding, identity, tellApart, fold, pick, retiredIn, replacedBy };
