/*
 * The Fame Sweep page.
 *
 * A grid of dungeon portals you click to tick off, and a list of collections
 * you can click to say which one you are going for — the grid then lights up
 * exactly the dungeons that collection still wants, and dims the rest.
 *
 * The point of picking one is that the last dungeon missing from a collection
 * is worth the whole collection. Wine Cellar on its own is 100 fame; as the
 * twelfth of Tunnel Rat it is nearly four thousand.
 *
 * And a dungeon pays again at 10, 20, 40 and 100 runs, so each portal carries
 * its ladder: a click climbs a rung, a right click or a long press steps back.
 *
 * The calculation lives in fame.js; this file is only what you see.
 */
var FamePage = (function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const html = value => String(value).replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const count = value => RealmI18n.number(Math.round(Number(value) || 0));

  /*
   * Put markup in a panel, and let its contents rise into place only when they
   * are genuinely new.
   *
   * Every click re-renders all four panels, so animating on each paint would
   * make the whole page flinch each time a dungeon is ticked. The signature is
   * whatever the caller decides makes this panel a different panel: the list
   * of names for the grid, the numbers themselves for the totals. Same
   * signature, no animation — the markup is simply replaced.
   */
  const painted = new Map();
  function paint(id, markup, signature) {
    const node = $(id);
    const last = painted.get(id);
    // Identical markup is not written at all. Replacing it costs nothing on
    // paper and everything in practice: the portal GIFs start over and the
    // panel blinks, which is the flicker without even the animation.
    if (last && last.signature === signature && last.markup === markup) return;
    node.innerHTML = markup;
    painted.set(id, { markup, signature });
    if (last && last.signature === signature) return;
    node.classList.remove('is-fresh');
    void node.offsetWidth;                  // so the animation restarts
    node.classList.add('is-fresh');
  }
  const alreadyShowing = (id, signature) => {
    const last = painted.get(id);
    return Boolean(last) && last.signature === signature;
  };

  /*
   * Shrink the tiles until the whole grid fits, rather than making someone
   * scroll a list of seventy-six things to find one.
   *
   * Everything about a tile comes off --tile, so this only has to find the
   * largest value that fits and set it. Binary search over eight steps: each
   * one costs a layout, which is why layGrid() asks for it when the grid or
   * its room has changed, not on every tick. If even the smallest will not fit — a short
   * window with every dungeon showing — the page scrolls, which is better
   * than tiles too small to read.
   */
  // The size these were drawn to be looked at. Filling every last pixel of a
  // tall window is not worth a grid of tiles larger than that.
  const TILE_MAX = 104;
  // And the narrowest that still holds "Hunting Grounds" on one line of its name.
  const TILE_MIN = 84;
  function fitGrid() {
    const grid = $('fameGrid');
    // Hidden (another tool is open), the box has no height but its cap still
    // resolves, so every size would seem to fit: wait until it is shown.
    if (!grid.firstElementChild || grid.offsetParent === null) return;
    // On a wide screen the grid is given the height left in its column, and
    // clientHeight is that height whatever is in it. Where it is capped
    // instead — a short window, a narrow one — the cap is the room there is.
    const room = Math.max(grid.clientHeight, parseFloat(getComputedStyle(grid).maxHeight) || 0);
    if (!room) return;

    // Measured with the overflow off, for browsers that do not reserve the
    // scrollbar gutter: a bar that comes and goes narrows the box, and the
    // search would be chasing a layout that moves when it is measured.
    grid.style.overflowY = 'hidden';
    const fits = size => {
      grid.style.setProperty('--tile', size + 'px');
      return grid.scrollHeight <= room + 1;
    };

    let best = TILE_MAX;
    if (!fits(TILE_MAX)) {
      best = TILE_MIN;
      let low = TILE_MIN, high = TILE_MAX;
      for (let step = 0; step < 8; step++) {
        const mid = (low + high) / 2;
        if (fits(mid)) { best = mid; low = mid; } else high = mid;
      }
    }
    grid.style.setProperty('--tile', best + 'px');
    grid.style.overflowY = '';
  }

  /*
   * The room the grid has to fit in: what is left of the window under it.
   * Beside the collections only. In a single column the stylesheet sizes the
   * tiles and the page scrolls through them, never a box inside the page.
   */
  const FOOT = 29;              // the card's own foot and the page's under it
  let laid = '';                // the room and the grid as the last fit left them
  function layGrid() {
    const grid = $('fameGrid');
    if (!grid.firstElementChild || grid.offsetParent === null) return;
    if (!window.matchMedia('(min-width: 1041px)').matches) { laid = ''; grid.style.removeProperty('--tile'); return; }
    // Where the grid stands in the page, not where it is drawn: it is nine
    // pixels low while it rises into place, and would be fitted twice.
    let top = 0;
    for (let node = grid; node; node = node.offsetParent) top += node.offsetTop + (node === grid ? 0 : node.clientTop);
    const room = window.innerHeight - top - FOOT;
    // Every click ends here and hardly any moves a tile, so the search, and
    // the nine layouts it costs, is kept for when something did.
    const stands = () => [room, grid.clientWidth, grid.scrollHeight, grid.childElementCount].join('/');
    if (laid === stands()) return;
    grid.style.maxHeight = Math.max(room, 1) + 'px';
    fitGrid();
    grid.style.maxHeight = '';
    laid = stands();
  }

  /*
   * Whether a collection is worth showing at all.
   *
   * It is if you could finish it with the dungeons currently in view. One
   * seasonal dungeon still outstanding is enough to put a collection out of
   * reach while seasonal content is hidden, however ordinary the other
   * eleven are — and turning the chip back on brings it back. A finished one
   * always stays: there is nothing left to be blocked by.
   */
  const reachable = entry => entry.done || entry.needs.every(kind => state.avail.has(kind));

  // One character's sweep, from before there could be several. Read once, to
  // become the first character, and left where it is.
  const TICKS_KEY = 'rotmg-enchant-calculator/fame/done';
  const BASE_KEY = 'rotmg-enchant-calculator/fame/base';
  const SKIP_KEY = 'rotmg-enchant-calculator/fame/skipped';
  const CHARACTERS_KEY = 'rotmg-enchant-calculator/fame/characters';

  const SORTS = ['fame', 'next', 'hard', 'name'];
  const KINDS = ['standard', 'seasonal', 'other'];

  // Where the portal pictures live. Three of the seventy-six are not drawn on
  // the page they come from, and those tiles carry the name alone.
  const SPRITES = 'GUI Files/Dungeon Icons';
  const esc = value => encodeURIComponent(String(value)).replace(/'/g, '%27');

  const state = {
    data: null,
    done: new Set(),
    runs: new Map(),      // how many of each, where it is more than one
    base: 0,
    search: '',
    sort: 'fame',
    hideDone: false,      // a filter only: it never changes the order
    focus: new Set(),     // the collections being worked towards, if any
    // Dungeons the player has said they are not doing. Not ticked — refusing
    // one earns nothing — just never offered under "do this next" again.
    skipped: new Set(),
    // Which dungeons count. Only the ones in the realm all year, to begin
    // with: the seasonal and event ones cannot be planned for, and eleven of
    // the event ones are in no collection at all.
    avail: new Set(['standard']),
    assets: null,         // the standalone build's inlined pictures, if any
    info: new Map(),      // difficulty and picture format, per dungeon
    /*
     * Every character being swept, one tab each. Fame is earned per
     * character, so each keeps its own ticks, base fame and dungeons set
     * aside; done, runs, base and skipped above are the one on screen. The search,
     * the order and the availability chips are the page's, not a character's.
     */
    characters: [],
    active: null,
    renaming: null        // the tab whose name is being typed, if any
  };

  // The portal is a GIF where the game draws it moving, a PNG otherwise; which
  // is which comes from data/Fame/dungeon-pages.txt rather than being guessed.
  // The client counts Mad God Mayhem under its internal name; the player knows
  // it by the event's own name and portal.  Saved ticks stay keyed by the old one.
  const SHOWN = { 'Oryx Pandemonium Decaract': 'Mad God Mayhem' };
  // Said as the Index says it. The key, the picture's file and the saved ticks keep the client's own capital.
  const SAID = { ...SHOWN, 'Cave of A Thousand Treasures': 'Cave of a Thousand Treasures' };
  const shown = name => SAID[name] || name;

  function spriteFor(name) {
    const kind = SHOWN[name] ? 'png' : (state.info.get(name) || {}).picture || 'png', file = SHOWN[name] || name;
    const key = SPRITES + '/' + file + '.' + kind;
    if (state.assets) return state.assets[key] || null;
    return '../data/' + esc(SPRITES).replace(/%2F/g, '/') + '/' + esc(file) + '.' + kind;
  }

  function difficultyOf(name) {
    const entry = state.info.get(name) || state.info.get(dungeonKey(name));
    return entry && entry.difficulty ? entry.difficulty : null;
  }

  const dungeonKey = name => String(name || '').toLowerCase().replace(/[’]/g, "'")
    .replace(/\s+/g, ' ').trim();

  /* ---------------------------------------------------------------- *
   * The characters                                                    *
   * ---------------------------------------------------------------- */
  const NAME_MAX = 24;
  const names = list => Array.isArray(list) ? list.filter(one => typeof one === 'string') : [];
  const character = (name, from = {}) => ({
    id: typeof from.id === 'string' && from.id ? from.id
      : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: String(from.name || name || '').trim().slice(0, NAME_MAX) || 'Character',
    done: names(from.done),
    // Kept beside the ticks rather than in them: a sweep saved before runs
    // were counted reads as one run each, which is what a tick meant.
    runs: Object.fromEntries(Object.entries(from.runs && typeof from.runs === 'object' ? from.runs : {})
      .filter(([, n]) => Number.isInteger(n) && n > 1)),
    base: Number(from.base) || 0,
    skipped: names(from.skipped),
    // The collections being gone for, per character: two characters rarely
    // chase the same.
    focus: names(from.focus)
  });

  // "Character 3", the lowest number nobody is using.
  function freshName() {
    const taken = new Set(state.characters.map(one => one.name));
    let n = 1;
    while (taken.has('Character ' + n)) n++;
    return 'Character ' + n;
  }

  const activeCharacter = () =>
    state.characters.find(one => one.id === state.active) || state.characters[0] || null;

  // What is on screen, written back into the character it belongs to.
  function bank() {
    if (!state.characters.length) {
      const first = character('Character 1');
      state.characters.push(first);
      state.active = first.id;
    }
    const here = activeCharacter();
    state.active = here.id;
    here.done = [...state.done];
    here.runs = Object.fromEntries([...state.runs].filter(([name]) => state.done.has(name)));
    here.base = state.base;
    here.skipped = [...state.skipped];
    here.focus = [...state.focus];
  }

  // And the other way: a character's sweep put on screen.
  function wear(one) {
    state.active = one.id;
    state.done = new Set(one.done);
    state.runs = new Map(Object.entries(one.runs));
    state.base = Number(one.base) || 0;
    state.skipped = new Set(one.skipped);
    state.focus = new Set(one.focus);
    const field = $('fameBase');
    if (field) field.value = state.base || '';
    takeFame();
  }

  /*
   * The fame a character holds is one figure, shared with the Characters page
   * (roster.js): what it says there is what its sweep starts from. Only typing
   * it here writes it back, or a sweep last seen a week ago would undo it.
   */
  function takeFame() {
    if (typeof Roster === 'undefined') return false;
    const one = Roster.store().linkedTo('fame', state.active);
    if (!one || !one.fame || one.fame === state.base) return false;
    state.base = one.fame;
    const field = $('fameBase');
    if (field) field.value = state.base;
    return true;
  }

  /** @param {boolean} [typed] the base fame has just been written in this page's own field */
  function save(typed) {
    if (!typed) takeFame();
    bank();
    try {
      localStorage.setItem(CHARACTERS_KEY, JSON.stringify({
        active: state.active,
        characters: state.characters.map(one => ({
          id: one.id, name: one.name, done: one.done, runs: one.runs, base: one.base, skipped: one.skipped, focus: one.focus
        })),
        // The page's own choices, whoever is on it.
        view: { sort: state.sort, hideDone: state.hideDone, avail: [...state.avail] }
      }));
    } catch (error) { /* private mode; the page works, it just forgets */ }
    if (typeof Roster !== 'undefined') {
      const roster = Roster.store();
      const one = roster.linkedTo('fame', state.active);
      if (one && one.fame !== state.base) roster.update(one.id, { fame: state.base });
    }
  }

  // The single sweep kept before characters existed, as the first of them.
  function legacy() {
    const first = character('Character 1');
    try {
      const ticks = JSON.parse(localStorage.getItem(TICKS_KEY) || '[]');
      const skipped = JSON.parse(localStorage.getItem(SKIP_KEY) || '[]');
      return character('Character 1', {
        id: first.id,
        done: ticks,
        skipped,
        base: Number(localStorage.getItem(BASE_KEY)) || 0
      });
    } catch (error) { return first; }
  }

  function load() {
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(CHARACTERS_KEY) || 'null'); } catch (error) { kept = null; }
    const list = kept && Array.isArray(kept.characters)
      ? kept.characters.filter(one => one && typeof one === 'object').map(one => character('', one))
      : [];
    if (!list.length) list.push(legacy());
    state.characters = list;
    wear(list.find(one => one.id === (kept && kept.active)) || list[0]);
    const view = kept && kept.view || {};
    if (SORTS.includes(view.sort)) state.sort = view.sort;
    state.hideDone = view.hideDone === true;
    const avail = names(view.avail).filter(kind => KINDS.includes(kind));
    if (avail.length) state.avail = new Set(avail);
  }

  // The controls, put where the kept choices say.
  function showChoices() {
    $('fameSort').value = state.sort;
    $('fameHideDone').classList.toggle('on', state.hideDone);
    $('fameHideDone').setAttribute('aria-pressed', String(state.hideDone));
    for (const button of document.querySelectorAll('#pageFame [data-avail]')) {
      button.classList.toggle('on', state.avail.has(button.dataset.avail));
      button.setAttribute('aria-pressed', String(state.avail.has(button.dataset.avail)));
    }
  }

  // How many runs of a dungeon, and all of them the way the engine counts.
  const runsOf = name => state.done.has(name) ? state.runs.get(name) || 1 : 0;
  const tally = () => new Map([...state.done].map(name => [name, runsOf(name)]));

  /* ---------------------------------------------------------------- *
   * The running total, along the top                                  *
   * ---------------------------------------------------------------- */
  /*
   * One line, read the way a sum is read, that stays on screen while the page
   * scrolls: every click on this page is asking what it did to this number.
   *
   * It ends on what the collections you picked would bring, not on what
   * sweeping all seventy-seven would: nobody plans to do everything, and a
   * total that assumes it is a number you cannot act on. With nothing picked
   * it falls back to every collection you can currently see.
   */
  // The sum last shown, to tell what a click added to it.
  let shownSum = null;
  function renderTotals(view) {
    const chosen = view.collections.filter(entry => state.focus.has(entry.id) && !entry.done);
    const aiming = chosen.length
      ? chosen
      : view.collections.filter(entry => !entry.done && reachable(entry));

    // What finishing them costs and pays: every dungeon they still want, and
    // whatever else those same runs finish on the way.
    const wanted = new Set(aiming.flatMap(entry => entry.missing));
    const gain = EnchantFame.gainFrom(state.data, tally(), state.base, wanted);
    const extra = gain.finishes.filter(entry => !aiming.some(one => one.id === entry.id));

    // Only a click on a dungeon is news. Another character, or another base
    // fame typed, moves every figure and says nothing about a run.
    const key = state.active + '/' + view.base;
    const by = shownSum && shownSum.key === key ? view.total - shownSum.total : 0;
    shownSum = { key, total: view.total };
    const moved = by
      ? `<em class="fame-moved${by < 0 ? ' is-less' : ''}">${by > 0 ? '+' : '−'}${count(Math.abs(by))}</em>` : '';

    const part = (label, value, detail) =>
      `<span class="fame-part"><small>${label}</small><b>${value}</b>${detail ? `<i>${detail}</i>` : ''}</span>`;
    const sign = mark => `<span class="fame-sign" aria-hidden="true">${mark}</span>`;

    paint('fameTotals',
      sign('+') + part('Maxed 8/8', count(view.maxedFame), `${count(view.maxed.flat)} + ${view.maxed.percent}%`)
      + sign('+') + part('Dungeons', count(view.earnedFame),
        view.earnedPercent ? `${count(view.earnedFlat)} + ${view.earnedPercent}%` : ''), '');

    const label = chosen.length === 1 ? html(chosen[0].name)
      : chosen.length ? `The ${chosen.length} you picked`
      : 'Every collection left';
    paint('fameNow',
      sign('=') + `<span class="fame-part is-now"><small>Fame now${moved}</small><b>${count(view.total)}</b></span>`
      + (wanted.size
        ? `<span class="fame-sign is-arrow" aria-hidden="true">→</span>`
          + `<span class="fame-part is-goal"><small>${label}</small><b>${count(view.total + gain.fame)}</b></span>`
          + `<span class="fame-way"><b>${wanted.size} dungeon${wanted.size === 1 ? '' : 's'} to go</b>${
            extra.length ? `<span title="${html(extra.map(entry => entry.name).join(', '))}">finishes ${extra.length} more</span>` : ''}</span>`
        : `<span class="fame-way"><b>${view.collections.some(entry => entry.done)
          ? 'Every collection in reach is finished' : 'No collection in reach'}</b></span>`), '');
  }

  /* ---------------------------------------------------------------- *
   * The collections, one of which you can be going for                *
   * ---------------------------------------------------------------- */
  const collectionTitle = entry => `${entry.name}: ${entry.have} of ${entry.wanted.length} done, worth ${
    count(entry.absolute)} plus ${entry.relative}% of your base fame${
    entry.done ? '' : '\nMissing: ' + entry.missing.map(shown).join(', ')}`;

  /*
   * What a row says besides its name, written on the row that is there: how
   * far along it is, the portals still missing, cheapest first, and what each
   * of those runs is worth - the whole gain of finishing it, the other
   * collections it finishes on the way included, over the runs it takes.
   */
  const stripShown = new WeakMap();
  function dressCollection(row, entry) {
    const on = state.focus.has(entry.id);
    row.classList.toggle('is-done', entry.done);
    row.classList.toggle('is-focus', on);
    row.setAttribute('aria-pressed', String(on));
    row.style.setProperty('--fill', Math.round(entry.have / entry.wanted.length * 100) + '%');
    row.title = collectionTitle(entry);
    row.querySelector('.fame-coll-left').textContent = entry.done ? '✓' : entry.missing.length;
    const each = entry.done ? 0
      : EnchantFame.gainFrom(state.data, tally(), state.base, entry.missing).fame / entry.missing.length;
    row.querySelector('.fame-coll-each').textContent = entry.done ? `${count(entry.value)} earned` : `${count(each)} a run`;
    const strip = row.querySelector('.fame-coll-strip');
    const key = entry.missing.join('|');
    if (stripShown.get(strip) === key) return;
    stripShown.set(strip, key);
    const price = name => EnchantFame.firstCompletion(state.data.byName.get(name));
    strip.innerHTML = [...entry.missing].sort((a, b) => price(a) - price(b)).map(name => tile(name, 'fame-coll-art')).join('');
  }

  function renderCollections(view) {
    const rows = view.collections.filter(reachable);

    /*
     * This list holds still. Nothing you do on this page rebuilds it.
     *
     * It is keyed on which collections are in it, not on the order they are
     * in, so ticking a dungeon — which changes how many each one is missing,
     * and would otherwise re-sort the whole column under the cursor — only
     * moves the numbers and the bars on the rows already there. The order is
     * decided once, when the list is built: on the first paint, and again
     * only when the set changes, which is the seasonal or event chips.
     *
     * A collection finished mid-session therefore stays where it is rather
     * than dropping to the bottom. It greys out and takes a tick, which says
     * the same thing without moving anything you were about to click.
     */
    const signature = rows.map(entry => entry.id).sort().join('|');
    const list = $('fameCollections');
    if (rows.length && alreadyShowing('fameCollections', signature)) {
      const byId = new Map(rows.map(entry => [entry.id, entry]));
      for (const row of list.children) {
        const entry = byId.get(row.dataset.collection);
        if (entry) dressCollection(row, entry);
      }
      return;
    }

    if (!rows.length) {
      // Every collection wants something that is not showing. Saying so beats
      // an empty panel under an invitation to click one of them.
      paint('fameCollections',
        '<p class="note">No collection can be finished with only these dungeons showing.</p>',
        signature);
      return;
    }

    // Sorted only here, where the list is actually being built: what is
    // nearly finished first, what is finished last.
    rows.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return a.missing.length - b.missing.length || b.value - a.value;
    });

    // The progress is the row itself, filled from the left, so thirteen
    // collections fit in the space four used to take.
    paint('fameCollections', rows.map((entry, index) => `
      <button type="button" class="fame-coll" data-collection="${html(entry.id)}" style="--i:${index}">
        <span class="fame-coll-name">${html(entry.name)}</span>
        <span class="fame-coll-strip" aria-hidden="true"></span>
        <span class="fame-coll-worth">${count(entry.absolute)}<small>+${entry.relative}%</small></span>
        <span class="fame-coll-each"></span>
        <span class="fame-coll-left"></span>
      </button>`).join(''), signature);
    [...list.children].forEach((row, index) => dressCollection(row, rows[index]));
  }

  function renderNext(view) {
    /*
     * No goal, no advice.
     *
     * This panel answers "of the collections I picked, which run gets me the
     * furthest", and with nothing picked there is no question to answer. The
     * card goes away rather than standing there full of suggestions about a
     * goal the player has not set.
     */
    const card = $('fameNextCard');
    const best = EnchantFame.nextBest(state.data, tally(), state.base, 4,
      state.avail, state.skipped, state.focus);
    card.hidden = !state.focus.size;
    if (card.hidden) return;

    /*
     * The ones set aside. A dungeon nobody intends to run is worse than
     * useless at the top of a list of what to run next, so it can be taken
     * off — and put back, because the reason was probably "not tonight".
     */
    const aside = state.skipped.size
      ? `<button type="button" class="fame-next-restore" data-restore="all">${
        state.skipped.size} set aside — put ${state.skipped.size === 1 ? 'it' : 'them'} back</button>`
      : '';

    if (!best.length) {
      paint('fameNext', `<p class="note">${state.skipped.size
        ? 'Nothing left in these that you have not set aside.'
        : 'Everything these collections want is ticked.'}</p>${aside}`,
      'none' + state.skipped.size);
      return;
    }
    /*
     * The fame shown is the dungeon's own first completion — the Scout bonus,
     * the one number the game pays you on the way out. What earns a dungeon
     * its place in this list is said in words underneath instead, because it
     * is a claim on collections not finished yet rather than fame in hand.
     */
    // The first of them and how many more; the hover names them all.
    const said = list => html(list[0].name) + (list.length > 1 ? ` +${list.length - 1} more` : '');
    const all = list => html(list.map(entry => entry.name).join(', '));

    // Advice that has changed is worth a second look, so this one plays
    // whenever the four names are not the four that were there before.
    // A row is two controls, not one: the dungeon itself, and the small refusal
    // beside it. Nested buttons are not allowed, hence the wrapper.
    paint('fameNext', best.map((entry, index) => {
      const last = entry.unlocks.length > 0;
      const why = last ? `finishes ${said(entry.unlocks)}` : said(entry.towards);
      const full = last ? `finishes ${all(entry.unlocks)}` : `counts for ${all(entry.towards)}`;
      return `
      <div class="fame-next-row" style="--i:${index}">
        <button type="button" class="fame-next-pick" data-tick="${html(entry.name)}" title="${html(shown(entry.name))}: ${full}">
          ${tile(entry.name, 'fame-next-icon')}
          <span class="fame-next-said"><span class="fame-next-name">${html(shown(entry.name))}</span>
          <span class="fame-next-why${last ? ' is-last' : ''}">${why}</span></span>
          <span class="fame-next-gain">${count(entry.first)}<small>fame</small></span>
        </button>
        <button type="button" class="fame-next-skip" data-skip="${html(entry.name)}"
          title="Not this one — take it off the list" aria-label="Take ${html(shown(entry.name))} off the list">✕</button>
      </div>`;
    }).join('') + aside,
      // Sorted, not in the order shown: ticking a dungeon somewhere else in
      // the realm shuffles what these four are worth relative to each other,
      // and the same four in a different order is not new advice. The list
      // plays when one of them leaves it and another takes its place.
      best.map(entry => entry.name).sort().join('|') + '#' + state.skipped.size);
  }

  /* ---------------------------------------------------------------- *
   * The grid                                                          *
   * ---------------------------------------------------------------- */
  // Three of the seventy-six are not drawn on the page the pictures come from.
  // On failure the image is swapped for a transparent pixel so the tile keeps
  // its shape and shows a plain block rather than the browser's broken glyph.
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  function tile(name, className) {
    const src = spriteFor(name);
    if (!src) return `<span class="${className} no-art"></span>`;
    return `<img class="${className}" src="${src}" alt="" loading="lazy"`
      + ` onerror="this.classList.add('no-art');this.src='${BLANK}'">`;
  }

  /*
   * The order of the tiles, decided when it is asked for and then held: by
   * next reward a click changes the very figure it is ordered by, and the
   * tile just clicked should not leave from under the cursor. Asking for the
   * order again, or going to another character, sorts afresh.
   */
  let held = { key: '', order: new Map() };
  function gridOrder() {
    const key = state.sort + '/' + state.active;
    if (held.key === key) return held.order;
    const first = EnchantFame.firstCompletion;
    const next = dungeon => EnchantFame.nextRung(dungeon, runsOf(dungeon.name)) || { at: 0, fame: 0 };
    const by = {
      name: () => 0,
      // RealmEye's 1-to-10 rating. Easiest first, because that is the order
      // you would actually do them in.
      hard: (a, b) => (difficultyOf(a.name) || 99) - (difficultyOf(b.name) || 99),
      // The best rung in reach, and of two that pay the same the fewer runs.
      next: (a, b) => next(b).fame - next(a).fame
        || (next(a).at - runsOf(a.name)) - (next(b).at - runsOf(b.name)),
      // The game's own ranking of how hard a dungeon is, near enough.
      fame: (a, b) => first(b) - first(a)
    }[state.sort];
    held = { key, order: new Map([...state.data.dungeons]
      .sort((a, b) => by(a, b) || a.name.localeCompare(b.name)).map((dungeon, index) => [dungeon.name, index])) };
    return held.order;
  }

  function renderGrid(view) {
    const term = state.search.trim().toLowerCase();
    // Several collections can be the goal at once; the grid lights up
    // everything any of them still wants. One already finished wants nothing,
    // and lights nothing: the page would go dark at the moment it succeeds.
    const chosen = view.collections.filter(entry => state.focus.has(entry.id) && !entry.done);
    const wanted = chosen.length ? new Set(chosen.flatMap(entry => entry.missing)) : null;

    const rows = state.data.dungeons
      .filter(dungeon => state.avail.has(dungeon.availability))
      .filter(dungeon => !term || dungeon.name.toLowerCase().includes(term)
        || shown(dungeon.name).toLowerCase().includes(term))
      .filter(dungeon => !state.hideDone || !state.done.has(dungeon.name));
    const order = gridOrder();
    rows.sort((a, b) => order.get(a.name) - order.get(b.name));

    $('fameTickedCount').textContent = chosen.length
      ? `${wanted.size} to go for ${chosen.length === 1 ? chosen[0].name : chosen.length + ' collections'}`
      : `${state.done.size} of ${state.data.dungeons.length} ticked`;

    /*
     * Picking a collection does not rebuild the grid.
     *
     * The same dungeons in the same order means only the highlight moved, and
     * rewriting sixty-three tiles to move a highlight throws away the elements
     * the browser was about to transition — the glow cannot fade in on
     * something that did not exist a moment ago. So the classes are moved on
     * the tiles that are already there, and the grid is only rebuilt when its
     * contents genuinely change: a search, a sort, a different availability.
     */
    const signature = rows.map(dungeon => dungeon.name).join('|');
    const grid = $('fameGrid');
    if (!rows.length || !alreadyShowing('fameGrid', signature)) {
      paint('fameGrid', rows.length ? rows.map((dungeon, index) => `
        <div class="fame-cell" style="--i:${index}">
          <button type="button" class="fame-tile" data-dungeon="${html(dungeon.name)}">
            <span class="fame-ladder">${dungeon.ladder.map(() => '<i></i>').join('')}</span>
            ${tile(dungeon.name, 'fame-tile-art')}
            <span class="fame-tile-name${shown(dungeon.name).length > 26 ? ' is-tight' : ''}">${html(shown(dungeon.name))}</span>
            <span class="fame-tile-worth"></span>
            <span class="fame-tile-check"></span>
          </button>
          <button type="button" class="fame-less" data-less="${html(dungeon.name)}" tabindex="-1" title="One rung back"
            aria-label="${html(shown(dungeon.name))}: one rung back">−</button>
        </div>`).join('') : '<p class="note">No dungeon matches that.</p>', signature);
    }
    if (rows.length) [...grid.children].forEach((cell, index) => dressTile(cell.firstElementChild, rows[index], wanted));
  }

  /*
   * What a tile says besides its portal and its name: the rungs climbed, the
   * runs behind them, and the figure the grid is ordered by - what the next
   * rung pays, or how hard the dungeon is out of ten.
   */
  function dressTile(cell, dungeon, wanted) {
    const runs = runsOf(dungeon.name);
    const needed = wanted ? wanted.has(dungeon.name) : false;
    const hard = difficultyOf(dungeon.name);
    const next = EnchantFame.nextRung(dungeon, runs);
    const name = shown(dungeon.name);
    cell.classList.toggle('is-done', runs > 0);
    cell.classList.toggle('is-wanted', needed);
    cell.classList.toggle('is-dim', Boolean(wanted) && !needed && !runs);
    cell.setAttribute('aria-label', `${name}, ${runs} run${runs === 1 ? '' : 's'}${
      next ? `, ${count(next.fame)} fame at ${next.at}` : ''}`);
    // The last rung is paid again every hundred runs: how many times, said on its line.
    const top = dungeon.ladder[dungeon.ladder.length - 1].at;
    const paid = EnchantFame.rungs(dungeon).filter(at => at >= top && at <= runs).length;
    cell.title = `${name}${hard ? `, difficulty ${hard} of 10` : ''}\n${dungeon.ladder.map(step =>
      `${runs >= step.at ? '✓' : '–'} ${step.at} run${step.at === 1 ? '' : 's'}: ${count(step.fame)} fame${step.at === top && paid > 1 ? ' ×' + paid : ''}`).join('\n')}`;
    [...cell.querySelector('.fame-ladder').children].forEach((pip, index) => {
      pip.className = runs >= dungeon.ladder[index].at ? 'is-on'
        : next && next.at === dungeon.ladder[index].at && runs ? 'is-next' : '';
    });
    cell.querySelector('.fame-tile-check').textContent = runs > 1 ? '✓' + runs : runs ? '✓' : '';
    const worth = cell.querySelector('.fame-tile-worth');
    worth.classList.toggle('is-hard', state.sort === 'hard');
    worth.innerHTML = state.sort === 'hard' ? hard ? `${hard}<small>/10</small>` : '?'
      : !next ? 'max' : runs ? `<small>${next.at}×</small> +${count(next.fame)}` : count(next.fame);
  }

  /* ---------------------------------------------------------------- *
   * The tab strip, one character each                                 *
   * ---------------------------------------------------------------- */
  /*
   * The Enchant Calculator's tabs, worn by characters.
   *
   * A tab being renamed is an input rather than a button - an input inside
   * a button is not allowed - and the strip is not rebuilt under it while
   * the name is being typed.
   */
  // The tab a switch is heading for, lit before its sweep has arrived.
  let heading = null;

  function tabMarkup(one, showing, many) {
    const on = one.id === showing;
    if (one.id === state.renaming) {
      return `<span class="tab fame-tab is-renaming${on ? ' active' : ''}" role="presentation">`
        + `<input class="fame-tab-name" data-rename="${html(one.id)}" value="${html(one.name)}"`
        + ` maxlength="${NAME_MAX}" aria-label="Character name" autocomplete="off" spellcheck="false"></span>`;
    }
    return `<button type="button" class="tab fame-tab${on ? ' active' : ''}" role="tab"`
      + ` aria-selected="${on}" data-character="${html(one.id)}"`
      + ` title="${html(one.name)} - double-click to rename">`
      + (typeof Roster !== 'undefined' ? Roster.tabLook('fame', one.id) : '')
      + `<span class="tab-label">${html(one.name)}</span>`
      + (many ? `<span class="tab-close" data-close="${html(one.id)}" role="button"`
        + ` aria-label="Close ${html(one.name)}">×</span>` : '')
      + '</button>';
  }

  /* Which of the shared characters (roster.js) this sweep belongs to. */
  let lastTabs = '';
  let picker = null;
  function rosterPicker() {
    if (typeof Roster === 'undefined' || typeof document === 'undefined') return null;
    if (!picker) {
      // A tab wears its character's look: it is drawn again when a character changes.
      Roster.store().subscribe(() => { if (document.getElementById('pageFame') && !document.getElementById('pageFame').hidden) (takeFame() ? render : renderTabs)(); });
      picker = Roster.picker(document, 'fame', {
        current: () => state.active,
        go: id => {
          if (!state.characters.some(one => one.id === id)) return false;
          switchCharacter(id);
          return true;
        },
        make: true
      });
    }
    return picker;
  }

  // A sweep made for a character from the shared list, under its name and with the fame it holds.
  function sweepFor(one) {
    commitRename();
    save();
    const made = character(one.name, { base: one.fame });
    state.characters.push(made);
    wear(made);
    save();
    render();
    return made.id;
  }

  /* A character opened from the Characters page: its own sweep, or a new one for it. */
  function openWanted() {
    if (typeof Roster === 'undefined') return false;
    return Roster.openWanted('fame', {
      exists: id => state.characters.some(one => one.id === id),
      go: id => switchCharacter(id),
      make: one => sweepFor(one)
    });
  }

  function renderTabs() {
    const bar = $('fameTabs');
    if (!bar) return;
    if (state.renaming && bar.querySelector('.fame-tab-name')) return;
    const showing = heading || state.active;
    const many = state.characters.length > 1;
    const markup = state.characters.map(one => tabMarkup(one, showing, many)).join('')
      + '<button type="button" class="tab-add" data-add title="Sweep another character"'
      + ' aria-label="New character">New</button>';
    const pick = rosterPicker();
    if (lastTabs === markup && (!pick || bar.contains(pick.element))) return;
    lastTabs = markup;
    bar.innerHTML = markup;
    if (pick) { pick.refresh(); bar.append(pick.element); }
    const field = bar.querySelector('.fame-tab-name');
    if (field) { field.focus(); field.select(); }
  }

  /*
   * Changing character replaces every tick on the page at once, so it moves
   * the way the calculator's tabs do: the page steps aside in the direction
   * of travel and the other character arrives from the far side. The swap
   * waits until the old one has gone - two sweeps on screen at once reads as
   * a glitch, not a transition.
   */
  const SWAP_MS = 190;
  let swapTimer = 0;
  function switchCharacter(id) {
    const target = state.characters.find(one => one.id === id);
    commitRename();
    if (!target || id === (heading || state.active)) return;
    save();
    const layout = $('pageFame') && $('pageFame').querySelector('.layout');
    const from = state.characters.findIndex(one => one.id === state.active);
    const to = state.characters.indexOf(target);
    // The tab lights up at once; the sweep it stands for follows.
    heading = id;
    renderTabs();
    clearTimeout(swapTimer);
    const arrive = () => {
      heading = null;
      // Closed while the swap was on its way: there is nobody to arrive at,
      // and wearing a character that is gone would bank its sweep over the
      // first one's.
      if (!state.characters.includes(target)) { render(); return; }
      wear(target);
      save();
      render();
    };
    if (!layout) { arrive(); return; }
    layout.style.setProperty('--dir', to > from ? '1' : '-1');
    layout.classList.remove('tab-entering');
    layout.classList.add('tab-leaving');
    swapTimer = setTimeout(() => {
      arrive();
      layout.classList.remove('tab-leaving');
      layout.classList.add('tab-entering');
      swapTimer = setTimeout(() => layout.classList.remove('tab-entering'), 30);
    }, SWAP_MS);
  }

  // A new character starts empty and is named straight away.
  function addCharacter() {
    commitRename();
    save();
    const one = character(freshName());
    state.characters.push(one);
    wear(one);
    state.renaming = one.id;
    save();
    render();
  }

  /*
   * Only the tab being named is swapped back into a button. Rebuilding the
   * strip here would replace the tab someone is pressing on: the name is
   * committed when the field loses focus, which is between the press and the
   * release of a click on another tab, and the click would land on nothing.
   */
  function rename(id, value) {
    const one = state.characters.find(each => each.id === id);
    if (state.renaming !== id) return;
    state.renaming = null;
    const name = String(value || '').trim().slice(0, NAME_MAX);
    if (one && name) one.name = name;
    save();
    const bar = $('fameTabs');
    const field = bar && bar.querySelector('.fame-tab-name');
    if (!one || !field) { renderTabs(); return; }
    const typing = document.activeElement === field;
    field.parentElement.outerHTML = tabMarkup(one, heading || state.active, state.characters.length > 1);
    // Named from the keyboard, the keyboard stays on the tab.
    if (typing) {
      const tab = bar.querySelector(`[data-character="${CSS.escape(id)}"]`);
      if (tab) tab.focus();
    }
  }

  // A name half typed is kept before anything else happens to the strip.
  function commitRename() {
    const field = $('fameTabs') && $('fameTabs').querySelector('.fame-tab-name');
    if (field) rename(field.dataset.rename, field.value);
  }

  function startRename(id) {
    if (!state.characters.some(one => one.id === id)) return;
    state.renaming = id;
    renderTabs();
  }

  /*
   * Closing a character throws away its ticks, which a stray click should not
   * be able to do for good. So it goes at once, and the note under the strip
   * offers it back for a few seconds.
   */
  let undoTimer = 0;
  function closeCharacter(id) {
    const index = state.characters.findIndex(one => one.id === id);
    if (index < 0 || state.characters.length < 2) return;
    commitRename();
    save();
    const [gone] = state.characters.splice(index, 1);
    if (gone.id === state.active) wear(state.characters[Math.min(index, state.characters.length - 1)]);
    if (state.renaming === gone.id) state.renaming = null;
    save();
    render();
    offerUndo(`Closed ${gone.name}.`, () => {
      state.characters.splice(Math.min(index, state.characters.length), 0, gone);
      wear(gone);
    });
  }

  // Clearing loses as much as closing does, so it is offered back the same
  // way - to the character it was taken from, whoever is on screen by then.
  function clearTicks() {
    const cleared = state.done.size;
    if (!cleared && !state.skipped.size) return;
    save();
    const one = activeCharacter();
    const before = { done: one.done, runs: one.runs, skipped: one.skipped };
    state.done = new Set();
    state.runs = new Map();
    // The dungeons set aside go too. Leaving them would be state the page
    // no longer shows anywhere, quietly shortening the suggestions.
    state.skipped = new Set();
    held.key = '';
    save();
    render();
    const many = cleared || before.skipped.length;
    offerUndo(`${cleared ? 'Cleared' : 'Put back'} ${many} dungeon${many === 1 ? '' : 's'}.`, () => {
      // Beside what has been run since, which taking a clear back must not lose.
      Object.assign(one, {
        done: [...new Set([...before.done, ...one.done])],
        runs: { ...one.runs, ...before.runs },
        skipped: [...new Set([...before.skipped, ...one.skipped])]
      });
      if (one.id === state.active) wear(one);
      held.key = '';
    });
  }

  function offerUndo(said, undo) {
    const note = $('fameTabNote');
    if (!note) return;
    clearTimeout(undoTimer);
    note.innerHTML = html(said)
      + ' <button type="button" class="link-button fame-undo" data-undo>Undo</button>';
    note.hidden = false;
    note.onclick = event => {
      if (!event.target.closest('[data-undo]')) return;
      hideNote();
      save();
      undo();
      save();
      render();
    };
    undoTimer = setTimeout(hideNote, 8000);
  }

  function hideNote() {
    clearTimeout(undoTimer);
    const note = $('fameTabNote');
    if (!note) return;
    note.hidden = true;
    note.replaceChildren();
    note.onclick = null;
  }

  function render() {
    if (!state.data) return;
    takeFame();
    renderTabs();
    const view = EnchantFame.summarise(state.data, tally(), state.base);
    // A collection you could no longer finish should not still be a goal.
    const open = new Set(view.collections.filter(reachable).map(entry => entry.id));
    for (const id of state.focus) if (!open.has(id)) state.focus.delete(id);
    renderTotals(view);
    renderCollections(view);
    renderNext(view);
    renderGrid(view);
    layGrid();
  }

  // One rung up the ladder of a dungeon, or one back down it.
  function climb(name, up) {
    const dungeon = state.data.byName.get(name);
    if (!dungeon) return;
    const runs = runsOf(name);
    const next = EnchantFame.nextRung(dungeon, runs);
    const to = up ? next ? next.at : runs : EnchantFame.rungBelow(dungeon, runs);
    if (to) state.done.add(name); else state.done.delete(name);
    if (to > 1) state.runs.set(name, to); else state.runs.delete(name);
    save();
    render();
  }

  /*
   * Taking a rung back, however the hand asks for it: the − on the tile, a
   * right click, a finger held down, or Backspace. A held finger also sends
   * a menu or a click of its own on the way up, which is swallowed.
   */
  function watchGrid(grid) {
    let press = 0, spent = false;
    const back = name => { spent = true; climb(name, false); };
    grid.addEventListener('pointerdown', event => {
      spent = false;
      clearTimeout(press);
      const cell = event.target.closest('.fame-tile');
      if (cell && event.pointerType !== 'mouse') press = setTimeout(() => back(cell.dataset.dungeon), 450);
    });
    for (const over of ['pointerup', 'pointercancel', 'pointerleave']) grid.addEventListener(over, () => clearTimeout(press));
    grid.addEventListener('contextmenu', event => {
      const cell = event.target.closest('.fame-cell');
      if (!cell) return;
      event.preventDefault();
      clearTimeout(press);
      if (!spent) back(cell.firstElementChild.dataset.dungeon);
    });
    grid.addEventListener('click', event => {
      const less = event.target.closest('[data-less]');
      const cell = event.target.closest('[data-dungeon]');
      if (less) climb(less.dataset.less, false);
      else if (cell && !(spent && event.detail)) climb(cell.dataset.dungeon, true);
      spent = false;
    });
    grid.addEventListener('keydown', event => {
      const cell = event.target.closest('[data-dungeon]');
      if (!cell || !['Backspace', 'Delete', '-'].includes(event.key)) return;
      event.preventDefault();
      climb(cell.dataset.dungeon, false);
    });
  }

  function init(text, assets, dungeonInfo, overrides) {
    state.data = EnchantFame.parse(text, overrides);
    state.assets = assets || null;
    for (const raw of String(dungeonInfo || '').replace(/\r/g, '').split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('##')) continue;
      const [name, difficulty, picture] = line.split('|');
      const entry = { difficulty: Number(difficulty) || 0, picture: picture || 'png' };
      state.info.set(name, entry);
      state.info.set(dungeonKey(name), entry);
    }
    load();
    $('fameBase').value = state.base || '';
    const next = document.createElement('option');
    next.value = 'next';
    next.textContent = 'By next reward';
    $('fameSort').options[0].after(next);
    $('fameLegend').innerHTML = '<span class="fame-ladder">'
      + state.data.dungeons[0].ladder.map(step => `<i class="is-on"></i>${step.at}`).join(' ') + '</span> runs, each rung adds up';
    $('fameLegend').title = 'The game lists every rung as a bonus of its own, so ten runs pay the first rung and the second.'
      + '\nThe last one pays again every 100 runs, 20 times at most.'
      + '\nClick a portal to climb, right-click or hold to step back.';
    showChoices();

    const bar = $('fameTabs');
    bar.setAttribute('aria-label', 'Characters');
    bar.addEventListener('click', event => {
      if (event.target.closest('.fame-tab-name')) return;
      const shut = event.target.closest('[data-close]');
      if (shut) { closeCharacter(shut.dataset.close); return; }
      if (event.target.closest('[data-add]')) { addCharacter(); return; }
      const tab = event.target.closest('[data-character]');
      if (tab) switchCharacter(tab.dataset.character);
    });
    bar.addEventListener('dblclick', event => {
      if (event.target.closest('[data-close]')) return;
      const tab = event.target.closest('[data-character]');
      if (tab) startRename(tab.dataset.character);
    });
    bar.addEventListener('keydown', event => {
      const field = event.target.closest('.fame-tab-name');
      if (field) {
        if (event.key === 'Enter') { event.preventDefault(); rename(field.dataset.rename, field.value); }
        // An empty name keeps the old one, which is what Escape wants.
        if (event.key === 'Escape') { event.preventDefault(); rename(field.dataset.rename, ''); }
        return;
      }
      // F2 names the focused tab, the way a file is renamed.
      const tab = event.target.closest('[data-character]');
      if (tab && event.key === 'F2') { event.preventDefault(); startRename(tab.dataset.character); }
    });
    bar.addEventListener('focusout', event => {
      const field = event.target.closest && event.target.closest('.fame-tab-name');
      if (field) rename(field.dataset.rename, field.value);
    });

    $('fameBase').addEventListener('input', event => {
      state.base = Number(event.target.value) || 0;
      save(true);
      render();
    });
    $('fameSearch').addEventListener('input', event => {
      state.search = event.target.value;
      render();
    });
    watchGrid($('fameGrid'));
    $('fameNext').addEventListener('click', event => {
      if (event.target.closest('[data-restore]')) {
        state.skipped.clear();
        save();
        render();
        return;
      }
      const refused = event.target.closest('[data-skip]');
      if (refused) {
        state.skipped.add(refused.dataset.skip);
        save();
        render();
        return;
      }
      const row = event.target.closest('[data-tick]');
      if (row) climb(row.dataset.tick, true);
    });
    $('fameCollections').addEventListener('click', event => {
      const row = event.target.closest('[data-collection]');
      if (!row) return;
      // Clicking one you are already going for drops it.
      const id = row.dataset.collection;
      if (state.focus.has(id)) state.focus.delete(id); else state.focus.add(id);
      save();
      render();
    });
    $('fameSort').addEventListener('change', event => {
      state.sort = event.target.value;
      held.key = '';
      save();
      render();
    });
    $('fameHideDone').addEventListener('click', event => {
      state.hideDone = !state.hideDone;
      showChoices();
      save();
      render();
    });
    document.querySelector('#pageFame .fame-avail').addEventListener('click', event => {
      const button = event.target.closest('[data-avail]');
      if (!button) return;
      const kind = button.dataset.avail;
      // Never all off: an empty grid is a broken page, not a filter.
      if (state.avail.has(kind) && state.avail.size > 1) state.avail.delete(kind);
      else state.avail.add(kind);
      showChoices();
      save();
      render();
    });
    // The box changes size with the window, and with the theme and the shape of
    // the menu, so the fit has to be found again.
    let resizeWait = 0;
    const refit = () => {
      cancelAnimationFrame(resizeWait);
      resizeWait = requestAnimationFrame(layGrid);
    };
    window.addEventListener('resize', refit);
    new MutationObserver(refit).observe(document.documentElement, { attributeFilter: ['data-ui-theme', 'data-ui-nav'] });

    $('fameReset').addEventListener('click', clearTicks);
    render();
  }

  return { init, render, openWanted };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = FamePage;
