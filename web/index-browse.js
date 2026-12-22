/*
 * The Index's way of browsing: families on the left, the list in the middle,
 * the card on the right.
 *
 * web/index-page.js reads the records, the status effects, the dungeon
 * difficulties and RealmEye's archive, and draws the card. This draws the
 * rest out of what it read: the families a reader comes for (dungeons by
 * difficulty, biomes by level, enemies by role, gear by slot, the bag by
 * shelf...), each one narrowed and grouped in the middle, and it asks the
 * card to show whatever is picked. A link taken inside the card is followed
 * here too, through the `realmindex:card` event.
 *
 * Two kinds of category are kept apart on purpose:
 *   families   each member is a record with its own card (a dungeon, a class)
 *   filters    a property many records share (a tier, soulbound, a biome)
 *
 * The view lives in the address (#index?f=dungeons&s=end&open=...) so it can
 * be shared and Back undoes a step. Everything here is English; the site is.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const n0 = n => Number(n).toLocaleString('en-US');
  const L = r => r.labels || [];
  const bundle = () => window.ROTMG_BUNDLE || null;

  /* ================================================================== *
   * What the Index read, seen as families                                *
   * ================================================================== */
  const IX = {};
  let D = null;                                   // RealmIndex.data()

  // A picture file dropped on the way is asked for once more before the page goes without.
  const twice = ask => ask().catch(() => new Promise(done => setTimeout(done, 600)).then(ask));

  async function readExtras() {
    const b = bundle();
    const read = file => b && b.cardFiles && b.cardFiles[file] !== undefined
      ? Promise.resolve().then(() => JSON.parse(b.cardFiles[file]))
      : twice(() => fetch(file).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))));
    const image = file => (b && b.cardImages && b.cardImages[file]) || file;
    // The biomes' beacons, the pictures the site keeps for the atlas.
    IX.beacons = await read('assets/realm-biomes/index.json').then(j => j.beacons || null).catch(() => null);
    IX.beaconSrc = file => image('assets/realm-biomes/' + encodeURIComponent(file));
    // The creatures' walking loops: carried inside the kept copy, beside the served one.
    const carried = b && b.realmMonsterAnimations;
    IX.moving = carried ? Object.fromEntries(Object.keys(carried).map(k => [k, k]))
      : await read('assets/realm-monster-animations/index.json').catch(() => ({}));
    IX.loopSrc = key => carried ? carried[key] : image('assets/realm-monster-animations/' + encodeURIComponent(IX.moving[key]));
    await readSheet();
  }

  /*
   * Which rectangles of the sheet are empty: invisible objects (spawners,
   * triggers) carry a transparent sprite, and a representative picture must
   * never be one of those. Decoded with createImageBitmap: an <img>'s
   * decode() can wait seconds for the first paint.
   */
  let alpha = null;
  async function readSheet() {
    try {
      const b = bundle();
      const ix = window.ROTMG_SHARED_DATA && window.ROTMG_SHARED_DATA.index, mark = ix && (ix.built || (ix.from && ix.from.build));
      const blob = await twice(() => fetch((b && b.indexSheet) || 'assets/index/sheet.png' + (mark ? '?v=' + encodeURIComponent(mark) : '')).then(r => r.ok ? r.blob() : Promise.reject(new Error('HTTP ' + r.status))));
      const img = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      alpha = { w: img.width, data: g.getImageData(0, 0, img.width, img.height).data };
    } catch (err) { alpha = null; }
  }
  const blankCache = new Map();
  IX.isBlank = rect => {
    if (!alpha || !rect) return false;
    const key = rect.join(',');
    if (blankCache.has(key)) return blankCache.get(key);
    const [x, y, w, h] = rect;
    let seen = 0;
    for (let j = 0; j < h && seen < 3; j++) for (let i = 0; i < w; i++) if (alpha.data[((y + j) * alpha.w + x + i) * 4 + 3] > 24) { if (++seen >= 3) break; }
    blankCache.set(key, seen < 3);
    return seen < 3;
  };

  function readRecords() {
    narrowWords = null;
    IX.records = D.all;
    IX.list = [...D.all.values()].filter(r => !r.folded);
    IX.slots = D.slots || {};
    // What each record inflicts, grants or shrugs off, read from the status records.
    IX.statusOf = new Map();
    const add = (id, name, how, x) => (IX.statusOf.get(id) || IX.statusOf.set(id, []).get(id)).push({ name, how, duration: x && x.duration });
    for (const r of IX.list) {
      if (r.kind !== 'status' || !r.status) continue;
      const e = r.status;
      for (const x of e.inflicts || []) add(x.id, e.name, 'inflicts', x);
      for (const x of e.grants || []) add(x.id, e.name, 'grants', x);
      for (const x of e.inflictedBy || []) add(x.id, e.name, 'inflicts on players', x);
      for (const id of e.immune || []) add(id, e.name, 'immune to');
    }
    readArchive();
  }
  // RealmEye's archive, once read: where creatures live, the roles their rosters give them.
  function readArchive() {
    const a = D.archive();
    IX.foundIn = a ? a.livesIn : null;
    IX.rosterRole = a ? a.roles : null;
  }
  const archiveOf = r => (r && r.realmeyeArchive) || null;

  /* ---------------- what a record is ---------------- */
  const FAMILY = r => r.family || (r.use ? 'use' : r.kind);
  IX.isGear = r => r.kind === 'item' && !r.use && !r.family && r.slot !== undefined && r.slot !== 10;
  IX.difficultyOf = r => (r && r.kind === 'portal' && D.difficulty(r)) || null;
  IX.kindSay = r => {
    if (r.kind === 'status') return r.tone === 'good' ? 'Buff' : 'Debuff';
    if (r.kind === 'enemy') {
      // The most specific role first: a Hero or an Encounter is often flagged god too.
      const roster = IX.rosterRole && IX.rosterRole.get(r.id);
      if (L(r).includes('HERO') || r.role === 'hero' || (roster && roster.has('hero'))) return 'Hero of Oryx';
      if (L(r).some(l => /ENCOUNTER$/.test(l)) || r.role === 'encounter' || (roster && roster.has('encounter'))) return 'Encounter';
      if (L(r).includes('BOSS') || (roster && (roster.has('boss') || roster.has('treasure_boss')))) return 'Boss';
      if (L(r).includes('MINIBOSS') || (roster && roster.has('miniboss'))) return 'Miniboss';
      if (r.god) return 'God';
      return 'Enemy';
    }
    if (IX.isGear(r)) return (IX.slots[r.slot] || ['Gear'])[0] + (r.tier !== undefined ? ' · T' + r.tier : L(r).includes('UT') ? ' · UT' : L(r).includes('ST') ? ' · ST' : '');
    if (r.kind === 'item' && ['use', 'consumable', 'other', 'material'].includes(FAMILY(r))) return SHELF_ONE[bagShelf(r)] || 'Consumable';
    return ({ portal: 'Dungeon', place: 'Biome', class: 'Class', skin: 'Skin', set: 'Set', enchant: 'Enchantment', pool: 'Pool', use: 'Consumable', event: 'Event' })[FAMILY(r)]
      || FAMILY(r)[0].toUpperCase() + FAMILY(r).slice(1);
  };
  const KCLASS = r => 'is-' + (r.kind === 'item' && (r.use || r.family) ? 'use' : r.kind);

  /* ---------------- pictures ---------------- */
  /*
   * A biome is drawn by its beacon. The rookie bands share their region's
   * (every desert the Desert beacon), the forests the Forest one.
   */
  const BEACON_OF = { 'Ancient City': 'Abandoned City', 'Coral Reef': 'Coral Reefs', 'Nature Ruins': 'Forest', 'Low Forest': 'Forest',
    'High Forest': 'Forest', 'Mid Plains': 'Plains', 'High Plains': 'Plains', 'Low Desert': 'Desert', 'Mid Desert': 'Desert', 'High Desert': 'Desert' };
  IX.beaconOf = r => (r && r.kind === 'place' && IX.beacons && IX.beacons[BEACON_OF[r.name] || r.name]) || null;
  // How hard a biome is, as its beacon's caption says it ("Abandoned City Beacon (Adept)"); the high bands are the Highlands.
  IX.BIOME_LEVELS = ['Rookie', 'Highlands', 'Adept', 'Veteran', 'Seasonal', 'Other'];
  IX.biomeLevel = r => {
    if (/^High /.test(r.name)) return 'Highlands';
    const b = IX.beaconOf(r), m = b && String(b.alt || '').match(/\((\w+)\)/);
    if (m && IX.BIOME_LEVELS.includes(m[1])) return m[1];
    // A beacon captioned with no level is a season's: Eternal Frost, Relentless Springs.
    return b ? 'Seasonal' : 'Other';
  };
  IX.loopOf = r => { const key = [r.clientId, r.alias, r.name].find(k => k && IX.moving && IX.moving[k]); return key ? IX.loopSrc(key) : ''; };

  IX.art = function art(r, px = 32) {
    if (!r) return glyph('?', 'none', px);
    // An event is drawn by the creature that stands for it, or by its initials when none does.
    if (r.kind === 'event') {
      const face = r.artOf && D.all.get(r.artOf);
      return face ? IX.art(face, px) : glyph(initials(r.name), 'none', px);
    }
    if (r.statusArt && D.statusSheet) return slice((bundle() && bundle().statusSheet) || 'assets/index/status-icons.png', D.statusSheet, r.statusArt, px,
      // The game draws a lowered stat with the raised stat's icon in red.
      r.name === 'Stat Reduction' ? 'filter:grayscale(1) sepia(1) saturate(6) hue-rotate(-40deg) brightness(.95)' : '');
    const beacon = IX.beaconOf(r);
    if (beacon) return '<img class="ixb-pic is-beacon" src="' + IX.beaconSrc(beacon.file) + '" alt="" style="width:' + px + 'px;height:' + px + 'px">';
    // A creature that moves is drawn moving: its walking loop, cut for the atlas.
    const loop = r.kind === 'enemy' && IX.loopOf(r);
    if (loop) return '<img class="ixb-pic" src="' + esc(loop) + '" alt="" loading="lazy" style="width:' + px + 'px;height:' + px + 'px;' + inkOf(r, px / 16) + '">';
    const pic = picFor(r);
    if (pic && D.sheet) return slice((bundle() && bundle().indexSheet) || 'assets/index/sheet.png', D.sheet, pic, px, inkOf(r, px / Math.max(pic[2], pic[3], 8)));
    return glyph(initials(r.name), r.kind === 'status' ? r.tone : 'none', px);
  };
  /*
   * A picture sheet that is a data: URI, written once.
   *
   * In the downloadable copy the sheet is not an address but its own bytes,
   * over a megabyte of them, and every small picture used to repeat all of it
   * in its style. The family landing draws hundreds of pictures, so the page
   * it was building passed what a string can hold and the Index stayed empty.
   * The sheet is declared here as a rule of its own, once per sheet however
   * often the Index is opened, and each picture only names the rule.
   */
  const sheetClasses = new Map();
  function sheetClass(url) {
    if (!/^data:/i.test(url)) return '';
    let name = sheetClasses.get(url);
    if (!name) {
      name = 'ixb-sheet-' + sheetClasses.size;
      sheetClasses.set(url, name);
      let rules = $('ixbSheets');
      if (!rules) {
        rules = document.createElement('style');
        rules.id = 'ixbSheets';
        document.head.appendChild(rules);
      }
      rules.appendChild(document.createTextNode('.' + name + '{background-image:url(' + url + ')}'));
    }
    return name;
  }
  /*
   * A picture of someone - a skin, a class, a creature - wears the one outline
   * every page lays on a character (web/outline.js). It is laid on here, by
   * kind, so whatever the next client update brings of those kinds has it.
   */
  const inkOf = (r, scale) => (r.kind === 'skin' || r.kind === 'class' || r.kind === 'enemy') && window.RealmOutline
    ? 'filter:' + window.RealmOutline.filter(scale) : '';
  function slice(url, sheet, [x, y, w, h], px, extra = '') {
    const z = px / Math.max(w, h, 8);
    const shared = sheetClass(url);
    return '<span class="ixb-art' + (shared ? ' ' + shared : '') + '" style="' + extra + ';width:' + w * z + 'px;height:' + h * z + 'px;'
      + (shared ? '' : 'background-image:url(' + url + ');')
      + 'background-size:' + sheet.wide * z + 'px ' + sheet.tall * z + 'px;background-position:' + (-x * z) + 'px ' + (-y * z) + 'px"></span>';
  }
  const initials = name => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const glyph = (text, tone, px) => '<span class="ixb-glyph is-' + tone + '" style="width:' + px + 'px;height:' + px + 'px;font-size:' + Math.max(8, px * 0.38) + 'px">' + esc(text) + '</span>';

  /*
   * The picture a record is drawn with when the client gave it none: a
   * spawner is drawn as what it brings, a pool as what rolls from it.
   */
  const byName = new Map();
  let named = null;
  const POOL_SHORT = { lod: 'Lair of Draconis', tomb: 'Tomb of the Ancients', nest: 'The Nest', hudl: 'Heroic Undead Lair',
    iabyss: 'Heroic Abyss of Demons', kogbold: 'Kogbold Steamworks', aoo: 'Avatar of Oryx' };
  function poolNamesake(r) {
    if (!named) {
      named = new Map();
      const rank = { portal: 0, set: 1, enchant: 2, item: 3, enemy: 4 };
      for (const one of IX.records.values()) {
        if (one.hidden || one.folded || !one.art || !(one.kind in rank) || IX.isBlank(one.art)) continue;
        const k = String(one.name).toLowerCase(), was = named.get(k);
        if (!was || rank[one.kind] < rank[was.kind]) named.set(k, one);
      }
    }
    const base = String(r.name).replace(/ Pool$/, '').replace(/^(AI|Test) /, '');
    const tries = [base, 'The ' + base, base + ' Tarot Card', 'The ' + base + ' Tarot Card', base + ' Card', 'Path of the ' + base, base + ' Set', POOL_SHORT[base.toLowerCase()] || ''];
    for (const t of tries) { const one = t && named.get(t.toLowerCase()); if (one) return one; }
    return null;
  }
  function picFor(r) {
    if (r.kind === 'place' && (!r.art || IX.isBlank(r.art))) {
      for (const [how, id] of r.in || []) {
        const one = how === 'was seen in' && IX.records.get(id);
        if (one && one.art && !IX.isBlank(one.art)) return one.art;
      }
    }
    if (r.kind === 'pool') {
      const one = poolNamesake(r);
      if (one) return one.art;
      for (const [how, id] of r.in || []) {
        const it = how === 'rolls from' && IX.records.get(id);
        if (it && !it.hidden && it.art && !IX.isBlank(it.art)) return it.art;
      }
    }
    if (r.spawns || /Spawner/i.test(r.name)) {
      if (!byName.size) for (const one of IX.records.values()) if (one.kind === 'enemy' && !one.spawns && one.art && !IX.isBlank(one.art)) byName.set(one.name, one);
      // "SpecPen Jailer Spawner Deep Sea" -> "SpecPen Jailer", then "Jailer".
      const words = String(r.name).replace(/\s*Spawner\b.*$/i, '').trim().split(/\s+/);
      for (let i = 0; i < words.length; i++) { const it = byName.get(words.slice(i).join(' ')); if (it) return it.art; }
    }
    return r.art && !IX.isBlank(r.art) ? r.art : null;
  }
  IX.hasPicture = r => Boolean(r && (r.statusArt || IX.beaconOf(r) || picFor(r) || (r.kind === 'event' && r.artOf)));
  // Machinery rather than things: an enemy or a portal the client never drew.
  IX.isTechnical = r => (r.kind === 'enemy' || r.kind === 'portal') && !IX.hasPicture(r);

  /* ---------------- dungeons: the main one, the rest under it ---------------- */
  /*
   * A portal that is a piece of a dungeon (a teleporter inside Untaris, the
   * Wine Cellar's locked door, the boss room of the Lost Halls) or its old
   * version (Legacy Pirate Cave) belongs under that dungeon, not beside it.
   */
  // Model caches have the browse lifetime; catalogue and classifiers stay live.
  const families = IndexFamilies.createFamilies({
    getList: () => IX.list,
    getRecord: id => IX.records.get(id),
    getSlots: () => IX.slots,
    getDomains: () => IX.domains,
    getFoundIn: () => IX.foundIn,
    setSidePortals: ids => { IX.sidePortals = ids; },
    setHolderOf: holders => { IX.holderOf = holders; },
    setDomains: domains => { IX.domains = domains; },
    getBiomeLevels: () => IX.BIOME_LEVELS,
    difficultyOf: r => IX.difficultyOf(r),
    portalHome: r => IX.portalHome(r),
    isEventDungeon: r => IX.isEventDungeon(r),
    isSidePortal: r => IX.isSidePortal(r),
    isTechnical: r => IX.isTechnical(r),
    hasPicture: r => IX.hasPicture(r),
    picKey: r => IX.picKey(r),
    isGear: r => IX.isGear(r),
    kindSay: r => IX.kindSay(r),
    biomeLevel: r => IX.biomeLevel(r),
    bagShelf: r => bagShelf(r)
  });
  IX.portalHome = families.portalHome;
  IX.isEventDungeon = families.isEventDungeon;
  IX.isSidePortal = families.isSidePortal;

  /* ---------------- the bag, by shelf ---------------- */
  const SHELF_ONE = { potions: 'Potion', chests: 'Chest', keys: 'Key', blueprints: 'Blueprint', materials: 'Material', pets: 'Pet item',
    dyes: 'Dye', styles: 'Item style', titles: 'Title', emotes: 'Emote', tarot: 'Artifact', unlockers: 'Skin unlocker', other: 'Consumable' };
  function bagShelf(r) {
    const f = FAMILY(r), n = String(r.name);
    if (/Blueprint/.test(n)) return 'blueprints';
    if (f === 'skin unlocker') return 'unlockers';
    if (f === 'key' || /\bKey\b/.test(n)) return 'keys';
    if (f === 'dye') return 'dyes';
    if (L(r).includes('SHADER') || /\bStyle( Remover)?$/.test(n)) return 'styles';
    if (f === 'title' || L(r).includes('TITLE') || /Title Unlocker$/.test(n)) return 'titles';
    if (f === 'emote' || f === 'entrance' || f === 'gravestone') return 'emotes';
    if (f === 'pet egg' || f === 'pet skin' || /\b(Egg|Pet Treat|Treat|Pet Food|Feed)\b/.test(n)) return 'pets';
    if (f === 'artifact') return 'tarot';
    if (L(r).includes('STATPOTION') || /\b(Potion|Elixir|Tincture|Effusion)\b/.test(n)) return 'potions';
    if (['material', 'shard', 'mark', 'enchant dust', 'token', 'supporter reward'].includes(f)) return 'materials';
    if (/\b(Chest|Mystery|Box|Crate|Gift|Pack|Bundle|Cache|Goodie Bag|Parcel|Treasure|Present|Lootbox)\b/.test(n)) return 'chests';
    return 'other';
  }

  /* ---------------- the families ---------------- */
  // Judged by the picture itself: two records can share one sprite.
  IX.picKey = r => {
    const b = IX.beaconOf(r);
    if (b) return 'beacon,' + b.file;
    const a = r && (r.statusArt ? ['s', r.name === 'Stat Reduction' ? 'red' : '', ...r.statusArt] : picFor(r));
    return a ? a.join(',') : '';
  };
  const buildDomains = families.buildDomains;
  IX.technical = families.technical;
  IX.domain = families.domain;
  IX.groupOf = families.groupOf;
  const isKind = families.isKind;

  /* Search owns its name cache; the catalogue and classifiers stay live here. */
  const searcher = IndexSearch.createSearch({
    getRecords: () => IX.list,
    isTechnical: r => IX.isTechnical(r),
    kindSay: r => IX.kindSay(r),
    isGear: r => IX.isGear(r),
    getNarrows: () => narrows(),
    compare: (a, b) => (handAt(a) - handAt(b)) || (a.slot || 99) - (b.slot || 99) || bestTier(b) - bestTier(a) || String(a.name).localeCompare(b.name)
  });
  IX.search = searcher.search;
  // What the page asks: the same matching, with the words that name a tier, a kind of gear or a class read as such.
  IX.ask = searcher.ask;
  const handAt = r => ['weapon', 'ability', 'armor', 'ring'].indexOf(r.hand) + 1 || 9;
  const bestTier = r => (r.tier !== undefined ? r.tier : L(r).includes('UT') ? 15 : L(r).includes('ST') ? 16 : 0);
  /** The words a player types for a property: "ut", "t14", "ring", "armour", "wizard". */
  let narrowWords = null;
  function narrows() {
    if (narrowWords) return narrowWords;
    const out = new Map(), gear = test => r => IX.isGear(r) && test(r);
    for (const t of TIERS) out.set(/\d/.test(t) ? 't' + t : t.toLowerCase(), { say: tierSay(t), sort: 'tier', id: t, test: r => (IX.isGear(r) && tierOf(r) === t) || (t === 'ST' && r.kind === 'set') });
    for (const [slot, [say]] of Object.entries(IX.slots)) {
      const one = { say, sort: 'slot', id: slot, test: gear(r => String(r.slot) === slot) };
      out.set(say.toLowerCase().split(' ')[0], one);
    }
    for (const [other, word] of [['staves', 'staff'], ['helmet', 'helm'], ['star', 'shuriken']]) if (out.has(word)) out.set(other, out.get(word));
    for (const [hand, words] of [['weapon', ['weapon']], ['ability', ['ability', 'abilities']], ['armor', ['armor', 'armour']]]) {
      const one = { say: HAND_SAY[hand], sort: 'hand', id: hand, test: gear(r => r.hand === hand) };
      for (const w of words) out.set(w, one);
    }
    for (const id of IX.domain('classes').ids) {
      const c = IX.records.get(id);
      out.set(String(c.name).toLowerCase(), { say: c.name, sort: 'class', id, test: r => r.kind === 'set' ? setClass(r) === id : IX.isGear(r) && classHolds(id, r) });
    }
    return narrowWords = out;
  }

  /* Shared display classifiers remain live; selection and options own no UI state. */
  const filterModel = IndexFilter.createFilter({
    getState: () => S,
    getRecord: id => IX.records.get(id),
    getSidePortals: () => IX.sidePortals,
    getTags: () => TAGS,
    getClasses: () => IX.domain('classes').ids.map(id => IX.records.get(id)),
    getHands: () => Object.keys(HAND_SAY),
    rankOfPlace: p => rankOfPlace(p),
    tierOf: r => tierOf(r),
    statusesOf: (r, hows) => statusesOf(r, hows),
    setClass: r => setClass(r),
    scalesOf: r => scalesOf(r),
    placeOf: r => placeOf(r),
    gaveTo: (r, cls, hand) => gaveTo(r, cls, hand),
    holds: (r, cls) => classHolds(cls, r),
    figureOf: (r, key) => figureOf(r, key)
  });
  const selectRows = filterModel.select;
  const prepareFacets = filterModel.options;

  /* Grouping owns ordered data; classifiers and catalogue lookups stay live. */
  const grouped = IndexGrouping.createGrouping({
    getRecord: id => IX.records.get(id),
    isSidePortal: r => IX.isSidePortal(r),
    getGroup: by => GROUP[by]
  }).grouped;

  /* ================================================================== *
   * The page                                                             *
   * ================================================================== */
  const ORDER = ['classes', 'dungeons', 'biomes', 'events', 'status', 'enemies', 'gear', 'sets', 'skins', 'bag', 'enchants'];
  // A family drawn as a wall of pictures by default: few members, each a thing with a card.
  const VISUAL = new Set(['dungeons', 'biomes', 'events', 'status', 'sets', 'skins']);

  /* ---------------- state, kept in the address ---------------- */
  const KEYS = ['f', 's', 'q', 'qf', 'by', 'view', 'sort', 'tier', 'hold', 'inf', 'gra', 'cls', 'scl', 'home', 'dcls', 'dh', 'open', 'wide'];
  const S = { tags: new Set(), tech: false };
  function readHash() {
    const hash = location.hash.replace(/^#\/?/, '');
    const at = hash.indexOf('?');
    const p = new URLSearchParams(at < 0 ? '' : hash.slice(at + 1));
    for (const k of KEYS) S[k] = p.get(k) || '';
    S.tags = new Set((p.get('tags') || '').split(',').filter(Boolean));
    S.tech = p.get('tech') === '1';
    if (S.sort && !(S.f === 'classes' ? STAT_ORDER : Object.keys(SORTS)).includes(S.sort)) S.sort = '';
    placeOpen();
  }
  /*
   * An address that only names a card (a link from What's New, the atlas, a
   * friend) opens it among its own kind: its family and section on the left,
   * the list beside it. True when the page has to be drawn for it.
   */
  function placeOpen() {
    if (!S.open || S.f || S.q.trim()) return false;
    const r = IX.records.get(S.open), id = r && r.folded && IX.records.has(r.folded) ? r.folded : S.open;
    const f = families.familyMembership().get(id), d = f && IX.domain(f);
    if (!d) return false;
    S.f = f;
    S.s = d.groups.length > 1 ? (d.groups.find(g => g.ids.includes(id)) || { id: '' }).id : '';
    return true;
  }
  const stepNow = () => ['f', 's', 'open'].map(k => S[k]).join('|');
  let lastStep = null;
  function writeHash() {
    // Drawn again while another page has the window (a card that sent the reader to the map): that page's address stays.
    if (document.body.dataset.page !== 'index') return;
    const p = new URLSearchParams();
    for (const k of KEYS) if (S[k]) p.set(k, S[k]);
    if (S.tags.size) p.set('tags', [...S.tags].join(','));
    if (S.tech) p.set('tech', '1');
    const query = p.toString();
    const url = location.pathname + location.search + '#index' + (query ? '?' + query : '');
    // A new family, section or card is a step Back can undo; typing and filtering are not.
    const step = stepNow();
    if (lastStep !== null && step !== lastStep) history.pushState(null, '', url); else history.replaceState(null, '', url);
    lastStep = step;
  }
  const FILTERS = ['tier', 'hold', 'inf', 'gra', 'cls', 'scl', 'home', 'dcls', 'dh'];
  const clearFilters = () => { for (const k of FILTERS) S[k] = ''; S.tags.clear(); };

  /* ---------------- what a line shows, given where it is ---------------- */
  const statusesOf = (r, hows) => (IX.statusOf.get(r.id) || []).filter(x => hows.includes(x.how)).map(x => x.name);
  const tierOf = r => L(r).includes('UT') ? 'UT' : L(r).includes('ST') ? 'ST' : r.tier !== undefined ? String(r.tier) : '';
  const tierSay = t => /\d/.test(t) ? 'T' + t : t;
  // Where a creature lives: its biome before a dungeon it also turns up in.
  const placeOf = r => {
    const at = IX.foundIn && IX.foundIn.get(r.id);
    if (!at || !at.size) return null;
    const all = [...at].map(id => IX.records.get(id)).filter(Boolean);
    return all.find(p => p.kind === 'place') || all[0] || null;
  };
  const setClass = r => { const rel = ((archiveOf(r) || {}).relations || []).find(x => x.type === 'class' && x.to); return rel ? rel.to : ''; };
  /*
   * A name says less where its context already says it: "Rogue" under the
   * Rogue's skins, "Set" in the sets. The full name stays in the tooltip.
   */
  function shortName(r, ctx) {
    const full = r.said || r.name;
    let words = [];
    if (ctx && ctx.d && ctx.d.id === 'sets') words = ['Set'];
    if (ctx && ctx.d && ctx.d.id === 'skins' && ctx.g) words = [ctx.g.title];
    if (ctx && ctx.heading && ctx.d && (ctx.d.id === 'sets' || ctx.d.id === 'skins') && IX.records.has('class:' + ctx.heading)) words.push(ctx.heading);
    let name = full;
    for (const w of words) {
      const cut = name.replace(new RegExp('^' + w + '\\s*-\\s*|\\s+' + w + '$'), '').trim();
      if (cut) name = cut;
    }
    return name;
  }
  const TAGS = {
    sb: { say: 'Soulbound', test: r => Boolean(r.sb), fams: ['gear', 'bag'] },
    shiny: { say: 'Shiny', test: r => L(r).includes('SHINY'), fams: ['gear', 'skins'] },
    quest: { say: 'Quest', test: r => L(r).includes('QUEST'), fams: ['enemies'] }
  };
  const TIERS = ['UT', 'ST', ...Array.from({ length: 15 }, (_, i) => String(14 - i))];
  /*
   * The stats an item grows with, as the client says: a hit or a count over
   * a floor of a stat, a status that lasts longer with it, a bonus measured
   * as a share of it. A share of the same stat ("half your life off") is a
   * cost, not a scaling, and is left out.
   */
  const STAT_ORDER = ['MAXHP', 'MAXMP', 'ATT', 'DEF', 'SPD', 'DEX', 'VIT', 'WIS'];
  const STAT_SAY = { MAXHP: 'Life', MAXMP: 'Mana', ATT: 'Attack', DEF: 'Defense', SPD: 'Speed', DEX: 'Dexterity', VIT: 'Vitality', WIS: 'Wisdom' };
  const STAT_TINT = { MAXHP: '#58cfda', MAXMP: '#f4d24c', ATT: '#ca46dd', DEF: '#8b9cb3', SPD: '#58da6e', DEX: '#ff5f2a', VIT: '#dd0c32', WIS: '#4b9be7' };
  const STAT_SHORT = { MAXHP: 'HP', MAXMP: 'MP', ATT: 'ATT', DEF: 'DEF', SPD: 'SPD', DEX: 'DEX', VIT: 'VIT', WIS: 'WIS' };
  /*
   * What gear is ranked by. The damage a second is the card's own sum
   * (web/fiches-c.js), so a list and a card never say two numbers.
   */
  const cardSum = key => (window.RealmCardExtras || {})[key];
  const SORTS = {
    dps: { say: 'Damage a second', of: r => r.hand === 'weapon' && cardSum('dps') ? Math.round(cardSum('dps')(r)) : 0, show: v => n0(v) },
    range: { say: 'Range', of: r => r.hand === 'weapon' ? ((r.fires || [])[0] || {}).reach || 0 : 0, show: v => num(v) + ' tiles' },
    mana: { say: 'Mana cost', low: true, of: r => r.hand === 'ability' ? r.mp || 0 : 0, show: v => statWord('MAXMP', v + ' MP') }
  };
  for (const k of STAT_ORDER) SORTS[k] = { say: STAT_SHORT[k], stat: k, of: r => (r.worn || {})[k] || 0, show: v => statWord(k, (v > 0 ? '+' : '') + v) };
  const figureOf = (r, key) => SORTS[key] ? SORTS[key].of(r) : 1;
  const statTag = s => s === 'HP' ? 'MAXHP' : s === 'MP' || s === 'MAHMP' ? 'MAXMP' : s;
  const scaledMemo = new WeakMap();
  function scalesOf(r) {
    let got = scaledMemo.get(r);
    if (got) return got;
    const s = new Set(), c = r.cast;
    if (c && c.from !== undefined && (c.dmg || c.more >= 0.001)) s.add(statTag(c.stat || 'WIS'));
    for (const x of r.share || []) if (x.of && x.of !== x.stat) s.add(statTag(x.of));
    for (const x of r.rel || []) if (x.of && x.of !== x.stat) s.add(statTag(x.of));
    for (const x of r.conditions || []) {
      if (x.scalingStat) s.add(statTag(x.scalingStat));
      else if (x.wisMin || x.wisPerDuration) s.add('WIS');
    }
    got = STAT_ORDER.filter(k => s.has(k));
    scaledMemo.set(r, got);
    return got;
  }
  const placeRank = new Map();
  const rankOfPlace = p => p.kind === 'place' ? IX.BIOME_LEVELS.indexOf(IX.biomeLevel(p)) : 10 + (IX.difficultyOf(p) || 11);
  const GROUP = {
    section: { say: 'Section' },
    // UT and ST apart, the tiered ladder in one group, best first: one heading per tier would be a heading per two lines.
    tier: { say: 'Tier', key: r => { const t = tierOf(r); return t === 'UT' || t === 'ST' ? t : t ? 'Tiered' : 'Untiered'; }, order: k => ['UT', 'ST', 'Tiered', 'Untiered'].indexOf(k) },
    inflicts: { say: 'Status it inflicts', key: r => statusesOf(r, ['inflicts', 'inflicts on players'])[0] || 'None', last: 'None' },
    // The realm's biomes first, rookie to seasonal, then the dungeons from the easiest.
    place: { say: 'Where it lives', key: r => { const p = placeOf(r); if (!p) return 'No known home'; placeRank.set(p.name, rankOfPlace(p)); return p.name; },
      order: k => placeRank.get(k) || 0, last: 'No known home' },
    cls: { say: 'Class', key: r => { const c = IX.records.get(setClass(r)); return c ? c.name : 'Not tied to a class'; }, order: k => k === 'Not tied to a class' ? 1 : 0 },
    // One ranked list, offered when a sort is on.
    flat: { say: 'One list', key: () => 'All' },
    letter: { say: 'A–Z', key: r => String(r.name).replace(/^The\s+/, '')[0].toUpperCase(), order: k => k.charCodeAt(0) }
  };
  const groupsFor = (f, g) => ['section', ...({ gear: ['tier', 'inflicts'], enemies: ['place'], sets: ['cls', 'letter'], dungeons: ['letter'],
    bag: ['letter'], enchants: ['letter'], skins: g ? [] : ['letter'] }[f] || [])];
  // A chosen gear slot reads best by tier.
  const defaultBy = (d, g) => d.id === 'gear' && g ? 'tier' : 'section';

  /* ---------------- favourites, the card's own ---------------- */
  const loved = () => (D && D.loved && D.loved()) || new Set();
  const HANDS = 'rotmg-tools/index-hands';
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || '[]'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return []; } };
  const kept = store(HANDS), hands = new Set(Array.isArray(kept) ? kept : []);

  /* ---------------- rail ---------------- */
  const HAND_SAY ={ weapon: 'Weapons', ability: 'Abilities', armor: 'Armor', ring: 'Rings' };
  /*
   * What a dungeon gives, by class and by hand. RealmEye's word, like every
   * drop here: the gear its page lists among the notable drops, and the gear
   * that lists a boss living in that dungeon (or the dungeon itself) as its
   * source. A part of a dungeon (a boss room, an old version) gives to its
   * main one. Best first: ST and UT, then the highest tier.
   */
  const dungeonGives = families.dungeonGives;
  const classHolds = families.classHolds;
  const gaveTo = families.gaveTo;
  // One slot a hand is drawn by: the sword for weapons, the spell for abilities, the leather armour, the ring.
  const HAND_PIC = { weapon: 1, ability: 11, armor: 6, ring: 9 };
  // What the filter found in a dungeon, as small pictures, best first.
  function lootStrip(r, max) {
    if (r.kind !== 'portal' || !(S.dcls || S.dh)) return '';
    const found = gaveTo(r, S.dcls, S.dh);
    if (!found.length) return '';
    // The hover list names them; a browser tooltip on top of it would only be a second window.
    return '<span class="ixb-loot">'
      + found.slice(0, max).map(g => '<span>' + IX.art(g, 16) + '</span>').join('')
      + (found.length > max ? '<small>+' + (found.length - max) + '</small>' : '') + '</span>';
  }

  /*
   * The same list, on hover: a small window beside the dungeon naming what the
   * filter found, each piece with what it does, to be reached with the pointer
   * and clicked. It is only ever a preview; a click on the dungeon opens its card.
   */
  const num = v => Number.isInteger(v) ? String(v) : String(+Number(v).toFixed(1));
  const statWord = (k, text) => '<b style="color:' + (STAT_TINT[k] || 'inherit') + '">' + esc(text) + '</b>';
  /*
   * How many shots leave at once, for a line of a list. A weapon of several
   * kinds of shot (Damnation's ball and its two chains) gives the damage of
   * the first alone, so the others are counted apart, never multiplied by it;
   * one whose volleys differ says from how many to how many.
   */
  function shotsSay(g) {
    const f = g.fires[0], own = g.fires.filter(x => x.subattack), all = own.length ? own : [f];
    const many = Math.round((g.cast && g.cast.shots) || (cardSum('shots') ? cardSum('shots')(g) : g.shots) || 1);
    if (all.some(x => x.low !== f.low || x.high !== f.high)) return ' dmg +' + Math.max(1, many - (f.many || 1)) + (many - (f.many || 1) > 1 ? ' shots' : ' shot');
    const few = f.volley ? Math.min(...f.volley) : 0, most = f.volley ? Math.max(...f.volley) : 0;
    if (few !== most) return (few ? ' ×' + few + '–' : ' up to ×') + most + ' dmg';
    return (many > 1 ? ' ×' + many : '') + ' dmg';
  }
  // What a piece of gear does, in a line: the shot of a weapon, the cost of an ability, the stats worn (by their short names in a list).
  function gearLine(g, short) {
    const bits = [], f = (g.fires || [])[0], say = short ? STAT_SHORT : STAT_SAY;
    if (short && g.hand === 'ability' && g.mp) bits.push('<span>' + statWord('MAXMP', g.mp + ' MP') + '</span>');
    if ((g.hand === 'weapon' || g.hand === 'ability') && f && f.high) {
      const hit = num(f.low) + (f.low !== f.high ? '–' + num(f.high) : ''), many = g.shots > 1 ? ' ×' + g.shots : '';
      bits.push('<span>' + (short ? hit + shotsSay(g) : hit + ' damage' + many) + (g.hand === 'weapon' && f.reach ? ' · range' + (short ? '&nbsp;' : ' ') + num(f.reach) : '') + '</span>');
    }
    if (!short && g.hand === 'ability' && g.mp) bits.push('<span>' + statWord('MAXMP', g.mp + ' mana') + '</span>');
    const worn = g.worn || {};
    const stats = STAT_ORDER.filter(k => worn[k]).map(k => statWord(k, (worn[k] > 0 ? '+' : '') + worn[k] + ' ' + say[k]));
    if (stats.length) bits.push('<span>' + stats.join(' ') + '</span>');
    if (!bits.length && g.does && g.does[0]) bits.push('<span>' + esc(g.does[0][0]) + '</span>');
    return bits.join('');
  }
  let tipBox = null, tipFrom = null, tipTimer = 0, tipShut = 0;
  const tipOn = r => r && r.kind === 'portal' && (S.dcls || S.dh);
  function hideTip() {
    clearTimeout(tipTimer); clearTimeout(tipShut);
    tipFrom = null;
    if (tipBox) tipBox.hidden = true;
  }
  function showTip(from) {
    const r = IX.records.get(from.dataset.pick);
    const found = tipOn(r) ? gaveTo(r, S.dcls, S.dh) : [];
    if (!found.length || !from.isConnected) return hideTip();
    if (!tipBox) {
      tipBox = document.createElement('div');
      tipBox.className = 'ixb-tip';
      tipBox.addEventListener('mouseenter', () => clearTimeout(tipShut));
      tipBox.addEventListener('mouseleave', () => { clearTimeout(tipShut); tipShut = setTimeout(hideTip, 200); });
      tipBox.addEventListener('click', e => { const b = e.target.closest('[data-tip-pick]'); if (b) openCard(b.dataset.tipPick); });
      $('pageIndex').append(tipBox);
    }
    const cls = IX.records.get(S.dcls), say = [cls && cls.name, S.dh && HAND_SAY[S.dh]].filter(Boolean).join(' · ');
    let html = '<div class="ixb-tip-h"><b>' + esc(r.said || r.name) + '</b><span>' + found.length + (found.length === 1 ? ' piece' : ' pieces') + ' · ' + esc(say) + '</span></div>';
    for (const h of Object.keys(HAND_SAY)) {
      const list = found.filter(g => g.hand === h);
      if (!list.length) continue;
      if (!S.dh) html += '<div class="ixb-tip-g">' + esc(HAND_SAY[h]) + ' <small>' + list.length + '</small></div>';
      html += list.map(g => { const t = tierOf(g);
        return '<button type="button" class="ixb-tip-row" data-tip-pick="' + esc(g.id) + '"><span class="ixb-cell">' + IX.art(g, 28) + '</span><span><b>' + esc(g.said || g.name) + '</b>'
          + '<span class="ixb-tip-l">' + gearLine(g) + '</span></span>' + (t ? '<span class="ixb-tier is-' + t.toLowerCase() + '">' + tierSay(t) + '</span>' : '') + '</button>'; }).join('');
    }
    tipBox.innerHTML = html;
    tipBox.scrollTop = 0;
    tipBox.hidden = false;
    tipFrom = from;
    // Beside the dungeon, on the right where there is room; never cut by the window.
    const a = from.getBoundingClientRect(), w = tipBox.offsetWidth, h = tipBox.offsetHeight;
    const left = a.right + w + 12 <= innerWidth ? a.right + 4 : Math.max(8, a.left - w - 4);
    tipBox.style.left = left + 'px';
    tipBox.style.top = Math.max(8, Math.min(a.top, innerHeight - h - 8)) + 'px';
  }
  const tipTarget = e => e.target.closest('#ixbList .ixb-tile[data-pick], #ixbList .ixb-row[data-pick]');
  function wireTip() {
    const mid = $('ixbMid');
    mid.addEventListener('mouseover', e => {
      const t = tipTarget(e);
      if (!t || t === tipFrom) { if (t) clearTimeout(tipShut); return; }
      if (!tipOn(IX.records.get(t.dataset.pick))) return;
      clearTimeout(tipTimer); clearTimeout(tipShut);
      tipTimer = setTimeout(() => showTip(t), tipFrom ? 40 : 180);
    });
    mid.addEventListener('mouseout', e => {
      const t = tipTarget(e);
      if (!t || t.contains(e.relatedTarget)) return;
      clearTimeout(tipTimer); clearTimeout(tipShut);
      tipShut = setTimeout(hideTip, 220);
    });
    mid.addEventListener('scroll', hideTip, { passive: true });
  }
  function rail() {
    const box = $('ixbRail');
    const searching = Boolean(S.q.trim());
    const fav = [...loved()].filter(id => IX.records.has(id));
    refocus(box, () => {
      const open = !searching && S.f && IX.domain(S.f), subs = open && open.groups.length > 1 ? subsOf(open) : '';
      box.innerHTML = '<input class="ixb-find" id="ixbSearch" type="search" aria-label="Search" aria-keyshortcuts="/" placeholder="Search everything…' + (innerWidth > 760 ? '  ( / )' : '') + '" value="' + esc(S.q) + '" autocomplete="off">'
        + '<div class="ixb-fams"><button type="button" class="ixb-fam is-home" data-home title="Every family at a glance">'
        + '<span class="ixb-homeglyph">⌂</span><b>Overview</b><small></small></button>'
        + ORDER.map(id => IX.domain(id)).map(d => '<button type="button" class="ixb-fam" data-f="' + d.id + '">' + IX.art(IX.records.get(d.pic), 26)
          + '<b>' + esc(d.title) + '</b><small></small></button>' + (d === open ? subs : '')).join('')
        // What matches a search and belongs to no family: shown while there is some.
        + '<button type="button" class="ixb-fam is-rest" data-f="tech" hidden><span class="ixb-homeglyph">⚙</span><b>Technical objects</b><small></small></button>'
        + '<button type="button" class="ixb-fam is-rest" data-f="other" hidden><span class="ixb-homeglyph">…</span><b>Other</b><small></small></button></div>'
        // On a phone the families are a strip, and the open one's sections a second strip under it.
        + (subs ? '<div class="ixb-strip2">' + subs + '</div>' : '')
        + (fav.length ? '<div class="ixb-foot"><div class="ixb-h">★ Favourites <small>' + fav.length + '</small></div><div class="ixb-mini">'
          + fav.map(id => { const r = IX.records.get(id); return '<button type="button" data-pick="' + esc(id) + '" title="' + esc(r.said || r.name) + '">' + IX.art(r, 16) + '<span>' + esc(r.said || r.name) + '</span></button>'; }).join('')
          + '</div></div>' : '');
    });
    const q = $('ixbSearch');
    q.addEventListener('input', () => { S.q = q.value; S.qf = ''; writeHash(); list(); $('ixbMid').scrollTop = 0; });
    railFams();
    // A strip starts at its left edge: the open family is brought into it.
    if (innerWidth <= 760) for (const strip of box.querySelectorAll('.ixb-fams, .ixb-strip2 .ixb-subs')) {
      const on = strip.querySelector(':scope > .is-on, :scope > .is-in, :scope .ixb-sub.is-on');
      if (on) strip.scrollLeft = on.offsetLeft - strip.offsetLeft - 40;
    }
  }
  /*
   * The families as they stand: how many each holds, or - while something is
   * typed - how many of its members match, the ones with none faded. Written
   * in place, so the box being typed in keeps its focus.
   */
  function railFams() {
    const searching = Boolean(S.q.trim()), box = $('ixbRail');
    box.classList.toggle('is-searching', searching);
    for (const b of box.querySelectorAll('.ixb-fam')) {
      const id = b.dataset.f || '', d = id && ORDER.includes(id) ? IX.domain(id) : null, small = b.querySelector('small');
      const n = searching ? (id ? found.per.get(id) || 0 : found.all) : d ? d.ids.length : 0;
      const lost = d && !searching && !d.ids.length && missingOf(id);
      small.textContent = id || searching ? lost ? '–' : n0(n) : '';
      if (!id) b.querySelector('b').textContent = searching ? 'All matches' : 'Overview';
      if (b.classList.contains('is-rest')) b.hidden = !searching || !n;
      b.disabled = searching && !n;
      const on = searching ? S.qf === id : S.f === id;
      b.classList.toggle('is-on', on && (searching || !S.s));
      b.classList.toggle('is-in', on && !searching && Boolean(S.s));
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    }
    box.querySelectorAll('.ixb-subs').forEach(x => { x.hidden = searching; });
  }
  /*
   * A family's sections. Gear's twenty-nine slots sit under four hands that
   * fold, so the other families stay in sight; the chosen slot's hand is open.
   */
  function subsOf(d) {
    const on = g => S.s === g.id || (g === d.abilities && d.abilities.kinds.some(k => k.id === S.s));
    const sub = g => '<button type="button" class="ixb-sub' + (on(g) ? ' is-on' : '') + '" data-f="' + d.id + '" data-s="' + esc(g.id) + '" title="' + esc(g.title + ' · ' + g.ids.length) + '">'
      + (g.pic ? IX.art(IX.records.get(g.pic), 14) : '') + '<span>' + esc(g.title) + '</span><small>' + g.ids.length + '</small></button>';
    if (d.id !== 'gear') {
      const two = d.groups.length > 8 && d.groups.every(g => g.title.length <= 11);
      return '<div class="ixb-subs' + (two ? ' is-two' : '') + '">' + d.groups.map(sub).join('') + '</div>';
    }
    const byHand = new Map();
    for (const g of d.groups) {
      const hand = (IX.records.get(g.ids[0]) || {}).hand || 'other';
      (byHand.get(hand) || byHand.set(hand, []).get(hand)).push(g);
    }
    return '<div class="ixb-subs">' + ['weapon', 'ability', 'armor', 'ring', 'other'].filter(h => byHand.has(h)).map(h => {
      const list = byHand.get(h), open = hands.has(h) || list.some(g => g.id === S.s);
      // The abilities are one list, so their heading is the link to it rather than a fold.
      if (h === 'ability' && d.abilities) return '<button type="button" class="ixb-hand is-link' + (on(d.abilities) ? ' is-on' : '') + '" data-f="' + d.id + '" data-s="abilities" title="Every ability · ' + d.abilities.ids.length + '">'
        + esc(HAND_SAY.ability) + '<small>' + n0(d.abilities.ids.length) + '</small></button>';
      if (list.length === 1) return list.map(sub).join('');
      return '<button type="button" class="ixb-hand' + (open ? ' is-open' : '') + '" data-hand="' + h + '">' + esc(HAND_SAY[h] || 'Other') + '<small>' + list.length + ' kinds</small></button>'
        + (open ? '<div class="ixb-hand-body">' + list.map(sub).join('') + '</div>' : '');
    }).join('') + '</div>';
  }

  /* ---------------- middle ---------------- */
  let pending = [], ctxNow = { d: null }, viewNow = 'rows', searchFirst = '', found = { all: 0, per: new Map() };
  function mid() {
    const box = $('ixbMid');
    hideTip();
    if (S.q.trim()) return search(box);
    if (!S.f || !IX.domain(S.f)) return landing(box);
    const d = IX.domain(S.f), g = IX.groupOf(d, S.s);
    const { all, rows } = selectRows(d, g);
    results(box, { d, g, all, rows });
  }
  // The list drawn again, what had the focus in it keeping it, and the menu told.
  function list() {
    // The card's column is given its room first: the list is laid out once, for the width it keeps.
    $('ixBody').classList.toggle('has-card', Boolean(S.open && IX.records.has(S.open)));
    refocus($('ixbMid'), mid);
    drawnList = listKey();
    railFams();
  }
  /*
   * A part of the page is drawn whole each time; a reader on the keyboard must
   * not be sent back to the top of the page for having set a filter.
   */
  function refocus(box, draw) {
    const on = document.activeElement, inside = on && on !== box && box.contains(on), key = inside && focusKey(on);
    const caret = inside && on.id === 'ixbSearch' ? [on.selectionStart, on.selectionEnd] : null;
    draw();
    const to = key && box.querySelector(key);
    if (!to) return;
    to.focus({ preventScroll: true });
    if (caret) to.setSelectionRange(caret[0], caret[1]);
  }
  function focusKey(on) {
    if (on.id) return '#' + CSS.escape(on.id);
    const dd = on.closest('.ixb-dd'), v = on.dataset, one = (k, x) => '[' + k + '="' + CSS.escape(x) + '"]';
    if (dd) return one('data-dd-open', dd.dataset.dd);
    if (v.f) return one('data-f', v.f) + (v.s ? one('data-s', v.s) : ':not([data-s])');
    for (const [k, attr] of [['sel', 'data-sel'], ['tag', 'data-tag'], ['view', 'data-view'], ['hand', 'data-hand'], ['order', 'data-order'], ['pick', 'data-pick']]) if (v[k]) return one(attr, v[k]);
    if (v.by !== undefined) return '[data-by]';
    if (v.home !== undefined) return '[data-home]';
    // "clear" goes with what it cleared: the first menu of the bar takes over.
    return v.clear !== undefined ? '.ixb-tools :is(select, button)' : '';
  }
  const count = list => { const m = new Map(); for (const x of list) m.set(x, (m.get(x) || 0) + 1); return m; };
  function results(box, ctx) {
    const { d, g, all, rows } = ctx;
    ctxNow = ctx;
    box.dataset.fam = d.id;
    if (!all.length && missingOf(d.id)) { box.innerHTML = lostFamily(d); pending = []; return; }
    const view = S.view || (VISUAL.has(d.id) ? 'wall' : 'rows');
    // Ranked by a figure, the sections stay (the best staff, the best robe) and one list over them all is offered.
    const sort = d.id === 'gear' && SORTS[S.sort] ? S.sort : '';
    const bys = sort ? groupsFor(d.id, g).filter(b => b !== 'tier').concat(g ? [] : ['flat']) : groupsFor(d.id, g);
    const by = bys.includes(S.by) ? S.by : sort ? 'section' : defaultBy(d, g);
    const left = filterModel.left(d, all);
    const pic = IX.records.get(g ? g.pic : d.pic);
    const { inflicted, granted, tiers, classes, scaled, homes, homesOrdered, tags, dungeonClasses, handsLeft } = prepareFacets(d, all);
    // The first option names the filter, so no label is needed beside it.
    // A tint gives each option, and the chosen select, the colour of what it names.
    // The options are what the family holds; each says how many the other filters leave it, and one that would leave none cannot be picked.
    const select = (key, any, map, label = x => x, ordered, tint) => map.size < 2 && !S[key] ? '' : '<select data-sel="' + key + '" class="' + (S[key] ? 'is-set' : '') + '" title="' + esc(any) + '"'
      + (tint && S[key] ? ' style="color:' + tint(S[key]) + ';border-color:' + tint(S[key]) + '"' : '') + '><option value="" style="color:var(--text)">' + esc(any) + '</option>'
      + (ordered || [...map].sort((a, b) => b[1] - a[1])).map(([v]) => [v, left[key].get(v) || 0]).map(([v, n]) => '<option value="' + esc(v) + '"' + (tint ? ' style="color:' + tint(v) + '"' : '') + (S[key] === v ? ' selected' : n ? '' : ' disabled') + '>' + esc(label(v)) + ' · ' + n0(n) + '</option>').join('') + '</select>';
    /*
     * A menu that shows what it names: a status with its picture, a stat in
     * its colour, an ability's kind with the class that holds it. Offered as
     * soon as one choice would narrow the list, in a section as in the family.
     */
    const menu = (key, any, entries, say) => !entries.length && !S[key] ? '' : '<span class="ixb-dd' + (S[key] ? ' is-set' : '') + '" data-dd="' + key + '">'
      + '<button type="button" class="ixb-dd-btn" data-dd-open="' + key + '" aria-haspopup="listbox" aria-expanded="false">' + (S[key] ? say(S[key]) : esc(any)) + '<i aria-hidden="true">▾</i></button>'
      + '<span class="ixb-dd-menu" role="listbox" hidden><button type="button" data-ddv="" data-ddk="' + key + '">' + esc(any) + '</button>'
      + entries.map(([v, n]) => [v, left[key] ? left[key].get(v) || 0 : n]).map(([v, n]) => '<button type="button" role="option" aria-selected="' + (S[key] === v) + '" class="' + (S[key] === v ? 'is-on' : '') + '" data-ddv="' + esc(v) + '" data-ddk="' + key + '"' + (n || S[key] === v ? '' : ' disabled') + '>' + say(v) + '<small>' + n0(n) + '</small></button>').join('')
      + '</span></span>';
    const byCount = map => [...map].sort((a, b) => b[1] - a[1]);
    const statusSay = v => IX.art(IX.records.get('status:' + v), 16) + '<span>' + esc(v) + '</span>';
    const statSay = v => '<span><b style="color:' + STAT_TINT[v] + '">' + esc(STAT_SAY[v] || v) + '</b></span>';
    // The kinds of ability, offered on the abilities and on any one kind of them.
    const kindMenu = d.abilities && g && (g === d.abilities || isKind(d, g)) ? (() => {
      const kindSay = id => { const k = d.abilities.kinds.find(x => x.id === id); const h = k && IX.holderOf.get((IX.records.get(k.ids[0]) || {}).slot); return '<span>' + esc(k ? k.title : id) + (h ? ' <em>' + esc(h.name) + '</em>' : '') + '</span>'; };
      const cur = g === d.abilities ? '' : g.id;
      return '<span class="ixb-dd' + (cur ? ' is-set' : '') + '" data-dd="kind">'
        + '<button type="button" class="ixb-dd-btn" data-dd-open="kind" aria-haspopup="listbox" aria-expanded="false">' + (cur ? kindSay(cur) : 'Any kind') + '<i aria-hidden="true">▾</i></button>'
        + '<span class="ixb-dd-menu" role="listbox" hidden><button type="button" data-ddk="s" data-ddv="abilities">Any kind</button>'
        + d.abilities.kinds.map(k => '<button type="button" role="option" class="' + (k.id === cur ? 'is-on' : '') + '" data-ddk="s" data-ddv="' + esc(k.id) + '">' + kindSay(k.id) + '<small>' + n0(k.ids.length) + '</small></button>').join('')
        + '</span></span>';
    })() : '';
    // Dungeons by what they give: a class, and the kind of gear it holds. Each menu counts the dungeons that would be left.
    const classSay = v => { const c = IX.records.get(v); return IX.art(c, 16) + '<span>' + esc(c ? c.name : v) + '</span>'; };
    const giving = d.id === 'dungeons' ? (() => {
      const handSay = v => { const p = IX.records.get((IX.slots[HAND_PIC[v]] || [])[1]); return (p ? IX.art(p, 16) : '') + '<span>' + esc(HAND_SAY[v] || v) + '</span>'; };
      return menu('dcls', 'Any class', dungeonClasses, classSay) + menu('dh', 'Any gear', handsLeft, handSay);
    })() : '';
    // Who can hold it: offered wherever the section is not one class's own already.
    const holders = d.id === 'gear' ? [...left.hold].filter(([id, n]) => n || all.some(r => classHolds(id, r))) : [];
    const filters = giving + (holders.length > 1 || S.hold ? menu('hold', 'Any class', holders, classSay) : '') + kindMenu + (d.id === 'gear' || d.id === 'skins' ? select('tier', 'Any tier', tiers, tierSay, TIERS.filter(t => tiers.has(t)).map(t => [t, tiers.get(t)])) : '')
      + (d.id === 'sets' ? select('cls', 'Any class', classes, v => (IX.records.get(v) || {}).name || v) : '')
      + (d.id === 'enemies' ? select('home', 'Any biome or dungeon', homes, v => (IX.records.get(v) || {}).name || v, homesOrdered) : menu('inf', 'Inflicts…', byCount(inflicted), statusSay))
      + (d.id === 'gear' || d.id === 'bag' ? menu('gra', 'Grants…', byCount(granted), statusSay) : '')
      + (d.id === 'gear' ? menu('scl', 'Scales with…', STAT_ORDER.filter(k => scaled.has(k)).map(k => [k, scaled.get(k)]), statSay) : '')
      + tags.map(([k, t]) => '<button type="button" class="ixb-chip' + (S.tags.has(k) ? ' is-on' : '') + '" data-tag="' + k + '"' + (S.tags.has(k) || left.tags.get(k) ? '' : ' disabled') + '>' + esc(t.say) + '</button>').join('');
    const sorts = d.id === 'gear' ? Object.entries(SORTS).filter(([k, x]) => k === sort || all.some(x.of)) : [];
    const sorting = sorts.length ? '<span class="ixb-lbl">Sort</span>' + menu('sort', 'Tier', sorts.map(([k, x]) => [k, left.unranked.filter(x.of).length]), v => SORTS[v].stat ? '<span>' + statWord(v, SORTS[v].say) + '</span>' : '<span>' + esc(SORTS[v].say) + '</span>') : '';
    const anySet = FILTERS.some(k => S[k]) || S.tags.size;
    const grouping = bys.length > 1 ? '<span class="ixb-lbl">Group</span><select data-by>' + bys.map(k => '<option value="' + k + '"' + (by === k ? ' selected' : '') + '>' + GROUP[k].say + '</option>').join('') + '</select>' : '';
    const toggle = d.id === 'events' ? '' : '<span class="ixb-tog" title="List or portraits"><button type="button" class="' + (view === 'rows' ? 'is-on' : '') + '" data-view="rows" title="List">☰</button><button type="button" class="' + (view === 'wall' ? 'is-on' : '') + '" data-view="wall" title="Portraits">▦</button></span>';
    const title = g ? '<button type="button" class="ixb-up" data-f="' + d.id + '" title="Back to all ' + esc(d.title) + '">' + esc(d.title) + ' ›</button> ' + esc(g.title) : esc(d.title);
    box.innerHTML = '<div class="ixb-head">' + (pic ? '<span class="ixb-big">' + IX.art(pic, 38) + '</span>' : '')
      + '<div><h2>' + title + '</h2>' + (g ? '' : '<p>' + esc(d.blurb) + '</p>') + '</div>'
      + '<div class="ixb-right"><span class="ixb-count">' + (rows.length === all.length ? n0(rows.length) : n0(rows.length) + ' of ' + n0(all.length)) + '</span>' + toggle + '</div></div>'
      + (filters || grouping || sorting ? '<div class="ixb-tools">' + filters + (anySet ? '<button type="button" class="ixb-clear" data-clear>clear</button>' : '') + '<span class="ixb-push">' + sorting + grouping + '</span></div>' : '')
      + '<div id="ixbList"></div><div class="ixb-sentinel" id="ixbSentinel"></div>';
    // Few enough events to give each a card of its own, as the overview does its families.
    if (d.id === 'events') {
      pending = [];
      viewNow = view;
      $('ixbList').innerHTML = eventCards(rows, d);
      return;
    }
    if (d.id === 'classes' && view === 'rows') {
      pending = [];
      viewNow = view;
      $('ixbList').innerHTML = classBoard(rows);
      rove();
      return;
    }
    const ranked = sort && { ...d, sortBy: r => (SORTS[sort].low ? 1 : -1) * SORTS[sort].of(r) };
    pending = grouped(rows, ranked ? { ...ctx, d: ranked } : ctx, by);
    ctx.sort = sort;
    $('ixbList').classList.toggle('is-ranked', Boolean(sort));
    viewNow = view;
    // A single group that only repeats the title has no heading.
    if (pending.length === 1 && (by === 'section' || by === 'flat')) pending[0].bare = true;
    $('ixbList').innerHTML = rows.length ? '' : '<p class="ixb-none">Nothing here with these filters. <button type="button" class="ixb-clear" data-clear>Clear them</button></p>';
    more(view, ctx);
    observe(view, ctx);
  }
  // Draw the next slice: a few hundred cells at a time, whole groups where they fit.
  function more(view, ctx) {
    const box = $('ixbList');
    if (!box) return;
    let budget = view === 'wall' ? 360 : 240, html = '';
    while (budget > 0 && pending.length) {
      const g = pending[0];
      if (!g.started) {
        html += (g.bare ? '' : '<div class="ixb-grp">' + esc(g.title) + ' <small>' + g.rows.length + '</small></div>') + '<div class="' + (view === 'wall' ? 'ixb-walls' : 'ixb-rows') + '" data-grp></div>';
        g.started = true; g.at = 0;
      }
      const take = g.rows.slice(g.at, g.at + budget);
      g.at += take.length; budget -= take.length;
      const here = { ...ctx, g: ctx.g || g.g, heading: g.title, mixed: g.mixed };
      html += '<template data-fill>' + take.map(r => view === 'wall' ? tileOf(r, here) : rowOf(r, here)).join('') + '</template>';
      if (g.at >= g.rows.length) pending.shift();
    }
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    // Each template fills the last group container drawn so far.
    for (const node of [...tmp.childNodes]) {
      if (node.tagName === 'TEMPLATE') { const into = box.querySelectorAll('[data-grp]'); into[into.length - 1].append(node.content); }
      else box.append(node);
    }
    rove();
  }
  let watcher = null;
  function observe(view, ctx) {
    if (watcher) watcher.disconnect();
    // The list scrolls inside its box on a desk, with the page on a phone.
    const root = getComputedStyle($('ixbMid')).overflowY === 'visible' ? null : $('ixbMid');
    watcher = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && pending.length) more(view, ctx); }, { root, rootMargin: '600px' });
    watcher.observe($('ixbSentinel'));
  }
  const fxIcons = r => (IX.statusOf.get(r.id) || []).filter(x => x.how !== 'immune to').slice(0, 3)
    .map(x => '<span title="' + esc((x.how === 'grants' ? 'Grants ' : 'Inflicts ') + x.name) + '">' + IX.art(IX.records.get('status:' + x.name), 14) + '</span>').join('');
  /*
   * One line per thing, saying only what its list does not: a tier on gear,
   * where a creature lives, what kind of thing it is in a mixed list.
   */
  function rowOf(r, ctx) {
    if (r.bundle) {
      const first = r.members[0][1];
      return '<div class="ixb-row' + (r.members.some(([, m]) => m.id === S.open) ? ' is-on' : '') + '" data-pick="' + esc(first.id) + '" role="button" tabindex="-1"><span class="ixb-cell">' + IX.art(first, 28) + '</span><span><b>' + esc(r.name) + '</b></span>'
        + '<span class="ixb-vars">' + r.members.map(([n, m]) => '<button type="button" tabindex="-1" data-pick="' + esc(m.id) + '" class="' + (m.id === S.open ? 'is-on' : '') + '" title="' + esc(m.said || m.name) + '">' + n + '</button>').join('') + '</span></div>';
    }
    const d = ctx && ctx.d, worn = IX.isGear(r);
    let sub = '', end = '';
    if (!d && !worn && ctx.mixed !== false) sub = '<span class="ixb-kind ' + KCLASS(r) + '">' + esc(IX.kindSay(r)) + '</span>';
    else if (d && d.id === 'enemies') {
      // The line says where it lives; its role only when no section and no heading says it.
      const role = IX.kindSay(r), byPlace = (S.by || defaultBy(d, ctx.g)) === 'place';
      const showRole = byPlace && !(ctx.g && d.groups.includes(ctx.g)) && role !== 'Enemy';
      const p = byPlace ? null : placeOf(r);
      sub = (p || showRole) ? '<span class="ixb-sub-l">' + esc([showRole ? role : '', p ? p.name : ''].filter(Boolean).join(' · ')) + '</span>' : '';
    }
    /*
     * Gear says what it does under its name: the shot, the cost, the stats
     * worn. An ability among the others says whose it is first, by the face of
     * the class that holds it.
     */
    if (worn) {
      const kinds = IX.domain('gear').kindOf, kind = kinds && kinds.get(r.id), holder = kind && (!d || !isKind(d, ctx.g)) && IX.holderOf.get(r.slot);
      sub = '<span class="ixb-sub-l ixb-line">' + (holder ? '<span class="ixb-holder" title="' + esc(kind.title + ' · ' + holder.name) + '">' + IX.art(holder, 14) + '</span>' : '') + gearLine(r, true) + '</span>';
    }
    if (ctx.sort) end += '<span class="ixb-fig">' + SORTS[ctx.sort].show(SORTS[ctx.sort].of(r)) + '</span>';
    if (worn || (d && d.id === 'skins')) { const t = tierOf(r); if (t && t !== ctx.heading) end += '<span class="ixb-tier is-' + t.toLowerCase() + '">' + tierSay(t) + '</span>'; }
    // What a creature inflicts is on its card; its line says where it lives.
    if (!d || d.id !== 'enemies') end = fxIcons(r) + end;
    if (d && d.id === 'dungeons') end = lootStrip(r, 8) + end;
    const below = d || worn;
    return '<button type="button" tabindex="-1" class="ixb-row' + (S.open === r.id ? ' is-on' : '') + '" data-pick="' + esc(r.id) + '" ' + (tipOn(r) ? 'aria-label' : 'title') + '="' + esc(r.said || r.name) + '"><span class="ixb-cell">' + IX.art(r, 28) + '</span><span>'
      + (sub && !below ? sub : '') + '<b>' + esc(shortName(r, ctx)) + '</b>' + (sub && below ? sub : '') + '</span><span class="ixb-end">' + end + '</span></button>';
  }
  function tileOf(r, ctx) {
    if (r.bundle) {
      const first = r.members[0][1];
      return '<div class="ixb-tile" data-pick="' + esc(first.id) + '" role="button" tabindex="-1">' + IX.art(first, 36) + '<span>' + esc(r.name) + '</span><span class="ixb-vars">'
        + r.members.map(([n, m]) => '<button type="button" tabindex="-1" data-pick="' + esc(m.id) + '" title="' + esc(m.said || m.name) + '">' + n + '</button>').join('') + '</span></div>';
    }
    const dif = r.kind === 'portal' && IX.difficultyOf(r);
    const said = esc((r.said || r.name) + (dif ? ' · difficulty ' + dif + '/10' : ''));
    // With the hover list to read, the browser's own tooltip would open beside it: the name stays for screen readers only.
    return '<button type="button" tabindex="-1" class="ixb-tile' + (S.open === r.id ? ' is-on' : '') + '" data-pick="' + esc(r.id) + '" ' + (tipOn(r) ? 'aria-label="' + said + '"' : 'title="' + said + '"') + '>'
      + (dif ? '<i class="ixb-pip">' + dif + '</i>' : '') + IX.art(r, 40) + '<span>' + esc(shortName(r, ctx)) + '</span>' + (ctx.sort ? '<small class="ixb-fig">' + SORTS[ctx.sort].show(SORTS[ctx.sort].of(r)) + '</small>' : '') + lootStrip(r, 4) + '</button>';
  }

  /* ---------------- search ---------------- */
  // Everything that matches, sorted into its families, which narrow it in one click.
  function search(box) {
    box.dataset.fam = '';
    const familyOf = families.familyMembership();
    const asked = IX.ask(S.q, 800), hits = asked.hits;
    const fam = r => familyOf.get(r.id) || (IX.isTechnical(r) ? 'tech' : 'other');
    const per = count(hits.map(fam));
    const shownHits = S.qf ? hits.filter(r => fam(r) === S.qf) : hits;
    const title = id => id === 'tech' ? 'Technical objects' : id === 'other' ? 'Other' : IX.domain(id).title;
    const fams = [...per.keys()];
    found = { all: hits.length, per };
    // The words read as a property are shown as one, so nobody wonders why a ring without "ring" in its name is there.
    const meant = asked.narrows.map(n => '<span class="ixb-meant">' + (n.sort === 'tier' ? '<span class="ixb-tier is-' + n.id.toLowerCase() + '">' + esc(n.say) + '</span>'
      : (n.sort === 'class' ? IX.art(IX.records.get(n.id), 18) : n.sort === 'slot' ? IX.art(IX.records.get(IX.slots[n.id][1]), 16) : '') + esc(n.say)) + '</span>').join('');
    const many = shownHits.length < hits.length ? n0(shownHits.length) + ' of ' + n0(hits.length) : hits.length >= 800 ? 'The first 800' : n0(hits.length);
    box.innerHTML = '<div class="ixb-head"><div><h2>“' + esc(S.q.trim()) + '”' + (S.qf && fams.includes(S.qf) ? ' <small>in ' + esc(title(S.qf)) + '</small>' : '') + '</h2><p>'
      + (hits.length ? meant + '<span>' + many + (hits.length === 1 ? ' match' : ' matches') + '</span><span class="ixb-keys"> <kbd>Enter</kbd> opens the first, <kbd>↓</kbd> walks them</span>' : '<span>Nothing has that name.</span>' + (asked.near.length ? ' The nearest:' : '')) + '</p></div>'
      + '<div class="ixb-right"><button type="button" class="ixb-chip" data-unsearch>Clear</button></div></div>'
      + '<div id="ixbList"></div><div class="ixb-sentinel" id="ixbSentinel"></div>';
    const parts = new Map();
    for (const r of shownHits) { const k = fam(r); (parts.get(k) || parts.set(k, []).get(k)).push(r); }
    // A group of one kind (all dungeons) does not say the kind on every line.
    pending = [...parts].map(([k, rows]) => ({ title: title(k), rows, mixed: new Set(rows.map(IX.kindSay)).size > 1 }));
    if (pending.length === 1) pending[0].bare = true;
    if (!hits.length && asked.near.length) pending = [{ title: '', rows: asked.near, bare: true }];
    const ctx = { d: null };
    ctxNow = ctx; viewNow = 'rows';
    more('rows', ctx);
    observe('rows', ctx);
    searchFirst = (shownHits[0] || asked.near[0] || { id: '' }).id;
  }

  // A family's taste: one picture per section, then its most telling members, no sprite twice.
  const sampleOf = families.sampleOf;
  // A family's sections as links; gear's twenty-nine read as its four hands.
  function hubSections(d) {
    if (d.id === 'gear') return Object.entries(HAND_SAY).map(([h, say]) => h === 'ability' && d.abilities
      ? '<button type="button" data-f="gear" data-s="abilities">' + say + '</button>'
      : '<button type="button" data-f="gear" data-unfold="' + h + '">' + say + '</button>').join('');
    const some = d.groups.slice(0, 7);
    return some.map(g => '<button type="button" data-f="' + d.id + '" data-s="' + esc(g.id) + '">' + esc(g.title) + '</button>').join('')
      + (d.groups.length > some.length ? '<button type="button" data-f="' + d.id + '">+' + (d.groups.length - some.length) + ' more</button>' : '');
  }
  /*
   * The classes side by side: what each holds, and its eight maxima, each with
   * a bar that is full at the best of the family. A column's heading ranks the
   * classes by it; the best of a column is framed.
   */
  const TOP_OF = { MAXHP: 'hpTop', MAXMP: 'mpTop', ATT: 'attTop', DEF: 'defTop', SPD: 'spdTop', DEX: 'dexTop', VIT: 'vitTop', WIS: 'wisTop' };
  function classBoard(rows) {
    const top = (r, k) => (r.stats || {})[TOP_OF[k]] || 0, by = STAT_ORDER.includes(S.sort) ? S.sort : '';
    const order = IX.domain('classes').sortBy, best = {};
    for (const k of STAT_ORDER) best[k] = Math.max(1, ...rows.map(r => top(r, k)));
    const list = rows.slice().sort((a, b) => (by ? top(b, by) - top(a, by) : 0) || order(a) - order(b));
    return '<div class="ixb-board"><div class="ixb-crow is-head"><span></span><span></span><span class="ixb-kit">Holds</span>'
      + STAT_ORDER.map(k => '<button type="button" data-order="' + k + '" class="' + (by === k ? 'is-on' : '') + '" aria-pressed="' + (by === k) + '" title="' + (by === k ? 'Back to the game’s order' : 'Highest ' + STAT_SAY[k].toLowerCase() + ' first') + '">' + statWord(k, STAT_SHORT[k]) + '<i aria-hidden="true">' + (by === k ? '▾' : '') + '</i></button>').join('') + '</div>'
      + list.map(r => '<button type="button" tabindex="-1" class="ixb-row ixb-crow' + (S.open === r.id ? ' is-on' : '') + '" data-pick="' + esc(r.id) + '" aria-label="' + esc(r.name + ': ' + STAT_ORDER.map(k => top(r, k) + ' ' + STAT_SAY[k].toLowerCase()).join(', ')) + '">'
        + '<span class="ixb-cell">' + IX.art(r, 32) + '</span><b>' + esc(r.name) + '</b>'
        + '<span class="ixb-kit">' + (r.slots || []).map(s => { const p = IX.slots[s] && IX.records.get(IX.slots[s][1]); return p ? '<span title="' + esc(IX.slots[s][0]) + '">' + IX.art(p, 18) + '</span>' : ''; }).join('') + '</span>'
        + STAT_ORDER.map(k => { const v = top(r, k); return '<span class="ixb-cstat' + (v === best[k] ? ' is-best' : '') + '" style="--tint:' + STAT_TINT[k] + '"><em>' + v + '</em><i><u style="width:' + (100 * v / best[k]).toFixed(1) + '%"></u></i></span>'; }).join('') + '</button>').join('') + '</div>';
  }
  /*
   * The events, each as a card like the overview's: its name and how many
   * creatures it brings out, when it runs, what it is, their faces, and the
   * marks of the realm's score they come out at.
   */
  function eventCards(rows, d) {
    // A long, regular run of marks (the mercenaries, at every tenth) is said as the step and the range.
    const marks = s => {
      const a = s.at;
      if (a === '?') return 'not known';
      if (!Array.isArray(a)) return '';
      if (a.length > 5) {
        const step = a[1] - a[0];
        return a.every((m, i) => !i || m - a[i - 1] === step) ? 'every ' + step + '% · ' + a[0] + '–' + a[a.length - 1] + '%'
          : a.slice(0, 3).map(m => m + '%').join(' · ') + ' …';
      }
      return a.map(m => m + '%').join(' · ');
    };
    const lines = e => [e.begins !== undefined ? ['The event begins', e.begins + '%'] : null,
      ...e.spawns.filter(s => marks(s)).map(s => [s.name, marks(s)])].filter(Boolean);
    return '<div class="ixb-evgrid">' + rows.slice().sort((a, b) => d.sortBy(a) - d.sortBy(b)).map(r => {
      const e = r.event, ids = families.eventFaces(r), say = lines(e), shown = say.slice(0, 4);
      // Every creature the event names, pictured or not, as its card counts them: two of Christmas's three have no card in the Index.
      const named = window.RealmCardExtras.crowd(e).size;
      return '<div class="ixb-famcard"><button type="button" class="ixb-t" data-pick="' + esc(r.id) + '">'
        + '<span class="ixb-tpic">' + IX.art(r, 30) + '</span><b>' + esc(e.name) + '</b><small>' + named + (named === 1 ? ' creature' : ' creatures') + '</small></button>'
        + '<p class="ixb-evwhen">' + esc(e.when) + '</p><p>' + esc(e.summary) + '</p>'
        // The event's own picture first, and only those who have a picture: a monogram says nothing in a strip of faces.
        + '<div class="ixb-strip">' + [...new Set([r.artOf, ...ids].filter(Boolean))].filter(id => IX.hasPicture(IX.records.get(id))).slice(0, 14).map(id => '<button type="button" data-pick="' + esc(id) + '" title="' + esc((IX.records.get(id) || {}).said || (IX.records.get(id) || {}).name) + '">' + IX.art(IX.records.get(id), 34) + '</button>').join('') + '</div>'
        + (shown.length ? '<div class="ixb-evlines">' + shown.map(([who, at]) => '<span>' + esc(who) + '</span><b>' + esc(at) + '</b>').join('')
          + (say.length > shown.length ? '<span class="ixb-evmore">+' + (say.length - shown.length) + ' more marks</span>' : '') + '</div>' : '')
        + '</div>';
    }).join('') + '</div>';
  }
  /*
   * The page before a family is chosen: every family as a card that fills
   * the room it has - what it holds, a strip of its members, its sections
   * one click away - and what the last update brought as the twelfth, so two
   * rows of six fill the panel and it never needs to scroll.
   */
  function landing(box) {
    box.dataset.fam = 'overview';
    const face = (id, r = IX.records.get(id)) => '<button type="button" data-pick="' + esc(id) + '" title="' + esc(r.said || r.name) + '">' + IX.art(r, 34) + '</button>';
    // An event has no picture of its own but the creature that stands for it.
    const faces = d => d.id === 'events' ? d.ids.filter(id => IX.hasPicture(IX.records.get(id))) : sampleOf(d, 90);
    box.innerHTML = '<div class="ixb-landing"><div class="ixb-hub">' + ORDER.map(id => IX.domain(id)).map(d => {
      const lost = !d.ids.length && missingOf(d.id);
      return '<div class="ixb-famcard"><button type="button" class="ixb-t" data-f="' + d.id + '">'
        + '<span class="ixb-tpic">' + IX.art(IX.records.get(d.pic), 30) + '</span><span><b>' + esc(d.title) + '</b><small>' + (lost ? '–' : n0(d.ids.length)) + '</small></span></button>'
        + (lost ? lostLine(d) : '<p>' + esc(d.blurb) + '</p><div class="ixb-strip">' + faces(d).map(id => face(id)).join('') + '</div>'
          + (d.groups.length > 1 ? '<div class="ixb-secs">' + hubSections(d) + '</div>' : '')) + '</div>';
    }).join('') + newCard(face) + '</div></div>';
    fitStrips();
  }
  /*
   * What the last client update added, from the page that tells it
   * (assets/whats-new/index.json): the gear and the skins a player can wear,
   * the places to go. Its other drawer is the client's plumbing. What the
   * Index does not list (hidden, or another copy of a name) is left out.
   */
  const NEW_DRAWERS = ['weapons', 'abilities', 'armour', 'rings', 'places', 'skins'];
  function newRecords() {
    if (!IX.news || !IX.news.drawers) return [];
    if (IX.news.ours) return IX.news.ours;
    const listed = families.familyMembership(), by = new Map();
    for (const r of IX.list) if (listed.has(r.id)) for (const k of [r.clientId, r.alias, r.name]) if (k && !by.has(k)) by.set(k, r);
    const out = new Set();
    for (const k of NEW_DRAWERS) for (const x of (IX.news.drawers[k] || {}).added || []) { const r = by.get(x.id); if (r && IX.hasPicture(r)) out.add(r); }
    return IX.news.ours = [...out];
  }
  function newCard(face) {
    // The update's own day and name, as What's New gives them; "made" is the day the client was read.
    const ours = newRecords(), notes = (IX.news && IX.news.notes) || {}, day = new Date((notes.date || (IX.news && IX.news.made) || '') + 'T00:00:00Z');
    if (!ours.length || isNaN(day)) return '';
    return '<div class="ixb-famcard is-new"><a class="ixb-t" href="#news"><span class="ixb-tpic">' + IX.art(ours[0], 30) + '</span><span><b>New</b><small>'
      + esc(day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })) + '</small></span></a>'
      + '<p>' + esc(notes.title || 'What the last update added.') + '</p><div class="ixb-strip">' + ours.map(r => face(r.id, r)).join('') + '</div>'
      + '<div class="ixb-secs"><a href="#news">All of what’s new</a></div></div>';
  }
  /*
   * A family whose file did not come (web/index-page.js asks for it three
   * times): said as such, with the way to ask again, not as a family of none.
   */
  const FILLED_BY = { status: 'status', events: 'events' };
  const missingOf = id => (D && D.missing && FILLED_BY[id] && D.missing(FILLED_BY[id])) || '';
  const lostLine = d => missingOf(d.id) === 'asking' ? '<p class="ixb-lost">Loading</p>'
    : '<p class="ixb-lost">' + esc(d.title) + ' did not load. <button type="button" class="ixb-chip" data-again="' + esc(FILLED_BY[d.id]) + '">Try again</button></p>';
  const lostFamily = d => '<div class="ixb-head"><div><h2>' + esc(d.title) + '</h2></div></div>' + lostLine(d);
  // A strip shows whole rows only: a picture the card would cut in half is left out.
  function fitStrips() {
    for (const strip of document.querySelectorAll('#ixbMid .ixb-strip')) {
      const room = strip.clientHeight;
      for (const one of strip.children) one.style.visibility = one.offsetTop + one.offsetHeight > room + 1 ? 'hidden' : '';
    }
  }

  /* ---------------- card ---------------- */
  /*
   * The card is web/index-page.js's own; this only opens and shuts it, makes
   * it wide on demand, and sizes its type from the column it is in (the page
   * sizes it from the window, which in a third of the screen is too small).
   */
  function card() {
    const body = $('ixBody');
    body.classList.toggle('is-wide', Boolean(S.wide));
    const wide = $('ixbWide');
    if (wide) {
      wide.classList.toggle('is-on', Boolean(S.wide));
      wide.title = S.wide ? 'Make the card narrow again' : 'Make the card wide';
      wide.textContent = S.wide ? '⤡' : '⤢';
    }
    const want = S.open && IX.records.get(S.open) ? S.open : '';
    /*
     * A record that is not there (yet: RealmEye's own arrive with the archive;
     * or ever: an old link) leaves the box empty, and that is all. Said as "the
     * reader shut the card" it wiped the link from the address before the
     * archive could answer it, and pushed an entry Back could never get past.
     */
    if (!want) { closing = true; try { RealmIndex.close(); } finally { closing = false; } return; }
    // open() leaves a card already on screen as it is: no redraw, no scroll lost.
    RealmIndex.open(want);
  }
  function sizeCard() {
    const box = $('ixCard');
    if (!box) return;
    const px = Math.max(13, Math.min(19, box.clientWidth / 42));
    box.style.setProperty('--ix-fs', px.toFixed(2) + 'px');
    fitCardArt();
  }
  /*
   * The card's small pictures - a link's sprite, a dust's or a material's
   * icon - are cut at a size set by the window, and its type now follows the
   * column: in a wide column the words outgrew them. Each is brought up to a
   * little more than the type beside it; a larger picture is left as it is.
   */
  function fitCardArt() {
    const box = $('ixCard');
    if (!box) return;
    const want = (parseFloat(box.style.getPropertyValue('--ix-fs')) || 0) * 1.25;
    if (!want) return;
    for (const one of box.querySelectorAll('.ix-jump .ix-art, .fc2-ui')) {
      one.style.zoom = '';
      const tall = one.getBoundingClientRect().height;
      if (tall > 2 && tall < want) one.style.zoom = (want / tall).toFixed(3);
    }
  }
  /*
   * The row a reader is looking at stays where it is on the screen while the
   * list changes shape round it: a card opened beside it takes half its
   * columns, one shut gives them back, and every row above moves. The row is
   * the one just picked, or the open one when it is in sight, or the first
   * that is.
   */
  function holdRow(act, picked, stood) {
    const box = $('ixbMid'), inSight = one => { const a = one.getBoundingClientRect(), b = box.getBoundingClientRect(); return a.bottom > b.top + 8 && a.top < b.bottom - 8; };
    const rows = [...document.querySelectorAll('#ixbList :is(.ixb-row, .ixb-tile)')];
    const row = getComputedStyle(box).overflowY === 'visible' ? null
      : picked || rows.find(one => one.classList.contains('is-on') && inSight(one)) || rows.find(inSight);
    const at = () => row.getBoundingClientRect().top - box.getBoundingClientRect().top;
    const was = row && (stood === undefined ? at() : stood);
    act();
    if (!row || !row.isConnected) return;
    scaleList();
    const top = box.scrollTop + at() - was;
    // Fewer, longer lines hold the same rows higher up: draw on until the row can be where it was.
    for (let guard = 0; guard < 30 && pending.length && box.scrollHeight - box.clientHeight < top; guard++) more(viewNow, ctxNow);
    box.scrollTop = top;
  }
  // The list's room decides its scale: 1 up to 900px wide, then larger, to half again on a wide screen.
  function scaleList() {
    const box = $('ixbMid'), css = getComputedStyle(box), wide = box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const k = Math.max(1, Math.min(1.5, wide / 900));
    box.style.setProperty('--k', k.toFixed(3));
    box.style.setProperty('--kt', (1 + (k - 1) * 0.5).toFixed(3));
  }
  function markOpen() {
    document.querySelectorAll('#ixbMid .is-on[data-pick]').forEach(x => x.classList.remove('is-on'));
    if (S.open) document.querySelectorAll('#ixbMid [data-pick="' + CSS.escape(S.open) + '"]').forEach(x => { x.classList.add('is-on'); (x.closest('.ixb-row,.ixb-tile') || x).classList.add('is-on'); });
  }
  /*
   * Where each list and each card had been read to, while the page is open:
   * Back returns to the place, not to the top.
   */
  const listPlace = new Map(), cardPlace = new Map();
  let drawnList = '';
  const listKey = () => JSON.stringify(KEYS.filter(k => k !== 'open' && k !== 'wide').map(k => S[k]).concat([...S.tags].sort().join(), S.tech));
  function keepPlaces() { listPlace.set(drawnList, $('ixbMid').scrollTop); }
  function openCard(id, from) {
    hideTip();
    keepPlaces();
    S.open = id;
    // Opened from the overview: its own family comes with it.
    if (placeOpen()) { $('ixbMid').scrollTop = 0; all(); reveal(); return; }
    const row = from && from.closest('#ixbList') && (from.closest('.ixb-row,.ixb-tile') || from);
    if (row) rove(row);
    holdRow(() => { if (IX.records.has(id)) $('ixBody').classList.add('has-card'); markOpen(); }, row);
    card(); writeHash();
  }
  function closeCard() {
    const id = S.open, held = document.activeElement;
    keepPlaces();
    holdRow(() => { S.open = ''; card(); });
    markOpen();
    // The keyboard goes back to the row it opened, not to the top of the page.
    const row = id && document.querySelector('#ixbList [data-pick="' + CSS.escape(id) + '"]');
    if (row && (!held || held === document.body || !held.isConnected || held.closest('#ixbCard'))) { rove(row); row.focus({ preventScroll: true }); }
    writeHash();
  }
  // A link followed inside the card, or the card shut there: the list and the address follow it.
  let closing = false;
  function followCard(id) {
    if (closing || id === S.open) return;
    // Back, Forward or a link from another tool: the address already says it, and is read whole on hashchange.
    const hash = location.hash, at = hash.indexOf('?');
    if (/^#\/?index\b/.test(hash) && (new URLSearchParams(at < 0 ? '' : hash.slice(at + 1)).get('open') || '') === id) return;
    keepPlaces();
    S.open = id;
    markOpen();
    writeHash();
  }

  /* ---------------- events ---------------- */
  function all() { rail(); list(); card(); writeHash(); }
  const inBox = row => { const a = row.getBoundingClientRect(), b = $('ixbMid').getBoundingClientRect(); return a.top >= b.top && a.bottom <= b.bottom; };
  // As far down as the list had been read, drawing as much of it as that takes.
  function backTo(top) {
    const box = $('ixbMid');
    scaleList();
    for (let guard = 0; guard < 30 && pending.length && box.scrollHeight - box.clientHeight < top; guard++) more(viewNow, ctxNow);
    box.scrollTop = top;
  }
  // And the card: it lays itself out over a few frames, so its place is given back once it is tall enough.
  function cardBack() {
    const id = S.open, top = cardPlace.get(id), box = $('ixCard');
    if (!id || !top) return;
    let left = 40;
    (function again() {
      if (S.open !== id || !left--) return;
      if (box.dataset.at === id && box.querySelector('.pc') && box.scrollHeight - box.clientHeight >= top) { box.scrollTop = top; if (left > 6) left = 6; }
      requestAnimationFrame(again);
    })();
  }
  // Opened from an address or by Back: the open card's line is drawn and brought into sight.
  function reveal() {
    if (!S.open) return;
    const sel = '#ixbList [data-pick="' + CSS.escape(S.open) + '"]';
    for (let guard = 0; guard < 30 && !document.querySelector(sel) && pending.length; guard++) more(viewNow, ctxNow);
    const it = document.querySelector(sel);
    if (it) { rove(it); it.scrollIntoView({ block: 'center' }); }
  }
  /*
   * The keyboard in the list. The list is one stop of the Tab key; inside it
   * the arrows go to the row beside, above or under, wherever the columns put
   * it, and Home and End to its ends.
   */
  function rove(to) {
    const box = $('ixbList');
    if (!box) return;
    const now = box.querySelector('[data-pick][tabindex="0"]');
    to = to || now || box.querySelector('.is-on[data-pick]') || box.querySelector('[data-pick]');
    if (!to || to === now) return;
    if (now) now.tabIndex = -1;
    to.tabIndex = 0;
  }
  function stepRow(from, key) {
    const rows = () => [...document.querySelectorAll('#ixbList :is(.ixb-row, .ixb-tile)[data-pick]')];
    let all = rows();
    const row = from.closest('.ixb-row,.ixb-tile'), at = all.indexOf(row);
    if (at < 0) return null;
    if (key === 'Home') return all[0];
    if (key === 'End') return all[all.length - 1];
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      // A line that holds several of one name (I, II, III) is walked through them.
      const parts = [row, ...row.querySelectorAll('.ixb-vars [data-pick]')], to = parts[parts.indexOf(from) + (key === 'ArrowRight' ? 1 : -1)];
      return to || all[at + (key === 'ArrowRight' ? 1 : -1)] || null;
    }
    const down = key === 'ArrowDown', a = row.getBoundingClientRect();
    for (let turn = 0; turn < 2; turn++) {
      let best = null, line = null, off = 0;
      for (let i = at + (down ? 1 : -1); all[i]; i += down ? 1 : -1) {
        const b = all[i].getBoundingClientRect();
        if (down ? b.top < a.bottom - 2 : b.bottom > a.top + 2) continue;
        if (line === null) line = b.top; else if (Math.abs(b.top - line) > 2) break;
        const far = Math.abs(b.left - a.left);
        if (!best || far < off) { best = all[i]; off = far; }
      }
      if (best || !down || !pending.length) return best;
      more(viewNow, ctxNow); all = rows();
    }
    return null;
  }
  // Going somewhere in the families (the overview, a family, a section) shuts the card that was open.
  function openFamily(f, s) {
    keepPlaces();
    S.f = f; S.s = s || ''; S.q = ''; S.qf = ''; S.by = ''; S.view = ''; S.sort = ''; clearFilters(); S.tech = false;
    S.open = '';
    $('ixbMid').scrollTop = 0; all();
  }
  const onIndex = () => document.body.dataset.page === 'index';
  function shutMenu(dd) {
    dd.classList.remove('is-open');
    const m = dd.querySelector('.ixb-dd-menu'), b = dd.querySelector('.ixb-dd-btn');
    if (m) m.hidden = true;
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function wire() {
    const page = $('pageIndex');
    page.addEventListener('click', e => {
      const t = e.target.closest('[data-home],[data-f],[data-pick],[data-tag],[data-tech],[data-view],[data-clear],[data-close],[data-wide],[data-hand],[data-dd-open],[data-ddk],[data-order],[data-unsearch],[data-again]');
      // One menu open at a time; its own button toggles it, a click anywhere else shuts it.
      const openOne = document.querySelector('#ixbMid .ixb-dd.is-open');
      if (t && t.dataset.ddOpen) {
        const dd = t.closest('.ixb-dd'), was = dd.classList.contains('is-open');
        if (openOne) shutMenu(openOne);
        if (!was) { dd.classList.add('is-open'); dd.querySelector('.ixb-dd-menu').hidden = false; t.setAttribute('aria-expanded', 'true'); }
        return;
      }
      if (openOne) shutMenu(openOne);
      if (!t || !t.closest('#ixBody')) return;
      if (t.dataset.ddk !== undefined) { S[t.dataset.ddk] = t.dataset.ddv; list(); writeHash(); return; }
      // A second click on a column's heading gives the game's order back.
      if (t.dataset.order) { S.sort = S.sort === t.dataset.order ? '' : t.dataset.order; list(); writeHash(); return; }
      if (t.dataset.unsearch !== undefined) { S.q = ''; S.qf = ''; rail(); list(); writeHash(); $('ixbSearch').focus(); return; }
      if (t.dataset.again) { D.again(t.dataset.again); return; }
      if (S.q.trim() && t.closest('#ixbRail') && (t.dataset.home !== undefined || t.dataset.f)) {
        // While something is typed the menu narrows the matches; the same family again, or the first line, widens them.
        S.qf = t.dataset.f && S.qf !== t.dataset.f ? t.dataset.f : '';
        list(); $('ixbMid').scrollTop = 0; writeHash(); return;
      }
      if (t.dataset.home !== undefined) { openFamily(''); return; }
      if (t.dataset.close !== undefined) { closeCard(); return; }
      if (t.dataset.wide !== undefined) { holdRow(() => { S.wide = S.wide ? '' : '1'; $('ixBody').classList.toggle('is-wide', Boolean(S.wide)); }); card(); writeHash(); return; }
      if (t.dataset.hand) { const h = t.dataset.hand; if (hands.has(h)) hands.delete(h); else hands.add(h); store(HANDS, [...hands]); rail(); return; }
      if (t.dataset.f) {
        if (t.dataset.unfold) { hands.add(t.dataset.unfold); store(HANDS, [...hands]); }
        openFamily(t.dataset.f, t.dataset.s); return;
      }
      if (t.dataset.pick) { openCard(t.dataset.pick, t); return; }
      if (t.dataset.tag) { if (S.tags.has(t.dataset.tag)) S.tags.delete(t.dataset.tag); else S.tags.add(t.dataset.tag); list(); writeHash(); return; }
      if (t.dataset.tech !== undefined) { S.tech = !S.tech; list(); writeHash(); return; }
      if (t.dataset.view) { S.view = t.dataset.view; list(); writeHash(); return; }
      if (t.dataset.clear !== undefined) { clearFilters(); list(); writeHash(); }
    });
    page.addEventListener('change', e => {
      const t = e.target;
      if (!t.closest('#ixbMid')) return;
      if (t.dataset.sel) { S[t.dataset.sel] = t.value; list(); writeHash(); }
      if (t.dataset.by !== undefined) { S.by = t.value; list(); writeHash(); }
    });
    document.addEventListener('keydown', e => {
      if (!onIndex()) return;
      const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
      if (e.key === '/' && !typing) { e.preventDefault(); $('ixbSearch').focus(); $('ixbSearch').select(); return; }
      if (e.target.id === 'ixbSearch' && e.key === 'Enter' && S.q.trim() && searchFirst) { openCard(searchFirst); return; }
      if (e.target.id === 'ixbSearch' && e.key === 'ArrowDown') {
        const first = document.querySelector('#ixbList [data-pick], #ixbMid .ixb-hub button');
        if (first) { e.preventDefault(); rove(first); first.focus(); }
        return;
      }
      const dd = e.target.closest && e.target.closest('#ixbMid .ixb-dd');
      if (dd && /^(Arrow(Down|Up)|Home|End)$/.test(e.key)) {
        e.preventDefault();
        if (!dd.classList.contains('is-open')) dd.querySelector('.ixb-dd-btn').click();
        const rows = [...dd.querySelectorAll('.ixb-dd-menu > button:not(:disabled)')], at = rows.indexOf(e.target);
        const to = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : at < 0 ? Math.max(0, rows.findIndex(x => x.classList.contains('is-on'))) : at + (e.key === 'ArrowDown' ? 1 : -1);
        if (rows[to]) rows[to].focus();
        return;
      }
      if (e.target.closest && e.target.closest('#ixbList [data-pick]') && /^(Arrow\w+|Home|End)$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const to = stepRow(e.target.closest('[data-pick]'), e.key);
        if (to) { e.preventDefault(); rove(to); to.focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); $('ixbSearch').focus(); }
        return;
      }
      if (e.key === 'Escape') {
        hideTip();
        const open = document.querySelector('#ixbMid .ixb-dd.is-open');
        if (open) { shutMenu(open); open.querySelector('.ixb-dd-btn').focus(); return; }
        if (e.target.id === 'ixbSearch' && S.q) { S.q = ''; S.qf = ''; e.target.value = ''; writeHash(); rail(); list(); return; }
        if (S.open && !typing) closeCard();
      }
      // A bundled line is a div: Enter opens it like a button.
      if (e.key === 'Enter' && e.target.matches('div[data-pick]')) openCard(e.target.dataset.pick, e.target);
    });
    wireTip();
    let cardAt = '';
    document.addEventListener('realmindex:card', e => { cardAt = e.detail.id; $('ixCard').dataset.at = cardAt; followCard(cardAt); });
    $('ixCard').addEventListener('scroll', () => { if (cardAt) cardPlace.set(cardAt, $('ixCard').scrollTop); }, { passive: true });
    document.addEventListener('realmindex:loved', () => rail());
    // RealmEye's archive arrives after the page: places, roles, biomes, dungeon events.
    document.addEventListener('realmindex:realmeye', () => {
      readRecords(); buildDomains();
      const top = $('ixbMid').scrollTop, placed = placeOpen();
      rail(); list(); card();   // card(): a link to one of RealmEye's own records can be answered now
      if (placed) { writeHash(); reveal(); } else backTo(top);
    });
    // Where the row of a card stands before the address opens or shuts it: the site's own reading of the address comes
    // first and gives the card its room, so on hashchange the row has already moved.
    let stood = null;
    window.addEventListener('popstate', () => {
      stood = null;
      if (!onIndex()) return;
      const id = new URLSearchParams(location.hash.split('?')[1] || '').get('open') || S.open;
      const lit = id && document.querySelector('#ixbList [data-pick="' + CSS.escape(id) + '"]'), row = lit && lit.closest('.ixb-row,.ixb-tile');
      if (row && inBox(row)) stood = { row, top: row.getBoundingClientRect().top - $('ixbMid').getBoundingClientRect().top };
    });
    // Back and Forward, and a link from another tool (#index?open=...).
    window.addEventListener('hashchange', () => {
      if (!onIndex() || !/^#\/?index\b/.test(location.hash)) return;
      keepPlaces();
      const shut = S.open;
      readHash();
      lastStep = stepNow();
      writeHash();                                        // a link to a card alone now says its family too
      if (listKey() === drawnList) {
        // Only the card changes: the list stays as it is, where it is.
        const { row: held, top } = stood || {};
        holdRow(() => { $('ixBody').classList.toggle('has-card', IX.records.has(S.open)); if (!S.open) card(); }, held, top);
        markOpen();
        if (S.open) card(); else if (shut) rove(document.querySelector('#ixbList [data-pick="' + CSS.escape(shut) + '"]'));
        const row = S.open && document.querySelector('#ixbList [data-pick="' + CSS.escape(S.open) + '"]');
        if (S.open && (!row || !inBox(row))) reveal();
      } else {
        rail(); list(); card();
        backTo(listPlace.get(drawnList) || 0);
        const row = S.open && document.querySelector('#ixbList [data-pick="' + CSS.escape(S.open) + '"]');
        if (S.open && (!row || !inBox(row))) reveal();
      }
      cardBack();
    });
    new ResizeObserver(() => { if (!S.f && !S.q.trim()) fitStrips(); scaleList(); }).observe($('ixbMid'));
    new ResizeObserver(sizeCard).observe($('ixCard'));
    // The card is drawn and redrawn by its own module: its pictures are fitted once it has settled.
    let fitting = 0;
    new MutationObserver(() => { cancelAnimationFrame(fitting); fitting = requestAnimationFrame(fitCardArt); })
      .observe($('ixCard'), { childList: true });
  }

  /* ---------------- start ---------------- */
  /*
   * The page in its shape while the Index is read (twelve megabytes, some
   * seconds the first time): the families by name, grey where their pictures
   * and counts will be, and grey rows, or the overview's cards. The card says
   * who it is by itself (web/fiches-c.js) as soon as the record is in.
   */
  const NAMES = { classes: 'Classes', dungeons: 'Dungeons', biomes: 'Realm biomes', events: 'Events', status: 'Status effects', enemies: 'Enemies', gear: 'Gear', sets: 'Sets', skins: 'Skins', bag: 'Consumables & bag', enchants: 'Enchantments' };
  function waiting() {
    const box = $('ixBody'), rail = $('ixbRail'), mid = $('ixbMid');
    if (mountedOnce || !rail || !mid || rail.firstElementChild) return;
    const p = new URLSearchParams(location.hash.split('?')[1] || ''), f = NAMES[p.get('f')] ? p.get('f') : '';
    const grey = (w, h) => '<span class="ixb-grey" style="width:' + w + 'px;height:' + h + 'px"></span>';
    box.classList.add('is-waiting');
    rail.innerHTML = '<input class="ixb-find" type="search" aria-label="Search" placeholder="Search everything…' + (innerWidth > 760 ? '  ( / )' : '') + '" value="' + esc(p.get('q') || '') + '" disabled>'
      + '<div class="ixb-fams"><span class="ixb-fam' + (f || p.get('open') ? '' : ' is-on') + '"><span class="ixb-homeglyph">⌂</span><b>Overview</b><small></small></span>'
      + ORDER.map(id => '<span class="ixb-fam' + (id === f ? ' is-on' : '') + '"><span class="ixb-grey"></span><b>' + esc(NAMES[id]) + '</b><small></small></span>').join('') + '</div>';
    mid.setAttribute('aria-busy', 'true');
    mid.innerHTML = !f && !p.get('q') && !p.get('open')
      ? '<div class="ixb-landing"><div class="ixb-hub">' + ORDER.map(id => '<div class="ixb-famcard"><span class="ixb-t"><span class="ixb-tpic"></span><span><b>' + esc(NAMES[id]) + '</b><small>&nbsp;</small></span></span></div>').join('') + '<div class="ixb-famcard"></div></div></div>'
      : '<div class="ixb-head"><span class="ixb-big"></span><div><h2>' + (NAMES[f] ? esc(NAMES[f]) : grey(150, 24)) + '</h2><p>Reading the Index</p></div></div><div class="ixb-rows">'
        + Array.from({ length: 36 }, (_, i) => '<div class="ixb-row"><span class="ixb-cell"></span><span>' + grey(90 + (i * 37) % 70, 11) + '</span></div>').join('') + '</div>';
  }
  // What the last update added, for the overview's last card: a small file, asked for once the page is up.
  async function readNews() {
    const kept = bundle() && bundle().whatsNew && bundle().whatsNew.index;
    IX.news = kept || await twice(() => fetch('assets/whats-new/index.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))).catch(() => null);
    if (IX.news && !S.f && !S.q.trim() && $('ixbMid').dataset.fam === 'overview') list();
  }
  let mounted = null, mountedOnce = false, wired = false;
  function mount() {
    if (mounted) return mounted;
    mounted = (async () => {
      if (typeof RealmIndex === 'undefined') return false;
      // start() puts the page's own markup back after a load that failed, so
      // the rail is looked for after it, not before.
      waiting();
      if (!await RealmIndex.start() || !$('ixbRail')) return false;
      D = RealmIndex.data();
      await readExtras();
      readRecords();
      buildDomains();
      readHash();
      $('ixbClose').title = 'Close (Esc)';
      if (!wired) { wire(); wired = true; }
      lastStep = null;
      mountedOnce = true;
      $('ixBody').classList.remove('is-waiting');
      $('ixbMid').removeAttribute('aria-busy');
      scaleList();
      all();
      reveal();
      sizeCard();
      readNews();
      return true;
    })().catch(err => { console.error(err); return false; })
      // Nothing that failed is kept: the next visit to the Index tries again.
      .then(ok => { if (!ok) { mounted = null; $('ixBody').classList.remove('is-waiting'); } return ok; });
    return mounted;
  }
  // The page may be on screen, waiting for this very file.
  if (document.body && document.body.dataset && document.body.dataset.page === 'index') waiting();
  window.RealmIndexBrowse = { mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = { mount };
})();
