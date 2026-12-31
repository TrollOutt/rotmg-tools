/*
 * "The Cartographer": the realm under a brass instrument. A graduated ring stands
 * round the world and turns with it, the map's six tools are set on its lower rim,
 * the search is the maker's plate at the top, and a place opens as a leaf in lead.
 *
 * The ring belongs to the world: it is always at the world's edge, never on the map.
 * Where that edge has gone past the window, the graduations run along the window
 * instead, so coming closer the ring opens into the map's frame, and the plate and
 * the tools stop at its top and its foot. One shape does it all: the world's disc
 * cut by the window (outline()).
 *
 * The map is a frame of the page: this dresses the frame's own nodes, it adds none
 * that does something new. Per drawn frame it compares a few numbers, and only when
 * one has changed draws the ring again and slides the eight nodes that follow it
 * (transforms). It never asks the page for a measure there: those come from a
 * ResizeObserver.
 */
(function () {
  'use strict';
  const { min, max, round, sin, cos, sqrt, abs, hypot, PI } = Math;
  const hold = (v, a, b) => max(a, min(b, v)), soft = t => t * t * (3 - 2 * t);

  /* A list turned by pages: a row the foot of the page would cut is not shown there, it is on the next one, whole. */
  function trim(list, rows) {
    const at = list.getBoundingClientRect(); let cut = 0;
    if (list.classList.contains('is-paged')) for (const one of list.querySelectorAll(rows)) { const r = one.getBoundingClientRect(); if (r.height && r.height < at.height && r.top < at.bottom - 1 && r.bottom > at.bottom + 1) cut = Math.max(cut, at.bottom - r.top); }
    list.style.clipPath = cut && cut < at.height * .6 ? 'inset(0 0 ' + Math.ceil(cut) + 'px 0)' : '';
  }

  function dress(frame) {
    let w, d;
    try { w = frame.contentWindow; d = frame.contentDocument; } catch (e) { return; }
    if (!d || !d.getElementById('knobs') || d.documentElement.classList.contains('lk-atlas')) return;
    d.documentElement.classList.add('lk-atlas');
    const sheet = d.createElement('link'); sheet.rel = 'stylesheet'; sheet.href = new URL('looks/atlas-a.css', document.baseURI).href; d.head.append(sheet);
    const tell = d.createElement('script'); tell.textContent = 'window.lkMap = { view, want, TUNE, PLANET };'; d.head.append(tell);
    const map = w.lkMap, glass = d.getElementById('map'), hud = d.getElementById('hud'), panel = d.getElementById('panel');
    const small = w.matchMedia('(max-width: 620px)');
    Look.wear(d.documentElement);                     // the reader's colour, in this document too

    // The world stands a little smaller, so its ring fits in the window.
    const home = w.homeView;
    w.homeView = box => { const at = home(box); return Object.assign({}, at, { scale: max(.02, at.scale * (small.matches ? .9 : .92)) }); };

    const ring = d.createElement('canvas'); ring.id = 'lkRing'; ring.setAttribute('aria-hidden', 'true'); hud.before(ring);
    const pen = ring.getContext('2d');
    const find = d.getElementById('find'), zone = d.getElementById('zone'), watching = d.getElementById('watching'), tools = d.getElementById('knobs');
    const knobs = [...tools.querySelectorAll('button')];
    hud.append(tools, zone, watching);

    /* What the window measures, and the part of it that is still map: told by the browser when it changes, never asked while drawing. */
    const box = { w: 0, h: 0 }, room = { l: 0, r: 0 };
    const measure = () => {
      const w1 = glass.clientWidth, h1 = glass.clientHeight, at = hud.getBoundingClientRect();
      // The whole world was in view: it still is once the window has another size.
      const was = box.w > 1 && w1 > 1 && (w1 !== box.w || h1 !== box.h) && w.homeView(box), want = map.want;
      const whole = was && !d.body.classList.contains('bare') && abs(want.scale / was.scale - 1) < .01 && hypot(want.x - was.x, want.y - was.y) * want.scale < 4;
      box.w = w1; box.h = h1; room.l = at.left; room.r = at.right;
      if (whole) w.fit();
      lay();
    };

    /* In the reader's colour, and drawn again when it changes. */
    let DARK, GOLD, DULL, PALE, EDGE;
    const inks = () => { DARK = Look.tone('--g17', .9); GOLD = Look.tone('--c'); DULL = Look.tone('--c-deep'); PALE = Look.tone('--c-pale'); EDGE = Look.tone('--g12'); };
    inks(); document.documentElement.addEventListener('look-colour', () => { inks(); was = ''; lay(); });
    /* The disc of radius r cut by the rectangle q: filled, or its edge drawn. */
    function outline(cx, cy, r, q, how) {
      const far = hypot(max(cx - q.l, q.r - cx), max(cy - q.t, q.b - cy)), near = min(cx - q.l, q.r - cx, cy - q.t, q.b - cy);
      if (r > near) {
        pen.save();
        if (r < far) { pen.beginPath(); pen.arc(cx, cy, r, 0, PI * 2); pen.clip(); }
        pen.beginPath(); pen.rect(q.l, q.t, q.r - q.l, q.b - q.t); pen[how](); pen.restore();
        if (how === 'fill') return;
      }
      if (r < far) {
        pen.save();
        if (r > near) { pen.beginPath(); pen.rect(q.l, q.t, q.r - q.l, q.b - q.t); pen.clip(); }
        pen.beginPath(); pen.arc(cx, cy, r, 0, PI * 2); pen[how](); pen.restore();
      }
    }

    let was = '';
    const said = new Map();
    const move = (node, x, y) => { const to = 'translate(' + round(x) + 'px,' + round(y) + 'px)'; if (said.get(node) !== to) { said.set(node, to); node.style.transform = to; } };

    function lay() {
      const W = box.w, H = box.h; if (W < 2 || H < 2) return;
      const dpr = min(2, w.devicePixelRatio || 1), little = small.matches, turn = map.TUNE.turn || 0, open = little && panel.classList.contains('is-open');
      const thick = little ? 13 : 20, cx = W / 2, cy = H / 2, far = hypot(cx, cy) + 40;
      // Past the corners of the window the ring is out of sight, however much closer the map comes.
      const R = min(map.PLANET * map.view.scale + (little ? 6 : 9) + thick, far);
      const now = R.toFixed(2) + ' ' + W + ' ' + H + ' ' + room.l + ' ' + room.r + ' ' + turn.toFixed(2) + ' ' + dpr + open + watched();
      if (now === was) return;
      was = now;
      paint(W, H, dpr, thick, cx, cy, R, turn);

      /* The tools follow the lower rim until it leaves the window, then stand in a row on the foot of the frame; the plate, the same at the top. */
      const wide = room.r - room.l, mid = (room.l + room.r) / 2, rim = max(R - thick / 2, little ? 150 : 0), foot = little ? 48 : 64;
      const gone = soft(hold((R - (H / 2 - 48)) / 90, 0, 1));
      const gap = min(little ? 56 : 76 + 12 * hold((R - 220) / 120, 0, 1), (wide - (little ? 50 : 90)) / (knobs.length - 1)), half = gap * (knobs.length - 1) / 2 + (little ? 24 : 36);
      const row = hold(cx + (mid - cx) * gone, room.l + half + 8, max(room.l + half + 8, room.r - half - 8));
      const from = Math.asin(hold((row - cx) / rim, -.9, .9)), each = gap / rim;
      knobs.forEach((b, i) => { const at = from + (i - (knobs.length - 1) / 2) * each; move(b, cx + sin(at) * rim - room.l, min(cy + cos(at) * rim, H - foot)); });
      const px = hold(cx + (mid - cx) * gone, room.l + 180, max(room.l + 180, room.r - 180)), dx = hold(px - cx, -R, R);
      const py = little ? 16 : max(cy - sqrt(R * R - dx * dx) - 12, thick + 9);
      if (little) { move(find, 0, 0); move(zone, wide / 2, 74); move(watching, 0, 72); }
      else { move(find, px - room.l, py); move(zone, px - room.l, py + 56); move(watching, 0, sides ? 0 : py + 62); }
      hud.classList.toggle('lk-sheet', open); hud.classList.toggle('lk-sides', sides);
    }
    let sides = false;
    /* A fight followed stands one on each side of the map when there is the width for it. */
    const watched = () => { sides = !small.matches && room.r - room.l > 980; return sides ? 's' : ''; };

    function paint(W, H, dpr, thick, cx, cy, R, turn) {
      const pw = round(W * dpr), ph = round(H * dpr);
      if (ring.width !== pw || ring.height !== ph) { ring.width = pw; ring.height = ph; }
      pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, pw, ph); pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      const inset = n => ({ l: room.l + n, t: n, r: room.r - n, b: H - n }), r = R - thick, outer = inset(0), inner = inset(thick);
      if (inner.r - inner.l < 60) return;
      pen.fillStyle = DARK; outline(cx, cy, R, outer, 'fill');
      pen.globalCompositeOperation = 'destination-out'; pen.fillStyle = '#000'; outline(cx, cy, r, inner, 'fill'); pen.globalCompositeOperation = 'source-over';
      pen.strokeStyle = GOLD; pen.lineWidth = 1.5; outline(cx, cy, R, inset(1.5), 'stroke'); pen.lineWidth = 1; outline(cx, cy, r, inset(thick - .5), 'stroke');

      /* The graduations: each bearing met where it crosses the inner edge, whether that is the ring's or the frame's. */
      const x0 = hold(cx, inner.l + 40, max(inner.l + 40, inner.r - 40)), at = { x: 0, y: 0, nx: 0, ny: 0 };
      const meet = deg => {
        const t = (deg + turn) * PI / 180, sx = sin(t), sy = -cos(t);
        const ex = sx > 0 ? (inner.r - x0) / sx : sx < 0 ? (inner.l - x0) / sx : 1e9, ey = sy > 0 ? (inner.b - cy) / sy : sy < 0 ? (inner.t - cy) / sy : 1e9, edge = min(ex, ey);
        const flat = edge < r, on = flat ? edge : r;
        at.x = (flat ? x0 : cx) + sx * on; at.y = cy + sy * on;
        at.nx = !flat ? sx : ex < ey ? Math.sign(sx) : 0; at.ny = !flat ? sy : ex < ey ? 0 : Math.sign(sy);
        return at;
      };
      const step = min(W, H) < 560 ? 5 : R > 300 ? 2 : 3;
      const marks = (every, skip, from, to, ink, line) => {
        pen.beginPath();
        for (let a = 0; a < 360; a += every) if (!skip || a % skip) { meet(a); pen.moveTo(at.x + at.nx * from, at.y + at.ny * from); pen.lineTo(at.x + at.nx * to, at.y + at.ny * to); }
        pen.strokeStyle = ink; pen.lineWidth = line; pen.stroke();
      };
      marks(step, 10, 1, thick * .32, DULL, 1); marks(10, 30, 1, thick * .56, GOLD, 1); marks(30, 90, 1, thick - 2, PALE, 1.5);
      pen.fillStyle = GOLD;
      for (const a of [90, 180, 270]) {
        meet(a); const mx = at.x + at.nx * thick / 2, my = at.y + at.ny * thick / 2, s = thick * .4, n = s * .7;
        pen.beginPath(); pen.moveTo(mx + at.nx * s, my + at.ny * s); pen.lineTo(mx - at.ny * n, my + at.nx * n); pen.lineTo(mx - at.nx * s, my - at.ny * s); pen.lineTo(mx + at.ny * n, my - at.nx * n); pen.fill();
      }
      /* North: over the ring, with its needle, while there is sky there; in the band itself once that has reached the window. */
      meet(0);
      const nx = at.x + at.nx * thick, ny = at.y + at.ny * thick, size = small.matches ? 14 : 18, band = thick / 2;
      const sky = min(at.nx > 0 ? (outer.r - nx) / at.nx : at.nx < 0 ? (outer.l - nx) / at.nx : 1e9, at.ny > 0 ? (outer.b - ny) / at.ny : at.ny < 0 ? (outer.t - ny) / at.ny : 1e9);
      const up = hold(sky - band, -band, thick * 1.15), tip = hold((up + band) / (thick * 1.65), 0, 1);
      if (tip > .02) {
        const s = 13 * tip, b = 7 * tip;
        pen.beginPath(); pen.moveTo(nx + at.nx * s, ny + at.ny * s); pen.lineTo(nx - at.nx * band - at.ny * b, ny - at.ny * band + at.nx * b); pen.lineTo(nx - at.nx * band * .4, ny - at.ny * band * .4); pen.lineTo(nx - at.nx * band + at.ny * b, ny - at.ny * band - at.nx * b); pen.closePath();
        pen.fillStyle = PALE; pen.strokeStyle = EDGE; pen.lineWidth = 2; pen.stroke(); pen.fill();
      }
      pen.font = '700 ' + size + 'px "Barlow SC", "Barlow Semi Condensed", "Segoe UI", sans-serif'; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.lineJoin = 'round';
      pen.strokeStyle = EDGE; pen.lineWidth = 6; pen.fillStyle = PALE;
      const tx = nx + at.nx * up, ty = ny + at.ny * up + 1; pen.strokeText('N', tx, ty); pen.fillText('N', tx, ty);
    }

    /* Right after the map has drawn itself, in the same frame: the ring is never one behind. */
    const draw = w.frame;
    let left = 0;
    w.frame = now => {
      draw(now);
      // Shut, the map goes back to being scenery: the ring keeps to the world while it fades.
      if (d.body.classList.contains('bare')) { if (!left) left = now; if (now - left > 700) return; } else left = 0;
      lay();
    };
    const seen = new w.ResizeObserver(measure); seen.observe(glass); seen.observe(hud);
    if (d.fonts && d.fonts.load) d.fonts.load('700 18px "Barlow SC"').then(() => { was = ''; }, () => {});

    /* What stands over the map does not stop the wheel: the map comes closer under it as it does beside it. */
    hud.addEventListener('wheel', event => {
      if (event.target.closest('#findList')) return;
      event.preventDefault();
      glass.dispatchEvent(new w.WheelEvent('wheel', { deltaY: event.deltaY, deltaMode: event.deltaMode, clientX: event.clientX, clientY: event.clientY, bubbles: true, cancelable: true }));
    }, { passive: false });

    /*
     * One part of a place at a time, only where both do not stand in the window: what falls there, or who lives there,
     * under the same two headings. The one opened folds the other; which one it was is kept from place to place.
     */
    const body = d.getElementById('panelBody'); let folk = false;
    const ROWS = '.gate, .tiers, .drops-row > *, .tier-run';
    const share = () => {
      const fall = body.querySelector('.fold-part'), who = d.getElementById('castPart');
      panel.classList.remove('lk-one', 'lk-folk');
      if (small.matches || !panel.classList.contains('is-open') || !fall || !who || fall.classList.contains('folded')) return;
      const list = fall.querySelector('.fold-body'), bar = fall.querySelector('.look-pages');
      if (bar) bar.hidden = true;                    // it takes room of its own: without it first
      if (body.scrollHeight <= body.clientHeight + 1) return;
      if (body.querySelector('.is-sought')) folk = !fall.querySelector('.is-sought');
      panel.classList.add('lk-one'); panel.classList.toggle('lk-folk', folk);
      fall.querySelector('.fold').setAttribute('aria-expanded', String(!folk));
      if (bar) list.lookPages(); else if (!folk && list.scrollHeight > list.clientHeight + 1) Look.pages(list, { row: ROWS });
      trim(list, ROWS); list.onscroll = () => trim(list, ROWS);
    };
    // Where the window has the width, the panel opens wider than the viewer's own 420, unless the reader has pulled it to a width.
    let pulled = ''; try { pulled = w.localStorage.getItem('atlas.panel'); } catch (e) { /* no storage */ }
    if (!pulled && w.innerWidth >= 1900) { w.postMessage({ rotmg: 'panel-width', wide: 484 }, '*'); setTimeout(() => panel.classList.remove('is-sizing'), 200); }
    let asked = false;
    const ask = () => { if (!asked) { asked = true; w.requestAnimationFrame(() => { asked = false; share(); }); } };
    new w.MutationObserver(ask).observe(body, { childList: true, subtree: true });
    new w.ResizeObserver(ask).observe(panel);
    new w.MutationObserver(ask).observe(d.documentElement, { attributes: true, attributeFilter: ['style'] });
    body.addEventListener('click', event => {
      if (!panel.classList.contains('lk-one')) { if (event.target.closest('.fold')) ask(); return; }
      if (event.target.closest('.fold')) { event.stopPropagation(); folk = !folk; share(); }
      else if (event.target.closest('[data-tab]')) { folk = true; share(); }
    }, true);
    body.addEventListener('load', ask, true);            // a picture that arrives takes its room
    body.addEventListener('focusin', event => { if (event.target.closest('[data-tab]') && panel.classList.contains('lk-one') && !folk) { folk = true; ask(); } });

    /* A finger has no place of its own over the map: only what it presses is named. */
    const touch = d.createElement('script'); touch.textContent = "canvas.addEventListener('pointermove', event => { if (event.pointerType !== 'mouse') { pointer = null; hovered = 0; hoveredBeacon = null; } });"; d.head.append(touch);

    // Creatures at half their drawing's size, or at its own size: never in between.
    const true_ = img => { const half = img.closest('.beast') ? .5 : 1; if (img.naturalWidth) img.style.width = img.style.height = img.naturalWidth * half + 'px'; };
    const faces = () => { for (const img of d.querySelectorAll('#panelBody img.face')) if (img.complete && img.naturalWidth) true_(img); else img.addEventListener('load', () => true_(img), { once: true }); };
    new w.MutationObserver(faces).observe(d.getElementById('panelBody'), { childList: true, subtree: true }); faces();
  }

  /* The record opened beside the map is turned as well. */
  Look.ready('#atlasIndexCard').then(card => {
    const rows = 'a, button, p, summary, h2, h3, h4, img, canvas, .pd-node, .ix-block > *', small = matchMedia('(max-width: 820px), (pointer: coarse)');
    if (small.matches) return;
    Look.pages(card, { row: rows });
    let asked = false; const ask = () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; trim(card, rows); }); } };
    card.addEventListener('scroll', ask, { passive: true }); card.addEventListener('load', ask, true);
    new MutationObserver(ask).observe(card, { childList: true, subtree: true }); new ResizeObserver(ask).observe(card);
  });
  Look.ready('#realmFrame').then(frame => {
    frame.addEventListener('load', () => dress(frame));
    dress(frame);
  });
})();
