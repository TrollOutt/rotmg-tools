/* Theory Crafting, "The Arena": the fight is the top of the page, the hero left, the target right, face to face. */
(function () {
  'use strict';
  /* A long list in a window is turned like pages; the row its edge would cut waits for the next one. */
  function leaves(selector, row, bar) {
    Look.ready(selector).then(list => {
      Look.pages(list, { row, bar: bar && document.querySelector(bar) });
      const tidy = () => {
        const box = list.getBoundingClientRect(), turned = list.classList.contains('is-paged') && !matchMedia('(pointer: coarse)').matches;
        for (const one of list.querySelectorAll(row)) { const at = one.getBoundingClientRect(); one.classList.toggle('look-cut', turned && at.height > 0 && [box.top, box.bottom].some(edge => at.top < edge - 1 && at.bottom > edge + 1)); }
      };
      list.addEventListener('scroll', tidy, { passive: true });
      new ResizeObserver(tidy).observe(list);
      new MutationObserver(tidy).observe(list, { childList: true, subtree: true });
    });
  }
  leaves('#tcPicker', '.tc-row-pair');
  leaves('#pickerList', '.picker-row', '.picker');
  const $ = id => document.getElementById(id);
  /* The fight is laid out small and shown BIG times larger, so its canvas holds that many more pixels. */
  const BIG = 1.4, own = window.devicePixelRatio || 1;
  let hero = 0; // where the hero's left side goes, in the canvas's own pixels

  /*
   * The page draws the hero at the chosen range from its target, on a floor of its own, with small bars and
   * writing. Here the arena is the ground, the hero stands always at the left, what flies crosses the whole gap,
   * and the writing goes to the page round it (`tell`). Only the drawing changes: the fight runs as it did.
   */
  function stage(canvas, tell) {
    const pen = canvas.getContext('2d'), base = CanvasRenderingContext2D.prototype;
    const prop = name => Object.getOwnPropertyDescriptor(base, name);
    let step = 0, off = 0, from = 0, to = 1, depth = 0, pills = 0;
    const across = x => (step < 2 || depth ? x : to - (to - x) * (to - from + off) / Math.max(1, to - from));
    pen.clearRect = (...a) => { step = 0; pills = 0; depth = 0; base.clearRect.apply(pen, a); };
    const alpha = prop('globalAlpha');
    Object.defineProperty(pen, 'globalAlpha', { get: () => alpha.get.call(pen), set(v) { if (step === 1) step = 1.5; alpha.set.call(pen, v); } });
    pen.drawImage = (...a) => {
      if (!step) { step = 1; return; }                       // the floor
      const at = a.length > 5 ? 5 : 1, wide = a[at + 2] || a[0].width;
      if (step === 1) { off = a[at] - hero; from = a[at] + wide * .9; a[at] -= off; }
      else if (step === 1.5) { to = a[at] + wide / 2; step = 2; }
      base.drawImage.apply(pen, a);
    };
    pen.save = () => { base.save.call(pen); };
    pen.translate = (x, y) => { base.translate.call(pen, across(x), y); depth = 1; };
    pen.restore = () => { depth = 0; base.restore.call(pen); };
    pen.moveTo = (x, y) => base.moveTo.call(pen, across(x), y);
    pen.lineTo = (x, y) => base.lineTo.call(pen, across(x), y);
    pen.arc = (x, ...rest) => base.arc.call(pen, across(x), ...rest);
    pen.roundRect = (x, y, w, h) => {
      const ink = pen.fillStyle; pills++;
      if (pills < 3 || ink === '#8fd08a' || ink === '#d4685f' || ink === 'rgba(8, 8, 14, 0.78)') return;
      if (ink === '#5b8cd9') pen.fillStyle = '#f4d24c'; else pen.fillStyle = 'rgba(0, 0, 0, .7)';
      base.rect.call(pen, x - off, y - 4, w, h + 2);
    };
    pen.fillText = said => tell(said);
  }

  /* The arena's floor: the abandoned city's stones, and sand where they fight. Five screen pixels to one of the game's. */
  function floor(canvas, tiles, props) {
    const wide = canvas.clientWidth, tall = canvas.clientHeight, side = 40;
    if (!wide || (canvas.width === wide && canvas.height === tall)) return;
    canvas.width = wide; canvas.height = tall;
    const pen = canvas.getContext('2d'); pen.imageSmoothingEnabled = false;
    let seed = 77; const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cx = wide / 2, cy = tall - 112, rx = Math.max(200, wide / 2 - 250), ry = 176, stones = [0, 1, 2, 3, 4, 7, 8];
    const sand = (x, y) => ((x + 20 - cx) / rx) ** 2 + ((y + 20 - cy) / ry) ** 2 < 1;
    for (let y = tall - side * Math.ceil(tall / side); y < tall; y += side) for (let x = 0; x < wide; x += side) {
      const on = sand(x, y);
      pen.drawImage(tiles, (on ? 9 : stones[Math.floor(next() * stones.length)]) * 8, 0, 8, 8, x, y, side, side);
      pen.fillStyle = on ? 'rgba(20, 19, 18, .52)' : 'rgba(12, 12, 12, .76)'; pen.fillRect(x, y, side, side);
      // The step down to the sand: a dark lip under each stone that borders it.
      if (on && !sand(x, y - side)) { pen.fillStyle = 'rgba(0, 0, 0, .6)'; pen.fillRect(x, y, side, 10); }
    }
    // Ruins along the wall: [which, where across, how low]
    pen.filter = 'brightness(.62)';
    for (const [which, at, low] of [[4, .25, 0], [9, .305, 6], [4, .5 - .115, -8], [5, .43, 0], [4, .5 + .1, -8], [7, .655, 4], [4, .75, 0]]) {
      const x = Math.round(at * wide / 5) * 5, y = 50 + low;
      pen.drawImage(props, which * 16, 0, 16, 16, x, y, 80, 80);
    }
    pen.filter = 'none';
  }

  const sheets = new Map();
  function sheetWide(node) {
    const url = /url\("?([^")]+)/.exec(getComputedStyle(node).backgroundImage);
    if (!url) return Promise.resolve(0);
    if (!sheets.has(url[1])) sheets.set(url[1], new Promise(done => { const i = new Image(); i.onload = () => done(i.naturalWidth); i.onerror = () => done(0); i.src = url[1]; }));
    return sheets.get(url[1]);
  }
  async function enlarge(node, room) {
    const w = node.offsetWidth, h = node.offsetHeight;
    if (!w || !h) return;
    const sheet = await sheetWide(node), k = sheet ? parseFloat(getComputedStyle(node).backgroundSize) / sheet : 0;
    const most = Math.min(room / w, room / h), by = k ? Math.max(1, Math.floor(most * k + .02)) / k : most;
    node.style.transform = 'scale(' + by.toFixed(4) + ')';
    // An item is outlined as the characters are, by the site's rule.
    if (k && node.classList.contains('sheet-art') && window.RealmOutline) node.style.filter = window.RealmOutline.filter(k);
  }

  /* A target's picture, as large as its cell, once it is on screen. */
  const grow = one => { if (!one.dataset.big && one.offsetWidth) { one.dataset.big = '1'; enlarge(one, 56); } };

  const NAMES = ['Weapon', 'Ability', 'Armor', 'Ring'];
  Look.ready('#tcNumbers .figure').then(async () => {
    const body = $('tcBody'), page = $('pageTheory');
    // The place measures itself: the plates stand over the arena as long as it is wide enough.
    const place = Look.el('<div class="c-place"></div>'); body.before(place); place.append(body);
    let many = false, some = false; // several goals: their sliders take the curve's line, and five or more the whole width
    const measure = () => { const w = place.clientWidth; if (w) page.dataset.fit = w > 1300 ? 'wide' : w > 1080 ? 'mid' : w > 760 ? 'low' : 'one'; page.toggleAttribute('data-tall', w > 1080 && innerHeight >= 1150 && !some); page.toggleAttribute('data-big', w > 1980 && innerHeight >= 1150); page.toggleAttribute('data-short', w > 1080 && innerHeight >= 700 && (innerHeight < 930 || (many && innerHeight < 1150))); };
    addEventListener('resize', measure);
    new ResizeObserver(measure).observe(place); measure();
    /* Many tabs, or a narrow page: the head takes a second line, and the arena goes down by as much. */
    const head = page.querySelector('.masthead');
    new ResizeObserver(() => page.style.setProperty('--more', Math.max(0, head.offsetHeight - (page.dataset.fit === 'one' ? 84 : 40)) + 'px')).observe(head);
    const arena = Look.el('<section class="arena" aria-label="The fight"><canvas class="ground" aria-hidden="true"></canvas><div class="ring"></div>'
      + '<div class="life"><i></i><b></b></div><div class="clock"><span class="when"></span><span class="dealt"></span></div></section>');
    body.prepend(arena);
    const duel = $('tcDuel');
    arena.querySelector('.ring').append(duel);
    const fightHead = document.querySelector('.tc-fight > header');
    arena.querySelector('.clock').prepend(fightHead);
    arena.append($('tcNumbers'));
    const target = document.querySelector('.tc-target');
    const go = Look.el('<button type="button" class="to-hall">Change target</button>');
    target.append($('tcStatus'), go);
    const hall = Look.el('<section class="card hall"></section>'), list = $('tcBosses');
    hall.append(target.querySelector('header'), list);
    body.append(hall);
    const curve = Look.el('<section class="card curve"></section>'); curve.append($('tcGraph')); body.append(curve);
    /* The hall opens over the slots and the plates, and closes on the target taken. */
    const kinds = Look.el('<div class="c-kinds" role="group" aria-label="Kind of target"></div>'), hallHead = hall.querySelector('header');
    hallHead.append(kinds); Look.pages(list, { bar: hallHead, row: '.tc-boss' });
    const shut = Look.el('<button type="button" class="shut">Close</button>'); hallHead.append(shut);
    let kind = '';
    const showKind = role => {
      kind = role; list.scrollTop = 0;
      for (const one of list.querySelectorAll('.tc-target-group')) one.classList.toggle('is-shown', one.dataset.role === role);
      const typed = list.classList.contains('is-searching');
      for (const one of kinds.children) one.setAttribute('aria-pressed', String(!typed && one.dataset.role === role));
      list.lookPages();
    };
    const choose = open => {
      body.classList.toggle('is-choosing', open); go.textContent = open ? 'Keep this target' : 'Change target';
      if (!open) return;
      const now = list.querySelector('.tc-boss.is-on'), group = now && now.closest('.tc-target-group');
      if (group) showKind(group.dataset.role);
      if (now) for (let i = 0; i < 9 && now.getBoundingClientRect().bottom > list.getBoundingClientRect().bottom + 1; i++) hall.querySelector('.look-pages').lastChild.click();
      list.querySelectorAll('.tc-charm').forEach(grow);
      if (!matchMedia('(pointer: coarse)').matches) $('tcFoeSearch').focus({ preventScroll: true });
      if (!/wide|mid/.test(page.dataset.fit)) hall.scrollIntoView({ block: 'nearest' });
    };
    kinds.addEventListener('click', event => { const one = event.target.closest('button'); if (one) { showKind(one.dataset.role); list.querySelectorAll('.tc-charm').forEach(grow); } });
    go.addEventListener('click', () => choose(!body.classList.contains('is-choosing')));
    shut.addEventListener('click', () => { choose(false); go.focus({ preventScroll: true }); });
    hall.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('tcFoeSearch').value) { choose(false); go.focus({ preventScroll: true }); } });
    list.addEventListener('click', event => { if (event.target.closest('.tc-boss')) { choose(false); go.focus({ preventScroll: true }); } });
    // As many whole rows as the hall has room for.
    const whole = () => { const one = list.querySelector('.is-shown .tc-boss, .is-found'); if (!one || !/wide|mid/.test(page.dataset.fit)) { list.style.flex = ''; return; }
      const row = one.offsetHeight + 3, room = hall.getBoundingClientRect().bottom - 14 - list.getBoundingClientRect().top; if (room > row) list.style.flex = '0 0 ' + (Math.floor((room + 3) / row) * row - 3) + 'px'; };
    new ResizeObserver(whole).observe(hall);
    let was = false;
    const seek = () => { showKind(kind); list.querySelectorAll('.is-found .tc-charm').forEach(grow); };
    hall.addEventListener('input', seek);
    new MutationObserver(() => { const now = list.classList.contains('is-searching'); if (now !== was) { was = now; seek(); } }).observe(list, { attributes: true, attributeFilter: ['class'] });
    /* The search: its rows by name; the right plate is hers or the curve's. */
    const seekCard = document.querySelector('.tc-optimize'), tools = seekCard.querySelector('.tc-opt-toolbar'), rows = Look.el('<div class="c-rows"></div>');
    for (const [one, name] of [['.tc-hands', 'Change'], ['.tc-search-pool', 'Include']]) { const row = Look.el('<div class="c-row"><i>' + name + '</i></div>'); row.append(tools.querySelector(one)); rows.append(row); }
    $('tcGoals').after(rows); seekCard.querySelector('.tc-calc-row').append($('tcSaid')); $('tcNow').before($('tcKept'));
    const turns = () => Look.el('<div class="c-turns" role="group" aria-label="Right plate"><button type="button" data-right="seek">Optimize build for</button><button type="button" data-right="curve">Damage by target <i>DEF</i></button></div>');
    const right = id => { body.dataset.right = id; for (const one of body.querySelectorAll('.c-turns button')) one.setAttribute('aria-pressed', String(one.dataset.right === id)); };
    seekCard.querySelector('header h2').replaceWith(turns()); curve.prepend(turns());
    body.addEventListener('click', event => { const one = event.target.closest('.c-turns button'); if (!one) return; right(one.dataset.right); const same = [...body.querySelectorAll('.c-turns [data-right="' + one.dataset.right + '"]')].find(each => each.offsetParent); if (same) same.focus(); });
    right('seek');
    // In a low window one plate stands under the slots: the piece chosen, the search or the curve.
    const more = Look.el('<div class="c-more" role="group" aria-label="Under the slots"><button type="button" data-low="seek">Optimize</button><button type="button" data-low="curve">Damage by <i>DEF</i></button></div>');
    const low = id => { body.dataset.low = id; for (const one of more.children) one.setAttribute('aria-pressed', String(one.dataset.low === id)); if (id !== 'gear') right(id); };
    more.addEventListener('click', event => { const one = event.target.closest('button'); if (one) low(one.dataset.low); });
    body.append(more); low('gear');
    Look.keep('#tcMix', box => { const now = box.children.length > 4; if (now && !many) low('seek'); many = now; some = box.children.length > 1; measure(); });

    // The words the fight wrote on its canvas.
    const life = arena.querySelector('.life'), when = arena.querySelector('.when'), dealt = arena.querySelector('.dealt');
    const put = (node, said) => { if (node.textContent !== said) node.textContent = said; };
    const figure = said => Number(said.replace(/[^\d]/g, ''));
    let over = false;
    stage(duel, said => {
      let one;
      if ((one = /^([\d.,\s]+) \/ ([\d.,\s]+)$/.exec(said))) {
        const left = figure(one[1]) / Math.max(1, figure(one[2]));
        life.firstChild.style.width = (left * 100).toFixed(1) + '%'; over = left <= 0;
        if (!over) put(life.lastChild, said);
      } else if ((one = /^(.+s) · (.+)$/.exec(said))) { put(when, one[1]); put(dealt, one[2]); }
      else if (/^dead in/.test(said)) put(life.lastChild, said);
    });
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => own * BIG });

    const load = src => new Promise(done => { const i = new Image(); i.onload = () => done(i); i.src = src; });
    const [tiles, props] = await Promise.all([load('assets/realm-tiles/abandoned-city.png'), load('assets/realm-tiles/abandoned-city-props.png')]);
    const fit = () => {
      const box = arena.getBoundingClientRect(), at = duel.getBoundingClientRect(), left = document.querySelector('.tc-char').getBoundingClientRect();
      const beside = left.top < box.bottom - 40 && left.right < box.right - 300;
      hero = ((beside ? left.right + 44 : box.left + 14) - at.left) / BIG;
      floor(arena.querySelector('.ground'), tiles, props);
      const tall = /wide|mid/.test(page.dataset.fit) ? Math.round(arena.clientHeight * 1.06) + 'px' : '';
      if (page.style.getPropertyValue('--ring') !== tall) page.style.setProperty('--ring', tall);
    };
    new ResizeObserver(fit).observe(arena); fit();

    /* The four slots, as the game draws them, and one plate for the piece that is chosen. */
    const gear = document.querySelector('.tc-gear-card');
    const slots = Look.el('<div class="slots" role="group" aria-label="Gear"></div>'); gear.before(slots);
    document.querySelector('.tc-gear-foot').insertBefore(gear.querySelector('header'), $('tcTakeAll'));
    let on = Math.max(0, [...$('tcGear').children].findIndex(one => !one.querySelector('.tc-never'))); // the first piece that takes enchantments
    const show = () => { [...slots.children].forEach((one, i) => one.setAttribute('aria-pressed', String(i === on)));
      [...$('tcGear').children].forEach((one, i) => one.classList.toggle('is-shown', i === on));
      $('tcGear').querySelectorAll('.is-shown .tc-item-pick .sheet-art').forEach(one => enlarge(one, one.closest('.tc-icon-big').clientWidth - 4));
      $('tcGear').querySelectorAll('.is-shown .tc-ench > .tc-charm').forEach(one => enlarge(one, 32)); };
    slots.addEventListener('click', event => {
      const at = [...slots.children].indexOf(event.target.closest('.slot'));
      if (at < 0) return;
      const seen = !page.hasAttribute('data-short') || body.dataset.low === 'gear'; low('gear');
      if (at === on && seen) $('tcGear').children[at].querySelector('.tc-item-pick').click(); else { on = at; show(); }
    });
    const split = one => { if (!one.dataset.cut) { one.dataset.cut = '1'; one.innerHTML = one.innerHTML.split(' · ').map(bit => '<span class="bit">' + bit + '</span>').join(''); } };
    /* What is on a piece, by name: one line to a slot, a gold corner on what is kept. */
    const glance = slot => {
      const said = Look.el('<span class="on"></span>'), name = slot.querySelector('.tc-item-name');
      const title = document.createElement('strong'); title.textContent = name && name.firstChild.textContent.trim() !== 'nothing' ? name.firstChild.textContent.trim() : slot.querySelector('.tc-item-where').firstChild.textContent; said.append(title);
      for (const one of slot.querySelectorAll('.tc-ench')) {
        const line = document.createElement('span'), pic = one.querySelector('.tc-charm'), word = one.querySelector('.tc-ench-pick > b, .tc-ench-pick > em');
        if (one.classList.contains('is-held')) line.className = 'is-kept';
        if (pic) line.append(pic.cloneNode(true)); line.append(word.cloneNode(true)); said.append(line);
      }
      const never = slot.querySelector('.tc-never');
      if (never) { const line = document.createElement('span'); line.className = 'none'; line.textContent = never.textContent; said.append(line); }
      return said;
    };
    Look.keep('#tcGear', box => {
      const had = document.activeElement && slots.contains(document.activeElement);
      slots.replaceChildren(...[...box.children].map((slot, i) => {
        const icon = slot.querySelector('.tc-icon-big'), worth = slot.querySelector('.tc-worth'), name = slot.querySelector('.tc-item-name');
        const one = Look.el('<button type="button" class="slot"><span class="pic"></span></button>'), pic = one.firstChild;
        if (!matchMedia('(hover: none)').matches) one.title = NAMES[i] + ': ' + (name ? name.firstChild.textContent.trim() : '');
        if (icon) pic.append(icon.cloneNode(true));
        if (worth && name.contains(worth)) pic.append(Look.el('<b>' + worth.textContent + '</b>'));
        one.append(glance(slot));
        return one;
      }));
      slots.querySelectorAll('.pic .sheet-art').forEach(one => enlarge(one, one.closest('.pic').clientWidth));
      box.querySelectorAll('.tc-bits, .tc-ench-pick > u').forEach(split);
      for (const slot of box.children) {
        const head = slot.querySelector('.tc-slot-head');
        if (!head || slot.querySelector('.c-facts')) continue;
        const never = slot.querySelector('.tc-never'), pick = slot.querySelector('.tc-item-pick');
        const said = Look.el('<div class="c-facts"></div>'), acts = Look.el('<div class="c-acts"></div>'), seals = Look.el('<div class="c-seals"><header></header></div>');
        for (const child of [...head.children]) if (child !== pick) (child.matches('.tc-bits, .tc-loot, .tc-loot-note, .tc-vs-item') ? said : child.matches('.tc-never, .tc-slots-pick') ? seals.firstChild : acts).append(child);
        if (never) { slot.classList.add('is-plain'); seals.append(said); }
        else { head.append(said); seals.firstChild.prepend(Look.el('<b>Enchantments</b>')); }
        head.append(acts); seals.append(slot.querySelector('.tc-ench-strip')); slot.append(seals);
      }
      show();
      if (had) slots.children[on].focus();
    });
    // The arrows go from row to row of the targets: how many stand in one.
    const count = () => { const grid = list.querySelector('.is-shown .tc-target-grid'), n = grid && grid.offsetWidth ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1; body.style.setProperty('--cols', n); };
    new ResizeObserver(count).observe(list);
    Look.keep('#tcBosses', box => {
      const groups = [...box.querySelectorAll('.tc-target-group')];
      for (const one of groups) one.open = true;
      for (const one of box.querySelectorAll('.tc-boss')) if (!one.querySelector('.c-who')) { const name = document.createElement('span'); name.className = 'c-who'; name.textContent = one.dataset.boss; one.append(name); }
      kinds.replaceChildren(...groups.map(one => { const [name, many] = one.querySelector('summary').children, key = Look.el('<button type="button"></button>');
        key.dataset.role = one.dataset.role; key.append(name.textContent, ' ', Object.assign(document.createElement('i'), { textContent: many.textContent })); return key; }));
      showKind(kind || groups[0].dataset.role); count();
    });
    Look.keep('#tcPicker', box => { for (const one of box.querySelectorAll('.tc-icon-big > .sheet-art')) enlarge(one, one.parentNode.clientWidth); });
    Look.keep('.tc-face', box => { for (const one of box.querySelectorAll('i, .roster-sprite')) enlarge(one, 48); }, { attributes: true, attributeFilter: ['style', 'hidden'] });
  });
})();
