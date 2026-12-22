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
  /** @type {string | null} the active character as last seen: chosen anywhere else (a tool, the search), the page shows it */
  let followed = null;
  /** @type {string | null} the character whose form is open */
  let editing = null;
  let petSearch = '';
  let skinSearch = '';
  let wired = false;
  let quiet = false;

  /** @param {string} key @returns {any} */
  function readSave(key) {
    try { return JSON.parse(host.localStorage.getItem(key) || 'null'); } catch (_) { return null; }
  }

  /* What each tool keeps, as { ref, label } - read from its own save. */
  /** @typedef {{ ref: string, label: string, klass?: string, gear?: Record<string, string>, base?: number }} Kept */
  /** @param {string} module @returns {Kept[]} */
  function recordsOf(module) {
    const kept = readSave(SAVES[/** @type {'enchant' | 'theory' | 'fame'} */ (module)]);
    if (module === 'enchant') {
      return (kept && Array.isArray(kept.tabs) ? kept.tabs : [])
        .filter((/** @type {any} */ tab) => tab && tab.id).map((/** @type {any} */ tab) => ({ ref: tab.id, label: tab.label || 'Setup' }));
    }
    if (module === 'theory') {
      return (kept && Array.isArray(kept.tabs) ? kept.tabs : [])
        .filter((/** @type {any} */ build) => build && build.id).map((/** @type {any} */ build) => ({
          ref: build.id, label: build.name || 'Build', klass: build.klass,
          gear: Object.fromEntries(Object.entries(build.gear || {}).map(([hand, worn]) => [hand, worn && /** @type {any} */ (worn).name]))
        }));
    }
    return (kept && Array.isArray(kept.characters) ? kept.characters : [])
      .filter((/** @type {any} */ one) => one && one.id).map((/** @type {any} */ one) => ({ ref: one.id, label: one.name || 'Character', base: one.base }));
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
    return '<span class="sheet-art" style="width:' + (w * zoom) + 'px;height:' + (h * zoom) + 'px'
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
      if (!now.hero && one.klass && one.skin && !art.looks) continue; // the skins could not be read: keep what it had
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
    return engine.effect(ability.name, ability.level).map((/** @type {any} */ e) => html(e.label) + ' <b>'
      + Number(e.value.toFixed(e.digits)) + '</b>' + (e.unit ? ' ' + html(e.unit) : '')).join(' · ');
  }
  const slotColours = () => (host.PetFameEngine ? host.PetFameEngine.SLOT_COLOR : ['#ffcb70', '#79c5e8', '#e98bd8']);

  /* ---------------- the list: choosing a character ---------------- */

  /** @param {any} one @param {any} active */
  function tile(one, active) {
    const on = one.id === shown, playing = active && active.id === one.id;
    const facts = one.stats
      ? `<span class="roster-tile-facts"><b style="color:#58cfda">HP</b>${one.stats.hp}<b style="color:#f4d24c">MP</b>${one.stats.mp}</span>` : '';
    return `<li><button type="button" class="roster-tile${on ? ' is-shown' : ''}" data-show="${html(one.id)}"${on ? ' aria-current="true"' : ''}>`
      + `<span class="roster-tile-stage">${Roster.lookHtml(one, 34)}</span>`
      + '<span class="roster-tile-words">'
      + `<span class="roster-tile-name">${html(one.name)}</span>`
      + `<span class="roster-tile-sub">${one.klass ? html(one.skin || one.klass) : 'No class yet'}</span>`
      + facts + '</span>'
      + (playing ? '<span class="roster-tile-tag" title="The character every tool opens with">Active</span>' : '')
      + '</button></li>';
  }

  /** @param {any[]} list */
  function rail(list) {
    const active = Roster.store().active();
    return '<section class="card roster-rail" aria-label="Your characters">'
      + `<h2 class="roster-rail-head">Your characters <small>${list.length}</small></h2>`
      + (list.length ? '<ul class="roster-tiles" role="list">' + list.map(one => tile(one, active)).join('') + '</ul>'
        : '<p class="roster-rail-empty">None yet. Every tool will offer the ones you make.</p>')
      + '<button type="button" class="roster-new" data-add><span aria-hidden="true">+</span> New character</button>'
      + '</section>';
  }

  /* ---------------- the sheet: a character as it stands ---------------- */

  /** @param {any} one @param {number} [size] */
  function heroStage(one, size = 80) {
    const hero = Roster.picture(one.art.hero, size) || '<span class="roster-look-empty roster-look-big" aria-hidden="true"></span>';
    const pet = one.art.pet ? `<span class="sheet-pet">${Roster.picture(one.art.pet, Math.round(size * .5))}</span>` : '';
    return `<span class="sheet-stage" aria-hidden="true"><span class="sheet-hero">${hero}</span>${pet}</span>`;
  }

  /** @param {any} one */
  function buildBlock(one) {
    const { record } = linkOf(one, 'theory');
    if (!record || !one.stats) {
      return '<section class="sheet-block"><h3>Build</h3>'
        + '<p class="sheet-empty">No build yet. Make it in Theory Crafting: its life, mana and gear come back here.</p>'
        + '<div class="sheet-row-end"><button type="button" class="act-button roster-go" data-open="theory">Make its build</button></div></section>';
    }
    const slots = Roster.HANDS.map((/** @type {string} */ hand) => {
      const name = one.gear && one.gear[hand];
      const said = HAND_NAMES[/** @type {'weapon'} */ (hand)];
      return `<li class="sheet-item${name ? '' : ' is-empty'}">`
        + `<span class="roster-item">${name ? itemSprite(name, 30) || html(name.slice(0, 2)) : ''}</span>`
        + `<span class="sheet-item-words"><small>${said}</small><span>${name ? html(name) : 'Nothing worn'}</span></span></li>`;
    }).join('');
    return '<section class="sheet-block"><h3>Build <small>' + html(record.label) + '</small></h3>'
      + `<ul class="sheet-gear" role="list">${slots}</ul>`
      + '<div class="sheet-row-end"><button type="button" class="act-button" data-open="theory">Open in Theory Crafting</button></div></section>';
  }

  /** @param {any} one */
  function petBlock(one) {
    if (!one.pet) {
      return '<section class="sheet-block"><h3>Pet</h3><p class="sheet-empty">No pet.</p>'
        + '<div class="sheet-row-end"><button type="button" class="act-button" data-edit="pet">Give it a pet</button></div></section>';
    }
    const colours = slotColours();
    const cap = Roster.PET_CAP[Roster.RARITIES.indexOf(one.pet.rarity)];
    const pic = one.pet.look ? Roster.picture(petPicture(one.pet.look), 40) : '';
    const abilities = one.pet.abilities.length
      ? '<ul class="sheet-abilities" role="list">' + one.pet.abilities.map((/** @type {any} */ a, /** @type {number} */ i) => {
        const said = abilitySaid(a);
        return `<li><span class="roster-slot" style="--slot:${colours[i]}">${i + 1}</span>`
          + `<span class="sheet-ability"><span>${html(a.name)} <small>level ${a.level}${a.level >= cap ? ' (max)' : ''}</small></span>`
          + (said ? `<small class="roster-effect">${said}</small>` : '') + '</span></li>';
      }).join('') + '</ul>'
      : '<p class="sheet-empty">No ability chosen yet.</p>';
    return '<section class="sheet-block"><h3>Pet</h3>'
      + `<div class="sheet-pet-id"><span class="sheet-pet-pic">${pic || '<span class="roster-look-empty" aria-hidden="true"></span>'}</span>`
      + `<span class="sheet-pet-words"><span class="sheet-pet-name">${html(one.pet.look || 'Any look')}</span>`
      + `<span class="sheet-rarity" style="color:${rarityColour(one.pet.rarity)}">${html(one.pet.rarity)}</span></span></div>`
      + abilities + '</section>';
  }

  /** @param {any} one */
  function toolsBlock(one) {
    const rows = OPTIONAL_TOOLS.map(([module, name]) => {
      const { record } = linkOf(one, module);
      return `<li><span class="sheet-tool-name">${html(name)}</span>`
        + `<span class="sheet-tool-what${record ? '' : ' is-none'}">${record ? html(record.label) : 'Not used yet'}</span>`
        + `<button type="button" class="act-button" data-open="${module}">${record ? 'Open' : 'Start one'}</button></li>`;
    }).join('');
    return '<section class="sheet-block sheet-tools"><h3>In the other tools</h3><ul class="sheet-tool-list" role="list">' + rows
      + '<li><span class="sheet-tool-name">Training Ground</span><span class="sheet-tool-what">Every boss, with its class, gear and pet.</span>'
      + `<a class="act-button" href="${trainHref(one)}" data-train>Train</a></li></ul></section>`;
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
    const facts = [
      one.stats ? `<span class="sheet-fact"><b style="color:#58cfda">HP</b><strong>${one.stats.hp}</strong></span>` : '',
      one.stats ? `<span class="sheet-fact"><b style="color:#f4d24c">MP</b><strong>${one.stats.mp}</strong></span>` : '',
      fame ? `<span class="sheet-fact"><b>Fame</b><strong>${fame.toLocaleString('en')}</strong></span>` : ''
    ].join('');
    return `<section class="card roster-sheet" data-character="${html(one.id)}" aria-label="${html(one.name)}">`
      + '<header class="sheet-head">' + heroStage(one)
      + '<div class="sheet-id">'
      + `<p class="sheet-kick">${one.klass ? html(one.klass + (one.skin ? ' · ' + one.skin : '')) : 'No class yet'}</p>`
      + `<h2 class="sheet-name">${html(one.name)}</h2>`
      + (facts ? `<div class="sheet-facts">${facts}</div>` : '')
      + '<div class="sheet-actions">'
      + '<button type="button" class="act-button roster-go" data-edit>Edit</button>'
      + `<a class="act-button" href="${trainHref(one)}" data-train>Train</a>`
      + (playing ? '<span class="sheet-playing" title="Every tool opens with this character">✓ Active in every tool</span>'
        : '<button type="button" class="link-button sheet-activate" data-activate>Make it the active one</button>')
      + '</div></div></header>'
      + '<div class="sheet-grid">' + buildBlock(one) + petBlock(one) + '</div>'
      + toolsBlock(one)
      + '</section>';
  }

  /* ---------------- the form: changing a character ---------------- */

  /** @param {string} title @param {string} body @param {string} [aside] @param {string} [id] */
  const step = (title, body, aside = '', id = '') =>
    `<fieldset class="form-step"${id ? ` data-step="${id}"` : ''}><legend>${title}</legend>`
    + `${aside ? `<p class="form-aside">${aside}</p>` : ''}${body}</fieldset>`;

  /** @param {any} one */
  function classStep(one) {
    const names = art.classes ? [...art.classes.keys()].sort() : FALLBACK_CLASSES;
    return step('Class', '<div class="roster-choices is-classes" role="group" aria-label="Class">' + names.map(name =>
      `<button type="button" class="roster-choice${name === one.klass ? ' is-on' : ''}" data-pick="klass" data-value="${html(name)}" aria-pressed="${name === one.klass}">`
      + draw(classPicture(name), 30) + `<span>${html(name)}</span></button>`).join('') + '</div>');
  }

  /** @param {any} one */
  function skinStep(one) {
    if (!one.klass) return step('Skin', '<p class="form-aside">Choose a class first.</p>');
    const list = (art.skins && art.skins[one.klass]) || [];
    const needle = skinSearch.trim().toLowerCase();
    const found = list.filter((/** @type {any} */ skin) => !needle || skin.name.toLowerCase().includes(needle));
    const search = list.length > 12
      ? `<input type="search" class="roster-search" data-search="skin" value="${html(skinSearch)}" placeholder="Search ${list.length} skins" aria-label="Search a skin">` : '';
    /** @type {[string, string, any][]} */
    const all = needle ? [] : [['', 'Classic', classPicture(one.klass)]];
    for (const skin of found) all.push([skin.name, skin.name, skinPicture(skin.type)]);
    const tiles = all.map(([value, name, pic]) => {
      const on = (one.skin || '') === value;
      return `<button type="button" class="roster-choice${on ? ' is-on' : ''}" data-pick="skin" data-value="${html(value)}" title="${html(name)}" aria-pressed="${on}">`
        + draw(pic, 30) + `<span>${html(name)}</span></button>`;
    }).join('');
    return step('Skin', search + '<div class="roster-choices is-skins" role="group" aria-label="Skin">'
      + (tiles || '<p class="form-aside">No skin by that name.</p>') + '</div>', 'Optional: without one, the class looks like itself.');
  }

  /** @param {any} one */
  function petStep(one) {
    const rarity = one.pet && one.pet.rarity;
    const chips = ['', ...Roster.RARITIES].map(r =>
      `<button type="button" class="roster-rarity${(rarity || '') === r ? ' is-on' : ''}" data-pick="rarity" data-value="${r}" aria-pressed="${(rarity || '') === r}"`
      + (r ? ` style="--c:${rarityColour(r)}"` : '') + `>${r || 'No pet'}</button>`).join('');
    let body = `<div class="roster-rarities" role="group" aria-label="Pet rarity">${chips}</div>`;
    if (rarity) {
      if (art.pets) {
        const needle = petSearch.trim().toLowerCase();
        const found = art.pets.list.filter((/** @type {any} */ pet) => !needle || pet.n.toLowerCase().includes(needle)
          || String(pet.f || '').toLowerCase().includes(needle));
        body += '<div class="form-sub"><span class="form-label">Look <small>' + html(one.pet.look || 'any') + '</small></span>'
          + `<input type="search" class="roster-search" data-search="pet" value="${html(petSearch)}" placeholder="Search a pet or a family" aria-label="Search a pet">`
          + '<div class="roster-choices is-pets" role="group" aria-label="Pet look">'
          + (needle ? '' : `<button type="button" class="roster-choice${one.pet.look ? '' : ' is-on'}" data-pick="pet" data-value=""><span>Any</span></button>`)
          + found.map((/** @type {any} */ pet) => `<button type="button" class="roster-choice${pet.n === one.pet.look ? ' is-on' : ''}" data-pick="pet" data-value="${html(pet.n)}" title="${html(pet.n + ' · ' + pet.f)}" aria-label="${html(pet.n)}">`
            + draw(petPicture(pet.n, true), 24) + '</button>').join('')
          + '</div></div>';
      }
      body += petAbilities(one);
    }
    return step('Pet', body, 'Optional. Its rarity sets how many abilities it has and how far they go.', 'pet');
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
    return `<section class="card roster-sheet is-editing" data-character="${html(one.id)}" aria-label="Editing ${html(one.name)}">`
      + '<header class="sheet-head form-head">' + heroStage(one, 52)
      + '<div class="sheet-id">'
      + '<p class="sheet-kick">Editing</p>'
      + `<input class="roster-name" data-field="name" value="${html(one.name)}" maxlength="${Roster.NAME_MAX}" aria-label="Name" spellcheck="false" autocomplete="off">`
      + '</div>'
      + '<button type="button" class="act-button roster-go form-done" data-done>Done</button>'
      + '</header>'
      + classStep(one) + skinStep(one) + petStep(one)
      + step('Build and tools', TOOLS.map(tool => toolField(one, tool)).join('') + fameField(one),
        'The build is made in Theory Crafting; the other two are there if you use them.')
      + '<footer class="form-foot">'
      + `<button type="button" class="form-remove" data-remove>Remove ${html(one.name)}</button>`
      + '<button type="button" class="act-button roster-go" data-done>Done</button>'
      + '</footer></section>';
  }

  /* ---------------- the page ---------------- */

  function render() {
    const root = $('charactersRoot');
    if (!root) return;
    keepArt();
    const roster = Roster.store();
    /** @type {any[]} */
    const list = roster.list();
    const active = roster.active();
    if (active && active.id !== followed) shown = active.id;
    followed = active ? active.id : null;
    if (!list.some(one => one.id === shown)) shown = active ? active.id : (list[0] ? list[0].id : null);
    if (editing && editing !== shown) editing = null;
    const one = shown ? roster.get(shown) : null;
    const focused = document.activeElement;
    const focus = focused && root.contains(focused)
      ? { field: focused.dataset.field, search: focused.dataset.search, at: focused.selectionStart } : null;
    const scrolls = [...root.querySelectorAll('.roster-choices')].map((/** @type {any} */ el) => el.scrollTop);
    root.innerHTML = (removed
      ? `<p class="note roster-undo" role="status">${html(removed.character.name)} was removed. `
        + '<button type="button" class="link-button" data-restore>Put it back</button></p>' : '')
      + '<div class="roster-layout">' + rail(list)
      + (one ? (editing === one.id ? form(one) : sheet(one))
        : '<section class="card roster-sheet roster-welcome"><h2>One character, every tool</h2>'
          + '<p>Make a character once: its class, its skin, its build and its pet follow it into Theory Crafting, '
          + 'the Enchant Calculator, the Fame Sweep and the Training Ground.</p>'
          + '<button type="button" class="act-button roster-go" data-add>Make your first character</button></section>')
      + '</div>';
    root.querySelectorAll('.roster-choices').forEach((/** @type {any} */ el, /** @type {number} */ i) => { el.scrollTop = scrolls[i] || 0; });
    if (focus && (focus.field || focus.search)) {
      const again = root.querySelector(focus.field ? `[data-field="${host.CSS.escape(focus.field)}"]` : `[data-search="${host.CSS.escape(focus.search)}"]`);
      if (again) {
        again.focus({ preventScroll: true });
        if (focus.search && typeof focus.at === 'number') again.setSelectionRange(focus.at, focus.at);
      }
    }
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

  /** Opens the form, at one of its steps if asked. @param {string} id @param {string} [part] */
  function startEditing(id, part) {
    editing = id;
    petSearch = '';
    skinSearch = '';
    render();
    const root = $('charactersRoot');
    const target = part && root.querySelector(`[data-step="${part}"]`);
    if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function wire() {
    if (wired) return;
    wired = true;
    const root = $('charactersRoot');
    root.addEventListener('change', (/** @type {any} */ event) => {
      const field = event.target.dataset && event.target.dataset.field;
      const at = event.target.closest('[data-character]');
      if (field && at && field !== 'name') edit(at.dataset.character, field, event.target.value);
    });
    root.addEventListener('input', (/** @type {any} */ event) => {
      if (event.target.dataset.search === 'pet') { petSearch = event.target.value; render(); return; }
      if (event.target.dataset.search === 'skin') { skinSearch = event.target.value; render(); return; }
      const at = event.target.closest('[data-character]');
      // The name is kept as it is typed, without drawing the page again under the cursor.
      if (at && event.target.dataset.field === 'name') {
        const one = Roster.store().get(at.dataset.character);
        if (!one) return;
        if (event.target.value.trim()) edit(one.id, 'name', event.target.value);
        const label = root.querySelector(`[data-show="${host.CSS.escape(one.id)}"] .roster-tile-name`);
        if (label) label.textContent = one.name;
      }
    });
    root.addEventListener('focusout', (/** @type {any} */ event) => {
      const at = event.target.closest('[data-character]');
      const one = at && event.target.dataset.field === 'name' && Roster.store().get(at.dataset.character);
      // It has been kept as it was typed; a field left empty shows it again.
      if (one) event.target.value = one.name;
    });
    root.addEventListener('keydown', (/** @type {any} */ event) => {
      if (event.key === 'Enter' && event.target.dataset.field === 'name') event.target.blur();
      else if (event.key === 'Escape' && editing && !event.target.closest('select')) { editing = null; render(); }
    });
    root.addEventListener('click', (/** @type {any} */ event) => {
      const roster = Roster.store();
      if (event.target.closest('[data-add]')) {
        removed = null;
        const one = roster.add({});
        shown = one.id;
        startEditing(one.id);
        const name = root.querySelector('.roster-name');
        if (name) { name.focus({ preventScroll: true }); name.select(); }
        return;
      }
      if (event.target.closest('[data-restore]')) {
        const back = roster.restore(removed);
        removed = null;
        if (back) shown = back.id;
        render();
        return;
      }
      const showing = event.target.closest('[data-show]');
      if (showing) {
        shown = showing.dataset.show;
        if (editing !== shown) editing = null;
        render();
        return;
      }
      const at = event.target.closest('[data-character]');
      if (!at) return;
      const id = at.dataset.character;
      if (event.target.closest('[data-remove]')) {
        removed = roster.remove(id);
        editing = null;
        shown = null;
        render();
        return;
      }
      const editButton = event.target.closest('[data-edit]');
      if (editButton) { startEditing(id, editButton.dataset.edit); return; }
      if (event.target.closest('[data-done]')) {
        editing = null;
        render();
        return;
      }
      if (event.target.closest('[data-activate]')) { roster.setActive(id); return; }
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
