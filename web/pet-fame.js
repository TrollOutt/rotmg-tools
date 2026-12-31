/*
 * The Pet Fame Calculator's page: picking a pet, three abilities that rise together along a
 * road to Divine, what each level does, what the yard and the fusions cost, and which food is
 * the cheapest way there. The arithmetic is pet-fame-engine.js; what the client says about
 * pets and food is pet-fame-data.js (tools/build-pet-fame.js). Loaded the first time the page
 * is opened, by ensurePetsPage in app.js.
 */

var PetFame = (function () {
  'use strict';
  const PE = PetFameEngine, D = PetFameData;
  const $ = id => document.getElementById(id);
  const A = { cell: D.pets.cell, cols: D.pets.cols, pets: D.pets.list };
  const F = { cell: D.foods.cell, cols: D.foods.cols, items: D.foods.list };
  const petSheet = new Image(), foodSheet = new Image();   // set in start(), so nobody pays for them before the page is opened
  const GEM = ['', 'uncommon', 'rare', 'legendary', 'divine'];
  const gem = k => GEM[k] ? '<img class="gem" src="' + asset('GUI Files', 'Item Rarities', GEM[k] + '_scaled_8x.png') + '" alt="">' : '';
  // A padlock drawn on the same eight pixels as the game's items, shut or open.
  const padlock = shut => '<svg class="padlock" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 4h6v4H1z' +
    (shut ? 'M2 1h1v3H2zM5 1h1v3H5zM3 0h2v1H3z' : 'M2 1h1v3H2zM5 1h1v1H5zM3 0h2v1H3z') + '"/><path class="hole" d="M3.5 5h1v2h-1z"/></svg>';
  const LOOK = { Common: 0, Rare: 2, Divine: 4 };
  const ORD = ['1st', '2nd', '3rd'];
  const RCOL = k => 'var(--' + PE.RARITY[k].toLowerCase() + ')';

  /*
   * One timeline. The pet is a point on the road from a fresh common egg
   * (1st ability at 1) to a maxed Divine: `fp` is the feed power fed so far.
   * Every level, the rarity, the cost and the white line are read from it;
   * dragging a level finds the point where that level is reached, and
   * dragging the line moves the point itself.
   */
  const S = {
    foodSort: 'value',                             // food order: value, feed power or price
    pet: A.pets.find(p => p.n === 'Black Cat'),   // the pet last picked in the list
    locked: false,                                 // locked: that pet everywhere; unlocked: the road's own look
    rar: new Set(),                                // the rarity the list is narrowed to (one at most); none: every pet
    skinOnly: false,                               // lit: only the pets that cannot be hatched or fused (skins)
    folded: new Set(),                             // families folded by hand while a search or a rarity has unfolded them all
    fam: 'Feline', open: new Set(),                // the family followed, and the families unfolded in the list: none, at first
    abil: ['Heal', 'Magic Heal', 'Electric'],
    fp: 0, upTo: 3, pay: 'fame', mode: 'action', yard: 0,   // yard: the tier already bought
    who: null, own: null,                          // the character whose pet this is, and that pet's rarity and levels: { k, lv }
    all: true,                                     // whether the pets eaten by the fusions are paid for too, or this one alone
    tab: 'calc',                                   // calc: the calculator; cheap: the cheapest Legendary
    // The food the whole road is priced with: a 750 feed power item to begin with (Cloak of the Planewalker).
    food: F.items.find(f => f.name === 'Cloak of the Planewalker') || F.items.find(f => f.fp === 750) || F.items[0]
  };

  /* ---------- kept between visits ---------- */
  const KEPT = 'rotmg-tools/pets/v1';
  // A character's pet starts a road of its own: its point is kept as anybody's pet would stand there, for the day the character is gone.
  let keeping = 0, keptNow = null;
  function keepNow() {
    clearTimeout(keeping); keeping = 0;
    const text = JSON.stringify({ pet: { n: S.pet.n, f: S.pet.f, r: S.pet.r }, fam: S.fam, locked: S.locked, abil: S.abil, fp: Math.round((S.own ? PE.stand(std, S.own.k, S.own.lv[0]) : S.fp) * 100) / 100,
      upTo: S.upTo, all: S.all, pay: S.pay, yard: S.yard, food: S.food.name, foodSort: S.foodSort, mode: S.mode, tab: S.tab, who: S.who, cheap: { goal: C.goal, egg: C.pick, fam: C.fam } });
    if (text === keptNow) return;
    keptNow = text;
    try { localStorage.setItem(KEPT, text); } catch (_) { /* kept for this visit only */ }
  }
  // A drag redraws sixty times a second: it is written once, when the hand rests.
  const keep = () => { if (!keeping) keeping = setTimeout(keepNow, 200); };
  /* Whatever was saved, only what still exists is put back: a pet, a food or an ability the client has dropped keeps the default. */
  function recall() {
    let k = null;
    try { k = JSON.parse(localStorage.getItem(KEPT) || 'null'); } catch (_) { k = null; }
    if (!k || typeof k !== 'object') return false;
    const among = (list, v, or) => (list.includes(v) ? v : or);
    const named = k.pet ? A.pets.filter(p => p.n === k.pet.n) : [];
    S.pet = named.find(p => p.f === k.pet.f && p.r === k.pet.r) || named[0] || S.pet;
    S.fam = A.pets.some(p => (p.f || '?') === k.fam) ? k.fam : S.pet.f || '?';
    S.locked = Boolean(k.locked && named.length);
    if (Array.isArray(k.abil) && k.abil.length === 3 && new Set(k.abil).size === 3 && k.abil.every(a => PE.ABILITIES.includes(a))) S.abil = k.abil.slice();
    S.upTo = among([1, 2, 3], k.upTo, S.upTo);
    S.all = k.all !== false;
    S.pay = among(['fame', 'gold'], k.pay, S.pay);
    S.yard = among([0, 1, 2, 3, 4], k.yard, S.yard);
    S.food = F.items.find(f => f.name === k.food) || S.food;
    if (S.pay === 'gold' && !S.food.gold) S.food = nearestSold(S.food.fp);
    S.foodSort = among(['value', 'fp'], k.foodSort, S.foodSort);
    S.mode = among(['action', 'walk', 'attack'], k.mode, S.mode);
    S.tab = among(['calc', 'cheap'], k.tab, S.tab);
    const cheap = k.cheap || {};
    S.who = typeof k.who === 'string' ? k.who : null;
    C.goal = among(['any', 'cap', 'max'], cheap.goal, C.goal); C.pick = among([0, 1, 2, 3], cheap.egg, null); C.fam = among(fams, cheap.fam, null);
    S.fp = Number.isFinite(k.fp) && k.fp >= 0 ? k.fp : S.fp;
    return Number.isFinite(k.fp);
  }

  /* ---------- the timeline ---------- */
  /*
   * A character's own pet (S.own: its rarity and its real levels) starts the road where it stands: `base` is that
   * point, and nothing is before it. `std` is the road from a Common egg, which every pet eaten on the way still walks.
   */
  let segs = [], std = [], total = 0, base = 0, stamp = 0;
  function build() {
    std = PE.road(0, [1, 1, 1], S.upTo);
    segs = S.own ? PE.roadOf(S.own.k, S.own.lv, S.upTo) : std;
    total = segs.reduce((s, g) => s + g.fp, 0);
    base = S.own ? segs.slice(0, S.own.k).reduce((s, g) => s + g.fp, 0) : 0;
    S.fp = Math.max(base, Math.min(S.fp, total));
    stamp++;
  }
  // Exact (fractional) levels and the stage at a point of the road.
  const at = fp => PE.locate(segs, base, fp);
  // The first point of the road where ability n reaches level L.
  const fpForLevel = (n, L) => PE.reach(segs, base, n, L);
  const stageStart = k => PE.stageStart(segs, k);
  const cur = () => S.pay;
  // Getting to stage k (k > 0): fusing two pets of the stage before, in a yard one tier up.
  const fuseInto = k => PE.FUSE[k - 1][S.pay];
  const yardFor = k => (k <= S.yard ? 0 : PE.YARD[k][S.pay]);
  // What the road costs between two points of it, with a food (the chosen one): PE.bill.
  const pricing = () => ({ pay: S.pay, food: S.food, yard: S.yard, all: S.all, std });
  const bill = (a, b) => PE.bill(segs, a, b, pricing());
  const roadEnd = () => ({ k: 4, fp: segs[4].fp });

  /* ---------- sprites ---------- */
  const framesOf = (p, act) => p.a.map((a, i) => ({ a, i })).filter(x => x.a === act).map(x => x.i);
  const body = p => p.bw || (p.bw = Math.min(...p.fw.filter((w, i) => p.a[i] !== 2).concat(p.a.every(a => a === 2) ? p.fw : [])));
  const spriteSize = p => Math.max(body(p), p.ht);
  // The scale that draws a pet `target` pixels tall, so an 8, 16 or 32 pixel sprite all come out
  // the same size. A whole number when one is close, so most pixels stay square.
  const petScale = (p, target) => { const k = target / spriteSize(p), w = Math.round(k); return w >= 1 && Math.abs(k - w) / k < .15 ? w : k; };
  // Drawing a picture that failed to load throws, and would take the whole page down with it: nothing is drawn instead.
  const drawable = img => img.complete && img.naturalWidth > 0;
  // Every sprite wears the site's one outline (outline.js). Drawn bare: the grass, and what the style sheet enlarges, which lays the line itself.
  const plain = (pen, ...how) => pen.drawImage(...how);
  const inked = (pen, ...how) => { if (window.RealmOutline) window.RealmOutline.draw(pen, ...how); else plain(pen, ...how); };
  function drawPet(ctx, p, i, x, y, k, flip, bare) {
    if (!drawable(petSheet)) return;
    const cell = p.c + i, sx = (cell % A.cols) * A.cell, sy = Math.floor(cell / A.cols) * A.cell + (A.cell - p.ht);
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); if (flip) ctx.scale(-1, 1);
    (bare ? plain : inked)(ctx, petSheet, sx, sy, p.fw[i], p.ht, Math.round(-body(p) / 2 * k), -p.ht * k, p.fw[i] * k, p.ht * k);
    ctx.restore();
  }
  function petThumb(p, px) {
    const c = document.createElement('canvas'); c.width = c.height = px;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    const go = () => { const i = framesOf(p, 0)[0] ?? framesOf(p, 1)[0] ?? 0; drawPet(g, p, i, px / 2, px - 2, Math.max(1, Math.floor((px - 4) / spriteSize(p))), false); };
    petSheet.complete ? (petSheet.naturalWidth && go()) : petSheet.addEventListener('load', go);
    return c;
  }
  // Cut from its sheet by the style sheet, which lays its line too. Not a canvas: a filter on a canvas is worked out again at every frame of the yard.
  function foodIcon(f) {
    const c = document.createElement('i'); c.className = 'pf-food';
    c.style.setProperty('--fx', String(f.i % F.cols)); c.style.setProperty('--fy', String(Math.floor(f.i / F.cols)));
    return c;
  }

  /*
   * The eggs and what stands in the yard, on the rows under the food (tools/build-pet-yard.js): [cell, width, height],
   * each stood at the bottom left of its cell. Drawn by its feet, `k` screen pixels to one of its own.
   */
  function drawBit(g, [i, w, h], x, y, k, flip, bare) {
    if (!drawable(foodSheet)) return;
    g.save(); g.translate(Math.round(x), Math.round(y)); if (flip) g.scale(-1, 1);
    const how = [foodSheet, (i % F.cols) * F.cell, Math.floor(i / F.cols) * F.cell + F.cell - h, w, h, Math.round(-w / 2 * k), -h * k, w * k, h * k];
    (bare ? plain : inked)(g, ...how);
    g.restore();
  }

  /* ---------- 1 · pets by family ---------- */
  // By name, and the family the client never named ('? ? ? ?', a hundred odd skins) after the ones a player knows.
  const unnamed = f => !/[a-z]/i.test(f);
  const fams = [...new Set(A.pets.map(p => p.f || '?'))].sort((a, b) => unnamed(a) - unnamed(b) || a.localeCompare(b));
  // What a family looks like: its first Common, Rare and Divine pets, one that can be hatched if there is one.
  const FACE = Object.fromEntries(fams.map(f => [f, Object.keys(LOOK).map(r => {
    const own = A.pets.filter(p => (p.f || '?') === f && p.r === r).sort((a, b) => a.n.localeCompare(b.n));
    return own.find(p => p.h) || own[0];
  }).filter(Boolean)]));
  fams.forEach(f => $('pfFam').add(new Option(f, f)));
  /*
   * The list of pets, always by family. The gems above it are filters: click one to keep only the
   * pets with that rarity, click it again to let it go, and with none lit the list is every pet.
   *
   * The client gives a pet skin only three looks - Common, Rare and Divine - so there are three
   * gems, and no Legendary one: a pet changes how it looks only when it is fused into Rare and into
   * Divine. The first gem, Uncommon, is the Common looks, which have no gem of their own.
   */
  const LOOK_TIERS = { Common: [0, 1], Rare: [2], Divine: [4] };
  const ORDER = { Common: 0, Rare: 1, Divine: 2 };
  function buildRarityFilter() {
    $('pfRarity').innerHTML = [1, 2, 4].map(k => '<button type="button" class="filter-chip gembtn" data-k="' + k + '" aria-pressed="false" title="' +
      PE.RARITY[k] + (k === 1 ? ' (the Common looks)' : '') + '">' + gem(k) + '</button>').join('');
    // And a padlock of its own, apart from the gems: the pets that cannot be hatched or fused, which the game
    // only gives as skins. Lit, the list is those only; it works on top of a rarity.
    $('pfRarity').insertAdjacentHTML('beforeend', '<button type="button" class="filter-chip gembtn skinbtn" data-lock="1" aria-pressed="false" title="Locked: the pets that cannot be hatched or fused, only unlocked as skins. Click to show them; without it, a rarity shows only the pets that can be hatched.">' + padlock(true) + '</button>');
    $('pfRarity').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.lock) {
        S.skinOnly = !S.skinOnly;
        b.classList.toggle('on', S.skinOnly); b.setAttribute('aria-pressed', String(S.skinOnly));
        S.folded.clear();
        renderPets();
        return;
      }
      const k = +b.dataset.k;
      // One rarity or none: lighting one lets the other go, lighting the same one again lets it go too.
      const was = S.rar.has(k);
      S.rar.clear();
      if (!was) S.rar.add(k);
      S.folded.clear();                       // what the new rarity finds starts unfolded
      [...$('pfRarity').children].forEach(x => { if (x.dataset.lock) return; const on = S.rar.has(+x.dataset.k); x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
      renderPets();
    };
  }
  /*
   * What a tile wears in its corner is the filter that picks it: a gem for a pet that can be hatched, a padlock for a
   * skin only. With a gem lit, only the pets with that gem; with the padlock lit, only the padlocks; with both, the two
   * together; with neither, every pet. So a rarity alone never lets the padlocked ones in.
   */
  const wanted = p => {
    if (!S.rar.size && !S.skinOnly) return true;
    return Boolean(p.h && S.rar.size && (LOOK_TIERS[p.r] || []).some(k => S.rar.has(k))) || Boolean(S.skinOnly && !p.h);
  };
  // Which tile is the picked one, and which family it is in: only classes and a padlock change.
  function markPets() {
    for (const tile of $('pfPetList').querySelectorAll('.pf-tile')) {
      const p = tile.__pet, locked = S.locked && p === S.pet;
      tile.classList.toggle('is-on', locked);
      tile.setAttribute('aria-pressed', String(locked)); tile.setAttribute('aria-label', p.n);
      tile.title = p.n + ' — ' + (p.f || '?') + ', ' + p.r + ' look' + (p.h ? '' : ', a skin only') + (locked ? ' · picked, click to let the road choose the look' : '');
    }
    for (const head of $('pfPetList').querySelectorAll('.fam')) head.classList.toggle('cur', head.dataset.family === S.fam);
  }
  function renderPets() {
    const q = $('pfQ').value.trim().toLowerCase(), fam = $('pfFam').value, list = $('pfPetList');
    const at = list.scrollTop;                 // a rebuilt list must stay where the reader had it, and so must the keyboard
    const held = list.contains(document.activeElement) ? document.activeElement.dataset.family : null;
    list.innerHTML = '';
    const matches = A.pets.filter(p => (!fam || (p.f || '?') === fam) && (!q || p.n.toLowerCase().includes(q)) && wanted(p));
    let n = 0;
    fams.forEach(f => {
      const pets = matches.filter(p => (p.f || '?') === f)
        .sort((x, y) => (ORDER[x.r] ?? 3) - (ORDER[y.r] ?? 3) || x.n.localeCompare(y.n));
      if (!pets.length) return;
      n += pets.length;
      // A search or a rarity unfolds what it finds, and a family can still be folded by hand;
      // otherwise a family shows its pets only once unfolded.
      const narrowed = Boolean(q || S.rar.size || S.skinOnly);
      const open = narrowed ? !S.folded.has(f) : S.open.has(f);
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'fam' + (open ? ' open' : '') + (f === S.fam ? ' cur' : '');
      head.dataset.family = f;
      head.setAttribute('aria-expanded', String(open));
      head.innerHTML = '<span class="tw">▸</span><span class="nm">' + f + '</span><span class="face"></span><b>' + pets.length + '</b>';
      FACE[f].forEach(p => head.querySelector('.face').appendChild(petThumb(p, 36)));
      head.onclick = () => { const set = narrowed ? S.folded : S.open, wasOpen = narrowed ? !S.folded.has(f) : S.open.has(f); wasOpen === narrowed ? set.add(f) : set.delete(f); renderPets(); };
      list.appendChild(head);
      if (!open) return;
      // The pets of a family as a grid of pictures, the way Theory Crafting lays out its targets: the name is
      // in the tooltip, the one picked is lit, and locked it carries a padlock.
      const grid = document.createElement('div');
      grid.className = 'pf-tiles';
      pets.forEach(p => {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'pf-tile';
        tile.__pet = p;
        tile.appendChild(petThumb(p, 40));
        // In the corner, what kind of pet it is: a padlock when it can only be had as a skin (it cannot be hatched or
        // fused), otherwise the gem of its rarity. Which one is picked is said by the ring, not by a padlock.
        const mark = p.h ? gem(LOOK[p.r]) : padlock(true);
        if (mark) tile.insertAdjacentHTML('beforeend', '<span class="kind">' + mark + '</span>');
        // Picking changes the marks on the tiles, not the list: nothing is rebuilt, so nothing moves.
        tile.onclick = () => {
          if (S.locked && p === S.pet) S.locked = false;
          else { S.pet = p; S.fam = p.f || '?'; S.locked = true; giveOwn(); }
          markPets(); render();
        };
        grid.appendChild(tile);
      });
      list.appendChild(grid);
    });
    if (!n) list.innerHTML = '<p class="none">No pet matches.</p>';
    markPets();
    const again = held && [...list.querySelectorAll('.fam')].find(b => b.dataset.family === held);
    if (again) again.focus({ preventScroll: true });
    list.scrollTop = at;
    $('pfPetCount').textContent = n + ' / ' + A.pets.length;
  }
  ['pfQ', 'pfFam'].forEach(id => $(id).addEventListener('input', () => { S.folded.clear(); renderPets(); }));

  /* ---------- 2 · your pet: three levels that are the timeline ---------- */
  function buildAbilities() {
    $('pfAbs').innerHTML = '';
    S.abil.forEach((name, n) => {
      const row = document.createElement('div');
      row.className = 'ab'; row.style.setProperty('--c', 'var(--s' + (n + 1) + ')');
      row.innerHTML = '<span class="ord">' + ORD[n] + '</span><select aria-label="' + ORD[n] + ' ability">' + PE.ABILITIES.map(a => '<option' + (a === name ? ' selected' : '') + (S.abil.includes(a) && a !== name ? ' disabled' : '') + '>' + a + '</option>').join('') + '</select>' +
        '<input type="range" min="0" max="100" value="0" aria-label="' + ORD[n] + ' ability, level">' +
        '<span class="lv"><input type="number" min="0" max="100" value="0" aria-label="' + ORD[n] + ' ability, level"><span class="cap"></span></span>';
      row.querySelector('select').onchange = e => { S.abil[n] = e.target.value; giveOwn(); buildAbilities(); render(); };
      row.querySelectorAll('input[type=range]').forEach(i => {
        i.addEventListener('pointerdown', () => { document.body.classList.add('pets-dragging'); getSelection().removeAllRanges(); });
        ['pointerup', 'pointercancel'].forEach(n => i.addEventListener(n, () => document.body.classList.remove('pets-dragging')));
      });
      // One gesture does one thing: begun while the line looks ahead, it moves the line to its end, and never goes on to the pet.
      ['focusin', 'pointerdown', 'change'].forEach(type => row.addEventListener(type, () => { looking = ahead(); }));
      row.addEventListener('focusout', schedule);              // a number typed past what the pet can have gives way to the one it got
      row.querySelectorAll('input').forEach(i => i.oninput = e => {
        const L = Math.max(1, Math.min(100, +e.target.value || 1));
        if (S.own && !looking) setOwn(null, n, L); else S.fp = fpForLevel(n, L);
        schedule();
      });
      $('pfAbs').appendChild(row);
    });
  }
  function syncAbilities(h) {
    const most = S.own && !ahead() ? PE.CAP[h.k] : 100;
    [...$('pfAbs').children].forEach((row, n) => {
      const l = h.lv[n], open = n < PE.unlocked(h.k);
      row.classList.toggle('closed', !open);
      // A character's pet keeps its rarity: its levels stop at that rarity's cap. Anybody else's walks the road, up to 100.
      row.querySelectorAll('input').forEach(i => { i.max = most; i.disabled = Boolean(S.own && !open); if (document.activeElement !== i || i.type === 'range') i.value = l; });
      // What the level is out of; a slot still shut wears the gem of the rarity that opens it.
      const opens = PE.UNLOCK[n], cap = row.querySelector('.cap');
      put(cap, open ? '/ ' + PE.CAP[h.k] : gem(opens));
      cap.title = open ? 'Capped at ' + PE.CAP[h.k] + ' while ' + PE.RARITY[h.k] : 'Opens at ' + PE.RARITY[opens];
    });
  }
  let whoKey = '';
  function renderWho(h) {
    const p = shownPet(), key = [p.n, h.k, S.locked, S.who].join('|'), box = $('pfWho');
    if (key !== whoKey) {
      whoKey = key;
      const held = box.contains(document.activeElement) ? document.activeElement.className : '';
      box.innerHTML = '';
      box.appendChild(petThumb(p, 48));
      const n = (looks[h.k] || []).length;
      box.insertAdjacentHTML('beforeend', '<div><b title="' + p.n + '">' + p.n + '</b><i>' + (p.f || '?') + (S.locked || n < 2 ? '' : ' · 1 of ' + n + ' looks') + '</i></div>' +
        '<button type="button" class="lockbtn' + (S.locked ? ' on' : '') + '" aria-pressed="' + S.locked + '" title="' + (S.locked ? 'This look is kept at every stage. Click to let the road pick them' : 'The road picks the look of each stage. Click to keep this one everywhere') + '">' + padlock(S.locked) + '</button>' +
        '<span class="rar" style="--c:' + RCOL(h.k) + '">' + gem(h.k) + '<select class="rarsel" aria-label="Rarity of the pet">' + PE.RARITY.map((r, k) => '<option value="' + k + '"' + (k === h.k ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></span>');
      box.querySelector('.lockbtn').onclick = () => {
        if (!S.locked) { S.pet = shownPet(); S.fam = S.pet.f || '?'; }
        S.locked = !S.locked; markPets(); render();
      };
      box.querySelector('.rarsel').onchange = e => { const k = +e.target.value; if (S.own && !ahead()) setOwn(k); else S.fp = Math.max(base, stageStart(k)); whoKey = ''; render(); };
      if (held) box.querySelector('.' + held.split(' ')[0]).focus();
    }
    const left = segs[h.k].fp - h.fpIn, done = left < 1 ? 100 : Math.max(0, Math.min(99, Math.round(100 * (1 - left / std[h.k].fp))));
    put($('pfHint'), ahead() ? 'Looking ahead <button type="button" class="filter-chip" data-h="keep" title="Give the character these levels">Keep</button><button type="button" class="filter-chip" data-h="back" title="Back to the levels it has now">Back</button>'
      : '<i style="--p:' + done + '%;--c:' + RCOL(h.k) + '"></i>' + (done < 100 ? done + '% fed' : h.k < 4 ? 'Fed: fuse into ' + PE.RARITY[h.k + 1] : 'Maxed'));
  }

  /* ---------- whose pet ---------- */
  /*
   * The calculator can hold a pet of nobody's, or the pet of one of your characters (roster.js). A character's opens
   * with its look, its abilities and its real levels, and the road starts there. What is changed on its card - a level,
   * the rarity, an ability, the look - is written back to the character. The white line only looks ahead, and so do the
   * levels and the rarity while it does: "Keep" makes what it shows the pet's own.
   */
  const people = typeof Roster === 'undefined' ? null : Roster.store();
  const ahead = () => Boolean(S.own) && (S.fp > base + .5 || at(S.fp).k !== S.own.k);     // a fed pet is one step from the next rarity
  let looking = false;                                     // the level being moved began while looking ahead
  let owing = 0, mine = false;                             // a write to the list of characters that is waiting; one being made here
  // The pet on the card becomes the character's: at rarity k, with ability n at level L, everything else as it shows.
  function setOwn(k, n, L) {
    const h = at(S.fp), rank = k ?? h.k;
    const lv = [0, 1, 2].map(i => (i < PE.unlocked(rank) ? Math.max(1, Math.min(PE.CAP[rank], i === n ? L : h.lv[i])) : 0));
    S.own = { k: rank, lv }; S.fp = 0;
    build(); S.fp = base;
    giveOwn();
  }
  function giveOwn() { if (!S.own) return; clearTimeout(owing); owing = setTimeout(giveNow, 250); }
  function giveNow() {
    clearTimeout(owing); owing = 0;
    const one = people && people.get(S.who); if (!one || !S.own) return;
    const look = S.locked ? S.pet.n : (one.pet && one.pet.look) || '', p = A.pets.find(x => x.n === look);
    mine = true;
    try {
      people.update(one.id, { pet: { look, rarity: PE.RARITY[S.own.k], abilities: S.abil.slice(0, PE.unlocked(S.own.k)).map((name, i) => ({ name, level: S.own.lv[i] })) },
        art: { hero: one.art.hero, pet: p ? pictureOf(p) : null } });
    } finally { mine = false; }
  }
  // Where a pet walks on its sheet, the way roster.js keeps a character's pictures.
  function pictureOf(p) {
    const walk = framesOf(p, 1), last = Math.max(...A.pets.map(x => x.c + x.fw.length));
    return { s: 'pets', v: D.built || '', wide: A.cols * A.cell, tall: Math.ceil(last / A.cols) * A.cell,
      f: (walk.length ? walk : [0]).map(i => [((p.c + i) % A.cols) * A.cell, Math.floor((p.c + i) / A.cols) * A.cell + A.cell - p.ht, p.fw[i], p.ht]) };
  }
  // Puts a character's pet on the card; one that has none is given the pet on show. No id: a pet of nobody's, as it stands.
  function openPet(id) {
    if (owing) giveNow();
    const one = id && people ? people.get(id) : null, h = at(S.fp);
    S.who = one ? one.id : null; hero = one;
    if (!one) {
      const had = S.own;
      S.own = null; build(); if (had) S.fp = PE.stand(segs, h.k, h.lv[0]);
    } else if (!one.pet) {
      if (!S.locked) { S.pet = shownPet(); S.fam = S.pet.f || '?'; S.locked = true; }
      S.own = { k: h.k, lv: h.lv.slice() }; build(); S.fp = base;
      giveNow();
    } else {
      const k = PE.RARITY.indexOf(one.pet.rarity), p = A.pets.find(x => x.n === one.pet.look), had = one.pet.abilities;
      S.locked = Boolean(p); if (p) { S.pet = p; S.fam = p.f || '?'; }
      const names = had.map(a => a.name).filter(a => PE.ABILITIES.includes(a));
      S.abil = names.concat(S.abil.concat(PE.ABILITIES).filter((a, i, all) => !names.includes(a) && all.indexOf(a) === i)).slice(0, 3);
      S.own = { k, lv: S.abil.map((a, i) => { const known = had.find(x => x.name === a); return i < PE.unlocked(k) ? (known ? known.level : 1) : 0; }) };
      build(); S.fp = base;
    }
    stage.k = -1;
  }
  function redraw() { whoKey = ''; buildAbilities(); markPets(); showPicker(); render(); }
  const safe = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const petSaid = one => (one.pet ? '<b style="color:' + RCOL(PE.RARITY.indexOf(one.pet.rarity)) + '">' + one.pet.rarity + '</b> ' + one.pet.abilities.map(a => a.level).join(' / ') : 'no pet yet');
  function showPicker() {
    const box = $('pfWhose'); box.hidden = !people; if (!people) return;
    const one = people.get(S.who), list = people.list();
    // Most classes stand in a cell twice as wide as they are, for what they hold: the pet comes back over its empty end.
    const wide = x => { const pic = x.art && x.art.hero; return Boolean(pic && pic.f[0][2] > pic.f[0][3]); };
    const face = x => '<span class="roster-pick-look' + (wide(x) ? ' is-wide' : '') + '">' + Roster.lookHtml(x, 24) + '</span>';
    const none = '<span class="roster-pick-look is-empty"></span>';
    box.classList.toggle('is-joined', Boolean(one));
    put(box.firstChild, (one ? face(one) : none) + '<span class="roster-pick-words"><span class="roster-pick-name">' + safe(one ? one.name : 'No character') + '</span></span><span class="roster-pick-caret" aria-hidden="true">▾</span>');
    put(box.lastChild, '<p class="roster-pick-head">Whose pet is this?</p>' + list.map(x => '<button type="button" role="menuitemradio" class="roster-pick-item" aria-checked="' + (x === one) + '" data-pick="' + safe(x.id) + '">' + face(x) +
        '<span class="roster-pick-words"><span class="roster-pick-name">' + safe(x.name) + ' <small>' + safe(x.skin || x.klass) + '</small></span><span class="roster-pick-sub">' + petSaid(x) + (x.pet ? '' : ': give it the one on show') + '</span></span>' +
        (x === one ? '<span class="roster-pick-tick" aria-hidden="true">✓</span>' : '') + '</button>').join('') +
      (list.length ? '<button type="button" role="menuitemradio" class="roster-pick-item is-free" aria-checked="' + !one + '" data-pick="">' + none + '<span class="roster-pick-words"><span class="roster-pick-name">No character</span><span class="roster-pick-sub">Any pet, from an egg to Divine</span></span></button>' : '<p class="roster-pick-none">No character yet.</p>') +
      '<a class="roster-pick-manage" href="#characters">' + (list.length ? 'Make or change characters' : 'Make a character') + ' →</a>');
  }
  function buildPicker() {
    const box = $('pfWhose');
    box.className = 'roster-pick';
    box.innerHTML = '<button type="button" class="roster-pick-button" aria-haspopup="menu" aria-expanded="false" title="Open one of your characters\' pets"></button><div class="roster-pick-menu" role="menu" hidden></div>';
    const [button, menu] = box.children;
    const show = open => {
      menu.hidden = !open; button.setAttribute('aria-expanded', String(open)); box.classList.toggle('is-open', open);
      if (open) (menu.querySelector('[aria-checked="true"]') || menu.querySelector('.roster-pick-item, a')).focus({ preventScroll: true });
    };
    button.onclick = () => show(menu.hidden);
    menu.onclick = e => {
      const item = e.target.closest('[data-pick]');
      if (item || e.target.closest('a')) show(false);
      if (!item) return;
      button.focus({ preventScroll: true });
      if (item.dataset.pick) people.setActive(item.dataset.pick);
      openPet(item.dataset.pick); redraw();
    };
    box.onkeydown = e => {
      if (menu.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); show(false); button.focus({ preventScroll: true }); return; }
      const way = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!way) return;
      e.preventDefault();
      const items = [...menu.querySelectorAll('button, a')];
      items[(items.indexOf(document.activeElement) + way + items.length) % items.length].focus();
    };
    document.addEventListener('pointerdown', e => { if (!menu.hidden && !box.contains(e.target)) show(false); });
    box.addEventListener('focusout', e => { if (!menu.hidden && e.relatedTarget && !box.contains(e.relatedTarget)) show(false); });
    // Changed on the Characters page or in another window: the card follows, and a character that is gone leaves its pet here.
    people.subscribe(() => { if (mine) { showPicker(); return; } if (S.who) openPet(people.get(S.who) ? S.who : null); redraw(); });
    showPicker();
  }
  $('pfHint').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.h === 'keep') setOwn(); else S.fp = base; render(); };

  /* ---------- 3 · road ---------- */
  const pads = [];
  /*
   * What the pet looks like at each stage. A fusion into Rare and into Divine
   * gives the pet a new look from its family, and which one is not known in
   * advance. So a stage shows the chosen pet when its look belongs there, and
   * otherwise takes turns through every look the family can have there.
   */
  const TIER = k => (k < 2 ? 'Common' : k < 4 ? 'Rare' : 'Divine');
  let looks = [];
  function buildLooks() {
    const fam = A.pets.filter(p => (p.f || '?') === S.fam);
    looks = PE.RARITY.map((_, k) => {
      if (S.locked && S.pet.r === TIER(k)) return [S.pet];
      const can = fam.filter(p => p.r === TIER(k) && p.h), any = fam.filter(p => p.r === TIER(k));
      return can.length ? can : any.length ? any : [S.locked ? S.pet : fam[0] || S.pet];
    });
  }
  // The look a stage is showing right now: unknown looks take turns every 1.6 seconds.
  /*
   * The stage the white line is on keeps one look for as long as the line stays
   * in it: the look it was showing when the line arrived, or the next one after
   * a click on its picture. The other stages go on taking turns.
   */
  const turn = k => Math.floor(Y.t / 1.6) % (looks[k] || [S.pet]).length;
  const stage = { k: -1, i: 0, fam: '' };
  /*
   * The look the line froze is an index into a list that can be rebuilt under
   * it (another family, a pet locked): held as it was, it pointed past the end
   * of a shorter list, the yard drew nothing, threw, and stopped for good.
   */
  const lookIndex = k => (curH && k === curH.k
    ? Math.max(0, Math.min(stage.i, (looks[k] || [S.pet]).length - 1)) : turn(k));
  const lookAt = k => (looks[k] || [S.pet])[lookIndex(k)];
  function settleStage(h) {
    if (stage.k === h.k && stage.fam === S.fam) { stage.i = Math.min(stage.i, (looks[h.k] || [S.pet]).length - 1); return; }
    stage.k = h.k; stage.fam = S.fam; stage.i = turn(h.k);        // freeze what was showing as the line arrived
  }
  let curH = null;
  const shownPet = () => (S.locked || !curH ? S.pet : lookAt(curH.k));
  let roadKey = '';
  // How many pets of a stage one Divine stands on, when the ones the fusions eat are counted.
  const petsAt = k => (S.all ? Math.pow(2, 4 - k) : 1);
  // Two lines, and only one of them moves: the first is the feed power the whole phase takes, whatever the line does;
  // the second, on the phase the line is in, is what is left of it.
  function updateNow(h) {
    const node = $('pfRoad').querySelector('.node.here');
    if (!node) return;
    const g = segs[h.k], left = Math.max(0, g.fp - h.fpIn);
    const c = node.querySelector('.costnow');
    const b = S.own && h.k === S.own.k && !ahead() && left >= 1 ? '' : left >= 1 ? PE.short(left) + ' FP left' : h.k < 4 ? 'ready to fuse' : 'maxed';
    if (c && c.textContent !== b) c.textContent = b;
  }
  function renderRoad(h) {
    const key = [h.k, S.pay, S.food.name, stamp, S.yard, S.pet.n, S.locked, S.fam, S.all].join('|');
    if (key === roadKey) { updateNow(h); return; }
    roadKey = key;
    buildLooks();
    settleStage(h);
    $('pfRoad').innerHTML = ''; pads.length = 0;
    PE.RARITY.forEach((name, k) => {
      const g = segs[k], d = document.createElement('div');
      d.className = 'node' + (k < h.k ? ' done' : '') + (k === h.k ? ' here' : '');
      d.style.setProperty('--c', RCOL(k));
      const pad = document.createElement('div'); pad.className = 'pad';
      const c = document.createElement('canvas'); c.width = c.height = 64; pad.appendChild(c); pads.push(c);
      d.appendChild(pad);
      const past = Boolean(segs[k].past), now = S.own ? k === S.own.k : k === h.k;
      if (now || k === h.k) d.insertAdjacentHTML('afterbegin', '<span class="tagx">' + (!S.own ? 'you' : now ? 'now' : 'then') + '</span>');
      if (k === h.k && looks[k].length > 1) { pad.style.cursor = 'pointer'; pad.title = 'This look is kept while the line is here — click for the next one'; pad.onclick = () => { stage.i = (stage.i + 1) % looks[k].length; renderWho(curH); }; }
      // Every phase has this line, even with one look only, so no phase is taller than another and the chart below never moves.
      d.insertAdjacentHTML('afterbegin', '<span class="looks" title="' + looks[k].map(p => p.n).join(', ') + '">' + (looks[k].length > 1 ? '1 of ' + looks[k].length : looks[k][0].n) + '</span>');
      const gc = S.pay === 'gold' ? ' g' : '', n = petsAt(k);
      if (n > 1 && !past) pad.insertAdjacentHTML('beforeend', '<span class="many" title="' + n + ' ' + name + ' pets go into one Divine">×' + n + '</span>');
      const unlock = k ? '<span class="unlock' + gc + '"><span title="' + (n > 1 ? n + ' fusions, ' + PE.fmt(fuseInto(k)) + ' each' : 'One fusion') + '">fuse <em>' + PE.short(n * fuseInto(k)) + '</em></span> <span>yard <em>' + (yardFor(k) ? PE.short(yardFor(k)) : 'owned') + '</em></span></span>'
        : '<span class="unlock"><span>from an egg</span></span>';
      // A character's own pet has only itself left to feed where it stands, and nothing behind it.
      const lone = S.own && k === S.own.k, whole = '<span class="whole">' + (n > 1 && !lone ? '<i>' + n + ' × </i>' : '') + PE.short(g.fp) + ' FP' + (lone ? '<i> to feed</i>' : '') + '</span>';
      const cost = k === h.k ? '<span class="cost costnow"></span>' : '<span class="cost">' + (k < h.k && !past ? 'done' : '&nbsp;') + '</span>';
      d.insertAdjacentHTML('beforeend', '<b>' + gem(k) + '<span>' + name + '</span></b>' + (past ? '<span class="cost">done</span>' + cost : lone ? whole + cost + '<span>&nbsp;</span>' : unlock + whole + cost));
      $('pfRoad').appendChild(d);
    });
    updateNow(h);
  }
  let chartKey = '', chartSize = { w: 600, h: 200 };
  function renderChart(h) {
    const svg = $('pfChart'), W = chartSize.w, H = chartSize.h, T = 16, B = 10;
    const cw = W / 5, y = l => T + (H - T - B) * (1 - l / 100);
    const key = [W, H, stamp, h.k].join('|');
    if (key !== chartKey) { chartKey = key; svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.innerHTML = '<g>' + chartCurves(h, W, H, T, B, cw, y) + '</g><g></g>'; }
    const g = segs[h.k], hx = h.k * cw + (g.fp ? cw * h.fpIn / g.fp : 0);
    let s = '<rect x="0" y="' + T + '" width="' + hx + '" height="' + (H - T - B) + '" fill="rgb(0 0 0 / .18)"/>';
    s += '<line x1="' + hx + '" x2="' + hx + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-width="2"/>';
    h.exact.forEach((l, n) => { if (l) s += '<circle cx="' + hx + '" cy="' + y(l) + '" r="5" fill="' + PE.SLOT_COLOR[n] + '" stroke="#111" stroke-width="2"/>'; });
    s += '<rect x="' + (hx - 7) + '" y="' + (H - B - 2) + '" width="14" height="10" rx="3" fill="#fff"/>';
    svg.lastChild.innerHTML = s;
    svg.setAttribute('aria-valuenow', String(total ? Math.round(100 * S.fp / total) : 100));
    svg.setAttribute('aria-valuetext', PE.RARITY[h.k] + ', ' + S.abil.filter((a, n) => h.lv[n]).map((a, n) => a + ' ' + h.lv[n]).join(', '));
  }
  function chartCurves(h, W, H, T, B, cw, y) {
    const col = k => getComputedStyle(document.documentElement).getPropertyValue('--' + PE.RARITY[k].toLowerCase()).trim() || '#ccc';
    let s = '';
    segs.forEach((g, k) => {
      const x0 = k * cw, c = col(k);
      s += '<rect x="' + x0 + '" y="' + T + '" width="' + cw + '" height="' + (H - T - B) + '" fill="' + c + '" opacity="' + (k === h.k ? .11 : .04) + '"/>';
      s += '<line x1="' + x0 + '" x2="' + (x0 + cw) + '" y1="' + y(PE.CAP[k]) + '" y2="' + y(PE.CAP[k]) + '" stroke="' + c + '" stroke-dasharray="4 4" opacity=".6"/>';
      s += '<text x="' + (x0 + 4) + '" y="' + (y(PE.CAP[k]) - 3) + '" style="fill:' + c + '">' + PE.CAP[k] + '</text>';
      if (k) s += '<line x1="' + x0 + '" x2="' + x0 + '" y1="' + T + '" y2="' + (H - B) + '" stroke="rgb(255 255 255 / .12)"/>';
      for (let n = 0; n < g.open && !g.past; n++) {
        const pts = [];
        for (let i = 0; i <= 40; i++) pts.push((x0 + cw * i / 40).toFixed(1) + ',' + y(PE.levelAfter(n, g.start[n], g.fp * i / 40, PE.CAP[k])).toFixed(1));
        s += '<polyline fill="none" stroke="' + PE.SLOT_COLOR[n] + '" stroke-width="2.4" stroke-linejoin="round" points="' + pts.join(' ') + '"' + (n >= S.upTo ? ' stroke-dasharray="3 3" opacity=".65"' : '') + '/>';
      }
    });
    return s;
  }
  function drag(ev) {
    const r = $('pfChart').getBoundingClientRect(), cw = r.width / 5, x = Math.max(0, Math.min(r.width, ev.clientX - r.left));
    const k = Math.min(4, Math.floor(x / cw));
    let fp = 0; for (let i = 0; i < k; i++) fp += segs[i].fp;
    S.fp = Math.max(base, fp + segs[k].fp * Math.min(1, (x - k * cw) / cw) + (k ? .01 : 0));
    schedule();
  }
  const dragging = on => document.body.classList.toggle('pets-dragging', on);
  $('pfChart').addEventListener('pointerdown', e => { e.preventDefault(); $('pfChart').setPointerCapture(e.pointerId); dragging(true); getSelection().removeAllRanges(); drag(e); });
  $('pfChart').addEventListener('pointermove', e => { if (e.buttons) drag(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => $('pfChart').addEventListener(n, () => dragging(false)));
  $('pfChart').addEventListener('selectstart', e => e.preventDefault());
  // The white line from the keyboard: a fortieth of the stage at a time, a whole stage with Page Up and Down.
  $('pfChart').setAttribute('tabindex', '0');
  $('pfChart').setAttribute('role', 'slider');
  $('pfChart').setAttribute('aria-label', 'Where the pet is on the road');
  $('pfChart').setAttribute('aria-valuemin', '0');
  $('pfChart').setAttribute('aria-valuemax', '100');
  $('pfChart').addEventListener('keydown', e => {
    const h = at(S.fp), way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (way) S.fp += way * Math.max(1, segs[h.k].fp / 40);
    else if (e.key === 'PageUp') S.fp = h.k < 4 ? stageStart(h.k + 1) : total;
    else if (e.key === 'PageDown') S.fp = stageStart(h.fpIn > 1 ? h.k : Math.max(0, h.k - 1));
    else if (e.key === 'Home') S.fp = base;
    else if (e.key === 'End') S.fp = total;
    else return;
    e.preventDefault();
    S.fp = Math.max(base, Math.min(total, S.fp));
    schedule();
  });

  function renderReadout() {
    const h = at(S.fp), from = { k: S.own ? S.own.k : 0, fp: 0 }, spent = bill(from, { k: h.k, fp: h.fpIn }), whole = bill(from, roadEnd()), left = {};
    for (const part of Object.keys(whole)) left[part] = Math.max(0, whole[part] - spent[part]);
    // One sum: what it costs and how that splits on the left, what is fed for it on the right.
    const sum = (name, o) => '<div class="sum"><span>' + name + '</span><i>' + PE.short(o.fp) + ' FP</i>' +
      '<b class="' + (S.pay === 'gold' ? 'g' : 'f') + '">' + PE.short(o.all) + ' <small>' + cur() + '</small></b><i>' + PE.fmt(o.items) + ' × <em>' + S.food.name + '</em></i>' +
      '<span class="split"><span>feeding <em>' + PE.short(o.feed) + '</em></span><span>fusing <em>' + PE.short(o.fuse) + '</em></span><span>yard <em>' + PE.short(o.yard) + '</em></span></span></div>';
    // A character's pet has nothing spent to count: until the line looks ahead, the first sum is its next fusion.
    const next = S.own && !ahead() && h.k < 4 ? sum('To ' + PE.RARITY[h.k + 1], bill(from, { k: h.k + 1, fp: 0 })) : '';
    const top = S.own && S.own.k === 4;                    // a Divine of one's own has one thing left: its last levels
    put($('pfReadout'), (top && !ahead() ? '' : next || sum(S.own ? 'From now to the line' : 'Spent so far', spent)) + sum(top ? 'Left to 100' : 'Left to Divine', left));
    put($('pfLegend'), S.abil.map((a, n) => '<span style="--c:' + PE.SLOT_COLOR[n] + '"><i></i>' + a + (n >= S.upTo ? ' (not maxed)' : '') + '</span>').join(''));
  }

  /* ---------- 4 · effects ---------- */
  /*
   * Each ability on a card of its own, small enough for all three to stand in the column without
   * scrolling: its name and level on one line, then its numbers two to a row, each as what it is
   * at your level, and what it will be at level 100.
   */
  // HP and MP wear their colours wherever this page names them.
  const HP = '#58cfda', MP = '#f4d24c';
  const unit = u => (u === 'HP' || u === 'MP' ? '<span style="color:' + (u === 'HP' ? HP : MP) + '">' + u + '</span>' : u);
  function renderEffects(h) {
    put($('pfEff'), S.abil.map((a, n) => {
      const l = h.lv[n], e = PE.effect(a, Math.max(1, l)), m = PE.effect(a, 100);
      const v = (x, lv) => (lv ? PE.num(x.value, x.digits) + (x.unit ? ' ' + unit(x.unit) : '') : '—');
      const head = '<span style="color:' + PE.SLOT_COLOR[n] + '">' + ORD[n] + '</span> ' + a + '<em>' + (l ? 'level ' + l : '<i>opens at </i>' + PE.RARITY[PE.UNLOCK[n]]) + '</em>';
      const cells = e.map((x, i) => '<div><span>' + x.label + (x.mapped ? '' : ' <span class="ap">≈</span>') + '</span><b>' + v(x, l) + '</b><i>→ ' + v(m[i], 1) + '</i></div>').join('');
      return '<div style="--c:' + PE.SLOT_COLOR[n] + '" class="' + (l ? '' : 'off') + '"><h3>' + head + '</h3><div class="st">' + cells + '</div></div>';
    }).join(''));
  }

  /* ---------- 5 · food ---------- */
  // The shop food whose feed power is closest to `fp`: what takes over when you pay in gold with something that cannot be bought.
  const nearestSold = fp => F.items.filter(f => f.gold).sort((a, b) => Math.abs(a.fp - fp) - Math.abs(b.fp - fp))[0];
  let scrollToFood = true;
  let foodKey = '';
  const iconOf = {};
  // What a food is worth at the stage the pet is at: PE.worth.
  const worth = f => PE.worth(f, segs, curH ? curH.k : 0, pricing());
  const fmtWorth = v => (v >= 100 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? v.toFixed(1) : v.toFixed(2));
  function renderFood(h) {
    const key = [S.pay, S.food.name, S.foodSort, h.k, stamp, S.all].join('|');
    if (key === foodKey) return;
    foodKey = key;
    renderUsed();
    // The order follows what you pay with: feed power per fame, or per gold.
    [...$('pfFoodSort').children].forEach(b => { if (b.dataset.s === 'value') b.textContent = 'FP per ' + cur(); b.classList.toggle('on', b.dataset.s === S.foodSort); });
    const by = { value: (a, b) => (b.v || 0) - (a.v || 0), fp: (a, b) => b.f.fp - a.f.fp };
    const sortKey = S.foodSort;
    const list = F.items.map(f => ({ f, v: worth(f) })).sort((a, b) => by[sortKey](a, b) || b.f.fp - a.f.fp);
    const el = $('pfFoods'), held = el.contains(document.activeElement);
    el.innerHTML = '';
    list.forEach((x, i) => {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'it' + (x.f === S.food ? ' on' : '') + (x.v ? '' : ' no');
      d.setAttribute('aria-pressed', String(x.f === S.food));
      d.setAttribute('aria-label', x.f.name + ', ' + PE.fmt(x.f.fp) + ' FP' + (x.v ? ', ' + fmtWorth(x.v) + ' per ' + cur() : ', not sold for gold'));
      if (!x.v) d.setAttribute('aria-disabled', 'true');
      d.appendChild(iconOf[x.f.name] || (iconOf[x.f.name] = foodIcon(x.f)));   // drawn once, moved after
      if (x.v && i < 3) d.insertAdjacentHTML('beforeend', '<span class="rk">' + (i + 1) + '</span>');
      // The small number is what the filter asks for: FP per fame or per gold, or the FP given.
      d.insertAdjacentHTML('beforeend', '<span class="fp">' + (S.foodSort === 'fp' ? PE.short(x.f.fp) : x.v ? fmtWorth(x.v) : '—') + '</span>');
      d.onmouseenter = d.onmousemove = e => tip(e, x);
      d.onmouseleave = d.onblur = () => { $('pfTip').hidden = true; };
      d.onfocus = () => { if (d.matches(':focus-visible')) { const r = d.getBoundingClientRect(); tip({ clientX: r.right - 14, clientY: r.bottom - 10 }, x); } };
      d.onclick = () => { if (x.v) { S.food = x.f; render(); } };
      if (x.f === S.food) d.insertAdjacentHTML('beforeend', '<span class="ck">✓</span>');
      el.appendChild(d);
    });
    // Bring the chosen food into view when the list was rearranged by a sort or a currency, not on every click.
    // Only its own box moves: on a phone the whole page would have scrolled down to it.
    const on = el.querySelector('.it.on'), box = el.parentElement;
    if (scrollToFood && on && box.clientHeight) { scrollToFood = false; box.scrollTop = Math.max(0, on.offsetTop - el.offsetTop - (box.clientHeight - on.offsetHeight) / 2); }
    if (held && on) on.focus({ preventScroll: true });
  }
  function line(f) {
    const k = curH ? curH.k : 0, at = PE.RARITY[k], v = worth(f);
    const rest = S.pay === 'gold' && v && PE.bill(segs, { k, fp: 0 }, roadEnd(), Object.assign(pricing(), { food: f }));
    return PE.fmt(f.fp) + ' FP given · ' + (f.gold ? PE.fmt(f.gold) + ' gold in the shop' : 'not sold for gold') + ' · ' + f.where + '<br>' +
      (S.pay === 'fame' ? '<b>' + fmtWorth(v) + ' FP per fame</b> at ' + at + ' (' + PE.FEED[k].fame + ' fame per item)'
        : rest ? '<b>' + fmtWorth(v) + ' FP per gold</b>, feeding fee in · ' + at + ' to Divine: ' + PE.fmt(rest.items) + '× for ' + PE.short(rest.feed) + ' gold' : 'cannot be bought for gold');
  }
  // Which food the road is priced with, said where the eye is: above the list, and under the road.
  function renderUsed() {
    const f = S.food, box = $('pfUsed');
    box.innerHTML = '';
    box.appendChild(foodIcon(f));
    const v = worth(f);
    box.insertAdjacentHTML('beforeend', '<span><small>The road is priced with</small><b>' + f.name + '</b></span><em>' + PE.fmt(f.fp) + ' FP' + (v ? '<br>' + fmtWorth(v) + ' per ' + cur() : '<br>not sold for gold') + '</em>');
  }
  function tip(e, x) {
    const t = $('pfTip'); t.hidden = false;
    t.innerHTML = '<b>' + x.f.name + '</b><span>' + line(x.f) + '</span>';
    t.style.left = Math.min(innerWidth - t.offsetWidth - 6, e.clientX + 14) + 'px';
    t.style.top = Math.min(innerHeight - t.offsetHeight - 6, e.clientY + 14) + 'px';
  }

  /* ---------- the yard ---------- */
  /*
   * A small stretch of yard, measured in tiles, with a dummy in the middle.
   * You walk a round of stops: some far off, some right next to the dummy,
   * and you wait at each one. That way every ability gets its chance: the
   * attacks find the dummy in range, Electric touches it, and Rising Fury,
   * which only charges while the pet stands still, has time to charge.
   */
  const cv = $('pfArena'), ctx = cv.getContext('2d');
  const STOPS = [[-6, 1.2], [-1.4, .6], [1.6, -.4], [6, -1.4], [2.2, 2], [-1.8, 2.2]];   // tiles from the dummy
  const WALK = 3, WAIT = 1.8;                                                              // tiles a second, seconds at a stop
  const Y = {
    t: 0, pl: { x: 0, y: 0, leg: 0, wait: WAIT, from: null }, trail: [], fx: [], hits: [], timers: [0, 0, 0],
    pet: { x: 0, y: 0, vx: 0, vy: 0, face: 1, moving: false, act: 0, dash: null, charge: 0, cd: 0 }
  };
  // TILE is whole sprite pixels (the client's tiles are 8 of them), so the grass stays square; BODY is how tall you, the dummy and the pet stand.
  const BODY = 24;
  let hero = null;                                         // the character it belongs to, if one is open
  let AW = 200, AH = 120, TILE = 16, yardLv = [1, 0, 0], sharp = 1;
  const grass = document.createElement('canvas');
  const dummy = () => ({ x: Math.round(AW * .5), y: Math.round(AH * .56) });
  // A small yard brings the far stops in, so that you and the pet a tile behind you are never cut by its edge.
  const stopAt = i => {
    const d = dummy(), s = STOPS[i % STOPS.length], wide = Math.min(1, (AW / 2 - TILE - BODY) / (6 * TILE)), deep = Math.min(1, (AH * .44 - 32) / (2.2 * TILE));
    return { x: d.x + s[0] * TILE * wide, y: d.y + s[1] * TILE * deep };
  };
  function fit() {
    const b = cv.parentElement.getBoundingClientRect();
    if (!b.width) return;                                    // the other tab is on show
    AW = Math.max(160, Math.floor(b.width)); AH = Math.max(100, Math.floor(b.height)); sharp = Math.min(3, Math.ceil(devicePixelRatio || 1));
    cv.width = AW * sharp; cv.height = AH * sharp;
    TILE = AW >= 300 && AH >= 140 ? 24 : 16;
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    ctx.imageSmoothingEnabled = false;
    layGrass();
    const s = stopAt(Y.pl.leg); Object.assign(Y.pl, s); Y.pl.from = s;
    Object.assign(Y.pet, { x: s.x - TILE, y: s.y + 2, vx: 0, vy: 0, dash: null });
    Y.trail = [];
  }
  // The ground, drawn once for a size: the client's own forest grass, with trees along the back and flowers where nobody walks.
  const PLANTS = [[5, .3, 1.3], [2, .76, 1.7], [1, .2, 2.05], [0, .08, 2.2], [0, .93, 2.35], [3, .6, 1.2], [4, .85, 4.3], [6, .36, 2.6], [5, .67, 5.1], [3, .27, 5.6]];   // which, across, tiles down
  function layGrass() {
    if (!foodSheet.naturalWidth) return;
    const k = TILE / 8, g = grass.getContext('2d');
    grass.width = AW; grass.height = AH; g.imageSmoothingEnabled = false;
    for (let y = TILE; y < AH + TILE; y += TILE) for (let x = TILE / 2; x < AW + TILE; x += TILE) drawBit(g, D.yard.ground[0], x, y, k, false, true);
    g.fillStyle = 'rgb(6 20 10 / .3)'; g.fillRect(0, 0, AW, AH);        // darker, so the pets and the numbers stand out
    for (const [i, across, down] of PLANTS) drawBit(g, D.yard.props[i], AW * across, TILE * down, k);
  }
  /*
   * Who walks the yard: the character the pet belongs to, as it looks on the Characters page, or the Wizard.
   * A character's picture is a few cells of a sheet the page may not have read yet: the Wizard stands in until then.
   */
  const heroSheets = {};
  function drawHero(x, y, walking, flip) {
    const pic = hero && hero.art && hero.art.hero, step = Math.floor(Y.t * 7);
    if (pic) {
      const url = Roster.sheetUrl(pic), img = heroSheets[url] || (heroSheets[url] = Object.assign(new Image(), { src: url }));
      if (img.naturalWidth) {
        const [sx, sy, w, h] = pic.f[walking ? step % pic.f.length : 0], k = Math.max(1, Math.round(BODY / h));
        ctx.save(); ctx.translate(Math.round(x), Math.round(y)); if (flip) ctx.scale(-1, 1);
        inked(ctx, img, sx, sy, w, h, -Math.round(Math.min(w, h) / 2 * k), -h * k, w * k, h * k);     // a cell wider than tall is the body, then what it holds
        ctx.restore();
        return;
      }
    }
    const pose = D.yard.hero[walking ? 'walk' : 'idle'];
    drawBit(ctx, pose[step % pose.length], x + (flip ? -1 : 1) * (pose[0][1] - 8) * BODY / 16, y, BODY / 8, flip);      // his staff reaches past his own tile
  }
  const shade = (x, y, r) => { ctx.fillStyle = 'rgb(0 0 0 / .32)'; ctx.beginPath(); ctx.ellipse(x, y, r, r * .32, 0, 0, 7); ctx.fill(); };
  const markMode = () => [...$('pfModes').children].forEach(b => { const on = b.dataset.m === S.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  $('pfModes').onclick = e => { const m = e.target.dataset.m; if (!m) return; S.mode = m; markMode(); keep(); };

  const stat = (a, l, label) => PE.effect(a, Math.max(1, l)).find(x => x.label === label).value;
  // How each ability's clock runs, in the client's own terms.
  function summary(a, l) {
    const e = PE.EFFECT[a], s = label => stat(a, l, label), n = (v, d) => PE.num(v, d === undefined ? 1 : d);
    switch (e.fx) {
      case 'heal': return n(s('Heals'), 0) + ' ' + unit('HP') + ' every ' + n(s('Every'), 2) + ' s';
      case 'mana': return n(s('Restores'), 0) + ' ' + unit('MP') + ' every ' + n(s('Every'), 2) + ' s';
      case 'shoot': return n(s('Damage'), 0) + ' every ' + n(s('Every'), 2) + ' s within ' + n(s('Range')) + ' tiles';
      case 'zap': return n(s('Damage'), 0) + ' every ' + n(s('Zaps every'), 2) + ' s to what touches it';
      case 'decoy': return 'lures ' + n(s('Lures for')) + ' s, every ' + n(s('Cooldown')) + ' s';
      case 'savage': return 'charges ' + n(s('Charges up to')) + ' tiles every ' + n(s('Every')) + ' s';
      case 'fury': return 'up to ' + n(s('Blast up to'), 0) + ' after ' + n(s('Full charge in')) + ' s still';
    }
  }
  const txt = (x, y, text, color, life) => Y.fx.push({ k: 'text', x: x + (Math.random() - .5) * TILE * .7, y, text, color, t: 0, life: life || .9 });
  const ring = (x, y, r0, r1, color, life) => Y.fx.push({ k: 'ring', x, y, r0, r1, color, t: 0, life });
  function hit(dmg, color) { const d = dummy(); Y.hits.push({ t: Y.t, dmg }); if (Y.log) Y.log.push({ t: +Y.t.toFixed(2), dmg: Math.round(dmg), color }); txt(d.x, d.y - TILE * 1.6, '-' + Math.round(dmg), color || '#ff8a7a'); }

  // One tick of an ability whose own clock has run out. Returns false to try again next frame.
  function fire(a, l) {
    const e = PE.EFFECT[a], p = Y.pet, d = dummy(), pl = Y.pl, s = label => stat(a, l, label);
    const dist = Math.hypot(d.x - p.x, d.y - p.y) / TILE;
    const face = () => { p.face = d.x >= p.x ? 1 : -1; p.act = .3; };
    if (e.fx === 'heal' || e.fx === 'mana') {
      const c = e.fx === 'heal' ? HP : MP;
      Y.fx.push({ k: 'text', x: pl.x + (e.fx === 'mana' ? TILE * .9 : -TILE * .3), y: pl.y - TILE * (e.fx === 'mana' ? 1.5 : 1.9), text: '+' + Math.round(s(e.fx === 'heal' ? 'Heals' : 'Restores')), color: c, t: 0, life: 1 });
      ring(pl.x, pl.y - TILE * .5, 2, TILE * .9, c, .5);
    } else if (e.fx === 'shoot') {
      if (dist > s('Range')) return false;
      face();
      Y.fx.push({ k: 'shot', x: p.x, y: p.y - TILE * .5, tx: d.x, ty: d.y - TILE * .6, t: 0, life: Math.max(.08, dist / 14), dmg: s('Damage') });
    } else if (e.fx === 'zap') {
      if (dist > s('Reach') + .5) return false;                       // the dummy is half a tile wide
      face();
      ring(p.x, p.y - TILE * .3, 2, s('Reach') * TILE + TILE * .5, '#c6e8ff', .3);
      hit(s('Damage'), '#c6e8ff');
      if (Math.random() * 100 < s('Paralyze')) txt(d.x, d.y - TILE * 2.3, 'paralyzed ' + PE.num(s('for'), 1) + ' s', '#c6e8ff', 1.2);
    } else if (e.fx === 'decoy') {
      ring(p.x, p.y - TILE * .3, TILE * .5, s('Radius') * TILE, '#ff8de0', Math.min(2.5, s('Lures for')));
      txt(p.x, p.y - TILE * 1.6, 'decoy ' + PE.num(s('Lures for'), 1) + ' s', '#ff8de0', 1.2);
    } else if (e.fx === 'savage') {
      if (dist > s('Charges up to')) return false;
      p.dash = { t: 0, from: { x: p.x, y: p.y }, to: { x: d.x - TILE * .9 * Math.sign(d.x - p.x || 1), y: d.y + 2 } };
      txt(p.x, p.y - TILE * 1.4, 'savage', '#ffd27a');
    }
    return true;
  }
  // Every ability but Rising Fury runs on its own interval.
  const delayOf = (a, l) => { const d = PE.effect(a, Math.max(1, l)).find(x => /every|Cooldown/i.test(x.label)); return d ? d.value : 3; };

  /*
   * Rising Fury is not an interval: standing still charges it, up to its full
   * charge time; moving again releases a blast whose power grows with the
   * charge. Then its cooldown runs before it can charge again.
   */
  function fury(a, l, dt) {
    const p = Y.pet, d = dummy(), full = stat(a, l, 'Full charge in'), r = stat(a, l, 'Radius');
    if (p.cd > 0) { p.cd -= dt; return; }
    if (!p.moving && !p.dash) { p.charge = Math.min(full, p.charge + dt); return; }
    if (p.charge < .25) { p.charge = 0; return; }
    const part = p.charge / full;
    ring(p.x, p.y - TILE * .3, TILE * .3, r * TILE * part, '#ff7b4a', .45);
    if (Math.hypot(d.x - p.x, d.y - p.y) / TILE <= r * part + .5) hit(stat(a, l, 'Blast up to') * part, '#ff9a55');
    p.act = .3; p.charge = 0; p.cd = stat(a, l, 'Cooldown');
  }

  let last = performance.now();
  let running = false;
  function frame(now) {
    if (document.body.dataset.page !== 'pets') { running = false; return; }
    if (now >= last && now - last < 13) { requestAnimationFrame(frame); return; }     // about sixty a second, whatever the screen runs at
    /*
     * Never backwards. A frame's own time can be a little earlier than the
     * clock read when the loop was started, and the first step then came out
     * negative: on a yard opened for the first time the clock went below zero,
     * "which look, which frame" became index -1, and the loop threw on its
     * first frame and never ran again.
     */
    const dt = Math.max(0, Math.min(.05, (now - last) / 1000)); last = now; Y.t += dt;
    if (grass.width) ctx.drawImage(grass, 0, 0, AW, AH); else { ctx.fillStyle = '#1b4a29'; ctx.fillRect(0, 0, AW, AH); }
    const p = shownPet();
    if (petSheet.complete && petSheet.naturalWidth) {   // loaded, and not a picture that failed
      if (S.mode !== 'action') {
        const act = S.mode === 'walk' ? 1 : 2;
        let fr = framesOf(p, act); if (!fr.length) fr = framesOf(p, 1).length ? framesOf(p, 1) : [0];
        const k = petScale(p, AH * .5);
        shade(AW / 2, AH * .82, body(p) * k * .45);
        drawPet(ctx, p, fr[Math.floor(Y.t * (act === 2 ? 4 : 6)) % fr.length], AW / 2, AH * .82, k, false);
        put($('pfArenaTag'), '<span>' + fr.length + ' ' + S.mode + ' frame' + (fr.length > 1 ? 's' : '') + '</span>');
      } else yard(dt);
      pads.forEach((c, k) => {
        // Unknown looks take turns, one every 1.6 seconds, and the badge says which one is showing.
        const list = looks[k] || [p], n = lookIndex(k), q = list[n];
        const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, 64, 64);
        const fr = framesOf(q, 1).length ? framesOf(q, 1) : framesOf(q, 0).length ? framesOf(q, 0) : [0];
        drawPet(g, q, fr[Math.floor(Y.t * 6 + k) % fr.length], 32, 60, petScale(q, 48), false);
        const badge = list.length > 1 && c.closest('.node').querySelector('.looks');
        const here = curH && k === curH.k;
        if (badge && badge.dataset.n !== n + '|' + here) { badge.dataset.n = n + '|' + here; badge.textContent = (n + 1) + ' / ' + list.length + ' · ' + q.n; }
      });
    }
    if (!S.locked && curH && whoKey.split('|')[0] !== shownPet().n) renderWho(curH);
    requestAnimationFrame(frame);
  }
  // Words over the grass: the game's way, in their colour with a black line round them.
  function say(text, x, y, color, size) {
    ctx.font = 'bold ' + size + 'px "Segoe UI", system-ui, sans-serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgb(0 0 0 / .85)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }
  function walk(dt) {
    const pl = Y.pl, to = stopAt(pl.leg + 1);
    if (pl.wait > 0) { pl.wait -= dt; return; }
    const dx = to.x - pl.x, dy = to.y - pl.y, d = Math.hypot(dx, dy), step = WALK * TILE * dt;
    if (d <= step) { pl.x = to.x; pl.y = to.y; pl.leg++; pl.wait = WAIT; return; }
    pl.x += dx / d * step; pl.y += dy / d * step;
  }
  function follow(dt) {
    const pet = Y.pet, pl = Y.pl;
    if (pet.dash) {
      pet.dash.t += dt; const back = pet.dash.t > .7;
      const from = back ? pet.dash.to : pet.dash.from, to = back ? { x: pl.x - pet.apart, y: pl.y + 2 } : pet.dash.to, tt = Math.min(1, back ? (pet.dash.t - .7) / .5 : pet.dash.t / .3);
      pet.x = from.x + (to.x - from.x) * tt; pet.y = from.y + (to.y - from.y) * tt; pet.face = to.x >= from.x ? 1 : -1; pet.moving = true; pet.vx = pet.vy = 0;
      if (pet.dash.t > 1.2) pet.dash = null;
      return;
    }
    // Walk where you were a moment ago, but never onto you: keep about a tile away, more for a big pet.
    const apart = pet.apart;
    let goal = Y.trail[0];
    const gx = goal.x - pl.x, gy = goal.y - pl.y, gd = Math.hypot(gx, gy);
    if (gd < apart) goal = gd > .01 ? { x: pl.x + gx / gd * apart, y: pl.y + gy / gd * apart } : { x: pl.x - apart * pet.face, y: pl.y + 2 };
    const dx = goal.x - pet.x, dy = goal.y - pet.y, max = TILE * 6;
    const want = { x: Math.max(-max, Math.min(max, dx * 4)), y: Math.max(-max, Math.min(max, dy * 4)) }, ease = Math.min(1, dt * 6);
    pet.vx += (want.x - pet.vx) * ease; pet.vy += (want.y - pet.vy) * ease;
    pet.x += pet.vx * dt; pet.y += pet.vy * dt;
    const speed = Math.hypot(pet.vx, pet.vy);
    pet.moving = pet.moving ? speed > TILE * .25 : speed > TILE * .5;     // a margin, so it does not flicker
    if (Math.abs(pet.vx) > TILE * .3 && !(pet.act > 0)) pet.face = pet.vx > 0 ? 1 : -1;
  }
  function yard(dt) {
    const p = shownPet(), pet = Y.pet, pl = Y.pl, lv = yardLv, d = dummy();
    const k = Math.max(1, Math.round(BODY / spriteSize(p)));      // whole sprite pixels, like everything round it
    pet.apart = Math.max(TILE, (BODY + body(p) * k) / 2);
    walk(dt);
    Y.trail.push({ t: Y.t, x: pl.x, y: pl.y });
    while (Y.trail.length > 2 && Y.trail[1].t < Y.t - .35) Y.trail.shift();
    follow(dt);
    S.abil.forEach((ab, n) => {
      if (!lv[n]) return;
      if (PE.EFFECT[ab].fx === 'fury') return fury(ab, lv[n], dt);
      Y.timers[n] += dt;
      if (Y.timers[n] >= delayOf(ab, lv[n]) && fire(ab, lv[n]) !== false) Y.timers[n] = 0;
    });
    if (pet.act > 0) pet.act -= dt;

    // what the dummy has taken over the last four seconds, under its feet
    Y.hits = Y.hits.filter(h => h.t > Y.t - 4);
    const span = Math.min(4, Y.t), dps = span > .5 ? Y.hits.reduce((s, h) => s + h.dmg, 0) / span : 0;
    ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    if (dps) say(Math.round(dps) + ' dmg/s', d.x, d.y + 14, '#ffb4a8', 11);

    // the Rising Fury charge, growing under the pet while it stands still
    const furyN = S.abil.findIndex(a => PE.EFFECT[a].fx === 'fury');
    if (furyN >= 0 && lv[furyN] && pet.charge > 0) {
      const part = pet.charge / stat(S.abil[furyN], lv[furyN], 'Full charge in');
      ctx.strokeStyle = 'rgba(255,123,74,' + (.3 + .5 * part) + ')'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pet.x, pet.y - TILE * .3, stat(S.abil[furyN], lv[furyN], 'Radius') * TILE * part, 0, 7); ctx.stroke();
    }
    // the pet, you and the dummy: whoever stands lower is in front
    const fr = pet.act > 0 ? framesOf(p, 2) : pet.moving ? framesOf(p, 1) : framesOf(p, 0);
    const use = fr.length ? fr : (framesOf(p, 1).length ? framesOf(p, 1) : [0]);
    const i = pet.act > 0 ? use[Math.min(use.length - 1, Math.floor((.3 - pet.act) / .3 * use.length))] : use[Math.floor(Y.t * (pet.moving ? 7 : 2)) % use.length];
    const going = pl.wait <= 0, to = stopAt(pl.leg + 1);
    if (going) pl.face = to.x >= pl.x ? 1 : -1;
    [
      { y: d.y, r: BODY * .34, x: d.x, draw: () => drawBit(ctx, D.yard.dummy, d.x, d.y, BODY / 8) },
      { y: pl.y, r: BODY * .36, x: pl.x, draw: () => drawHero(pl.x, pl.y, going, pl.face < 0) },
      { y: pet.y, r: body(p) * k * .4, x: pet.x, draw: () => drawPet(ctx, p, i, pet.x, pet.y, k, pet.face < 0) }
    ].sort((a, b) => a.y - b.y).forEach(one => { shade(one.x, one.y, one.r); one.draw(); });
    // what the abilities did
    Y.fx = Y.fx.filter(f => (f.t += dt) < f.life);
    Y.fx.forEach(f => {
      const t = f.t / f.life;
      if (f.k === 'text') { ctx.globalAlpha = 1 - t * t; say(f.text, f.x, Math.max(12, f.y - t * TILE), f.color, 13); ctx.globalAlpha = 1; }
      if (f.k === 'ring') { ctx.globalAlpha = 1 - t; ctx.strokeStyle = f.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(f.x, f.y, f.r0 + (f.r1 - f.r0) * Math.min(1, t * 2), 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
      if (f.k === 'shot') { ctx.fillStyle = '#ffe08a'; ctx.fillRect(f.x + (f.tx - f.x) * t - 2, f.y + (f.ty - f.y) * t - 2, 4, 4); if (f.t + dt >= f.life) hit(f.dmg); }
    });
    put($('pfArenaTag'), S.abil.map((ab, n) => lv[n] ? '<span><b style="color:' + PE.SLOT_COLOR[n] + '">' + ab + ' ' + lv[n] + '</b> ' + summary(ab, lv[n]) + '</span>' : '').join(''));
  }

  /* ---------- the cheapest Legendary ---------- */
  /*
   * A tab of its own: one Legendary pet from each rarity of egg, priced with the same yard,
   * currency and food as the calculator, cheapest first. The yard is paid once, so a second pet
   * costs only its feeding and fusions: the road for the first pet and the road for farming more
   * of them are not always the same one.
   *
   * Under the answer, the road itself: eight Commons fuse into four Uncommons, two Rares and one
   * Legendary, each fusion behind the yard that allows it. The part before the egg picked is dimmed.
   */
  const C = { pick: null, goal: 'any', fam: null };          // pick: the egg chosen, null for the cheapest road with a fusion; fam: null follows the pet
  const GOALS = [
    ['any', 'Unfed', 'Fused as hatched, at level 1: the cheapest, but the Legendary never goes past 21'],
    ['cap', 'Fed to cap', 'Each pet is fed to its cap before it is fused: the Legendary can then reach 90'],
    ['max', 'Maxed at 90', 'Fed to its cap at every stage, and at Legendary too']];
  const EGG_WHERE = ['tradable · gods and bosses', 'tradable · gods and bosses', 'tradable · event and dungeon bosses', 'soulbound · event and dungeon bosses'];
  const eggs = r => r.eggs + ' ' + PE.RARITY[r.egg] + ' egg' + (r.eggs > 1 ? 's' : '');
  const eggPic = k => '<canvas class="px" data-egg="' + k + '" width="8" height="8"></canvas>';
  // The pictures of a piece of HTML just written: an egg of the family on show, one of its pets (the one picked, where its look belongs), or the yard's portal.
  function paint(box) {
    const fam = C.fam || S.fam, face = r => (S.pet.r === r && (S.pet.f || '?') === fam ? S.pet : FACE[fam].find(p => p.r === r) || FACE[fam][0]);
    for (const c of box.querySelectorAll('canvas.px')) {
      const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, c.width, c.height);
      if (c.dataset.pet) { const p = face(TIER(+c.dataset.pet)); c.width = c.height = spriteSize(p); drawPet(g, p, framesOf(p, 0)[0] ?? 0, c.width / 2, c.height, 1, false, true); }   // pixel for pixel: the style sheet enlarges it
      else drawBit(g, c.dataset.gate ? D.yard.gate : D.yard.eggs[fam][+c.dataset.egg], c.width / 2, c.height, c.width / 8, false, true);
    }
  }
  function renderCheap() {
    const fed = C.goal !== 'any', gold = S.pay === 'gold';
    const rows = [3, 2, 1, 0].map(e => PE.cheapest(e, C.goal, S.upTo, S.yard, S.pay, S.food));
    const byTotal = rows.slice().sort((a, b) => a.total - b.total), byNext = rows.slice().sort((a, b) => a.next - b.next);
    const best = byTotal[0], farm = byNext[0], fused = byTotal.find(r => r.egg < 3);
    const pick = rows.find(r => r.egg === C.pick) || fused;
    $('pfCheap').classList.toggle('g', gold);
    [...$('pfGoal').children].forEach(b => { const on = b.dataset.v === C.goal; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $('pfEggs').value = C.fam || S.fam;
    // Which food the feeding is priced with: only the ones the shop sells when it is paid in gold.
    const foods = F.items.filter(f => !gold || f.gold).sort((a, b) => b.fp - a.fp || a.name.localeCompare(b.name));
    put($('pfCheapFood'), foods.map(f => '<option value="' + F.items.indexOf(f) + '">' + f.name + ' · ' + PE.fmt(f.fp) + ' FP</option>').join(''));
    $('pfCheapFood').value = F.items.indexOf(S.food);
    $('pfCheapFood').parentElement.hidden = !fed;

    // The answer first: the first pet, and every pet after it.
    const tile = (name, r, n, more) => '<button type="button" data-e="' + r.egg + '" aria-pressed="' + (r === pick) + '" title="Show this road">' + eggPic(r.egg) + '<span>' + name + '</span><b>' + PE.fmt(n) + ' <small>' + cur() + '</small></b><i>' + eggs(r) + more + '</i></button>';
    const row = $('pfBest'), told = row.contains(document.activeElement) ? [...row.children].indexOf(document.activeElement) : -1;
    put(row,
      tile('First Legendary', best, best.total, best.yard ? ' · ' + PE.short(best.yard) + ' of it is the yard' : '') +
      tile('Each one after', farm, farm.next, farm.next ? '' : ' · only the egg') +
      (best.egg === 3 ? tile('Without a Legendary egg', fused, fused.total, ' · then ' + PE.short(fused.next) + ' each') : ''));
    paint(row);
    if (told >= 0 && !row.contains(document.activeElement)) (row.children[told] || row.lastChild).focus({ preventScroll: true });

    // The road picked, as a tree.
    const at = pick.egg;
    let tree = '';
    for (let k = 0; k < 4; k++) {
      const n = Math.pow(2, 3 - k), g = pick.stages.find(x => x.k === k), col = 2 * k + 1, off = k < at ? ' off' : '', c = ';--c:' + RCOL(k);
      const what = '<i>' + n + ' </i>' + PE.RARITY[k] + '<i> ' + (k === at ? 'egg' : 'pet') + (n > 1 ? 's' : '') + '</i>';
      tree += '<button type="button" class="head' + off + (k === at ? ' on' : '') + '" data-e="' + k + '" aria-pressed="' + (k === at) + '" title="Start from ' + n + ' ' + PE.RARITY[k] + ' egg' + (n > 1 ? 's' : '') + ' (' + EGG_WHERE[k] + ')" style="grid-area:2/' + col + c + '">' + gem(k) + '<span>' + what + '</span></button>';
      tree += '<div class="nest n' + k + off + (k === at ? ' first' : '') + '" style="grid-area:3/' + col + c + ';--next:' + RCOL(Math.min(3, k + 1)) + '">' + ('<span class="slot"><canvas class="px" ' + (k <= at ? 'data-egg="' + k + '" width="8" height="8"' : 'data-pet="' + k + '" width="32" height="32"') + '></canvas></span>').repeat(n) + '</div>';
      const lv = g && (g.to[0] > g.from[0] ? '<i>level </i>' + g.from[0] + ' → ' + g.to[0] : 'level ' + g.to[0]);
      tree += '<div class="foot' + off + '" style="grid-area:4/' + col + '">' + (g ? '<span>' + lv + '</span>' + (g.feed ? '<span title="' + n + ' × ' + PE.fmt(g.items) + ' ' + S.food.name + '"><em>' + PE.short(g.feed) + '</em> <small>feeding</small></span>' : '') : '') + '</div>';
      if (k === 3) break;
      // The join: two pets into one, its price on each, and over it the yard that allows it.
      const tier = k + 1, owned = tier <= S.yard, needed = tier <= pick.need, H = 8 * 10, step = H / n;
      let lines = '', tags = '';
      for (let i = 0; i < n; i += 2) {
        const y1 = (i + .5) * step, y2 = y1 + step, ym = y1 + step / 2;
        lines += 'M0 ' + y1 + 'H50V' + y2 + 'H0M50 ' + ym + 'H100';
        tags += '<b style="top:' + (100 * ym / H) + '%">' + PE.short(PE.FUSE[k][S.pay]) + '</b>';
      }
      const c2 = ';--c:' + RCOL(tier);
      tree += '<button type="button" class="gate' + (owned ? ' own' : needed ? '' : ' off') + '" data-gate="' + tier + '" aria-pressed="' + owned + '" title="' + PE.RARITY[tier] + ' yard: ' + (owned ? 'you own it' : PE.fmt(PE.YARD[tier][S.pay]) + ' ' + cur() + ', paid once' + (needed ? '' : '; not needed from here')) + '. Click to ' + (owned ? 'say you do not' : 'say you own it') + '" style="grid-area:1/' + (col + 1) + c2 + '">' +
        '<canvas class="px" data-gate="1" width="8" height="8"></canvas><span>' + PE.RARITY[tier] + '<i> yard</i></span><em>' + (owned ? 'owned' : PE.short(PE.YARD[tier][S.pay])) + '</em></button>';
      tree += '<div class="join' + off + '" style="grid-area:3/' + (col + 1) + c2 + '"><svg viewBox="0 0 100 ' + H + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + lines + '"/></svg>' + tags + '</div>';
      tree += '<div class="foot' + off + '" style="grid-area:4/' + (col + 1) + '">' + (g ? '<span class="n">' + n / 2 + (n > 2 ? ' fusions' : ' fusion') + '</span><span><em>' + PE.short(g.fuse) + '</em> <small>fusing</small></span>' : '') + '</div>';
    }
    const box = $('pfTree'), held = box.contains(document.activeElement) ? document.activeElement : null, again = held && (held.dataset.e ? '[data-e="' + held.dataset.e + '"]' : '[data-gate="' + held.dataset.gate + '"]');
    put(box, tree);
    paint(box);
    if (again && !box.contains(document.activeElement)) box.querySelector('button' + again).focus({ preventScroll: true });

    // Every egg to start from, against the others.
    const line = (n, small) => (n ? PE.fmt(n) : '—') + '<small>' + small + '</small>';
    const head = '<thead><tr><th>Start from</th><th class="more">Yard to buy, once</th><th class="more">Fusions</th>' + (fed ? '<th class="more">Feeding</th>' : '') + '<th>First pet</th><th>Each next</th><th>Arrives as</th></tr></thead>';
    const table = $('pfRoutes'), kept = table.contains(document.activeElement) ? document.activeElement.closest('tr').dataset.e : null;
    put(table, head + '<tbody>' + rows.map(r => '<tr data-e="' + r.egg + '" class="' + (r === pick ? 'on' : '') + '">' +
      '<td><button type="button" class="egg" aria-pressed="' + (r === pick) + '">' + eggPic(r.egg) + '<span style="color:' + RCOL(r.egg) + '">' + eggs(r) + '<small>' + EGG_WHERE[r.egg] + '</small></span></button></td>' +
      '<td class="more">' + line(r.yard, r.yard ? 'up to ' + PE.RARITY[r.need] : PE.RARITY[r.need] + ' yard owned') + '</td>' +
      '<td class="more">' + line(r.fuse, r.eggs > 1 ? r.eggs - 1 + ' fusion' + (r.eggs === 2 ? '' : 's') : 'none') + '</td>' +
      (fed ? '<td class="more">' + line(r.feed, r.feed ? PE.fmt(r.stages.reduce((s, g) => s + g.pets * g.items, 0)) + ' items' : 'none') + '</td>' : '') +
      '<td class="t' + (r === best ? ' win' : '') + '">' + PE.fmt(r.total) + (r === best ? '<small>cheapest</small>' : '') + '</td>' +
      '<td class="t' + (r === farm ? ' win' : '') + '">' + PE.fmt(r.next) + (r === farm ? '<small>cheapest to farm</small>' : '') + '</td>' +
      '<td>level ' + r.levels[0] + '<small>cap ' + r.cap + (r.cap < 90 ? ' · stays weak' : '') + '</small></td></tr>').join('') + '</tbody>');
    paint(table);
    if (kept !== null && !table.contains(document.activeElement)) table.querySelector('tr[data-e="' + kept + '"] button').focus({ preventScroll: true });
  }
  $('pfGoal').innerHTML = GOALS.map(([v, name, why]) => '<button type="button" class="filter-chip" data-v="' + v + '" title="' + why + '">' + name + '</button>').join('');
  $('pfGoal').setAttribute('aria-label', 'How far the pets are fed');
  $('pfGoal').onclick = e => { const v = e.target.dataset.v; if (!v) return; C.goal = v; render(); };
  fams.forEach(f => $('pfEggs').add(new Option(f, f)));
  $('pfEggs').setAttribute('aria-label', 'Family of the eggs');
  $('pfEggs').onchange = e => { C.fam = e.target.value; render(); };
  $('pfCheapFood').setAttribute('aria-label', 'Food');
  $('pfCheapFood').onchange = e => { S.food = F.items[+e.target.value]; scrollToFood = true; render(); };
  $('pfBest').onclick = e => { const b = e.target.closest('button'); if (!b) return; C.pick = +b.dataset.e; render(); };
  $('pfRoutes').onclick = e => { const r = e.target.closest('tr[data-e]'); if (!r) return; C.pick = +r.dataset.e; render(); };
  $('pfTree').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.e) C.pick = +b.dataset.e;
    else { const tier = +b.dataset.gate; S.yard = tier <= S.yard ? tier - 1 : tier; }
    render();
  };
  function showTab() {
    [...$('pfTabs').children].forEach(x => { const on = x.dataset.t === S.tab; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    document.querySelector('#pagePets .pf-main').hidden = S.tab !== 'calc';
    $('pagePets').classList.toggle('cheap-on', S.tab === 'cheap');
    $('pfCheap').hidden = S.tab !== 'cheap';
  }
  $('pfTabs').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    S.tab = b.dataset.t;
    showTab(); render();
    if (S.tab === 'calc') fit();
  };

  /* ---------- render ---------- */
  // Leave a box alone when its content has not changed: every write costs the browser a new layout.
  function put(el, html) { if (el.__html !== html) { el.__html = html; el.innerHTML = html; } }
  let pending = false;
  function schedule() { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; render(); }); }
  function render() {
    const h = at(S.fp);
    curH = h;
    yardLv = h.lv;
    syncAbilities(h); renderRoad(h); renderWho(h); renderChart(h); renderReadout(); renderEffects(h); renderFood(h);
    const lit = (id, is) => [...$(id).children].forEach(b => { const on = is(b.dataset.v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    lit('pfUpTo', v => +v === S.upTo); lit('pfPay', v => v === S.pay); lit('pfCount', v => (v === 'all') === S.all);
    // At a stage you have at least that stage's yard, so the list shows the higher of the two
    // and cannot go below it; what you pick is the yard you had before this pet.
    // On the Cheapest Legendary tab there is no pet on the road: the yard is only the one you own.
    const cheap = S.tab === 'cheap', ys = $('pfYard'), shown = cheap ? S.yard : Math.max(S.yard, h.k);
    if (+ys.value !== shown) ys.value = shown;
    $('pfUpToSet').hidden = cheap && C.goal === 'any';       // nothing is fed: there is no level to max
    [...ys.options].forEach((o, i) => { o.disabled = !cheap && i < h.k; });
    if (cheap) renderCheap();
    keep();
  }
  // Changing the goal changes the road: keep the 1st ability where it was.
  $('pfUpTo').onclick = e => { if (!e.target.dataset.v) return; const l1 = at(S.fp).lv[0]; S.upTo = +e.target.dataset.v; build(); S.fp = S.own ? base : fpForLevel(0, l1); render(); };
  // Which pets the road pays for: this one alone, or the fifteen others its fusions eat on the way to Divine as well.
  $('pfCount').innerHTML = '<button type="button" class="filter-chip" data-v="one" title="Only what is fed to this pet">This pet</button>' +
    '<button type="button" class="filter-chip" data-v="all" title="A fusion eats a second pet: sixteen Common eggs for one Divine, each one fed and fused">All 16 pets</button>';
  $('pfCount').setAttribute('aria-label', 'Pets the road pays for');
  $('pfCount').onclick = e => { const v = e.target.dataset.v; if (!v) return; S.all = v === 'all'; render(); };
  $('pfYard').onchange = e => { S.yard = +e.target.value; render(); };
  $('pfFoodSort').onclick = e => { if (e.target.dataset.s) { S.foodSort = e.target.dataset.s; scrollToFood = true; render(); } };
  $('pfPay').onclick = e => { if (!e.target.dataset.v) return; S.pay = e.target.dataset.v; if (S.pay === 'gold' && !S.food.gold) S.food = nearestSold(S.food.fp); scrollToFood = true; render(); };
  // Redraw whenever a box changes size, not only the window: the chart and the yard are drawn to theirs.
  let queued = false;
  new ResizeObserver(entries => {
    const r = entries[entries.length - 1].contentRect;
    chartSize = { w: Math.max(100, Math.round(r.width)), h: Math.max(60, Math.round(r.height)) };
    if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (!started) return; fit(); render(); });
  }).observe($('pfChart'));
  new ResizeObserver(() => fit()).observe(cv.parentElement);
  /*
   * Opened for the first time: read the pictures, work out the road, draw. Opened again: only
   * make sure the yard is running, since it stops itself while another page is shown.
   */
  let started = null;
  function start() {
    if (!started) {
      const loaded = img => new Promise(resolve => { img.onload = img.onerror = resolve; });
      const ready = Promise.all([loaded(petSheet), loaded(foodSheet)]);
      // The kept copy of the site carries its pictures inside it; the served one fetches them.
      const kept = typeof BUNDLE !== 'undefined' && BUNDLE && BUNDLE.petImages;
      petSheet.src = kept ? BUNDLE.petImages.pets : 'assets/pets/pets.png';
      foodSheet.src = kept ? BUNDLE.petImages.foods : 'assets/pets/foods.png';
      const own = $('pagePets').style;                // what .pf-food is cut from (foodIcon)
      own.setProperty('--pf-foods', 'url("' + foodSheet.src + '")');
      foodSheet.addEventListener('load', () => { own.setProperty('--pf-cols', String(foodSheet.naturalWidth / F.cell)); own.setProperty('--pf-rows', String(foodSheet.naturalHeight / F.cell)); });
      const back = recall();
      build();
      if (!back) S.fp = fpForLevel(0, 42);          // the first time, on an uncommon pet at 42, mid-road
      // The first time too, the pet of the character every tool opens with; after that, whoever was left open.
      const active = !back && people && people.active();
      hero = null;
      if (active && active.pet) S.who = active.id;
      if (S.who) openPet(people && people.get(S.who) && people.get(S.who).pet ? S.who : null);
      addEventListener('pagehide', () => { if (owing) giveNow(); if (keeping) keepNow(); });
      if (S.locked) S.open.add(S.fam);              // the pet picked last time is there to be seen
      showTab(); markMode();
      if (people) buildPicker();
      buildRarityFilter(); renderPets(); buildAbilities(); fit(); render();
      started = ready.then(() => {
        layGrass(); render(); renderPets();
        // The list moves, and only the list: on a phone the page would have jumped past its own header.
        const list = $('pfPetList'), on = list.querySelector('.pf-tile.is-on') || list.querySelector('.fam.cur');
        if (on && on.offsetTop - list.offsetTop + on.offsetHeight > list.clientHeight) list.scrollTop = on.offsetTop - list.offsetTop - 60;
        return true;
      });
    }
    // Asked for from the Characters page: that character's pet, whatever was open.
    const asked = people && Roster.takeWanted('pets');
    if (asked && people.get(asked)) { S.tab = 'calc'; showTab(); openPet(asked); redraw(); }
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
    fit();
    return started;
  }
  return { start };
})();
