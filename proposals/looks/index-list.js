/*
 * The lists of the Index on one screen, for its three proposals.
 *
 * On a computer nothing scrolls: the page is let draw the whole of its list at once, and
 * the list is then either a sheet (every kind side by side with its first things, and
 * "+80" that opens it) or one kind at a time, turned by whole pages (Look.pages), with
 * the kinds beside it. The lines and tiles stay the page's own nodes, with their
 * handlers; the ones not on screen wait here. A phone keeps the page's own list.
 *
 *   IndexList({ sheet, sizes, nav, page })
 *     sheet   true: a sheet each time there are several kinds; false: only when all of it fits
 *     sizes   (view, kinds, family) => the cells to try, largest first: { w, h, px, says }, px the
 *             picture's side, says 'name' (under it), 'line' (beside it) or nothing: then no picture is shown twice
 *     nav     where the kinds go: (nav, root) => ...; default: over the list
 *     page    (box, live) => ... once the lines of a kind are in their box, before they are measured
 *     whole   so many things or fewer are shown together, not kind by kind, until one is chosen
 *     grow    how much larger (--il) the things may stand when a kind is short enough: the most that still fits
 *     fill    the lines are spread over the whole height (--h), and a short kind has the height of a full page
 */
(function () {
  'use strict';
  const desk = matchMedia('(min-width: 761px)'), frame = () => new Promise(requestAnimationFrame);
  const LINES = '.ixb-row, .ixb-tile', ART = '.ixb-art, .ixb-pic, .ixb-glyph', number = text => Number(String(text).replace(/\D/g, '')) || 0;
  const asked = () => new URLSearchParams(location.hash.split('?')[1] || '');
  const nav = id => { const p = asked(); for (const k of ['s', 'by', 'open', 'wide']) p.delete(k); if (id) p.set('s', id); location.hash = '#index?' + p; };

  /*
   * The page draws a few hundred lines, then more when its mark comes in sight: the mark blinks until all are there.
   * The same watch is kept here, called right after the page's: seen three times with nothing more drawn, the list is whole.
   * Counting frames is not enough, a busy machine draws several before it calls the watches.
   */
  const some = list => list.querySelectorAll(LINES).length;
  async function whole(mark, list) {
    const mid = document.getElementById('ixbMid'), total = number((mid.querySelector('.ixb-count') || {}).textContent.split(' of ')[0]);
    let seen = 0;
    const eye = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) seen++; }, { root: getComputedStyle(mid).overflowY === 'visible' ? null : mid, rootMargin: '600px' });
    eye.observe(mark);
    try {
      for (let was = -1, since = 0; ;) {
        const now = some(list);
        if (now === total) return true;
        if (now !== was) { was = now; seen = 0; since = performance.now(); } else if (seen > 2 || performance.now() - since > 2000) return true;
        mark.style.display = mark.style.display ? '' : 'none';
        await frame();
        if (!mark.isConnected) return false;
      }
    } finally { eye.disconnect(); mark.style.display = ''; }
  }

  /* A family's kinds, from the page's own menu. Gear's stand under hands that fold: they are opened, read and shut again. */
  const known = new Map();
  document.addEventListener('realmindex:realmeye', () => known.clear());
  function kindsOf(fam) {
    if (known.has(fam)) return known.get(fam);
    const rail = document.getElementById('ixbRail'), hand = h => { const one = rail.querySelector('.ixb-hand[data-hand="' + h + '"]'); if (one) one.click(); };
    const shut = [...new Set([...rail.querySelectorAll(".ixb-fams .ixb-hand[data-hand]:not(.is-open)")].map(one => one.dataset.hand))];
    shut.forEach(hand);
    const all = [...rail.querySelectorAll('.ixb-fams .ixb-subs [data-s]')].map(one => ({ id: one.dataset.s, title: (one.querySelector('span:not(.ixb-art):not(.ixb-glyph)') || one.firstChild).textContent.trim(),
      count: number(one.querySelector('small').textContent), pic: one.querySelector(ART) }));
    shut.forEach(hand);
    // The page gives the abilities no picture of their own: the first of them, cut from the sheet the others are on.
    const bare = all.find(k => k.id === 'abilities' && !k.pic), like = all.find(k => k.pic && k.pic.style.backgroundPosition), index = RealmIndex.data();
    const one = bare && like && index && index.slots[4] && index.all.get(index.slots[4][1]);
    if (one && one.art) {
      const [x, y, w, h] = one.art, pic = like.pic.cloneNode(true), zoom = (parseFloat(like.pic.style.width) || 14) / Math.max(w, h);
      Object.assign(pic.style, { width: w * zoom + 'px', height: h * zoom + 'px', backgroundSize: index.sheet.wide * zoom + 'px ' + index.sheet.tall * zoom + 'px', backgroundPosition: -x * zoom + 'px ' + -y * zoom + 'px' });
      bare.pic = pic;
    }
    known.set(fam, all);
    return all;
  }

  /*
   * The sheet: the kinds in their order on so many lines, each line as wide as the window.
   * A kind that needs little room gets just that, the long ones share what is left, and of
   * all the ways to cut the lines the one that shows the most is kept.
   */
  function plan(kinds, W, H, size, edge) {
    let best = null;
    const faces = kinds.map(g => size.says ? g.rows : g.faces || (g.faces = [...new Map(g.rows.map(row => [cut(row), row])).values()]));
    // Cells it could fill: its things, and one for "+80" when some are not shown.
    const full = faces.map((all, i) => all.length + (all.length < kinds[i].rows.length ? 1 : 0));
    const least = kinds.map(g => Math.max(2, Math.ceil((g.title.length * 9 + 60) / size.w)));
    for (let lines = 1; lines <= Math.min(6, kinds.length); lines++) {
      const deep = Math.floor((H / lines - edge.y) / size.h);
      if (deep < 1) break;
      const line = (from, to) => {
        const all = kinds.slice(from, to), need = all.map((g, i) => Math.max(least[from + i], Math.ceil(full[from + i] / deep)));
        let room = Math.floor((W - edge.x * all.length) / size.w);
        const cols = need.map(() => 0), order = need.map((n, i) => i).sort((a, b) => need[a] - need[b]);
        order.forEach((i, at) => { cols[i] = Math.min(need[i], Math.floor(room / (order.length - at))); room -= cols[i]; });
        if (cols.some((c, i) => c < least[from + i])) return null;
        const shown = all.map((g, i) => full[from + i] <= cols[i] * deep ? faces[from + i].length : cols[i] * deep - 1);
        return { cols, shown, worth: shown.reduce((sum, n, i) => sum + Math.sqrt(n) - (cols[i] * deep - n) * .12, 0), fits: shown.every((n, i) => n === all[i].rows.length) };
      };
      const way = Array.from({ length: lines + 1 }, () => []);
      way[0][0] = { worth: 0, fits: true, cut: [] };
      for (let l = 1; l <= lines; l++) for (let to = l; to <= kinds.length; to++) for (let from = l - 1; from < to; from++) {
        const was = way[l - 1][from], here = was && line(from, to);
        if (here && (!way[l][to] || was.worth + here.worth > way[l][to].worth)) way[l][to] = { worth: was.worth + here.worth, fits: was.fits && here.fits, cut: [...was.cut, { from, to, ...here }] };
      }
      const end = way[lines][kinds.length];
      if (end && (!best || (end.fits && !best.fits) || (end.fits === best.fits && end.worth > best.worth + .01))) best = { ...end, deep, faces };
    }
    return best;
  }

  // Which cut of which sheet a line's picture is, whatever its size on screen.
  const cut = row => { const one = row.querySelector(ART); return !one ? row : one.src || (one.style.backgroundImage ? one.style.backgroundPosition.split(' ').map(x => (parseFloat(x) / parseFloat(one.style.backgroundSize)).toFixed(4)) + one.style.backgroundImage : one.textContent || one); };

  window.IndexList = function (look) {
    const places = new Map();
    let live = null, want = '', menu = null;

    function start(root, list) {
      const fam = root.dataset.fam, p = asked(), here = p.get('s') || '', by = root.querySelector('[data-by]');
      const view = list.querySelector('.ixb-walls') ? 'wall' : 'rows', narrowed = Boolean(root.querySelector('.ixb-tools .ixb-clear'));
      const even = list.querySelector('.ixb-board, .ixb-evgrid');
      let over = null;
      if (even && even.matches('.ixb-board')) { over = even.cloneNode(false); over.append(even.firstElementChild); }
      const groups = even ? [{ title: '', rows: [...even.children], count: even.childElementCount, box: even }] : [...list.querySelectorAll('[data-grp]')].map(box => {
        const head = box.previousElementSibling, title = head && head.matches('.ixb-grp') ? head.firstChild.textContent.trim() : '';
        const rows = [...box.children];
        // What the heading said is said by the line itself: its tier, or in a search what it is.
        for (const row of rows) if (title && row.matches('.ixb-row')) {
          const end = row.querySelector('.ixb-end');
          if (/^(UT|ST)$/.test(title) && end && !end.querySelector('.ixb-tier')) end.insertAdjacentHTML('beforeend', '<span class="ixb-tier is-' + title.toLowerCase() + '">' + title + '</span>');
          if (!fam && !row.querySelector('.ixb-kind, .ixb-sub-l')) row.children[1].insertAdjacentHTML('afterbegin', '<span class="ixb-kind">' + title + '</span>');
        }
        return { title, rows, count: rows.length, box, pic: rows[0] && rows[0].querySelector(ART) };
      });
      const kinds = fam ? kindsOf(fam) : [], sections = !by || by.value === 'section', own = Boolean(fam) && groups.length > 1 && !(here && !p.get('by'));
      let entries = [], many = '';
      const ofAll = () => number(document.querySelector('#ixbRail .ixb-fam[data-f="' + fam + '"] small').textContent);
      if (kinds.length > 1 && here && !p.get('by')) {
        const on = kinds.some(k => k.id === here) ? here : 'abilities';
        entries = kinds.map(k => ({ ...k, count: narrowed ? '' : k.count, on: k.id === on, go: () => nav(k.id) }));
        many = narrowed ? '' : ofAll();
      } else if (kinds.length > 1 && !here && sections) {
        for (const k of kinds) { const g = groups.find(x => x.title === k.title); if (g) { g.pic = k.pic = k.pic || g.pic; g.go = () => nav(k.id); if (!narrowed) g.count = k.count; } entries.push({ ...k, count: g ? g.count : 0, group: g, go: () => nav(k.id) }); }
        many = narrowed ? '' : ofAll();
      } else if (own) entries = groups.map(g => ({ title: g.title, count: g.count, pic: g.pic, group: g, go: () => pick(g) }));
      for (const g of groups) g.go = g.go || (() => pick(g));
      const box = groups[0].box, all = groups.flatMap(g => g.rows);
      const key = () => { const q = asked(); q.delete('open'); q.delete('wide'); return q + '|' + (live.pick ? live.pick.title : ''); };
      live = { root, list, fam, view, even, over, groups, entries, own, all, many: many || all.length, here, key, box, pick: null, whole: want === '*' };
      want = '';
      const kept = live.own && groups.find(g => g.title === places.get('pick|' + asked().get('f') + (by ? by.value : '')));
      if (kept && !sections) live.pick = kept;
      root.classList.add('il-on');
      list.replaceChildren();
      box.addEventListener('scroll', () => {
        if (!live || live.box !== box || list.at !== list.clientWidth + 'x' + list.clientHeight) return;   // its width has just changed: draw() comes
        const page = Math.round(box.scrollTop / Math.max(1, box.clientHeight));
        places.set(live.key(), page); live.held = (live.shown ? live.shown.rows : live.all)[page * live.per * live.cols];
      }, { passive: true });
      box.addEventListener('focusin', event => requestAnimationFrame(() => show(event.target.closest(LINES))));
      new ResizeObserver(() => requestAnimationFrame(() => { if (live && live.list === list && list.isConnected && list.at !== list.clientWidth + 'x' + list.clientHeight) draw(true); })).observe(list);
      draw();
    }

    function pick(group) {
      live.pick = group; live.whole = !group && !look.sheet;
      const by = live.root.querySelector('[data-by]');
      places.set('pick|' + asked().get('f') + (by ? by.value : ''), group ? group.title : '');
      draw();
    }

    function draw(again) {
      document.querySelectorAll('.il-types').forEach(one => one.remove());
      const { root, list, groups, own } = live, W = list.clientWidth, H = list.clientHeight;
      if (!W || !H) return;
      list.at = W + 'x' + H;
      const open = asked().get('open');
      for (const row of live.all) row.classList.toggle('is-on', Boolean(open) && (row.dataset.pick === open || Boolean(row.querySelector('[data-pick="' + CSS.escape(open) + '"]'))));
      let sheet = null;
      if (own && !live.pick && !live.whole) {
        for (const size of look.sizes(live.view, groups.length, live.fam)) {
          const one = plan(groups, W, H, size, look.edge);
          if (one && (one.fits || look.sheet)) { sheet = { ...one, size }; if (one.fits) break; }
        }
      }
      const auto = own && !sheet && !live.pick && !live.whole && live.all.length > (look.whole || 0);
      live.shown = live.pick || (auto && ((open && groups.find(g => g.rows.some(r => r.classList.contains('is-on')))) || groups[0])) || null;
      types(sheet);
      root.classList.toggle('il-sheeted', Boolean(sheet));
      if (sheet) lay(sheet); else turn(again);
    }

    /* The kinds: a picture, a name and how many. Too many of them, or no room: a menu. */
    function types(sheet) {
      const { root, entries } = live;
      if (entries.length < 2 || (sheet && !look.nav)) return;
      const total = { title: 'All', count: live.many, all: true, on: !live.shown && !live.here, go: () => { if (live.here) { want = look.sheet ? '' : '*'; nav(''); } else pick(null); } };
      const all = [total, ...entries], on = e => e.on || (e.group && e.group === live.shown);
      let bar;
      if (entries.length > 24 || (!look.nav && root.clientWidth < 700)) {
        bar = Look.el('<nav class="il-types is-menu" aria-label="Kinds"><select aria-label="Kinds"></select></nav>');
        bar.firstChild.append(...all.map((e, i) => { const one = new Option(e.title + (e.count === '' ? '' : ', ' + e.count.toLocaleString('en')), i, false, on(e)); one.disabled = !e.count && e.count !== ''; return one; }));
        bar.firstChild.addEventListener('change', event => { event.stopPropagation(); all[event.target.value].go(); });
      } else {
        bar = Look.el('<nav class="il-types" aria-label="Kinds"></nav>');
        for (const e of all) {
          const one = Look.el('<button type="button" class="il-type"><span class="il-pic"></span><b></b><small></small></button>');
          one.children[1].textContent = e.title.replace(/–/g, '\u2060–\u2060'); one.children[2].textContent = e.count === '' ? '' : e.count.toLocaleString('en');
          if (!e.pic) one.firstChild.remove(); else { const pic = e.pic.cloneNode(true); pic.style.zoom = 32 / (parseFloat(e.pic.style.width) || 28); one.firstChild.append(pic); }
          one.classList.toggle('is-all', Boolean(e.all));
          if (on(e)) { one.classList.add('is-on'); one.setAttribute('aria-current', 'true'); }
          one.disabled = !e.count && e.count !== '';
          one.addEventListener('click', event => { event.stopPropagation(); e.go(); });
          bar.append(one);
        }
      }
      menu = bar; bar.classList.toggle('is-many', entries.length > 13);
      if (look.nav) look.nav(bar, root); else live.list.before(bar);
      // The kinds took their room from the list.
      live.list.at = live.list.clientWidth + 'x' + live.list.clientHeight;
    }

    function lay(sheet) {
      const { list, groups } = live, { size, deep } = sheet;
      drop();
      list.classList.remove('il-one'); list.classList.add('il-sheet'); list.classList.toggle('is-named', size.says === 'name'); list.classList.toggle('is-lines', size.says === 'line');
      list.style.setProperty('--w', size.w + 'px'); list.style.setProperty('--h', size.h + 'px'); list.style.setProperty('--px', size.px);
      list.replaceChildren(...sheet.cut.map(({ from, to, cols, shown }) => {
        const line = Look.el('<div class="il-line"></div>');
        for (let i = from; i < to; i++) {
          const g = groups[i], n = shown[i - from], light = Look.el('<section class="il-light"><button type="button" class="il-name"><b></b><small></small></button><div></div></section>');
          light.style.flexGrow = cols[i - from]; light.style.setProperty('--deep', deep);
          light.querySelector('b').textContent = g.title; light.querySelector('small').textContent = g.count.toLocaleString('en');
          light.firstChild.addEventListener('click', event => { event.stopPropagation(); g.go(); });
          const cells = light.lastChild;
          cells.className = live.view === 'wall' ? 'ixb-walls' : 'ixb-rows'; cells.style.gridTemplateColumns = 'repeat(' + cols[i - from] + ', minmax(0, 1fr))';
          cells.append(...sheet.faces[i].slice(0, n));
          if (n < g.rows.length) {
            const more = Look.el('<button type="button" class="il-more"></button>');
            more.textContent = '+' + (g.count - n).toLocaleString('en'); more.setAttribute('aria-label', g.title + ', all ' + g.count);
            more.addEventListener('click', event => { event.stopPropagation(); g.go(); });
            cells.append(more);
          }
          line.append(light);
        }
        return line;
      }));
      // One stop of the Tab key, as in the page's own list.
      const lines = [...list.querySelectorAll('[data-pick]')]; lines.forEach((one, i) => { one.tabIndex = i ? -1 : 0; });
      if (look.laid) look.laid(list);
    }

    const drop = () => document.querySelectorAll('#ixbMid .ixb-right > .look-pages').forEach(one => { one.hidden = true; });

    function turn(again) {
      const { list, box } = live, rows = live.shown ? live.shown.rows : live.all;
      list.classList.remove('il-sheet', 'is-named', 'is-lines'); list.classList.add('il-one');
      const old = box.querySelector('.il-end'); if (old) old.remove();
      if (box.childElementCount !== rows.length || box.firstElementChild !== rows[0]) { box.replaceChildren(...rows); box.scrollTop = 0; }
      if (live.over) { if (box.parentNode !== list) list.replaceChildren(live.over, box); }
      else if (box.parentNode !== list || list.childElementCount > 1) list.replaceChildren(box);
      if (look.page) look.page(box, live);
      box.style.height = ''; box.style.removeProperty('--h');
      // The classes, the events: as many lines as fit, all as high as the highest needs, and the window filled.
      if (live.even) {
        const high = list.clientHeight - (box.getBoundingClientRect().top - list.getBoundingClientRect().top);
        box.style.gridAutoRows = 'auto'; box.style.alignItems = 'start'; box.classList.add('il-tall');
        const tall = Math.max(...rows.map(one => Math.ceil(one.getBoundingClientRect().height + (parseFloat(getComputedStyle(one).marginBottom) || 0)))), tops = new Set(rows.map(one => Math.round(one.getBoundingClientRect().top))).size;
        box.style.gridAutoRows = Math.max(Math.min(tall, high), Math.floor(high / Math.max(1, Math.min(tops, Math.floor(high / tall))))) + 'px'; box.style.alignItems = ''; box.classList.remove('il-tall');
      }
      let row, room, per, lines, pages;
      for (const size of live.even || rows.length > 400 ? [1] : [...(look.grow || []), 1]) {
        box.style.setProperty('--il', size);
        const first = rows[0].getBoundingClientRect(), last = rows[rows.length - 1].getBoundingClientRect();
        row = first.height + (live.even ? parseFloat(getComputedStyle(rows[0]).marginBottom) || 0 : 0);
        room = Math.floor(list.clientHeight - (box.getBoundingClientRect().top - list.getBoundingClientRect().top));
        per = Math.max(1, Math.floor(room / row)); lines = Math.max(1, Math.round((last.bottom - first.top) / row)); pages = Math.ceil(lines / per);
        if (pages < 2 && first.right <= box.getBoundingClientRect().right + 1) break;
      }
      if (look.fill && !live.even) { row = Math.floor(room / per); box.style.setProperty('--h', row + 'px'); }
      live.per = per; live.row = row; live.cols = Math.max(1, Math.round(rows.length / lines));
      box.style.height = (look.fill && !live.even ? per : Math.min(per, lines)) * row + 'px';
      if (pages > 1 && pages * per > lines) box.append(Look.el('<i class="il-end" aria-hidden="true" style="grid-row: span ' + (pages * per - lines) + '"></i>'));
      const right = live.root.querySelector('.ixb-right');
      Look.pages(box, { bar: right });
      // Another kind starts at its first page; one seen before, where it was read to; and an open thing is on the page shown.
      const open = rows.find(one => one.classList.contains('is-on')), on = open || (again && rows.includes(live.last) && live.last);
      live.last = open;
      if (on) show(on); else if (again && live.held && live.held.parentNode === box) show(live.held); else leaf(places.get(live.key()) || 0);
      const now = box.querySelector('[data-pick][tabindex="0"]'), to = on || rows[0];
      if (now && now !== to) now.tabIndex = -1;
      to.tabIndex = 0;
    }

    /* To a page, by the two arrows themselves: they keep their own count. */
    function leaf(page) {
      const { box } = live, bar = [...document.querySelectorAll('#ixbMid .ixb-right > .look-pages')].at(-1);
      if (!bar || bar.hidden) return;
      const [back, , on] = bar.children, now = () => Math.round(box.scrollTop / Math.max(1, box.clientHeight));
      box.scrollTop = now() * box.clientHeight;
      for (let guard = 0; guard < 200 && now() !== page; guard++) { const was = box.scrollTop; (now() < page ? on : back).onclick(); if (box.scrollTop === was) break; }
    }
    function show(line) {
      const { box, row, per } = live;
      if (!line || line.parentNode !== box) return;
      leaf(Math.floor(Math.round((line.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop) / row) / per));
    }

    /* Another width: a phone takes the page's own list back. */
    desk.addEventListener('change', () => {
      if (desk.matches || !live) return;
      const { list, groups, root } = live;
      if (live.even) { live.even.style.cssText = ''; if (live.over) live.even.prepend(live.over.firstElementChild); }
      for (const g of groups) if (live.even) g.whole = live.even; else { const box = document.createElement('div'); box.className = live.view === 'wall' ? 'ixb-walls' : 'ixb-rows'; box.append(...g.rows); g.whole = box; }
      list.classList.remove('il-one', 'il-sheet', 'is-named', 'is-lines'); root.classList.remove('il-on', 'il-sheeted');
      document.querySelectorAll('.il-types, #ixbMid .look-pages').forEach(one => one.remove());
      list.replaceChildren(...groups.flatMap(g => [...(g.title ? [Look.el('<div class="ixb-grp">' + g.title.replace(/&/g, '&amp;') + ' <small>' + g.count + '</small></div>')] : []), g.whole]));
      live = null;
    });

    Look.keep('#ixbMid', root => {
      const mark = root.querySelector('#ixbSentinel'), list = root.querySelector('#ixbList');
      if (mark && mark.seen) return;
      root.classList.remove('il-wait', 'il-on', 'il-sheeted');
      document.querySelectorAll('.il-types').forEach(one => one.remove());
      live = null;
      if (!mark || !desk.matches) return;
      mark.seen = true;
      if (!list.querySelector('[data-grp], .ixb-board, .ixb-evgrid')) return;                 // nothing found
      if (look.dress) look.dress(root);
      if (some(list) < 240) { start(root, list); return; }
      root.classList.add('il-wait');
      whole(mark, list).then(done => { if (!done) return; if (look.dress) look.dress(root); root.classList.remove('il-wait'); start(root, list); });
    });
    // The menu at the side is written again by the page: the kinds go back to their place in it.
    if (look.nav) Look.keep('#ixbRail', () => { if (live && live.entries.length > 1 && menu && !menu.isConnected) look.nav(menu, live.root); });
    // Back, or a card shut from elsewhere: the list is the same, what is open in it is not.
    addEventListener('hashchange', () => requestAnimationFrame(() => { if (live && live.list.isConnected && live.list.classList.contains('il-one')) show(live.box.querySelector('.is-on')); }));
  };
})();
