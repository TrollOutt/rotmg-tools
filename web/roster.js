/*
 * The characters: one list every tool shares.
 *
 * A character is a name, a class, a skin, a pet and the fame it holds, and
 * it is joined to what each tool keeps for it: one Enchant Calculator tab,
 * one Theory Crafting build and one Fame Sweep. The tools keep their own
 * records exactly as before; a character only points at them, so a tool
 * that has never heard of characters still works, and one record belongs to
 * one character at most.
 *
 * Theory Crafting writes the totals of the build a character wears here
 * (`noteStats`), which is how the Training Ground, a separate page, can start
 * a run with that character's life, defence and speed.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Roster = api;
})(/** @type {any} */ (globalThis), function () {
  'use strict';

  /** @typedef {{ name: string, level: number }} PetAbility */
  /** @typedef {{ look: string, rarity: string, abilities: PetAbility[] }} Pet */
  /** @typedef {Record<string, number>} Stats */
  /**
   * @typedef {{ id: string, name: string, klass: string, skin: string, pet: Pet | null, fame: number,
   *   links: Record<string, string | null>, stats: Stats | null, statsFrom: string,
   *   gear: Record<string, string>, art: Art }} Character
   */
  /** @typedef {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} Storage */
  /**
   * Where a character's picture is: frames [x, y, w, h] on one of the site's sheets.
   * @typedef {{ s: string, v: string, wide: number, tall: number, f: number[][] }} Picture
   * @typedef {{ hero: Picture | null, pet: Picture | null }} Art
   */

  /* The browser, typed loosely: these settings have no DOM library, and the tests run without one. */
  /** @type {any} */
  const world = globalThis;

  const KEY = 'rotmg-tools/characters/v1';
  const TOOLS = ['enchant', 'theory', 'fame'];
  const RARITIES = ['Common', 'Uncommon', 'Rare', 'Legendary', 'Divine'];
  /* By rarity: how many abilities are open, and the level none goes past. */
  const PET_OPEN = [1, 2, 2, 3, 3];
  const PET_CAP = [30, 50, 70, 90, 100];
  const STAT_KEYS = ['hp', 'mp', 'att', 'def', 'spd', 'dex', 'vit', 'wis'];
  const HANDS = ['weapon', 'ability', 'armor', 'ring'];
  const NAME_MAX = 40;

  /** @param {unknown} value @param {number} [max] @returns {string} */
  const text = (value, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  /** @param {unknown} value @returns {string | null} */
  const ref = value => (typeof value === 'string' && value ? value.slice(0, 80) : null);
  const freshId = () => 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

  /*
   * A pet is its rarity first; its look is a choice of its own, and may be none.
   * Its abilities follow the rarity as in the game (the Pet Fame Calculator's
   * engine, web/pet-fame-engine.js): a Common has one open, an Uncommon or a
   * Rare two, a Legendary or a Divine three, none above the rarity's level cap.
   * Each ability is named once; what each does is the engine's to say.
   */
  /** @param {any} raw @returns {Pet | null} */
  function petOf(raw) {
    if (!raw || typeof raw !== 'object' || (!RARITIES.includes(raw.rarity) && !text(raw.look))) return null;
    const rarity = RARITIES.includes(raw.rarity) ? raw.rarity : 'Common';
    const cap = PET_CAP[RARITIES.indexOf(rarity)];
    /** @type {PetAbility[]} */
    const abilities = [];
    for (const one of Array.isArray(raw.abilities) ? raw.abilities : []) {
      const name = one && text(one.name, 40);
      if (!name || abilities.some(had => had.name === name)) continue;
      const level = Math.floor(Number(one.level));
      abilities.push({ name, level: Math.max(1, Math.min(cap, Number.isFinite(level) ? level : cap)) });
    }
    return { look: text(raw.look), rarity, abilities: abilities.slice(0, PET_OPEN[RARITIES.indexOf(rarity)]) };
  }

  /** @param {any} raw @returns {Stats | null} */
  function statsOf(raw) {
    if (!raw || typeof raw !== 'object') return null;
    /** @type {Stats} */
    const out = {};
    for (const key of STAT_KEYS) {
      const value = Number(raw[key]);
      if (!Number.isFinite(value)) return null;
      out[key] = Math.round(value);
    }
    return out;
  }

  /* The four items the character's Theory Crafting build wears, by hand. */
  /** @param {any} raw @returns {Record<string, string>} */
  function gearOf(raw) {
    /** @type {Record<string, string>} */
    const out = {};
    for (const hand of HANDS) {
      const name = raw && typeof raw === 'object' ? text(raw[hand]) : '';
      if (name) out[hand] = name;
    }
    return out;
  }

  /*
   * A character's picture, kept with it: the Characters page works out where
   * its class, skin and pet are on the site's sheets (it has read the big
   * catalogues), and every other page draws it from these few numbers and
   * the sheet alone.
   */
  const SHEETS = { theory: 'assets/theory/sheet.png', skins: 'assets/skins/textures/looks.png', pets: 'assets/pets/pets.png' };
  /** @param {any} raw @returns {Picture | null} */
  function pictureOf(raw) {
    if (!raw || typeof raw !== 'object' || !Object.prototype.hasOwnProperty.call(SHEETS, raw.s) || !Array.isArray(raw.f)) return null;
    const f = raw.f.filter((/** @type {any} */ one) => Array.isArray(one) && one.length === 4 && one.every(Number.isFinite))
      .slice(0, 12).map((/** @type {number[]} */ one) => one.map(Math.round));
    const wide = Math.round(Number(raw.wide)), tall = Math.round(Number(raw.tall));
    if (!f.length || !(wide > 0) || !(tall > 0)) return null;
    // A class's own frame may be 16 wide with the body in its first 8 (theorycraft.js, facePortrait): the rest is empty.
    if (raw.s === 'theory') for (const one of f) one[2] = Math.min(one[2], one[3]);
    return { s: raw.s, v: text(raw.v), wide, tall, f };
  }
  /** @param {any} raw @returns {Art} */
  function artOf(raw) {
    return { hero: pictureOf(raw && raw.hero), pet: pictureOf(raw && raw.pet) };
  }

  /* One character, mended: whatever is missing or wrong takes its default. */
  /** @param {any} raw @returns {Character} */
  function character(raw) {
    const one = raw && typeof raw === 'object' ? raw : {};
    const links = one.links && typeof one.links === 'object' ? one.links : {};
    const fame = Math.floor(Number(one.fame));
    return {
      id: text(one.id, 40) || freshId(),
      name: text(one.name, NAME_MAX) || 'Character',
      klass: text(one.klass, 40),
      skin: text(one.skin),
      pet: petOf(one.pet),
      fame: Number.isFinite(fame) && fame > 0 ? fame : 0,
      links: Object.fromEntries(TOOLS.map(module => [module, ref(links[module])])),
      stats: statsOf(one.stats),
      statsFrom: text(one.statsFrom),
      gear: gearOf(one.gear),
      art: artOf(one.art)
    };
  }

  /** @param {any} raw @returns {{ characters: Character[], active: string | null }} */
  function normalize(raw) {
    const list = raw && Array.isArray(raw.characters) ? raw.characters : [];
    const seen = new Set();
    /** @type {Character[]} */
    const characters = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const one = character(item);
      if (seen.has(one.id)) continue;
      seen.add(one.id);
      characters.push(one);
    }
    // A record joined to two characters belongs to the first.
    for (const module of TOOLS) {
      const taken = new Set();
      for (const one of characters) {
        const at = one.links[module];
        if (!at) continue;
        if (taken.has(at)) one.links[module] = null;
        else taken.add(at);
      }
    }
    const active = raw && characters.some(one => one.id === raw.active) ? raw.active : null;
    return { characters, active };
  }

  /** @param {Character[]} characters */
  function freshName(characters) {
    const taken = new Set(characters.map(one => one.name));
    for (let n = 1; ; n++) {
      const name = 'Character ' + n;
      if (!taken.has(name)) return name;
    }
  }

  /*
   * The list over a storage (localStorage in the page, a plain object in the
   * tests). Every change is written at once and announced to whoever listens,
   * and a change made in another window arrives the same way.
   */
  /** @param {Storage} storage @param {any} [host] */
  function create(storage, host) {
    /** @type {Set<(api: any) => void>} */
    const listeners = new Set();
    let data = load();
    let turns = 0;

    function load() {
      let raw = null;
      try { raw = JSON.parse(storage.getItem(KEY) || 'null'); } catch (_) { raw = null; }
      return normalize(raw);
    }
    function save() {
      try { storage.setItem(KEY, JSON.stringify(data)); } catch (_) { /* kept for this visit only */ }
      for (const listen of [...listeners]) {
        try { listen(api); } catch (error) { if (world.console) world.console.error(error); }
      }
    }
    /** @param {unknown} id @returns {Character | null} */
    const find = id => data.characters.find(one => one.id === id) || null;
    /* A record leaves a character; a build takes the totals and the gear it gave with it. */
    /** @param {Character} one @param {string} module */
    function letGo(one, module) {
      one.links[module] = null;
      if (module === 'theory') { one.stats = null; one.statsFrom = ''; one.gear = {}; }
    }

    const api = {
      list: () => data.characters.slice(),
      get: (/** @type {unknown} */ id) => find(id),
      active: () => find(data.active),
      /** @param {string | null} id */
      setActive(id) {
        data.active = find(id) ? id : null;
        turns++;
        save();
      },
      /* How many times one was chosen here: choosing the active one again is still a choice, to a page that shows another. */
      turns: () => turns,
      /** @param {any} [fields] */
      add(fields) {
        const one = character({ ...(fields || {}), id: freshId(),
          name: text(fields && fields.name, NAME_MAX) || freshName(data.characters) });
        data.characters.push(one);
        data.active = one.id;
        save();
        return one;
      },
      /** @param {string} id @param {any} patch */
      update(id, patch) {
        const one = find(id);
        if (!one) return null;
        const next = character({ ...one, ...(patch || {}), id: one.id, links: one.links });
        Object.assign(one, next);
        save();
        return one;
      },
      /** @param {string} id */
      remove(id) {
        const at = data.characters.findIndex(one => one.id === id);
        if (at < 0) return null;
        const [gone] = data.characters.splice(at, 1);
        const active = data.active === id;
        if (active) data.active = null;
        save();
        return { character: gone, index: at, active };
      },
      /* Puts a removed character back where it was, links and all, if nothing has taken them since - and active again if it was. */
      /** @param {{ character: any, index: number, active?: boolean } | null} removed */
      restore(removed) {
        if (!removed || !removed.character || find(removed.character.id)) return null;
        const one = character(removed.character);
        for (const module of TOOLS) {
          if (one.links[module] && api.linkedTo(module, one.links[module])) letGo(one, module);
        }
        data.characters.splice(Math.min(removed.index, data.characters.length), 0, one);
        if (removed.active && !data.active) data.active = one.id;
        save();
        return one;
      },
      /*
       * A new class starts in its own look and without a build: the build was
       * the other class's (Theory Crafting keeps it), and while it stayed
       * joined it either put the old class back or left its gear behind.
       */
      /** @param {string} id @param {unknown} klass */
      setClass(id, klass) {
        const one = find(id), next = text(klass, 40);
        if (!one || !next || next === one.klass) return one;
        letGo(one, 'theory');
        one.klass = next;
        one.skin = '';
        save();
        return one;
      },
      /*
       * Joins a tool's record to a character; the record leaves whoever had it.
       * A build brings the class, the gear and the totals it was saved with
       * (`also`); said again of a character that has none yet, it fills them in.
       */
      /** @param {string} id @param {string} module @param {unknown} record @param {{ klass?: string, gear?: any, stats?: any, label?: string }} [also] */
      link(id, module, record, also) {
        if (!TOOLS.includes(module)) return false;
        const one = find(id);
        const at = ref(record);
        for (const other of data.characters) {
          if (at && other.links[module] === at && other !== one) letGo(other, module);
        }
        const fresh = Boolean(one && one.links[module] !== at);
        if (one && fresh) {
          letGo(one, module);
          one.links[module] = at;
        }
        if (one && module === 'theory' && at && also && (fresh || !Object.keys(one.gear).length || !one.stats)) {
          const klass = text(also.klass, 40);
          if (klass && klass !== one.klass) { one.klass = klass; one.skin = ''; }
          one.gear = gearOf(also.gear);
          one.stats = statsOf(also.stats);
          one.statsFrom = one.stats ? text(also.label) : '';
        }
        save();
        return Boolean(one);
      },
      /* Lets a record go, whoever had it. */
      /** @param {string} module @param {unknown} record */
      unlink(module, record) {
        let changed = false;
        for (const one of data.characters) {
          if (record && one.links[module] === record) { letGo(one, module); changed = true; }
        }
        if (changed) save();
        return changed;
      },
      /** @param {string} module @param {unknown} record @returns {Character | null} */
      linkedTo(module, record) {
        return record ? data.characters.find(one => one.links[module] === record) || null : null;
      },
      /* What a character's build gives, written by Theory Crafting for the record it holds. */
      /*
       * The build is chosen in Theory Crafting, so its class and its four
       * items are the character's too; a new class takes the skin off.
       */
      /**
       * @param {string} module @param {unknown} record @param {any} stats @param {unknown} from
       * @param {{ klass?: string, gear?: any }} [also]
       */
      noteStats(module, record, stats, from, also) {
        const one = api.linkedTo(module, record);
        const clean = statsOf(stats);
        if (!one || !clean) return false;
        const gear = gearOf(also && also.gear);
        const klass = text(also && also.klass, 40) || one.klass;
        const had = one.stats;
        const same = had && STAT_KEYS.every(key => had[key] === clean[key])
          && one.statsFrom === text(from) && klass === one.klass
          && JSON.stringify(gear) === JSON.stringify(one.gear);
        if (same) return false;
        if (klass !== one.klass) { one.klass = klass; one.skin = ''; }
        one.gear = gear;
        one.stats = clean;
        one.statsFrom = text(from);
        save();
        return true;
      },
      /** @param {(api: any) => void} listen */
      subscribe(listen) {
        listeners.add(listen);
        return () => listeners.delete(listen);
      },
      reload() {
        data = load();
        for (const listen of [...listeners]) listen(api);
      }
    };

    if (host && typeof host.addEventListener === 'function') {
      host.addEventListener('storage', (/** @type {any} */ event) => { if (!event || event.key === KEY) api.reload(); });
    }
    return api;
  }

  /* The page's own list, made the first time somebody asks for it. */
  /** @type {ReturnType<typeof create> | null} */
  let shared = null;
  /** @returns {ReturnType<typeof create>} */
  function store() {
    if (!shared) {
      /** @type {Storage | null} */
      let storage = null;
      try { storage = world.localStorage || null; } catch (_) { storage = null; }
      /** @type {Map<string, string>} */
      const memory = new Map();
      shared = create(storage || {
        getItem: key => memory.get(key) ?? null,
        setItem: (key, value) => { memory.set(key, String(value)); }
      }, typeof world.addEventListener === 'function' ? world : null);
    }
    return shared;
  }

  /* ---------------- drawing a character ---------------- */

  /*
   * A sheet's address: the single-file copy carries some sheets inside it;
   * `base` is the way back to the site from a page in a folder of its own.
   */
  /** @param {Picture} pic @param {string} [base] */
  function sheetUrl(pic, base) {
    const bundle = world.ROTMG_BUNDLE;
    if (bundle && pic.s === 'theory' && bundle.theorySheet) return bundle.theorySheet;
    if (bundle && pic.s === 'pets' && bundle.petImages && bundle.petImages.pets) return bundle.petImages.pets;
    const url = SHEETS[/** @type {'theory'} */ (pic.s)] + (pic.v ? '?v=' + encodeURIComponent(pic.v) : '');
    const extras = world.RealmCardExtras;
    if (!base && extras && extras.asset) return extras.asset(url);
    return (base || '') + url;
  }

  /* One clock walks every sprite on the page, at about the game's six steps a second. */
  let beat = 0;
  /** @type {any} */
  let clock = null;
  function tick() {
    const doc = world.document;
    if (!doc || doc.hidden || (world.matchMedia && world.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    beat++;
    for (const node of doc.querySelectorAll('[data-anim]')) {
      if (!node.offsetParent) continue;
      const steps = node.dataset.anim.split(';');
      node.style.backgroundPosition = steps[beat % steps.length];
    }
  }

  /**
   * A sprite, in whole sprite pixels about `side` screen pixels tall, with
   * the black line every page lays round a character (outline.js), walking
   * when it has more than one frame.
   * @param {{ url: string, wide: number, tall: number }} sheet
   * @param {number[][]} frames [x, y, w, h]
   * @param {number} side
   */
  function sprite(sheet, frames, side) {
    if (!sheet || !frames.length) return '';
    const h = Math.max(...frames.map(f => f[3])), w = Math.max(...frames.map(f => f[2]));
    const zoom = Math.max(1, Math.round(side / h));
    const steps = frames.map(f => (-f[0] * zoom) + 'px ' + (-f[1] * zoom) + 'px').join(';');
    const ink = world.RealmOutline ? 'filter:' + world.RealmOutline.filter(zoom) + ';' : '';
    if (frames.length > 1 && !clock && world.setInterval) clock = world.setInterval(tick, 170);
    const url = String(sheet.url).replace(/['"\\()]/g, c => '%' + c.charCodeAt(0).toString(16));
    return '<span class="roster-sprite" aria-hidden="true"'
      + (frames.length > 1 ? ' data-anim="' + steps + '"' : '')
      + ' style="width:' + (w * zoom) + 'px;height:' + (h * zoom) + 'px;background-image:url(\'' + url + '\');'
      + 'background-size:' + (sheet.wide * zoom) + 'px ' + (sheet.tall * zoom) + 'px;background-position:'
      + steps.split(';')[0] + ';' + ink + '"></span>';
  }

  /** @param {Picture | null} pic @param {number} side @param {string} [base] */
  function picture(pic, side, base) {
    return pic ? sprite({ url: sheetUrl(pic, base), wide: pic.wide, tall: pic.tall }, pic.f, side) : '';
  }

  /* A character as it stands: its skin or its class's own look, its pet beside it at half its size. */
  /** @param {any} one @param {number} [side] @param {string} [base] */
  function lookHtml(one, side = 40, base = '') {
    if (!one || !one.art) return '';
    const hero = picture(one.art.hero, side, base);
    const pet = picture(one.art.pet, Math.round(side * .5), base);
    return '<span class="roster-look">' + (hero || '<span class="roster-look-empty" aria-hidden="true"></span>') + pet + '</span>';
  }

  /*
   * Opening a character in a tool: the Characters page says which one, then
   * goes to the tool; the tool asks once it has drawn itself.
   */
  /** @type {Record<string, string>} */
  const wanted = {};
  /** @param {string} module @param {string} id */
  function want(module, id) { wanted[module] = id; }
  /** @param {string} module @returns {string | null} */
  function takeWanted(module) {
    const id = wanted[module] || null;
    delete wanted[module];
    return id;
  }

  /* A character's look, small, for the tab that belongs to it: its skin, so two Wizards are told apart. */
  /** @param {string} module @param {unknown} ref */
  function tabLook(module, ref) {
    const one = ref ? store().linkedTo(module, ref) : null;
    if (!one || !one.art || !one.art.hero) return '';
    const drawn = picture(one.art.hero, 18);
    if (!drawn) return '';
    const said = one.name + (one.skin || one.klass ? ' · ' + (one.skin || one.klass) : '');
    return '<span class="tab-look" title="' + escapeText(said) + '" aria-hidden="true">' + drawn + '</span>';
  }

  /** @param {unknown} value */
  function escapeText(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  }

  /*
   * The picker a tool puts by its tabs: whose tab this is.
   *
   * A button that shows the character the tab belongs to, as it looks (its
   * skin), its name and its skin or class; or, for a tab of nobody's, says
   * so. It opens a short list: every character, each saying what choosing it
   * does - a character that already has its own tab in this tool is taken
   * there, one that has none is given this tab - and "Nobody's" to free it.
   * Characters are made on the Characters page, which the list links to.
   *
   *   current()  the record on show
   *   go(ref)    show that record
   */
  /**
   * @param {any} doc
   * @param {string} module
   * @param {{ current: () => any, go: (ref: string) => any, make?: any, say?: (value: string) => string }} options
   */
  function picker(doc, module, { current, go, say }) {
    const words = typeof say === 'function' ? say : (/** @type {string} */ value) => value;
    const box = doc.createElement('div');
    box.className = 'roster-pick';
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'roster-pick-button';
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    const menu = doc.createElement('div');
    menu.className = 'roster-pick-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    box.append(button, menu);

    /** @param {any} one */
    const subOf = one => (one.skin || one.klass || words('No class yet'));

    function refreshPicker() {
      const roster = store();
      const here = current();
      const on = roster.linkedTo(module, here);
      box.classList.toggle('is-joined', Boolean(on));
      button.title = words(on ? 'Whose tab this is: choose another character, or none' : 'Give this tab to one of your characters');
      button.innerHTML = on
        ? '<span class="roster-pick-look">' + (lookHtml(on, 24) || '') + '</span>'
          + '<span class="roster-pick-words"><span class="roster-pick-name">' + escapeText(on.name) + '</span>'
          + '<span class="roster-pick-sub">' + escapeText(subOf(on)) + '</span></span><span class="roster-pick-caret" aria-hidden="true">▾</span>'
        : '<span class="roster-pick-look is-empty" aria-hidden="true"></span>'
          + '<span class="roster-pick-words"><span class="roster-pick-name">' + escapeText(words('No character')) + '</span>'
          + '<span class="roster-pick-sub">' + escapeText(words('Give this tab to one')) + '</span></span><span class="roster-pick-caret" aria-hidden="true">▾</span>';
      const list = roster.list();
      const rows = list.map(one => {
        const mine = on && on.id === one.id;
        const theirs = one.links[module];
        const note = mine ? words('This tab')
          : theirs && theirs !== here ? words('Has its own tab: go to it')
            : words('Give it this tab');
        return '<button type="button" role="menuitemradio" class="roster-pick-item" aria-checked="' + (mine ? 'true' : 'false') + '" data-pick="' + escapeText(one.id) + '">'
          + '<span class="roster-pick-look">' + (lookHtml(one, 24) || '') + '</span>'
          + '<span class="roster-pick-words"><span class="roster-pick-name">' + escapeText(one.name)
          + ' <small>' + escapeText(subOf(one)) + '</small></span>'
          + '<span class="roster-pick-sub">' + escapeText(note) + '</span></span>'
          + (mine ? '<span class="roster-pick-tick" aria-hidden="true">✓</span>' : '') + '</button>';
      }).join('');
      menu.innerHTML = '<p class="roster-pick-head">' + escapeText(words('Whose tab is this?')) + '</p>'
        + (rows || '<p class="roster-pick-none">' + escapeText(words('No character yet.')) + '</p>')
        + (on ? '<button type="button" role="menuitem" class="roster-pick-item is-free" data-pick="">'
          + '<span class="roster-pick-look is-empty" aria-hidden="true"></span><span class="roster-pick-words"><span class="roster-pick-name">'
          + escapeText(words("Nobody's")) + '</span><span class="roster-pick-sub">' + escapeText(words('The tab stays, without a character'))
          + '</span></span></button>' : '')
        + '<a class="roster-pick-manage" href="#characters">' + escapeText(words(list.length ? 'Make or change characters' : 'Make a character')) + ' →</a>';
    }

    /** @param {boolean} open */
    function show(open) {
      menu.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      box.classList.toggle('is-open', open);
      if (open) {
        const first = menu.querySelector('[aria-checked="true"], .roster-pick-item');
        if (first) first.focus({ preventScroll: true });
      }
    }

    button.addEventListener('click', () => show(menu.hidden));
    menu.addEventListener('click', (/** @type {any} */ event) => {
      const item = event.target.closest('[data-pick]');
      if (event.target.closest('.roster-pick-manage')) { show(false); return; }
      if (!item) return;
      const roster = store();
      const here = current();
      const id = item.dataset.pick;
      show(false);
      button.focus({ preventScroll: true });
      if (!id) { roster.unlink(module, here); refreshPicker(); return; }
      const one = roster.get(id);
      if (!one) return;
      const theirs = one.links[module];
      roster.setActive(id);
      if (theirs && theirs !== here && go(theirs) !== false) { refreshPicker(); return; }
      roster.link(id, module, here);
      refreshPicker();
    });
    box.addEventListener('keydown', (/** @type {any} */ event) => {
      if (menu.hidden) return;
      if (event.key === 'Escape') { event.preventDefault(); show(false); button.focus({ preventScroll: true }); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const items = [...menu.querySelectorAll('.roster-pick-item, .roster-pick-manage')];
      const at = items.indexOf(doc.activeElement);
      const next = items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      if (next) next.focus();
    });
    doc.addEventListener('pointerdown', (/** @type {any} */ event) => { if (!menu.hidden && !box.contains(event.target)) show(false); });
    box.addEventListener('focusout', (/** @type {any} */ event) => { if (!menu.hidden && event.relatedTarget && !box.contains(event.relatedTarget)) show(false); });
    store().subscribe(refreshPicker);
    refreshPicker();
    return { element: box, refresh: refreshPicker };
  }

  /*
   * What a tool does when it is asked to open a character: show that
   * character's record, or make one for it when it has none.
   */
  /**
   * @param {string} module
   * @param {{ exists: (ref: string) => boolean, go: (ref: string) => any, make?: (one: Character) => any }} options
   */
  function openWanted(module, { exists, go, make }) {
    const id = takeWanted(module);
    if (!id) return false;
    const roster = store();
    const one = roster.get(id);
    if (!one) return false;
    roster.setActive(id);
    const theirs = one.links[module];
    if (theirs && exists(theirs)) { go(theirs); return true; }
    const made = make ? make(one) : null;
    if (made) roster.link(id, module, made);
    return Boolean(made);
  }

  return {
    KEY, TOOLS, RARITIES, PET_OPEN, PET_CAP, STAT_KEYS, HANDS, NAME_MAX, SHEETS,
    character, normalize, create, store, want, takeWanted, picker, openWanted,
    sprite, picture, lookHtml, sheetUrl, tabLook
  };
});
