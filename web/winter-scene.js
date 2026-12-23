'use strict';
/*
 * The home page in winter, for the Oryxmas season.
 *
 * Snow falls in three depths and settles on the page's own furniture - the
 * title, the news bell, the modules - and in a bank along the bottom, where a
 * small village stands: trees, snowmen, penguins skating on a pond, Santa and
 * his helpers walking through. Now and then his sleigh crosses the sky and
 * drops presents into the village; a present on the ground opens when clicked.
 *
 * Every figure is the game's own drawing (tools/build-winter-sprites.js cuts
 * them into assets/winter). Nothing here stands in the way: both canvases let
 * the pointer through, the scene sleeps off the home page and in a hidden
 * tab, a reader who asks for less motion gets the settled snow and the
 * village standing still, and the "Snow" button in the corner turns it all off
 * for this browser.
 *
 * To retire it, remove the two winter-scene tags and the #winterToggle button
 * from index.html, or let SEASON_END pass: the scene then never starts.
 */
(() => {
  /*
   * The type check runs without the DOM library (tsconfig.json), so the
   * browser is reached through globalThis and typed loosely.
   */
  /** @type {any} */
  const host = globalThis;
  const document = host.document;
  if (!document || !document.body) return;

  /* Season 32 ends on 2 February 2027 (data/Updates/crucible.json). */
  const SEASON_END = Date.UTC(2027, 1, 2);
  if (Date.now() > SEASON_END) return;

  const OFF_KEY = 'winter-scene-off', MOVE_KEY = 'winter-scene-moves';
  const toggle = document.getElementById('winterToggle');
  const reduced = host.matchMedia ? host.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false, addEventListener() {} };
  /** @param {string} key @returns {boolean} */
  const kept = key => { try { return host.localStorage.getItem(key) === '1'; } catch (_) { return false; } };
  /** @param {string} key @param {boolean} value */
  const keep = (key, value) => { try { if (value) host.localStorage.setItem(key, '1'); else host.localStorage.removeItem(key); } catch (_) {} };
  const store = {
    /** @returns {boolean} */
    off: () => kept(OFF_KEY),
    /** The reader pressed the button to see it move, whatever the system says. @returns {boolean} */
    moves: () => kept(MOVE_KEY),
    /** @param {boolean} off @param {boolean} moves */
    set(off, moves) { keep(OFF_KEY, off); keep(MOVE_KEY, moves); }
  };
  /*
   * Less motion is the system's word, and a remote desktop says it for people
   * who never asked. So the scene stands still by default, and one press of
   * its own button sets it moving; the next puts it away.
   */
  const less = () => reduced.matches && !store.moves();

  /** @typedef {{ x: number, y: number, w: number, h: number, frames: number }} Pic */
  /** @type {Record<string, Pic>} */
  let pics = {};
  const sheet = new host.Image();

  /* ---- the two canvases: the sky (far snow, the sleigh), then the snow in front ---- */
  /** @param {string} name */
  const layer = name => {
    const c = document.createElement('canvas');
    c.className = 'winter-scene ' + name;
    c.setAttribute('aria-hidden', 'true');
    c.hidden = true;
    document.body.appendChild(c);
    return c;
  };
  const back = layer('winter-back'), front = layer('winter-front');
  const pens = [back.getContext('2d'), front.getContext('2d')];
  if (pens.some(p => !p)) return;
  const [sky, fore] = pens;

  let W = 0, H = 0, S = 4, frame = 0, previous = 0, t = 0, started = false;
  /** @param {number} a @param {number} b */
  const rnd = (a, b) => a + Math.random() * (b - a);
  /** @param {number} v @param {number} a @param {number} b */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** The map opened out over the page: the bands leave, and the scene with them. */
  const mapOpen = () => document.body.classList.contains('ring-away') || document.body.classList.contains('globe-wide');
  const shown = () => document.body.dataset.page === 'home' && !document.hidden && !store.off();
  function active() { return shown() && !mapOpen(); }
  /*
   * When the map opens the bands slide off the window, and what was lying on
   * them does not go with them: it comes off as powder. So the scene is not
   * put away the instant the map is asked for - it stays for LEAVE, fading,
   * while the snow falls off everything that is leaving.
   */
  const LEAVE = 2000;
  let leavingUntil = 0;
  const leaving = () => leavingUntil > 0 && shown() && mapOpen() && clock() < leavingUntil;

  /* ---- drawing one of the game's pictures ---- */
  /**
   * @param {any} pen @param {string} key @param {number} x left edge @param {number} y feet
   * @param {{ frame?: number, scale?: number, flip?: boolean, alpha?: number }} [how]
   */
  function draw(pen, key, x, y, how = {}) {
    const p = pics[key];
    if (!p || !sheet.complete || !sheet.naturalWidth) return;
    const scale = how.scale || S, n = Math.floor(how.frame || 0) % p.frames;
    const w = p.w * scale, h = p.h * scale;
    pen.save();
    if (how.alpha !== undefined) pen.globalAlpha = how.alpha;
    pen.translate(Math.round(x), Math.round(y));
    if (how.flip) { pen.scale(-1, 1); pen.translate(-w, 0); }
    pen.drawImage(sheet, p.x + n * p.w, p.y, p.w, p.h, 0, -h, w, h);
    pen.restore();
  }
  /** @param {string} key @param {number} [scale] */
  const widthOf = (key, scale = S) => (pics[key] ? pics[key].w * scale : 0);

  /* ---- snow in the air ---- */
  /** @typedef {{ x: number, y: number, v: number, size: number, sway: number, phase: number, depth: number }} Flake */
  /** @type {Flake[]} */
  let flakes = [];
  let wind = 0, gust = 0, gustTarget = 0;
  const pointer = { x: -1e4, y: -1e4 };
  function makeFlakes() {
    const many = Math.round(clamp(W * H / 7000, 60, 300));
    flakes = [];
    for (let i = 0; i < many; i++) {
      const depth = i % 7 === 0 ? 2 : i % 3 === 0 ? 0 : 1;
      flakes.push({ x: rnd(0, W), y: rnd(-20, H), depth,
        v: depth === 0 ? rnd(12, 22) : depth === 1 ? rnd(26, 42) : rnd(50, 70),
        size: depth === 0 ? 2 : depth === 1 ? 3 : 4, sway: rnd(6, 16), phase: rnd(0, 6.28) });
    }
  }

  /*
   * ---- snow settled on the page ----
   *
   * A surface is the true top edge of something on the page, one value per
   * three-pixel column: for the ring's bands, the edge of the band's drawn face
   * (path.face in #ringWheel), read point by point so the snow follows its
   * curve towards the world; for the bell, the cards and the corner buttons,
   * their top between the rounded corners. Snow builds up flake by flake,
   * slides off slopes, settles into mounds, thaws slowly and blows off in a
   * gust. When the thing under it moves - a band opening under the pointer -
   * its snow falls off in a powder and builds up again once it is still.
   */
  const COL = 3, MAX = 7;
  /**
   * x0 and the edge are where the thing stood when its edge was read; ox/oy is
   * how far it has drifted since (the ring's bands float gently all the time),
   * so the snow rides along. Only a change of shape shakes it off.
   * @typedef {{ el: any, key: string, x0: number, y0: number, ox: number, oy: number, w: number, h: number,
   *   top: Float32Array | null, depth: Float32Array, stillAt: number, seen: number, seed: boolean, regrow: boolean,
   *   carry: Float32Array | null, target: Float32Array | null, regrowLeft: number, hidden: Uint8Array | null }} Surface
   */
  /** @type {Map<any, Surface>} */
  const surfaces = new Map();
  /** @typedef {{ x: number, y: number, vx: number, vy: number, life: number }} Crumb */
  /** @type {Crumb[]} */
  let crumbs = [];
  // Not the title: its picture is mostly air above the letters, and snow on
  // its box would float over the word.
  const FLAT = '.news-bell:not([hidden]), .home-card, .corner-button, .home-plate';
  /** Its shape, to the nearest few pixels: drifting does not change it, opening does. @param {any} r */
  const keyOf = r => [r.width, r.height].map(v => Math.round(v / 4)).join(',');

  /** The face of each band of the ring, else nothing (the cards arrangement). */
  function faces() {
    const wheel = document.getElementById('ringWheel');
    return wheel ? [...wheel.querySelectorAll('.ring-seg path.face')] : [];
  }
  /**
   * The top edge of a band's face, column by column: the first point down
   * each column that the face fills. NaN where the column misses the face.
   * @param {any} face @param {any} r
   */
  function edgeOf(face, r) {
    const cols = Math.max(1, Math.floor(r.width / COL));
    const top = new Float32Array(cols).fill(NaN);
    const svg = face.ownerSVGElement, matrix = face.getScreenCTM && face.getScreenCTM();
    if (!svg || !matrix || !face.isPointInFill) return top;
    const inverse = matrix.inverse(), point = svg.createSVGPoint();
    /** @param {number} x @param {number} y */
    const inside = (x, y) => { point.x = x; point.y = y; return face.isPointInFill(point.matrixTransform(inverse)); };
    for (let c = 0; c < cols; c++) {
      const x = r.left + c * COL + COL / 2;
      for (let y = r.top; y < r.top + r.height * .7; y += 2) {
        if (inside(x, y)) { top[c] = inside(x, y - 1) ? y - 1 : y; break; }
      }
    }
    // Where the edge turns steep - the curve down towards the world - snow
    // does not hold: those columns stay bare instead of drawing a streak.
    const read = Float32Array.from(top);
    for (let c = 0; c < cols; c++) {
      const a = read[Math.max(0, c - 1)], b = read[Math.min(cols - 1, c + 1)];
      if (Number.isNaN(a) || Number.isNaN(b) || Math.abs(b - a) > 2.4) top[c] = NaN;
    }
    return top;
  }
  /**
   * Which columns of a band's edge another band now covers - the one under
   * the pointer opens over its neighbour - so that snow is not drawn over it.
   * @param {Surface} s @param {any[]} others
   */
  function covered(s, others) {
    const top = s.top;
    if (!top || !others.length) return null;
    /** @type {Uint8Array | null} */
    let mask = null;
    for (const other of others) {
      const svg = other.ownerSVGElement, matrix = other.getScreenCTM && other.getScreenCTM();
      if (!svg || !matrix || !other.isPointInFill) continue;
      const r = other.getBoundingClientRect();
      const inverse = matrix.inverse(), point = svg.createSVGPoint();
      for (let c = 0; c < top.length; c++) {
        if (Number.isNaN(top[c])) continue;
        const x = s.x0 + s.ox + c * COL + COL / 2, y = top[c] + s.oy - 2;
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
        point.x = x; point.y = y;
        if (other.isPointInFill(point.matrixTransform(inverse))) (mask = mask || new Uint8Array(top.length))[c] = 1;
      }
    }
    return mask;
  }
  /** @param {any} el @param {any} r */
  function flatEdge(el, r) {
    const radius = Math.min(r.height / 2, parseFloat(host.getComputedStyle(el).borderTopLeftRadius) || 0);
    const cols = Math.max(1, Math.floor(r.width / COL)), top = new Float32Array(cols).fill(NaN);
    for (let c = 0; c < cols; c++) {
      const x = c * COL + COL / 2;
      if (x > radius * .7 && x < r.width - radius * .7) top[c] = r.top;
    }
    return top;
  }
  /** Snow on a surface that moved falls off as powder. @param {Surface} s */
  function shake(s) {
    if (!s.top) return;
    for (let c = 0; c < s.depth.length; c++) {
      const d = s.depth[c];
      if (d < 1 || Number.isNaN(s.top[c])) continue;
      for (let k = 0; k < Math.min(2, d); k++) {
        crumbs.push({ x: s.x0 + s.ox + c * COL + rnd(0, COL), y: s.top[c] + s.oy - rnd(0, d), vx: rnd(-25, 25) + wind * .5, vy: rnd(-40, 5), life: 1 });
      }
    }
    s.depth.fill(0);
  }
  /** Soft mounds, never even: what a surface gathers. @param {number} n */
  function moundsFor(n) {
    const a = rnd(0, 6), b = rnd(0, 6), mounds = new Float32Array(n);
    for (let c = 0; c < n; c++) mounds[c] = clamp(3 + Math.sin(c * .09 + a) * 1.6 + Math.sin(c * .31 + b) * .9 + rnd(-.4, .4), 0, MAX);
    return mounds;
  }
  /*
   * How far a surface may travel between two looks and keep its snow. The
   * bands float all the time, a pixel or so a step, and the snow rides along;
   * a band stepping aside for its neighbour, standing off the world as it
   * wakes or leaving the window covers many times that, and what is on it
   * comes off. Every band that moves sheds, not only the one that changed
   * shape.
   */
  const JOLT = 5;
  let scrolledAt = 0;
  /** How far the page scrolls before its foot, where the village stands. */
  let foot = 0;
  const below = () => (foot ? Math.max(0, foot - (host.scrollY || 0)) : 0);
  /** Where the Training Ground's card stands under the world: the village passes behind it. @type {any} */
  let card = null;
  let cardRound = 0;
  /** Look at what snow can rest on; cheap, run a few times a second. @param {number} now */
  function measure(now) {
    const entry = document.body.dataset.ring === 'wheel' && !mapOpen() && document.querySelector('.training-entry');
    const look = entry && host.getComputedStyle(entry);
    card = look && look.visibility !== 'hidden' ? entry.getBoundingClientRect() : null;
    if (card) cardRound = parseFloat(look.borderTopLeftRadius) || 0;
    const live = new Set();
    // The page scrolling moves everything at once and shakes nothing.
    const scroll = host.scrollY || 0, scrolled = scroll !== scrolledAt;
    scrolledAt = scroll;
    /** @param {any} el @param {any} r @param {boolean} curved */
    const visit = (el, r, curved) => {
      if (r.width < 24 || r.height < 10 || r.bottom < 0 || r.top > H || r.top < 4) return;
      live.add(el);
      const key = keyOf(r);
      let s = surfaces.get(el);
      if (!s) {
        s = { el, key, x0: r.left, y0: r.top, ox: 0, oy: 0, w: r.width, h: r.height, top: null,
          depth: new Float32Array(Math.max(1, Math.floor(r.width / COL))), stillAt: now + 200, seen: now,
          seed: true, regrow: false, carry: null, target: null, regrowLeft: 0, hidden: null };
        surfaces.set(el, s);
      } else if (s.key !== key) {
        // A real change of shape (the band under the pointer opening, or
        // closing again) throws its snow off; a small one, a neighbour easing
        // aside, keeps it and lays it on the new edge.
        const grew = (r.width * r.height) / Math.max(1, s.w * s.h);
        if (grew > 1.18 || grew < .85 || Math.abs(r.width - s.w) > 24) { shake(s); s.regrow = true; s.carry = null; }
        else if (s.top) s.carry = s.depth;
        s.key = key; s.top = null; s.stillAt = now + 250;
        s.depth = new Float32Array(Math.max(1, Math.floor(r.width / COL)));
      }
      if (!s.top && now >= s.stillAt) {
        s.top = curved ? edgeOf(el, r) : flatEdge(el, r);
        s.x0 = r.left; s.y0 = r.top; s.w = r.width; s.h = r.height;
        if (s.depth.length !== s.top.length) s.depth = new Float32Array(s.top.length);
        const n = s.depth.length;
        if (s.carry) {
          const from = s.carry;
          for (let c = 0; c < n; c++) s.depth[c] = from[Math.min(from.length - 1, Math.floor(c * from.length / n))];
          s.carry = null;
        }
        // The first time, it has been snowing a while already: soft mounds, never
        // even. After a shake, the same mounds gather again over a few seconds.
        if (s.seed || s.regrow) {
          const mounds = moundsFor(n);
          if (s.seed) s.depth.set(mounds); else { s.target = mounds; s.regrowLeft = 6; }
          s.seed = false; s.regrow = false;
        }
      }
      if (s.top) {
        const ox = r.left - s.x0, oy = r.top - s.y0;
        if (!scrolled && Math.abs(ox - s.ox) + Math.abs(oy - s.oy) > JOLT) {
          shake(s);
          // And it gathers again from where it comes to rest.
          s.target = moundsFor(s.depth.length); s.regrowLeft = 6;
        }
        s.ox = ox; s.oy = oy;
      } else { s.x0 = r.left; s.y0 = r.top; s.ox = 0; s.oy = 0; }
    };
    // In the cards arrangement the page scrolls and the village stands at its
    // foot, not over the cards' writing: this is how far down it still is.
    const root = document.documentElement;
    foot = document.body.dataset.home === 'cards' ? Math.max(0, root.scrollHeight - root.clientHeight) : 0;
    const bands = faces();
    // Only an open band lies over its neighbours; its own edge is over theirs.
    const open = bands.filter(face => face.closest('.ring-seg.on'));
    for (const face of bands) visit(face, face.getBoundingClientRect(), true);
    for (const face of bands) {
      const s = surfaces.get(face);
      if (!s) continue;
      const was = s.hidden;
      s.hidden = covered(s, open.filter(other => other !== face));
      // Uncovered again: the bare stretch gathers snow back like the rest.
      if (was && !s.hidden && s.top && !s.target) {
        const n = s.depth.length, a = rnd(0, 6);
        s.target = new Float32Array(n);
        for (let c = 0; c < n; c++) s.target[c] = was[c] ? clamp(3 + Math.sin(c * .09 + a) * 1.6, 0, MAX) : s.depth[c];
        s.regrowLeft = 6;
      }
    }
    if (!faces().length || document.body.dataset.home !== 'ring') {
      for (const el of document.querySelectorAll('.home-card')) visit(el, el.getBoundingClientRect(), false);
    }
    for (const el of document.querySelectorAll(FLAT)) {
      if (el.classList.contains('home-card')) continue;
      visit(el, el.getBoundingClientRect(), false);
    }
    for (const [el, s] of surfaces) if (!live.has(el)) { if (!scrolled) shake(s); surfaces.delete(el); }
  }
  /** Snow finds its level: steep steps slide, a mound spreads a little. @param {Surface} s @param {number} dt */
  function settle(s, dt) {
    const top = s.top, d = s.depth;
    if (!top) return;
    if (s.target && s.target.length === d.length) {
      // Gathering again after a shake.
      for (let c = 0; c < d.length; c++) if (d[c] < s.target[c]) d[c] = Math.min(s.target[c], d[c] + dt * 1.1 * (.6 + ((c * 7) % 5) / 5));
      s.regrowLeft -= dt;
      if (s.regrowLeft <= 0) s.target = null;
    }
    for (let c = 0; c < d.length; c++) {
      if (Number.isNaN(top[c]) || (s.hidden && s.hidden[c])) { d[c] = 0; continue; }
      // A slope steeper than a pixel per column holds nothing: it slides on down.
      const next = c + 1 < d.length && !Number.isNaN(top[c + 1]) ? c + 1 : -1;
      if (next > 0) {
        const step = (top[next] - d[next]) - (top[c] - d[c]);
        if (Math.abs(step) > 1.6) {
          const from = step > 0 ? c : next, to = step > 0 ? next : c, move = Math.min(d[from], dt * 6);
          d[from] -= move; d[to] += move * .9;
        }
      }
      // A slow thaw, so the snow comes and goes rather than filling up for good.
      d[c] = Math.max(0, d[c] - dt * .025);
    }
    // A strong gust lifts some off the top.
    if (Math.abs(wind) > 22 && Math.random() < dt * 3) {
      const c = Math.floor(rnd(0, d.length));
      if (d[c] > 1.5 && !Number.isNaN(top[c])) {
        d[c] -= .8;
        crumbs.push({ x: s.x0 + s.ox + c * COL, y: top[c] + s.oy - d[c], vx: wind * 2.2, vy: rnd(-30, -10), life: .9 });
      }
    }
  }
  /** @param {Float32Array} d @param {number} c @param {number} max */
  function pile(d, c, max) {
    if (d[c] >= max) {
      const side = c > 0 && (c + 1 >= d.length || d[c - 1] < d[c + 1]) ? c - 1 : c + 1;
      if (side >= 0 && side < d.length && d[side] < max) d[side] += .6;
      return;
    }
    d[c] += 1.6;
    if (c > 0) d[c - 1] += .7;
    if (c + 1 < d.length) d[c + 1] += .7;
    if (c > 1) d[c - 2] += .25;
    if (c + 2 < d.length) d[c + 2] += .25;
  }

  /* ---- the village along the bottom ---- */
  /** @type {Float32Array} */
  let bank = new Float32Array(1);
  let pond = { from: 0, to: 0 };
  /** @typedef {{ key: string, x: number, scale: number, frame?: number }} Prop */
  /** @type {Prop[]} */
  let props = [];
  /** @typedef {{ key: string, idle?: string, x: number, dir: number, speed: number, fps: number, pause: number, scale: number, santa?: boolean, dropped?: number }} Walker */
  /** @type {Walker[]} */
  let walkers = [];
  /** @typedef {{ key: string, x: number, dir: number, speed: number, scale: number }} Skater */
  /** @type {Skater[]} */
  let skaters = [];
  /** @typedef {{ key: string, x: number, y: number, vy: number, sway: number, scale: number, landed: boolean, age: number }} Present */
  /** @type {Present[]} */
  let presents = [];
  /** @typedef {{ x: number, y: number, vx: number, vy: number, life: number, gold: boolean }} Spark */
  /** @type {Spark[]} */
  let sparks = [];

  /** @param {number} x */
  const bankAt = x => bank[clamp(Math.floor(x / COL), 0, bank.length - 1)] || 0;
  const BASE = () => 10 * S;
  /** The scale of what is drawn a step smaller; never one to one, where it is a speck. */
  const LESS = () => Math.max(2, S - 1);

  function buildVillage() {
    const cols = Math.ceil(W / COL) + 2;
    bank = new Float32Array(cols);
    for (let c = 0; c < cols; c++) {
      const x = c * COL;
      bank[c] = BASE() + Math.sin(x * .011) * 2.2 * S + Math.sin(x * .031 + 1.3) * S;
    }
    const narrow = W < 700;
    pond = narrow ? { from: W * .52, to: W * .92 } : { from: W * .58, to: W * .8 };
    const cast = narrow
      ? ['tree', 'snowman', 'presentLarge', 'tree', 'jollySnowman', 'tree']
      : ['tree', 'snowman', 'presentLarge', 'tree', 'gingerbread', 'jollySnowman', 'tree', 'giftBox', 'holidayPenguin', 'tree', 'presentMedium', 'elfPet', 'tree', 'snowman', 'presentRealm', 'tree'];
    props = [];
    const step = W / cast.length;
    cast.forEach((key, i) => {
      let x = step * (i + .5) + rnd(-step * .25, step * .25);
      if (x > pond.from - 20 && x < pond.to + 20) x = i % 2 ? pond.from - 40 - rnd(0, 30) : pond.to + 20 + rnd(0, 30);
      const small = pics[key] && pics[key].w <= 8;
      props.push({ key, x, scale: small ? S + 1 : key.startsWith('present') ? LESS() : S });
    });
    props.sort((a, b) => a.x - b.x);
    // The Snowman Bard plays in the open, left of the pond.
    props.push({ key: 'bard', x: narrow ? W * .3 : W * .42, scale: S, frame: 0 });
    walkers = [
      { key: 'santaWalk', idle: 'santaIdle', x: -30, dir: 1, speed: 26, fps: 6, pause: 0, scale: S + 1, santa: true, dropped: 0 },
      { key: 'elf', x: W * .25, dir: -1, speed: 20, fps: 7, pause: 0, scale: S },
      { key: 'reindeerRogue', x: W * .7, dir: 1, speed: 23, fps: 7, pause: 0, scale: S },
      { key: 'lilSnowman', x: W * .5, dir: -1, speed: 11, fps: 5, pause: 0, scale: S },
      { key: 'yeti', x: W * .1, dir: 1, speed: 15, fps: 6, pause: 0, scale: S }
    ];
    if (narrow) walkers.length = 3;
    skaters = [
      { key: 'skater', x: pond.from + 20, dir: 1, speed: 55, scale: LESS() },
      { key: 'penguin', x: pond.to - 40, dir: -1, speed: 38, scale: S + 1 },
      { key: 'santaPenguin', x: (pond.from + pond.to) / 2, dir: 1, speed: 30, scale: LESS() }
    ];
    if (narrow) skaters.length = 2;
  }

  /* ---- the sleigh ---- */
  /** @type {{ x: number, y: number, dir: number, speed: number, drops: number[], trail: Spark[] } | null} */
  let sleigh = null;
  // ?winter=sleigh sends it round every few seconds, to look at it.
  const eager = /[?&]winter=sleigh\b/.test(String(host.location && host.location.search));
  let sleighIn = eager ? 1 : 5, sleighDir = -1;
  function launchSleigh() {
    sleighDir = -sleighDir;
    const span = W + 400;
    sleigh = { dir: sleighDir, x: sleighDir > 0 ? -260 : W + 260, y: rnd(H * .1, H * .24),
      speed: clamp(W / 9, 110, 190), trail: [],
      drops: [rnd(.2, .45), rnd(.55, .85)].slice(0, W < 700 ? 1 : 2).map(f => (sleighDir > 0 ? -260 + span * f : W + 260 - span * f)) };
  }
  /** Where the sleigh's own pieces sit, in the direction it travels. */
  function sleighParts() {
    if (!sleigh) return null;
    const s = S, d = sleigh.dir, bob = Math.sin(t * 3.2) * 6, y = sleigh.y + bob;
    const sleighW = widthOf('sleigh', s), deerW = widthOf('reindeer', LESS());
    const left = sleigh.x;
    // Moving right: reindeer ahead on the right. Moving left: mirrored.
    const deer1 = d > 0 ? left + sleighW + 18 : left - deerW - 18;
    const deer2 = d > 0 ? deer1 + deerW + 6 : deer1 - deerW - 6;
    return { s, d, y, left, sleighW, deerW, deer1, deer2 };
  }

  /* ---- stepping the world ---- */
  /** @param {number} dt */
  function step(dt) {
    t += dt;
    gust += (gustTarget - gust) * dt * .6;
    if (Math.random() < dt * .05) gustTarget = Math.random() < .5 ? 0 : rnd(-30, 30);
    wind = Math.sin(t * .08) * 10 + gust;

    for (const f of flakes) {
      f.phase += dt * 1.4;
      f.y += f.v * dt;
      f.x += (Math.sin(f.phase) * f.sway + wind * (f.depth + 1) / 2) * dt;
      if (f.depth > 0) {
        const dx = f.x - pointer.x, dy = f.y - pointer.y, near = dx * dx + dy * dy;
        if (near < 3600) { const k = (1 - near / 3600) * 140 * dt; const n = Math.sqrt(near) || 1; f.x += dx / n * k; f.y += dy / n * k * .4; }
      }
      let gone = false;
      if (f.depth > 0) {
        for (const s of surfaces.values()) {
          const left = s.x0 + s.ox;
          if (!s.top || f.x < left || f.x >= left + s.top.length * COL) continue;
          const c = Math.floor((f.x - left) / COL), edge = s.top[c] + s.oy;
          if (Number.isNaN(edge) || (s.hidden && s.hidden[c])) continue;
          const top = edge - s.depth[c];
          if (f.y >= top && f.y - f.v * dt <= top + 3) { pile(s.depth, c, MAX); gone = true; break; }
        }
        if (!gone && f.y >= H - bankAt(f.x)) {
          const c = clamp(Math.floor(f.x / COL), 0, bank.length - 1);
          if (bank[c] < BASE() + 4.5 * S) pile(bank, c, BASE() + 4.5 * S);
          gone = true;
        }
      } else if (f.y > H - bankAt(f.x) + 4) gone = true;
      if (gone || f.x < -40 || f.x > W + 40) { f.y = rnd(-30, -4); f.x = rnd(-30, W + 30); }
    }

    for (const w of walkers) {
      if (w.pause > 0) { w.pause -= dt; continue; }
      w.x += w.dir * w.speed * dt;
      if (w.santa && w.dropped !== undefined && w.dir > 0 && w.x > W * .2 && Math.random() < dt * .12 && t - w.dropped > 12) {
        w.pause = 2.6; w.dropped = t;
        presents.push({ key: Math.random() < .5 ? 'presentSmall' : 'giftBox', x: w.x + widthOf(w.key, w.scale) + 4,
          y: H - bankAt(w.x) - 30, vy: -90, sway: 0, scale: LESS(), landed: false, age: 0 });
      } else if (!w.santa && Math.random() < dt * .04) w.pause = rnd(1, 3);
      const wide = widthOf(w.key, w.scale);
      if (w.x > W + 40) { w.dir = -1; w.x = W + 40; }
      if (w.x < -wide - 40) { w.dir = 1; w.x = -wide - 40; }
    }
    for (const k of skaters) {
      k.x += k.dir * k.speed * dt;
      const wide = widthOf(k.key, k.scale);
      const edge = (pond.to - pond.from) * .12;
      if (k.x < pond.from + edge) { k.x = pond.from + edge; k.dir = 1; }
      if (k.x + wide > pond.to - edge) { k.x = pond.to - edge - wide; k.dir = -1; }
    }

    sleighIn -= dt;
    if (!sleigh && sleighIn <= 0) launchSleigh();
    if (sleigh) {
      sleigh.x += sleigh.dir * sleigh.speed * dt;
      const parts = sleighParts();
      if (parts) {
        const tail = parts.d > 0 ? parts.left - 4 : parts.left + parts.sleighW + 4;
        if (Math.random() < dt * 30) sleigh.trail.push({ x: tail, y: parts.y - rnd(4, 24), vx: -parts.d * rnd(5, 20), vy: rnd(4, 14), life: 1, gold: Math.random() < .6 });
        for (const at of sleigh.drops.slice()) {
          if ((parts.d > 0 && sleigh.x >= at) || (parts.d < 0 && sleigh.x <= at)) {
            sleigh.drops.splice(sleigh.drops.indexOf(at), 1);
            const keys = ['presentSmall', 'presentMedium', 'giftBox', 'bag'];
            presents.push({ key: keys[Math.floor(rnd(0, keys.length))], x: parts.left + parts.sleighW / 2, y: parts.y,
              vy: 0, sway: rnd(0, 6.28), scale: LESS(), landed: false, age: 0 });
          }
        }
      }
      for (const s of sleigh.trail) { s.life -= dt * .9; s.x += s.vx * dt; s.y += s.vy * dt; }
      sleigh.trail = sleigh.trail.filter(s => s.life > 0);
      if (sleigh.x < -420 || sleigh.x > W + 420) { sleigh = null; sleighIn = eager ? 1 : rnd(14, 26); }
    }

    for (const p of presents) {
      p.age += dt;
      if (p.landed) continue;
      p.vy = Math.min(p.vy + 160 * dt, 110);
      p.sway += dt * 2.4;
      p.y += p.vy * dt;
      p.x += Math.sin(p.sway) * 18 * dt + wind * .3 * dt;
      const floor = H - bankAt(p.x + widthOf(p.key, p.scale) / 2) + S * 2;
      if (p.y >= floor) { p.y = floor; p.landed = true; p.age = 0; burst(p.x + widthOf(p.key, p.scale) / 2, floor - 6, 8, false); }
    }
    presents = presents.filter(p => !(p.landed && p.age > 40));
    if (presents.length > 8) presents.shift();
    for (const s of sparks) { s.life -= dt * 1.6; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 60 * dt; }
    sparks = sparks.filter(s => s.life > 0);
    for (const s of surfaces.values()) settle(s, dt);
    for (const c of crumbs) { c.life -= dt * .7; c.vy += 220 * dt; c.vx *= 1 - dt * 1.5; c.x += c.vx * dt; c.y += c.vy * dt; }
    crumbs = crumbs.filter(c => c.life > 0 && c.y < H);
    // Thinned evenly rather than from the oldest: when every band sheds at
    // once, cutting the oldest left the powder of the last band alone.
    while (crumbs.length > 2400) crumbs = crumbs.filter((_, i) => i % 3 !== 0);
  }
  /** @param {number} x @param {number} y @param {number} n @param {boolean} gold */
  function burst(x, y, n, gold) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.28), v = rnd(30, 90);
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 1, gold: gold || Math.random() < .3 });
    }
  }

  /* ---- painting ---- */
  const SNOW = '#f2f6ff', SNOW_SHADE = '#bccbe6', SNOW_DEEP = '#93a6c9', ICE = 'rgba(150, 196, 236, .55)';
  /** @param {any} pen @param {Spark[]} list */
  function paintSparks(pen, list) {
    for (const s of list) {
      pen.fillStyle = s.gold ? `rgba(255, 214, 110, ${s.life})` : `rgba(240, 246, 255, ${s.life})`;
      pen.fillRect(Math.round(s.x), Math.round(s.y), 3, 3);
    }
  }
  function paintSky() {
    sky.clearRect(0, 0, W, H);
    sky.fillStyle = 'rgba(214, 226, 248, .55)';
    for (const f of flakes) if (f.depth === 0) sky.fillRect(Math.round(f.x), Math.round(f.y), f.size, f.size);
    const parts = sleighParts();
    if (sleigh && parts) {
      paintSparks(sky, sleigh.trail);
      const { s, d, y, left, sleighW, deer1, deer2 } = parts;
      // Reins from the sleigh's front to the leading reindeer.
      const front = d > 0 ? left + sleighW - 6 : left + 6;
      sky.strokeStyle = '#c99a4a'; sky.lineWidth = 2; sky.beginPath();
      sky.moveTo(front, y - 10 * s / 3); sky.lineTo(d > 0 ? deer2 + 10 : deer2 + widthOf('reindeer', LESS()) - 10, y - 8 + Math.sin(t * 9) * 2);
      sky.stroke();
      // The client draws the reindeer facing left and the sleigh and Santa
      // facing right: each is turned to face the way the sleigh flies.
      for (const [x, k] of [[deer1, 0], [deer2, 1.4]]) {
        draw(sky, 'reindeer', x, y - 2 + Math.sin(t * 9 + k) * 3, { scale: LESS(), flip: d > 0 });
      }
      // Santa sits on the back seat, beside the sack; the sleigh's side hides his legs.
      const santaW = widthOf('santaIdle', s);
      const seat = d > 0 ? left + sleighW * .3 - santaW / 2 : left + sleighW * .7 - santaW / 2;
      draw(sky, 'santaIdle', seat, y - 5 * s, { scale: s, flip: d < 0 });
      draw(sky, 'sleigh', left, y + 3, { scale: s, flip: d < 0 });
    }
    for (const p of presents) if (!p.landed) draw(sky, p.key, p.x, p.y, { scale: p.scale });
  }
  function paintFront() {
    fore.clearRect(0, 0, W, H);
    // Snow on the page's furniture, sitting on each edge: shaded where it
    // touches, lit along its top, drawn a little smoothed so it reads as mounds.
    for (const s of surfaces.values()) {
      const top = s.top, d = s.depth;
      if (!top) continue;
      for (let c = 0; c < d.length; c++) {
        if (Number.isNaN(top[c]) || (s.hidden && s.hidden[c])) continue;
        const near = (c > 0 ? d[c - 1] : d[c]) + 2 * d[c] + (c + 1 < d.length ? d[c + 1] : d[c]);
        const h = Math.round(near / 4);
        if (h < 1) continue;
        const x = Math.round(s.x0 + s.ox + c * COL), base = Math.round(top[c] + s.oy);
        fore.fillStyle = SNOW; fore.fillRect(x, base - h, COL, h);
        fore.fillStyle = SNOW_SHADE; fore.fillRect(x, base - 1, COL, 1);
        if (h >= 3) { fore.fillStyle = '#ffffff'; fore.fillRect(x, base - h, COL, 1); }
        if (h >= 4 && (c * 13 + Math.floor(t * 2)) % 37 === 0) { fore.fillStyle = '#ffffff'; fore.fillRect(x + 1, base - h - 1, 1, 1); }
      }
    }
    // Powder falling off a band that moved, or lifted by a gust.
    for (const c of crumbs) {
      fore.fillStyle = `rgba(242, 246, 255, ${clamp(c.life, 0, 1)})`;
      fore.fillRect(Math.round(c.x), Math.round(c.y), 2, 2);
    }
    // The village: a pale hill behind, the pond, the bank in front.
    fore.save(); fore.translate(0, below());
    fore.fillStyle = 'rgba(190, 206, 236, .28)';
    fore.beginPath(); fore.moveTo(0, H);
    for (let x = 0; x <= W; x += 12) fore.lineTo(x, H - bankAt(x) - 4 * S - Math.sin(x * .007 + 2) * 3 * S);
    fore.lineTo(W, H); fore.fill();
    for (const p of props) {
      if (p.key === 'bard') continue;
      draw(fore, p.key, p.x, H - bankAt(p.x + widthOf(p.key, p.scale) / 2) + 2 * S, { scale: p.scale });
    }
    // The bank itself, with its lit edge.
    for (let c = 0; c < bank.length; c++) {
      const x = c * COL;
      const d = Math.round(bank[c]);
      fore.fillStyle = SNOW; fore.fillRect(x, H - d, COL, d);
      fore.fillStyle = SNOW_SHADE; fore.fillRect(x, H - d + 2, COL, 1);
      if ((c * 7) % 11 === 0) { fore.fillStyle = SNOW_DEEP; fore.fillRect(x, H - d + 6, COL, 1); }
    }
    // The frozen pond, an oval of ice lying in the snow, with its skaters.
    const pondX = (pond.from + pond.to) / 2, pondY = H - BASE() * .45, rx = (pond.to - pond.from) / 2, ry = 2.6 * S;
    fore.fillStyle = SNOW_SHADE;
    fore.beginPath(); fore.ellipse(pondX, pondY + 1, rx + 4, ry + 3, 0, 0, Math.PI * 2); fore.fill();
    fore.fillStyle = ICE;
    fore.beginPath(); fore.ellipse(pondX, pondY, rx, ry, 0, 0, Math.PI * 2); fore.fill();
    fore.fillStyle = 'rgba(255, 255, 255, .45)';
    for (let x = pond.from + 24; x < pond.to - 30; x += 52) fore.fillRect(Math.round(x + Math.sin(x) * 10), Math.round(pondY - ry * .3 + Math.cos(x) * 3), 16, 2);
    for (const k of skaters) draw(fore, k.key, k.x, pondY + ry * .4, { scale: k.scale, flip: k.dir < 0 });
    const bard = props.find(p => p.key === 'bard');
    if (bard) draw(fore, 'bard', bard.x, H - bankAt(bard.x + 30) + 3 * S, { frame: t * 6, scale: bard.scale });
    for (const p of presents) if (p.landed) draw(fore, p.key, p.x, p.y, { scale: p.scale, alpha: p.age > 34 ? clamp((40 - p.age) / 6, 0, 1) : 1 });
    for (const w of walkers) {
      const still = w.pause > 0;
      const key = still && w.idle ? w.idle : w.key;
      draw(fore, key, w.x, H - bankAt(w.x + widthOf(key, w.scale) / 2) + 2 * S, { frame: still ? 0 : t * w.fps, scale: w.scale, flip: w.dir < 0 });
    }
    paintSparks(fore, sparks);
    fore.restore();
    // The Training Ground's card is in front of the village: a short window brings the two together, and the card is to be read.
    if (card && card.width && fore.roundRect) {
      fore.save();
      fore.globalCompositeOperation = 'destination-out'; fore.fillStyle = '#000';
      fore.beginPath(); fore.roundRect(card.left, card.top, card.width, card.height, cardRound); fore.fill();
      fore.restore();
    }
    for (const f of flakes) {
      if (f.depth === 0) continue;
      fore.fillStyle = f.depth === 2 ? 'rgba(250, 252, 255, .95)' : 'rgba(236, 243, 255, .85)';
      fore.fillRect(Math.round(f.x), Math.round(f.y), f.size, f.size);
    }
  }

  /* ---- running it ---- */
  function size() {
    // A whole number of screen pixels per page pixel. At a display scale like
    // 125% a fractional ratio puts the edges of the 3-pixel columns between
    // screen pixels, and the snow shows as a comb of thin dark lines; drawn at
    // a whole ratio, the browser enlarges the rest without smoothing (the
    // canvases are image-rendering: pixelated), as pixel art should be.
    const ratio = clamp(Math.floor(host.devicePixelRatio || 1), 1, 2);
    // The room inside the scrollbar, which is what the canvases cover: sized by
    // the window, they were squeezed by its width and the snow slid off its edges.
    W = document.documentElement.clientWidth || host.innerWidth;
    H = document.documentElement.clientHeight || host.innerHeight;
    // The village is drawn small where it would stand in front of the writing: on a phone, and in a short window.
    S = W < 700 || H < 760 ? 2 : W < 900 || H < 860 ? 3 : 4;
    for (const [c, pen] of [[back, sky], [front, fore]]) {
      c.width = Math.round(W * ratio); c.height = Math.round(H * ratio);
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.imageSmoothingEnabled = false;
    }
    measure(clock());
    if (started) { makeFlakes(); buildVillage(); }
    room();
  }
  /** How tall the village stands, told to the page: a list of cards ends above it (style.css, --village). */
  function room() {
    const tall = !started || !active() ? 0
      : Math.max(...bank) + Math.max(...props.map(p => (pics[p.key] ? pics[p.key].h * p.scale : 0))) - 2 * S;
    document.documentElement.style.setProperty('--village', Math.ceil(tall) + 'px');
  }
  const clock = () => (host.performance ? host.performance.now() : Date.now());
  function still() {
    // Less motion: the snow already settled, the village standing, nothing falling.
    // Every edge is read afresh, so nothing sheds and no powder is left hanging.
    flakes = []; sleigh = null; crumbs = [];
    surfaces.clear();
    measure(clock());
    for (const s of surfaces.values()) s.stillAt = 0;
    measure(clock());
    for (const s of surfaces.values()) for (let c = 0; c < s.depth.length; c++) s.depth[c] = 3 + Math.sin(c * .35) * 1.2;
    paintSky(); paintFront();
  }
  /*
   * With less motion no frame follows the first, yet the page still moves: a
   * band opens under the pointer, the cards scroll. The still picture is drawn
   * again when that happens, once a frame at most.
   */
  let redraw = 0;
  function follow() {
    if (redraw || !less()) return;
    redraw = host.requestAnimationFrame(() => {
      redraw = 0;
      if (less() && started && active() && !document.body.classList.contains('training-open')) still();
    });
  }
  let measuredAt = 0;
  /** @param {number} now */
  function tick(now) {
    if (!(active() || leaving()) || less()) { frame = 0; sync(); return; }
    const dt = previous ? Math.min(.05, (now - previous) / 1000) : 0;
    previous = now;
    // Often enough to see a band open under the pointer as it happens.
    if (now - measuredAt > 120) { measuredAt = now; measure(now); }
    step(dt); paintSky(); paintFront();
    frame = host.requestAnimationFrame(tick);
  }
  let wasActive = false;
  function sync() {
    const live = active();
    // The map has just been opened over a running scene: everything sheds its
    // snow at once, and the scene stays to let it fall.
    if (wasActive && !live && shown() && mapOpen() && frame && !less()) {
      leavingUntil = clock() + LEAVE;
      for (const s of surfaces.values()) shake(s);
    }
    if (live) leavingUntil = 0;
    wasActive = live;
    const on = live || leaving();
    back.classList.toggle('winter-leaving', !live && on);
    front.classList.toggle('winter-leaving', !live && on);
    back.hidden = !on; front.hidden = !on;
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(!store.off()));
      toggle.hidden = document.body.dataset.page !== 'home';
    }
    if (!on) { room(); if (frame) host.cancelAnimationFrame(frame); frame = 0; previous = 0; return; }
    if (!started) { started = true; size(); }
    room();
    // Behind the Training Ground's glass the scene holds its last picture: a
    // moving village blurred again every frame flickered at the bottom of the
    // screen as the glass came up, and the fights in the layer need the time.
    if (document.body.classList.contains('training-open')) {
      if (frame) host.cancelAnimationFrame(frame);
      frame = 0; previous = 0;
      paintSky(); paintFront();
      return;
    }
    if (less()) { if (frame) host.cancelAnimationFrame(frame); frame = 0; still(); return; }
    // The still picture has no flakes in the air: they are let go again.
    if (!flakes.length) makeFlakes();
    if (!frame) { previous = 0; frame = host.requestAnimationFrame(tick); }
  }

  /** @param {any} event */
  function presentAt(event) {
    if (!active() || (event.target && event.target.closest && event.target.closest('button, a, input, select, textarea, [role="dialog"]'))) return;
    const y = event.clientY - below();
    for (const p of presents) {
      if (!p.landed) continue;
      const w = widthOf(p.key, p.scale), h = pics[p.key] ? pics[p.key].h * p.scale : 0;
      if (event.clientX >= p.x && event.clientX <= p.x + w && y >= p.y - h && y <= p.y) {
        burst(p.x + w / 2, p.y - h / 2, 22, true);
        presents.splice(presents.indexOf(p), 1);
        return;
      }
    }
  }

  function start() {
    // Sizing a canvas empties it; with reduced motion no frame follows to
    // repaint it, so the still picture is drawn again by sync().
    host.addEventListener('resize', () => { if (started) { size(); sync(); } });
    host.addEventListener('pointermove', (/** @type {any} */ e) => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
    host.addEventListener('pointerleave', () => { pointer.x = -1e4; });
    host.addEventListener('pointerdown', presentAt);
    host.addEventListener('scroll', () => { measuredAt = 0; follow(); }, { passive: true });
    document.addEventListener('visibilitychange', sync);
    host.addEventListener('hashchange', sync);
    if (reduced.addEventListener) reduced.addEventListener('change', sync);
    // With less motion the scene is drawn once: a note that takes its pictures
    // later, or a name its letters, would be left with the snow of its old edge.
    if (host.ResizeObserver) {
      const edges = new host.ResizeObserver(follow);
      for (const el of document.querySelectorAll('.news-bell, .home-card, .corner-button, .home-plate')) edges.observe(el);
      // A scrollbar coming or going changes the room without a resize of the window.
      new host.ResizeObserver(() => {
        if (started && document.documentElement.clientWidth !== W) { size(); sync(); }
      }).observe(document.documentElement);
    }
    // The bands' outlines are redrawn as one opens or closes.
    const wheel = document.getElementById('ringWheel');
    if (wheel) new host.MutationObserver(follow).observe(wheel, { subtree: true, attributes: true, attributeFilter: ['d'] });
    new host.MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-page', 'data-home'] });
    if (toggle) {
      toggle.addEventListener('click', () => {
        // Standing still, moving, away; without less motion asked for there is no still one.
        if (store.off()) store.set(false, false);
        else if (less()) store.set(false, true);
        else store.set(true, false);
        if (store.off()) { back.hidden = true; front.hidden = true; }
        sync();
      });
    }
    sync();
  }

  /* The pictures: inside the downloadable copy, else beside the page. */
  const bundled = host.ROTMG_BUNDLE && host.ROTMG_BUNDLE.winter;
  /** @param {{ pics: Record<string, Pic> }} data @param {string} src */
  const ready = (data, src) => {
    pics = data.pics || {};
    sheet.addEventListener('load', start, { once: true });
    sheet.src = src;
  };
  if (bundled) ready(bundled, bundled.sheet);
  else if (host.fetch) {
    host.fetch('assets/winter/winter.json').then((/** @type {any} */ r) => r.ok ? r.json() : null)
      .then((/** @type {any} */ data) => { if (data) ready(data, 'assets/winter/' + data.sheet); })
      .catch(() => {});
  }
})();
