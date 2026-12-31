/*
 * The Chronicle: the update's creature in one arched stained-glass window. The glass of a winter update is
 * the blue of its ice; any other update's, and the window's frame always, are in the reader's colour.
 */
(function () {
  'use strict';
  const sheet = new Image(), SHEET = 1024;
  let sheetIn = false;
  sheet.onload = () => { sheetIn = true; again(); };
  sheet.src = 'assets/index/sheet.png';
  let again = () => {};

  /* A picture's place on the Index sheet, read back from the page's own markup: [x, y, w, h]. */
  function artOf(span) {
    if (!span || !/sheet\.png/.test(span.style.backgroundImage)) return null;
    const z = parseFloat(span.style.backgroundSize) / SHEET, p = span.style.backgroundPosition.split(' ').map(parseFloat);
    return [-p[0] / z, -p[1] / z, parseFloat(span.style.width) / z, parseFloat(span.style.height) / z].map(Math.round);
  }
  /* Who the update is about: the creatures its own text names, the largest first; else its stories' pictures. */
  let told = '', cast = [];
  function company(app) {
    const lede = app.querySelector('.pm-lede'), tales = [...app.querySelectorAll('.pw-tale[data-tale]')];
    if (!lede && !tales.length) return cast;
    const text = (lede ? lede.textContent : '') + ' ' + tales.map(t => t.textContent).join(' . ');
    winter = /frost|frozen|\bice\b|snow|winter|oryxmas/i.test((app.querySelector('.pm-title') || {}).textContent + ' ' + text);
    if (text === told && cast.length) return cast;
    const got = new Map(), low = text.toLowerCase();
    let all = null;
    try { all = RealmIndex.data().all; } catch (e) { all = null; }
    if (all) for (const r of all.values()) {
      if (r.kind !== 'enemy' || !r.art || r.art[2] < 16) continue;
      const name = r.name.toLowerCase().replace(/^the /, ''), at = name.length > 4 ? low.indexOf(name) : -1;
      if (at < 0) continue;
      const had = got.get(name);
      if (!had || had.art[2] < r.art[2]) got.set(name, { at, art: r.art, size: r.art[2] });
    }
    const list = [...got.values()].sort((a, b) => b.size - a.size || a.at - b.at);
    const pics = tales.map(t => artOf(t.querySelector('.wn-art'))).filter(Boolean).map(art => ({ art, size: art[2] }));
    if (list.length || pics.length) { told = all ? text : ''; cast = list.length ? list : pics; }
    return cast;
  }

  const ink = document.createElement('canvas'), LEAD = '#0a0a0b', grains = new Map();
  /* A picture's own pixels on a sheet that keeps some of them doubled: how many of the sheet's make one of the art's. */
  function grain(art) {
    const key = art.join();
    if (grains.has(key)) return grains.get(key);
    ink.width = art[2]; ink.height = art[3];
    const k = ink.getContext('2d', { willReadFrequently: true });
    k.drawImage(sheet, ...art, 0, 0, art[2], art[3]);
    const d = new Uint32Array(k.getImageData(0, 0, art[2], art[3]).data.buffer), even = n => !(art[2] % n || art[3] % n) && d.every((v, i) => { const x = i % art[2], y = Math.floor(i / art[2]); return v === d[(y - y % n) * art[2] + x - x % n]; });
    const n = [8, 5, 4, 3, 2].find(even) || 1;
    grains.set(key, n);
    return n;
  }
  /* A creature, with the black line the site puts round every one of them (web/outline.js), at a whole scale. */
  function stand(c, art, z, x, y) {
    c.imageSmoothingEnabled = false;
    if (window.RealmOutline) RealmOutline.draw(c, sheet, ...art, x, y, art[2] * z, art[3] * z, grain(art));
    else c.drawImage(sheet, ...art, x, y, art[2] * z, art[3] * z);
  }
  function lowest(art) {
    ink.width = art[2]; ink.height = art[3];
    const k = ink.getContext('2d', { willReadFrequently: true });
    k.drawImage(sheet, ...art, 0, 0, art[2], art[3]);
    const d = k.getImageData(0, 0, art[2], art[3]).data;
    for (let y = art[3] - 1; y > 0; y--) for (let x = 0; x < art[2]; x++) if (d[(y * art[2] + x) * 4 + 3] > 40) return y + 1;
    return art[3];
  }

  function arch(c, w, h, inset) {
    const l = inset, r = w - inset, W = r - l, R = W * .74, s = inset + Math.sqrt(R * R - (R - W / 2) ** 2);
    c.beginPath();
    c.moveTo(l, h - inset); c.lineTo(l, s);
    c.arc(l + R, s, R, Math.PI, Math.PI + Math.acos((R - W / 2) / R));
    c.arc(r - R, s, R, -Math.acos((R - W / 2) / R), 0);
    c.lineTo(r, h - inset); c.closePath();
    return s;
  }
  const ICE = [120, 186, 226];
  let GLASS = ICE, winter = true;
  const tint = (k, lift) => 'rgb(' + GLASS.map(v => Math.round(Math.min(255, v * k + (lift || 0)))).join(' ') + ')';
  const noise = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

  function paint(canvas, arts) {
    const box = canvas.parentNode, w = box.clientWidth, h = box.clientHeight, d = Math.max(1, Math.round(devicePixelRatio || 1));
    if (!w || !h || !sheetIn) return;
    const own = Look.tone('--c'), deep = Look.tone('--c-deep');
    GLASS = winter ? ICE : own.match(/\d+/g).slice(0, 3).map(Number);
    const key = [w, h, d, own, winter, arts.map(a => a.art).join(';')].join('|');
    if (canvas.dataset.drawn === key) return;
    canvas.dataset.drawn = key;
    canvas.width = w * d; canvas.height = h * d;
    const c = canvas.getContext('2d');
    c.scale(d, d);
    const rim = 22, foot = Math.round(h * .19), floor = h - rim - foot;
    c.save();
    arch(c, w, h, 3); c.clip();
    c.fillStyle = LEAD; c.fillRect(0, 0, w, h);
    // The border: short pieces of glass, one in three in the frame's colour.
    arch(c, w, h, 3 + rim / 2);
    c.lineWidth = rim - 5;
    const step = 36;
    [deep, tint(.42), tint(.58)].forEach((colour, i) => {
      c.strokeStyle = colour; c.setLineDash([step - 4, step * 3 - (step - 4)]); c.lineDashOffset = -i * step; c.stroke();
    });
    c.setLineDash([]);
    arch(c, w, h, 3 + rim); c.clip();
    c.fillStyle = LEAD; c.fillRect(0, 0, w, h);
    // The field: quarries, each its own piece of glass, lit round the creature.
    const qw = 62, qh = 88, cx = w / 2, cy = floor - w * .36;
    for (let row = -1; row * qh / 2 < h + qh; row++) for (let col = -1; col * qw < w + qw; col++) {
      const x = col * qw + (row % 2 ? qw / 2 : 0) + (w % qw) / 2, y = row * qh / 2;
      const far = Math.hypot((x - cx) / (w * .62), (y - cy) / (w * .8)), k = Math.max(.13, .74 - far * .52) * (.8 + noise(row, col) * .4);
      c.beginPath(); c.moveTo(x, y - qh / 2 + 2); c.lineTo(x + qw / 2 - 1.6, y); c.lineTo(x, y + qh / 2 - 2); c.lineTo(x - qw / 2 + 1.6, y); c.closePath();
      c.fillStyle = noise(col, row * 3) > .95 ? deep : tint(k); c.fill();
    }
    // The snow it stands on: pale pieces, larger towards the front.
    c.fillStyle = LEAD; c.fillRect(0, floor, w, h);
    let y = floor + 4;
    for (let row = 0; y < h; row++) {
      const rh = 26 + row * 12;
      for (let x = -noise(row, 7) * 60, i = 0; x < w; i++) {
        const pw = 54 + noise(row, i) * 70;
        c.fillStyle = tint(.78 + noise(i, row) * .24, 10 + noise(i + 4, row) * 26); c.fillRect(x, y, pw - 4, rh - 4);
        x += pw;
      }
      y += rh;
    }
    // Its creature, as large as whole pixels allow, the others before it.
    const main = arts[0];
    if (main) {
      const room = w - rim * 2 - 34, z = Math.max(2, Math.floor(Math.min(room / main.art[2], (floor - h * .14) / main.art[3]))), low = lowest(main.art);
      stand(c, main.art, z, Math.round(w / 2 - main.art[2] * z / 2), Math.round(floor + foot * .22 - low * z));
    }
    {
      const rest = arts.slice(1, 4), room = (w - rim * 2) / Math.max(1, rest.length);
      rest.forEach((r, i) => {
        const z = Math.max(2, Math.floor(Math.min(room * .92 / r.art[2], 118 / r.art[3]))), low = lowest(r.art);
        stand(c, r.art, z, Math.round(rim + room * (i + .5) - r.art[2] * z / 2), Math.round(h - rim - 14 - low * z));
      });
    }
    c.restore();
    // Lead, then a line of the reader's colour.
    arch(c, w, h, 3 + rim); c.lineWidth = 4; c.strokeStyle = LEAD; c.stroke();
    arch(c, w, h, 2); c.lineWidth = 2; c.strokeStyle = own; c.stroke();
  }

  /* Facts stand apart by their spacing, not by a dot between them. */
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

  /* A chapter: its name and its tools on one line; what is new and what changed each under a line of its own. */
  function chapter(card, on) {
    const table = card.querySelector('.pl-table:not(.cr-table)');
    if (!table) return;
    if (!card.querySelector('.nc-head')) {
      const label = [...on.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join('').trim(), count = on.querySelector('small'), tools = card.querySelector('.pl-tools');
      const head = Look.el('<div class="nc-head"><h2></h2></div>');
      head.firstElementChild.innerHTML = label + (count ? ' <b>' + count.textContent + '</b>' : '');
      const back = tools && carry(head, tools);
      card.prepend(head);
      if (back) back();
    }
    const body = table.tBodies[0], rows = [...body.querySelectorAll('.pl-row')];
    if (count(on) <= 6 && !table.matches('.is-large, .is-words')) table.classList.add('nc-few');
    if (table.querySelector('.nc-part, .is-sorted')) return;
    const why = row => row.matches('.is-gone') ? 'Gone' : row.querySelector('.pn-why.is-changed') ? 'Changed' : 'New', parts = new Map();
    for (const row of rows) parts.set(why(row), (parts.get(why(row)) || []).concat(row));
    if (parts.size < 2) return;
    table.classList.add('nc-parted');
    for (const [say, those] of parts) {
      const line = document.createElement('tr'); line.className = 'nc-part';
      line.innerHTML = '<td colspan="' + rows[0].cells.length + '">' + say + ' <small>' + those.length + '</small></td>';
      those[0].before(line);
    }
  }
  const count = on => { const n = on.querySelector('small'); return n ? +n.textContent : 99; };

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
      const size = things.map(t => t.getBoundingClientRect()), style = getComputedStyle(list), foot = list.contains(bar) ? bar.offsetHeight + (parseFloat(style.rowGap) || 0) + parseFloat(style.paddingBottom) : 0;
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
    const on = app.querySelector('.pm-tabs [aria-current]'), page = on ? on.dataset.page : 'one';
    document.getElementById('pageNews').dataset.at = page;
    const who = company(app), card = app.querySelector('.pm-card');
    if (!card) return;
    if (page === 'overview') {
      const cover = card.matches('.pm-cover') ? card : card.querySelector('.pm-cover') || card;
      let win = cover.querySelector('.nc-win');
      if (!win && cover.querySelector('.text')) { win = Look.el('<div class="nc-win" aria-hidden="true"><canvas></canvas></div>'); cover.prepend(win); }
      if (win) paint(win.firstElementChild, who);
      // The wall is as tall as its rows ask for, so that the last one is never cut.
      const wall = cover.querySelector('.pw-wall'), side = wall && wall.closest('.pm-right');
      if (side) {
        const over = side.scrollHeight - side.clientHeight, had = parseFloat(cover.style.getPropertyValue('--wall')) || 0;
        if (over > 1 && innerWidth > 1040 && innerHeight > 699 && side.offsetHeight + over > had) {
          cover.style.setProperty('--wall', side.offsetHeight + over + 'px');
          // The page counts again the chapters that fit above it whenever its own box changes.
          app.style.paddingBottom = '1px'; setTimeout(() => { app.style.paddingBottom = ''; }, 60);
        }
      }
    } else if (on && page !== 'summary') chapter(card, on);
    // In a low window, what a second event does to the numbers comes on a page of its own beside the name.
    if (app.querySelector('.pm-over .rc-strip')) turned('cover', app.querySelector('.pm-over .text'), ':scope > .pm-lede, :scope > .cr-mode:not(.pw-tales)', app.querySelector('.pm-count'));
    turned('list', document.getElementById('newsScroll'), '.pl-row, .nc-part, .cr-table tbody tr', app.querySelector('.nc-head') || app.querySelector('.cr-top'), '.cr-table .is-on');
    turned('stories', app.querySelector('.pl-story > nav'), 'button[data-story]', null, '.is-on');
    turned('text', app.querySelector('.pl-read > .pl-text'), ':scope > :not(.look-pages, .pl-next, ' + GROUPS + '), :is(' + GROUPS + ') > *');
    turned('figures', app.querySelector('.pl-read > .figs'), ':scope > :not(.look-pages)');
  }).then(run => {
    again = run;
    new ResizeObserver(() => run()).observe(document.getElementById('newsApp'));
    document.documentElement.addEventListener('look-colour', () => run());
    // The Index comes after the page: its creatures are named once it is in.
    if (window.RealmIndex && RealmIndex.start) RealmIndex.start().then(run, () => {});
  });
})();
