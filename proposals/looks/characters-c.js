/*
 * "The Campfire": the characters stand round a fire at night. The ground
 * and the flame are characters-ground.png and characters-fire.png, made of the
 * game's own tiles, props and campfire.
 *
 * Who stands there are the page's own list tiles, given a place: the page's
 * handlers and its care of the keyboard answer as they do on its list. The one
 * chosen is the large one, and pressing it leaves it chosen. Its skin is a
 * button by its name, last of the tools under its sheet.
 */
(function () {
  'use strict';

  /*
   * The page asks a click for the nearest [data-look], its own mark of a link to
   * the Skin Viewer; the document wears one too while a look is tried, so every
   * press in a sheet or in the form went there. The document's is not an answer.
   */
  function ownLooksOnly(event) {
    const at = event.target;
    if (!at || !at.closest) return;
    at.closest = function (selector) { const found = Element.prototype.closest.call(this, selector); return found === document.documentElement ? null : found; };
  }

  /* ---------------- places round the fire, in screen pixels: x of the middle, y of the feet ---------------- */

  const ART = [[96, 148], [72, 116], [48, 92]];   // a sprite's side, and the least room its name is given

  /*
   * Beside a sheet: an arc behind the fire for a few; for more, a row behind and rows on both sides of the fire
   * and of the one chosen. tall(side, room) is the most lines of a name take under a picture of that side.
   */
  function round(n, W, H, fire, tall) {
    if (n <= 5 && W >= 640 && tall(96, 170) < 60) {
      const turns = [[], [90], [135, 45], [165, 90, 15], [180, 122, 58, 0], [186, 138, 90, 42, -6]][n];
      return { side: 96, room: 170, spots: turns.map(a => [W / 2 + Math.cos(a * Math.PI / 180) * Math.min(W * .36, 420), fire - Math.sin(a * Math.PI / 180) * H * .235 + 24]) };
    }
    for (const [side, room] of ART) {
      const last = side === 48, high = side + tall(side, room) + 28, rows = [];
      for (let y = Math.max(side + 62, H * .245); y < H * .84; y += Math.max(high, last ? 0 : H * .27)) {
        const byFire = y > fire - 130 && y - side < fire + 40, byHero = y + 40 > H * .92 - 230;
        rows.push({ y, gap: byHero ? 330 : byFire ? 190 : 0 });
      }
      for (const row of rows) row.most = row.gap ? 2 * Math.floor((W - row.gap) / 2 / room) : Math.floor(W / room);
      const most = rows.reduce((sum, row) => sum + row.most, 0);
      if (!last && most < n) continue;
      if (most < n) return { most };
      /* Pairs go to the sides first, so the row behind is never the only one, nor packed while they are empty. */
      const easy = Math.min(rows[0].most, 5), count = rows.map(() => 0);
      let left = n;
      for (let i = 1; i < rows.length && left > easy; i++) { count[i] = Math.min(rows[i].most, 2 * Math.ceil((left - easy) / 2)); left -= count[i]; }
      count[0] = Math.min(left, rows[0].most); left -= count[0];
      for (let i = 1; i < rows.length && left > 0; i++) { const more = Math.min(left, rows[i].most - count[i]); count[i] += more; left -= more; }
      const spots = [];
      rows.forEach((row, r) => {
        const k = count[r];
        if (!row.gap) { const step = Math.min(W / k, 190); for (let i = 0; i < k; i++) { const off = i - (k - 1) / 2; spots.push([W / 2 + off * step, row.y + Math.abs(off) * 7]); } return; }
        const wing = (W - row.gap) / 2;
        [Math.ceil(k / 2), Math.floor(k / 2)].forEach((m, right) => {
          const step = Math.min(wing / Math.max(m, 1), 190);
          for (let i = 0; i < m; i++) spots.push([right ? W - wing + step * (i + .5) : wing - step * (m - i - .5), row.y + (right ? m - 1 - i : i) * 10]);
        });
      });
      return { side, room, spots };
    }
  }

  let drawn = null;
  function dress(root) {
    const layout = root.querySelector('.roster-layout'), wide = root.clientWidth;
    if (!layout || !wide) return;
    if (innerWidth <= 1040 && root.querySelector('.roster-sheet .look-pages')) { drawn = null; CharactersPage.render(); return; }   // the window was made narrow: the lists are scrolled again
    /* A list's page turned is not a page drawn anew. */
    const now = [layout, wide, innerWidth, innerHeight, [...layout.querySelectorAll('.roster-tile-name')].map(name => name.textContent).join('\n')];
    if (drawn && now.every((one, i) => one === drawn[i])) return;
    drawn = now;
    const old = root.querySelector('.c-fire'); if (old) old.remove();
    const sheet = layout.querySelector('.roster-sheet'), rail = layout.querySelector('.roster-rail');
    const picking = Boolean(sheet && sheet.classList.contains('class-select')), editing = Boolean(sheet && sheet.classList.contains('is-editing'));
    root.classList.toggle('c-picking', picking);
    const stacked = innerWidth <= 1040, set = (name, px) => root.style.setProperty(name, Math.round(px) + 'px');
    words(root, sheet, editing);
    fit(root, picking || stacked ? null : sheet, editing);
    const W = stacked || picking || !sheet ? wide : sheet.offsetLeft, H = stacked ? 0 : root.clientHeight;

    if (picking) { set('--fx', W / 2); set('--mid', Math.max(root.clientHeight, 640) * .47); classes(layout, stacked); }
    else if (rail) stand(rail, W, H, stacked, editing, set);
    layout.insertAdjacentHTML('beforebegin', '<span class="c-fire" aria-hidden="true"></span>');
  }

  /* ---------------- who stands there ---------------- */

  let turn = 0;
  const folk = Look.el('<div class="look-pages c-folk" role="group" aria-label="More characters"><button type="button" aria-label="Previous characters">‹</button><span></span><button type="button" aria-label="Next characters">›</button></div>');
  function stand(rail, W, H, stacked, editing, set) {
    const store = Roster.store(), tiles = [...rail.querySelectorAll('.roster-tile')], fresh = rail.querySelector('.roster-new');
    const chosen = tiles.find(tile => tile.classList.contains('is-shown')), all = tiles.filter(tile => tile !== chosen);
    let others = all.concat(fresh);
    /* Room for `most` of them, the place of a new one always among these. */
    const byTurns = most => {
      const per = Math.max(1, most - 1), last = Math.ceil(all.length / per) - 1; turn = Math.max(0, Math.min(turn, last));
      others = all.slice(turn * per, (turn + 1) * per).concat(fresh);
      folk.children[1].textContent = turn + 1 + ' / ' + (last + 1); folk.children[0].disabled = !turn; folk.children[2].disabled = turn === last;
      rail.append(folk);
    };
    for (const tile of all) tile.style.display = '';
    const held = folk.isConnected && folk.contains(document.activeElement) ? document.activeElement : null;
    folk.remove();
    const draw = (tile, side) => {
      const one = tile.dataset.show && store.get(tile.dataset.show), stage = tile.querySelector('.roster-tile-stage');
      if (!one) return;
      stage.innerHTML = (one.art.hero ? Roster.picture(one.art.hero, side) : '<span class="c-nobody"></span>')
        + (one.art.pet ? Roster.picture(one.art.pet, tile === chosen ? Math.round(side * .45 / 16) * 16 : side / 2) : '');
      tile.style.setProperty('--side', side + 'px');
    };
    const place = (tile, x, y, room, side) => {
      tile.style.width = room + 'px';
      tile.style.left = Math.round(x) + 'px';
      tile.style.top = Math.round(y - side - 6) + 'px';
      tile.style.zIndex = String(Math.max(1, Math.round(y)));
    };
    if (!fresh.dataset.c) { fresh.dataset.c = '1'; fresh.innerHTML = '<span class="c-plus" aria-hidden="true"></span><b>New character</b>'; }

    if (stacked || W < 600) {
      /* Little room across: they stand in rows, then the one chosen, in front of the fire or beside it. */
      const side = W < 600 ? 48 : 72, most = Math.max(1, Math.floor((W - 12) / (side === 48 ? 90 : 124)));
      let y = stacked ? 58 : 64;
      rail.dataset.size = String(side);
      const span = beside => Math.min(W - (beside ? 150 : 20), 320), hero = big => { if (!chosen) return big + 20; draw(chosen, big); chosen.style.width = span(big === 120) + 'px'; return chosen.offsetHeight; };
      if (!stacked) {                                     // as many rows as leave the one chosen its place
        const room = Math.min(Math.floor((W - 12) / most), 170), high = Math.max(...others.map(tile => { tile.style.width = room + 'px'; draw(tile, side); return tile.offsetHeight; })) + 8;
        const rows = Math.max(1, Math.floor((H - y - hero(120)) / high)); if (others.length > rows * most) byTurns(rows * most);
      }
      const across = Math.ceil(others.length / Math.ceil(others.length / most)), room = Math.min(Math.floor((W - 12) / across), 170);
      for (let at = 0; at < others.length; at += across) {
        const row = others.slice(at, at + across);
        row.forEach((tile, i) => { draw(tile, side); place(tile, W / 2 + (i - (row.length - 1) / 2) * room, y + side, room, side); });
        y += Math.max(...row.map(tile => tile.offsetHeight)) + 8;
      }
      const beside = stacked || y + 110 + hero(192) > H, big = beside ? 120 : 192;
      hero(big);
      if (beside) {
        const hero = chosen ? Math.min(W - 150, 320) : 0, left = (W - 140 - hero) / 2;
        set('--fx', left + 70); set('--mid', y + big - 16);
        if (chosen) { place(chosen, left + 140 + hero / 2, y + big, hero, big); y += chosen.offsetHeight + 14; }
        set('--scene', y);
      } else {
        const feet = Math.max(y + 300, H - 24 - (chosen ? chosen.offsetHeight - big - 6 : 0));
        set('--fx', W / 2); set('--mid', Math.max(y + 110, (y + feet - big) / 2 + 40));
        if (chosen) place(chosen, W / 2, feet, Math.min(W - 20, 320), big);
      }
      for (const tile of others) tile.classList.toggle('c-right', false);
      away();
      return;
    }

    const tall = (side, room) => {
      rail.dataset.size = String(side);
      return Math.max(...others.map(tile => { tile.style.width = room + 'px'; return tile.lastElementChild.offsetHeight; }));
    };
    const fire = H * .47;
    let laid = round(others.length, W, H, fire, tall);
    if (laid.most) { byTurns(laid.most); laid = round(others.length, W, H, fire, tall); }
    const { side, room, spots } = laid;
    rail.dataset.size = String(side);
    set('--fx', W / 2); set('--mid', fire);
    others.forEach((tile, i) => {
      const [x, y] = spots[i];
      draw(tile, side); place(tile, x, y, room, side);
      tile.classList.toggle('c-right', x > W / 2 + 20);
    });
    if (chosen) { draw(chosen, 216); chosen.style.width = '320px'; place(chosen, W / 2, H - 26 - (chosen.offsetHeight - 222), 320, 216); }
    away();
    /* Those of another turn are not there; the arrow pressed keeps the keyboard. */
    function away() { for (const tile of all) if (!others.includes(tile)) tile.style.display = 'none'; if (held && folk.isConnected) (held.disabled ? folk.querySelector('button:not(:disabled)') : held).focus(); }
  }

  /* The nineteen stand round the same fire: seven behind, three on each side, six in front. */
  function classes(layout, stacked) {
    const tiles = [...layout.querySelectorAll('.class-tile')], rows = [[7, 24], [6, 52], [6, 81]];
    let at = 0;
    for (const [n, y] of rows) for (let i = 0; i < n; i++, at++) {
      const tile = tiles[at]; if (!tile) return;
      const x = n === 7 ? 50 + (i - 3) * 13.2 : y === 52 ? (i < 3 ? 8.5 + i * 12.6 : 66.3 + (i - 3) * 12.6) : 50 + (i - 2.5) * 13.2;
      const drop = n === 7 ? Math.abs(i - 3) * 1.1 : y === 81 ? -Math.abs(i - 2.5) * 1.5 : 0;
      tile.style.left = x + '%'; tile.style.top = y + drop + '%';
      tile.classList.toggle('c-right', !stacked && x > 52);
    }
  }

  /* ---------------- all of it in the window ---------------- */

  const STEPS = { class: 'Class', skin: 'Skin', pet: 'Pet', tools: 'Build and tools' };
  let asked = 'class', form = '';                         // the part of the form to open on, and whose form is open

  /*
   * The sheet and the form are never longer than the window. The sheet closes up (c-low), then puts the build
   * and the pet side by side (c-full). The form shows its four parts at once where they fit (c-one), or one at a
   * time under their four names (c-tabs); its two long lists, skins and pets, are turned by whole rows.
   */
  function fit(root, sheet, editing) {
    const as = (...names) => { for (const one of ['c-low', 'c-full', 'c-one', 'c-tabs']) root.classList.toggle(one, names.includes(one)); };
    const over = box => box.scrollHeight > box.clientHeight + 1;
    if (!sheet || !editing) {
      form = ''; as();
      if (sheet && (root.clientHeight < 840 || over(sheet))) as('c-low');
      if (sheet && over(sheet)) as('c-low', 'c-full');
      return;
    }
    const fresh = form !== sheet.dataset.character, lists = [...sheet.querySelectorAll('.is-skins, .is-pets')];
    if (fresh) { form = sheet.dataset.character; root.dataset.tab = asked; }
    const name = sheet.querySelector('.roster-name'); name.classList.toggle('c-long', name.value.length > 24);
    if (!sheet.querySelector('.c-steps')) {
      const bar = Look.el('<div class="c-steps" role="group" aria-label="Parts of the form">' + Object.entries(STEPS).map(([key, name]) => '<button type="button" data-c-step="' + key + '">' + name + '</button>').join('') + '</div>');
      sheet.querySelector('.form-head').after(bar);
      bar.addEventListener('click', event => { const on = event.target.closest('button'); if (!on) return; root.dataset.tab = on.dataset.cStep; press(); for (const list of lists) leaf(root, list, true); });
      const pets = sheet.querySelector('.is-pets');       // the list and its arrows, one under the other
      if (pets) { const box = Look.el('<div class="c-looks"></div>'); pets.before(box); box.append(pets); }
    }
    const press = () => { for (const one of sheet.querySelectorAll('.c-steps button')) one.setAttribute('aria-pressed', String(one.dataset.cStep === root.dataset.tab)); };
    press();
    const roomy = root.clientWidth >= 1480 && root.clientHeight >= 880;
    as(roomy ? 'c-one' : 'c-tabs');
    for (const list of lists) leaf(root, list, fresh);
    if (roomy && (over(sheet) || [...sheet.querySelectorAll('.form-step')].some(over))) { as('c-tabs'); for (const list of lists) leaf(root, list, fresh); }
  }
  /* A list as tall as whole rows of it; find: on the page of the one chosen. */
  function leaf(root, list, find) {
    const kind = list.classList.contains('is-pets') ? 'pets' : 'skins', set = (name, v) => root.style.setProperty('--' + name + '-' + kind, v);
    const draw = list.lookPages || Look.pages(list), was = list.scrollTop;
    if (!list.clientHeight || !list.firstElementChild) return;      // its part is not the one open
    set('row', 'max-content'); const row = Math.max(...[...list.children].map(one => one.offsetHeight)); set('row', row + 'px');
    for (let i = 0; i < 2; i++) { set('rows', 'none'); draw(); set('rows', Math.max(1, Math.floor(list.clientHeight / row)) * row + 'px'); draw(); }   // twice: the arrows, once there, take their line
    const on = find && list.querySelector('.is-on'), high = list.clientHeight;
    list.scrollTop = on ? Math.floor((on.offsetTop + 1) / high) * high : Math.round(was / row) * row;
    draw();
  }

  /* ---------------- the sheet and the form ---------------- */

  function words(root, sheet, editing) {
    /* Facts said on one line stand apart, without the dots. */
    for (const said of root.querySelectorAll('.roster-effect:not([data-c])')) {
      said.dataset.c = '1';
      said.innerHTML = said.innerHTML.replace(/(?:\u00a0|&nbsp;)· /g, '<span class="c-gap"></span> ');
    }
    if (!sheet || editing) return;
    const title = sheet.querySelector('.sheet-name');
    if (title) title.classList.toggle('c-long', title.textContent.length > 15);
    const kick = sheet.querySelector('.sheet-kick'), one = Roster.store().get(sheet.dataset.character);
    if (kick && one && one.klass && one.skin && !kick.dataset.c) {
      kick.dataset.c = '1';
      kick.innerHTML = '<span></span><span class="c-gap"></span> <span class="c-skin"></span>';
      kick.firstChild.textContent = one.klass; kick.lastChild.textContent = one.skin;
    }
    /* The page's own button to the Skin Viewer was the portrait; it stands with the other tools and says where it goes. */
    const look = sheet.querySelector('button.sheet-stage[data-look]'), tools = sheet.querySelector('.sheet-tools');
    if (look && tools) {
      const art = look.querySelector('.site-nav-art'), skin = look.title.replace(/ in the Skin Viewer$/, ''), li = document.createElement('li');
      look.className = 'sheet-tool';
      look.removeAttribute('aria-label');
      look.innerHTML = (art ? art.outerHTML : '') + '<span class="sheet-tool-words"><b>Skin Viewer</b><small></small></span>';
      look.querySelector('small').textContent = skin;
      li.append(look); tools.append(li);
    }
    const pets = sheet.querySelector('.act-button[data-open="pets"]'), its = document.querySelector('#siteNav [data-nav="pets"] .site-nav-art');
    if (pets && its && !pets.querySelector('.site-nav-art')) pets.prepend(its.cloneNode());
    /* A pet whose look is not chosen: the mystery egg of its rarity (the game has none above legendary). */
    const none = one && one.pet && sheet.querySelector('.sheet-pet-pic .roster-look-empty');
    if (none) { const egg = Look.el('<span class="c-egg" aria-hidden="true"></span>'); egg.style.setProperty('--n', Math.min(3, Roster.RARITIES.indexOf(one.pet.rarity))); egg.style.filter = RealmOutline.filter(5); none.replaceWith(egg); }
  }

  /* The stepped frame of what is chosen or has the keyboard, four squares to a corner: drawn here, for the reader's colour. */
  function frames(root) {
    for (const [name, colour] of [['--frame', Look.tone('--c')], ['--frame-pale', '#fffaeb'], ['--frame-rim', Look.tone('--g110')], ['--frame-dark', Look.tone('--on-c')]]) {
      const box = Object.assign(document.createElement('canvas'), { width: 7, height: 7 }), g = box.getContext('2d'); g.fillStyle = colour;
      for (const [x, y, w, h] of [[2, 0, 3, 1], [2, 6, 3, 1], [0, 2, 1, 3], [6, 2, 1, 3], [1, 1, 1, 1], [5, 1, 1, 1], [1, 5, 1, 1], [5, 5, 1, 1]]) g.fillRect(x, y, w, h);
      root.style.setProperty(name, 'url(' + box.toDataURL() + ')');
    }
  }

  Look.keep('#charactersRoot', dress).then(run => {
    const root = document.querySelector('#charactersRoot'), again = () => { drawn = null; run(); };
    frames(root); document.documentElement.addEventListener('look-colour', () => frames(root));
    document.fonts.ready.then(again);
    const folks = way => { turn += way; again(); };
    folk.firstElementChild.onclick = () => folks(-1); folk.lastElementChild.onclick = () => folks(1);
    let still = 0;
    root.addEventListener('wheel', event => {
      if (!folk.isConnected || event.ctrlKey || event.target.closest('.roster-sheet') || event.timeStamp - still < 140 || !event.deltaY) return;
      still = event.timeStamp; folks(Math.sign(event.deltaY));
    }, { passive: true });
    root.addEventListener('click', ownLooksOnly, true);
    root.addEventListener('click', event => {             // which part of the form the press asks for; a class just chosen, its skins are next
      const edit = event.target.closest('[data-edit]'); if (edit) asked = edit.dataset.edit || 'class'; else if (event.target.closest('[data-new]')) asked = 'skin';
    }, true);
    /* Under one another, whoever is pressed has its sheet brought up if it is out of sight. */
    root.addEventListener('click', event => {
      if (innerWidth > 1040 || !event.target.closest('.roster-tile')) return;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const sheet = root.querySelector('.roster-sheet');
        if (sheet && sheet.getBoundingClientRect().top > innerHeight * .6) sheet.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }));
    });
    let was = '';
    new ResizeObserver(() => { const now = root.clientWidth + ' ' + innerWidth + ' ' + innerHeight; if (now !== was) { was = now; run(); } }).observe(root);
    addEventListener('resize', run);
  });
})();
