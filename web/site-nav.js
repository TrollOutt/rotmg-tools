/*
 * The way from one tool to another, on every page but the front one, and the
 * search box that opens over any page (Ctrl+K, or / where the page has no
 * search of its own).
 *
 * The menu is one list drawn three ways, picked in the Style panel (ui-style.js
 * writes the choice on the root as data-ui-nav and site-nav.css does the rest):
 *
 *   bar    a strip along the top, every tool a press away
 *   side   the same strip down the left edge, opening its names under the cursor
 *   menu   the page's own title opens a panel of all the tools
 *
 * The search answers with the tools, the reader's characters and the Index's
 * names (assets/index/quick.json, built by tools/build-quick-search.js), read
 * the first time something is typed.
 */
(function () {
  'use strict';
  /** @type {any} The browser, reached without the DOM's types (tsconfig.json has none). */
  const host = globalThis;
  const doc = host.document;
  if (!doc || !doc.body || host.SiteNav) return;

  /**
   * @typedef {{ go: string, name: string, short: string, line: string, words: string }} Tool
   * @typedef {{ html: string, run: () => void }} Row
   */
  /** @type {Tool[]} In the order a player reaches for them: what exists, what to build, what to collect. */
  const TOOLS = [
    { go: 'index', name: 'Index', short: 'Index', line: 'Everything the game has', words: 'items gear dungeons enemies wiki database search' },
    { go: 'realm', name: 'Realm Atlas', short: 'Atlas', line: 'The living realm, zone by zone', words: 'map biomes beacons globe world' },
    { go: 'characters', name: 'Characters', short: 'Characters', line: 'One character, every tool', words: 'roster class pet skin' },
    { go: 'theory', name: 'Theory Crafting', short: 'Theory', line: 'What a build would do', words: 'build dps damage optimizer gear' },
    { go: 'enchant', name: 'Enchant Calculator', short: 'Enchant', line: 'What an enchantment costs', words: 'enchanting reroll dust artifact odds awakened' },
    { go: 'training', name: 'Training Ground', short: 'Training', line: 'Every boss, phase by phase', words: 'practice boss shatters oryx patience dodge' },
    { go: 'fame', name: 'Fame Sweep', short: 'Fame', line: 'Which dungeons are worth it', words: 'dungeon collection bonus' },
    { go: 'pets', name: 'Pet Fame Calculator', short: 'Pets', line: 'What feeding a pet costs', words: 'feed food yard fusion divine legendary' },
    { go: 'skins', name: 'Skin Viewer', short: 'Skins', line: 'Skins, dyes and animations', words: 'dyes cloth cosmetics outfit' },
    { go: 'news', name: "What's New", short: 'News', line: 'The latest update, read', words: 'update patch notes season changes' }
  ];
  /** @param {unknown} s */
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /** @param {string} id */
  const $ = id => doc.getElementById(id);

  /* ---------------- where a tool is ---------------- */
  /* The character in hand goes with it, as from the front page's own card. */
  const trainingHref = () => {
    const roster = host.Roster ? host.Roster.store() : null, one = roster && (roster.active() || roster.list()[0]);
    return (typeof host.trainingPage === 'function' ? host.trainingPage() : 'training/') + 'bosses/' + (one ? '?character=' + encodeURIComponent(one.id) : '');
  };
  /** @param {string} go */
  const hrefOf = go => (go === 'training' ? trainingHref() : '#' + go);
  // The kept single-file copy carries neither the Skin Viewer, the Training Ground nor the Atlas.
  const kept = Boolean(host.ROTMG_BUNDLE && host.ROTMG_BUNDLE.sources && host.ROTMG_BUNDLE.sources.indexText);
  /** @param {Tool} tool */
  const present = tool => tool.go === 'training' ? !kept
    : tool.go === 'realm' ? !kept && Boolean($('realmFrame'))
    : Boolean($('page' + tool.go[0].toUpperCase() + tool.go.slice(1)));
  const tools = TOOLS.filter(present);
  /** @param {string} go */
  function visit(go) {
    if (go === 'training' && typeof host.openTrainingOverlay === 'function') { host.openTrainingOverlay(trainingHref()); return; }
    if (go === 'training') { host.location.href = trainingHref(); return; }
    host.location.hash = go === 'home' ? '' : go;
  }

  /* ---------------- the menu ---------------- */
  // Its picture, by its place on the strip (assets/ui/nav.png, tools/build-nav-art.py).
  /** @param {Tool} tool */
  const artOf = tool => '<i class="site-nav-art" style="--n:' + TOOLS.indexOf(tool) + '" aria-hidden="true"></i>';
  const nav = doc.createElement('nav');
  nav.className = 'site-nav';
  nav.id = 'siteNav';
  nav.setAttribute('aria-label', 'Tools');
  nav.innerHTML = '<a class="site-nav-home" href="#" title="Realm Tools: the front page" aria-label="Realm Tools: the front page"><img data-art="assets/ring/realm-tools.png" alt="" width="900" height="262"></a>'
    + '<div class="site-nav-list" id="siteNavList">'
    + tools.map(t => '<a class="site-nav-item" data-nav="' + t.go + '" href="' + esc(hrefOf(t.go)) + '" title="' + esc(t.name) + ': ' + esc(t.line) + '">'
      + artOf(t) + '<span class="site-nav-words"><b><span class="is-long">' + esc(t.name) + '</span><span class="is-short">' + esc(t.short) + '</span></b><small>' + esc(t.line) + '</small></span></a>').join('')
    + '</div>';
  doc.body.prepend(nav);

  // In the third arrangement each page's title opens the list, and on a phone the bar's own button does.
  const opener = doc.createElement('button');
  opener.type = 'button';
  opener.className = 'site-nav-open';
  opener.setAttribute('aria-controls', 'siteNavList');
  opener.setAttribute('aria-expanded', 'false');
  opener.innerHTML = '<i class="site-nav-art" aria-hidden="true"></i><b></b><span aria-hidden="true">▾</span>';
  nav.insertBefore(opener, nav.lastChild);
  /** @param {boolean} on */
  function unfold(on) {
    nav.classList.toggle('is-open', on);
    opener.setAttribute('aria-expanded', String(on));
  }
  opener.addEventListener('click', () => {
    const on = !nav.classList.contains('is-open');
    unfold(on);
    const first = on && nav.querySelector('.site-nav-item[aria-current], .site-nav-item');
    if (first) first.focus();
  });
  doc.addEventListener('click', (/** @type {any} */ event) => { if (!event.target.closest('#siteNav')) unfold(false); });
  nav.addEventListener('keydown', (/** @type {any} */ event) => {
    if (event.key === 'Escape' && nav.classList.contains('is-open')) { event.stopPropagation(); unfold(false); opener.focus(); return; }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[/** @type {'ArrowUp'} */ (event.key)];
    const at = event.target.closest('.site-nav-item');
    if (!step || !at) return;
    const all = [...nav.querySelectorAll('.site-nav-item')];
    event.preventDefault();
    all[(all.indexOf(at) + step + all.length) % all.length].focus();
  });
  nav.addEventListener('click', (/** @type {any} */ event) => {
    const link = event.target.closest('a');
    if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    unfold(false);
    if (link.dataset.nav !== 'training') return;            // a plain address: the router follows it
    event.preventDefault();
    visit('training');
  });
  if (typeof host.dressArt === 'function') host.dressArt(nav.querySelector('[data-art]'));

  /* Which one is open, as the router says it (body[data-page]); the tab's title follows it too. */
  function mark() {
    const page = doc.body.dataset.page || 'home', wide = doc.body.classList.contains('globe-wide');
    const now = page === 'home' && wide ? 'realm' : page;
    for (const link of nav.querySelectorAll('.site-nav-item')) {
      if (link.dataset.nav === now) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    const tool = tools.find(t => t.go === now);
    opener.querySelector('b').textContent = tool ? tool.name : 'Tools';
    opener.querySelector('.site-nav-art').style.setProperty('--n', String(tool ? TOOLS.indexOf(tool) : 0));
    doc.title = tool ? tool.name + ' · Realm Tools' : 'Realm Tools';
    // Down a long bar on a narrow window, the open tool is the one in view.
    const on = nav.querySelector('.site-nav-item[aria-current]');
    if (on && on.scrollIntoView && nav.offsetParent !== null) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  new host.MutationObserver(mark).observe(doc.body, { attributes: true, attributeFilter: ['data-page', 'class'] });
  mark();

  /* ---------------- the search ---------------- */
  const mac = /Mac|iPhone|iPad/.test(host.navigator.platform || '');
  const corner = $('corner');
  const ask = doc.createElement('button');
  ask.type = 'button';
  ask.id = 'searchOpen';
  ask.className = 'corner-button site-search-open';
  ask.title = 'Search every tool and the whole Index';
  ask.setAttribute('aria-keyshortcuts', 'Control+K');
  ask.innerHTML = '<span class="corner-glyph" aria-hidden="true">⌕</span><span class="corner-text">Search</span><kbd aria-hidden="true">' + (mac ? '⌘K' : 'Ctrl K') + '</kbd>';
  if (corner) corner.prepend(ask);

  const box = doc.createElement('dialog');
  box.className = 'site-search';
  box.setAttribute('aria-label', 'Search');
  box.innerHTML = '<div class="site-search-head"><span aria-hidden="true">⌕</span>'
    + '<input type="search" id="siteSearch" autocomplete="off" spellcheck="false" placeholder="A tool, an item, a boss, a dungeon…" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="siteSearchList" aria-autocomplete="list">'
    + '<kbd>Esc</kbd></div><div class="site-search-list" id="siteSearchList" role="listbox" aria-label="Results"></div>';
  doc.body.append(box);
  const input = box.querySelector('input'), list = box.querySelector('.site-search-list');

  /** @type {{ said: any, ask: (term: string, limit?: number) => { hits: any[] } } | null} */
  let names = null;
  /** @type {Promise<void> | null} */
  let reading = null;
  const FILED = /** @type {Record<string, string>} */ ({ Dungeon: 'portal', Biome: 'place', Class: 'class', 'Status effect': 'status', Event: 'event', Set: 'set', Skin: 'skin', Enchantment: 'enchant', Boss: 'enemy', Enemy: 'enemy' });
  /** The Index's names, and the Index's own way of matching them (index-search.js). */
  function readNames() {
    if (names || reading) return reading || Promise.resolve();
    const bundle = host.ROTMG_BUNDLE, kept = bundle && bundle.cardFiles && bundle.cardFiles['assets/index/quick.json'];
    const model = host.IndexSearch ? Promise.resolve() : new Promise((ok, no) => {
      const holder = doc.querySelector('script[data-lazy-src="index-search.js"]');
      if (!holder) no(new Error('index-search.js has no placeholder')); else host.loadLateScript(holder, ok, no);
    });
    const text = kept ? Promise.resolve(JSON.parse(kept)) : host.fetch('assets/index/quick.json', { cache: 'no-cache' })
      .then((/** @type {any} */ r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))));
    reading = Promise.all([text, model]).then(([said]) => {
      const records = said.rows.map((/** @type {any[]} */ row) => ({ id: row[0], name: row[1], say: said.kinds[row[2]], kind: FILED[said.kinds[row[2]]] || 'item', art: row.length > 3 ? row.slice(3) : null }));
      names = { said, ask: host.IndexSearch.createSearch({
        getRecords: () => records, isTechnical: () => false,
        kindSay: (/** @type {any} */ r) => r.say, isGear: (/** @type {any} */ r) => r.say === 'Gear'
      }).ask };
    }).finally(() => { reading = null; });
    return /** @type {Promise<void>} */ (reading);
  }
  /** @param {any} r */
  function face(r) {
    if (!r.art || !names) return '<span class="site-search-art is-letter">' + esc(r.name[0]) + '</span>';
    const bundle = host.ROTMG_BUNDLE || {}, status = r.kind === 'status';
    const url = status ? bundle.statusSheet || 'assets/index/status-icons.png' : bundle.indexSheet || 'assets/index/sheet.png';
    const sheet = status ? names.said.statusSheet : names.said.sheet, [x, y, w, h] = r.art, z = 28 / Math.max(w, h, 8);
    return '<span class="site-search-art"><i style="' + (host.RealmOutline ? 'filter:' + host.RealmOutline.filter(z) + ';' : '') + 'width:' + w * z + 'px;height:' + h * z + 'px;background-image:url(' + url + ');background-size:'
      + sheet.wide * z + 'px ' + sheet.tall * z + 'px;background-position:' + -x * z + 'px ' + -y * z + 'px"></i></span>';
  }

  /** @type {Row[]} */
  let rows = [];
  let at = 0;
  /** @param {string} term */
  function answer(term) {
    const t = term.trim().toLowerCase(), words = t.split(/\s+/).filter(Boolean);
    /** @param {string} text */
    const has = text => words.every(w => (' ' + text.toLowerCase()).includes(' ' + w));
    /** @type {{ head: string, rows: Row[] }[]} */
    const groups = [];
    /** @param {Tool} tool @returns {Row} */
    const toolRow = tool => ({ html: '<span class="site-search-art">' + artOf(tool) + '</span><b>' + esc(tool.name) + '</b><small>' + esc(tool.line) + '</small>', run: () => visit(tool.go) });
    const named = tools.filter(tool => !t || has(tool.name));
    groups.push({ head: 'Tools', rows: named.map(toolRow) });
    const roster = host.Roster && host.Roster.store();
    if (roster) groups.push({ head: 'Characters', rows: roster.list().filter((/** @type {any} */ one) => !t || has(one.name + ' ' + (one.klass || ''))).slice(0, t ? 6 : 4).map((/** @type {any} */ one) => ({
      html: '<span class="site-search-art">' + (host.Roster.lookHtml(one, 24) || '<span class="is-letter">' + esc(one.name[0]) + '</span>') + '</span><b>' + esc(one.name) + '</b><small>' + esc(one.klass || 'Character') + '</small>',
      run: () => { roster.setActive(one.id); visit('characters'); } })) });
    if (t && host.UIStyle) {
      const looks = [['', 'Classic'], ['old-school', 'Old school'], ['slate', 'Slate']].filter(([, say]) => has('theme ' + say + ' style look'));
      groups.push({ head: 'Theme', rows: looks.map(([key, say]) => ({ html: '<span class="site-search-art is-letter">◐</span><b>' + say + '</b><small>Theme</small>', run: () => host.UIStyle.set({ theme: key }) })) });
    }
    if (t.length > 1) {
      // "crown" means the Crowns before a Crowned Penguin, and "ogmur" the shield before its blueprint:
      // the exact name, then whole words (what is worn, fought or visited first), then the Index's own order.
      const place = (/** @type {any} */ r) => {
        const name = r.name.toLowerCase(), said = name.replace(/['’]s\b/g, '').split(/[^a-z0-9']+/);
        return name === t ? 0 : !words.every(w => said.includes(w)) ? 3 : r.say === 'Item' || r.say === 'Enemy' ? 2 : 1;
      };
      const found = names ? names.ask(t, 400).hits.map((/** @type {any} */ r) => ({ r, n: place(r) })).sort((/** @type {any} */ a, /** @type {any} */ b) => a.n - b.n).map((/** @type {any} */ x) => x.r) : [];
      const open = (/** @type {string} */ id) => { host.location.hash = host.RealmRoutes.indexHash(id); };
      groups.push({ head: 'Index', rows: found.slice(0, 14).map(r => ({ html: face(r) + '<b>' + esc(r.name) + '</b><small>' + esc(r.say) + '</small>', run: () => open(r.id) }))
        .concat(names && (found.length > 14 || words.length > 1 || !found.length) ? [{ html: '<span class="site-search-art is-letter">⌕</span><b>' + (found.length > 14 ? 'All of them in the Index' : 'Search the Index') + '</b><small>' + esc(term.trim()) + '</small>',
          run: () => { host.location.hash = 'index?q=' + encodeURIComponent(term.trim()); } }] : []) });
      if (!names) readNames().then(() => { if (box.open && input.value === term) answer(term); }, () => {
        names = null;
        if (!box.open || input.value !== term) return;
        const said = list.querySelector('p') || list.appendChild(doc.createElement('p'));
        said.textContent = 'The Index could not be read. Type again to retry.';
      });
    }
    // A tool the words only describe ("shatters" and the Training Ground) comes after what is called that.
    const about = tools.filter(tool => t && !named.includes(tool) && has(tool.words));
    if (about.length) groups.push({ head: named.length ? 'Also' : 'Tools', rows: about.map(toolRow) });
    rows = groups.flatMap(g => g.rows);
    at = 0;
    let n = 0;
    list.classList.toggle('is-start', !t);
    list.innerHTML = groups.filter(g => g.rows.length).map(g => '<section role="group" aria-label="' + g.head + '"><h3>' + g.head + '</h3><div>'
      + g.rows.map(row => '<button type="button" role="option" tabindex="-1" id="siteSearchRow' + n + '" data-row="' + n++ + '">' + row.html + '</button>').join('') + '</div></section>').join('')
      || '<p>' + (names || t.length < 2 ? 'Nothing is called that.' : 'Reading the Index…') + '</p>';
    point(0);
  }
  /** @param {number} n */
  function point(n) {
    at = rows.length ? (n + rows.length) % rows.length : 0;
    for (const row of list.querySelectorAll('[data-row]')) {
      const on = Number(row.dataset.row) === at;
      row.setAttribute('aria-selected', String(on));
      if (on) row.scrollIntoView({ block: 'nearest' });
    }
    if (rows.length) input.setAttribute('aria-activedescendant', 'siteSearchRow' + at); else input.removeAttribute('aria-activedescendant');
  }
  /** @param {number} n */
  function take(n) {
    const row = rows[n];
    if (!row) return;
    box.close();
    row.run();
  }
  function open() {
    if (box.open) return;
    unfold(false);
    input.value = '';
    box.showModal();
    answer('');
    input.focus();
  }
  ask.addEventListener('click', open);
  input.addEventListener('input', () => answer(input.value));
  input.addEventListener('keydown', (/** @type {any} */ event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[/** @type {'ArrowUp'} */ (event.key)];
    if (step) { event.preventDefault(); point(at + step); }
    else if (event.key === 'Enter') { event.preventDefault(); take(at); }
    // Said here: the field's own Escape only empties it.
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); box.close(); }
  });
  list.addEventListener('click', (/** @type {any} */ event) => { const row = event.target.closest('[data-row]'); if (row) take(Number(row.dataset.row)); });
  list.addEventListener('mousemove', (/** @type {any} */ event) => { const row = event.target.closest('[data-row]'); if (row && Number(row.dataset.row) !== at) point(Number(row.dataset.row)); });
  box.addEventListener('click', (/** @type {any} */ event) => { if (event.target === box) box.close(); });
  doc.addEventListener('keydown', (/** @type {any} */ event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (box.open) box.close(); else open();
      return;
    }
    // The Index has a search of its own under the same key (index-browse.js).
    const typing = event.target.closest && event.target.closest('input, textarea, select, [contenteditable]');
    if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey && doc.body.dataset.page !== 'index' && !doc.querySelector('dialog[open]')) { event.preventDefault(); open(); }
  });

  host.SiteNav = { open, tools: tools.map(t => t.go) };
})();
