/*
 * Pets, "The Pen": the yard is drawn a third of its size and shown three times larger, so you and
 * your pet stand 72 pixels tall in it. Its ground is drawn here for the whole width of the window; the
 * page's own canvas only covers the part you walk in, and is left clear. What the road costs and the
 * settings it depends on are put together on one plate.
 */
(function () {
  'use strict';
  const NEAR = 3, real = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio'), $ = id => document.getElementById(id);
  // Three canvas pixels to one of the yard, so its words are drawn sharp.
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => (document.body && document.body.dataset.page === 'pets' ? NEAR : real && real.get ? real.get.call(window) : 1) });

  Look.ready('#pfArena').then(canvas => {
    const box = Look.el('<div class="arena-near"></div>');
    canvas.before(box); box.append(canvas);
    const ctx = canvas.getContext('2d'), font = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font'), stroke = ctx.strokeText, draw = ctx.drawImage;
    Object.defineProperty(ctx, 'font', { get() { return font.get.call(this); }, set(v) { font.set.call(this, v.replace(/([\d.]+)px/, (_, n) => n * 1.8 / NEAR + 'px').replace('"Segoe UI"', '"Jersey 10", "Segoe UI"')); } });
    ctx.strokeText = function (...a) { this.lineWidth = 1.6; stroke.apply(this, a); };
    // The page draws one canvas of its own here, its grass: the ground below stands for it.
    // The black line of everyone on it is measured on the screen: a unit of this canvas is NEAR pixels of it.
    let lining = false;
    ctx.drawImage = function (pic, ...a) { if (!lining && pic instanceof HTMLCanvasElement) this.clearRect(0, 0, a[2], a[3]); else draw.call(this, pic, ...a); };
    const lay = window.RealmOutline && RealmOutline.draw;
    if (lay) RealmOutline.draw = (pen, pic, ...a) => {
      if (pen !== ctx) return lay(pen, pic, ...a);
      lining = true; pen.save(); pen.scale(1 / NEAR, 1 / NEAR);
      try { lay(pen, pic, ...a.slice(0, 4), ...a.slice(4, 8).map(v => v * NEAR)); } finally { pen.restore(); lining = false; }
    };
    ground(canvas.closest('.pf-c-yard'));
    dispatchEvent(new Event('resize'));
  });

  /* The ground of the whole yard: the client's grass, trees at the back, flowers where nobody walks. */
  function ground(yard) {
    const c = Look.el('<canvas class="yd-ground" aria-hidden="true"></canvas>'), sheet = new Image(), K = 6;
    yard.prepend(c);
    // which, how far across the part between the plates, how far down: its feet
    const PLANTS = [[1, .5, 134], [2, .66, 122], [0, .97, 150], [2, .03, 158], [5, .86, 176], [3, .2, 300], [6, .1, 246], [5, .72, 306], [4, .93, 268], [6, .8, 330], [3, .38, 336]];
    function lay() {
      const w = yard.clientWidth, h = yard.clientHeight, D = typeof PetFameData === 'undefined' ? null : PetFameData;
      if (!w || !sheet.naturalWidth) return;
      if (!D) return setTimeout(lay, 100);          // the page reads its data when it is first opened
      c.width = w; c.height = h;
      const g = c.getContext('2d'), cell = D.foods.cell, cols = D.foods.cols; g.imageSmoothingEnabled = false;
      const bit = ([i, bw, bh], x, y, lined) => {
        const how = [sheet, (i % cols) * cell, Math.floor(i / cols) * cell + cell - bh, bw, bh, Math.round(x - bw * K / 2), y - bh * K, bw * K, bh * K];
        if (lined && window.RealmOutline) RealmOutline.draw(g, ...how); else g.drawImage(...how);
      };
      for (let y = 48; y < h + 48; y += 48) for (let x = 24; x < w + 48; x += 48) bit(D.yard.ground[0], x, y);
      g.fillStyle = 'rgb(6 20 10 / .3)'; g.fillRect(0, 0, w, h);
      // The other tab lies on the same grass: one tile of it, repeated.
      if (h >= 96) { const one = Look.el('<canvas width="48" height="48"></canvas>'); one.getContext('2d').drawImage(c, 48, 48, 48, 48, 0, 0, 48, 48); $('pagePets').style.setProperty('--grass', 'url(' + one.toDataURL() + ')'); }
      const a = yard.querySelector('.arena'), left = a.offsetLeft, wide = a.offsetWidth;
      for (const [i, across, down] of PLANTS) if (down < h) bit(D.yard.props[i], left + wide * across, down, true);
    }
    sheet.onload = lay; sheet.src = 'assets/pets/foods.png';
    new ResizeObserver(lay).observe(yard);
  }

  /* The plate of the cost: the sums, then what they count. On the other tab its settings go back to the page's head. */
  Look.ready('#pfReadout').then(readout => {
    const page = $('pagePets'), row = page.querySelector('.masthead-row'), head = page.querySelector('.masthead');
    const bill = Look.el('<section class="yd-bill" aria-label="Road to Divine"></section>');
    bill.append(page.querySelector('.pf-c-road > header'), readout);
    page.querySelector('.pf-c-yard').after(bill);
    const place = () => { const to = page.classList.contains('cheap-on') ? head : bill; if (row.parentNode !== to) to.append(row); };
    place(); new MutationObserver(place).observe(page, { attributes: true, attributeFilter: ['class'] });
    // "at your level · at level 100" is the head of the two columns under it.
    const aside = page.querySelector('.pf-c-eff .header-aside'), words = aside.textContent.split(' · ');
    if (words.length === 2) aside.innerHTML = '<span>' + words[0] + '</span><span>' + words[1] + '</span>';
  });

  /* The two sums say which is the next step and which the whole of what is left. */
  Look.keep('#pfReadout', box => { for (const name of box.querySelectorAll('.sum > span:first-child')) name.textContent = name.textContent.replace(/^To (.+)$/, 'Next step, to $1').replace(/^Left to Divine$/, 'Left to a maxed Divine'); });
  Look.keep('#pfWho', box => { const kind = box.querySelector('i'); if (kind && kind.textContent.includes(' · ')) kind.textContent = kind.textContent.replace(' · ', ', '); });

  /* A step says which look it is by name, then which of how many; a line with nothing in it is not kept. */
  Look.keep('#pfRoad', road => {
    for (const at of road.querySelectorAll('.looks')) {
      const m = /^(\d+) \/ (\d+) · (.+)$/.exec(at.textContent);
      if (m) at.innerHTML = m[3] + ' <i>' + m[1] + '/' + m[2] + '</i>';
    }
    for (const line of road.querySelectorAll('.node > span:not(.tagx)')) line.classList.toggle('is-blank', !line.textContent.trim());
  });

  /* "Paralyze 14 %" and "for 2 s" are two lines here: the second says what it is. */
  Look.keep('#pfEff', eff => { for (const one of eff.children) { const n = one.querySelectorAll('.st > div').length; one.style.setProperty('--n', n + 1); one.style.gridTemplateRows = 'minmax(20px, 1fr) minmax(0, ' + Math.max(1, n) + 'fr)'; } for (const word of eff.querySelectorAll('.st span')) if (word.firstChild && word.firstChild.nodeValue === 'for') word.firstChild.nodeValue = 'Paralyzed for'; });

  /* One family at a time is called from the fence, and there is always one. A search or a gem opens all it finds, as before. */
  Look.ready('#pfPetList').then(list => {
    const narrowed = () => $('pfQ').value.trim() || document.querySelector('#pfRarity .on'), open = () => [...list.querySelectorAll('.fam.open')];
    let mine = false;
    list.addEventListener('click', e => {
      const one = e.target.closest('.fam');
      if (!one || mine || narrowed()) return;
      if (one.classList.contains('open')) { e.stopPropagation(); return; }
      mine = true; for (const other of open()) other.click(); mine = false;
    }, true);
    const first = new MutationObserver(() => {
      const cur = list.querySelector('.fam.cur');
      if (!cur) return;
      first.disconnect();
      if (!open().length && !narrowed()) requestAnimationFrame(() => { const now = list.querySelector('.fam.cur'); if (now && !open().length) now.click(); });
    });
    first.observe(list, { childList: true });
    turned(list);
  });

  /*
   * A family too long for the rows under the fence is turned a page at a time, whole pets only. The posts
   * stay, so it is the tiles that change, not the list that scrolls. A finger scrolls it as before.
   */
  function turned(list) {
    let across = 1, down = 1;
    const draw = turner(list, $('pfFam'), 'pf-turn', tiles => {
      const post = list.querySelector('.fam'), cell = parseFloat(getComputedStyle(list).getPropertyValue('--cell')) || 50;
      const posts = post ? Math.ceil(list.querySelectorAll('.fam').length / Math.max(1, Math.round(list.clientWidth / post.offsetWidth))) * post.offsetHeight : 0;
      across = Math.max(1, Math.floor((list.clientWidth - 4) / cell)); down = Math.max(1, Math.floor((list.clientHeight - 4 - posts) / cell));
      return tiles.map((t, i) => Math.floor(i / (across * down)));
    }, '.pf-tile', () => [...list.querySelectorAll('.fam.open')].map(f => f.dataset.family).join() + across + 'x' + down, t => t.classList.contains('is-on') && list.querySelectorAll('.fam.open').length === 1);
    Look.keep('#pfPetList', draw);
  }

  /* What it does: when the window is too short for the three, one or two of them at a time, never a part of one. */
  Look.ready('#pfEff').then(eff => {
    Look.keep('#pfEff', turner(eff, eff, 'pf-turn-eff', blocks => {
      let page = 0, used = 0;
      return blocks.map((one, i) => { const h = one.offsetHeight + 5; if (i && used + h > eff.clientHeight + 6) { page++; used = 0; } used += h; return page; });
    }, ':scope > div', () => '', () => false));
  });

  /*
   * Pages of whole things: `pageOf` says on which page each one is, everything shown; the ones of the other
   * pages are hidden. The arrows, the wheel and the page keys turn them; on a touch screen all are there.
   */
  function turner(list, after, name, pageOf, what, keyOf, chosen) {
    const bar = Look.el('<div class="look-pages ' + name + '" role="group" aria-label="Pages" hidden><button type="button" aria-label="Previous page">‹</button><span></span><button type="button" aria-label="Next page">›</button></div>');
    const [back, said, on] = bar.children;
    let page = 0, last = 0, key = null, still = 0;
    after.after(bar);
    function draw() {
      if (!list.clientWidth) return;
      const all = [...list.querySelectorAll(what)];
      for (const one of all) one.hidden = false;
      bar.hidden = true;
      if (matchMedia('(pointer: coarse)').matches) return;
      let at = pageOf(all);
      last = at.length ? at[at.length - 1] : 0;
      if (last && after === list) { bar.hidden = false; at = pageOf(all); last = at[at.length - 1]; }     // the arrows take some of its room
      const now = keyOf() + '|' + all.length;
      if (now !== key) { key = now; page = Math.max(0, at[all.findIndex(chosen)] || 0); }
      page = Math.min(page, last);
      if (last) all.forEach((one, i) => { one.hidden = at[i] !== page; });
      bar.hidden = !last; said.textContent = page + 1 + ' / ' + (last + 1);
      back.disabled = !page; on.disabled = page === last;
    }
    const turn = way => { const to = Math.min(last, Math.max(0, page + way)); if (to !== page) { page = to; draw(); } };
    back.onclick = () => turn(-1); on.onclick = () => turn(1);
    list.addEventListener('wheel', e => {
      if (e.ctrlKey || !last || !e.deltaY) return;
      e.preventDefault();
      if (e.timeStamp - still > 140) { still = e.timeStamp; turn(Math.sign(e.deltaY)); }
    }, { passive: false });
    list.addEventListener('keydown', e => { const way = { PageDown: 1, PageUp: -1 }[e.key]; if (way && last) { e.preventDefault(); turn(way); } });
    new ResizeObserver(draw).observe(after === list ? list.parentElement : list);
    return draw;
  }

  /* The food is one bar, turned: a page of it is as many foods as it is wide. */
  Look.ready('#pfFoods').then(foods => { const strip = foods.parentElement; Look.pages(strip, { row: '.it', bar: strip.parentElement }); });
})();
