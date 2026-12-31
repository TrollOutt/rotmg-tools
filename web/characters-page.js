/*
 * The Characters page: the shared list (roster.js) laid out as cards.
 *
 * A card is filled in in the order the game asks: the class first, drawn
 * walking in the game's own pixels; then, only once there is a class, a skin
 * of that class if you want one (its own look until then). The pet is its
 * rarity first and a look only if you care to pick one. Fame is optional.
 *
 * The build is not chosen here: it is made in Theory Crafting, which sends
 * back the life, the mana and the four items it wears (and its class), so
 * the card shows what matters about it - how much life and mana, wearing
 * what. The Enchant Calculator and the Fame Sweep are optional companions.
 *
 * The sprites come from the sheets the site already ships: the class from
 * Theory Crafting's sheet, a skin from the Skin Viewer's, a pet from the Pet
 * Fame Calculator's, an item from the Index's. One clock walks them all, on
 * this page and wherever else a character is drawn (`look`).
 */
var CharactersPage = (function () {
  'use strict';

  /* The browser, typed loosely: the type check has no DOM library (tsconfig.json). */
  /** @type {any} */
  const host = globalThis;
  const document = host.document;
  /** @type {any} roster.js, loaded before this file */
  const Roster = host.Roster;

  const SAVES = {
    enchant: 'rotmg-enchant-calculator/tabs/v1',
    theory: 'rotmg.theorycraft.v1',
    fame: 'rotmg-enchant-calculator/fame/characters'
  };
  // The build is Theory Crafting's; these two are there if wanted.
  const OPTIONAL_TOOLS = [
    ['enchant', 'Enchant Calculator', 'setup'],
    ['fame', 'Fame Sweep', 'sweep']
  ];
  /* The eight stats, each in its banner's colour, as Theory Crafting tints them (TINT, theorycraft.js). */
  const STATS = [['hp', 'HP', '#58cfda'], ['mp', 'MP', '#f4d24c'], ['att', 'ATT', '#ca46dd'], ['def', 'DEF', '#8b9cb3'],
    ['spd', 'SPD', '#58da6e'], ['dex', 'DEX', '#ff5f2a'], ['vit', 'VIT', '#dd0c32'], ['wis', 'WIS', '#4b9be7']];
  const HAND_NAMES = { weapon: 'Weapon', ability: 'Ability', armor: 'Armor', ring: 'Ring' };
  // Used when the class list cannot be read.
  const FALLBACK_CLASSES = ['Archer', 'Assassin', 'Bard', 'Druid', 'Huntress', 'Kensei', 'Knight', 'Mystic',
    'Necromancer', 'Ninja', 'Paladin', 'Priest', 'Rogue', 'Samurai', 'Sorcerer', 'Summoner', 'Trickster',
    'Warrior', 'Wizard'];

  /** @type {Record<string, string>} */
  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  /** @param {unknown} value */
  const html = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ESCAPES[c]);
  /** @param {string} id */
  const $ = id => document.getElementById(id);
  /** @param {string} rarity */
  const rarityColour = rarity => 'var(--' + String(rarity).toLowerCase() + ', #d8d2e3)';

  /** @type {{ loadPets?: () => Promise<unknown>, useItemSheet?: () => unknown, trainingPage?: string }} */
  let options = {};
  /** @type {any} what the page knows how to draw, once read */
  const art = { classes: null, classSheet: null, items: null, skins: null, looks: null, pets: null };
  /** @type {Promise<unknown> | null} */
  let loading = null;
  /** @type {any} what remove() gave back, for "Put it back" */
  let removed = null;
  /** @type {string | null} the character on show */
  let shown = null;
  /** @type {string | null} the one the list was last brought to */
  let reached = null;
  /** the last choice of an active character seen: one made anywhere else (a tool, the search) is shown by the page */
  let followed = '';
  /** @type {string | null} the character whose form is open */
  let editing = null;
  /** the class select is open, for a character still to be made */
  let picking = false;
  let petSearch = '';
  let skinSearch = '';
  let wired = false;
  let quiet = false;
  /** a number was typed and kept, and the page is still to be drawn with it */
  let late = false;

  /** @param {string} key @returns {any} */
  function readSave(key) {
    try { return JSON.parse(host.localStorage.getItem(key) || 'null'); } catch (_) { return null; }
  }

  /* What each tool keeps, as { ref, label } - read from its own save. */
  /**
   * @typedef {{ ref: string, label: string, klass?: string, gear?: Record<string, string>, worn?: Record<string, any>,
   *   base?: number, item?: string, done?: number }} Kept
   */
  /** @param {string} module @returns {Kept[]} */
  function recordsOf(module) {
    const kept = readSave(SAVES[/** @type {'enchant' | 'theory' | 'fame'} */ (module)]);
    if (module === 'enchant') {
      return (kept && Array.isArray(kept.tabs) ? kept.tabs : [])
        .filter((/** @type {any} */ tab) => tab && tab.id).map((/** @type {any} */ tab) => ({
          ref: tab.id, label: tab.label || 'Setup', item: tab.setup && tab.setup.item }));
    }
    if (module === 'theory') {
      return (kept && Array.isArray(kept.tabs) ? kept.tabs : [])
        .filter((/** @type {any} */ build) => build && build.id).map((/** @type {any} */ build) => ({
          ref: build.id, label: build.name || 'Build', klass: build.klass, stats: build.totals || null,
          gear: Object.fromEntries(Object.entries(build.gear || {}).map(([hand, worn]) => [hand, worn && /** @type {any} */ (worn).name])),
          worn: build.gear
        }));
    }
    return (kept && Array.isArray(kept.characters) ? kept.characters : [])
      .filter((/** @type {any} */ one) => one && one.id).map((/** @type {any} */ one) => ({
        ref: one.id, label: one.name || 'Character', base: one.base, done: Array.isArray(one.done) ? one.done.length : 0 }));
  }

  /* ---------------- reading the pictures ---------------- */

  /** @param {string} url @returns {Promise<string>} */
  function readText(url) {
    const extras = host.RealmCardExtras;
    if (extras && extras.read) return extras.read(url).catch(() => '');
    return host.fetch(url).then((/** @type {any} */ r) => (r.ok ? r.text() : '')).catch(() => '');
  }

  /* The classes, their sheet and the items' pictures: Theory Crafting's own data. */
  async function readTheory() {
    const bundle = host.ROTMG_BUNDLE;
    let raw = bundle && bundle.sources && bundle.sources.theoryText;
    for (const url of raw ? [] : ['assets/theory/theorycraft.json', '../data/TheoryCraft/theorycraft.json']) {
      raw = await host.fetch(url).then((/** @type {any} */ r) => (r.ok ? r.text() : '')).catch(() => '');
      if (raw) break;
    }
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      art.classes = new Map((data.classes || []).map((/** @type {any} */ one) => [one.name, one]));
      const mark = data.built || (data.from && data.from.build);
      art.classSheet = Object.assign({}, data.sheet, { mark: mark || '' });
      art.items = { byName: new Map((data.items || []).map((/** @type {any} */ one) => [one.name, one])), sheet: data.iconSheet };
      if (options.useItemSheet) options.useItemSheet();
    } catch (_) { /* the page still works with names */ }
  }

  /* Every skin's walk, off the Skin Viewer's sheet. */
  async function readSkins() {
    const [names, looks] = await Promise.all([readText('assets/skins/generated/skins.json'),
      readText('assets/skins/generated/looks.json')]);
    try {
      const list = JSON.parse(names || 'null');
      /** @type {Record<string, { name: string, type: string }[]>} */
      const byClass = {};
      for (const skin of (list && list.skins) || []) {
        if (!skin || !skin.wears || skin.hidden || !skin.name) continue;
        (byClass[skin.wears] = byClass[skin.wears] || []).push({ name: skin.name, type: skin.type });
      }
      for (const kept of Object.values(byClass)) kept.sort((a, b) => a.name.localeCompare(b.name));
      art.skins = byClass;
    } catch (_) { art.skins = null; }
    try {
      const parsed = JSON.parse(looks || 'null');
      if (parsed && parsed.skins && parsed.sheet) {
        art.looks = {
          skins: parsed.skins, mark: parsed.built || '',
          sheet: { wide: parsed.sheet.wide, tall: parsed.sheet.tall },
          walk: parsed.actions.indexOf('walk'), idle: parsed.actions.indexOf('idle'), side: parsed.directions.indexOf('side')
        };
      }
    } catch (_) { art.looks = null; }
  }

  async function readPets() {
    if ((!host.PetFameData || !host.PetFameEngine) && options.loadPets) {
      try { await options.loadPets(); } catch (_) { /* the pet stays a name */ }
    }
    const pets = host.PetFameData && host.PetFameData.pets;
    if (!pets) return;
    const last = Math.max(...pets.list.map((/** @type {any} */ one) => one.c + (one.fw ? one.fw.length : 1)));
    art.pets = Object.assign({}, pets, {
      byName: new Map(pets.list.map((/** @type {any} */ one) => [one.n, one])),
      tall: Math.ceil(last / pets.cols) * pets.cell,
      mark: host.PetFameData.built || ''
    });
  }

  /** Reads every picture once; whoever draws a character waits on this. */
  function ready() {
    if (!loading) loading = Promise.all([readTheory(), readSkins(), readPets()]);
    return loading;
  }

  /* ---------------- where a picture is ---------------- */

  /*
   * Each picture as roster.js keeps it: a sheet's name, its build mark and
   * size, and the frames [x, y, w, h] of a side-on walk. The character keeps
   * its own (`art`), so a tool or the home page draws it from the sheet alone.
   */

  /* A class, as Theory Crafting draws it. */
  /** @param {string} klass @param {boolean} [still] */
  function classPicture(klass, still) {
    const sheet = art.classSheet, kind = art.classes && art.classes.get(klass);
    const pic = sheet && kind && sheet.pics[kind.pic];
    if (!pic) return null;
    const poses = pic.poses || {};
    const order = still ? [0] : poses['0/1'] || poses['0/0'] || [0];
    // Most classes' frames are 16 wide with the body in the first 8: only the body is drawn.
    return { s: 'theory', v: sheet.mark || '', wide: sheet.wide, tall: sheet.tall,
      f: order.map((/** @type {number} */ i) => [pic.x + i * pic.w, pic.y, Math.min(pic.w, pic.h), pic.h]) };
  }

  /* A skin, off the Skin Viewer's sheet. */
  /** @param {string} type @param {boolean} [still] */
  function skinPicture(type, still) {
    const looks = art.looks, look = looks && looks.skins[type];
    if (!look) return null;
    /** @param {number} action */
    const pick = action => look.frames.filter((/** @type {number[]} */ f) => f[1] === action && f[2] === looks.side)
      .map((/** @type {number[]} */ f) => [f[3], f[4], f[5], f[6]]);
    let f = still ? [] : pick(looks.walk);
    if (!f.length) f = pick(looks.idle).slice(0, still ? 1 : 4);
    return f.length ? { s: 'skins', v: looks.mark || '', wide: looks.sheet.wide, tall: looks.sheet.tall, f } : null;
  }

  /** @param {string} klass @param {string} name */
  const skinOf = (klass, name) => ((art.skins && art.skins[klass]) || []).find((/** @type {any} */ one) => one.name === name);

  /* A pet, off the Pet Fame Calculator's sheet. */
  /** @param {string} name @param {boolean} [still] */
  function petPicture(name, still) {
    const pets = art.pets, pet = pets && pets.byName.get(name);
    if (!pet) return null;
    const cells = (pet.fw || [pet.ht]).map((/** @type {number} */ w, /** @type {number} */ i) => ({
      f: [((pet.c + i) % pets.cols) * pets.cell, Math.floor((pet.c + i) / pets.cols) * pets.cell + (pets.cell - pet.ht), w, pet.ht],
      walk: pet.a ? pet.a[i] === 1 : i < 2
    }));
    const walking = cells.filter((/** @type {any} */ one) => one.walk);
    const chosen = still || !walking.length ? cells.slice(0, 1) : walking;
    return { s: 'pets', v: pets.mark || '', wide: pets.cols * pets.cell, tall: pets.tall, f: chosen.map((/** @type {any} */ one) => one.f) };
  }

  /** @param {any} pic @param {number} side */
  const draw = (pic, side) => Roster.picture(pic, side);

  /* An item, as the Index and Theory Crafting draw it. */
  /** @param {string} name @param {number} side */
  function itemSprite(name, side) {
    const items = art.items, item = items && items.byName.get(name);
    if (!item || !item.icon || !items.sheet) return '';
    const [x, y, w, h] = item.icon;
    const zoom = side / Math.max(w, h);
    const ink = host.RealmOutline ? 'filter:' + host.RealmOutline.filter(zoom) + ';' : '';   // every sprite's one outline (outline.js)
    return '<span class="sheet-art" style="' + ink + 'width:' + (w * zoom) + 'px;height:' + (h * zoom) + 'px'
      + ';background-size:' + (items.sheet.wide * zoom) + 'px ' + (items.sheet.tall * zoom) + 'px'
      + ';background-position:' + (-x * zoom) + 'px ' + (-y * zoom) + 'px"></span>';
  }

  /* What a character looks like now, worked out from the catalogues once they are read. */
  /** @param {any} one */
  function artFor(one) {
    const skin = one.klass && one.skin && skinOf(one.klass, one.skin);
    return {
      hero: (skin && skinPicture(skin.type)) || (one.klass ? classPicture(one.klass) : null),
      pet: one.pet && one.pet.look ? petPicture(one.pet.look) : null
    };
  }

  /* Keeps each character's picture in step with its class, skin and pet. */
  function keepArt() {
    if (!art.classSheet) return;
    const roster = Roster.store();
    for (const one of roster.list()) {
      const now = artFor(one);
      // A sheet that could not be read: keep the picture it had.
      if (one.art.hero && one.klass && one.skin && !art.looks) now.hero = one.art.hero;
      if (one.art.pet && one.pet && one.pet.look && !art.pets) now.pet = one.art.pet;
      if (JSON.stringify(Roster.character({ art: now }).art) === JSON.stringify(one.art)) continue;
      quiet = true;
      try { roster.update(one.id, { art: now }); } finally { quiet = false; }
    }
  }

  /* ---------------- shared pieces ---------------- */

  /** @param {string} name @param {string} value @param {string[][]} choices @param {string} label */
  function select(name, value, choices, label) {
    return `<select class="roster-select" data-field="${name}" aria-label="${html(label)}">`
      + choices.map(([v, text]) => `<option value="${html(v)}"${v === value ? ' selected' : ''}>${html(text)}</option>`).join('')
      + '</select>';
  }

  /* The tools a character can be joined to: Theory Crafting holds its build, the other two are there if wanted. */
  const TOOLS = [['theory', 'Theory Crafting', 'build'], ...OPTIONAL_TOOLS];

  /** The record of a tool the character is joined to, and the records still free to join. @param {any} one @param {string} module */
  function linkOf(one, module) {
    const records = recordsOf(module);
    const mine = one.links[module];
    const roster = Roster.store();
    return {
      record: (mine && records.find(record => record.ref === mine)) || null,
      free: records.filter(record => record.ref === mine || !roster.linkedTo(module, record.ref))
    };
  }

  /** @param {any} one */
  const trainHref = one => html((options && options.trainingPage) || 'training/') + 'bosses/?character=' + encodeURIComponent(one.id);

  /** What the pet's ability does at its level, as the Pet Fame Calculator's engine says. @param {any} ability */
  function abilitySaid(ability) {
    const engine = host.PetFameEngine;
    if (!engine || !ability || !engine.ABILITIES.includes(ability.name)) return '';
    return engine.effect(ability.name, ability.level).map((/** @type {any} */ e) => html(e.label) + (e.mapped ? '' : ' <span title="Between the levels the game states">≈</span>') + ' <b>'
      + Number(e.value.toFixed(e.digits)) + '</b>' + (e.unit ? '\u00a0' + tinted(e.unit) : '')).join('\u00a0· ');
  }
  /** A stat's name in its colour, and any other word as it is. @param {string} word */
  function tinted(word) {
    const stat = STATS.find(([, name]) => name === word);
    return stat ? `<span style="color:${stat[2]}">${word}</span>` : html(word);
  }
  /** A tool's picture, off the site's menu (site-nav.js); none if the menu is not there. @param {string} tool */
  function toolArt(tool) {
    const art = document.querySelector(`#siteNav [data-nav="${tool}"] .site-nav-art`);
    return art ? art.outerHTML : '';
  }
  const slotColours = () => (host.PetFameEngine ? host.PetFameEngine.SLOT_COLOR : ['#ffcb70', '#79c5e8', '#e98bd8']);

  /* ---------------- the list: choosing a character ---------------- */

  /** @param {any} one @param {any} active */
  function tile(one, active) {
    const on = one.id === shown && !picking, playing = active && active.id === one.id;
    const facts = one.stats
      ? '<span class="roster-tile-facts">' + STATS.slice(0, 2).map(([key, name, colour]) =>
        `<b style="color:${colour}">${name}</b>${one.stats[key]}`).join('') + '</span>' : '';
    return `<li><button type="button" class="roster-tile${on ? ' is-shown' : ''}" data-show="${html(one.id)}"${on ? ' aria-current="true"' : ''}>`
      + `<span class="roster-tile-stage">${Roster.lookHtml(one, 34)}</span>`
      + '<span class="roster-tile-words">'
      + `<span class="roster-tile-head"><span class="roster-tile-name">${html(one.name)}</span>`
      + (playing ? '<span class="roster-tile-tag" title="The character every tool opens with">Active</span>' : '') + '</span>'
      + `<span class="roster-tile-sub">${one.klass ? html(one.skin || one.klass) : 'No class yet'}</span>`
      + facts + '</span></button></li>';
  }

  /** @param {any[]} list */
  function rail(list) {
    const active = Roster.store().active();
    return '<section class="card roster-rail" aria-label="Your characters">'
      + `<h2 class="roster-rail-head">Your characters <small>${list.length}</small></h2>`
      + '<ul class="roster-tiles" role="list" data-keep="rail">' + list.map(one => tile(one, active)).join('') + '</ul>'
      + `<button type="button" class="roster-new${picking ? ' is-on' : ''}" data-add aria-pressed="${picking}"><span aria-hidden="true">+</span> New character</button>`
      + '</section>';
  }

  /* ---------------- the class select: making a character ---------------- */

  /*
   * The first thing a character is asked is its class, so that is how one is
   * made: every class walking on its own stage, above the weapon, ability and
   * armor it starts with. The whole page when there is nobody yet.
   */
  /** @param {any[]} list */
  function classSelect(list) {
    const tiles = classNames().map(name => {
      const kit = ((art.classes && art.classes.get(name)) || {}).kit || [];
      return `<button type="button" class="class-tile" data-new="${html(name)}">`
        + `<span class="class-stage">${draw(classPicture(name), list.length || host.innerWidth < 760 ? 48 : 72)}</span>`
        + `<span class="class-name">${html(name)}</span>`
        + `<span class="class-kit" aria-hidden="true">${kit.filter(Boolean).map((/** @type {string} */ item) =>
          `<span title="${html(item)}">${itemSprite(item, 16)}</span>`).join('')}</span></button>`;
    }).join('');
    return `<section class="card roster-sheet class-select" aria-label="Choose a class">`
      + '<div class="class-tiles" role="group" aria-label="Class" data-group="new">'
      + '<div class="class-say"><h2>Choose a class</h2>'
      + (list.length ? '<button type="button" class="act-button" data-cancel>Cancel</button>' : '<p>One character, every tool.</p>') + '</div>'
      + tiles + '</div></section>';
  }

  /* ---------------- the sheet: a character as it stands ---------------- */

  /** @param {any} one @param {number} size */
  function standing(one, size) {
    const hero = Roster.picture(one.art.hero, size) || '<span class="roster-look-empty roster-look-big" aria-hidden="true"></span>';
    const pet = one.art.pet ? `<span class="sheet-pet">${Roster.picture(one.art.pet, Math.round(size * .5))}</span>` : '';
    return `<span class="sheet-hero">${hero}</span>${pet}`;
  }

  /** The skin the Skin Viewer would show for a character: its own, or its class's first look. @param {any} one */
  const viewable = one => $('pageSkins') && one.klass ? skinOf(one.klass, one.skin || 'Classic ' + one.klass) : null;

  /** The character on its stage; pressing it opens its skin in the Skin Viewer. @param {any} one */
  function portrait(one) {
    const skin = viewable(one);
    return skin
      ? `<button type="button" class="sheet-stage" data-look title="${html(skin.name)} in the Skin Viewer" aria-label="${html(skin.name)} in the Skin Viewer">`
        + standing(one, 80) + `<span class="sheet-look" aria-hidden="true">${toolArt('skins')}</span></button>`
      : `<span class="sheet-stage" aria-hidden="true">${standing(one, 80)}</span>`;
  }

  /*
   * The eight stats of its build. A bar is full at the class's maximum; what
   * the build adds past it stands beyond the notch, in a lighter shade of the
   * same colour. Without a build, the maximums themselves.
   */
  /** @param {any} one */
  function statsBlock(one) {
    const kind = (art.classes && art.classes.get(one.klass)) || null;
    const own = one.stats;
    if (!own && !kind) return '';
    const cells = STATS.map(([key, name, colour]) => {
      const top = (kind && Number(kind[key + 'Top'])) || 0;
      const value = own ? own[key] : top;
      const whole = Math.max(value, top, 1);
      const said = own && top ? `<small>/${top}</small>` : '';
      const title = top ? `${name} ${value} - a ${one.klass}'s maximum is ${top}` : `${name} ${value}`;
      return `<li class="sheet-stat" style="--c:${colour};--in:${(Math.min(value, top || value) / whole * 100).toFixed(1)}%;--all:${(value / whole * 100).toFixed(1)}%" title="${html(title)}">`
        + `<b>${name}</b><strong>${value}</strong>${said}<i aria-hidden="true"></i></li>`;
    }).join('');
    return `<div class="sheet-stats${own ? '' : ' is-bare'}"><ul role="list" aria-label="Stats">${cells}</ul>`
      + (own ? '' : `<p>${html(one.klass)} maximums, before gear${one.links.theory ? ': open its build once for its own' : ''}</p>`) + '</div>';
  }

  /** What the game writes on an item's corner: its tier, or that it has none. @param {any} item */
  function mark(item) {
    if (!item) return '';
    if (item.tier !== undefined) return `<em class="sheet-tag">T${html(item.tier)}</em>`;
    const kind = String(item.labels || '').split(',').find(label => label === 'UT' || label === 'ST');
    return kind ? `<em class="sheet-tag is-${kind.toLowerCase()}">${kind}</em>` : '';
  }

  /** An item's enchantment slots as the game's gems: lit in their rarity's colour, filled where one is on. @param {any} worn */
  function gems(worn) {
    const slots = worn ? Math.max(0, Math.min(4, Number(worn.slots) || 0)) : 0;
    if (!slots) return '';
    const on = (Array.isArray(worn.ench) ? worn.ench : []).slice(0, slots).filter(Boolean).length;
    // None on: it may be an item the game does not enchant at all, and there is nothing to say of it here.
    if (!on) return '';
    return `<span class="sheet-gems" title="${on} of ${slots} enchantment slots used">`
      + Array.from({ length: slots }, (_, i) => `<i${i < on ? ' class="is-on"' : ''}></i>`).join('') + '</span>';
  }

  /** @param {any} one */
  function buildBlock(one) {
    const { record } = linkOf(one, 'theory');
    const bare = !Object.keys(one.gear || {}).length;
    const slots = Roster.HANDS.map((/** @type {string} */ hand) => {
      const name = one.gear && one.gear[hand];
      const said = HAND_NAMES[/** @type {'weapon'} */ (hand)];
      const kept = record && record.worn && record.worn[hand];
      const worn = kept && kept.name === name ? kept : null;
      const lit = gems(worn);
      const inside = `<span class="roster-item"${lit ? ` data-lit="${html(worn.slots)}"` : ''}>${name ? itemSprite(name, 32) || (art.items ? html(name.slice(0, 2)) : '') : ''}</span>`
        + `<span class="sheet-item-words"><small>${said}${name ? mark(art.items && art.items.byName.get(name)) : ''}</small>`
        + (name ? `<span>${html(name)}</span>${lit}` : bare ? '' : '<span>Empty</span>') + '</span>';
      return '<li>' + (name
        ? `<button type="button" class="sheet-item" data-index-open="item:${html(name)}" title="${html(name)} in the Index">${inside}</button>`
        : `<span class="sheet-item is-empty">${inside}</span>`) + '</li>';
    }).join('');
    return '<section class="sheet-block"><div class="sheet-block-head"><h3>Build' + (record ? ` <small>${html(record.label)}</small>`
      : !bare && one.statsFrom ? ` <small>${html(one.statsFrom)} (closed)</small>` : '') + '</h3>'
      + `<button type="button" class="act-button${record ? '' : ' roster-go'}" data-open="theory">${toolArt('theory')}${record ? 'Theory Crafting' : 'Make its build'}</button></div>`
      + `<ul class="sheet-gear${bare ? ' is-bare' : ''}" role="list">${slots}</ul></section>`;
  }

  /** @param {any} one */
  function petBlock(one) {
    if (!one.pet) {
      return '<section class="sheet-block sheet-pet-block"><div class="sheet-block-head"><h3>Pet</h3>'
        + '<button type="button" class="act-button" data-edit="pet">Give it a pet</button></div>'
        + '<div class="sheet-pet-id is-none"><span class="sheet-pet-pic"><span class="roster-look-empty" aria-hidden="true"></span></span>'
        + '<span class="sheet-empty">No pet</span></div></section>';
    }
    const colours = slotColours();
    const cap = Roster.PET_CAP[Roster.RARITIES.indexOf(one.pet.rarity)];
    const pic = one.pet.look ? Roster.picture(one.art.pet, 40) : '';
    const abilities = one.pet.abilities.length
      ? '<ul class="sheet-abilities" role="list">' + one.pet.abilities.map((/** @type {any} */ a, /** @type {number} */ i) => {
        const said = abilitySaid(a);
        return `<li><span class="roster-slot" style="--slot:${colours[i]}">${i + 1}</span>`
          + `<span class="sheet-ability"><span>${html(a.name)} <small>level ${a.level}${a.level >= cap ? ' (max)' : ''}</small></span>`
          + (said ? `<small class="roster-effect">${said}</small>` : '') + '</span></li>';
      }).join('') + '</ul>'
      : '<p class="sheet-empty">No ability chosen yet</p>';
    return '<section class="sheet-block sheet-pet-block"><div class="sheet-block-head"><h3>Pet</h3></div>'
      + `<div class="sheet-pet-id"><span class="sheet-pet-pic">${pic || '<span class="roster-look-empty" aria-hidden="true"></span>'}</span>`
      + `<span class="sheet-pet-words"><span class="sheet-pet-name">${html(one.pet.look || 'Any look')}</span>`
      + `<span class="sheet-rarity" style="color:${rarityColour(one.pet.rarity)}">${html(one.pet.rarity)}</span></span></div>`
      + abilities + '<div class="sheet-row-end"><button type="button" class="act-button" data-open="pets">Open in Pet Fame</button></div></section>';
  }

  /** @param {any} one */
  function toolsBlock(one) {
    /** @type {Record<string, (record: Kept) => string>} */
    const said = {
      enchant: record => (record.item ? itemSprite(record.item, 16) : '') + html(record.label),
      fame: record => record.done ? `${record.done} dungeon${record.done === 1 ? '' : 's'} done` : 'No dungeon done yet'
    };
    const inside = (/** @type {string} */ module, /** @type {string} */ name, /** @type {string} */ what, /** @type {string} */ act) =>
      `${toolArt(module)}<span class="sheet-tool-words"><b>${html(name)}</b><small>${what}</small></span><span class="sheet-tool-act">${act}</span>`;
    const rows = OPTIONAL_TOOLS.map(([module, name]) => {
      const { record } = linkOf(one, module);
      return `<li><button type="button" class="sheet-tool" data-open="${module}">`
        + inside(module, name, record ? said[module](record) : 'Not used yet', record ? 'Open' : 'Start one') + '</button></li>';
    }).join('');
    // The kept single-file copy has no Training Ground beside it.
    const kept = host.ROTMG_BUNDLE && host.ROTMG_BUNDLE.cardImages;
    return '<ul class="sheet-tools" role="list" aria-label="In the other tools">' + rows
      + (kept ? '' : `<li><a class="sheet-tool" href="${trainHref(one)}" data-train>${inside('training', 'Training Ground', 'Every boss', 'Train')}</a></li>`) + '</ul>';
  }

  /** The base fame a character holds: its sweep's once it has one, else what was typed. @param {any} one */
  function fameOf(one) {
    const { record } = linkOf(one, 'fame');
    return (record && Number(record.base)) || Number(one.fame) || 0;
  }

  /** @param {any} one */
  function sheet(one) {
    const active = Roster.store().active();
    const playing = active && active.id === one.id;
    const fame = fameOf(one);
    return `<section class="card roster-sheet" data-character="${html(one.id)}" aria-label="${html(one.name)}">`
      + '<div class="sheet-head">' + portrait(one)
      + '<div class="sheet-id">'
      + `<p class="sheet-kick">${one.klass ? html(one.klass + (one.skin ? ' · ' + one.skin : '')) : 'No class yet'}</p>`
      + `<h2 class="sheet-name">${html(one.name)}</h2>`
      + (fame ? `<p class="sheet-fame"><b>Base fame</b> ${fame.toLocaleString('en')}</p>` : '')
      + '<div class="sheet-actions">'
      + `<button type="button" class="act-button roster-go" data-edit>${one.klass ? 'Edit' : 'Choose its class'}</button>`
      + (playing ? '<span class="sheet-playing" title="Every tool opens with this character">✓ Active</span>'
        : '<button type="button" class="act-button" data-activate title="Every tool will open with this character">Make active</button>')
      + '</div></div>' + statsBlock(one) + '</div>'
      + '<div class="sheet-grid">' + buildBlock(one) + petBlock(one) + '</div>'
      + toolsBlock(one)
      + '</section>';
  }

  /* ---------------- the form: changing a character ---------------- */

  /** @param {string} title @param {string} body @param {string} [aside] @param {string} [id] */
  const step = (title, body, aside = '', id = '') =>
    `<fieldset class="form-step"${id ? ` data-step="${id}"` : ''}><legend>${title}${aside ? ` <small>${aside}</small>` : ''}</legend>${body}</fieldset>`;

  const classNames = () => (art.classes ? [...art.classes.keys()].sort() : FALLBACK_CLASSES);

  /*
   * A choice among pictures: one stop for the Tab key, moved through with the
   * arrows (groupKeys), the chosen one first in line.
   */
  /** @param {string} group @param {string} kind @param {string} label @param {string} tiles */
  const choices = (group, kind, label, tiles) =>
    `<div class="roster-choices is-${kind}" role="radiogroup" aria-label="${label}" data-group="${group}" data-keep="${html(group)}">${tiles}</div>`;
  /** @param {string} group @param {string} value @param {boolean} on @param {string} inside @param {string} [title] */
  const choice = (group, value, on, inside, title = '') =>
    `<button type="button" class="roster-choice${on ? ' is-on' : ''}" role="radio" data-pick="${group}" data-value="${html(value)}" aria-checked="${on}"`
    + (title ? ` title="${html(title)}" aria-label="${html(title)}"` : '') + `>${inside}</button>`;

  /** @param {any} one */
  function classStep(one) {
    const built = linkOf(one, 'theory').record;
    return step('Class', choices('klass', 'classes', 'Class', classNames().map(name =>
      choice('klass', name, name === one.klass, draw(classPicture(name), 30) + `<span>${html(name)}</span>`)).join('')),
    built ? 'changing it takes the build off' : '');
  }

  /** @param {any} one */
  function skinStep(one) {
    if (!one.klass) return step('Skin', '', 'choose a class first', 'skin');
    const list = (art.skins && art.skins[one.klass]) || [];
    const needle = skinSearch.trim().toLowerCase();
    const found = list.filter((/** @type {any} */ skin) => !needle || skin.name.toLowerCase().includes(needle));
    const search = list.length > 12
      ? `<input type="search" class="roster-search" data-search="skin" value="${html(skinSearch)}" placeholder="Search ${list.length} skins" aria-label="Search a skin">` : '';
    /** @type {[string, string, any][]} */
    const all = needle ? [] : [['', 'No skin', classPicture(one.klass)]];
    for (const skin of found) all.push([skin.name, skin.name, skinPicture(skin.type)]);
    const tiles = all.map(([value, name, pic]) =>
      choice('skin', value, (one.skin || '') === value, draw(pic, 30) + `<span>${html(name)}</span>`)).join('');
    return step('Skin', search + (tiles ? choices('skin', 'skins', 'Skin', tiles) : '<p class="form-aside">No skin by that name</p>'),
      one.skin ? html(one.skin) : 'optional', 'skin');
  }

  /** @param {any} one */
  function petStep(one) {
    const rarity = one.pet && one.pet.rarity;
    const chips = ['', ...Roster.RARITIES].map(r =>
      `<button type="button" class="roster-rarity${(rarity || '') === r ? ' is-on' : ''}" role="radio" data-pick="rarity" data-value="${r}" aria-checked="${(rarity || '') === r}"`
      + (r ? ` style="--c:${rarityColour(r)}"` : '') + `>${r || 'No pet'}</button>`).join('');
    let body = `<div class="roster-rarities" role="radiogroup" aria-label="Pet rarity" data-group="rarity">${chips}</div>`;
    if (rarity) {
      if (art.pets) {
        const needle = petSearch.trim().toLowerCase();
        const found = art.pets.list.filter((/** @type {any} */ pet) => !needle || pet.n.toLowerCase().includes(needle)
          || String(pet.f || '').toLowerCase().includes(needle));
        body += '<div class="form-sub"><span class="form-label">Look <small>' + html(one.pet.look || 'any') + '</small></span>'
          + `<input type="search" class="roster-search" data-search="pet" value="${html(petSearch)}" placeholder="Search a pet or a family" aria-label="Search a pet">`
          + (needle && !found.length ? '<p class="form-aside">No pet by that name</p>'
            : choices('pet', 'pets', 'Pet look', (needle ? '' : choice('pet', '', !one.pet.look, '<span>Any</span>'))
              + found.map((/** @type {any} */ pet) =>
                choice('pet', pet.n, pet.n === one.pet.look, draw(petPicture(pet.n, true), 24), pet.n + ' · ' + pet.f)).join('')))
          + '</div>';
      }
      body += petAbilities(one);
    }
    return step('Pet', body, rarity ? '' : 'optional', 'pet');
  }

  /*
   * The pet's abilities: one row per slot its rarity opens (Roster.PET_OPEN),
   * each an ability named once and its level up to the rarity's cap; what it
   * does at that level is the Pet Fame Calculator's engine's to say. A slot
   * still closed says the rarity that opens it.
   */
  /** @param {any} one */
  function petAbilities(one) {
    const engine = host.PetFameEngine;
    const r = Roster.RARITIES.indexOf(one.pet.rarity), open = Roster.PET_OPEN[r], cap = Roster.PET_CAP[r];
    const names = engine ? engine.ABILITIES : [];
    const slots = slotColours();
    const opensAt = [0, 1, 3].map(at => Roster.RARITIES[at]);
    const rows = [0, 1, 2].map(i => {
      const badge = `<span class="roster-slot" style="--slot:${slots[i]}">${i + 1}</span>`;
      if (i >= open) return `<div class="roster-ability is-closed">${badge}<span>Opens at ${opensAt[i]}</span></div>`;
      const mine = one.pet.abilities[i];
      const taken = one.pet.abilities.filter((/** @type {any} */ _, /** @type {number} */ j) => j !== i).map((/** @type {any} */ a) => a.name);
      const choices = [['', 'Choose an ability'], ...names.filter((/** @type {string} */ name) => !taken.includes(name)).map((/** @type {string} */ name) => [name, name])];
      const said = abilitySaid(mine);
      return `<div class="roster-ability">${badge}`
        + select('ability:' + i, mine ? mine.name : '', choices, 'Ability ' + (i + 1) + ' of the pet of ' + one.name)
        + (mine ? `<label class="roster-level">Level <input class="roster-input" type="number" data-field="level:${i}" min="1" max="${cap}" step="1" value="${mine.level}"></label>` : '<span></span>')
        + (said ? `<small class="roster-effect">${said}</small>` : '') + '</div>';
    }).join('');
    return `<div class="form-sub roster-abilities" role="group" aria-label="Pet abilities"><span class="form-label">Abilities <small>up to level ${cap}</small></span>${rows}</div>`;
  }

  /** @param {any} one @param {string[]} tool */
  function toolField(one, [module, name, noun]) {
    const { record, free } = linkOf(one, module);
    const choices = [['', record ? 'None' : 'None yet'], ...free.map(entry => [entry.ref, entry.label])];
    return `<div class="form-field"><span class="form-label">${html(name)}</span>`
      + select('link:' + module, record ? one.links[module] : '', choices, name + ' ' + noun + ' of ' + one.name)
      + `<button type="button" class="act-button" data-open="${module}">${record ? 'Open' : module === 'theory' ? 'Make one' : 'Start one'}</button></div>`;
  }

  /** @param {any} one */
  function fameField(one) {
    if (linkOf(one, 'fame').record) {
      return `<div class="form-field"><span class="form-label">Fame</span><output>${fameOf(one).toLocaleString('en')}</output>`
        + '<small class="form-aside">kept by its Fame Sweep</small></div>';
    }
    return '<label class="form-field"><span class="form-label">Fame</span>'
      + `<input class="roster-input" data-field="fame" type="number" min="0" step="100" inputmode="numeric" placeholder="—" value="${one.fame || ''}"></label>`;
  }

  /** @param {any} one */
  function form(one) {
    return `<section class="card roster-sheet is-editing" data-character="${html(one.id)}" aria-label="Editing ${html(one.name)}" tabindex="-1">`
      + `<div class="sheet-head form-head"><span class="sheet-stage" aria-hidden="true">${standing(one, 52)}</span>`
      + '<div class="sheet-id">'
      + '<p class="sheet-kick">Editing</p>'
      + `<input class="roster-name" data-field="name" value="${html(one.name)}" maxlength="${Roster.NAME_MAX}" aria-label="Name" spellcheck="false" autocomplete="off">`
      + '</div>'
      + '<button type="button" class="act-button roster-go form-done" data-done>Done</button>'
      + '</div>'
      + '<div class="form-cols"><div class="form-col">' + classStep(one) + skinStep(one) + '</div><div class="form-col">' + petStep(one)
      + step('Build and tools', TOOLS.map(tool => toolField(one, tool)).join('') + fameField(one)) + '</div></div>'
      + '<footer class="form-foot">'
      + `<button type="button" class="form-remove" data-remove>Remove <span data-name>${html(one.name)}</span></button>`
      + '<button type="button" class="act-button roster-go" data-done>Done</button>'
      + '</footer></section>';
  }

  /* ---------------- the page ---------------- */

  /* The control the keyboard is on, as a selector that finds it again once the page is drawn anew. */
  /** @param {any} node */
  function sameAgain(node) {
    const said = node ? node.dataset : {};
    const name = ['field', 'search', 'pick', 'new', 'show', 'open', 'indexOpen', 'edit', 'done', 'add', 'look', 'remove'].find(key => said[key] != null);
    if (!name) return '';
    const attribute = 'data-' + name.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
    return `[${attribute}="${host.CSS.escape(said[name])}"]` + (said.value == null ? '' : `[data-value="${host.CSS.escape(said.value)}"]`);
  }

  /** Each group of pictures is one stop for the Tab key: its chosen tile, or its first. @param {any} root */
  function oneStopEach(root) {
    for (const group of root.querySelectorAll('[data-group]')) {
      const tiles = tilesOf(group);
      const stop = tiles.find(tile => tile === document.activeElement) || tiles.find(tile => tile.getAttribute('aria-checked') === 'true') || tiles[0];
      for (const tile of tiles) tile.tabIndex = tile === stop ? 0 : -1;
    }
  }
  /** @param {any} group @returns {any[]} */
  const tilesOf = group => [...group.querySelectorAll('[data-pick], [data-new]')];

  /** The arrows, Home and End walk a group of pictures; Enter or Space chooses. @param {any} event */
  function groupKeys(event) {
    const tile = event.target.closest('[data-pick], [data-new]'), group = tile && tile.closest('[data-group]');
    if (!group || event.altKey || event.ctrlKey || event.metaKey) return false;
    const tiles = tilesOf(group), at = tiles.indexOf(tile);
    const row = (/** @type {number} */ way) => {
      const here = tile.getBoundingClientRect(), middle = here.left + here.width / 2;
      const beyond = tiles.map((one, i) => ({ i, box: one.getBoundingClientRect() }))
        .filter(({ box }) => (way > 0 ? box.top >= here.bottom - 1 : box.bottom <= here.top + 1));
      if (!beyond.length) return at;
      const line = way > 0 ? Math.min(...beyond.map(({ box }) => box.top)) : Math.max(...beyond.map(({ box }) => box.top));
      return beyond.filter(({ box }) => Math.abs(box.top - line) < 4)
        .sort((a, b) => Math.abs(a.box.left + a.box.width / 2 - middle) - Math.abs(b.box.left + b.box.width / 2 - middle))[0].i;
    };
    const to = event.key === 'ArrowRight' ? at + 1 : event.key === 'ArrowLeft' ? at - 1
      : event.key === 'ArrowDown' ? row(1) : event.key === 'ArrowUp' ? row(-1)
        : event.key === 'Home' ? 0 : event.key === 'End' ? tiles.length - 1 : null;
    if (to === null) return false;
    event.preventDefault();
    const next = tiles[Math.max(0, Math.min(tiles.length - 1, to))];
    for (const one of tiles) one.tabIndex = one === next ? 0 : -1;
    next.focus();
    return true;
  }

  /** Draws the page; the keyboard stays where it was, or goes to `then` when what it was on is gone. @param {string} [then] */
  function render(then) {
    const root = $('charactersRoot');
    if (!root) return;
    late = false;
    keepArt();
    const roster = Roster.store();
    /** @type {any[]} */
    const list = roster.list();
    const active = roster.active();
    const choice = active ? active.id + ' ' + roster.turns() : '';
    if (active && choice !== followed) { shown = active.id; picking = false; }
    followed = choice;
    if (!list.some(one => one.id === shown)) shown = active ? active.id : (list[0] ? list[0].id : null);
    if (picking || editing !== shown) editing = null;
    const one = shown ? roster.get(shown) : null;
    const choosing = picking || !one;
    const focused = document.activeElement;
    const inside = focused && root.contains(focused);
    const again = inside ? sameAgain(focused) : '', at = inside ? focused.selectionStart : null;
    /** @type {Record<string, [number, number]>} */
    const scrolls = {};
    for (const box of root.querySelectorAll('[data-keep]')) scrolls[box.dataset.keep] = [box.scrollTop, box.scrollLeft];
    root.innerHTML = (removed
      ? `<p class="note roster-undo" role="status">${html(removed.character.name)} was removed. `
        + '<button type="button" class="link-button" data-restore>Put it back</button></p>' : '')
      + `<div class="roster-layout${list.length ? '' : ' is-first'}">` + (list.length ? rail(list) : '')
      + (choosing ? classSelect(list) : editing === one.id ? form(one) : sheet(one))
      + '</div>';
    for (const box of root.querySelectorAll('[data-keep]')) {
      const was = scrolls[box.dataset.keep];
      if (was) { box.scrollTop = was[0]; box.scrollLeft = was[1]; }
    }
    const tile = root.querySelector('.roster-tile.is-shown');
    if (tile && shown !== reached) {
      // A character chosen from elsewhere, or just made, may be out of the list's sight.
      const strip = tile.closest('.roster-tiles'), at = tile.getBoundingClientRect(), box = strip.getBoundingClientRect();
      if (at.left < box.left || at.right > box.right) strip.scrollLeft += at.left - box.left - 2;
      if (at.top < box.top || at.bottom > box.bottom) strip.scrollTop += at.top - box.top - 2;
    }
    reached = shown;
    const target = (then && root.querySelector(then)) || (again && root.querySelector(again));
    if (target) {
      target.focus({ preventScroll: true });
      if (typeof at === 'number' && !then) target.setSelectionRange(at, at);
    }
    oneStopEach(root);
  }

  /** @param {string} id @param {string} field @param {string} value */
  function edit(id, field, value) {
    const roster = Roster.store();
    const one = roster.get(id);
    if (!one) return;
    if (field === 'name') {
      quiet = true;
      try { roster.update(id, { name: value }); } finally { quiet = false; }
    }
    else if (field === 'klass') {
      // A new class starts in its own look; the skin is a choice made after.
      skinSearch = '';
      roster.setClass(id, value);
    }
    else if (field === 'skin') roster.update(id, { skin: value });
    else if (field === 'fame') roster.update(id, { fame: value });
    else if (field === 'rarity') {
      roster.update(id, { pet: value ? { look: one.pet ? one.pet.look : '', rarity: value, abilities: one.pet ? one.pet.abilities : [] } : null });
    }
    else if (field === 'pet' && one.pet) roster.update(id, { pet: { ...one.pet, look: value } });
    else if (field.startsWith('ability:') && one.pet) {
      // A new ability starts at the rarity's cap; emptying a slot lets the next ones move up.
      const at = Number(field.slice(8)), abilities = one.pet.abilities.map((/** @type {any} */ a) => ({ ...a }));
      const cap = Roster.PET_CAP[Roster.RARITIES.indexOf(one.pet.rarity)];
      if (!value) abilities.splice(at, 1);
      else if (abilities[at]) abilities[at].name = value;
      else abilities.push({ name: value, level: cap });
      roster.update(id, { pet: { ...one.pet, abilities } });
    }
    else if (field.startsWith('level:') && one.pet && one.pet.abilities[Number(field.slice(6))]) {
      const abilities = one.pet.abilities.map((/** @type {any} */ a) => ({ ...a }));
      abilities[Number(field.slice(6))].level = Number(value);
      roster.update(id, { pet: { ...one.pet, abilities } });
    }
    else if (field.startsWith('link:')) {
      const module = field.slice(5);
      if (value) roster.link(id, module, value, recordsOf(module).find(record => record.ref === value));
      else if (one.links[module]) roster.unlink(module, one.links[module]);
    }
  }

  /* Brings the top of a box into view when it is out of it: under the bar on a phone, above a page scrolled down. */
  /** @param {string} selector */
  function comeInto(selector) {
    const root = $('charactersRoot'), box = root.querySelector(selector);
    if (!box) return;
    // The page scrolls inside itself on a large screen, and under the menu on a small one (style.css, --roster-top).
    const from = host.getComputedStyle(root).overflowY === 'auto' ? root.getBoundingClientRect().top : 46;
    const top = box.getBoundingClientRect().top;
    if (top < from - 1 || top > host.innerHeight * .6) box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  /** Opens the form, at one of its steps if asked. @param {string} id @param {string} [part] @param {string} [then] */
  function startEditing(id, part, then) {
    editing = id;
    picking = false;
    petSearch = '';
    skinSearch = '';
    render(then || '.is-editing');
    const root = $('charactersRoot');
    // What is chosen already is in sight in its own list.
    for (const on of root.querySelectorAll('.roster-choices .is-on')) {
      const list = on.parentNode;
      list.scrollTop = on.offsetTop - (list.clientHeight - on.offsetHeight) / 2;
    }
    comeInto(part ? `[data-step="${part}"]` : '.is-editing');
  }

  /** @param {string} [then] */
  function stopEditing(then) {
    editing = null;
    picking = false;
    render(then);
    comeInto('.roster-sheet');
  }

  function wire() {
    if (wired) return;
    wired = true;
    const root = $('charactersRoot');
    /*
     * A number is kept as soon as its field is left, but the page is drawn
     * again only once that is over: drawn in the middle of it, the button
     * being pressed, or the field the Tab key was going to, was gone.
     */
    let pressed = false;
    const settle = () => host.setTimeout(() => { if (late && !pressed) render(); });
    root.addEventListener('pointerdown', () => { pressed = true; });
    for (const end of ['pointerup', 'pointercancel']) host.addEventListener(end, () => { pressed = false; if (late) settle(); });
    root.addEventListener('change', (/** @type {any} */ event) => {
      const field = event.target.dataset && event.target.dataset.field;
      const at = event.target.closest('[data-character]');
      if (!field || !at || field === 'name') return;
      quiet = event.target.matches('input');
      late = quiet;
      try { edit(at.dataset.character, field, event.target.value); } finally { quiet = false; }
      if (late) settle();
    });
    let named = '';
    root.addEventListener('focusin', (/** @type {any} */ event) => {
      const at = event.target.closest('[data-character]');
      const one = at && event.target.dataset.field === 'name' && Roster.store().get(at.dataset.character);
      if (one) named = one.name;
    });
    root.addEventListener('input', (/** @type {any} */ event) => {
      if (event.target.dataset.search === 'pet') { petSearch = event.target.value; render(); return; }
      if (event.target.dataset.search === 'skin') { skinSearch = event.target.value; render(); return; }
      const at = event.target.closest('[data-character]');
      // The name is kept as it is typed, without drawing the page again under the cursor; emptied, it is the one it had.
      if (at && event.target.dataset.field === 'name') {
        const one = Roster.store().get(at.dataset.character);
        if (!one) return;
        edit(one.id, 'name', event.target.value.trim() ? event.target.value : named);
        for (const label of root.querySelectorAll(`[data-show="${host.CSS.escape(one.id)}"] .roster-tile-name, .form-remove [data-name]`)) label.textContent = one.name;
      }
    });
    root.addEventListener('focusout', (/** @type {any} */ event) => {
      const at = event.target.closest('[data-character]');
      const one = at && event.target.dataset.field === 'name' && Roster.store().get(at.dataset.character);
      // It has been kept as it was typed; a field left empty shows it again.
      if (one) event.target.value = one.name;
    });
    root.addEventListener('keydown', (/** @type {any} */ event) => {
      if (groupKeys(event)) return;
      if (event.key === 'Enter' && event.target.dataset.field === 'name') event.target.blur();
      // Escape empties a search first, then closes the form or the class select.
      else if (event.key === 'Escape' && (editing || picking) && !event.target.closest('select')
        && !(event.target.dataset.search && event.target.value)) stopEditing(editing ? '[data-edit]' : '[data-add]');
    });
    root.addEventListener('click', (/** @type {any} */ event) => {
      const roster = Roster.store();
      if (event.target.closest('[data-add]')) {
        removed = null;
        picking = true;
        render('[data-new]');
        comeInto('.class-select');
        return;
      }
      if (event.target.closest('[data-cancel]')) { stopEditing('[data-add]'); return; }
      const made = event.target.closest('[data-new]');
      if (made) {
        removed = null;
        quiet = true;
        try { shown = roster.add({ klass: made.dataset.new }).id; } finally { quiet = false; }
        // The class is chosen: its skins are next, and its name is there to type over - but not by raising a phone's keyboard.
        const touch = host.matchMedia && host.matchMedia('(pointer: coarse)').matches;
        startEditing(/** @type {string} */ (shown), touch ? 'skin' : '', touch ? '' : '.roster-name');
        if (!touch) root.querySelector('.roster-name').select();
        return;
      }
      if (event.target.closest('[data-restore]')) {
        const back = roster.restore(removed);
        removed = null;
        if (back) shown = back.id;
        render(back ? `[data-show="${host.CSS.escape(back.id)}"]` : '');
        return;
      }
      const showing = event.target.closest('[data-show]');
      if (showing) {
        shown = showing.dataset.show;
        picking = false;
        if (editing !== shown) editing = null;
        render();
        return;
      }
      const item = event.target.closest('[data-index-open]');
      if (item && host.openIndexRecord) { host.openIndexRecord(item.dataset.indexOpen); return; }
      const at = event.target.closest('[data-character]');
      if (!at) return;
      const id = at.dataset.character;
      if (event.target.closest('[data-remove]')) {
        removed = roster.remove(id);
        editing = null;
        shown = null;
        render('[data-restore]');
        comeInto('.roster-undo');
        return;
      }
      const editButton = event.target.closest('[data-edit]');
      if (editButton) { startEditing(id, editButton.dataset.edit); return; }
      if (event.target.closest('[data-done]')) { stopEditing('[data-edit]'); return; }
      if (event.target.closest('[data-activate]')) { roster.setActive(id); render('[data-edit]'); return; }
      if (event.target.closest('[data-look]')) {
        const skin = viewable(roster.get(id));
        if (skin && host.openSkinViewerTarget) host.openSkinViewerTarget({ kind: 'skin', id: skin.name, type: Number.parseInt(skin.type, 16) });
        return;
      }
      const pick = event.target.closest('[data-pick]');
      if (pick) {
        edit(id, pick.dataset.pick, pick.dataset.value);
        render();
        return;
      }
      const open = event.target.closest('[data-open]');
      if (open) {
        roster.setActive(id);
        Roster.want(open.dataset.open, id);
        host.location.hash = '#' + open.dataset.open;
        return;
      }
      if (event.target.closest('[data-train]')) roster.setActive(id);
    });
    Roster.store().subscribe(() => { if (!quiet && document.body.dataset.page === 'characters') render(); });
  }

  /** @typedef {{ loadPets?: () => Promise<unknown>, useItemSheet?: () => unknown }} Options */

  /* Opens the page: reads the pictures once, then draws. */
  /** @param {Options} [given] */
  function start(given) {
    options = given || options;
    // Joined to a build before builds brought their gear and totals along (roster.js, link).
    const roster = Roster.store();
    for (const one of roster.list()) {
      const { record } = linkOf(one, 'theory');
      if (record && (!Object.keys(one.gear || {}).length || (!one.stats && record.stats))) roster.link(one.id, 'theory', record.ref, record);
    }
    wire();
    render();
    return ready().then(() => { render(); return true; });
  }

  /*
   * A character made outside this page (in a tool) has no picture yet: draws
   * the missing ones only, once the class and skin sheets are read. A pet
   * keeps the picture it had, since its sheet may not be read here.
   */
  function fillArt() {
    const missing = () => Roster.store().list().filter((/** @type {any} */ one) => one.klass && !(one.art && one.art.hero));
    if (!missing().length) return Promise.resolve(false);
    return Promise.all([readTheory(), readSkins()]).then(() => {
      const roster = Roster.store();
      for (const one of missing()) {
        const hero = artFor(one).hero;
        if (hero) roster.update(one.id, { art: { hero, pet: one.art ? one.art.pet : null } });
      }
      return true;
    });
  }

  return { start, render, recordsOf, ready, fillArt };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CharactersPage;
