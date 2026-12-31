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
 * Choices are kept here as they are made and sent together, from the window
 * that shows them all (review). That window opens by itself on the front page,
 * the first time each day, while a page is still without a sent choice; the
 * reader may say never again, and the panel stays. Having no opinion on a page
 * is a choice too: nothing is counted for it.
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
  /** @typedef {{ poll: string, voter: string, points: Record<string, Points>, none: Record<string, boolean>, cast: Record<string, string>, small: boolean, day: string, quiet: boolean }} Kept */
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
  const kept = { poll: poll.poll, voter: was && was.voter || number(), points: same && was.points || {}, none: same && was.none || {}, cast: same && was.cast || {},
    small: Boolean(was && was.small), day: same && was.day || '', quiet: Boolean(same && was.quiet) };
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
  /** What the reader says of a page: the order of its looks, '-' for no opinion, nothing while it is left to do. @param {string} module */
  const opinion = module => kept.none[module] ? '-' : ranking(looksOf(module), kept.points[module] || {});
  /** Said, and not sent as it is now. What was sent has a '!' before it where the service refused it. @param {string} module */
  const unsent = module => Boolean(opinion(module)) && (kept.cast[module] || '').replace('!', '') !== opinion(module);
  const refused = (/** @type {string} */ module) => (kept.cast[module] || '')[0] === '!' && !unsent(module);

  const box = doc.createElement('div');
  box.id = 'lookVote';
  const root = box.attachShadow({ mode: 'open' }), up = trying ? '../' : '';
  root.innerHTML = `<style>
    * { box-sizing: border-box; margin: 0; }
    [hidden] { display: none !important; }
    :host { --go: rgb(var(--ui-hi, 233 180 76)); }
    .panel, .tab, dialog { color: #ecedf0; font: 14px/1.3 "Segoe UI", system-ui, -apple-system, sans-serif; }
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
    .worth { display: inline-grid; place-items: center; min-width: 19px; height: 19px; border-radius: 10px; background: var(--go); color: #17181d; font-size: 12px; font-weight: 700; }
    .head { display: flex; align-items: start; gap: 4px; }
    .head div { flex: 1; } h2 { font-size: 15px; line-height: 1.25; font-weight: 600; } .left { color: #a4a7b3; font-size: 13px; }
    .icon { display: grid; place-items: center; padding: 5px; color: #b9bcc6; } .icon svg { display: block; }
    .cards { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
    .card { flex: 0 1 auto; min-height: 96px; display: flex; flex-direction: column; gap: 4px; }
    .shot { flex: 0 1 120px; min-height: 40px; position: relative; padding: 0; border-radius: 3px; overflow: hidden; outline: 1px solid #474a55; background: #000; }
    .shot:hover { outline: 2px solid #ecedf0; }
    .shot[aria-pressed="true"] { outline: 2px solid var(--go); }
    .shot img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
    .shot[aria-pressed="true"]::after { content: 'On screen'; position: absolute; left: 0; bottom: 0; padding: 1px 7px; background: var(--go); color: #17181d; font-size: 12px; font-weight: 700; border-radius: 0 3px 0 0; }
    .name b { font-weight: 600; }
    .points { display: flex; gap: 3px; }
    .points button { flex: 1; padding: 3px 0; background: #2b2d36; font-weight: 700; }
    .points button:hover { background: #3c3f4b; }
    .points button[aria-pressed="true"] { background: var(--go); color: #17181d; }
    .send { padding: 7px 8px; background: var(--go); color: #17181d; font-weight: 700; }
    .send:hover:not(:disabled) { background: color-mix(in srgb, var(--go), #fff 25%); }
    .send:disabled { background: #2b2d36; color: #9a9da8; }
    .send.is-in, .send.is-in:hover:not(:disabled) { background: none; color: #7fd68a; }
    .send.is-quiet, .none { background: #2b2d36; color: #ecedf0; font-weight: 600; }
    .send.is-quiet:hover:not(:disabled), .none:hover:not(:disabled) { background: #3c3f4b; }
    .none { padding: 4px 8px; } .none[aria-pressed="true"] { background: var(--go); color: #17181d; }
    .said { color: #a4a7b3; font-size: 13px; }
    .pages { margin-top: auto; padding-top: 4px; } .pages p { color: #a4a7b3; font-size: 13px; margin-bottom: 4px; }
    .pages div { display: grid; grid-template-columns: repeat(5, 1fr); gap: 1px; }
    .pages button { position: relative; padding: 2px 0; display: grid; justify-items: center; }
    .pages i { width: 24px; height: 24px; background: url(${up}assets/ui/nav.png) calc(var(--i) * -24px) 0 / auto 24px no-repeat; }
    .pages i.is-home { background: none; display: grid; place-items: center; }
    .pages button[aria-current] { background: #3c3f4b; }
    .pages button.is-in::after { content: '✓'; position: absolute; right: 0; bottom: -2px; color: #7fd68a; font-weight: 700; text-shadow: 0 0 2px #000, 0 0 2px #000; }
    .pages.is-all div { grid-template-columns: 1fr; } .pages.is-all button { display: flex; align-items: center; gap: 8px; padding: 5px 6px; text-align: left; } .pages.is-all button::after { position: static !important; margin-left: auto; }
    dialog { width: min(1000px, 100vw - 20px); max-width: none; max-height: calc(100dvh - 20px); margin: auto; padding: 0; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #474a55 transparent;
      pointer-events: auto; background: #17181d; border: 1px solid #474a55; border-radius: 6px; outline: 1px solid #000; box-shadow: 0 8px 40px rgb(0 0 0 / .6); }
    dialog::backdrop { background: rgb(0 0 0 / .6); }
    .ask { display: flex; flex-direction: column; gap: 14px; padding: 18px; }
    .ask .head { align-items: baseline; gap: 16px; } .ask h2 { flex: 1; font-size: 22px; } .ask .how { max-width: 72ch; font-size: 15px; line-height: 1.4; color: #c9cbd3; margin-top: -8px; }
    .tiles { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px 10px; }
    .tile { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
    .art { position: relative; display: flex; gap: 2px; height: 88px; border-radius: 3px; overflow: hidden; outline: 1px solid #474a55; background: #000; }
    .art img { flex: 1; min-width: 0; width: 0; height: 100%; object-fit: cover; object-position: top; }
    .tile.is-none .art img { opacity: .3; } .tile.is-said .art { outline: 2px solid var(--go); }
    .art span { position: absolute; left: 0; bottom: 0; padding: 1px 7px; background: var(--go); color: #17181d; font-size: 12px; font-weight: 700; border-radius: 0 3px 0 0; }
    .art em { position: absolute; right: 0; bottom: 0; padding: 1px 7px; background: #17181d; color: #7fd68a; font-size: 12px; font-style: normal; font-weight: 700; border-radius: 3px 0 0 0; } .art em.is-out { color: #ff9b8f; }
    .tile h3 { display: flex; align-items: center; gap: 5px; font-size: 14px; font-weight: 600; } .tile h3 i { flex: none; width: 24px; height: 24px; background: url(${up}assets/ui/nav.png) calc(var(--i) * -24px) 0 / auto 24px no-repeat; }
    .tile h3 i.is-home { background: none; display: grid; place-items: center; }
    .tile p { flex: 1; font-size: 13px; color: #a4a7b3; } .tile p b { color: #ecedf0; font-weight: 600; font-size: 14px; } .tile p span { display: block; }
    .acts { display: flex; gap: 4px; } .acts button { flex: 1; padding: 5px 4px; background: #2b2d36; font-weight: 600; white-space: nowrap; } .acts button:hover:not(:disabled) { background: #3c3f4b; }
    .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; } .foot .never { margin-right: auto; color: #b9bcc6; }
    .foot .send { padding: 9px 16px; } .bad { color: #ff9b8f; }
    @media (max-width: 760px) { .ask { padding: 12px; } .ask h2 { font-size: 19px; } .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .art { height: 76px; }
      .foot { position: sticky; bottom: 0; margin: 0 -12px -12px; padding: 10px 12px; background: #17181d; border-top: 1px solid #474a55; } .foot button { padding: 11px 12px; } .foot .send { flex: 1 1 100%; order: -1; } .acts button { padding: 9px 4px; } }
  </style><button type="button" class="tab" data-fold="" aria-expanded="false"></button><section class="panel" aria-label="Vote for the new looks"></section><dialog aria-label="Vote for the new looks"></dialog>`;
  const panel = root.querySelector('.panel'), tab = root.querySelector('.tab'), ask = root.querySelector('dialog');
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

  const HOW = 'Each page has new looks on offer. Try them, say which you prefer, then send your votes.';
  const icon = (/** @type {string} */ module) => PAGES[module][0] < 0 ? HOUSE : `<i style="--i:${PAGES[module][0]}"></i>`;
  const nameOf = (/** @type {string} */ module, /** @type {string} */ id) => id === NOW ? 'Current look' : esc(poll.modules[module][id]);
  const some = (/** @type {number} */ n, /** @type {string} */ thing) => n + ' ' + thing + (n === 1 ? '' : 's');

  // Asked for by the address: where the panel is folded by itself (a phone), it comes open.
  let shown = trying && /[?&]open(?=&|=|$)/.test(host.location.search), busy = false, said = '';
  /* Folded is the reader's choice and is kept; where the panel would cover the page it opens only when asked. */
  // The front page is laid out on the whole window: there it is the tab, and its looks are tried beside it.
  const over = () => narrow() || !open.includes(moduleNow()) || !trying && moduleNow() === 'home';
  const small = () => over() ? !shown : kept.small;

  function left() {
    const hours = (ends - Date.now()) / 36e5;
    return hours === Infinity ? '' : hours >= 48 ? Math.floor(hours / 24) + ' days left' : hours >= 2 ? Math.floor(hours) + ' hours left' : 'Last hours';
  }
  function draw() {
    const module = moduleNow(), ids = open.includes(module) ? looksOf(module) : [], folded = small(), cover = over();
    const away = !trying && inFight(), side = !folded && !cover;
    if (!trying) doc.documentElement.toggleAttribute('data-vote-side', side && !away);
    // Written on the node: a proposal's own sheet may speak of everything in the page.
    box.style.cssText = 'all: initial !important; ' + (away ? 'display: none !important;' : trying && side ? 'display: block !important; flex: none !important; height: 100% !important;'
      : 'display: block !important; position: fixed !important; inset: 0 0 0 auto !important; z-index: 1100 !important; pointer-events: none !important;');
    tab.hidden = !folded; panel.hidden = folded;
    const todo = open.filter(one => !opinion(one)).length;
    if (folded) {
      tab.innerHTML = (ids.length && !opinion(module) ? `<span class="worth">${ids.length - 1}</span>` : '') + `<span class="say">${ids.length ? 'New looks' : 'Vote for new looks'}</span>`;
      tab.title = todo ? todo + ' of ' + open.length + ' pages left to vote on' : open.some(unsent) ? 'Your votes are ready to send' : 'Your votes are in';
      return;
    }
    const points = kept.points[module] || {}, top = panel.scrollTop;
    const fold = `<button type="button" class="icon" data-fold="1" title="Fold to the side" aria-label="Fold to the side">${FOLD}</button>`;
    const pages = `<div class="pages${ids.length ? '' : ' is-all'}"><p>${open.length - todo} of ${open.length} pages done</p><div>${open.map(one =>
      `<button type="button" data-page="${one}" class="${opinion(one) ? 'is-in' : ''}" title="${PAGES[one][1]}" ${one === module ? 'aria-current="page"' : ''}>${icon(one)}${ids.length ? '' : PAGES[one][1]}</button>`).join('')}</div></div>`;
    panel.classList.toggle('is-list', !ids.length);
    const two = ids.length === 2, name = (/** @type {string} */ id) => nameOf(module, id);
    panel.innerHTML = !ids.length
      ? `<div class="head"><div><h2>Vote for the new looks</h2><p class="left">${left()}</p></div>${fold}</div>${pages}${onward(module)}`
      : `<div class="head"><div><h2>${two ? 'Which do you prefer?' : 'Rank these ' + ids.length + ' looks'}</h2><p class="left">${left()}</p></div>${fold}</div>
        <p class="said">Press a picture to see it on the page.${two ? '' : ' 1st is your favourite.'}</p>
        <div class="cards">${ids.map(id => `<div class="card">
          <button type="button" class="shot" data-wear="${id}" aria-pressed="${id === (trying ? on.id : NOW)}" title="See ${name(id)}"><img src="${up}looks/shots/${module}-${id}.webp" alt="See ${name(id)}" width="480" height="300"></button>
          <div class="name"><b>${name(id)}</b></div>
          <div class="points" role="group" aria-label="Your place for ${name(id)}">${two ? `<button type="button" data-give="${id}2" aria-pressed="${points[id] === 2}">I prefer this one</button>`
    : ids.map((_, i) => `<button type="button" data-give="${id}${ids.length - i}" aria-pressed="${points[id] === ids.length - i}">${PLACES[i]}</button>`).join('')}</div></div>`).join('')}</div>
        <button type="button" class="none" data-none="${module}" aria-pressed="${Boolean(kept.none[module])}">No opinion</button>
        ${onward(module)}${pages}`;
    panel.scrollTop = top;
  }

  /** Where to go from a page: the next one left to do, or the window that sends. @param {string} module */
  function onward(module) {
    const at = open.indexOf(module), next = [...open.slice(at + 1), ...open.slice(0, Math.max(0, at))].find(one => !opinion(one)), ready = open.some(unsent), all = open.every(opinion);
    return (next ? `<button type="button" class="send${at >= 0 && !opinion(module) ? ' is-quiet' : ''}" data-page="${next}">Next: ${PAGES[next][1]}</button>` : '')
      + (ready || !next ? `<button type="button" class="send${next ? ' is-quiet' : ready || !all ? '' : ' is-in'}" data-ask ${ready || all ? '' : 'disabled'}>${ready || !all ? 'Check and send' : 'Votes sent'}</button>` : '');
  }

  /* ---------------- the window with every choice, from which they are sent ---------------- */
  function review() {
    const rest = open.filter(one => !opinion(one)), ready = open.filter(unsent), votes = ready.filter(one => opinion(one) !== '-').length, begun = rest.length < open.length, out = open.some(refused);
    const tile = (/** @type {string} */ module) => {
      const order = opinion(module), ids = looksOf(module), ranked = order !== '' && order !== '-', sent = ranked && !unsent(module);
      const art = ranked ? [order[0]] : order ? [NOW] : ids.filter(id => id !== NOW);
      return `<div class="tile ${ranked ? 'is-said' : order ? 'is-none' : ''}">
        <div class="art">${art.map(id => `<img src="${up}looks/shots/${module}-${id}.webp" alt="">`).join('')}${ranked ? `<span>${ids.length === 2 ? 'Preferred' : PLACES[0]}</span>` : ''}${!sent ? '' : refused(module) ? '<em class="is-out">Not counted</em>' : '<em>Sent</em>'}</div>
        <h3>${icon(module)}${PAGES[module][1]}</h3>
        <p>${!order ? some(ids.length - 1, 'new look') : !ranked ? 'No opinion'
    : `<b>${nameOf(module, order[0])}</b>` + (ids.length > 2 ? [...order].slice(1).map((id, i) => `<span>${PLACES[i + 1]} ${nameOf(module, id)}</span>`).join('') : '')}</p>
        <div class="acts"><button type="button" data-page="${module}">${ranked ? 'Change' : 'Vote'}</button>${order ? '' : `<button type="button" data-none="${module}">No opinion</button>`}</div></div>`;
    };
    const send = ready.length ? `<button type="button" class="send${rest.length ? ' is-quiet' : ''}" data-send ${busy ? 'disabled' : ''}>${busy ? 'Sending' : votes ? 'Send my ' + some(votes, 'vote') : 'Finish'}</button>` : '';
    const top = ask.scrollTop;
    ask.innerHTML = `<div class="ask"><div class="head"><h2>${!begun ? 'Help choose the new looks' : rest.length ? some(rest.length, 'page') + ' left to vote on' : ready.length ? 'Your final choices' : out ? 'Some votes were not counted' : 'Thank you, your votes are in'}</h2><p class="left">${left()}</p></div>
      <p class="how">${rest.length ? HOW : ready.length ? 'Change what you like, then send.' : out ? 'Someone on your connection had already voted for those pages.' : 'You can still change them until the vote closes.'}</p>
      ${said ? `<p class="bad" role="status">${said}</p>` : ''}
      <div class="tiles">${open.map(tile).join('')}</div>
      <div class="foot">${rest.length || ready.length ? kept.quiet ? '' : '<button type="button" class="never" data-never title="The vote stays on the right side of every page">Don’t ask me again</button>' : ''}
        <button type="button" data-later>${rest.length || ready.length ? 'Later' : 'Close'}</button>${send}${rest.length ? `<button type="button" class="send" data-page="${rest[0]}">${begun ? 'Next: ' + PAGES[rest[0]][1] : 'Start'}</button>` : ''}</div></div>`;
    if (!ask.open) { ask.showModal(); const first = ask.querySelector('.foot .send:last-child'); if (first) first.focus({ preventScroll: true }); }
    ask.scrollTop = top;
  }
  /** The front page, the first time each day, while a page is still without a sent choice. */
  function greet() {
    const today = new Date().toDateString();
    if (trying || kept.quiet || kept.day === today || moduleNow() !== 'home' || open.every(module => kept.cast[module])) return;
    kept.day = today; keep(); review();
  }
  /** To a page and its looks, the panel out. On the front page and on a phone it has no room of its own: there it is the page that tries them. @param {string} module */
  function go(module) {
    kept.small = false; keep();
    if (ask.open) ask.close();
    if (!trying && module !== 'home' && !narrow()) { host.location.hash = hashOf(module); draw(); return; }
    host.location.href = (trying ? '' : 'looks/') + 'try.html?look=' + module + '-' + NOW + '&open';
  }

  /* A fight in the Training Ground has the whole screen. */
  function inFight() {
    const frame = doc.querySelector('.training-overlay iframe');
    try { return Boolean(frame && frame.contentDocument.querySelector('canvas')); } catch (e) { return false; }
  }

  async function send() {
    if (busy) return;
    busy = true; said = ''; review();
    await Promise.all(open.filter(unsent).map(async module => {
      const order = opinion(module), before = kept.cast[module] || '';
      // No opinion is nothing to count: the service hears of it only to take a vote back.
      if (order === '-' && !/^[a-z]/.test(before)) { kept.cast[module] = order; return; }
      try {
        const answer = await host.fetch(service + '/vote', { method: 'POST', body: JSON.stringify({ poll: poll.poll, module, voter: kept.voter, order: order === '-' ? [] : [...order] }) });
        const error = answer.ok ? '' : (await answer.json()).error;
        if (!error) kept.cast[module] = order;
        else if (error === 'address') kept.cast[module] = '!' + order;
        else said = error === 'closed' ? 'This vote is over.' : 'Some votes were not taken. Try again later.';
      } catch (e) { said = 'Some votes did not go through. Check the connection and send again.'; }
    }));
    busy = false; keep(); draw(); review();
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

  /** The reader's Style colour, for the panel here as on the site. @param {any} frame */
  const wearColour = frame => doc.documentElement.style.setProperty('--ui-hi', frame.contentDocument.documentElement.style.getPropertyValue('--ui-hi') || '233 180 76');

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
        const ready = () => { if (!frame.isConnected) return; if (moduleOf(frame.contentDocument) === on.module || Date.now() - from > 5000) { frame.dataset.there = ''; wearColour(frame); host.setTimeout(bring, 120); } else host.setTimeout(ready, 60); };
        ready();
      }, { once: true });
      doc.getElementById('stage').append(frame);
      if (frames.length === 1) bring();
    }
    const to = new host.URL(host.location.href);
    to.searchParams.set('look', on.module + '-' + id); to.searchParams.delete('open');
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
    if (event.target === ask) { ask.close(); return; }
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const module = moduleNow(), data = button.dataset;
    if ('wear' in data) {
      if (!trying) { if (data.wear !== NOW) host.location.href = 'looks/try.html?look=' + module + '-' + data.wear; return; }
      if (narrow()) shown = false;
      if (data.wear !== on.id) show(data.wear);
    }
    if ('page' in data) { go(data.page); return; }
    if ('ask' in data) { said = ''; review(); return; }
    if ('send' in data) { send(); return; }
    if ('never' in data) { kept.quiet = true; keep(); }
    if ('never' in data || 'later' in data) { ask.close(); return; }
    if ('fold' in data) { shown = !data.fold; if (!over()) { kept.small = Boolean(data.fold); keep(); } }
    if ('none' in data) {
      if (kept.none[data.none]) delete kept.none[data.none]; else { kept.none[data.none] = true; delete kept.points[data.none]; }
      keep();
      if (ask.open) review();
    }
    if ('give' in data) {
      const points = kept.points[module] = kept.points[module] || {};
      delete kept.none[module];
      give(looksOf(module), points, data.give[0], Number(data.give.slice(1)));
      keep();
    }
    draw();
    // Drawn again: the keyboard stays where it was.
    const again = Object.keys(data)[0], back = 'fold' in data ? (data.fold ? tab : panel.querySelector('[data-fold]')) : again && ((ask.open ? ask : panel).querySelector(`[data-${again}="${data[again]}"]`) || ask.querySelector(`[data-page="${data[again]}"]`));
    if (back) back.focus({ preventScroll: true });
  });
  // The page's own keys (search, Escape out of a layer) are not for the vote.
  root.addEventListener('keydown', (/** @type {any} */ event) => event.stopPropagation());
  host.addEventListener('resize', draw);

  if (trying) {
    if (!open.includes(on.module) || !poll.modules[on.module][on.id]) { leave(''); return; }
    doc.body.append(box);
    show(on.id);
    host.setInterval(follow, 300);
    return;
  }
  doc.body.append(box);
  draw();
  let last = moduleNow();
  const moved = () => { const now = moduleNow(); if (now !== last) { last = now; shown = false; draw(); greet(); } };
  new host.MutationObserver(moved).observe(doc.body, { attributes: true, attributeFilter: ['data-page', 'class'], childList: true });
  // A fight in the Training Ground begins and ends without telling this page.
  let fight = false;
  host.setInterval(() => { const now = moduleNow() === 'training' && inFight(); if (now !== fight) { fight = now; draw(); } }, 700);
  let to = '';
  try { to = host.sessionStorage.getItem(STORE) || ''; host.sessionStorage.removeItem(STORE); } catch (e) { /* the front page, then */ }
  host.addEventListener('load', () => { if (to) host.location.hash = to; else greet(); });
})();
