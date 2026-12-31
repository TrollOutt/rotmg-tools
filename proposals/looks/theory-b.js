/* Theory Crafting, "The Workbench": the whole bench in one window, targets as a table, the figures largest. */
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
  function facts(box) {
    for (const one of box.querySelectorAll('.tc-bits, .tc-ench-pick > u')) {
      if (one.dataset.cut) continue;
      one.dataset.cut = '1';
      one.innerHTML = one.innerHTML.split(' · ').map(bit => '<span class="bit">' + bit + '</span>').join('');
    }
  }
  /* An item is outlined as the characters are, by the site's rule: black, from the size its pixels are shown at. */
  const sheets = new Map();
  function ink(node) {
    const url = /url\("?([^")]+)/.exec(getComputedStyle(node).backgroundImage);
    if (!url || !window.RealmOutline || node.style.filter) return;
    if (!sheets.has(url[1])) sheets.set(url[1], new Promise(done => { const i = new Image(); i.onload = () => done(i.naturalWidth); i.onerror = () => done(0); i.src = url[1]; }));
    sheets.get(url[1]).then(wide => { if (wide) node.style.filter = window.RealmOutline.filter(parseFloat(getComputedStyle(node).backgroundSize) / wide); });
  }
  /* A piece of gear is a row: what it is and does on the left, its enchantments, a line and a gem each, on the right. */
  function rows(box) {
    facts(box);
    box.querySelectorAll('.tc-icon-big > .sheet-art').forEach(ink);
    for (const slot of box.querySelectorAll('.tc-slot')) {
      const head = slot.querySelector('.tc-slot-head');
      if (!head || slot.querySelector('.b-facts')) continue;
      const said = Look.el('<div class="b-facts"></div>'), acts = Look.el('<div class="b-acts"></div>'), links = Look.el('<div class="b-links"></div>');
      const seals = Look.el('<div class="b-seals"></div>');
      for (const one of [...head.children]) {
        if (one.matches('.tc-item-pick')) continue;
        (one.matches('.tc-take, .tc-index-open') ? links : one.matches('.tc-hold, .tc-ban') ? acts : one.matches('.tc-slots-pick, .tc-never') ? seals : said).append(one);
      }
      acts.prepend(...acts.querySelectorAll('.tc-hold'));
      head.append(said, acts, links);
      seals.append(slot.querySelector('.tc-ench-strip'));
      slot.append(seals);
    }
  }
  /* A target is a row too; its life and defence are already in the button's title. */
  function targets(box) {
    for (const one of box.querySelectorAll('.tc-boss')) {
      if (one.querySelector('.b-who')) continue;
      const said = /^(.*) — ([\d,.\s]+) life, (-?\d+)/.exec(one.title);
      const add = (kind, text) => { const s = document.createElement('span'); s.className = kind; s.textContent = text; one.append(s); };
      add('b-who', said ? said[1] : one.dataset.boss);
      if (said) { add('b-life', said[2]); add('b-def', said[3]); }
    }
  }
  /* The curve is drawn 128 high and shown larger: the pointer is read at the scale it is shown at. */
  function curve(box) {
    const svg = box.querySelector('svg');
    if (!svg || svg.dataset.k) return;
    svg.dataset.k = '1';
    svg.getBoundingClientRect = () => {
      const r = Element.prototype.getBoundingClientRect.call(svg), k = svg.currentCSSZoom || parseFloat(getComputedStyle(box).zoom) || 1;
      const x = window.event && 'clientX' in window.event ? window.event.clientX : r.left;
      return new DOMRect(x - (x - r.left) / k, r.top, r.width / k, r.height / k);
    };
  }
  function penOf(canvas) {
    const pen = canvas.getContext('2d'), font = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font');
    Object.defineProperty(pen, 'font', { get() { return font.get.call(pen); },
      set(said) { font.set.call(pen, said.replace(/ui-monospace, monospace/, '"Barlow SC", sans-serif').replace(/(\d+)px/, (m, n) => Math.round(n * 1.25) + 'px')); } });
    const fill = pen.fillText;
    pen.fillText = (said, x, y) => fill.call(pen, said.replace(' · ', '    '), x, y);
    /* The bench's own ground is near black, where a black outline is lost: the reader's grey is laid over it. */
    let first = true;
    const wipe = pen.clearRect, draw = pen.drawImage;
    pen.clearRect = (...a) => { first = true; wipe.apply(pen, a); };
    pen.drawImage = (...a) => {
      draw.apply(pen, a);
      if (!first) return;
      first = false;
      pen.save(); pen.globalCompositeOperation = 'lighter'; pen.fillStyle = Look.tone('--g46'); pen.fillRect(0, 0, canvas.width, canvas.height); pen.restore();
    };
  }

  Look.ready('#tcNumbers .figure').then(() => {
    const body = $('tcBody'), gear = document.querySelector('.tc-gear-card'), foe = document.querySelector('.tc-target'), search = document.querySelector('.tc-optimize'), man = document.querySelector('.tc-char');
    const side = Look.el('<div class="b-side"></div>');
    body.append(side); side.append(man, search);
    // One window as long as the bench is wide enough for its three areas.
    const bench = Look.el('<div class="b-bench"></div>'), page = $('pageTheory');
    body.before(bench); bench.append(body);
    const measure = () => { const wide = bench.clientWidth; page.classList.toggle('is-one', wide > 860); page.classList.toggle('is-low', wide > 860 && wide <= 1340 && innerHeight >= 700 && innerHeight < 900); page.classList.toggle('is-big', wide > 1980 && innerHeight > 1120); };
    new ResizeObserver(measure).observe(bench); addEventListener('resize', measure);
    man.querySelector('header').append(man.querySelector('.tc-lvl-said'));
    // The gear is a table: its header names the columns, its foot says what comes next.
    gear.prepend($('tcNumbers'));
    const head = gear.querySelector('header'), title = Look.el('<span></span>');
    document.querySelector('.tc-gear-foot').insertBefore(head.querySelector('.header-aside'), $('tcTakeAll'));
    title.append(head.querySelector('h2'), Look.el('<i>Worth</i>'));
    head.append(title, Look.el('<span class="b-seals-head"><span class="b-head">Enchantments</span><i>Worth</i></span>'));
    foe.insertBefore($('tcFoe'), foe.querySelector('header').nextSibling);
    foe.insertBefore($('tcStatus'), $('tcBosses'));
    // One kind of target at a time, a page of it at a time.
    const kinds = Look.el('<div class="b-kinds" role="group" aria-label="Kind of target"></div>'), list = $('tcBosses');
    foe.insertBefore(kinds, list);
    foe.insertBefore(Look.el('<div class="b-cols"><i class="is-hp">HP</i><i class="is-def">DEF</i></div>'), $('tcBosses'));
    // What for, then what it may touch: each row with its name beside it.
    const tools = search.querySelector('.tc-opt-toolbar');
    $('tcGoals').after(tools);
    for (const [one, name] of [['.tc-hands', 'Change'], ['.tc-search-pool', 'Include']]) {
      const row = Look.el('<div class="b-row"><i>' + name + '</i></div>'), set = tools.querySelector(one);
      set.before(row); row.append(set);
    }
    search.querySelector('.tc-calc-row').append($('tcSaid')); // what the search found stays with its button
    penOf($('tcDuel'));
    Look.keep('#tcGear', rows);
    let kind = '', foeSaid = '';
    const show = role => {
      kind = role; list.scrollTop = 0;
      for (const one of list.querySelectorAll('.tc-target-group')) one.classList.toggle('is-shown', one.dataset.role === role);
      for (const one of kinds.children) one.setAttribute('aria-pressed', String(one.dataset.role === role));
    };
    // The page of the list that holds the target fought.
    const reach = () => {
      const on = list.querySelector('.tc-boss.is-on'), group = on && on.closest('.tc-target-group');
      if (!on || !group || !list.clientHeight) return;
      foeSaid = on.dataset.boss; show(group.dataset.role);
      const tall = on.offsetHeight, page = Math.max(1, Math.floor(list.clientHeight / tall)), at = [...group.querySelectorAll('.tc-boss')].indexOf(on);
      list.scrollTop = Math.floor(at / page) * page * tall;
    };
    kinds.addEventListener('click', event => { const one = event.target.closest('button'); if (one) show(one.dataset.role); });
    Look.keep('#tcBosses', box => {
      targets(box);
      const groups = [...box.querySelectorAll('.tc-target-group')];
      for (const one of groups) one.open = true;
      kinds.replaceChildren(...groups.map(one => { const [name, many] = one.querySelector('summary').children;
        const key = Look.el('<button type="button"></button>'); key.dataset.role = one.dataset.role; key.append(name.textContent.split(' ')[0].replace('Dungeon', 'Dungeons'), ' ', Object.assign(document.createElement('i'), { textContent: many.textContent })); return key; }));
      show(kind || groups[0].dataset.role); foeSaid = '';
    });
    Look.pages(list, { bar: foe.querySelector('.b-cols'), row: '.tc-boss' });
    foe.querySelector('.b-cols').prepend(foe.querySelector('.look-pages'));
    // Another target, from here or from another build: its page.
    const follow = () => { const on = list.querySelector('.tc-boss.is-on'); if (on && on.dataset.boss !== foeSaid && !list.classList.contains('is-searching')) reach(); };
    new MutationObserver(follow).observe($('tcFoe'), { childList: true, subtree: true, characterData: true });
    // What is found is a list of its own, from its first page, and no kind is pressed for it.
    const seek = () => { const typed = list.classList.contains('is-searching'); list.scrollTop = 0; list.lookPages();
      for (const one of kinds.children) one.setAttribute('aria-pressed', String(!typed && one.dataset.role === kind)); if (!typed) { foeSaid = ''; follow(); } };
    foe.addEventListener('input', seek);
    let was = false;
    new MutationObserver(() => { const now = list.classList.contains('is-searching'); if (now !== was) { was = now; seek(); } }).observe(list, { attributes: true, attributeFilter: ['class'] });
    // As many whole rows as the area holds.
    const whole = () => { const row = parseFloat(getComputedStyle(foe).getPropertyValue('--row')) || 40, room = foe.getBoundingClientRect().bottom - list.getBoundingClientRect().top;
      list.style.flex = page.classList.contains('is-one') && room > row ? '0 0 ' + (Math.floor((room - 1) / row) * row + 1) + 'px' : ''; };
    const refit = () => { whole(); foeSaid = ''; follow(); };
    new ResizeObserver(refit).observe(foe); new ResizeObserver(refit).observe($('tcFoe')); refit();
    // Three areas that take turns where the window is not wide enough for them.
    const turns = Look.el('<div class="b-turns" role="group" aria-label="Left area">' + [['foe', 'Target'], ['man', 'Character'], ['seek', 'Optimize']].map(([id, name]) => '<button type="button" data-turn="' + id + '">' + name + '</button>').join('') + '</div>');
    const turn = id => { body.dataset.turn = id; for (const one of turns.children) one.setAttribute('aria-pressed', String(one.dataset.turn === id)); };
    turns.addEventListener('click', event => { const one = event.target.closest('button'); if (one) turn(one.dataset.turn); });
    body.prepend(turns); turn('foe');
    // The gear and the fight, where the window is too low for both.
    const views = Look.el('<div class="b-views" role="group" aria-label="Under the figures"><button type="button" data-view="gear">Gear</button><button type="button" data-view="fight">Fight</button></div>');
    const view = id => { body.dataset.view = id; for (const one of views.children) one.setAttribute('aria-pressed', String(one.dataset.view === id)); };
    views.addEventListener('click', event => { const one = event.target.closest('button'); if (one) view(one.dataset.view); });
    $('tcNumbers').after(views); view('gear');
    /* With several goals the side column has no room for their shares: they go where the curve is, and the two take turns. */
    const read = document.querySelector('.tc-fight-read'), mix = $('tcMix'), now = $('tcNow'), mixAt = mix.nextSibling;
    const shares = Look.el('<div class="b-shares"></div>'), lower = Look.el('<div class="b-lower" role="group" aria-label="Beside the fight"><button type="button" data-lower="shares">Shares</button><button type="button" data-lower="curve">Damage by target <i>DEF</i></button></div>');
    read.prepend(lower, shares);
    const lay = id => { body.dataset.lower = id; for (const one of lower.children) one.setAttribute('aria-pressed', String(one.dataset.lower === id)); };
    lower.addEventListener('click', event => { const one = event.target.closest('button'); if (one) lay(one.dataset.lower); });
    let goals = 0;
    const settle = () => {
      const roomy = page.classList.contains('is-one') && !page.classList.contains('is-low'), count = mix.children.length;
      if (roomy && count > 1) { if (mix.parentNode !== shares) shares.append(mix, now); if (count !== goals || !body.dataset.lower) lay('shares'); }
      else { if (mix.parentNode === shares) { search.insertBefore(mix, mixAt); $('tcUndo').after(now); } delete body.dataset.lower; }
      goals = count;
    };
    Look.keep('#tcMix', settle); new MutationObserver(settle).observe(page, { attributes: true, attributeFilter: ['class'] });
    Look.keep('#tcGraph', curve);
    Look.keep('#tcPicker', box => box.querySelectorAll('.tc-icon-big > .sheet-art').forEach(ink));
  });
})();
