'use strict';
/*
 * Trying the new interfaces, and voting for them.
 *
 * A panel stands on the right of every page: the look it has now and its
 * proposals, to try and to rank, first to last. What a place is worth is the
 * service's business (the first of n gets n points, the last 1): the reader is
 * asked for an order, never for figures. With two to choose from it is one
 * press on the one preferred. The panel folds to a tab on the same edge and
 * never goes away while the vote is open; on a page with nothing to choose it
 * is the tab, which leads to the pages that have.
 *
 * A press on a proposal opens looks/try.html, which runs this same file: the
 * site itself in a frame, dressed (look-loader.js) and with the reader's own
 * data, and the same panel beside it.
 *
 * Nobody has to have an account. The browser keeps a number of its own, so
 * voting again changes the vote; the service (tools/votes/worker.mjs) refuses
 * a second one from the same connection.
 *
 * What is up for the vote, and until when, is proposals/looks/_poll.json: the
 * build writes it above this file as LOOK_POLL. Taking a line out of it takes
 * the proposal, or the page, out of the vote.
 */
(() => {
  /** @type {any} The browser: the type check has no DOM (tsconfig.json). */
  const host = globalThis;
  const doc = host.document;
  /*
   * Where votes are counted. Empty, there is no vote and no button.
   * tools/build-standalone.js opens this origin in the published page's
   * security policy, so it must stay written exactly like this.
   */
  const VOTE_ORIGIN = 'https://votes.realm-tools.workers.dev';
  const service = host.VOTE_SERVICE || VOTE_ORIGIN;
  const STORE = 'rotmg-look-votes';

  /** @typedef {Record<string, number>} Points a proposal's letter, and what it is given */
  /** @typedef {{ poll: string, voter: string, points: Record<string, Points>, cast: Record<string, string>, small: boolean }} Kept */
  /** @typedef {{ poll: string, until: string, modules: Record<string, Record<string, string>> }} Poll */

  /** The page that tries them, not the site itself. */
  const trying = doc.documentElement.hasAttribute('data-try');
  const asked = /[?&]look=([a-z]+)-([a-cn]?)(?=&|$)/.exec(host.location.search);

  /* ---------------- the Training Ground, a page of its own in a layer over the site ---------------- */
  if (!trying && asked && asked[1] === 'training' && asked[2]) {
    const look = 'training-' + asked[2];
    /** @param {any} frame */
    const wear = frame => {
      const inner = frame.contentDocument;
      if (!frame.isConnected) return;
      if (!inner || !inner.body || inner.URL === 'about:blank') { host.setTimeout(wear, 15, frame); return; }
      const at = (/** @type {string} */ file) => new host.URL('looks/' + file, doc.baseURI).href;
      inner.documentElement.dataset.look = look;
      const sheet = inner.createElement('link');
      sheet.rel = 'stylesheet'; sheet.href = at(look + '.css');
      inner.head.append(sheet);
      for (const file of ['_kit.js', look + '.js']) {
        const script = inner.createElement('script');
        script.async = false; script.src = at(file);
        inner.head.append(script);
      }
    };
    const find = () => {
      const frame = doc.querySelector('.training-overlay iframe:not([data-worn])');
      if (frame) { frame.dataset.worn = ''; wear(frame); }
    };
    new host.MutationObserver(find).observe(doc.body, { childList: true });
    find();
  }

  /** @type {Poll} */
  const poll = host.LOOK_POLL;
  const ends = poll && poll.until ? Date.parse(poll.until) : Infinity;
  // Inside another page (the one that tries them, the bench that compares them), with nowhere to count, or once it is over: no vote.
  if (!service || !poll || Date.now() > ends || host.top !== host || !host.fetch) { if (trying) host.location.replace('../'); return; }

  /* ---------------- what this browser remembers ---------------- */
  const number = () => host.crypto.randomUUID ? host.crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (Number(c) ^ host.crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> Number(c) / 4).toString(16));
  /** @type {any} */
  let was = null;
  try { was = JSON.parse(host.localStorage.getItem(STORE) || 'null'); } catch (e) { /* nothing kept */ }
  const same = was && was.poll === poll.poll;
  /** @type {Kept} */
  const kept = { poll: poll.poll, voter: was && was.voter || number(), points: same && was.points || {}, cast: same && was.cast || {}, small: Boolean(was && was.small) };
  function keep() { try { host.localStorage.setItem(STORE, JSON.stringify(kept)); } catch (e) { /* a private window: for this visit only */ } }

  /* ---------------- which page is in front ---------------- */
  /** The Training Ground and the Atlas are layers over the page: what is on top is what is voted for. @param {any} page */
  function moduleOf(page) {
    if (page.querySelector('.training-overlay:not(.is-leaving)')) return 'training';
    return page.body.classList.contains('globe-wide') ? 'atlas' : page.body.dataset.page || 'home';
  }
  /** What is being tried; n is the page as it is now, one of the choices like the others. */
  const NOW = 'n', on = { module: asked ? asked[1] : '', id: asked && asked[2] || NOW };
  const moduleNow = () => trying ? on.module : moduleOf(doc);

  /* ---------------- the places, held as points: the first of n has n ---------------- */
  /**
   * Each amount is given once: taking one that another holds swaps the two, and the last one left goes by itself.
   * @param {string[]} ids @param {Points} points @param {string} id @param {number} n
   */
  function give(ids, points, id, n) {
    // The last one filled itself: pressing it too must not empty it and leave nothing to send.
    if (points[id] === n) return;
    const holder = ids.find(other => points[other] === n), had = points[id];
    if (holder) { if (had) points[holder] = had; else delete points[holder]; }
    points[id] = n;
    const left = ids.filter(other => !points[other]);
    if (left.length === 1) points[left[0]] = ids.map((_, i) => i + 1).filter(k => !ids.some(other => points[other] === k))[0];
  }
  /** @param {string[]} ids @param {Points} points */
  const ranking = (ids, points) => ids.every(id => points[id]) ? [...ids].sort((a, b) => points[b] - points[a]).join('') : '';

  /* ---------------- the panel, out of reach of the page's own styles ---------------- */
  const WIDE = 208, narrow = () => host.innerWidth < 1000;
  /** The pages by their place in the site's menu, whose pictures they wear (assets/ui/nav.png). @type {Record<string, [number, string]>} */
  const PAGES = { home: [-1, 'Home'], index: [0, 'Index'], atlas: [1, 'Realm Atlas'], characters: [2, 'Characters'], theory: [3, 'Theory Crafting'], enchant: [4, 'Enchant Calculator'],
    training: [5, 'Training Ground'], fame: [6, 'Fame Sweep'], pets: [7, 'Pet Fame Calculator'], skins: [8, 'Skin Viewer'], news: [9, "What's New"] };
  const HASH = /** @type {Record<string, string>} */ ({ home: '', atlas: '#realm', training: '#training' });
  const hashOf = (/** @type {string} */ module) => HASH[module] === undefined ? '#' + module : HASH[module];
  const looksOf = (/** @type {string} */ module) => Object.keys(poll.modules[module] || {});
  const open = Object.keys(poll.modules).filter(module => looksOf(module).length > 1);

  const box = doc.createElement('div');
  box.id = 'lookVote';
  const root = box.attachShadow({ mode: 'open' }), up = trying ? '../' : '';
  root.innerHTML = `<style>
    * { box-sizing: border-box; margin: 0; }
    [hidden] { display: none !important; }
    .panel, .tab { color: #ecedf0; font: 14px/1.3 "Segoe UI", system-ui, -apple-system, sans-serif; }
    .panel { display: flex; flex-direction: column; gap: 8px; width: ${WIDE}px; height: 100%; padding: 8px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #474a55 transparent;
      pointer-events: auto; background: #17181d; border: 1px solid #474a55; }
    .panel.is-list { position: absolute; right: 0; top: 50%; translate: 0 -50%; height: auto; max-height: 100%; border-radius: 6px 0 0 6px; box-shadow: 0 2px 12px rgb(0 0 0 / .5); }
    .tab { position: absolute; right: 0; top: 50%; translate: 0 -50%; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px 5px; pointer-events: auto;
      background: #17181d; border: 1px solid #474a55; border-radius: 6px 0 0 6px; box-shadow: 0 2px 12px rgb(0 0 0 / .5); }
    .tab:hover { background: #2b2d36; }
    .tab .say { writing-mode: vertical-rl; rotate: 180deg; }
    button { font: inherit; color: inherit; background: none; border: 0; border-radius: 4px; padding: 6px 8px; cursor: pointer; }
    button:hover:not(:disabled) { background: #2b2d36; }
    button:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
    button:disabled { cursor: default; }
    .worth { display: inline-grid; place-items: center; min-width: 19px; height: 19px; border-radius: 10px; background: #e9b44c; color: #17181d; font-size: 12px; font-weight: 700; }
    .head { display: flex; align-items: start; gap: 4px; }
    .head div { flex: 1; } h2 { font-size: 15px; line-height: 1.25; font-weight: 600; } .left { color: #a4a7b3; font-size: 13px; }
    .icon { display: grid; place-items: center; padding: 5px; color: #b9bcc6; } .icon svg { display: block; }
    .cards { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
    .card { flex: 0 1 auto; min-height: 96px; display: flex; flex-direction: column; gap: 4px; }
    .shot { flex: 0 1 120px; min-height: 40px; position: relative; padding: 0; border-radius: 3px; overflow: hidden; outline: 1px solid #474a55; background: #000; }
    .shot:hover { outline: 2px solid #ecedf0; }
    .shot[aria-pressed="true"] { outline: 2px solid #e9b44c; }
    .shot img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
    .shot[aria-pressed="true"]::after { content: 'On screen'; position: absolute; left: 0; bottom: 0; padding: 1px 7px; background: #e9b44c; color: #17181d; font-size: 12px; font-weight: 700; border-radius: 0 3px 0 0; }
    .name { display: flex; justify-content: space-between; gap: 6px; align-items: baseline; }
    .name b { font-weight: 600; } .total { color: #e9b44c; font-weight: 700; white-space: nowrap; font-size: 13px; }
    .points { display: flex; gap: 3px; }
    .points button { flex: 1; padding: 3px 0; background: #2b2d36; font-weight: 700; }
    .points button:hover { background: #3c3f4b; }
    .points button[aria-pressed="true"] { background: #e9b44c; color: #17181d; }
    .send { padding: 7px 8px; background: #e9b44c; color: #17181d; font-weight: 700; }
    .send:hover:not(:disabled) { background: #f6c966; }
    .send:disabled { background: #2b2d36; color: #9a9da8; }
    .send.is-in { background: none; color: #7fd68a; }
    .said { color: #a4a7b3; font-size: 13px; } .said.is-bad { color: #ff9b8f; }
    .pages { margin-top: auto; padding-top: 4px; } .pages p { color: #a4a7b3; font-size: 13px; margin-bottom: 4px; }
    .pages div { display: grid; grid-template-columns: repeat(5, 1fr); gap: 1px; }
    .pages button { position: relative; padding: 2px 0; display: grid; justify-items: center; }
    .pages i { width: 24px; height: 24px; background: url(${up}assets/ui/nav.png) calc(var(--i) * -24px) 0 / auto 24px no-repeat; }
    .pages i.is-home { background: none; display: grid; place-items: center; }
    .pages button[aria-current] { background: #3c3f4b; }
    .pages button.is-in::after { content: '✓'; position: absolute; right: 0; bottom: -2px; color: #7fd68a; font-weight: 700; text-shadow: 0 0 2px #000, 0 0 2px #000; }
    .pages.is-all div { grid-template-columns: 1fr; } .pages.is-all button { display: flex; align-items: center; gap: 8px; padding: 5px 6px; text-align: left; } .pages.is-all button::after { position: static !important; margin-left: auto; }
  </style><button type="button" class="tab" data-fold="" aria-expanded="false"></button><section class="panel" aria-label="Vote for the new looks"></section>`;
  const panel = root.querySelector('.panel'), tab = root.querySelector('.tab');
  /* On the site itself the page makes room for the panel, as the frame does where they are tried. */
  if (!trying) {
    const room = doc.createElement('style');
    room.textContent = `html[data-vote-side] body { padding-right: ${WIDE}px; }
      html[data-vote-side] .corner { margin-right: ${WIDE}px; }
      html[data-vote-side] body.globe-wide .globe-stage { right: ${WIDE}px; }
      html[data-vote-side] .site-nav { margin-right: ${WIDE}px; }
      @media (max-width: 1480px) { html[data-vote-side] .site-nav-item { padding-inline: 4px 6px; gap: 5px; } html[data-vote-side] .site-search-open kbd { display: none; } }`;
    doc.head.append(room);
  }
  const esc = (/** @type {unknown} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const PLACES = ['1st', '2nd', '3rd', '4th'];
  const HOUSE = '<i class="is-home"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 2l7 7h-2v7h-4v-5H8v5H4V9H2z" fill="#b9bcc6"/></svg></i>';
  const FOLD = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M5 2l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

  let shown = false, busy = false, said = '', bad = false;
  /** @type {Record<string, { voters: number, points: Points }> | null} */
  let totals = null;
  /* Folded is the reader's choice and is kept; where the panel would cover the page it opens only when asked. */
  // The front page is laid out on the whole window: there it is the tab, and its looks are tried beside it.
  const over = () => narrow() || !open.includes(moduleNow()) || !trying && moduleNow() === 'home';
  const small = () => over() ? !shown : kept.small;

  function left() {
    const hours = (ends - Date.now()) / 36e5;
    return hours === Infinity ? '' : hours >= 48 ? Math.floor(hours / 24) + ' days left' : hours >= 2 ? Math.floor(hours) + ' hours left' : 'Last hours';
  }
  function draw() {
    const module = moduleNow(), looks = poll.modules[module], ids = open.includes(module) ? looksOf(module) : [], folded = small(), cover = over();
    const away = !trying && inFight(), side = !folded && !cover;
    if (!trying) doc.documentElement.toggleAttribute('data-vote-side', side && !away);
    // Written on the node: a proposal's own sheet may speak of everything in the page.
    box.style.cssText = 'all: initial !important; ' + (away ? 'display: none !important;' : trying && side ? 'display: block !important; flex: none !important; height: 100% !important;'
      : 'display: block !important; position: fixed !important; inset: 0 0 0 auto !important; z-index: 1100 !important; pointer-events: none !important;');
    tab.hidden = !folded; panel.hidden = folded;
    const todo = open.filter(one => !kept.cast[one]).length;
    if (folded) {
      tab.innerHTML = (ids.length && !kept.cast[module] ? `<span class="worth">${ids.length - 1}</span>` : '') + `<span class="say">${ids.length ? 'New looks' : 'Vote for new looks'}</span>`;
      tab.title = todo ? todo + ' of ' + open.length + ' pages left to vote on' : 'Your votes are in';
      return;
    }
    const points = kept.points[module] || {}, order = ranking(ids, points), cast = kept.cast[module] || '', counted = Boolean(cast) && cast === order;
    const total = cast && totals && totals[module], top = panel.scrollTop;
    const fold = `<button type="button" class="icon" data-fold="1" title="Fold to the side" aria-label="Fold to the side">${FOLD}</button>`;
    const pages = `<div class="pages${ids.length ? '' : ' is-all'}"><p>${open.length - todo} of ${open.length} pages voted</p><div>${open.map(one =>
      `<button type="button" data-page="${one}" class="${kept.cast[one] ? 'is-in' : ''}" title="${PAGES[one][1]}" ${one === module ? 'aria-current="page"' : ''}>${PAGES[one][0] < 0 ? HOUSE : `<i style="--i:${PAGES[one][0]}"></i>`}${ids.length ? '' : PAGES[one][1]}</button>`).join('')}</div></div>`;
    panel.classList.toggle('is-list', !ids.length);
    const two = ids.length === 2, name = (/** @type {string} */ id) => id === NOW ? 'Current look' : esc(looks[id]);
    panel.innerHTML = !ids.length
      ? `<div class="head"><div><h2>Vote for the new looks</h2><p class="left">${left()}</p></div>${fold}</div>${pages}`
      : `<div class="head"><div><h2>${two ? 'Which do you prefer?' : 'Rank these ' + ids.length + ' looks'}</h2><p class="left">${left()}</p></div>${fold}</div>
        <p class="said">Press a picture to see it on the page.${two ? '' : ' 1st is your favourite.'}</p>
        <div class="cards">${ids.map(id => `<div class="card">
          <button type="button" class="shot" data-wear="${id}" aria-pressed="${id === (trying ? on.id : NOW)}" title="See ${name(id)}"><img src="${up}looks/shots/${module}-${id}.webp" alt="See ${name(id)}" width="480" height="300"></button>
          <div class="name"><b>${name(id)}</b>${total ? `<span class="total">${total.points[id]} ${total.points[id] === 1 ? 'pt' : 'pts'}</span>` : ''}</div>
          <div class="points" role="group" aria-label="Your place for ${name(id)}">${two ? `<button type="button" data-give="${id}2" aria-pressed="${points[id] === 2}">I prefer this one</button>`
    : ids.map((_, i) => `<button type="button" data-give="${id}${ids.length - i}" aria-pressed="${points[id] === ids.length - i}">${PLACES[i]}</button>`).join('')}</div></div>`).join('')}</div>
        <button type="button" class="send${counted ? ' is-in' : ''}" data-send ${!order || counted || busy ? 'disabled' : ''}>${counted ? 'Vote counted' : cast ? 'Change my vote' : 'Send my vote'}</button>
        ${said || total ? `<p class="said${bad ? ' is-bad' : ''}" role="status">${esc(said || total && total.voters + (total.voters === 1 ? ' vote' : ' votes') + ' so far.')}</p>` : ''}${pages}`;
    panel.scrollTop = top;
  }

  /* A fight in the Training Ground has the whole screen. */
  function inFight() {
    const frame = doc.querySelector('.training-overlay iframe');
    try { return Boolean(frame && frame.contentDocument.querySelector('canvas')); } catch (e) { return false; }
  }

  async function count() {
    if (totals) return;
    try { totals = (await (await host.fetch(service + '/results')).json()).modules; draw(); } catch (e) { /* the figures are missing, the vote is not */ }
  }
  async function send() {
    const module = moduleNow(), order = ranking(looksOf(module), kept.points[module] || {});
    if (!order || busy) return;
    busy = true; said = ''; bad = false; draw();
    try {
      const answer = await host.fetch(service + '/vote', { method: 'POST', body: JSON.stringify({ poll: poll.poll, module, voter: kept.voter, order: [...order] }) });
      const body = await answer.json();
      if (answer.ok) { kept.cast[module] = order; totals = body.results; keep(); }
      else { bad = true; said = body.error === 'address' ? 'A vote from this connection is already counted for this page.' : body.error === 'closed' ? 'This vote is over.' : 'The vote was not taken. Try again later.'; }
    } catch (e) { bad = true; said = 'The vote did not go through. Check the connection and try again.'; }
    busy = false; draw();
  }

  /* ---------------- the page that tries them: the site in a frame, one look at a time ---------------- */
  const layered = () => on.module === 'atlas' || on.module === 'training';
  /** The frames, the one in front last. The one before it stays: going back and forth between two is at once. @type {Array<{ id: string, frame: any }>} */
  const frames = [];
  /** Back to the site, on one of its pages. Loaded with the Atlas out it opens on its front page: said apart, and opened there. @param {string} hash */
  function leave(hash) {
    if (hash === '#realm') { try { host.sessionStorage.setItem(STORE, hash); } catch (e) { /* the front page, then */ } hash = ''; }
    host.location.href = '../' + hash;
  }

  /** @param {string} id */
  function show(id) {
    on.id = id;
    const front = frames[frames.length - 1];
    // Where the reader is on the page goes with them from one look to the next.
    let hash = hashOf(on.module);
    if (front && front.id !== id && !layered()) try { hash = front.frame.contentWindow.location.hash || hash; } catch (e) { /* not there yet */ }
    const at = frames.findIndex(one => one.id === id), was = at < 0 ? null : frames.splice(at, 1)[0];
    const next = was || { id, frame: doc.createElement('iframe') }, frame = next.frame;
    frames.push(next);
    while (frames.length > 2) { const old = frames.shift(); if (old) old.frame.remove(); }
    const bring = () => { if (frames[frames.length - 1] === next) for (const one of frames) one.frame.classList.toggle('is-on', one === next); };
    if (was) {
      if (!layered() && frame.contentWindow.location.hash !== hash) frame.contentWindow.location.hash = hash;
      bring();
    } else {
      frame.title = poll.modules[on.module][id];
      frame.allow = 'fullscreen; gamepad';
      frame.src = '../' + (id === NOW ? '' : '?look=' + on.module + '-' + id) + hash;
      const from = Date.now();
      frame.addEventListener('load', () => {
        if (on.module === 'atlas') frame.contentWindow.location.hash = 'realm';
        const ready = () => { if (!frame.isConnected) return; if (moduleOf(frame.contentDocument) === on.module || Date.now() - from > 5000) { frame.dataset.there = ''; host.setTimeout(bring, 120); } else host.setTimeout(ready, 60); };
        ready();
      }, { once: true });
      doc.getElementById('stage').append(frame);
      if (frames.length === 1) bring();
    }
    const to = new host.URL(host.location.href);
    to.searchParams.set('look', on.module + '-' + id);
    host.history.replaceState(null, '', to.href);
    draw();
  }
  /* The menu inside goes to another page: that one is the site's own again, with its own vote. */
  function follow() {
    const front = frames[frames.length - 1];
    if (!front || front.frame.dataset.there === undefined) return;
    try { if (moduleOf(front.frame.contentDocument) !== on.module) leave(front.frame.contentWindow.location.hash); } catch (e) { /* between two pages */ }
  }

  /* ---------------- presses ---------------- */
  root.addEventListener('click', (/** @type {any} */ event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const module = moduleNow(), data = button.dataset;
    if ('wear' in data) {
      if (!trying) { if (data.wear !== NOW) host.location.href = 'looks/try.html?look=' + module + '-' + data.wear; return; }
      if (narrow()) shown = false;
      if (data.wear !== on.id) show(data.wear);
    }
    if ('page' in data) {
      if (trying) leave(hashOf(data.page)); else host.location.hash = hashOf(data.page);
      return;
    }
    if ('send' in data) { send(); return; }
    if ('fold' in data) { shown = !data.fold; if (!over()) { kept.small = Boolean(data.fold); keep(); } if (shown && kept.cast[module]) count(); }
    if ('give' in data) {
      const points = kept.points[module] = kept.points[module] || {};
      give(looksOf(module), points, data.give[0], Number(data.give.slice(1)));
      said = ''; bad = false; keep();
    }
    draw();
    // Drawn again: the keyboard stays where it was.
    const again = Object.keys(data)[0], back = 'fold' in data ? (data.fold ? tab : panel.querySelector('[data-fold]')) : again && root.querySelector(`[data-${again}="${data[again]}"]`);
    if (back) back.focus({ preventScroll: true });
  });
  // The page's own keys (search, Escape out of a layer) are not for the vote.
  root.addEventListener('keydown', (/** @type {any} */ event) => event.stopPropagation());
  host.addEventListener('resize', draw);

  if (trying) {
    if (!open.includes(on.module) || !poll.modules[on.module][on.id]) { leave(''); return; }
    doc.body.append(box);
    show(on.id);
    if (kept.cast[on.module]) count();
    host.setInterval(follow, 300);
    return;
  }
  doc.body.append(box);
  draw();
  let last = moduleNow();
  if (kept.cast[last]) count();
  const moved = () => { const now = moduleNow(); if (now !== last) { last = now; shown = false; said = ''; bad = false; draw(); if (kept.cast[now]) count(); } };
  new host.MutationObserver(moved).observe(doc.body, { attributes: true, attributeFilter: ['data-page', 'class'], childList: true });
  // A fight in the Training Ground begins and ends without telling this page.
  let fight = false;
  host.setInterval(() => { const now = moduleNow() === 'training' && inFight(); if (now !== fight) { fight = now; draw(); } }, 700);
  try {
    const to = host.sessionStorage.getItem(STORE);
    host.sessionStorage.removeItem(STORE);
    if (to) host.addEventListener('load', () => { host.location.hash = to; });
  } catch (e) { /* the front page, then */ }
})();
