/* "The Enchanter's Workshop": the room with the item on its circle, the sockets round it, and the dust in piles. */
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
  const html_ = text => text.replace(/[&"<>]/g, one => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[one]));
  Look.keep('#status', box => { const said = box.textContent.replace(/^Game data · u/, 'U').replace(/ · /g, ', '); if (said !== box.textContent) box.textContent = said; });

  /* The width the page really has, a large screen, and whether the four cards fit open: all measured. */
  let page = null, open = 0;
  const sized = new ResizeObserver(() => page && fit());       // the page, and the road itself: it shows, or its letters arrive, after it is written
  function fit() {
    const wide = page.clientWidth, layout = page.querySelector('.layout');
    if (!wide) return;
    page.dataset.fit = wide > 1340 ? 'wide' : wide > 1080 ? 'mid' : wide > 640 ? 'low' : 'one';
    page.toggleAttribute('data-big', innerWidth > 1980 && innerHeight > 1120 && page.parentElement.clientWidth > 1980);
    page.dataset.road = 'all'; page.removeAttribute('data-short');
    if (/wide|mid/.test(page.dataset.fit) && page.querySelector('.plan-steps')) for (const road of ['tight', 'one']) if (layout.scrollHeight > layout.clientHeight + 1) page.dataset.road = road;
    page.toggleAttribute('data-short', page.dataset.road === 'one' && layout.scrollHeight > layout.clientHeight + 1);
    /* a name that takes two lines is written smaller, so that both stay in its line */
    page.querySelectorAll('.plan-target > span:not(.artifact-sheet)').forEach(name => { name.classList.remove('two-lines'); if (name.offsetHeight > 28) name.classList.add('two-lines'); });
  }
  Look.ready('#pageEnchant').then(one => { page = one; sized.observe(page); });
  Look.keep('#summary', box => box.querySelectorAll('.figure > small').forEach(small => { const said = small.textContent.replace(' · ', ', '); if (said !== small.textContent) small.textContent = said; }));

  /* Each card can be drawn; only when the four do not fit open does it matter which one is. */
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
    const room = Look.el('<div class="room"></div>'), item = Look.el('<button type="button" class="room-item"></button>');
    document.querySelector('#pageEnchant .step[data-step="1"]').prepend(room);
    item.addEventListener('click', () => { const change = document.getElementById('changeItem'); if (change) change.click(); });
    room.addEventListener('click', event => {
      const socket = event.target.closest('.socket[data-n]');
      const pick = socket && document.querySelector('.slot-pick[data-pick="' + socket.dataset.n + '"]');
      if (pick) pick.click();
    });
    let drawn = '';
    const draw = Look.keep('#pageEnchant .column.config', () => {
      const name = document.getElementById('awakenedItem').value, cards = [...document.querySelectorAll('#slotList .slot-card')];
      /* The plates the rarity keeps shut: pressed like the rarity that opens them. The page empties the list each time it writes it. */
      const list = document.getElementById('slotList');
      if (!list.querySelector('.shut-plate')) GEM.slice(cards.length).forEach((gem, i) => {
        const plate = Look.el('<button type="button" class="shut-plate"><img src="' + asset('GUI Files', 'Item Rarities', gem + '_scaled_8x.png') + '" alt="">' + gem[0].toUpperCase() + gem.slice(1) + '</button>');
        if (!touch()) plate.title = (cards.length + i + 1) + ' slots';
        plate.addEventListener('click', () => { const key = document.querySelector('.rarity-key[data-rarity="' + (cards.length + i + 1) + '"]'); if (key) key.click(); });
        list.append(plate);
      });
      const board = document.getElementById('itemCard'); board.classList.toggle('two-lines', name.length > 25);
      const sockets = GEM.map((gem, i) => {
        const card = cards[i], icon = card && card.querySelector('img.slot-icon[src]'), said = card && card.querySelector('.slot-text b');
        if (!card) return '<span class="socket is-shut" aria-hidden="true"><img src="' + asset('GUI Files', 'Item Rarities', gem + '_scaled_8x.png') + '" alt=""></span>';
        const label = html_('Slot ' + (i + 1) + ': ' + (said ? said.textContent.trim() : ''));
        return '<button type="button" data-n="' + (i + 1) + '" class="socket ' + (card.classList.contains('is-locked') ? 'is-locked' : card.classList.contains('is-empty') ? 'is-empty' : '') + '"' + (touch() ? '' : ' title="' + label + '"') + ' aria-label="' + label + '">' + (icon || said && !card.classList.contains('is-empty') ? icon ? '<img src="' + icon.getAttribute('src') + '" alt="" onerror="this.replaceWith(' + (i + 1) + ')">' : i + 1 : '+') + '</button>';
      }).join('');
      const side = { mid: 96, one: 64 }[document.getElementById('pageEnchant').dataset.fit] || 128, key = name + sockets + (state.itemArt ? 1 : 0) + side;
      if (key === drawn) return;
      drawn = key;
      const known = name ? resolveItem(name) : null, awoken = known && known.awokenKey;
      item.innerHTML = name ? picture(name, awoken, side, 'room-pic') : '';
      item.setAttribute('aria-label', name ? name + ': choose another item' : ''); if (!touch()) item.title = item.getAttribute('aria-label');
      room.innerHTML = sockets;
      room.append(item);
    });
    draw.then(run => new MutationObserver(run).observe(document.getElementById('pageEnchant'), { attributes: true, attributeFilter: ['data-fit'] }));
  });

  /*
   * The storeroom: a drawer to a family, and the open one laid out under the cabinet, turned like
   * pages when it is long. The page writes the whole wall at each search; the families that are not
   * shown wait outside the list, so the keyboard walks only what is on screen.
   * A search or a filter shows what it found in every family, and the cabinet then narrows it.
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
    rail = Look.el('<nav class="cabinet" aria-label="Families"></nav>');
    const all = families();
    rail.innerHTML = TYPES.map(([type]) => all.filter(one => one.type === type).map(one =>
      '<button type="button" data-family="' + one.name + '"><span>' + face(one.entry.name, 32, 'fam-pic') + '</span><b>' + one.name + '</b><small></small></button>').join('')).join('');
    rail.addEventListener('click', event => {
      const key = event.target.closest('[data-family]');
      if (!key) return;
      chosen = searching() && chosen === key.dataset.family ? '' : key.dataset.family;
      show(true);
      if (/low|one/.test(document.getElementById('pageEnchant').dataset.fit)) main.scrollIntoView({ block: 'start' });
    });
    const main = wall.querySelector('.wall-main'), list = document.getElementById('wallList');
    main.before(rail);
    head = Look.el('<div class="drawer-head"><b></b><span></span></div>');
    main.prepend(head); head.append(document.getElementById('wallMine'));
    turn = Look.pages(list, { bar: head, row: '.wall-item' });
    list.addEventListener('scroll', () => { document.getElementById('wallTip').hidden = true; });
    const foot = Look.el('<div class="shelf-turn"></div>');
    wall.append(foot);
    Look.pages(document.getElementById('wallShelf'), { bar: foot, row: '.shelf-item' });
    new ResizeObserver(() => size(list)).observe(main);
  }
  /* Named when the whole drawer then holds in one view; otherwise the sprites alone, the largest that hold, and the name on the pointed one. */
  function size(list) {
    const cells = [...list.querySelectorAll('.wall-item')], many = cells.length, main = list.parentElement;
    if (!many || !main.clientWidth) return;
    const wide = main.clientWidth - 20, tall = main.clientHeight - head.offsetHeight - 16;
    const flow = touch() || /low|one/.test(document.getElementById('pageEnchant').dataset.fit), room = ([w, h]) => Math.floor(wide / w) * Math.max(1, Math.floor(tall / h));
    const WAYS = { giant: [196, 176, 128], huge: [150, 142, 96], named: [128, 112, 64], bare: [74, 78, 64], small: [56, 56, 48], flow: [flow && wide < 420 ? 104 : 128, 96, 48] };
    const way = flow ? 'flow' : ['giant', 'huge', 'named', 'bare', 'small'].find(one => room(WAYS[one]) >= many) || 'small', named = way !== 'bare' && way !== 'small';
    if (list.dataset.way === way && !cells.some(cell => !cell.dataset.face)) return;
    list.dataset.way = way;
    list.style.setProperty('--cell', WAYS[way][0] + 'px'); list.style.setProperty('--tall', WAYS[way][1] + 'px');
    for (const cell of cells) {
      const name = cell.dataset.item, { rank } = appData.itemKind(name), any = cell.classList.contains('is-tier');
      cell.dataset.face = '1';
      cell.innerHTML = face(name, WAYS[way][2], 'wall-pic') + (named || any ? '<b></b>' + (rank && !any ? '<i class="rank rank-' + (/^T/.test(rank) ? 't' : rank.toLowerCase()) + '">' + rank + '</i>' : '') : '');
      if (named || any) cell.querySelector('b').textContent = any ? rank : name;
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

  /* A pile is a picture of its figure: one stone under 1,000, three under 5,000, six under 20,000, ten past it. */
  Look.keep('#buildPlan', root => {
    root.querySelectorAll('.plan-total > .need').forEach(need => {
      const img = need.querySelector(':scope > img');
      if (!img || !/Dust%20Types|Dust Types/.test(img.src) || need.querySelector('.pile')) return;
      const much = Number(need.querySelector('b').textContent.replace(/\D/g, '')) || 0, base = much >= 20000 ? 4 : much >= 5000 ? 3 : much >= 1000 ? 2 : 1;
      let stones = '';
      for (let row = 0; row < base; row++) for (let i = 0; i < base - row; i++) stones += '<img src="' + img.getAttribute('src').replace('-div2', '') + '" alt="" style="left:' + (i * 24 + row * 12) + 'px;bottom:' + row * 15 + 'px">';
      need.classList.add('is-dust');
      need.prepend(Look.el('<span class="pile" aria-hidden="true" style="width:' + ((base - 1) * 24 + 32) + 'px;height:' + ((base - 1) * 15 + 32) + 'px">' + stones + '</span>'));
    });
  });
})();
