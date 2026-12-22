/*
 * What the update brought.
 *
 * The page is one place with a few ways through it. An Overview comes first:
 * the title, the numbers, a mosaic of what is new, and the seasonal modes -
 * the Crucible and the Blood Ritual - as they stood in that update. Then the
 * Summary, which tells the story of the update with the things it names, and
 * one table per kind of thing. A history selector reaches the updates before.
 *
 * Who owns what:
 *   - the Index knows what every thing IS - its picture, its figures, its
 *     words, the family it belongs to. The page reads all of that from there
 *     and keeps no second copy of it;
 *   - the update (tools/diff-client.js, two extractions of the client compared
 *     object for object) says what came, what changed and what left, what a
 *     rework moved, and the animation strips for things that move;
 *   - the account of why (data/Updates) is written by hand, because no client
 *     will ever tell you.
 *
 * A thing's Index card opens in a window of this page, and a skin can be
 * tried there, on the Skin Viewer's own stage.
 */
var WhatsNew = (function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* The order the kinds sit in: what you hold, what you wear, who you become, where you go. */
  const GROUPS = [
    ['weapons', 'Weapons'],
    ['abilities', 'Abilities'],
    ['armour', 'Armor'],
    ['rings', 'Rings'],
    ['skins', 'Skins'],
    ['consumables', 'Consumables'],
    ['places', 'Places']
  ];
  const WHY = { added: 'new', changed: 'changed', gone: 'gone' };
  const STATS = ['HP', 'MP', 'ATT', 'DEF', 'SPD', 'DEX', 'VIT', 'WIS'];

  /* The stat colours every player already reads. */
  const TINT = { HP: '#58cfda', MP: '#f4d24c', ATT: '#ca46dd', DEF: '#8b9cb3', SPD: '#58da6e', DEX: '#ff5f2a', VIT: '#dd0c32', WIS: '#4b9be7' };
  const TAG = { MAXHP: 'HP', MAXMP: 'MP' };
  const WORDS = { defense: 'DEF', defence: 'DEF', dexterity: 'DEX', vitality: 'VIT', wisdom: 'WIS' };
  const word = (text, key) => '<b class="pn-st" style="color:' + TINT[key] + '">' + text + '</b>';
  /* A sentence with every statistic it names in its own colour. */
  const tint = text => esc(text)
    .replace(/\b(HP|MP|ATT|DEF|SPD|DEX|VIT|WIS)\b/g, m => word(m, m))
    .replace(/\b(defen[cs]e|dexterity|vitality|wisdom)\b/gi, m => word(m, WORDS[m.toLowerCase()]));

  let data = null;                       // the update shown: the latest, or one frozen in the archive
  let live = null;                       // the latest update's own index.json
  const frozen = new Map();              // date -> a frozen update, once read
  let art = null;                        // bundled data URIs, when standalone
  let ix = null;                         // the Index's records, when it could be read
  let items = [];                        // every thing the update names, as the page draws it
  let byN = new Map();
  let fx = new Map();                    // status effects by name, for the rules' icons
  let fxRx = null;
  let wakes = new Map();                 // a label -> the awakened enchantments that ask for it
  let thing = () => null;                // any Index record by name, as an item of its own

  const bundle = () => (typeof window !== 'undefined' && window.ROTMG_BUNDLE) || null;
  const stripUrl = file => (art && art[file]) ? art[file] : 'assets/whats-new/' + file;
  // Asked for by the Index's own build, as the Index page does, so a cached sheet from another build never lends its pictures.
  const marked = file => {
    const shared = typeof window !== 'undefined' && window.ROTMG_SHARED_DATA && window.ROTMG_SHARED_DATA.index;
    const mark = shared && (shared.built || (shared.from && shared.from.build));
    return file + (mark ? '?v=' + encodeURIComponent(mark) : '');
  };
  const sheetUrl = () => (bundle() && bundle().indexSheet) || marked('assets/index/sheet.png');
  const statusUrl = () => (bundle() && bundle().statusSheet) || marked('assets/index/status-icons.png');

  /* ---------------- what the Index says a thing is ---------------- */
  const HAND = { weapon: 'weapons', ability: 'abilities', armor: 'armour', ring: 'rings' };
  const BACKSLASH_N = String.fromCharCode(92) + 'n';
  const cut = s => String(s || '').split(BACKSLASH_N)[0].split(String.fromCharCode(10))[0];
  const SHELF = { 'skin unlocker': 'Skin unlocker', 'pet skin': 'Pet item', 'pet egg': 'Pet item', shard: 'Material', token: 'Material', material: 'Material', mark: 'Material',
    'enchant dust': 'Material', dye: 'Dye', emote: 'Emote', entrance: 'Emote', gravestone: 'Emote', title: 'Title', key: 'Key', artifact: 'Artifact', consumable: 'Consumable' };
  const GEAR_LABEL = { WEAPON: 'weapons', ABILITY: 'abilities', ARMOR: 'armour', RING: 'rings' };
  const KINDS = new Set(['item', 'skin', 'portal', 'place']);

  const nameOf = t => String(t.id).replace(/\s+/g, ' ').trim();
  const classOf = r => { const w = (r.out || []).find(x => x[0] === 'worn by'); return w ? String(w[1]).replace(/^class:/, '') : ''; };

  function indexLookups(index) {
    const byName = new Map();
    for (const r of index.all.values()) {
      if (!KINDS.has(r.kind)) continue;
      const n = r.said || r.name;
      const had = byName.get(n);
      if (!had || (had.hidden && !r.hidden)) byName.set(n, r);
    }
    // An update names an entrance "X Portal"; the Index calls it by the place it opens on.
    const doors = new Map();
    for (const r of index.all.values()) if (r.kind === 'portal' && !doors.has(r.said || r.name)) doors.set(r.said || r.name, r);
    const anyName = new Map();
    for (const r of index.all.values()) if (!KINDS.has(r.kind) && (r.kind === 'enemy' || r.kind === 'set') && !r.twin && !anyName.has(r.said || r.name)) anyName.set(r.said || r.name, r);
    // The client's own id first: a Shiny carries its piece's name, and by name alone it would be read as the piece.
    const byClient = new Map();
    for (const r of index.all.values()) if (KINDS.has(r.kind) && r.clientId && !byClient.has(r.clientId)) byClient.set(r.clientId, r);
    const find = (name, client) => {
      if (client && byClient.has(client)) return byClient.get(client);
      const base = name.replace(/ x\d+$/, '');
      let r = byName.get(name) || byName.get(base);
      for (let k = 1; k <= 14 && !r; k++) r = byName.get(base + ' x' + k);
      if (!r && / Portal$/.test(name)) r = doors.get(name.slice(0, -7));
      return r || anyName.get(name) || null;
    };
    const kindOf = r => {
      if (r.kind === 'skin') return 'Skin' + (classOf(r) ? ' · ' + classOf(r) : '');
      // Not every portal is a way into a dungeon: some only move you inside one.
      if (r.kind === 'portal') return / Portal$/.test(r.alias || '') || (index.difficulty && index.difficulty(r)) ? 'Dungeon' : 'Portal';
      if (r.kind === 'enemy') return 'Creature';
      if (r.kind === 'set') return 'Set';
      if (r.hand) {
        const slot = ((index.slots || {})[r.slot] || [])[0] || ({ weapon: 'Weapon', ability: 'Ability', armor: 'Armor', ring: 'Ring' })[r.hand];
        const labels = r.labels || [];
        return slot + (r.tier !== undefined ? ' · T' + r.tier : labels.includes('UT') ? ' · UT' : labels.includes('ST') ? ' · ST' : '');
      }
      return SHELF[r.family] || 'Consumable';
    };
    const groupOf = r => r.kind === 'skin' ? 'skins' : r.kind === 'portal' || r.kind === 'place' ? 'places' : r.kind === 'item' ? (r.hand ? HAND[r.hand] : 'consumables') : null;
    /* The thing as the page draws it: the Index's record, in the shape the pieces below read. */
    /*
     * Several kinds of shot (Damnation's ball and its two chains) are said as
     * the Index's lists say them: the damage is the first one's, so the others
     * are counted apart, volleys go from how many to how many, and rates that
     * differ from which to which.
     */
    const shotsApart = r => {
      const own = (r.fires || []).filter(x => x.subattack), s = own[0], out = {};
      if (!s) return out;
      const rates = own.map(x => (x.rate !== undefined ? x.rate : r.rate === undefined ? 1 : r.rate)), low = Math.min(...rates), high = Math.max(...rates);
      if (low !== high) out.rate = Math.round(low * 100) + '–' + Math.round(high * 100) + '%';
      const first = Math.round(s.many || 1), few = s.volley ? Math.min(...s.volley) : 0, most = s.volley ? Math.max(...s.volley) : 0;
      if (own.some(x => x.low !== s.low || x.high !== s.high)) out.shots = first + ' +' + (Math.round(r.shots) - first);
      else if (few !== most) out.shots = few + '–' + most;
      return out;
    };
    const viewOf = (t, r) => {
      const f = {}, s = (r.fires || [])[0], apart = shotsApart(r);
      if (s && s.low !== undefined) f.damage = s.low === s.high ? String(s.low) : s.low + '-' + s.high;
      if (s && s.reach !== undefined) f.range = s.reach;
      // The rate of the shot itself: the object's own is a leftover on a weapon whose Subattacks each have theirs.
      const rate = s && s.rate !== undefined ? s.rate : r.rate;
      if (rate !== undefined) f['rate of fire'] = rate;
      if (r.shots > 1) f.shots = r.shots;
      if (apart.rate) f['rate said'] = apart.rate;
      if (apart.shots) f['shots said'] = apart.shots;
      if (r.mp !== undefined) f['mp cost'] = r.mp;
      if (r.cool !== undefined) f.cooldown = r.cool;
      for (const k of Object.keys(r.worn || {})) f['on equip ' + k] = r.worn[k];
      if (r.sb) f.soulbound = true;
      if (s && s.pierce) f.pierces = true;
      if (r.kind === 'skin') { f.for = classOf(r); if (r.tier !== undefined) f.tier = r.tier; f.class = 'Skin'; }
      return { id: r.said || r.name, description: cut(r.about), labels: r.labels || [], facts: f, sheet: r.art && r.art[2] ? r.art : null,
        sprite: t.sprite, moved: t.moved, __kind: kindOf(r), __id: r.id };
    };
    return { find, groupOf, viewOf };
  }

  /* Without the Index, the update's own thinner copy of a thing has to do. */
  function plainGroup(drawer, t) {
    if (GROUPS.some(g => g[0] === drawer)) return drawer;
    for (const l of t.labels || []) if (GEAR_LABEL[l]) return GEAR_LABEL[l];
    return /Portal$/.test(nameOf(t)) ? 'places' : 'consumables';
  }

  /* Nothing a player ever holds: the client keeps the shots of some weapons in items of their own. */
  const plumbing = t => (t.labels || []).includes('SUBATTACK_CONTAINER');
  const STACK = /^(.*\S) (?:x(\d+)|\((?:\w+ )?x(\d+)\))$/;

  function build() {
    const label = Object.fromEntries(GROUPS.map(g => [g[0], g[1]]));
    const look = ix ? indexLookups(ix) : null;
    items = [];
    wakes = new Map();
    if (ix) for (const r of ix.all.values()) if (r.kind === 'enchant' && (r.labels || []).includes('AWAKENED')) {
      for (const l of setOf(r.fits)) wakes.set(l, (wakes.get(l) || []).concat(r.said || r.name));
    }
    const folded = new Map();
    let n = 0;
    walks = new Map();
    for (const t of ((data.drawers || {}).pets || {}).added || []) if (t.sprite && t.sprite.clips && t.sprite.clips.walk && t.sprite.clips.walk.frames > 1) walks.set(nameOf(t), t.sprite);
    for (const [drawerName, drawer] of Object.entries(data.drawers || {})) {
      for (const why of ['added', 'changed', 'gone']) for (const t of drawer[why] || []) {
        const cls = (t.facts || {}).class;
        // A pet and its skin's definition are the client's plumbing; what a player gets is the pet skin item, a consumable.
        if (cls === 'Pet' || cls === 'PetSkin' || drawerName === 'pets' || plumbing(t)) continue;
        // The client wrote its labels in another order, or changed one no player ever sees: nothing to tell.
        if (why === 'changed' && !diff(t).length) continue;
        const name = nameOf(t), r = look && look.find(name, t.clientId);
        let g = r && look.groupOf(r), view = t;
        if (r && g) view = look.viewOf(t, r);
        else {
          g = plainGroup(drawerName, t);
          view = Object.assign({}, t, { description: cut(t.description) });
          if (look) view.__kind = g === 'places' ? 'Dungeon' : g === 'consumables' ? 'Consumable' : undefined;
        }
        if (walks.has(name) && !(view.sprite && view.sprite.moving)) view = Object.assign({}, view, { sprite: walks.get(name), sheet: null });
        const stack = STACK.exec(name) || STACK.exec(nameOf(view));
        if (g === 'consumables' && stack) {
          // Fourteen sizes of one shard are one shard.
          const key = why + '|' + stack[1], size = +(stack[2] || stack[3]);
          if (folded.has(key)) { folded.get(key).sizes.push(size); continue; }
          view.id = stack[1];
          const one = { n: n++, g, label: label[g], why, t: view, sizes: [size] };
          folded.set(key, one); items.push(one);
          continue;
        }
        items.push({ n: n++, g, label: label[g], why, cls, t: view });
      }
    }
    for (const one of folded.values()) {
      // The one that comes alone is a stack of one.
      const alone = items.find(i => i !== one && !i.sizes && i.why === one.why && i.g === one.g && nameOf(i.t) === nameOf(one.t));
      if (alone) { items.splice(items.indexOf(alone), 1); one.sizes.push(1); }
      const s = one.sizes.sort((a, b) => a - b);
      if (s.length > 1) one.t.__kind = (one.t.__kind || 'Consumable') + ' · in stacks of ' + s[0] + ' to ' + s[s.length - 1];
    }
    let extra = 0;
    memo = new Map();
    byN = new Map(items.map(i => [i.n, i]));
    thing = (name, tag) => {
      const r = look && look.find(name);
      if (!r) return null;
      const i = { n: 100000 + extra++, g: 'extra', label: tag || 'Index', why: 'added', t: look.viewOf({}, r) };
      byN.set(i.n, i);
      return i;
    };
    fx = new Map();
    fxRx = null;
    if (ix) for (const r of ix.all.values()) if (r.kind === 'status' && r.statusArt) fx.set(r.name, { tone: r.tone, icon: r.statusArt });
    entries = null;
  }

  const inGroup = g => items.filter(i => i.g === g);

  /* ---------------- pictures ---------------- */
  const clipsOf = t => (t.sprite && t.sprite.clips) || null;
  const moves = t => { const c = clipsOf(t); return !!(c && c.walk && c.walk.frames > 1); };
  const hasArt = t => { const c = clipsOf(t); return !!(t.sheet || (c && (c.walk || c.stand || c.attack))); };
  const fileOf = t => { const c = clipsOf(t); return t.sheet ? 'sheet:' + t.sheet.join(',') : c ? Object.values(c)[0].file : t.id; };
  /*
   * The Index's picture sheet, when it is a data: URI, written once.
   *
   * In the downloadable copy the sheet is not an address but its own bytes,
   * over a megabyte of them, and every picture on a page used to repeat all of
   * it in its style: the summary alone drew fifty-odd, so opening it built some
   * seventy million characters, held a hundred megabytes more and kept the page
   * busy for over a second. The sheet is declared here as a rule of its own, once
   * per sheet however often a page, a tab or a season is drawn, and each picture
   * only names the rule. The rule says `.wn-art.` so it wins over the
   * stylesheet's own `.wn-art` background, as the inline style did.
   */
  const sheetClasses = new Map();
  function sheetClass(url) {
    if (!/^data:/i.test(url)) return '';
    let name = sheetClasses.get(url);
    if (!name) {
      name = 'pn-sheet-' + sheetClasses.size;
      sheetClasses.set(url, name);
      let rules = $('wnSheet');
      if (!rules) {
        rules = document.createElement('style');
        rules.id = 'wnSheet';
        document.head.appendChild(rules);
      }
      rules.appendChild(document.createTextNode('.wn-art.' + name + '{background-image:url(\'' + url + '\')}'));
    }
    return name;
  }
  /*
   * A sprite, sized by whole numbers so the pixels stay square, and rounded
   * down so it never leaves its box: a sixteen-pixel walker asked to fit forty
   * pixels is drawn at thirty-two, not forty-eight. It walks as the game draws
   * it. (The attack strips are not laid out the way the data says - frames of
   * the walk's size in a grid - so only the walk is played.)
   */
  // A skin or a creature is someone: it wears the one outline every page lays on a character (web/outline.js).
  const inked = (t, scale) => ((t.facts && t.facts.class === 'Skin') || t.__kind === 'Creature' || /^Skin/.test(t.__kind || '')) && typeof window !== 'undefined' && window.RealmOutline
    ? 'filter:' + window.RealmOutline.filter(scale) + ';' : '';
  function picture(t, aim, max) {
    const clips = clipsOf(t);
    // The Index's own picture, unless the thing moves and the update has cut its walk.
    if (t.sheet && ix && ix.sheet && !moves(t)) {
      const [x, y, w, h] = t.sheet, z = Math.max(1, Math.min(max || 12, Math.floor((aim || 56) / Math.max(w, h, 8))));
      const shared = sheetClass(sheetUrl());
      return '<span class="wn-art pn-sheet' + (shared ? ' ' + shared : '') + '" style="' + inked(t, z) + 'width:' + w * z + 'px;height:' + h * z + 'px;'
        + (shared ? '' : 'background-image:url(\'' + sheetUrl() + '\');')
        + 'background-size:' + ix.sheet.wide * z + 'px ' + ix.sheet.tall * z + 'px;background-position:' + (-x * z) + 'px ' + (-y * z) + 'px"></span>';
    }
    const rest = clips && (clips.walk || clips.stand || clips.attack);
    if (!rest) {
      const side = Math.max(24, Math.round((aim || 56) * 0.6));
      return '<span class="pn-blank" style="width:' + side + 'px;height:' + side + 'px" aria-hidden="true">' + esc(nameOf(t).charAt(0)) + '</span>';
    }
    // Whole steps keep the pixels square; a thing taller than the box it is given (an entrance's column of fire) is shrunk to fit it instead.
    const fit = Math.max(rest.height, rest.tile), whole = Math.floor((aim || 56) / fit);
    const scale = whole >= 1 ? Math.min(max || 12, whole) : (aim || 56) / fit;
    const style = [inked(t, scale).replace(/;$/, ''), 'width:' + (rest.tile * scale) + 'px', 'height:' + (rest.height * scale) + 'px',
      '--wn-rest:url(\'' + stripUrl(rest.file) + '\')', '--wn-rest-w:' + (rest.tile * rest.frames * scale) + 'px',
      '--wn-rest-steps:' + rest.frames, '--wn-rest-time:' + (rest.frames * 0.22).toFixed(2) + 's'];
    return '<span class="wn-art' + (rest.frames > 1 ? ' is-moving' : '') + '" style="' + style.filter(Boolean).join(';') + '"></span>';
  }

  /* ---------------- facts ---------------- */
  const GENERIC = /^(EQUIPMENT|WEAPON|ABILITY|ARMOR|RING|TAB_.*|POWERTIER_.*|XPBONUS|TRADEABLE|MPCOST|STATMOD|SOULBOUND|UT|ST|T\d+|REALMWHITE|COOLDOWN|RESKIN|AOO|LEGION_ELITE|SHINY|ORG_.*|SUMMONPOWERED|SET.*|HAS_.*|NUMPROJ.*|STGEN.*|ST_.*|ENCHANT.*|.*_ENCHANTABLE|CAUSE_.*|APPLY_.*|PROC|ONHIT|CONSUMABLE|LOOTABLE)$/;
  const title = s => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
  const tierOf = t => { const l = t.labels || []; return l.includes('UT') ? 'UT' : l.includes('ST') ? 'ST' : (l.find(x => /^T\d+$/.test(x)) || ''); };
  const kindOf = t => {
    const f = t.facts || {};
    if (t.__kind) return t.__kind;
    if (f.class === 'Skin') return 'Skin' + (f.for ? ' · ' + f.for : '');
    if (f.class === 'Portal') return 'Portal';
    const type = (t.labels || []).find(l => !GENERIC.test(l));
    // The Index names a Shiny after the piece it shines, so the badge is what tells the two apart.
    return [type && title(type), tierOf(t), (t.labels || []).includes('SHINY') && 'Shiny'].filter(Boolean).join(' · ') || f.class || '';
  };
  const worn = t => {
    const f = t.facts || {}, out = [];
    for (const k of Object.keys(f)) if (k.startsWith('on equip ')) { const tag = TAG[k.slice(9)] || k.slice(9); out.push([tag, f[k]]); }
    return out.sort((a, b) => STATS.indexOf(a[0]) - STATS.indexOf(b[0]));
  };
  const pills = t => worn(t).map(([tag, v]) =>
    '<span class="pn-pill pn-stat' + (v < 0 ? ' is-cut' : '') + '" style="--tint:' + TINT[tag] + '"><b>' + (v > 0 ? '+' : '') + v + '</b> ' + tag + '</span>').join('');
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  const dmg = v => String(v).replace('-', '–').replace(/^(\d+(?:\.\d+)?)–\1$/, '$1');
  const rateSay = (v, t) => (t.facts || {})['rate said'] || Math.round(v * 100) + '%';
  const shotsSay = (v, t) => (t.facts || {})['shots said'] || String(v);
  const figures = t => {
    const f = t.facts || {}, out = [];
    if (f.damage) out.push(['Damage', dmg(f.damage)]);
    if (f['rate of fire'] !== undefined) out.push(['Rate', rateSay(f['rate of fire'], t)]);
    if (f.range !== undefined) out.push(['Range', f.range + ' tiles']);
    if (f.shots > 1) out.push(['Shots', shotsSay(f.shots, t)]);
    if (f['mp cost'] !== undefined) out.push(['MP cost', String(f['mp cost'])]);
    if (f.cooldown !== undefined) out.push(['Cooldown', f.cooldown + ' s']);
    return out;
  };
  const flags = t => { const f = t.facts || {}; return [f.pierces && 'Pierces', f['passes cover'] && 'Passes cover', f.soulbound && 'Soulbound'].filter(Boolean); };
  const figureHtml = t => figures(t).map(([k, v]) => '<span class="pn-fig"><i>' + tint(k) + '</i> <b>' + esc(v) + '</b></span>').join('');

  /* What a rework changed, in a few plain words: [what, was, now], or [what, null, now] when there is only one side to tell.
     The kind of weapon is the slot's to say: a katana the client labels a wand is still a katana. */
  const PLAIN = /^(BOW|WAND|STAFF|SWORD|DAGGER|KATANA|EQUIPMENT|STATMOD|XPBONUS|MPCOST|COOLDOWN|LOOTABLE|SUMMONPOWERED|RESKIN|PROC|ONHIT|(TAB|ST|SET|HAS|NUMPROJ|STGEN|CAUSE|APPLY)_.*|.*_ENCHANTABLE)$/;
  const YES = { pierces: ['Pierces', 'No longer pierces'], 'passes cover': ['Passes cover', 'No longer passes cover'], soulbound: ['Soulbound', 'No longer soulbound'] };
  const setOf = x => new Set(String(x || '').split(',').filter(Boolean));
  const labelSay = l => title(l.replace(/^(?!LOOT)([A-Z]+)DROP$/, '$1_DROP').replace(/^REALMWHITE$/, 'REALM_WHITE'));
  function labelDiff(m) {
    const out = [], a = setOf(m.was), b = setOf(m.now);
    const only = (from, not, rx) => [...from].filter(l => !not.has(l) && rx.test(l));
    const pair = (say, rx, cut) => {
      const was = only(a, b, rx).map(l => title(l.slice(cut))).join(', '), now = only(b, a, rx).map(l => title(l.slice(cut))).join(', ');
      if (was || now) out.push([say, was || '—', now || '—']);
    };
    pair('Power tier', /^POWERTIER_/, 10);
    // ORG_ names the dungeon the client files a piece under: a change of origin, not a label to read out.
    pair('Origin', /^ORG_/, 4);
    const told = l => /^(POWERTIER|ORG)_/.test(l) || PLAIN.test(l);
    // A label an awakened enchantment asks for is that enchantment's way onto the piece.
    for (const l of b) if (!a.has(l) && !told(l)) out.push(...(wakes.has(l) ? wakes.get(l).map(n => ['Can awaken', null, n]) : [['Now', null, labelSay(l)]]));
    for (const l of a) if (!b.has(l) && !told(l)) out.push(...(wakes.has(l) ? wakes.get(l).map(n => ['Can no longer awaken', null, n]) : [['No longer', null, labelSay(l)]]));
    return out;
  }
  const factSay = (k, v) => k === 'rate of fire' ? Math.round(v * 100) + '%' : k === 'damage' ? dmg(v) : String(v);
  const diff = t => {
    const out = [], f = t.facts || {};
    for (const m of t.moved || []) {
      const k = m.fact, stat = k.startsWith('on equip ') && (TAG[k.slice(9)] || k.slice(9));
      if (k === 'labels') out.push(...labelDiff(m));
      else if (YES[k]) out.push([YES[k][m.now ? 0 : 1], null, '']);
      else if (stat) out.push([stat, signed(m.was || 0), signed(m.now || 0)]);
      else if (k === 'bag') out.push(['Bag', m.was, m.now]);
      else if (k === 'shots' && m.now === null) { if (data === live && f.shots) out.push(['Shots', String(m.was), String(f.shots)]); }
      // The same shots, counted another way.
      else if (k === 'subattacks' && out.some(x => x[0] === 'Shots')) continue;
      // Nothing before and zero now is nothing twice.
      else if (m.was === null && m.now === 0) continue;
      else out.push([k.charAt(0).toUpperCase() + k.slice(1), m.was === null ? null : factSay(k, m.was), m.now === null ? '—' : factSay(k, m.now)]);
    }
    return out;
  };
  /* A loot bag by its number, as the client numbers them. */
  const BAG = ['Brown', 'Pink', 'Purple', 'Egg', 'Cyan', 'Blue', 'White', 'Gold', 'Orange', 'Red'];
  const bagHtml = i => BAG[i] ? '<span class="pc-bag" style="--i:' + i + ';--px:16px" role="img" aria-label="' + BAG[i] + ' bag" title="' + BAG[i] + ' bag"></span>' : esc(i);
  const diffHtml = t => diff(t).map(([k, was, now]) => {
    const say = k === 'Bag' ? bagHtml : esc;
    return '<span class="pn-diff">' + (TINT[k] ? '<b style="color:' + TINT[k] + '">' + k + '</b>' : '<i>' + esc(k) + '</i>')
      + (was === null ? '' : ' <s>' + say(was) + '</s> →') + (now === '' ? '' : ' <b>' + say(now) + '</b>') + '</span>';
  }).join('');
  const whyBadge = why => '<em class="pn-why is-' + why + '">' + WHY[why] + '</em>';

  /* The full detail of one thing, as a table row opens it. */
  function detail(i) {
    const t = i.t, fl = flags(t);
    return '<article class="pn-detail">'
      + (t.description ? '<p class="pn-desc">' + esc(t.description) + '</p>' : '')
      + (i.why === 'changed' && diff(t).length ? '<p class="pn-diffs">' + diffHtml(t) + '</p>' : '')
      + (figures(t).length ? '<div class="pn-figs">' + figures(t).map(([k, v]) => '<span><i>' + tint(k) + '</i><b>' + esc(v) + '</b></span>').join('') + '</div>' : '')
      + (worn(t).length ? '<p class="pn-line">' + pills(t) + '</p>' : '')
      + (fl.length ? '<p class="pn-line">' + fl.map(f => '<span class="pn-pill">' + esc(f) + '</span>').join('') + '</p>' : '')
      + (t.__id ? '<button type="button" class="pn-open" data-card="' + i.n + '">Index card</button>' : '')
      + '</article>';
  }

  /* ---------------- the account of the update ---------------- */
  const parts = () => (data && data.notes && data.notes.parts) || [];
  /* "Weapons — Doom Bow, …" reads with its lead word set apart. */
  const point = text => {
    const m = /^([A-Z][A-Za-z' ]{2,26}) — (.+)$/.exec(text);
    return m && m[1].split(' ').length <= 3 ? '<b class="pn-lead">' + esc(m[1]) + '</b> ' + tint(m[2]) : tint(text);
  };
  let entries = null;
  const norm = s => s.toLowerCase().replace(/\s+/g, ' ').trim();
  /* The things a text names, in the order it names them: the pictures that settle what a name only suggests. */
  function mentions(text, limit) {
    if (!entries) {
      entries = [];
      for (const i of items) {
        if (i.why === 'gone' || !hasArt(i.t)) continue;
        const base = norm(nameOf(i.t));
        for (const v of new Set([base, base.replace(/^legacy /, '').replace(/ portal$/, ''), base.replace(/^venerable /, '').replace(/ \(sb\)$/, '')])) if (v.length >= 6) entries.push([v, i]);
      }
      entries.sort((a, b) => b[0].length - a[0].length);
    }
    const low = norm(text), found = [], seen = new Set(), files = new Set();
    let rest = low;
    for (const [v, i] of entries) {
      if (seen.has(i.n) || !rest.includes(v)) continue;
      const file = fileOf(i.t);
      if (files.has(file) && found.length > 3) continue;
      files.add(file); seen.add(i.n);
      found.push([low.indexOf(v), i]);
      rest = rest.split(v).join(' ');
      if (found.length >= (limit || 30)) break;
    }
    return found.sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }
  /* Two stories name nothing a name search can find; their things are linked by hand. */
  const BY_HAND = { 'Missions and campaigns': ['Decennial Chrono Wizard', 'Timekeeper Mystic'], 'Battle Pass — The Old Ways': ['Celestial Harmonist Bard', 'Celestial Sentinel Knight'] };
  function partThings(p, limit) {
    const found = mentions(p.title + ' ' + p.points.join(' '), limit), have = new Set(found.map(i => i.n));
    for (const name of BY_HAND[p.title] || []) {
      const i = items.find(x => nameOf(x.t) === name && x.g !== 'consumables');
      if (i && !have.has(i.n)) { found.push(i); have.add(i.n); }
    }
    return found;
  }
  /* What a story holds, said as a count by kind: "3 weapons · 1 armour". */
  function holds(list) {
    const by = new Map();
    for (const i of list) by.set(i.label, (by.get(i.label) || 0) + 1);
    const one = { Weapons: 'weapon', Abilities: 'ability', Rings: 'ring', Skins: 'skin', Consumables: 'consumable', Places: 'place' };
    return [...by].map(([label, n]) => n + ' ' + (n === 1 && one[label] ? one[label] : label.toLowerCase())).join(' · ');
  }

  /* Four to a kind's face: things that move first, no picture twice. */
  function lead(g, k) {
    const all = inGroup(g).filter(i => i.why !== 'gone');
    const ranked = all.slice().sort((a, b) => (moves(a.t) ? 0 : hasArt(a.t) ? 1 : 2) - (moves(b.t) ? 0 : hasArt(b.t) ? 1 : 2));
    const seen = new Set(), first = [], rest = [];
    for (const i of ranked) { const key = fileOf(i.t); (seen.has(key) ? rest : first).push(i); seen.add(key); }
    return first.concat(rest).slice(0, k || 4);
  }

  /* A kind's tab wears the picture the notes name (face|kind|Name), when that thing is in the update; otherwise its lead. */
  function faceOf(g) {
    const [kind, name] = String((data.notes && data.notes.face) || '').split('|').map(x => x.trim());
    return kind === g && name ? inGroup(g).find(i => i.why !== 'gone' && nameOf(i.t) === name) || null : null;
  }

  /* The numbers of the update. */
  function numbers() {
    const c = data.counts || { added: 0, changed: 0, gone: 0 };
    return '<div class="pn-numbers"><span><b>' + c.added + '</b> added</span><span><b>' + c.changed + '</b> changed</span><span><b>' + c.gone + '</b> gone</span></div>';
  }

  /*
   * A line of rules, in words: every stat it names in its colour, every status
   * with the picture the game gives it.
   */
  function rule(text) {
    const sheet = ix && ix.statusSheet;
    if (!fx.size || !sheet) return tint(text);
    if (!fxRx) fxRx = new RegExp('\\b(' + [...fx.keys()].filter(k => k !== 'Healing').sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
    let out = '', at = 0;
    for (const m of text.matchAll(fxRx)) {
      const e = fx.get(m[1]), z = 2;
      out += tint(text.slice(at, m.index))
        + '<span class="pn-fx is-' + (e.tone === 'good' ? 'good' : 'bad') + '"><span class="pn-fxi" style="width:' + e.icon[2] * z + 'px;height:' + e.icon[3] * z + 'px;background-image:url(\'' + statusUrl() + '\');background-size:'
        + sheet.wide * z + 'px ' + sheet.tall * z + 'px;background-position:' + (-e.icon[0] * z) + 'px ' + (-e.icon[1] * z) + 'px"></span>' + esc(m[1]) + '</span>';
      at = m.index + m[0].length;
    }
    return out + tint(text.slice(at));
  }
  /* The same stat, drawn big: what a modifier does to you. */
  const statChip = s => {
    const v = (s.value > 0 ? '+' : '−') + Math.abs(s.value) + (s.pct ? '%' : '');
    return '<span class="pn-pill pn-stat pn-bigstat' + (s.value < 0 ? ' is-cut' : '') + '" style="--tint:' + TINT[s.stat] + '"><b>' + v + '</b> ' + s.stat + '</span>';
  };
  /* What a season pays more of, with the game's own picture for it. */
  const BONUS = { loot: ['Loot', 'Loot Drop Potion'], bxp: ['Bonus XP', 'BXP Boost Potion (20%)'], xp: ['XP', 'XP Booster'] };
  /* A rule that helps, one that costs, or one that only says what drops. */
  const toneOf = r => /can drop|retaliate/i.test(r) ? '' : /^\+[^·]*heal|Berserk|Energized|extra [^·]*damage/i.test(r) ? ' is-gain' : ' is-cost';

  /* ================================================================== *
   * The page                                                            *
   * ================================================================== */
  let app = null;
  let groups = [];
  let updates = [];
  let uAt = 0, pages = ['overview'], at = 0;
  let menuOpen = false, reading = -1, lost = -1;   // the update being read, and the one that could not be
  let fresh = false, story = 0, why = 'all', q = '', sort = null, open = new Set(), pinned = null;
  const upd = () => updates[uAt];
  const page = () => pages[at];

  /*
   * Where you are, kept in the address: which update, which of its pages, which
   * story of its Summary. #news alone is the latest update's overview, whatever
   * that update is; anything else names its update by its date, so a link still
   * opens there once another update has come.
   */
  const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const partsOf = u => u.archived ? parts() : (notesOf(u) || {}).parts || [];
  function address() {
    const u = upd(), p = page(), q = [];
    const told = p === 'summary' && story > 0 && partsOf(u)[story];
    if (p !== 'overview') q.push('p=' + p);
    if (told) q.push('s=' + slug(told.title));
    if (u && u.from && (q.length || uAt > 0)) q.unshift('u=' + u.from);
    return '#news' + (q.length ? '?' + q.join('&') : '');
  }
  function readAddress() {
    const hash = typeof location === 'undefined' ? '' : String(location.hash || ''), cut = hash.indexOf('?');
    const p = new URLSearchParams(cut < 0 ? '' : hash.slice(cut + 1));
    return { u: p.get('u') || '', p: p.get('p') || '', s: p.get('s') || '' };
  }
  const atNews = () => typeof location !== 'undefined' && /^#\/?news(?:\?|$)/.test(location.hash);
  /* Another update is a step Back can undo; turning the pages of one is not. */
  function writeAddress(step) {
    if (typeof history === 'undefined' || typeof location === 'undefined' || !atNews()) return;
    const to = address();
    if (location.hash === to) return;
    const url = location.pathname + location.search + to;
    if (step) history.pushState(null, '', url); else history.replaceState(null, '', url);
  }

  /* ---------------- the updates: one per Crucible, newest first ---------------- */
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ymd = iso => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d }; };
  const day = (iso, year) => { const d = ymd(iso); return d.d + ' ' + MONTH[d.m - 1] + (year ? ' ' + d.y : ''); };
  const fmt = (a, b) => day(a, a.slice(0, 4) !== b.slice(0, 4)) + ' – ' + day(b, true);
  /* When an update came out, and when the client it is told from was last read, if that was later. */
  const dated = (from, made) => day(from, true) + (made && made > from ? ' · ' + ('updated ' + day(made, made.slice(0, 4) !== from.slice(0, 4))).replace(/ /g, '\u00a0') : '');
  const label = u => u.season ? 'Season ' + u.season + (u.part ? ' · Part ' + u.part : '') : (data.notes && data.notes.title) || "What's New";
  /* The notes of an update: the account of the one the client was read for, or what was written ahead of a client not read yet. */
  const notesOf = u => (u.archived && data.notes && data.notes.date === u.from ? data.notes : null)
    || (data.upcoming || []).find(n => n.date === u.from) || null;
  const titleOf = u => (notesOf(u) && notesOf(u).title) || label(u);
  const pagesFor = u => u.archived ? ['overview', 'summary'].concat(groups.map(g => g[0])) : notesOf(u) ? ['overview', 'summary'] : ['overview'];
  const saidPage = p => p === 'overview' ? 'Overview' : p === 'summary' ? 'Summary' : (GROUPS.find(x => x[0] === p) || [])[1];
  /* What the Blood Ritual did in a season: nothing is assumed, only what was written down for that season. */
  const ritualOf = u => ((data.ritual && data.ritual.seasons) || []).find(s => s.season === u.season && (s.part || null) === (u.part || null)) || null;

  function setUpdates() {
    const date = live.notes && live.notes.date;
    // An update is told when it is the latest one read, or one the archive kept (tools/whats-new-archive.js).
    const kept = new Set((live.archive || []).map(a => a.date));
    const seasons = (live.crucible || []).map((s, i) => Object.assign({}, s, { latest: i === 0, archived: s.from === date || kept.has(s.from) }));
    // Without the seasons, the one update there is is the one the account tells.
    updates = seasons.length ? seasons : [{ season: 0, from: date || '', to: date || '', stats: [], bonuses: {}, rules: [], latest: true, archived: true }];
    uAt = 0;
    pages = pagesFor(updates[0]);
    at = 0;
  }

  /* ---------------- the columns of the tables ---------------- */
  const fact = (t, k) => (t.facts || {})[k];
  const avg = v => { const m = String(v).split('-').map(Number); return m.length === 2 ? (m[0] + m[1]) / 2 : Number(v); };
  const stat = tag => t => fact(t, 'on equip ' + (tag === 'HP' ? 'MAXHP' : tag === 'MP' ? 'MAXMP' : tag));
  /* What the notes say a portal opens on, by its name. */
  const placeOf = t => { const said = (data.notes && data.notes.places) || {}; return said[nameOf(t)] || said[nameOf(t) + ' Portal'] || null; };
  const COL = {
    dmg: { say: 'Damage', get: t => fact(t, 'damage'), num: t => avg(fact(t, 'damage')), fmt: dmg },
    rate: { say: 'Rate', get: t => fact(t, 'rate of fire'), num: t => fact(t, 'rate of fire'), fmt: rateSay },
    range: { say: 'Range', get: t => fact(t, 'range'), num: t => fact(t, 'range'), fmt: v => v },
    shots: { say: 'Shots', get: t => fact(t, 'shots'), num: t => fact(t, 'shots'), fmt: shotsSay },
    mp: { say: 'MP cost', get: t => fact(t, 'mp cost'), num: t => fact(t, 'mp cost'), fmt: v => v, tint: 'MP' },
    cd: { say: 'Cooldown', get: t => fact(t, 'cooldown'), num: t => fact(t, 'cooldown'), fmt: v => v + ' s' },
    cls: { say: 'Class', get: t => fact(t, 'for'), num: t => fact(t, 'for'), fmt: v => esc(v), left: true },
    tier: { say: 'Tier', get: t => fact(t, 'tier'), num: t => fact(t, 'tier'), fmt: v => v },
    inside: { say: 'Inside', get: t => (placeOf(t) || {}).inside, num: () => 0, fmt: v => esc(v), left: true, about: true },
    pays: { say: 'Pays', get: t => (placeOf(t) || {}).loot, num: () => 0, fmt: v => esc(v), left: true, about: true },
    about: { say: 'About', get: t => t.description, num: () => 0, fmt: v => esc(cut(v)), left: true, about: true }
  };
  for (const s of STATS) COL[s] = { say: s, get: stat(s), num: stat(s), fmt: v => (v > 0 ? '+' : '') + v, tint: s, stat: true };
  const SETS = {
    weapons: ['dmg', 'rate', 'range', 'shots', ...STATS], abilities: ['mp', 'cd', 'dmg', 'range', ...STATS],
    armour: STATS, rings: STATS, skins: ['cls', 'tier'], consumables: ['about'], places: ['inside', 'pays']
  };
  const rank = { changed: 0, added: 1, gone: 2 };

  /* ---------------- the header and the way through the updates ---------------- */
  /* What an update is called: its own title when it is told, even one not read yet. */
  const calledIn = u => (u.archived && live.notes && live.notes.date === u.from ? live.notes.title : ((live.archive || []).find(a => a.date === u.from) || {}).title)
    || (notesOf(u) || {}).title || '';
  const modOf = s => '<b style="color:' + TINT[s.stat] + '">' + signed(s.value) + (s.pct ? '%' : '') + ' ' + s.stat + '</b>';
  /* A few pictures of what a told update brought, once its document has been read. */
  function facesOf(u) {
    const doc = u.latest || (live.notes && live.notes.date === u.from) ? live : frozen.get(u.from), out = [];
    if (!u.archived || !doc) return '';
    for (const kind of ['weapons', 'abilities', 'armour', 'skins', 'rings']) {
      const one = (((doc.drawers || {})[kind] || {}).added || []).find(t => clipsOf(t));
      if (one) out.push('<span class="pic">' + picture(one, 24, 3) + '</span>');
    }
    return out.length ? '<span class="pm-faces" aria-hidden="true">' + out.slice(0, 5).join('') + '</span>' : '';
  }
  /* The updates that are told first, by their titles; then the seasons only the Crucible is known of, with what it did. */
  function menuHtml() {
    const row = (x, i) => {
      const title = calledIn(x), when = x.from ? fmt(x.from, x.to) : '';
      return '<button type="button" role="option" tabindex="-1" aria-selected="' + (i === uAt) + '" data-upd="' + i + '" class="' + (i === uAt ? 'is-on' : '') + '">'
        + '<span class="t"><b>' + esc(title || label(x)) + '</b>' + (i === reading ? '<em class="is-soft">Loading</em>' : x.latest ? '<em>Latest</em>' : '') + '</span>'
        + '<small>' + esc((title && x.season ? label(x) + ' · ' : '') + when) + '</small>'
        + (title ? facesOf(x) : '<span class="pm-mods">' + ((x.stats || []).map(modOf).join(' ') || esc((x.rules || []).length + ((x.rules || []).length === 1 ? ' rule' : ' rules'))) + '</span>') + '</button>';
    };
    const told = [], only = [];
    updates.forEach((x, i) => (calledIn(x) ? told : only).push(row(x, i)));
    const head = say => told.length && only.length ? '<span class="pm-mhead">' + say + '</span>' : '';
    return '<span class="pm-menu" role="listbox" aria-label="Updates">' + head('Updates') + told.join('') + head('Crucible only') + only.join('') + '</span>';
  }
  /* The selector alone: opening it draws nothing else of the page again. */
  function menuDraw() {
    const u = upd(), sel = $('newsUpd'), list = sel && sel.querySelector('.pm-menu'), was = list ? list.scrollTop : 0;
    if (!sel) return;
    sel.hidden = updates.length < 2;
    sel.innerHTML = '<button type="button" class="pm-upd" data-menu aria-haspopup="listbox" aria-expanded="' + menuOpen + '">' + esc(label(u))
      + (u.latest ? '<em>Latest</em>' : '') + '<i aria-hidden="true"></i></button>' + (menuOpen ? menuHtml() : '');
    const now = sel.querySelector('.pm-menu');
    if (now) now.scrollTop = was;
  }
  const focusOn = (root, css) => { const el = root && root.querySelector(css); if (el) el.focus({ preventScroll: true }); return el; };
  function setMenu(on, keepFocus) {
    menuOpen = on;
    menuDraw();
    const sel = $('newsUpd');
    if (!on) { if (keepFocus) focusOn(sel, '[data-menu]'); return; }
    const mine = focusOn(sel, '.pm-menu .is-on'), list = sel.querySelector('.pm-menu');
    if (mine && list) list.scrollTop = Math.max(0, mine.offsetTop - list.clientHeight / 2);
    // The pictures of the past updates come with their documents, read now that they are looked for.
    const unread = (live.archive || []).slice(0, 6).filter(a => !frozen.has(a.date));
    if (unread.length) Promise.all(unread.map(a => frozenOf(a.date))).then(() => {
      if (!menuOpen) return;
      const held = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.upd : undefined;
      menuDraw();
      if (held !== undefined) focusOn($('newsUpd'), '[data-upd="' + held + '"]');
    });
  }
  function menuKey(event) {
    const all = [...$('newsUpd').querySelectorAll('[data-upd]')], here = all.indexOf(document.activeElement);
    const to = { ArrowDown: here + 1, ArrowUp: here < 0 ? all.length - 1 : here - 1, Home: 0, End: all.length - 1 }[event.key];
    if (event.key === 'Tab') setMenu(false, true);
    if (to === undefined) return;
    event.preventDefault();
    const next = all[Math.max(0, Math.min(all.length - 1, to))];
    if (next) next.focus();
  }
  function headerDraw() {
    const u = upd(), notes = notesOf(u) || {};
    const h1 = $('newsTitle'), sub = $('newsHead');
    if (h1) h1.innerHTML = '<a class="title" href="' + esc(uAt > 0 ? '#news?u=' + u.from : '#news') + '" data-at="0">' + esc(titleOf(u)) + '</a>';
    if (sub && lost >= 0) sub.innerHTML = '<span class="pm-lost" role="status">' + esc(calledIn(updates[lost]) || label(updates[lost])) + ' did not load. <button type="button" class="link-button" data-upd="' + lost + '">Try again</button></span>';
    else if (sub) sub.innerHTML = notesOf(u) ? esc(notes.subtitle || '') + ' <span class="wn-dim">· ' + esc(notes.date ? dated(notes.date, u.archived && data.made) : '') + '</span>' : esc(fmt(u.from, u.to));
    menuDraw();
  }
  function tabsHtml() {
    const u = upd(), tab = (p, icon, say, count, cls) => '<button type="button" data-page="' + p + '" class="' + (cls || '') + (page() === p ? ' is-on" aria-current="page' : '') + '">'
      + (icon ? '<span class="pic">' + icon + '</span>' : '') + esc(say) + (count !== undefined ? ' <small>' + count + '</small>' : '') + '</button>';
    const worn = new Set();
    return '<div class="pm-tabs">' + tab('overview', '⌂', 'Overview', undefined, 'home')
      + (notesOf(u) ? tab('summary', '', 'Summary', undefined, 'story') : '') + (u.archived ? groups.map(([g, say]) => {
        const first = faceOf(g) || lead(g, 24).find(i => !worn.has(fileOf(i.t))) || lead(g, 1)[0];
        if (first) worn.add(fileOf(first.t));
        return tab(g, first ? picture(first.t, 24, 3) : '', say, inGroup(g).length);
      }).join('') : '') + '</div>';
  }

  /* ---------------- the Crucible and the Blood Ritual ---------------- */
  const bonusHtml = u => ['loot', 'bxp', 'xp'].filter(k => (u.bonuses || {})[k] !== undefined).map(k => {
    const i = named(BONUS[k][1]);
    return '<span class="cr-fig">' + (i ? '<span class="pic" aria-hidden="true">' + picture(i.t, 24, 3) + '</span>' : '') + '<b>+' + u.bonuses[k] + '%</b><i>' + BONUS[k][0] + '</i></span>';
  }).join('');
  /* What a mode gives, in chips; the rules it sets, each in the colour of what it does to you; what it pays, in figures. */
  function crucibleBlock(u) {
    if (!u.season) return '';
    const row = (cls, html) => html && '<div class="' + cls + '">' + html + '</div>';
    const body = row('cr-line', (u.stats || []).map(statChip).join(''))
      + row('cr-line', (u.rules || []).map(r => '<span class="cr-rule' + toneOf(r) + '">' + rule(r) + '</span>').join(''))
      + row('cr-line cr-figs', bonusHtml(u));
    return body && '<section class="cr-mode"><h3>Crucible</h3>' + body + '</section>';
  }
  /* Every season's Crucible, one under the other: what a season only known by its Crucible has to be read against. */
  function cruciblesHtml() {
    const cols = STATS.filter(s => updates.some(u => (u.stats || []).some(x => x.stat === s))), pays = ['loot', 'bxp', 'xp'];
    const none = '<td class="pl-dim">·</td>';
    const rows = updates.map((u, i) => {
      const of = s => (u.stats || []).find(x => x.stat === s);
      return '<tr class="pl-row' + (i === uAt ? ' is-on' : '') + '" data-upd="' + i + '"><td class="l"><button type="button" data-upd="' + i + '"' + (i === uAt ? ' aria-current="true"' : '') + '>' + esc(label(u)) + '</button><small>' + esc(fmt(u.from, u.to)) + '</small></td>'
        + cols.map(s => { const x = of(s); return x ? '<td data-say="' + s + '" class="is-stat" style="--c:' + TINT[s] + '">' + signed(x.value) + (x.pct ? '%' : '') + '</td>' : none; }).join('')
        + pays.map(k => (u.bonuses || {})[k] === undefined ? none : '<td data-say="' + BONUS[k][0] + '">+' + u.bonuses[k] + '%</td>').join('')
        + '<td class="l cr-rules' + ((u.rules || []).length ? '' : ' pl-dim') + '">' + (u.rules || []).map(r => '<span class="' + toneOf(r).trim() + '">' + tint(r) + '</span>').join('') + '</td></tr>';
    }).join('');
    return '<div class="pl-scroll" id="newsScroll"><table class="pl-table cr-table"><thead><tr><th class="l"><span>Every Crucible</span></th>' + cols.map(s => '<th style="color:' + TINT[s] + '"><span>' + s + '</span></th>').join('')
      + pays.map(k => '<th><span>' + BONUS[k][0] + '</span></th>').join('') + '<th class="l"><span>Rules</span></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  /*
   * The Blood Ritual's trade, as one strip of eleven choices: the health each
   * one costs or gives, the damage it gives or costs, the loot it pays where
   * it pays any - each cell as strong as its number, so the trade reads at a
   * glance and the figures are still there to be read.
   */
  function ritualChart(r) {
    const rows = r.choices || [];
    if (!rows.length) return (r.rules || []).map(x => '<p class="cr-say">' + rule(x) + '</p>').join('');
    const most = k => Math.max(...rows.map(c => Math.abs(c[k]))) || 1;
    const hpTop = most('hp'), dmgTop = most('damage'), lootTop = most('loot');
    const cell = (v, top, good, text) => '<span class="rc-c' + (v === 0 ? ' is-zero' : v > 0 === good ? ' is-good' : ' is-bad') + '" style="--a:' + (Math.abs(v) / top).toFixed(2) + '">' + text + '</span>';
    const line = (say, cls, cells) => '<span class="rc-say ' + cls + '">' + say + '</span>' + cells.join('');
    return '<div class="rc-strip">'
      + line('Health', 'is-hp', rows.map(c => cell(c.hp, hpTop, true, signed(c.hp))))
      + line('Damage', 'is-dmg', rows.map(c => cell(c.damage, dmgTop, true, signed(c.damage))))
      + line('Loot', 'is-loot', rows.map(c => cell(c.loot, lootTop, true, c.loot ? '×' + (1 + c.loot / 100) : '·')))
      + '</div>' + (r.note ? '<p class="rc-key">' + esc(r.note) + '</p>' : '');
  }
  function ritualBlock(u) {
    const r = u.season && data.ritual ? ritualOf(u) : null;
    return r ? '<section class="cr-mode"><h3>Blood Ritual</h3>' + ritualChart(r) + '</section>' : '';
  }

  /* The announcement's own pictures stand in for the game's until the client has been read. */
  const shot = i => '<img src="' + esc(stripUrl('upcoming/' + i.file)) + '" alt="' + esc(i.say || '') + '"' + (i.say ? ' title="' + esc(i.say) + '"' : '') + ' loading="lazy" draggable="false">';
  const shotsOf = n => [].concat(...(n.parts || []).map(p => p.images || []));
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dateSay = iso => { if (!iso) return ''; const d = ymd(iso); return d.d + ' ' + MONTHS[d.m - 1] + ' ' + d.y; };

  /* ---------------- what the pointer is on: a card that follows it ---------------- */
  const tipHtml = i => '<span class="pn-stage">' + picture(i.t, 64, 8) + '</span><div><p class="pn-kind">' + esc(i.t.__kind || i.label || '') + '</p><b>' + esc(nameOf(i.t)) + '</b>'
    + (i.t.description ? '<p class="d">' + esc(i.t.description) + '</p>' : '') + '<p class="pn-line">' + figureHtml(i.t) + pills(i.t) + '</p></div>';
  let tipOn = null;
  function tipEl() {
    let el = document.getElementById('newsTip');
    if (!el) { el = document.createElement('div'); el.id = 'newsTip'; el.className = 'wn-tip'; el.hidden = true; document.body.appendChild(el); }
    return el;
  }
  function showTip(el) {
    const i = byN.get(+el.dataset.n);
    if (!i) return;
    const tip = tipEl();
    tipOn = el;
    tip.innerHTML = tipHtml(i);
    tip.hidden = false;
    const at = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const right = at.right + 12 + w < innerWidth;
    tip.style.left = Math.max(8, right ? at.right + 12 : at.left - 12 - w) + 'px';
    tip.style.top = Math.max(8, Math.min(innerHeight - h - 8, at.top + at.height / 2 - h / 2)) + 'px';
  }
  function hideTip() { tipOn = null; const tip = document.getElementById('newsTip'); if (tip) tip.hidden = true; }

  /* ---------------- a story, told with the blocks its notes ask for ---------------- */
  const split = (s, by) => String(s || '').split(by).map(x => x.trim()).filter(Boolean);
  /* A thing by name: from the update first, else from the Index (a creature, a set's skin). */
  let memo = new Map(), walks = new Map();
  const named = name => {
    if (memo.has(name)) return memo.get(name);
    let i = items.find(x => (nameOf(x.t) === name || nameOf(x.t) + ' Portal' === name) && x.why !== 'gone') || thing(name, 'Index') || null;
    // A pet skin read from the Index stands still; the pet it dresses walks.
    if (i && walks.has(name) && !moves(i.t)) { i = Object.assign({}, i, { t: Object.assign({}, i.t, { sprite: walks.get(name), sheet: null }) }); byN.set(i.n, i); }
    memo.set(name, i);
    return i;
  };
  /* A picture that opens a card, for a keyboard as for a pointer. */
  const OPENS = ' tabindex="0" role="button"';
  const tile = (name, cap, aim) => {
    const i = named(name);
    return '<span class="st-tile' + (i ? '' : ' is-bare') + '"' + (i ? OPENS + ' data-n="' + i.n + '"' : '') + '>' + (i ? '<span class="st-pic">' + picture(i.t, aim || 48, 6) + '</span>' : '')
      + '<b>' + esc(name) + '</b>' + (cap ? '<small>' + tint(cap) + '</small>' : '') + '</span>';
  };
  const statKey = s => s === 'HP' ? 'MAXHP' : s === 'MP' ? 'MAXMP' : s;
  function setBlock(name, bonusOnly) {
    const r = ix && ix.all.get('set:' + name);
    if (!r) return '';
    const skinId = ((r.out || []).find(x => x[0] === 'dresses you as') || [])[1];
    const skin = !bonusOnly && skinId && ix.all.get(skinId);
    const steps = Object.entries(r.steps || {});
    const used = STATS.filter(s => steps.some(([, w]) => w[statKey(s)] !== undefined));
    // Steps that only take away are a price for wearing the pieces together, and they add up.
    const price = steps.length > 0 && steps.every(([, w]) => Object.values(w).every(v => v < 0));
    const say = n => price ? ({ 2: 'Two worn', 3: 'Three worn', 4: 'Four worn' })[n] || n + ' worn' : n === '4' ? 'Full set' : n + ' pieces';
    const total = {};
    for (const [, w] of steps) for (const [k, v] of Object.entries(w)) total[k] = (total[k] || 0) + v;
    const cell = (w, s) => { const v = w[statKey(s)]; return '<td style="color:' + TINT[s] + '">' + (v ? signed(v) : '') + '</td>'; };
    // Once the story has a stage, the sets in it leave their skin to the stage.
    const skinI = !staged && skin && named(skin.said || skin.name);
    return '<article class="st-set' + (price ? ' is-price' : '') + (skin ? '' : ' is-bare') + '">' + (skinI ? '<div class="st-setskin"><span class="st-tile"><span class="st-pic">' + picture(skinI.t, 96, 6) + '</span><b>' + esc(nameOf(skinI.t)) + '</b><small>the full set</small></span></div>' : '')
      + '<div class="st-setbody"><h4>' + esc(r.said || r.name) + '</h4>' + (price || bonusOnly ? '' : '<div class="st-things is-small">' + (r.pieces || []).map(n => tile(n)).join('') + '</div>')
      + '<table class="st-bonus"><tr><th></th>' + used.map(s => '<th style="color:' + TINT[s] + '">' + s + '</th>').join('') + '</tr>'
      + steps.map(([n, w]) => '<tr><td>' + say(n) + '</td>' + used.map(s => cell(w, s)).join('') + '</tr>').join('')
      // The steps add up: what the whole set gives, or what wearing them all costs, in one line.
      + (steps.length > 1 ? '<tr class="is-total"><td>' + (price ? 'In all' : 'Total set bonus') + '</td>' + used.map(s => cell(total, s)).join('') + '</tr>' : '') + '</table>'
      + (price ? '<p class="st-note">Each line adds to the one above it.</p>' : '') + '</div></article>';
  }
  const BLOCKS = {
    /* Things by name, each with a caption if the notes give one: "Name::caption; Name". */
    things: a => {
      // Three things or fewer are the story's subject, and are shown as such.
      const list = split(a, ';'), few = list.length <= 3;
      return '<div class="st-things' + (few ? ' is-few' : '') + '">' + list.map(x => { const [n, c] = x.split('::'); return tile(n.trim(), c && c.trim(), few ? 96 : 48); }).join('') + '</div>';
    },
    /* What became what: "Before>After; Before>After". */
    pairs: a => '<div class="st-pairs">' + split(a, ';').map(x => { const [from, to] = x.split('>').map(s => s.trim()); return '<span class="st-pair">' + tile(from) + '<i>→</i>' + tile(to) + '</span>'; }).join('') + '</div>',
    /* Side by side: "figure::heading::text;; …"; the figure may be left empty. */
    cards: a => '<div class="st-cards">' + split(a, ';;').map(x => { const [fig, head, text] = x.split('::').map(s => (s || '').trim()); return '<article class="st-card">' + (fig ? '<em>' + esc(fig) + '</em>' : '') + '<b>' + esc(head) + '</b><p>' + tint(text) + '</p></article>'; }).join('') + '</div>',
    /* One thing after another: "first;; then;; last". */
    steps: a => '<ol class="st-steps">' + split(a, ';;').map(x => '<li>' + tint(x) + '</li>').join('') + '</ol>',
    /* Where in a realm's run something turns up: "Name:15,50,85; Name:40,60,80". */
    scores: a => '<div class="st-scores">' + split(a, ';').map(x => {
      const cut = x.lastIndexOf(':'), n = x.slice(0, cut).trim(), i = named(n);
      return '<div class="st-score"><span class="st-who"' + (i ? ' data-n="' + i.n + '"' : '') + '>' + (i ? '<span class="st-pic">' + picture(i.t, 32, 4) + '</span>' : '') + '<b>' + esc(n) + '</b></span>'
        + '<span class="st-track">' + split(x.slice(cut + 1), ',').map(p => '<i style="--at:' + parseFloat(p) + '%"><span>' + esc(p) + '%</span></i>').join('') + '</span></div>';
    }).join('') + '<div class="st-score is-axis"><span></span><span class="st-axis"><span>realm score 0%</span><span>100%</span></span></div></div>',
    /* A week of the rotation: "dates|Dungeon::modifier::shinies|Dungeon::modifier::shinies". */
    week: a => {
      const [when, ...runs] = split(a, '|');
      return '<div class="st-week"><h4>' + esc(when) + '</h4>' + runs.map(x => {
        const [where, mod, shinies] = x.split('::').map(s => (s || '').trim());
        // The dungeon's own portal beside its name; "A & B" for a week that pairs two.
        const pics = where.split(' & ').map(n => named(n.trim())).filter(Boolean).map(i => '<span class="st-pic" data-n="' + i.n + '">' + picture(i.t, 40, 5) + '</span>').join('');
        return '<div class="st-run"><div class="st-runhead">' + pics + '<b>' + esc(where) + '</b></div>' + (mod ? '<span class="st-mod">' + tint(mod) + '</span>' : '') + (shinies ? '<small>Shinies · ' + esc(shinies) + '</small>' : '') + '</div>';
      }).join('') + '</div>';
    },
    /* Names to read, not to look at: "heading|a; b; c". A heading saying they are gone strikes them. */
    list: a => {
      const cut = a.indexOf('|'), head = a.slice(0, cut).trim();
      return '<div class="st-list' + (/^(gone|over|removed)/i.test(head) ? ' is-gone' : '') + '"><h4>' + esc(head) + '</h4><p>' + split(a.slice(cut + 1), ';').map(x => '<span>' + esc(x) + '</span>').join('') + '</p></div>';
    },
    checks: a => '<ul class="st-checks">' + split(a, ';;').map(x => '<li>' + tint(x) + '</li>').join('') + '</ul>',
    crucible: () => crucibleBlock(upd()),
    ritual: () => ritualBlock(upd()),
    /* The portals the notes say something about: who is inside, what it pays. */
    places: () => '<div class="st-places">' + Object.entries((notesOf(upd()) || {}).places || {}).map(([n, p]) => {
      const i = named(n);
      return '<article class="st-place"' + (i ? OPENS + ' data-n="' + i.n + '"' : '') + '>' + (i ? '<span class="st-pic">' + picture(i.t, 64, 8) + '</span>' : '')
        + '<div><b>' + esc(n.replace(/ Portal$/, '')) + '</b><p>' + tint(p.inside) + '</p>' + (p.loot ? '<p class="st-pays">' + tint(p.loot) + '</p>' : '') + '</div></article>';
    }).join('') + '</div>',
    /* "Set name", or "Set name|bonus" for its bonus alone when the story has shown its pieces already. */
    /* Skins to try, not to open: "Name::caption; Name". The first is on the stage; the others wait beside it. */
    skins: a => {
      const list = split(a, ';').map(x => { const [n, c] = x.split('::'); return { n: n.trim(), c: c && c.trim() }; });
      const on = Math.min(skinAt, list.length - 1);
      staged = true;
      return '<div class="st-skins"><div class="st-skinpick">' + list.map((s, k) => {
        const i = named(s.n);
        return '<button type="button" class="st-skinbtn' + (k === on ? ' is-on' : '') + '" data-skin-pick="' + k + '" data-skin-id="' + esc((i && i.t.__id) || '') + '">'
          + (i ? '<span class="st-pic">' + picture(i.t, 48, 6) + '</span>' : '') + '<span><b>' + esc(s.n) + '</b>' + (s.c ? '<small>' + tint(s.c) + '</small>' : '') + '</span></button>';
      }).join('') + '</div><div class="st-viewer" id="newsStoryViewer">' + (stageOn ? '<p class="pm-wait">Loading the stage</p>' : launchHtml(named(list[on].n))) + '</div></div>';
    },
    /* A heading and the things under it, smaller: "Heading|Name::caption; Name". */
    group: a => {
      const cut = a.indexOf('|');
      return '<div class="st-group"><h4>' + esc(a.slice(0, cut).trim()) + '</h4><div class="st-things is-small">'
        + split(a.slice(cut + 1), ';').map(x => { const [n, c] = x.split('::'); return tile(n.trim(), c && c.trim(), 40); }).join('') + '</div></div>';
    },
    set: a => { const [name, only] = split(a, '|'); return setBlock(name, only === 'bonus'); }
  };
  /* The things a story's blocks name, for its line in the list. */
  function storyThings(p) {
    const out = [], seen = new Set();
    const add = n => { const i = named(n); if (i && !seen.has(i.n) && hasArt(i.t)) { seen.add(i.n); out.push(i); } };
    for (const s of p.shows || []) {
      if (s.kind === 'things' || s.kind === 'skins') split(s.args, ';').forEach(x => add(x.split('::')[0].trim()));
      else if (s.kind === 'group') split(s.args.slice(s.args.indexOf('|') + 1), ';').forEach(x => add(x.split('::')[0].trim()));
      else if (s.kind === 'week') split(s.args, '|').slice(1).forEach(x => x.split('::')[0].split(' & ').forEach(n => add(n.trim())));
      else if (s.kind === 'pairs') split(s.args, ';').forEach(x => add(x.split('>').pop().trim()));
      else if (s.kind === 'scores') split(s.args, ';').forEach(x => add(x.slice(0, x.lastIndexOf(':')).trim()));
      else if (s.kind === 'places') Object.keys((notesOf(upd()) || {}).places || {}).forEach(add);
      else if (s.kind === 'set') { const r = ix && ix.all.get('set:' + s.args.trim()); if (r) (r.pieces || []).forEach(add); }
    }
    return out;
  }

  /* ---------------- the overview ---------------- */
  function overviewHtml() {
    const u = upd(), notes = data.notes || {};
    const modes = crucibleBlock(u) + ritualBlock(u);
    const told = !u.archived && notesOf(u);
    if (told) {
      return '<section class="card pm-card"><div class="pm-cover pm-over"><div class="text pn-hide"><p class="pm-kick">' + esc(told.subtitle || '') + ' · ' + esc(dateSay(told.date)) + '</p><h2 class="pm-title">' + esc(told.title) + '</h2>'
        + '<p class="pm-lede">' + tint(told.lede || '') + '</p>' + modes + '</div>'
        + '<div class="pm-right"><p class="pm-count">From the announcement, until the game\'s own pictures are read</p><div class="pm-mosaic is-shots">' + shotsOf(told).map(i => '<span class="wn-shot">' + shot(i) + '</span>').join('') + '</div></div></div></section>';
    }
    if (!u.archived) {
      return '<section class="card pm-card"><div class="cr-top"><div><p class="pm-kick">' + esc(fmt(u.from, u.to)) + '</p><h2 class="pm-title">' + esc(label(u)) + '</h2>'
        + '<p>' + (u.latest ? 'What this update brings has not been read from the game yet.' : 'Only its Crucible is known.') + '</p></div>' + modes + '</div>' + (updates.length > 1 ? cruciblesHtml() : '') + '</section>';
    }
    return '<section class="card pm-card"><div class="pm-cover pm-over"><div class="text"><p class="pm-kick">' + esc(notes.subtitle || '') + ' · ' + esc(dateSay(notes.date)) + '</p>'
      + '<h2 class="pm-title">' + esc(notes.title) + '</h2><p class="pm-lede">' + tint(notes.lede || '') + '</p>' + modes + talesHtml() + '</div>'
      + '<div class="pm-right"><p class="pm-count">' + countHtml(items.filter(i => i.g !== 'extra'), 'b') + '</p><div class="pw-wall">' + wallHtml(700, 560) + '</div></div></div></section>';
  }
  /* "8 new · 5 changed": the changed wear the border their pictures wear in the wall. */
  function countHtml(list, tag) {
    const by = why => list.filter(i => i.why === why).length;
    return Object.keys(WHY).filter(by).map(why => (tag && why === 'changed' ? '<span class="pw-key" aria-hidden="true"></span>' : '') + (tag ? '<' + tag + '>' + by(why) + '</' + tag + '>' : by(why)) + ' ' + WHY[why]).join(' · ');
  }

  /*
   * The wall: what is new, kind by kind, each under its name. The pictures are
   * as large as lets every kind have a row; kinds of a few things share one, the
   * height left goes to those with the most still to show, and a last tile says
   * how many are behind it. No height (a page that scrolls) is two rows at most.
   */
  const WALL = { gap: 6, head: 25, line: 12, apart: 20 };
  function wallKinds() {
    const seen = new Set(), worn = i => { const file = fileOf(i.t), had = seen.has(file); seen.add(file); return had; };
    return groups.map(([g, say]) => {
      const all = inGroup(g).filter(i => i.why !== 'gone'), many = new Map();
      for (const i of all) many.set(kindOf(i.t), (many.get(kindOf(i.t)) || 0) + 1);
      const ranked = all.filter(i => hasArt(i.t)).sort((a, b) => (a.why === 'changed') - (b.why === 'changed') || moves(b.t) - moves(a.t)
        // Twenty emotes do not hide the one artifact.
        || (g === 'consumables' ? many.get(kindOf(a.t)) - many.get(kindOf(b.t)) : 0));
      // A picture already on the wall comes last (the item that unlocks a skin wears that skin), and so does an entrance, which starts on nothing.
      const twice = ranked.filter(i => worn(i) || i.cls === 'Entrance'), show = ranked.filter(i => !twice.includes(i)).concat(twice);
      return { g, say, all, show, count: countHtml(all) };
    }).filter(k => k.show.length);
  }
  function wallPlan(kinds, wide, high) {
    let plan = null;
    // Where the page scrolls, as many as a finger can tell apart, and the row filled.
    const fill = Math.max(2, Math.floor((wide + WALL.gap) / (wide < 480 ? 50 : 60)));
    for (const side of high ? [66, 58, 50, 44, 40] : [Math.floor((wide + WALL.gap) / fill) - WALL.gap]) {
      const step = side + WALL.gap, per = Math.max(2, Math.floor((wide + WALL.gap) / step)), lines = [];
      for (const k of kinds) {
        const need = Math.max(Math.min(k.all.length, per) * step - WALL.gap, (k.say.length + k.count.length) * 7 + 10);
        const line = k.all.length < per && lines.find(l => l.wide + WALL.apart + need <= wide);
        if (line) { line.kinds.push(k); line.wide += WALL.apart + need; } else lines.push({ kinds: [k], wide: k.all.length > per ? wide : need, rows: 1 });
      }
      const tall = () => lines.reduce((sum, l) => sum + WALL.head + l.rows * step - WALL.gap + WALL.line, -WALL.line);
      const left = l => l.kinds[0].all.length - l.rows * per;
      for (;;) {
        const next = lines.filter(l => left(l) > 0 && (high ? tall() + step <= high : l.rows < 2)).sort((a, b) => left(b) - left(a))[0];
        if (!next) break;
        next.rows++;
      }
      plan = { side, per, lines };
      if (!high || tall() <= high) break;
    }
    return plan;
  }
  function wallHtml(wide, high) {
    const { side, per, lines } = wallPlan(wallKinds(), wide, high);
    return lines.map(l => '<div class="pw-line" style="--side:' + side + 'px">' + l.kinds.map(k => {
      const room = l.rows * per, shown = k.show.slice(0, k.all.length > Math.min(room, k.show.length) ? Math.min(room - 1, k.show.length) : room), more = k.all.length - shown.length;
      return '<section class="pw-kind"><button type="button" class="pw-head" data-page="' + k.g + '"><b>' + esc(k.say) + '</b> <small>' + k.count + '</small></button><div class="pw-tiles">'
        // The heading leads the keyboard to the same things in a table; fifty stops on the way to it would only be in the way.
        + shown.map(i => '<button type="button" tabindex="-1" class="pw-tile' + (i.why === 'changed' ? ' is-changed' : '') + '" data-n="' + i.n + '" aria-label="' + esc(nameOf(i.t)) + (i.why === 'changed' ? ', changed' : '') + '">' + picture(i.t, side - 8) + '</button>').join('')
        + (more ? '<button type="button" tabindex="-1" class="pw-tile is-more" data-page="' + k.g + '" aria-label="' + more + ' more in ' + esc(k.say) + '">+' + more + '</button>' : '') + '</div></section>';
    }).join('') + '</div>').join('');
  }

  /* The stories of the update that have a picture, each a way into the Summary where it is told. */
  function talesHtml() {
    const all = parts(), worn = new Set(), cells = [];
    all.forEach((p, k) => {
      const own = (p.shows || []).length ? storyThings(p) : partThings(p, 8), i = own.find(x => !worn.has(fileOf(x.t)));
      if (!i) return;
      worn.add(fileOf(i.t));
      cells.push('<button type="button" class="pw-tale" data-tale="' + k + '"><span class="pic">' + picture(i.t, 32, 4) + '</span><span>' + esc(p.title) + '</span></button>');
    });
    return cells.length > 1 ? '<section class="cr-mode pw-tales" data-all="' + all.length + '"><h3>In this update</h3><div class="pw-talegrid">' + cells.join('')
      + '<button type="button" class="pw-tale is-more" data-page="summary"></button></div></section>' : '';
  }

  /* A blurb says where it was read, "(hub…/decfix)", and against which build: the first becomes a link, the second is ours alone. */
  const SOURCE = /\s*\((hub\.realmofthemadgod\.com\/[\w./-]+)\)/;
  const blurbOf = p => String(p.blurb || '').replace(SOURCE, '').replace(/\s*\(build [0-9a-f]+\)/, '');
  const sourceOf = p => { const m = SOURCE.exec(p.blurb || ''); return m ? ' <a href="https://' + esc(m[1]) + '" target="_blank" rel="noopener noreferrer">Patch notes</a>' : ''; };

  function summaryHtml() {
    const told = !upd().archived && notesOf(upd());
    const all = told ? told.parts : parts();
    if (!all.length) return '<section class="card pm-card"><p class="pm-wait">No account of this update was written.</p></section>';
    const p = all[Math.min(story, all.length - 1)], next = all[story + 1], shows = p.shows || [];
    staged = false;
    const found = told || shows.length ? [] : partThings(p, 30);
    return '<section class="card pm-card"><div class="pl-story"><nav class="pn-hide">' + all.map((x, i) => {
      const own = told ? [] : (x.shows || []).length ? storyThings(x) : partThings(x, 60), shots = x.images || [];
      return '<button type="button" data-story="' + i + '"' + (i === story ? ' class="is-on" aria-current="true"' : '') + '>'
        + '<span class="sp">' + shots.slice(0, 5).map(m => '<span class="wn-thumb">' + shot(m) + '</span>').join('') + own.slice(0, 5).map(t => '<span class="pn-stage">' + picture(t.t, 32, 4) + '</span>').join('') + (own.length > 5 ? '<span class="more">+' + (own.length - 5) + '</span>' : '') + '</span>'
        + '<span><b>' + esc(x.title) + '</b><small>' + esc(blurbOf(x)) + '</small></span></button>';
    }).join('') + '</nav>'
      + '<div class="pl-read' + (shows.length ? ' is-told' : '') + '"><div class="pl-text pn-hide"><header class="st-head"><h2>' + esc(p.title) + '</h2><p class="pj">' + esc(blurbOf(p)) + sourceOf(p) + '</p></header>'
      + (p.flow ? p.flow.map(f => f.show ? (BLOCKS[f.show.kind] || (() => ''))(f.show.args || '') : '<p class="st-prose">' + point(f.point) + '</p>').join('')
        : p.points.length ? '<div class="pts">' + p.points.map(x => '<p>' + point(x) + '</p>').join('') + '</div>' : '')
      // Where the list is a strip above the story, the end of one leads to the next.
      + (next ? '<button type="button" class="pl-next" data-story="' + (story + 1) + '" data-from-top><small>Next</small> ' + esc(next.title) + '</button>' : '') + '</div>'
      + (found.length || (p.images || []).length ? '<div class="pl-side figs pn-hide">' + (p.images || []).map(m => '<figure class="wn-fig">' + shot(m) + (m.say ? '<figcaption>' + esc(m.say) + '</figcaption>' : '') + '</figure>').join('') + found.map(i => '<button type="button" class="pn-tile" data-n="' + i.n + '"><span class="pn-stage">'
        + picture(i.t, 64) + '</span><span class="t">' + esc(nameOf(i.t)) + '</span></button>').join('') + '</div>' : '') + '</div></div></section>';
  }

  function tableHtml(g) {
    const list0 = inGroup(g);
    const cols = (SETS[g] || []).filter(k => list0.some(i => COL[k].get(i.t) !== undefined && COL[k].get(i.t) !== null));
    let list = list0.filter(i => (why === 'all' || i.why === why) && (!q || nameOf(i.t).toLowerCase().includes(q.toLowerCase())));
    list = list.slice().sort((a, b) => {
      if (sort) {
        const c = COL[sort.col], x = c.num(a.t), y = c.num(b.t);
        const nx = x === undefined || x === null, ny = y === undefined || y === null;
        if (nx !== ny) return nx ? 1 : -1;
        if (!nx && x !== y) return (typeof x === 'string' ? x.localeCompare(y) : x - y) * (sort.dir === 'asc' ? 1 : -1);
      }
      return rank[a.why] - rank[b.why] || (g === 'consumables' ? kindOf(a.t).localeCompare(kindOf(b.t)) : 0) || nameOf(a.t).localeCompare(nameOf(b.t));
    });
    // Words the client repeats on every emote say nothing the kind beside the name has not said.
    const words = new Map();
    for (const i of list0) if (i.t.description) words.set(i.t.description, (words.get(i.t.description) || 0) + 1);
    const count = { all: list0.length };
    for (const w of ['added', 'changed', 'gone']) count[w] = list0.filter(i => i.why === w).length;
    // Words are read, not ranked: only a figure's heading sorts.
    const ranks = cols.some(k => !COL[k].about);
    const head = '<tr><th class="l" colspan="2">' + (ranks ? '<button type="button" data-sort="name">Name</button>' : '<span>Name</span>') + '</th>' + cols.map(k => {
      const c = COL[k], on = sort && sort.col === k;
      if (c.about) return '<th class="l is-plain"><span>' + c.say + '</span></th>';
      return '<th class="' + (c.left ? 'l ' : '') + (on ? 'is-sorted' + (sort.dir === 'asc' ? ' is-asc' : '') : '') + '"' + (on ? ' aria-sort="' + (sort.dir === 'asc' ? 'ascending' : 'descending') + '"' : '')
        + (c.tint ? ' style="color:' + TINT[c.tint] + '"' : '') + '><button type="button" data-sort="' + k + '">' + c.say + '</button></th>';
    }).join('') + '</tr>';
    // On a phone a row is a block and a figure stands without its column: each cell carries what it is.
    const cell = (k, t) => {
      const c = COL[k], v = c.get(t);
      if (v === undefined || v === null || v === '' || (k === 'about' && words.get(t.description) > 3)) return '<td class="' + (c.left ? 'l ' : '') + 'pl-dim">' + (c.about ? '' : '·') + '</td>';
      return '<td data-say="' + c.say + '" class="' + (c.left ? 'l' : '') + (c.stat ? ' is-stat' + (v < 0 ? ' pl-cut' : '') : '') + (c.about ? ' pl-about' : '') + '"' + (c.tint ? ' style="--c:' + TINT[c.tint] + '"' : '') + '>'
        + (c.about ? tint(c.get(t)) : c.fmt(v, t)) + '</td>';
    };
    // Someone or somewhere is looked at before it is read, and its class has a column of its own.
    const large = g === 'skins' || g === 'places';
    const rows = list.map(i => {
      return '<tr class="pl-row pn-row' + (i.t.__id ? ' has-card' : '') + (i.why === 'gone' ? ' is-gone' : '') + '"' + (i.t.__id ? ' tabindex="0"' : '') + ' data-n="' + i.n + '"><td class="art"><span class="cellart">' + (large ? picture(i.t, 64, 7) : picture(i.t, 40, 5)) + '</span></td>'
        + '<td class="l"><span class="pl-name"><b class="nm">' + esc(nameOf(i.t)) + (i.why === 'added' ? '' : whyBadge(i.why)) + '</b>' + (g === 'skins' ? '' : '<span class="pn-kind">' + esc(kindOf(i.t)) + '</span>')
        + (i.why === 'changed' ? '<span class="pn-diffs">' + diffHtml(i.t) + '</span>' : '') + '</span></td>' + cols.map(k => cell(k, i.t)).join('') + '</tr>'
        ;
    }).join('') || '<tr class="pl-none"><td class="l" colspan="' + (cols.length + 2) + '">Nothing here is called “' + esc(q) + '”.</td></tr>';
    const kinds = ['added', 'changed', 'gone'].filter(k => count[k]).length > 1 ? '<span class="pn-seg">' + [['all', 'All'], ['added', 'New'], ['changed', 'Changed'], ['gone', 'Gone']].filter(([k]) => k === 'all' || count[k]).map(([k, say]) =>
      '<button type="button" data-why="' + k + '" class="' + (why === k ? 'is-on' : '') + '" aria-pressed="' + (why === k) + '">' + say + '<small>' + count[k] + '</small></button>').join('') + '</span>' : '';
    // A list seen whole at a glance is not searched.
    const find = list0.length > 8 ? '<input class="pn-find" id="newsFind" type="search" placeholder="Search" value="' + esc(q) + '" autocomplete="off" aria-label="Search ' + esc(saidPage(g).toLowerCase()) + '">' : '';
    return '<section class="card pm-card">' + (kinds || find ? '<div class="pl-tools">' + kinds + find + '<span class="grow"></span>' + (list.length < list0.length ? '<span class="pl-count" role="status">' + list.length + ' of ' + list0.length + '</span>' : '') + '</div>' : '')
      + '<div class="pl-scroll" id="newsScroll"><table class="pl-table' + (ranks ? '' : ' is-words') + (large ? ' is-large' : '') + '"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div></section>';
  }

  function navHtml() {
    return '<div class="pm-nav"><button type="button" class="arrow" data-step="-1" ' + (at === 0 ? 'disabled' : '') + ' aria-label="Previous">←</button>'
      + '<div class="pm-dots">' + pages.map((p, k) => '<button type="button" data-at="' + k + '" class="' + (k === at ? 'is-on' : '') + (k === 2 ? ' gap' : '') + '"' + (k === at ? ' aria-current="page"' : '') + ' title="' + esc(saidPage(p)) + '"></button>').join('') + '</div>'
      + '<button type="button" class="arrow" data-step="1" ' + (at === pages.length - 1 ? 'disabled' : '') + ' aria-label="Next">→</button></div>';
  }

  /* Only what fits whole: rows of pictures on the wall, rows of stories beside it. */
  let fitted = '';
  function fit() {
    const shots = app && app.querySelector('.pm-mosaic'), wall = app && app.querySelector('.pw-wall');
    if (shots) {
      const kids = [...shots.children];
      kids.forEach(k => { k.hidden = false; });
      const h = shots.clientHeight;
      for (const k of kids) if (k.offsetTop + k.offsetHeight > h + 1) k.hidden = true;
    }
    if (!wall || !wall.clientWidth) return;
    wall.style.flex = '';
    const flows = getComputedStyle(wall).overflowY === 'visible', size = [wall.clientWidth, flows ? 0 : wall.clientHeight];
    if (fitted !== size.join() || !wall.dataset.fit) {
      fitted = size.join();
      wall.dataset.fit = '1';
      hideTip();
      wall.innerHTML = wallHtml(size[0], size[1]);
    }
    // Measured at full height, then only as tall as its rows, so that its count stands right above it.
    if (!flows) wall.style.flex = '0 0 auto';
    fitTales(flows);
  }
  function fitTales(flows) {
    const box = app.querySelector('.pw-tales'), text = box && box.parentNode;
    if (!box) return;
    const cells = [...box.querySelectorAll('[data-tale]')], more = box.querySelector('.is-more'), all = +box.dataset.all;
    const cols = getComputedStyle(more.parentNode).gridTemplateColumns.split(' ').length;
    for (let rows = flows ? (cols > 1 ? 4 : 5) : 6; ; rows--) {
      const room = rows * cols, shown = cells.length < room || (cells.length === room && all === room) ? cells.length : room - 1;
      cells.forEach((c, k) => { c.hidden = k >= shown; });
      more.hidden = shown === all;
      more.textContent = '+' + (all - shown) + ' more';
      box.hidden = rows < 1 || shown < 1;
      if (box.hidden || flows || text.scrollHeight <= text.clientHeight + 1) return;
    }
  }

  /* The control that holds the focus, by what it does, so that drawing the page again does not take it away. */
  const HOLDS = ['page', 'at', 'step', 'story', 'tale', 'why', 'sort', 'upd', 'skinPick', 'menu'];
  function held() {
    const el = document.activeElement, top = $('newsTop');
    if (!el || !el.dataset || !(app.contains(el) || (top && top.contains(el)))) return '';
    const key = HOLDS.find(k => el.dataset[k] !== undefined);
    return key ? 'button[data-' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + '="' + el.dataset[key] + '"]:not(:disabled)' : '';
  }
  /* Brings a part of a scrolling box into its middle, and only when it is out of it. */
  function sight(box, el) {
    if (!box || !el) return;
    const x = el.offsetLeft - box.offsetLeft, y = el.offsetTop - box.offsetTop;
    if (y < box.scrollTop || y + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = y - (box.clientHeight - el.offsetHeight) / 2;
    if (x < box.scrollLeft || x + el.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = x - (box.clientWidth - el.offsetWidth) / 2;
  }

  function draw(keep) {
    if (!app || !data) return;
    const focus = held();
    const scroller = $('newsScroll');
    const among = !!(scroller && scroller.querySelector('.cr-table')), sc = scroller && (keep || among) ? scroller.scrollTop : 0;
    const field = document.activeElement && document.activeElement.id === 'newsFind' ? document.activeElement.selectionStart : -1;
    const nav = app.querySelector('.pl-story > nav'), navAt = keep && nav ? [nav.scrollTop, nav.scrollLeft] : null;
    const heads = keep && app.querySelector('.pl-table thead'), headsAt = heads ? heads.scrollLeft : 0;
    const p = page();
    const body = p === 'overview' ? overviewHtml() : p === 'summary' ? summaryHtml() : tableHtml(p);
    headerDraw();
    hideTip();
    const staged = !!$('newsStoryViewer');
    if (staged && window.SkinViewer && drawerEl() && drawerEl().hidden) window.SkinViewer.unmount();
    // One page has no tabs to choose from and nothing to turn to.
    app.innerHTML = pages.length > 1 ? tabsHtml() + body + navHtml() : body;
    if ($('newsStoryViewer') && stageOn) stageSkin();
    if (fresh) { const c = app.querySelector('.pm-card'); if (c) c.classList.add('is-in'); fresh = false; }
    const s = $('newsScroll'), on = s && s.querySelector('.cr-table .is-on');
    if (s && (keep || (on && among))) s.scrollTop = sc;
    // Among all the Crucibles, the season shown is in sight; from one to the next the list only moves if it has to.
    if (on && (on.offsetTop < s.scrollTop + 40 || on.offsetTop + on.offsetHeight > s.scrollTop + s.clientHeight)) s.scrollTop = on.offsetTop - s.clientHeight / 2;
    const nav2 = app.querySelector('.pl-story > nav');
    if (nav2 && navAt) [nav2.scrollTop, nav2.scrollLeft] = navAt;
    if (nav2) sight(nav2, nav2.querySelector('.is-on'));
    if (headsAt) app.querySelector('.pl-table thead').scrollLeft = headsAt;
    if (field >= 0) { const f = $('newsFind'); if (f) { f.focus(); f.setSelectionRange(field, field); } }
    if (focus) {
      const again = app.querySelector(focus) || $('newsUpd').querySelector('[data-menu]' + (focus.includes('data-menu') || focus.includes('data-upd') ? '' : '.none')) || app.querySelector('.pm-tabs .is-on');
      if (again) again.focus({ preventScroll: true });
    }
    fit();
  }
  const turn = k => { at = Math.max(0, Math.min(pages.length - 1, k)); why = 'all'; q = ''; sort = null; open = new Set(); pinned = null; fresh = true; draw(false); };
  /* Where the whole window scrolls, a page asked for from the foot of another opens at its start, not halfway down. */
  const toStart = () => { const card = app.querySelector('.pm-card'); if (card && card.getBoundingClientRect().top < 0) app.scrollIntoView({ block: 'start' }); };
  const go = k => { turn(k); writeAddress(false); toStart(); };
  /*
   * Shows update i, then calls `then`. The latest update, and a frozen one
   * already read, switch at once; another is read first. One that cannot be
   * read (offline, a file that did not come) leaves the update shown as it is,
   * rather than show the latest one under its name.
   */
  let picking = 0;
  function reach(i, then) {
    const u = updates[i], mine = ++picking;
    reading = lost = -1;
    const done = doc => { if (drawerEl() && !drawerEl().hidden) shutCard(); switchTo(u, doc); uAt = i; pages = pagesFor(u); menuOpen = false; story = 0; skinAt = 0; stageOn = false; then(); };
    if (!wanted(u) || frozen.has(u.from)) { done(frozen.get(u.from) || null); return null; }
    reading = i;
    if (menuOpen) menuDraw();
    return frozenOf(u.from).then(doc => {
      if (mine !== picking) return;          // another update was asked for while this one was read
      reading = -1;
      if (!doc) { menuOpen = false; lost = i; draw(true); return; }
      done(doc);
    });
  }
  /* Another update: the same page when it has one, else the overview. */
  const pick = i => {
    const here = page();
    // From one Crucible to the next the list stays where it was; a page of its own is read from its start.
    return reach(i, () => { turn(pages.indexOf(here)); writeAddress(true); if (pages.length > 1) toStart(); });
  };
  /* What the address asks for: a link followed, Back, or the page opened there. */
  function follow() {
    const want = readAddress(), i = updates.findIndex(u => want.u && u.from === want.u);
    return reach(Math.max(0, i), () => {
      const p = pages.indexOf(want.p);
      if (want.p === 'summary') story = Math.max(0, partsOf(upd()).findIndex(x => slug(x.title) === want.s));
      turn(p);
    });
  }
  /* The document an update is told from: the latest one, or its frozen copy, read once. */
  async function frozenOf(date) {
    if (frozen.has(date)) return frozen.get(date);
    const entry = (live.archive || []).find(a => a.date === date);
    if (!entry) return null;
    let doc = live.archiveDocs && live.archiveDocs[date];
    if (!doc) {
      try {
        const response = await fetch('assets/whats-new/' + entry.path);
        doc = response.ok ? await response.json() : null;
      } catch (error) { doc = null; }
    }
    if (doc) frozen.set(date, doc);
    return doc || null;
  }
  /* Whether an update is told from a frozen copy rather than the latest index. */
  const wanted = u => Boolean(u && u.archived && live.notes && u.from !== live.notes.date);
  function switchTo(u, doc) {
    const want = wanted(u) && doc;
    if (want && data && data !== live && data.notes && data.notes.date === u.from) return;
    if (!want && data === live) return;
    // The season list, the rituals and the announcements are always the latest index's own.
    data = want ? Object.assign({}, doc, { crucible: live.crucible, ritual: live.ritual, upcoming: live.upcoming, archive: live.archive }) : live;
    build();
    groups = GROUPS.filter(([g]) => inGroup(g).length);
  }

  /* ---------------- the Index's own card, and the skin to try, in a window of the page ---------------- */
  let trail = [], ask = 0;
  const drawerEl = () => $('newsDrawer');
  const noSkin = () => { const box = $('newsSkin'), body = $('newsDBody'); if (box) box.hidden = true; if (body) body.classList.remove('has-skin'); };
  async function skinFor(target) {
    const box = $('newsSkin'), body = $('newsDBody'), root = $('newsSkinRoot');
    if (!window.SkinViewer || !box || !root) return noSkin();
    box.hidden = false;
    const head = $('newsSkinHead');
    if (head) head.textContent = 'Try it';
    body.classList.add('has-skin');
    try {
      // Only the stage: no list of skins to pick from, no dyes - the one thing asked about, to walk about with and shoot.
      const viewer = await window.SkinViewer.mount(root, { integrated: true, stageOnly: true });
      viewer.setActive(true);
      await viewer.select(target);
    } catch (e) { console.error(e); noSkin(); }
  }
  async function skinTest(html) {
    const door = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-skin-target]');
    if (!door) return noSkin();
    let target = null;
    try { target = JSON.parse(decodeURIComponent(door.dataset.skinTarget)); } catch (e) { return noSkin(); }
    return skinFor(target);
  }
  /*
   * The card sits inside the page it was opened from, over the part of it that
   * can be spared: the pictures on the cover, the story being read in the
   * Summary, the figures of a table. The title, the list of stories and the
   * names in a table stay in view beside it.
   */
  function dock() {
    const drawer = drawerEl(), card = app && app.querySelector('.pm-card');
    if (!drawer) return;
    let left = null;
    if (card && innerWidth > 1040) {
      const c = card.getBoundingClientRect(), p = page();
      const over = p === 'overview' ? app.querySelector('.pm-right') : p === 'summary' ? app.querySelector('.pl-read') : null;
      left = over ? over.getBoundingClientRect().left - 14 : c.left + Math.max(340, c.width * 0.36);
      Object.assign(drawer.style, { top: c.top + 'px', left: left + 'px', width: (c.right - left) + 'px', height: c.height + 'px', right: 'auto', bottom: 'auto' });
    }
    drawer.classList.toggle('is-docked', left !== null);
    if (left === null) for (const k of ['top', 'left', 'width', 'height', 'right', 'bottom']) drawer.style[k] = '';
  }
  if (typeof window !== 'undefined') window.addEventListener('resize', () => { const d = drawerEl(); if (d && !d.hidden) dock(); });
  async function showCard(id) {
    const drawer = drawerEl(), host = $('newsIndexCard');
    if (!drawer || !host) return;
    const mine = ++ask;
    drawer.hidden = false;
    dock();
    host.innerHTML = '<p class="pm-wait">Loading</p>';
    noSkin();
    let got = null;
    try { got = typeof RealmIndex !== 'undefined' ? await RealmIndex.card(id) : null; } catch (e) { console.error(e); }
    if (mine !== ask) return;
    if (!got) { host.innerHTML = '<p class="pm-wait">Nothing in the Index for this</p>'; return; }
    if (trail[trail.length - 1] !== got.id) trail.push(got.id);
    host.innerHTML = got.html;
    if (got.sheet) host.style.setProperty('--ix-sheet', got.sheet);
    // A set's door to the Skin Viewer tries the skin here instead of leaving the page.
    if (window.SkinViewer) host.querySelectorAll('[data-skin-target]').forEach(x => { x.textContent = 'Try it here'; });
    $('newsDTitle').textContent = got.name;
    $('newsDBack').hidden = trail.length < 2;
    $('newsDBody').scrollTop = 0;
    skinTest(got.html);
  }
  function shutCard() {
    const drawer = drawerEl();
    ask++; trail = [];
    if (drawer) drawer.hidden = true;
    noSkin();
    if (window.SkinViewer) window.SkinViewer.unmount();
    // The story's own stage gave the viewer to the card; it takes it back.
    if ($('newsStoryViewer') && stageOn) stageSkin();
  }

  /*
   * A story that shows skins shows them on the Skin Viewer's own stage, in the
   * story itself: walk with it, shoot with it. The Index card adds nothing a
   * reader of a skin wants, so a skin there is tried, never opened.
   */
  let skinAt = 0, storyStage = 0, staged = false, stageOn = false;
  /* The stage is heavy: until it is asked for, the skin waits on a poster that says it can be tried. */
  const launchHtml = i => '<button type="button" class="st-launch" data-skin-launch>' + (i ? '<span class="st-pic">' + picture(i.t, 144, 9) + '</span>' : '')
    + '<b>Try it on the stage</b><small>walk about with it, and shoot</small></button>';
  const targets = new Map();
  async function targetOf(id) {
    if (targets.has(id)) return targets.get(id);
    let target = null;
    try {
      const got = typeof RealmIndex !== 'undefined' ? await RealmIndex.card(id) : null;
      const door = got && new DOMParser().parseFromString(got.html, 'text/html').querySelector('[data-skin-target]');
      if (door) target = JSON.parse(decodeURIComponent(door.dataset.skinTarget));
    } catch (e) { target = null; }
    targets.set(id, target);
    return target;
  }
  async function stageSkin() {
    const root = $('newsStoryViewer'), on = app && app.querySelector('.st-skinbtn.is-on');
    if (!root || !on || !window.SkinViewer) { if (root) root.innerHTML = '<p class="pm-wait">The Skin Viewer is not available here</p>'; return; }
    const mine = ++storyStage;
    const target = await targetOf(on.dataset.skinId);
    if (mine !== storyStage || !root.isConnected) return;
    if (!target) { root.innerHTML = '<p class="pm-wait">No skin to try for this one</p>'; return; }
    try {
      root.innerHTML = '';
      const viewer = await window.SkinViewer.mount(root, { integrated: true, stageOnly: true });
      if (mine !== storyStage) return;
      viewer.setActive(true);
      // The viewer opens on a skin of its own; for a few seconds the one asked for is put back whenever it is not the one shown.
      const until = Date.now() + 6000;
      while (Date.now() < until && mine === storyStage && root.isConnected) {
        const now = viewer.getState ? viewer.getState() : null;
        if (!now || String(now.skin || '') !== target.id) viewer.select(target);
        await new Promise(done => setTimeout(done, 300));
      }
    } catch (e) { console.error(e); root.innerHTML = '<p class="pm-wait">The skin could not be shown</p>'; }
  }
  function pickSkin(k) {
    skinAt = k;
    if (!stageOn) return draw(true);
    app.querySelectorAll('.st-skinbtn').forEach(b => b.classList.toggle('is-on', +b.dataset.skinPick === k));
    stageSkin();
  }

  /* ---------------- what the pointer and the keys do ---------------- */
  const POINT = '.pw-wall [data-n], .pl-read [data-n]';
  function onOver(e) { const el = e.target.closest(POINT); if (el && el !== tipOn && app.contains(el)) showTip(el); }
  function onFocus(e) { if (e.target.matches && e.target.matches(':focus-visible')) onOver(e); }
  function onOut(e) { const el = e.target.closest(POINT); if (el && !el.contains(e.relatedTarget)) hideTip(); }
  /* A picture or a row opens as a button does. */
  function onKey(e) {
    const el = (e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('tr[data-n], span[data-n], article[data-n]');
    if (el && el === e.target) { e.preventDefault(); el.click(); }
  }
  function onInput(e) { if (e.target.id === 'newsFind') { q = e.target.value; draw(true); } }
  function onClick(e) {
    const el = e.target.closest('[data-skin-launch],[data-skin-pick],[data-menu],[data-upd],[data-card],[data-page],[data-at],[data-step],[data-story],[data-tale],[data-why],[data-sort],tr.pl-row,' + POINT);
    // The page's own body carries a data-page: only what is inside the module, or its header (the update menu), counts.
    const top = $('newsTop');
    if (!el || !(app.contains(el) || (top && top.contains(el)))) return;
    if (el.dataset.skinLaunch !== undefined) { stageOn = true; const v = $('newsStoryViewer'); if (v) v.innerHTML = '<p class="pm-wait">Loading the stage</p>'; stageSkin(); return; }
    if (el.dataset.skinPick !== undefined) { pickSkin(+el.dataset.skinPick); return; }
    if (el.dataset.menu !== undefined) return setMenu(!menuOpen, true);
    // The one that did not load, tried again, opens where the address still asks for it.
    if (el.dataset.upd !== undefined) return +el.dataset.upd === lost && readAddress().u === updates[lost].from ? follow() : pick(+el.dataset.upd);
    if (el.dataset.card !== undefined) { const i = byN.get(+el.dataset.card); if (i && i.t.__id) { trail = []; showCard(i.t.__id); } return; }
    // A thing in the update opens its own Index card: the page itself has nothing more to say about it.
    if (el.matches(POINT) || el.matches('tr.pl-row')) {
      const i = byN.get(+el.dataset.n);
      if (i && i.t.__id) { hideTip(); trail = []; showCard(i.t.__id); }
      return;
    }
    if (el.dataset.at !== undefined) { e.preventDefault(); return go(+el.dataset.at); }
    if (el.dataset.page) return go(pages.indexOf(el.dataset.page));
    if (el.dataset.step) return go(at + +el.dataset.step);
    if (el.dataset.story !== undefined) { story = +el.dataset.story; skinAt = 0; stageOn = false; pinned = null; draw(el.dataset.fromTop === undefined); writeAddress(false); if (el.dataset.fromTop !== undefined) { const top = app.querySelector('.pl-story'); if (top) top.scrollIntoView({ block: 'start' }); } return; }
    if (el.dataset.tale !== undefined) { story = +el.dataset.tale; return go(pages.indexOf('summary')); }
    if (el.dataset.why) { why = el.dataset.why; draw(false); return; }
    if (el.dataset.sort) {
      const k = el.dataset.sort;
      if (k === 'name') sort = null;
      else sort = sort && sort.col === k ? (sort.dir === 'desc' ? { col: k, dir: 'asc' } : null) : { col: k, dir: 'desc' };
      draw(true); return;
    }
  }
  /* The window of the Index card: a link inside it opens that record in it, a set's skin door tries the skin. */
  function onCard(e) {
    const door = e.target.closest('[data-skin-target]');
    if (door && window.SkinViewer) {
      e.preventDefault();
      try { skinFor(JSON.parse(decodeURIComponent(door.dataset.skinTarget))).then(() => { const box = $('newsSkin'); if (box) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); } catch (err) { console.error(err); }
      return;
    }
    const to = e.target.closest('[data-open]');
    if (to && to.dataset.open) { e.preventDefault(); showCard(to.dataset.open); }
  }

  /* The elements of the page exist from the start; what listens to them is attached once, after the first drawing. */
  let bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    app.addEventListener('input', onInput);
    app.addEventListener('click', onClick);
    app.addEventListener('keydown', onKey);
    app.addEventListener('mouseover', onOver);
    app.addEventListener('mouseout', onOut);
    app.addEventListener('focusin', onFocus);
    app.addEventListener('focusout', onOut);
    const top = $('newsTop');
    if (top) top.addEventListener('click', onClick);
    const host = $('newsIndexCard');
    if (host) {
      host.addEventListener('click', onCard);
      // The set's door to the Skin Viewer arrives a moment after the card does.
      new MutationObserver(() => { if (window.SkinViewer) host.querySelectorAll('[data-skin-target]').forEach(x => { if (x.textContent !== 'Try it here') x.textContent = 'Try it here'; }); })
        .observe(host, { childList: true, subtree: true });
    }
    const close = $('newsDClose'), back = $('newsDBack');
    if (close) close.addEventListener('click', shutCard);
    if (back) back.addEventListener('click', () => { trail.pop(); const id = trail.pop(); if (id) showCard(id); });
    // The title's own type can come after the first drawing, and be taller than what stood in for it.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { const wall = app.querySelector('.pw-wall'); if (wall) { delete wall.dataset.fit; fit(); } });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => requestAnimationFrame(fit)).observe(app);
  }

  const onScreen = () => { const p = $('pageNews'); return !!p && !p.hidden; };

  /*
   * Opening and closing, for the whole document and so attached exactly once:
   * a click on anything but the window closes the card, and the keys turn the
   * pages while this is the page you are looking at.
   */
  let wired = false;
  function wire() {
    if (wired) return;
    wired = true;
    document.addEventListener('click', event => {
      if (!data || !onScreen()) return;
      const drawer = drawerEl();
      if (drawer && !drawer.hidden && !event.target.closest('#newsDrawer, [data-card]')) shutCard();
      if (menuOpen && !event.target.closest('.pm-updwrap')) setMenu(false);
    }, true);
    document.addEventListener('keydown', event => {
      if (!data || !onScreen()) return;
      const drawer = drawerEl();
      if (event.key === 'Escape') {
        if (drawer && !drawer.hidden) { shutCard(); return; }
        if (menuOpen) setMenu(false, true);
        return;
      }
      if (menuOpen) return menuKey(event);
      // An arrow the site's menu or the Style panel has used is not a page to turn.
      if (event.defaultPrevented) return;
      const field = document.activeElement && document.activeElement.tagName;
      if (/INPUT|TEXTAREA|SELECT/.test(field || '') || (drawer && !drawer.hidden)) return;
      // Alt+Left is the browser's Back, and Page Up/Down scroll: both stay theirs.
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); go(at + 1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); go(at - 1); }
      if (event.key === 'Home') go(0);
      if (event.key === 'End') go(pages.length - 1);
    });
    if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { if (data && atNews() && location.hash !== address()) follow(); });
  }

  /* ---------------- starting ---------------- */
  /* The Index's records, when they can be read: the page then knows every thing by what the Index says. */
  async function readIndex() {
    try {
      if (typeof RealmIndex === 'undefined' || !await RealmIndex.start()) return null;
      const d = RealmIndex.data();
      return d && d.all ? { all: d.all, slots: d.slots, sheet: d.sheet, statusSheet: d.statusSheet, difficulty: d.difficulty } : null;
    } catch (error) {
      return null;
    }
  }

  async function show(index, bundledArt) {
    data = live = index;
    art = bundledArt || null;
    app = $('newsApp');
    ix = await readIndex();
    build();
    groups = GROUPS.filter(([g]) => inGroup(g).length);
    setUpdates();
    await follow();
    // The update the address names could not be read: the latest is shown instead.
    if (!app.innerHTML) draw(false);
    bind();
  }

  let started = false;
  let startPromise = null;

  function init(bundled) {
    if (started) return Promise.resolve(true);
    if (startPromise) return startPromise;

    wire();

    startPromise = (
      bundled && bundled.index
        ? Promise.resolve().then(() => show(bundled.index, bundled.art))
        : fetch('assets/whats-new/index.json')
          .then(response => response.ok ? response.json() : Promise.reject(new Error('HTTP ' + response.status)))
          .then(index => show(index, null))
    )
      .then(() => {
        started = true;
        return true;
      })
      .catch(error => {
        started = false;
        const box = $('newsApp');
        if (box) box.innerHTML = '';
        throw error;                       // said by the page, with a way to try again (app.js, lateToolFailed)
      })
      .finally(() => {
        if (!started) startPromise = null;
      });

    return startPromise;
  }

  return { init };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = WhatsNew;
