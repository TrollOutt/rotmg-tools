/* "The Rose of Seals": the heart of the rose, the petals the rarity keeps shut, the road's stops, and the wall by family. The page's own boxes stay the page's. */
(function () {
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
  leaves('#pickerList', '.item-line, .picker-list > .picker-row', '.picker');
  const GEM = ['uncommon', 'rare', 'legendary', 'divine'];
  const touch = () => matchMedia('(hover: none)').matches;
  const small = (selector, from, to) => Look.keep(selector, box => box.querySelectorAll('.figure > small').forEach(one => { const said = one.textContent.replace(from, to); if (said !== one.textContent) one.textContent = said; }));

  /* The width the page really has, a large screen, and whether the road fits with its stops open: all measured. */
  let page = null, open = 0;
  const sized = new ResizeObserver(() => page && fit());       // the page, and the road itself: it shows, or its letters arrive, after it is written
  function fit() {
    const wide = page.clientWidth, layout = page.querySelector('.layout');
    if (!wide) return;
    page.dataset.fit = wide > 1300 ? 'wide' : wide > 1080 ? 'mid' : wide > 860 ? 'low' : 'one';
    page.toggleAttribute('data-big', innerWidth > 1980 && innerHeight > 1120 && page.parentElement.clientWidth > 1980);
    page.dataset.road = 'all'; page.removeAttribute('data-short');
    if (/wide|mid/.test(page.dataset.fit) && page.querySelector('.plan-steps')) for (const road of ['tight', 'one']) if (layout.scrollHeight > layout.clientHeight + 1) page.dataset.road = road;
    page.toggleAttribute('data-short', page.dataset.road === 'one' && layout.scrollHeight > layout.clientHeight + 1);
    /* a name that takes two lines is written smaller, so that both stay in its line */
    page.querySelectorAll('.plan-target > span:not(.artifact-sheet)').forEach(name => { name.classList.remove('two-lines'); if (name.offsetHeight > 34) name.classList.add('two-lines'); });
  }
  Look.ready('#pageEnchant').then(one => { page = one; sized.observe(page); });
  Look.keep('#status', box => { const said = box.textContent.replace(/^Game data · u/, 'U').replace(/ · /g, ', '); if (said !== box.textContent) box.textContent = said; });
  small('#summary', ' · ', ', ');

  /* The road: each stop can be pressed; only when they do not all fit does it matter which one is. */
  Look.keep('#buildPlan', root => {
    const stops = [...root.querySelectorAll('.plan-steps > li')], page = document.getElementById('pageEnchant');
    if (open >= stops.length) open = 0;
    page.dataset.stops = stops.length;
    if (stops.length) stops[0].parentElement.style.setProperty('--stops', stops.length);
    const show = () => stops.forEach((stop, i) => { stop.classList.toggle('is-open', i === open); stop.querySelector('.road-open').setAttribute('aria-expanded', i === open); });
    stops.forEach((stop, i) => {
      if (stop.querySelector('.road-open')) return;
      const key = Look.el('<button type="button" class="road-open"></button>');
      const name = stop.querySelector('.plan-target > span:not(.artifact-sheet)');
      key.setAttribute('aria-label', 'Step ' + (i + 1) + ': ' + name.textContent);
      key.addEventListener('click', () => { open = i; show(); });
      stop.append(key);
    });
    if (stops.length) { show(); sized.observe(stops[0].parentElement); }
    fit();
  });
  Look.keep('#slotList', () => page && fit());
  Look.ready('#artifactCard .table-scroll').then(list => Look.pages(list, { row: 'tbody tr' }));

  Look.ready('#slotList').then(() => {
    const card = document.querySelector('#pageEnchant .step[data-step="2"]');
    const ground = Look.el('<div class="rose-ground" aria-hidden="true">' + GEM.map(g => '<button type="button" tabindex="-1"><img src="' + asset('GUI Files', 'Item Rarities', g + '_scaled_8x.png') + '" alt="">' + g[0].toUpperCase() + g.slice(1) + '</button>').join('') + '</div>');
    const heart = Look.el('<button type="button" class="rose-heart"></button>');
    heart.addEventListener('click', () => { const change = document.getElementById('changeItem'); if (change) change.click(); });
    /* A petal kept shut is pressed like the rarity that opens it. */
    ground.addEventListener('click', event => { const pane = event.target.closest('button'), key = pane && document.querySelector('.rarity-key[data-rarity="' + ([...ground.children].indexOf(pane) + 1) + '"]'); if (key) key.click(); });
    card.append(ground, heart);
    let drawn = '';
    Look.keep('#pageEnchant .column.config', () => {
      const shut = document.querySelectorAll('#slotList .slot-card').length;
      [...ground.children].forEach((pane, i) => pane.classList.toggle('is-open', i < shut));
      const item = document.getElementById('awakenedItem').value;
      const known = typeof resolveItem === 'function' && item ? resolveItem(item) : null, key = item + (state.itemArt ? 1 : 0);
      if (key === drawn) return;
      drawn = key;
      heart.setAttribute('aria-label', item ? item + ': choose another item' : '');
      if (!touch()) heart.title = heart.getAttribute('aria-label');
      heart.innerHTML = item ? picture(item, known && known.awokenKey, 128, 'rose-pic') : '';
    }, { attributes: true, attributeFilter: ['aria-pressed'] });
  });

  /*
   * The wall by family: the rail names them all, the window shows the chosen one, turned like
   * pages when it is long. The page writes the whole wall at each search; the families that are not
   * shown wait outside the list, so the keyboard walks only what is on screen.
   * A search or a filter shows what it found in every family, and the rail then narrows it.
   */
  const TYPES = [['WEAPON', 'Weapons'], ['ABILITY', 'Abilities'], ['ARMOR', 'Armor'], ['RING', 'Rings']];
  let chosen = '', rail = null, head = null, turn = null;
  const kept = new Map();
  function families() {
    const all = new Map(AppData.familyOrder.map(name => [name, null]));
    for (const [type] of TYPES) all.set('Any ' + TYPE_LABEL[type].toLowerCase(), null);
    for (const entry of itemEntries().filter(one => !one.copyOf).sort(byRank)) {
      const name = entry.resolved && entry.resolved.tiered ? 'Any ' + TYPE_LABEL[entry.resolved.type].toLowerCase() : entry.kind.familyName || 'Rings';
      if (all.has(name) && !all.get(name)) all.set(name, entry);
    }
    return [...all].filter(([, entry]) => entry).map(([name, entry]) => ({ name, entry, type: entry.resolved && entry.resolved.type || 'RING' }));
  }
  /* A placeholder ("Tier 9 Weapon") is known by a real item of that tier. */
  function face(name, most, className) {
    const known = resolveItem(name), tier = known && known.tiered && /^Tier (\d+)/.exec(name);
    const order = one => AppData.familyOrder.indexOf(one.kind.familyName);
    const real = tier ? itemEntries().filter(one => !one.copyOf && one.resolved && !one.resolved.tiered && one.resolved.type === known.type && one.kind.tier === Number(tier[1])).sort((a, b) => order(a) - order(b))[0] : null;
    return real ? picture(real.name, real.resolved && real.resolved.awokenKey, most, className) : picture(name, known && known.awokenKey, most, className) ;
  }
  function searching() { return Boolean(document.getElementById('wallSearch').value.trim() || document.querySelector('#wallFilters [aria-pressed="true"]')); }
  function build(wall) {
    rail = Look.el('<nav class="wall-rail" aria-label="Families"></nav>');
    const all = families();
    rail.innerHTML = TYPES.map(([type, word]) => '<section><h3>' + word + '</h3>' + all.filter(one => one.type === type).map(one =>
      '<button type="button" data-family="' + one.name + '"' + (/^Any /.test(one.name) ? ' class="is-any"' : '') + '>' + '<span>' + face(one.entry.name, 24, 'fam-pic') + '</span><b>' + one.name + '</b><small></small></button>').join('') + '</section>').join('');
    rail.addEventListener('click', event => {
      const key = event.target.closest('[data-family]');
      if (!key) return;
      chosen = searching() && chosen === key.dataset.family ? '' : key.dataset.family;
      show(true);
      if (/low|one/.test(document.getElementById('pageEnchant').dataset.fit)) document.querySelector('.wall-window').scrollIntoView({ block: 'start' });
    });
    const main = wall.querySelector('.wall-main'), list = document.getElementById('wallList');
    main.before(rail);
    const pane = Look.el('<div class="wall-window"><header><b></b><span></span></header></div>');
    head = pane.firstElementChild;
    list.before(pane); pane.append(list);
    turn = Look.pages(list, { bar: head, row: '.wall-item' });
    list.addEventListener('scroll', () => { document.getElementById('wallTip').hidden = true; });
    const foot = Look.el('<div class="shelf-turn"></div>');
    wall.append(foot);
    Look.pages(document.getElementById('wallShelf'), { bar: foot, row: '.shelf-item' });
    new ResizeObserver(() => size(list)).observe(pane);
  }
  /* As large as the room allows: names under the sprites while they hold in two pages; past that the sprites alone, and the name on the pointed one. */
  function size(list) {
    const cells = [...list.querySelectorAll('.wall-item')], many = cells.length, wide = list.clientWidth + 4, tall = list.clientHeight + 4;
    if (!many || !wide) return;
    const flow = touch() || /low|one/.test(document.getElementById('pageEnchant').dataset.fit), room = (w, h) => Math.floor(wide / (w + 4)) * Math.max(1, Math.floor(tall / (h + 4)));
    const way = !flow && room(206, 194) >= many ? 'giant' : !flow && room(176, 158) >= many ? 'huge' : !flow && room(134, 122) >= many ? 'large' : flow || cells[0].matches('.is-tier') || room(118, 104) * 2 >= many ? 'named' : 'bare';
    if (list.dataset.way === way && !cells.some(cell => !cell.dataset.face)) return;
    list.dataset.way = way;
    list.style.setProperty('--cell', { giant: 206, huge: 176, large: 134, named: flow ? 100 : 118, bare: 62 }[way] + 'px'); list.style.setProperty('--tall', { giant: 194, huge: 158, large: 122, named: 104, bare: 62 }[way] + 'px');
    for (const cell of cells) {
      const name = cell.dataset.item, { rank } = appData.itemKind(name), any = cell.classList.contains('is-tier');
      cell.dataset.face = '1';
      cell.innerHTML = face(name, { giant: 128, huge: 96, large: 64 }[way] || 48, 'wall-pic') + (way === 'bare' ? '' : '<b></b>' + (rank && !any ? '<i class="rank rank-' + (/^T/.test(rank) ? 't' : rank.toLowerCase()) + '">' + rank + '</i>' : ''));
      if (way !== 'bare') cell.querySelector('b').textContent = any ? rank : name;
    }
  }
  function show(turned) {
    const list = document.getElementById('wallList');
    if (!kept.has(chosen)) chosen = searching() || !kept.size ? '' : kept.keys().next().value;
    const on = chosen ? [kept.get(chosen)] : [...kept.values()];
    if (kept.size) list.replaceChildren(...on);
    list.querySelectorAll('.wall-item').forEach((cell, i) => { cell.tabIndex = i ? -1 : 0; });
    const count = on.reduce((sum, one) => sum + one.querySelectorAll('.wall-item').length, 0);
    head.children[0].textContent = chosen || (kept.size ? 'Found' : 'Nothing found');
    head.children[1].textContent = count || '';
    rail.querySelectorAll('[data-family]').forEach(key => {
      const own = kept.get(key.dataset.family);
      key.disabled = !own; key.setAttribute('aria-pressed', key.dataset.family === chosen);
      key.lastElementChild.textContent = own ? own.querySelectorAll('.wall-item').length : 0;
    });
    size(list);
    if (turned || list.scrollTop) list.scrollTop = 0;
    turn();
  }
  Look.ready('#itemWall').then(wall => Look.keep('#wallList', list => {
    if (!state.itemArt) return;
    if (!rail) build(wall);
    const fresh = [...list.children].some(one => !one.dataset.kept);
    if (!fresh) return;
    kept.clear();
    list.querySelectorAll('.wall-family').forEach(one => { one.dataset.kept = '1'; kept.set(one.querySelector('h3').firstChild.textContent, one); });
    if (searching()) chosen = '';
    list.dataset.way = '';
    show(true);
  }));

  /* An item's own sprite at a whole number of pixels, in the site's black outline. */
  function picture(name, awoken, most, className) {
    const side = crispSide(name, awoken, most), rect = itemArtRect(name, awoken), art = Look.el(itemArt(name, awoken, side, className) || '<span></span>');
    if (window.RealmOutline) art.style.filter = RealmOutline.filter(side / (rect ? Math.max(rect[2], rect[3]) : 8));
    return art.outerHTML;
  }
})();
