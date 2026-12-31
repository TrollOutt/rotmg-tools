/*
 * "The Rosette": a collection is a small rose window, a light for each of its dungeons,
 * lit when it is done. The rosettes stand in a row over the dungeons, which are all on
 * screen: a portal, a name, what it gives, and its two steps in a place of their own.
 */
(function () {
  'use strict';
  const P = (cx, r, a) => [cx + Math.sin(a) * r, cx - Math.cos(a) * r].map(n => n.toFixed(1)).join(',');
  /* One light between two radii: straight sides, a round head outwards. */
  function light(cx, r0, r1, a, w, gap) {
    const g0 = gap / r0, g1 = gap / r1, l0 = a - w / 2 + g0, l1 = a + w / 2 - g0, half = w / 2 - g1, neck = Math.max(r0 + 3, r1 - half * r1 * .82);
    return `M${P(cx, r0, l0)} L${P(cx, neck, a - half)} Q${P(cx, r1 - (r1 - neck) * .12, a - half * .94)} ${P(cx, r1, a)} Q${P(cx, r1 - (r1 - neck) * .12, a + half * .94)} ${P(cx, neck, a + half)} L${P(cx, r0, l1)} A${r0},${r0} 0 0 0 ${P(cx, r0, l0)} Z`;
  }
  /* A window of so many lights, the first ones lit; past twenty-one, in two rings, past forty in three. */
  function wheel(all, lit) {
    const size = 104, cx = size / 2, rim = cx - 4, eye = 27, k = all > 40 ? 3 : all > 21 ? 2 : 1, step = (rim - eye) / k;
    const mids = Array.from({ length: k }, (_, i) => eye + step * (i + .5)), sum = mids.reduce((a, b) => a + b, 0);
    let left = all, at = 0, s = '';
    mids.forEach((m, i) => {
      const some = i === k - 1 ? left : Math.round(all * m / sum), w = 2 * Math.PI / some; left -= some;
      for (let j = 0; j < some; j++, at++) s += `<path${at < lit ? ' class="is-lit"' : ''} d="${light(cx, eye + step * i + 1, eye + step * (i + 1), w * j + (i % 2 ? w / 2 : 0), w, .9)}"/>`;
    });
    return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle class="r-stone" cx="${cx}" cy="${cx}" r="${cx - 1.5}"/>${s}</svg>`;
  }
  /*
   * Every dungeon of the game the first time; from then on, the ones the reader keeps here.
   * The page writes that choice with its characters: it is held apart, so that trying this look
   * leaves the official page's own filters as they were.
   */
  const KEPT = 'rotmg-enchant-calculator/fame/characters', MINE = 'look-fame-avail', get = Storage.prototype.getItem, set = Storage.prototype.setItem;
  const read = text => { try { return JSON.parse(text) || {}; } catch { return {}; } };
  const ours = store => { const mine = read(get.call(store, MINE)); return Array.isArray(mine) ? mine : ['standard', 'seasonal', 'other']; };
  Storage.prototype.getItem = function (k) {
    const text = get.call(this, k); if (k !== KEPT) return text;
    const all = read(text); return JSON.stringify({ ...all, view: { ...all.view, avail: ours(this) } });
  };
  Storage.prototype.setItem = function (k, v) {
    if (k !== KEPT) return set.call(this, k, v);
    const all = read(v), was = (read(get.call(this, KEPT)).view || {}).avail;
    if (all.view && all.view.avail) set.call(this, MINE, JSON.stringify(all.view.avail));
    return set.call(this, KEPT, JSON.stringify({ ...all, view: { ...all.view, avail: was } }));
  };

  /* The page may have read its own filters before this look came: its chips are pressed until they say what is kept here. */
  const wanted = ours(localStorage);
  function agree() {
    const chips = [...document.querySelectorAll('#pageFame [data-avail]')], off = chip => (chip.getAttribute('aria-pressed') === 'true') !== wanted.includes(chip.dataset.avail);
    for (const chip of [...chips.filter(c => wanted.includes(c.dataset.avail)), ...chips.filter(c => !wanted.includes(c.dataset.avail))]) if (off(chip)) chip.click();
  }

  const script = document.createElement('script'); script.src = 'looks/fame-model.js';
  script.onload = () => Look.ready('#pageFame main.layout').then(main => {
    agree();
    const { watch, esc, count } = FameModel, still = matchMedia('(hover: none)'), phone = matchMedia('(max-width: 760px)'), quiet = () => still.matches || phone.matches;
    const small = Look.el('<section class="r-small" aria-label="Collections"></section>'), grid = Look.el('<div class="r-grid"></div>');
    main.prepend(small);
    const tools = document.querySelector('#pageFame .fame-controls'), head = tools.parentElement.querySelector(':scope > header');
    head.classList.add('r-head'); tools.after(grid);
    // What to run next is asked of the collections picked: it stands at the end of the sum.
    document.querySelector('#pageFame .fame-sum').append(document.getElementById('fameNextCard'));

    grid.addEventListener('click', event => {
      const step = event.target.closest('[data-more], [data-back]'); if (!step) return;
      const name = CSS.escape(step.dataset.more || step.dataset.back);
      document.querySelector(step.dataset.more ? `#fameGrid .fame-tile[data-dungeon="${name}"]` : `#fameGrid [data-less="${name}"]`).click();
    });

    /* As few columns as let every line keep its height; when none does, whole pages of them. */
    function fit() {
      const many = grid.querySelectorAll('.r-tile').length;
      if (!many || phone.matches) { grid.removeAttribute('style'); return; }
      const W = grid.clientWidth, H = grid.parentElement.getBoundingClientRect().bottom - grid.getBoundingClientRect().top, least = 77, most = Math.floor(W / 144);
      let cols = Math.min(most, Math.ceil(W / 230));
      while (cols < most && Math.ceil(many / cols) * least > H) cols++;
      const lines = Math.ceil(many / cols), shown = Math.min(lines, Math.max(1, Math.floor(H / least))), high = Math.min(138, Math.floor(H / shown)), big = high >= 128 && W / cols >= 196;
      grid.style.cssText = `--cols:${cols};--high:${high}px;height:${shown * high}px`;
      grid.classList.toggle('is-big', big);
      Look.pages(grid, { bar: tools });
    }

    let drawn = '';
    watch(grid, model => {
      const picked = model.chosen.some(c => !c.done), names = model.dungeons.map(d => d.name).join('|');
      if (names !== drawn || !grid.firstElementChild) {
        drawn = names;
        grid.innerHTML = model.dungeons.map(d => `<div class="r-tile"><button type="button" class="r-press" data-fm="${esc(d.name)}">${d.art ? `<img src="${esc(d.art)}" alt="">` : '<i></i>'}<b>${esc(d.shown)}</b></button><span class="r-fame"></span>`
          + `<span class="r-step"><button type="button" data-back="${esc(d.name)}" aria-label="${esc(d.shown)}: one step back">−</button><b></b><button type="button" data-more="${esc(d.name)}" aria-label="${esc(d.shown)}: one step on">+</button></span></div>`).join('')
          || '<p class="note">No dungeon matches that.</p>';
      }
      if (model.dungeons.length) [...grid.querySelectorAll('.r-tile')].forEach((tile, i) => {
        const d = model.dungeons[i], [press, fame, step] = tile.children, gives = (/, ([\d,]+) fame at/.exec(d.tile.getAttribute('aria-label')) || [])[1];
        tile.classList.toggle('is-done', d.runs > 0); tile.classList.toggle('is-in', picked && d.wanted); tile.classList.toggle('is-out', picked && !d.wanted);
        press.setAttribute('aria-label', d.tile.getAttribute('aria-label'));
        press.title = quiet() ? '' : gives ? '+' + gives + ' fame' : '';
        fame.textContent = model.sort === 'hard' ? d.next.replace(/<[^>]*>/g, '') : gives ? '+' + gives : 'max';
        fame.classList.toggle('is-hard', model.sort === 'hard');
        step.children[0].disabled = !d.runs; step.children[1].textContent = d.runs; step.children[2].disabled = !gives;
      });
      small.innerHTML = model.collections.map(c => {
        const missing = [...c.row.querySelectorAll('.fame-coll-strip img')], lacks = (/Missing: (.*)/.exec(c.title) || [])[1];
        return `<button type="button" class="r-coll${c.on ? ' is-on' : ''}${c.done ? ' is-done' : ''}" data-fc="${esc(c.id)}" aria-pressed="${c.on}"${lacks && !quiet() ? ` title="${esc(lacks)}"` : ''}>`
          + `<span class="r-mini">${wheel(c.all, c.have)}<b>${c.done ? '✓' : c.have + '/' + c.all}</b></span><span class="r-name">${esc(c.name)}</span>`
          + `<span class="r-worth">+${count(c.worth)} <small>${c.percent}%</small></span>`
          + `<span class="r-lacks">${missing.slice(0, c.left > 4 ? 3 : 4).map(one => `<img src="${esc(one.getAttribute('src'))}" alt="">`).join('')}${c.left > 4 ? `<small>+${c.left - 3}</small>` : ''}</span></button>`;
      }).join('');
      small.style.setProperty('--many', model.collections.length);
      fit();
    });
    small.addEventListener('click', event => { const c = event.target.closest('[data-fc]'); if (c) document.querySelector(`#fameCollections [data-collection="${CSS.escape(c.dataset.fc)}"]`).click(); });
    new ResizeObserver(() => requestAnimationFrame(fit)).observe(grid.parentElement);
    phone.addEventListener('change', fit);
  });
  document.head.append(script);
})();
