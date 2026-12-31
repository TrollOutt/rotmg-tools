/*
 * The Poster: the update's own place behind the page, and its creatures standing on the plates one reads.
 * The place keeps its colours; the rock round it, the letters and the plates are in the reader's.
 */
(function () {
  'use strict';
  const load = src => new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });
  const SHEET = 1024, noise = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  /* Where an update happens, by the words it uses: a ground of the realm, and a wall for its cave. */
  const PLACES = [
    { of: /frost|frozen|ice|snow|winter|oryxmas/i, ground: 'runic-tundra', wall: [800, 1218, 8, 8], night: 'rgb(12 22 44 / .58)', lights: ['#3a5c96', '#2a4377', '#1e2f59'], falls: true },
    { of: /fung|mushroom|forest|bloom|spring/i, ground: 'mid-forest', night: 'rgb(16 26 40 / .5)', lights: ['#3d6b4a', '#2b4c39', '#1d3429'] },
    { of: /hell|fire|flame|blood|demon|vampire/i, ground: 'sanguine-forest', night: 'rgb(30 10 14 / .5)', lights: ['#8a3240', '#5f2333', '#3c1828'] },
    { of: /sea|ocean|pirate|summer|beach/i, ground: 'beach', night: 'rgb(18 28 66 / .5)', lights: ['#2f7391', '#22526e', '#18384f'] },
    { of: /./, ground: 'high-forest', night: 'rgb(10 10 14 / .5)' }];
  /* A place no word names is lit in the reader's own colour. */
  const lightsOf = p => p.lights || [Look.tone('--g90'), Look.tone('--g66'), Look.tone('--g46')];
  let sheet = null, ground = {}, told = '', cast = [], read = [], place = PLACES[4], again = () => {};
  load('assets/index/sheet.png').then(i => { sheet = i; again(); });
  document.fonts.ready.then(() => again());

  function artOf(span) {
    if (!span || !/sheet\.png/.test(span.style.backgroundImage)) return null;
    const z = parseFloat(span.style.backgroundSize) / SHEET, p = span.style.backgroundPosition.split(' ').map(parseFloat);
    return [-p[0] / z, -p[1] / z, parseFloat(span.style.width) / z, parseFloat(span.style.height) / z].map(Math.round);
  }
  /* The creatures the update's text names, and the pictures of its chapters. */
  function company(app) {
    const lede = app.querySelector('.pm-lede'), title = app.querySelector('.pm-title'), tales = [...app.querySelectorAll('.pw-tale[data-tale]')];
    if (!lede && !tales.length) return;
    const text = [title, lede, ...tales].map(t => t ? t.textContent : '').join(' . '), low = text.toLowerCase(), got = new Map();
    if (text === told) return;
    let all = null;
    try { all = RealmIndex.data().all; } catch (e) { all = null; }
    if (all) for (const r of all.values()) {
      if (r.kind !== 'enemy' || !r.art || r.art[2] < 16 || /^crucible/i.test(r.name)) continue;
      const name = r.name.toLowerCase().replace(/^the /, ''), at = name.length > 4 ? low.indexOf(name) : -1, had = got.get(name);
      if (at >= 0 && (!had || (r.hp || 0) > had.hp)) got.set(name, { at, art: r.art, hp: r.hp || 0, name });
    }
    const list = [...got.values()], pics = tales.map(t => artOf(t.querySelector('.wn-art'))).filter(a => a && a[2] >= 8).map(art => ({ art, hp: 0 }));
    place = PLACES.find(p => p.of.test(title ? title.textContent + ' ' + text : text));
    cast = list.length ? list : pics.slice(0, 5);
    if (all) told = text;
  }

  const ink = document.createElement('canvas'), boxes = new Map();
  /* What a picture really fills of its cell, and how many of the sheet's pixels make one of the art's. */
  function box(art) {
    const key = art.join();
    if (boxes.has(key)) return boxes.get(key);
    ink.width = art[2]; ink.height = art[3];
    const k = ink.getContext('2d', { willReadFrequently: true });
    k.drawImage(sheet, ...art, 0, 0, art[2], art[3]);
    const d = new Uint32Array(k.getImageData(0, 0, art[2], art[3]).data.buffer);
    let l = art[2], r = 0, t = art[3], b = 0;
    d.forEach((v, i) => { if (v >>> 24 > 40) { const x = i % art[2], y = Math.floor(i / art[2]); l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); } });
    const even = n => !(art[2] % n || art[3] % n) && d.every((v, i) => { const x = i % art[2], y = Math.floor(i / art[2]); return v === d[(y - y % n) * art[2] + x - x % n]; });
    const one = { l, r, t, b, grain: [8, 5, 4, 3, 2].find(even) || 1 };
    boxes.set(key, one);
    return one;
  }
  /* A creature on its feet, (x, y) the middle of its soles, with the black line the site puts round every one of them (web/outline.js). */
  function stand(c, art, z, x, y) {
    const b = box(art), left = Math.round(x - (b.l + b.r) / 2 * z), top = Math.round(y - b.b * z);
    c.imageSmoothingEnabled = false;
    if (window.RealmOutline) RealmOutline.draw(c, sheet, ...art, left, top, art[2] * z, art[3] * z, b.grain);
    else c.drawImage(sheet, ...art, left, top, art[2] * z, art[3] * z);
  }

  /*
   * One scene for the page: the dark of the cave, a wall, the ground. What is read lies over it,
   * and whoever the page is about stands whole on the edge of the plate, right of its title.
   */
  function paint(canvas, mode) {
    const host = canvas.parentNode, w = host.clientWidth, h = host.clientHeight, d = Math.max(1, Math.round(devicePixelRatio || 1)), tiles = ground[place.ground];
    if (!w || !h || !sheet) return;
    if (tiles === undefined) { ground[place.ground] = null; load('assets/realm-tiles/' + place.ground + '.png').then(i => { ground[place.ground] = i; again(); }); return; }
    if (!tiles) return;
    const top = host.getBoundingClientRect(), app = document.getElementById('newsApp'), at = q => { const el = app.querySelector(q); return el && el.getClientRects().length ? el.getBoundingClientRect() : null; };
    const small = innerWidth <= 1040, title = mode === 'overview' ? '.pm-title' : mode === 'summary' ? '.pl-read > .st-head' : '.nc-name';
    const head = at(title), plate = mode === 'overview' ? head && { top: head.bottom } : at(mode === 'summary' ? '.pl-text' : '.pm-card');
    const sill = plate ? Math.round(plate.top - top.top) : 150, tabs = at('.pm-tabs'), words = head ? [...app.querySelectorAll(title + (mode === 'summary' ? ' > *' : ''))].flatMap(el => { const all = document.createRange(); all.selectNodeContents(el); return [...all.getClientRects()]; }) : [];
    const roof = Math.round((small && words.length ? Math.max(...words.map(b => b.bottom)) : tabs ? tabs.bottom : top.top) - top.top) + 6;
    // The room there is for them: from the end of the title's letters, or of the tools, to the page's edge.
    let from = 14;
    if (!small && head) {
      const over = app.querySelector(title), rights = [...over.querySelectorAll('.pl-tools')].map(e => e.getBoundingClientRect().right);
      for (const walk = document.createTreeWalker(over, NodeFilter.SHOW_TEXT); walk.nextNode();) { const part = document.createRange(); part.selectNodeContents(walk.currentNode); for (const b of part.getClientRects()) rights.push(b.right); }
      from = Math.round(Math.max(head.left, ...rights) - top.left) + 26;
    }
    const edge = plate && plate.right ? Math.round(plate.right - top.left) : w - 28, shown = !head ? [] : mode === 'summary' ? read : cast;
    const key = [w, h, d, mode, sill, roof, from, edge, place.ground, Look.tone('--g24'), shown.map(a => a.art).join(';')].join('|');
    if (canvas.dataset.drawn === key) return;
    canvas.dataset.drawn = key;
    canvas.width = w * d; canvas.height = h * d;
    const c = canvas.getContext('2d'), P = 24, T = 48, line = sill - (mode === 'overview' ? 78 : 40);
    c.scale(d, d); c.imageSmoothingEnabled = false;
    // The rock, in blocks, and the light behind them, in three plain steps.
    const ROCK = ['--g8', '--g12', '--g17', '--g20'].map(g => Look.tone(g)), lights = lightsOf(place), heart = { x: (from + edge) / 2, y: (roof + sill) / 2 }, reach = mode === 'overview' ? Math.max(260, (edge - from) * .62) : 210;
    const soft = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; return (noise(i, j) * (1 - u) + noise(i + 1, j) * u) * (1 - v) + (noise(i, j + 1) * (1 - u) + noise(i + 1, j + 1) * u) * v; };
    for (let y = 0; y < line + 96; y += P) for (let x = 0; x < w; x += P) {
      const n = soft(x / 130, y / 80) * .75 + noise(x, y) * .25, far = Math.hypot(x + 12 - heart.x, (y + 12 - heart.y) * (mode === 'overview' ? 2.1 : 1.15)) / reach + (noise(y, x) - .5) * .26;
      c.fillStyle = shown.length && far < .42 ? lights[0] : shown.length && far < .7 ? lights[1] : shown.length && far < 1 ? lights[2] : ROCK[Math.min(3, Math.floor(n * 4.6))];
      c.fillRect(x, y, P, P);
    }
    // The wall: blocks of the place, their faces in shadow; then the ground.
    const wall = place.wall;
    for (let i = 0, x = 0; x < w; i++, x += T) {
      const y = line - Math.floor(noise(Math.floor(i / 2), 3) * 3) * P / 2;
      for (let k = 0; k < 2; k++) {
        if (wall) c.drawImage(sheet, ...wall, x, y + k * T, T, T); else c.drawImage(tiles, Math.floor(noise(i, k) * tiles.width / 8) * 8, 0, 8, 8, x, y + k * T, T, T);
        c.fillStyle = 'rgb(' + (place.falls ? '14 16 58' : '10 10 12') + (k ? ' / .66)' : ' / .3)'); c.fillRect(x, y + k * T, T, T);
      }
      c.fillStyle = '#08080a'; c.fillRect(x, y - 4, T, 4);
    }
    for (let y = line + 72, j = 0; y < h; y += T, j++) for (let x = 0, i = 0; x < w; x += T, i++) c.drawImage(tiles, Math.floor(noise(i, j + 9) * tiles.width / 8) * 8, 0, 8, 8, x, y, T, T);
    c.fillStyle = place.night; c.fillRect(0, line + 72, w, h);
    c.fillStyle = place.falls ? 'rgb(8 8 40 / .34)' : 'rgb(0 0 0 / .34)'; c.fillRect(0, line + 72, w, 12);
    troop(c, shown, mode, from, edge, roof, sill);
  }
  /* The greatest in the middle at the greatest whole size that fits, the others on either side, all of them whole and on one line. */
  function troop(c, all, mode, from, edge, roof, sill) {
    const high = sill - roof, wide = edge - from, size = a => { const b = box(a.art); return { ...a, w: b.r - b.l, h: b.b - b.t }; };
    const lead = mode === 'summary' ? all.map(size) : [...all].sort((a, b) => b.hp - a.hp).map(size);
    if (!lead.length || high < 40) return;
    for (let n = Math.min(mode === 'overview' ? 4 : 3, lead.length); n; n--) {
      const some = lead.slice(0, n), first = some[0], z0 = Math.max(2, Math.min(12, Math.floor((high - 6) / first.h)));
      for (let z = z0; z >= Math.min(z0, mode === 'overview' ? 7 : 3); z--) {
        const scale = some.map((a, i) => i ? Math.max(2, Math.min(z, Math.floor(first.h * z * (mode === 'overview' ? .62 : .8) / a.h))) : z), gap = Math.max(10, z * 2);
        const total = some.reduce((t, a, i) => t + a.w * scale[i], 0) + gap * (n - 1);
        if (total > wide) continue;
        const line = []; some.forEach((a, i) => i % 2 ? line.push(i) : line.unshift(i));
        if (mode !== 'overview') line.sort((a, b) => a - b);
        const spare = mode === 'overview' ? (wide - total) / (n + 1) : 0;
        let x = mode === 'overview' ? from + spare : edge - total - 14;
        for (const i of line) { const a = some[i], own = a.w * scale[i]; stand(c, a.art, scale[i], x + own / 2, sill + 1); x += own + gap + spare; }
        return;
      }
    }
  }

  /* What falls: square flakes, slow, and none at all for who asks for stillness. */
  function snowfall(canvas) {
    let flakes = [], last = 0;
    const page = document.getElementById('pageNews');
    function step(now) {
      if (!canvas.isConnected) return;
      requestAnimationFrame(step);
      if (now - last < 66 || document.hidden || page.hidden) return;
      last = now;
      const w = canvas.parentNode.clientWidth, h = canvas.parentNode.clientHeight;
      if (!w || !h) return;
      if (!place.falls) { canvas.width = 1; canvas.height = 1; return; }
      if (canvas.width !== w || canvas.height !== h || !flakes.length) { canvas.width = w; canvas.height = h; flakes = Array.from({ length: Math.round(w / 16) }, (_, i) => ({ x: noise(i, 1) * w, y: noise(i, 2) * h, s: i % 4 ? 4 : 6, v: 1.4 + noise(i, 3) * 2.2 })); }
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, w, h); c.fillStyle = 'rgb(226 240 255 / .72)';
      for (const f of flakes) {
        if (!still.matches) { f.y += f.v; if (f.y > h) { f.y = -8; f.x = (f.x + 97) % w; } }
        c.fillRect(Math.round((f.x + Math.sin(f.y / 46) * 10) / 2) * 2, Math.round(f.y / 2) * 2, f.s, f.s);
      }
    }
    requestAnimationFrame(step);
  }

  const undot = (root, sel) => root.querySelectorAll(sel).forEach(el => {
    for (const n of el.childNodes) if (n.nodeType === 3 && n.data.includes('·')) n.data = n.data.replace(/\s*·\s*/g, '\u2003');
  });
  Look.keep('#newsTip', tip => undot(tip, '*'));
  /* The card of a thing is turned as well, from the line of its name. */
  Look.ready('#newsDBody').then(body => {
    const row = 'header, section, details, .pg-figs, .pg-sec, .pk-grid > *, li, p';
    /* Its last page has the room under it to begin with a whole part too. */
    const foot = () => {
      const was = body.scrollTop;
      if (Look.fits(body)) { body.scrollTop = was; return; }
      const room = body.clientHeight, all = body.scrollHeight, top = body.getBoundingClientRect().top - body.scrollTop;
      if (all <= room + 1 || matchMedia('(pointer: coarse)').matches) return;
      const parts = [...body.querySelectorAll(row)].map(p => p.getBoundingClientRect()).filter(p => p.height && p.height < room).map(p => [p.top - top, p.bottom - top]);
      let from = 0;
      for (let n = 0; n < 30 && from + room < all - 1; n++) { const cut = Math.min(room, ...parts.filter(p => p[0] < from + room - 1 && p[1] > from + room + 1).map(p => p[0] - from)); from += cut > room * .4 ? cut : room; }
      if (from) body.style.paddingBottom = Math.ceil(parseFloat(getComputedStyle(body).paddingBottom) + from + room - all) + 'px';
      body.scrollTop = was;
    };
    Look.keep('#newsIndexCard', foot); new ResizeObserver(foot).observe(body);
    body.addEventListener('toggle', foot, true);
    Look.pages(body, { bar: document.querySelector('.pm-dhead'), row });
  });
  Look.keep('#newsTop', top => undot(top, '#newsHead, #newsHead *, .pm-upd, .pm-upd *, .pm-menu *'));

  /* Moving the search away from where the page drew it would take the reader's hand off it. */
  function carry(into, tools) {
    const field = document.activeElement, mine = tools.contains(field), at = mine && field.id === 'newsFind' ? field.selectionStart : -1;
    into.append(tools);
    if (!mine) return;
    // Once it is on the page again.
    return () => { field.focus({ preventScroll: true }); if (at >= 0) field.setSelectionRange(at, at); };
  }

  /* A list: its name in the poster's letters, and what is new and what changed each under a line of its own. */
  function list(app, card, on) {
    const count = on.querySelector('small'), table = card.querySelector('.pl-table:not(.cr-table)');
    if (!app.querySelector('.nc-name')) {
      const label = [...on.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join('').trim();
      const bar = Look.el('<div class="nc-name"><h2></h2></div>'), tools = card.querySelector('.pl-tools');
      bar.firstElementChild.innerHTML = label + (count ? ' <b>' + count.textContent + '</b>' : '');
      const back = tools && carry(bar, tools);
      card.before(bar);
      if (back) back();
    }
    if (!table) return;
    if (count && +count.textContent <= 6 && !table.matches('.is-large, .is-words')) table.classList.add('nc-few');
    if (table.querySelector('.nc-part, .is-sorted')) return;
    const why = row => row.matches('.is-gone') ? 'Gone' : row.querySelector('.pn-why.is-changed') ? 'Changed' : 'New', parts = new Map();
    for (const row of table.tBodies[0].querySelectorAll('.pl-row')) parts.set(why(row), (parts.get(why(row)) || []).concat(row));
    if (parts.size < 2) return;
    table.classList.add('nc-parted');
    for (const [say, those] of parts) {
      const line = document.createElement('tr'); line.className = 'nc-part';
      line.innerHTML = '<td colspan="' + those[0].cells.length + '">' + say + ' <small>' + those.length + '</small></td>';
      those[0].before(line);
    }
  }

  /*
   * Nothing scrolls: a list longer than its room is turned a page at a time, whole things only. What is on
   * the other pages is put away, so the head of a table stays in place, and a page that begins inside "New"
   * or "Changed" says so again. The page is written anew at nearly every action: where each list was is kept
   * by its name. A touch screen has it all and scrolls it with a finger, as does a window read as a page.
   */
  const kept = {}, GROUPS = '.pts, .st-pairs, .st-things, .st-checks';      // of these a page can hold a part
  function turned(name, list, what, place, chosen) {
    if (!list) return;
    let bar = list.turnBar;
    if (!bar) {
      bar = list.turnBar = Look.el('<div class="look-pages" role="group" aria-label="Pages"><button type="button" aria-label="Previous page">‹</button><span></span><button type="button" aria-label="Next page">›</button></div>');
      (place || list).append(bar);
      const go = way => { const had = kept[name], to = had.page + way; if (to < 0 || to > had.last) return; had.page = to; lay(); };
      bar.firstElementChild.onclick = () => go(-1); bar.lastElementChild.onclick = () => go(1);
      let still = 0;
      list.addEventListener('wheel', e => {
        if (e.ctrlKey || !e.deltaY || bar.hidden) return;
        e.preventDefault();
        if (e.timeStamp - still > 140) { still = e.timeStamp; go(Math.sign(e.deltaY)); }
      }, { passive: false });
      list.addEventListener('keydown', e => { const way = { PageDown: 1, PageUp: -1 }[e.key]; if (way && !bar.hidden) { e.preventDefault(); go(way); } });
    }
    const head = t => t.matches('.nc-part, .st-head');
    function lay() {
      const all = [...list.querySelectorAll(what)];
      for (const t of list.querySelectorAll('.is-off')) t.classList.remove('is-off');
      bar.hidden = true;
      const things = all.filter(t => t.offsetHeight);
      if (!things.length || matchMedia('(pointer: coarse)').matches || !/auto|scroll/.test(getComputedStyle(list).overflowY) || list.scrollHeight <= list.clientHeight + 1) return;
      bar.hidden = false; list.scrollTop = 0;
      const size = things.map(t => t.getBoundingClientRect()), style = getComputedStyle(list), foot = list.contains(bar) ? bar.offsetHeight + (parseFloat(style.rowGap) || 0) + parseFloat(style.paddingBottom) : parseFloat(style.paddingBottom);
      const room = list.getBoundingClientRect().bottom - foot - size[0].top, at = [], say = [];
      let page = 0, first = 0, over = 0, last = -1;
      things.forEach((t, i) => {
        if (i && size[i].bottom - size[first].top + over > room + 1) {
          let s = i;
          while (s - 1 > first && Math.abs(size[s - 1].top - size[i].top) < 2) s--;              // its whole line goes with it
          while (s - 1 > first && head(things[s - 1])) s--;                                      // and the word over it
          if (size[s].top > size[first].top + 1) {
            page++; first = s; over = 0;
            const over1 = head(things[s]) ? -1 : things.slice(0, s).findLastIndex(head);
            if (over1 >= 0) { over = size[over1 + 1].top - size[over1].top; say[page] = over1; }
            for (let k = s; k < i; k++) at[k] = page;
          }
        }
        at[i] = page; last = page;
      });
      const key = things.length + things[0].textContent + things[things.length - 1].textContent, pick = chosen ? things.findIndex(t => t.matches(chosen)) : -1, had = kept[name] || {};
      let now = had.key === key ? had.page : 0;
      if (pick >= 0 && (had.key !== key || had.pick !== pick)) now = at[pick];
      now = Math.min(now, last);
      kept[name] = { key, pick, page: now, last };
      things.forEach((t, i) => t.classList.toggle('is-off', at[i] !== now && say[now] !== i));
      for (const group of list.querySelectorAll(GROUPS)) if ([...group.children].every(t => t.matches('.is-off'))) group.classList.add('is-off');
      bar.hidden = !last;
      const said = now + 1 + ' / ' + (last + 1);
      if (bar.children[1].textContent !== said) bar.children[1].textContent = said;
      bar.firstElementChild.disabled = !now; bar.lastElementChild.disabled = now === last;
    }
    lay();
  }

  Look.keep('#newsApp', app => {
    undot(app, '.pn-kind, .rc-key, .pw-head small, .pm-count, .pl-read .pj, .st-tile small, .st-runhead *, .st-run small');
    const host = document.getElementById('pageNews'), on = app.querySelector('.pm-tabs [aria-current]'), page = on ? on.dataset.page : 'one';
    host.dataset.at = page;
    let scene = host.querySelector('.nc-scene');
    if (!scene) {
      scene = Look.el('<div class="nc-scene" aria-hidden="true"><canvas></canvas><canvas></canvas></div>');
      host.prepend(scene); snowfall(scene.lastElementChild);
      new ResizeObserver(() => again()).observe(scene);
    }
    company(app);
    host.style.setProperty('--nc-ground', 'url("' + new URL('assets/realm-tiles/' + place.ground + '.png', document.baseURI).href + '")'); host.style.setProperty('--nc-dark', lightsOf(place)[2]);
    const card = app.querySelector('.pm-card');
    if (page === 'summary') {
      // A chapter has its name over the plate, and its own pictures beside it.
      const text = app.querySelector('.pl-read > .pl-text'), head = text && text.querySelector('.st-head');
      if (head) { text.before(head); }
      read = [...app.querySelectorAll('.pl-story nav .is-on .wn-art')].map(artOf).filter(a => a && a[2] >= 8).map(art => ({ art, hp: 0 }));
    } else if (on && page !== 'overview' && card) list(app, card, on);
    turned('list', document.getElementById('newsScroll'), '.pl-row, .nc-part, .cr-table tbody tr', app.querySelector('.nc-name .pl-tools') || app.querySelector('.nc-name') || app.querySelector('.cr-top'), '.cr-table .is-on');
    turned('stories', app.querySelector('.pl-story > nav'), 'button[data-story]', null, '.is-on');
    turned('text', app.querySelector('.pl-read > .pl-text'), ':scope > :not(.look-pages, .pl-next, ' + GROUPS + '), :is(' + GROUPS + ') > *');
    turned('figures', app.querySelector('.pl-read > .figs'), ':scope > :not(.look-pages)');
    paint(scene.firstElementChild, page === 'overview' || page === 'summary' ? page : 'other');
  }).then(run => {
    again = run;
    document.documentElement.addEventListener('look-colour', () => run());
    new ResizeObserver(() => run()).observe(document.getElementById('newsApp'));
    if (window.RealmIndex && RealmIndex.start) RealmIndex.start().then(run, () => {}); });
})();
