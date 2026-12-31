/*
 * Skins, "The Fitting Room". The viewer draws in a shadow root: this same stylesheet is
 * loaded in it too (its :host rules are the viewer's, the others the page's).
 */
(function () {
  'use strict';
  // The ground each proposal stands on is its own: the page keeps its choice under another name here.
  const NAME = 'look-skins-c:', own = k => /^skinViewer(WorldMode|StudioTheme)$/.test(k), first = { skinViewerWorldMode: 'beach', skinViewerStudioTheme: 'dark' };
  const get = Storage.prototype.getItem, set = Storage.prototype.setItem;
  Storage.prototype.getItem = function (k) { return own(k) ? get.call(this, NAME + k) || first[k] : get.call(this, k); };
  Storage.prototype.setItem = function (k, v) { return set.call(this, own(k) ? NAME + k : k, v); };

  Look.ready('#skinViewerRoot').then(host => {
    const wait = setInterval(() => {
      const root = host.shadowRoot;
      if (!root || !root.getElementById('dyeList')) return;
      clearInterval(wait);
      root.append(Look.el('<link rel="stylesheet" href="looks/skins-c.css">'));
      build(root);
    }, 30);
  });

  function build(root) {
    const $ = id => root.getElementById(id);
    /* The place fills the window. */
    const body = $('stageBody'), ground = Look.el('<div class="ground"></div>');
    body.replaceWith(ground); ground.append(body);
    // The controls that lay on the ground stand with the others, at its left.
    const kit = Look.el('<div class="kit px"></div>');
    kit.append(root.querySelector('.stage-tools'), $('sandboxBar'));
    ground.after(kit);
    // What is worn and where it comes from is one plate, hung at the top.
    const worn = $('selectedIndex'), sign = Look.el('<div class="sign"></div>');
    worn.before(sign); sign.append(worn, root.querySelector('.skin-ways'));

    /* The dyes are a drawer: its handle folds it against the edge of the window. */
    const drawer = root.querySelector('.dyes'), handle = Look.el('<button type="button" class="drawer-handle" aria-expanded="true">Dyes</button>');
    drawer.prepend(handle);
    handle.onclick = () => handle.setAttribute('aria-expanded', String(!drawer.classList.toggle('is-shut')));
    // Another class or family is another list: it starts from its first row.
    const top = () => { for (const wait of [0, 120, 400]) setTimeout(() => { $('skins').scrollTop = 0; }, wait); };
    $('classes').addEventListener('click', top); $('families').addEventListener('click', top); $('search').addEventListener('input', top);
    // The wheel moves along the line of families, where it is one line.
    $('families').addEventListener('wheel', e => { const line = $('families'); if (e.deltaY && line.scrollWidth > line.clientWidth + 2) { e.preventDefault(); line.scrollLeft += e.deltaY; } }, { passive: false });
    turner($('families'), 'fams-box', 'Families'); turner($('skinWays'), 'ways-box', 'Sources'); turner($('comboShelf'), '', 'Combos');

    /* The dye pointed at, or the one worn, is named under the drawer. */
    const said = Look.el('<div class="pane-said"><p aria-live="polite"></p></div>'), sayLine = said.firstChild, list = $('dyeList');
    list.after(said);
    const say = card => {
      const one = card || list.querySelector('.dye.card.chosen');
      // The dye worn may be on another page.
      const put = one ? null : root.querySelector('.chosen-card[data-kind="' + (root.querySelector('.dye-target-tab.active')?.dataset.target || 'clothing') + '"]:not(.is-empty) .chosen-name');
      sayLine.textContent = one ? one.title : put ? put.textContent : 'No dye worn';
      said.classList.toggle('is-worn', Boolean(put || (one && one.classList.contains('chosen'))));
    };
    list.addEventListener('pointerover', e => say(e.target.closest('.dye.card')));
    list.addEventListener('focusin', e => say(e.target.closest('.dye.card')));
    list.addEventListener('pointerleave', () => say());

    /* A cloth fills its pane: its own pattern, repeated, cut out of the picture that is already drawn of it. */
    const cloths = new Map();
    function pane(node, id) {
      const plain = node.querySelector('.color-preview-swatch');
      if (plain) { node.style.background = plain.style.background; node.dataset.pane = 'plain'; return; }
      const wear = c => { node.style.backgroundImage = 'url(' + c.url + ')'; node.style.backgroundSize = c.w + 'px ' + c.h + 'px'; node.dataset.pane = 'cloth'; };
      const was = cloths.get(id), from = node.querySelector('canvas.dye-effect');
      if (was) return wear(was);
      if (!from) return;
      const { width: W, height: H } = from, px = from.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) { if (node.isConnected) setTimeout(() => pane(node, id), 250); return; }        // its sheet has not arrived
      const cut = document.createElement('canvas'); cut.width = x1 - x0 + 1; cut.height = y1 - y0 + 1;
      cut.getContext('2d').drawImage(from, -x0, -y0);
      const c = { url: cut.toDataURL(), w: cut.width, h: cut.height };
      cloths.set(id, c); wear(c);
    }
    /* The two dyes worn are swatches of the same kind, only large. */
    const swatches = () => { for (const art of worn.querySelectorAll('.chosen-card:not([data-kind="skin"], .is-empty) .chosen-art:not([data-pane])')) pane(art, 'worn:' + art.nextElementSibling.title); };
    new MutationObserver(swatches).observe(worn, { childList: true }); swatches();
    let asked = false;
    const glaze = () => {
      asked = false;
      for (const card of list.querySelectorAll('.dye.card:not([data-pane])')) {
        pane(card, card.dataset.dyeId);
      }
      if (!list.matches(':hover')) say();
    };
    new MutationObserver(() => { if (!asked) { asked = true; requestAnimationFrame(glaze); } }).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    glaze();

    // Long lists are turned, not scrolled.
    const pager = Look.el('<div class="pager"></div>'); $('search').after(pager);
    Look.pages($('skins'), { bar: pager, row: '.skin.card' }); Look.pages(list, { bar: said, row: '.dye.card' });
    openAt($('skins'));
    /* The part of the place no plate covers: its middle is where the skin stands. The top plate is counted at its usual height, so a long name does not move it. */
    const shelf = root.querySelector('.catalogue'), free = () => {
      const w = ground.clientWidth, h = ground.clientHeight;
      if (innerWidth < 1041) return { w, h, x: w / 2, y: h / 2 };
      const left = kit.offsetLeft + kit.offsetWidth, right = w - drawer.offsetWidth, top = sign.offsetTop + 108, foot = shelf.offsetTop;
      return { w, h, x: Math.round((left + right) / 2), y: Math.round((top + foot) / 2) };
    };
    camera(root, $, ground, free, () => innerWidth < 1041 ? 10 : 12);
  }

  /* The list opens on the skin that is worn. The viewer had put it there by the measures of its own cards: it is put back by these ones. */
  function openAt(wall) {
    let at = null, left = 120, still = 0, high = 0;
    const seen = () => { const worn = wall.querySelector('.skin.card.chosen'); if (worn) at = Number(worn.dataset.at); return at !== null; };
    const watch = new MutationObserver(seen); watch.observe(wall, { childList: true }); seen();
    const wait = setInterval(() => {
      const card = wall.querySelector('.skin.card');
      if (!--left || wall.matches(':hover')) { watch.disconnect(); return clearInterval(wait); }
      if (!card) return;
      const now = card.offsetHeight * 1e4 + wall.clientWidth; still = now === high ? still + 1 : 0; high = now;
      if (still < 4) return;
      clearInterval(wait);
      const s = getComputedStyle(wall), row = card.offsetHeight + (parseFloat(s.rowGap) || 0), across = s.gridTemplateColumns.split(' ').length;
      const go = () => { watch.disconnect(); const rows = wall.classList.contains('is-paged') ? Math.max(1, Math.round(wall.clientHeight / row)) : 1; wall.scrollTop = Math.floor(at / across / rows) * rows * row; };
      // Only the cards near the view exist: when the worn one is not among them, the list is run through until it is.
      let was = -1; const look = () => { if (seen()) return go(); if (wall.scrollTop === was) return watch.disconnect(); was = wall.scrollTop; wall.scrollTop += Math.max(row * 6, wall.clientHeight); requestAnimationFrame(look); };
      if (at === null) wall.scrollTop = 0;
      look();
    }, 60);
  }

  /* A line longer than its room is turned by a button at each end; they are there only then. */
  function turner(line, name, what) {
    const turn = Look.el('<span class="turn" hidden><button type="button" aria-label="' + what + ' before">‹</button><button type="button" aria-label="' + what + ' after">›</button></span>'), [back, on] = turn.children;
    // The viewer hides the saved combos by their shelf's parent: that line stays where it is.
    if (name) { const box = Look.el('<div class="turner ' + name + '"></div>'); line.before(box); box.append(line, turn); } else line.after(turn);
    const ends = () => { turn.hidden = line.scrollWidth <= line.clientWidth + 2; back.disabled = line.scrollLeft < 2; on.disabled = line.scrollLeft > line.scrollWidth - line.clientWidth - 2; };
    back.onclick = () => line.scrollBy({ left: -line.clientWidth * .8 }); on.onclick = () => line.scrollBy({ left: line.clientWidth * .8 });
    line.addEventListener('scroll', ends, { passive: true });
    new MutationObserver(ends).observe(line, { childList: true, subtree: true }); new ResizeObserver(ends).observe(line);
  }

  /*
   * The camera: the skin's own middle is on one point of the stage, whatever the ground,
   * the distance, and wherever it walks.
   *
   * The viewer keeps the feet in the middle of its canvases, and lets the skin go from there
   * near the edge of its ground. So its canvases stand on one sheet (#stageBody) that is slid
   * under the point each time a skin is drawn, in that same frame: where it was drawn is read
   * from what the viewer hands the graphics card (watchDrawing). Behind them a canvas of this
   * look carries on the ground as far as the stage goes: the same pictures of the realm round
   * the beach, and in the studio the whole grid, in the reader's colour.
   *
   * A distance is a whole number of screen pixels to one of the art's, the same for both
   * grounds. The viewer goes to twelve: past that its sheet is shown twice as large.
   *   point()  that point, in the stage's own pixels      first()  the distance to open at
   */
  function camera(root, $, scene, point, first) {
    const body = $('stageBody'), canvas = $('canvas'), under = $('worldBg'), said = $('zoomValue'), out = $('zoomOut'), into = $('zoomIn');
    const { max, min, round, floor, ceil, abs } = Math, hold = (v, a, b) => max(a, min(b, v)), CLOSE = 24, FAR = 4;
    const shown = Look.el('<span class="stage-zoom"></span>'), far = Look.el('<canvas class="far" aria-hidden="true"></canvas>'), pen = far.getContext('2d');
    said.style.display = 'none'; said.after(shown); scene.prepend(far);
    const stage = { w: 0, h: 0, x: 0, y: 0 }, seen = { mode: '', x: 0, y: 0, left: 0 }, form = { w: 99, h: 99, x: 0, mode: '', ask: true, dx: 0, dy: 0 };
    let zoom = 0, near = 1, busy = false, turned = 0, hooked = false, was = '', stale = 0;
    const at = () => parseFloat(said.textContent.replace(',', '.')) || 0;

    /* As large as the stage asks for, and no more than the ground there is at that distance (40 by 26 squares in the studio): the viewer would come closer by itself. */
    function sheet(n, twice) {
      const least = n < 6 ? 4 : n < 8 ? 6 : 8, even = v => 2 * ceil(v / 2);
      const w = max(200, even(min(40 * 8 * least / 1.02 - 2, 2 * max(stage.x, stage.w - stage.x) / twice + 4))), h = max(160, even(min(26 * 8 * least / 1.02 - 2, 2 * max(stage.y, stage.h - stage.y) / twice + 220)));
      if (under.width === w && under.height === h) return;
      body.style.width = w + 'px'; body.style.height = h + 'px';
      for (const one of [under, canvas, $('fxCanvas')]) { one.width = w; one.height = h; }
      for (const one of [under, $('fxCanvas')]) one.getContext('2d').imageSmoothingEnabled = false;
    }
    const tap = b => { b.disabled = false; b.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
    function settle(other) {
      if (busy || !at() || !stage.w) return;
      if (!hooked) { hooked = true; watchDrawing(); }
      const to = hold(zoom || first(), FAR, CLOSE), twice = to > 12 ? 2 : 1, n = round(to / twice); let left = 40;
      busy = true;
      sheet(n, twice);
      if (other === true) tap(out);                                       // each ground has a distance of its own in the viewer, which it says only once it is changed
      while (at() < n + (n < 12 ? 1 : 0) && left--) tap(into);        // from above, the last step down lands on the whole number
      while (at() > n && left--) tap(out);
      busy = false; watch.takeRecords();
      if (near !== twice || form.zoom !== to) { form.zoom = to; form.ask = true; }
      near = twice; shown.textContent = n * twice + '×';
      into.disabled = to >= CLOSE; out.disabled = to <= FAR;
    }
    const watch = new MutationObserver(() => settle()); watch.observe(said, { childList: true, characterData: true, subtree: true });
    const step = by => { const now = hold(zoom || first(), FAR, CLOSE); zoom = hold(now + by * (now > 12 || (now === 12 && by > 0) ? 2 : 1), FAR, CLOSE); settle(); };

    new MutationObserver(() => { form.w = form.h = 99; form.ask = true; }).observe($('selectedIndex'), { childList: true });

    /* Where the viewer has just drawn the skin and its ground, in its canvases' pixels. */
    function watchDrawing() {
      const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false }), ground = under.getContext('2d');
      const { bufferData, uniform4fv, drawArrays } = gl, { rect, drawImage, strokeRect } = ground;
      let quad = null, frame = null;
      gl.bufferData = function (kind, data, use) { if (data && data.length === 16) { quad = data; frame = null; } return bufferData.call(gl, kind, data, use); };
      gl.uniform4fv = function (where, v) { if (!frame) frame = v; return uniform4fv.call(gl, where, v); };
      gl.drawArrays = function (kind, from, count) { const done = drawArrays.call(gl, kind, from, count); if (quad && frame) place(quad, frame[2], frame[3]); return done; };
      ground.rect = function (x, y, w, h) { seen.mode = 'beach'; seen.x = x; seen.y = y; seen.w = w; return rect.call(ground, x, y, w, h); };
      ground.strokeRect = function (x, y, w, h) { seen.mode = 'studio'; seen.x = x - 1; seen.y = y - 1; seen.w = w + 2; return strokeRect.call(ground, x, y, w, h); };
      ground.drawImage = function (img, x, y, w, h) {
        const name = arguments.length === 5 && /z(\d+)\/(\d+)_(\d+)\.(\w+)/.exec(img.src || '');
        if (name) { const span = 128 << name[1], size = seen.w / 52; seen.left = round(name[2] * span - (x - seen.x) / size); seen.top = round(name[3] * span - (y - seen.y) / size); seen.kind = name[4]; }
        return drawImage.apply(ground, arguments);
      };
    }
    function place(q, wide, tall) {
      const W = canvas.width, H = canvas.height, all = (q[4] - q[0]) / 2 * W;
      let size = all / (wide + 4 / 15); if (size < 7.5) size = (all - 2) / wide;                 // the black line round it is part of what is drawn
      const line = max(size * 2 / 15, 1), feet = (1 - q[1]) / 2 * H - line, drawn = ((q[0] + q[4]) / 2 + 1) / 2 * W;
      // A picture may be larger than the body (a weapon held out, a creature it turns into): the body is the smallest one seen of this skin.
      // Held out, the weapon moves the picture to one side; of the two places the body can then be, it is the one next to where it was.
      form.w = min(form.w, wide); form.h = min(form.h, tall);
      const bodily = drawn - (q[2] === 1 ? -1 : 1) * (wide - form.w) * size / 2, on = v => (v - seen.x) / size, from = v => abs(on(v) - form.x);
      const x = form.mode === seen.mode && from(bodily) < from(drawn) ? bodily : drawn;
      form.x = on(x); form.mode = seen.mode;
      const waist = feet - form.h * size / 2;
      if (form.ask && wide === form.w && tall === form.h) middle(q, x, waist, size);
      const dx = round(stage.x / near - x - form.dx * size) * near, dy = round(stage.y / near - waist - form.dy * size) * near;
      const now = 'translate(' + dx + 'px,' + dy + 'px) scale(' + near + ')';
      if (body.lookAt !== now) { body.lookAt = now; body.style.transform = now; }
      beyond(dx, dy, size);
    }

    /*
     * Few skins fill their picture: what is held on the point is the middle of what is seen, by how far it is from
     * the middle of the picture, in the art's pixels. It is taken at a skin's first picture and at each change of
     * distance, never in between: a skin that turns round must not make the ground jump.
     */
    function middle(q, x, y, size) {
      const gl = canvas.getContext('webgl'), W = canvas.width, H = canvas.height, l = max(0, floor((q[0] + 1) / 2 * W)), b = max(0, floor((q[1] + 1) / 2 * H)), w = min(W - l, ceil((q[4] - q[0]) / 2 * W) + 1), h = min(H - b, ceil((q[9] - q[1]) / 2 * H) + 1);
      if (w < 1 || h < 1) return;
      const px = new Uint8Array(w * h * 4); gl.readPixels(l, b, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let x0 = w, x1 = -1, y0 = h, y1 = -1;
      for (let i = 3, n = 0; i < px.length; i += 4, n++) if (px[i] > 40) { const c = n % w, r = (n - c) / w; if (c < x0) x0 = c; if (c > x1) x1 = c; if (r < y0) y0 = r; if (r > y1) y1 = r; }
      if (x1 < 0) return;                                                                      // its picture has not arrived
      form.dx = round((l + (x0 + x1 + 1) / 2 - x) / size * 2) / 2; form.dy = round((H - b - (y0 + y1 + 1) / 2 - y) / size * 2) / 2; form.ask = false;
    }

    /* The ground past the viewer's own. */
    const pictures = new Map(); let there = null;
    const piece = name => {
      let img = pictures.get(name);
      if (!img) { img = new Image(); img.onload = () => { stale++; }; img.src = 'assets/atlas/z0/' + name + '.' + (seen.kind || 'webp'); pictures.set(name, img); }
      return img.naturalWidth ? img : null;
    };
    function beyond(dx, dy, size) {
      const light = root.querySelector('[data-studio-theme="light"].selected') ? 1 : 0, beach = seen.mode === 'beach';
      const w = ceil(stage.w / near), h = ceil(stage.h / near), ox = dx / near, oy = dy / near;
      const full = beach && ox <= 0 && oy <= 0 && ox + canvas.width >= w && oy + canvas.height >= h;
      const now = full ? 'full' : [seen.mode, light, ox, oy, size.toFixed(2), seen.x.toFixed(1), seen.y.toFixed(1), seen.left, seen.top, w, h, near, stale].join();
      if (now === was) return; was = now;
      if (full) return;
      if (far.width !== w || far.height !== h) { far.width = w; far.height = h; }
      far.style.width = w * near + 'px'; far.style.height = h * near + 'px';
      pen.imageSmoothingEnabled = false;
      const tile = size * 8;
      if (beach) {
        pen.fillStyle = Look.tone('--g20'); pen.fillRect(0, 0, w, h);
        if (!there) { there = new Set(); fetch('assets/atlas/atlas.json').then(r => r.json()).then(a => { there = new Set(a.levels[0].chunks); stale++; }).catch(() => {}); }
        const x0 = seen.left - (ox + seen.x) / tile, y0 = seen.top - (oy + seen.y) / tile, side = 128 * tile;
        for (let r = floor(y0 / 128); r <= (y0 + h / tile) / 128; r++) for (let c = floor(x0 / 128); c <= (x0 + w / tile) / 128; c++) {
          const name = c + '_' + r, img = there.has(name) && piece(name);
          if (img) pen.drawImage(img, floor(seen.x + (c * 128 - seen.left) * tile) + ox, floor(seen.y + (r * 128 - seen.top) * tile) + oy, ceil(side) + 1, ceil(side) + 1);
        }
        return;
      }
      /* The studio: a floor in squares, a stronger line every fourth, the same one the skin walks on. */
      pen.fillStyle = light ? Look.tone('--g210') : Look.tone('--g46'); pen.fillRect(0, 0, w, h);
      const x0 = ox + seen.x, y0 = oy + seen.y;
      for (const strong of [0, 1]) {
        pen.fillStyle = light ? Look.tone('--g110', strong ? .4 : .18) : Look.tone('--g160', strong ? .3 : .12);
        for (let i = ceil(-x0 / tile); x0 + i * tile < w; i++) if (((i % 4 + 4) % 4 === 0) === Boolean(strong)) pen.fillRect(round(x0 + i * tile), 0, 1, h);
        for (let i = ceil(-y0 / tile); y0 + i * tile < h; i++) if (((i % 4 + 5) % 4 === 0) === Boolean(strong)) pen.fillRect(0, round(y0 + i * tile), w, 1);
      }
    }
    document.documentElement.addEventListener('look-colour', () => { stale++; });

    root.querySelector('.stage-camera').addEventListener('click', e => {
      const b = e.target.closest('button'); if (busy || !b) return;
      if (b.id === 'resetWorld') { zoom = 0; return; }                                  // the viewer puts the rest back
      e.stopPropagation(); step(b === into ? 1 : -1);
    }, true);
    scene.addEventListener('wheel', e => {
      e.preventDefault(); e.stopImmediatePropagation();
      turned += e.deltaY; if (abs(turned) < 50) return;
      step(turned < 0 ? 1 : -1); turned = 0;
    }, { capture: true, passive: false });
    const measure = () => { const to = point(); if (to.w < 2 || to.h < 2) return; Object.assign(stage, to); settle(); };
    new ResizeObserver(measure).observe(scene); measure();

    /* The keys answer as soon as the ground is chosen, and again once the speed is set: a field that has the keyboard keeps it from the legs. */
    root.querySelector('.world-mode').addEventListener('click', e => { if (!e.target.closest('button')) return; settle(true); canvas.focus({ preventScroll: true }); });
    $('attackSpeed').addEventListener('change', () => canvas.focus({ preventScroll: true }));
    /* What the keys do, one to a thing, by the letters of the keyboard that is there. */
    const help = root.querySelector('.sandbox-help');
    scene.append(help);                                                                 // beside the sheet, not on it: it does not move with it
    help.replaceChildren(...[...help.querySelectorAll('b')].map(b => { const one = document.createElement('span'); one.append(b.cloneNode(true), ' ' + (b.nextSibling ? b.nextSibling.textContent : '').replace('·', '').trim()); return one; }));
    if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(keys => {
      const letters = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(k => keys.get(k) || '').join('').toUpperCase(); if (letters.length === 4) help.querySelector('b').textContent = letters;
    }).catch(() => {});
    settle();
  }
})();
