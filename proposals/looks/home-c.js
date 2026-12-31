/*
 * "The Nexus": the hub of the game, seen from above. Eight rooms, one per tool,
 * laid with the game's own ground, walls and furniture; the character you play
 * stands in the middle, on the way up to the realm gate, which is the page's globe.
 * Each room is one of the page's own buttons, its name on the step of the room.
 * What is in a room lives: a little at rest, and all of it under the mouse, on
 * keyboard focus, or, on a phone, when the room is in the middle of the screen;
 * there nothing else waits for a finger: name and line are written, a press opens.
 * The sprites are home-nexus.png: name, [x, y, width, height of one, how many].
 */
(() => {
  'use strict';
  const SPRITES = {
    anvil: [80, 48, 16, 16, 4], archer: [496, 90, 8, 8, 4], armour: [272, 48, 16, 16, 1], astrolabe: [288, 48, 16, 16, 1], banner: [352, 48, 16, 16, 1],
    blade: [224, 48, 16, 16, 1], boards: [136, 98, 8, 8, 2], bolt: [240, 98, 8, 8, 1], books: [0, 48, 16, 16, 5], brazier: [64, 98, 8, 8, 3],
    brick: [168, 98, 8, 8, 2], bush: [88, 98, 8, 8, 3], candle: [208, 98, 8, 8, 1], carpet: [0, 64, 10, 10, 17], chest: [304, 48, 16, 16, 1],
    circle: [128, 0, 24, 24, 11], crier: [464, 90, 8, 8, 4], darkPlank: [280, 64, 10, 10, 4], desk: [320, 48, 16, 16, 1], dummy: [200, 98, 8, 8, 1],
    enchanter: [0, 32, 16, 16, 34], fame: [224, 98, 8, 8, 1], flowers: [432, 90, 8, 8, 4], food: [352, 90, 8, 8, 6], furnace: [400, 90, 8, 8, 4],
    gate: [0, 0, 32, 32, 4], dust: [144, 48, 16, 16, 3], grass: [460, 64, 10, 10, 2], greyTile: [390, 64, 10, 10, 3], jar: [336, 48, 16, 16, 1],
    knight: [32, 98, 8, 8, 4], lantern: [384, 48, 16, 16, 1], mage: [0, 98, 8, 8, 4], megaphone: [248, 98, 8, 8, 1], orb: [232, 98, 8, 8, 1],
    petGate: [216, 98, 8, 8, 1], plank: [240, 64, 10, 10, 4], pots: [184, 98, 8, 8, 2], purple: [320, 64, 10, 10, 4], rack1: [240, 48, 16, 16, 1],
    rack2: [256, 48, 16, 16, 1], red: [420, 64, 10, 10, 2], sand: [440, 64, 10, 10, 2], shade: [392, 0, 23, 23, 4], skin0: [0, 74, 16, 8, 10],
    skin1: [160, 74, 16, 8, 10], skin2: [160, 82, 16, 8, 7], skin3: [320, 74, 16, 8, 10], skin4: [0, 82, 16, 8, 10], skin5: [272, 82, 16, 8, 7],
    skin6: [384, 82, 16, 8, 7], skin7: [0, 90, 16, 8, 7], slab: [170, 64, 10, 10, 7], smith: [208, 48, 16, 16, 1], statue: [368, 48, 16, 16, 1],
    stone: [360, 64, 10, 10, 3], tailor: [192, 90, 8, 8, 7], things: [248, 90, 8, 8, 7], tree: [112, 98, 8, 8, 3], turtle: [112, 90, 16, 8, 5],
    winWall: [152, 98, 8, 8, 2], wizard: [304, 90, 8, 8, 6]
  };
  const T = 8;                                            // a tile of the game, in its own pixels
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), finger = matchMedia('(hover: none)');
  const tone = (level, alpha) => Look.tone('--g' + level, alpha);   // walls, dais and gate are drawn here: in the reader's greys
  const sheet = new Image(), ink = document.createElement('canvas'), white = document.createElement('canvas');
  const loaded = new Promise(done => {
    sheet.onload = () => {
      for (const [one, colour] of [[ink, '#000'], [white, '#fff']]) {   // the same sheet all black, for outlines, and all white, for a hit
        one.width = sheet.width; one.height = sheet.height; const g = one.getContext('2d');
        g.drawImage(sheet, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = colour; g.fillRect(0, 0, one.width, one.height);
      }
      done();
    };
    sheet.onerror = done; sheet.src = 'looks/home-nexus.png';
  });
  const dice = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v)), out = v => 1 - (1 - v) ** 3;
  let k = 4;                                              // screen pixels to a pixel of the game
  const snap = v => Math.round(v * k) / k;
  const cell = (g, name, i, x, y) => { const [sx, sy, w, h, n] = SPRITES[name]; g.drawImage(sheet, sx + (i % n) * w, sy, w, h, Math.round(x), Math.round(y), w, h); };
  /* Centred on cx, feet at foot, in the site's black line (web/outline.js). body: its own width, where the frame is wider for a blow. bare: drawn on the floor, no line. */
  function put(g, name, cx, foot, o = {}) {
    const [sx, sy, w, h, n] = SPRITES[name], s = o.s || 1, i = (((o.i || 0) | 0) % n + n) % n, body = o.body || w;
    g.save(); g.translate(snap(cx), snap(foot)); if (o.turn) g.rotate(o.turn); if (o.flip) g.scale(-1, 1);
    const at = (from, dx, dy) => g.drawImage(from, sx + i * w, sy, w, h, snap(-body * s / 2) + dx, -h * s + dy, w * s, h * s);
    if (o.shade !== 0) { g.fillStyle = 'rgb(0 0 0 / .3)'; const w = o.wide || body * s * .8; g.fillRect(snap(-w / 2), -1, snap(w), 2); }
    if (!o.bare) { const line = RealmOutline.screenPixels(k * s) / k; for (const [dx, dy] of [[line, 0], [-line, 0], [0, line], [0, -line]]) at(ink, dx, dy); }
    at(o.white ? white : sheet, 0, 0); g.restore();
  }
  const mid = (g, name, cx, cy, o) => put(g, name, cx, cy + SPRITES[name][3] * (o && o.s || 1) / 2, Object.assign({ shade: 0 }, o));
  function disc(g, x, y, r, colour) { g.fillStyle = colour; for (let v = Math.ceil(-r); v < r; v++) { const w = Math.round(Math.sqrt(Math.max(0, r * r - (v + .5) ** 2))); g.fillRect(Math.round(x) - w, Math.round(y) + v, w * 2, 1); } }
  const tiles = (g, W, from, to, pick) => { for (let y = from; y * T < to; y++) for (let x = 0; x * T < W; x++) { const [name, i] = pick(x, y); cell(g, name, i, x * T, y * T); } };
  function rug(g, x0, y0, w, h) {                         // the Enchanter's own carpet, by its nine kinds of tile
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y === 0 ? (x === 0 ? 0 : x === w - 1 ? 4 : 1 + x % 3) : y === h - 1 ? (x === 0 ? 11 : x === w - 1 ? 16 : 12 + x % 4) : x === 0 ? 5 : x === w - 1 ? -5 : 6 + (x + y) % 3;
      if (i >= 0) { cell(g, 'carpet', i, (x0 + x) * T, (y0 + y) * T); continue; }
      g.save(); g.translate((x0 + x + 1) * T, (y0 + y) * T); g.scale(-1, 1); cell(g, 'carpet', 5, 0, 0); g.restore();   // the client draws one side edge only
    }
  }
  function flame(g, x, y, t, seed) {                      // a candle's
    const f = Math.floor(t * 7 + seed) % 3; g.fillStyle = '#ffcf4a'; g.fillRect(x, y - (f === 1 ? 1 : 0), 1, f === 1 ? 2 : 1); g.fillStyle = '#fff3c4'; g.fillRect(x, y, 1, 1);
  }

  /*
   * What is in each room, in the game's pixels. W is its width, S where its floor ends (the step with the name),
   * cx and cy the middle of the floor. still() is laid once; live() is drawn over it, many times a second:
   * p goes from 0 to 1 as the room wakes, u is how long it has been awake, t the clock, me what it remembers.
   */
  const candles = (g, m) => { put(g, 'candle', 5, m.S - 2); put(g, 'candle', m.W - 5, m.S - 2); };
  const ROOMS = {
    index: {
      still(g, m, d) {
        tiles(g, m.W, 2, m.S, () => ['darkPlank', 1 + Math.floor(d() * 3)]);
        for (let x = 0; x * T < m.W; x++) { const [sx, sy] = SPRITES.books; g.drawImage(sheet, sx + (x % 5) * 16, sy, 8, 16, x * T, 0, 8, 16); }
        const wide = Math.floor(m.W / T) - 2, high = Math.max(3, Math.floor((m.S - 21) / T)); g.save(); g.translate((m.W - wide * T) / 2, Math.round(m.cy + 1 - high * T / 2)); rug(g, 0, 0, wide, high); g.restore();
        put(g, 'astrolabe', 9, 34); put(g, 'jar', m.W - 9, 33); candles(g, m);
      },
      live(g, m) {                                        // one of everything comes out of the book and turns round it
        for (const x of [5, m.W - 5]) flame(g, x - 1, m.S - 10, m.t, x);
        if (m.p < .02) return;
        for (const [r, a] of [[27, .07], [20, .09], [13, .12]]) disc(g, m.cx, m.cy, r * m.p, `rgb(255 214 110 / ${a * m.p})`);
        const rx = m.W / 2 - 7, ry = Math.min(24, (m.S - 16) / 2 - 5);
        for (let i = 0; i < 7; i++) {
          const e = out(clamp(m.u * 2.2 - i * .16)) * m.p, a = i / 7 * Math.PI * 2 + m.u * .7 - 1.5; if (e < .06) continue;
          mid(g, 'things', m.cx + Math.cos(a) * rx * e, m.cy - 1 + Math.sin(a) * ry * e, { i, s: e > .45 ? 1 : .5 });
        }
      }
    },
    enchant: {
      still(g, m, d) {
        tiles(g, m.W, 2, m.S, () => ['purple', Math.floor(d() * 4)]); tiles(g, m.W, 0, 16, x => ['winWall', x % 2]);
        put(g, 'desk', 10, 33); put(g, 'chest', m.W - 10, 32); candles(g, m);
      },
      live(g, m) {                                        // the Enchanter lights the circle, and the three dusts gather round the blade
        for (const x of [5, m.W - 5]) flame(g, x - 1, m.S - 10, m.t, x);
        const z = m.tall ? 2 : 1, x = m.cx + (m.tall ? 3 : 5), y = m.cy + (m.tall ? -4 : 3), lit = m.p > .3 ? [2, 6, 7, 8, 9, 8, 7, 6][Math.floor(m.u * 8) % 8] : [0, 0, 1, 0][Math.floor(m.t * 1.4) % 4];
        for (const wx of [0, 1, 2, 3, 4, 5, 6, 7, 8]) if (m.p > .02 && wx * T < m.W) { g.fillStyle = `rgb(120 200 255 / ${.28 * m.p})`; g.fillRect(wx * T + 2, 2, 4, 5); g.fillRect(wx * T + 2, 10, 4, 5); }
        mid(g, 'circle', x, y, { i: lit, s: z, bare: true });
        if (m.p > .02) for (const [r, a] of [[17, .1], [12, .14]]) disc(g, x, y, r * z * .92, `rgb(170 235 255 / ${a * m.p})`);
        const cast = Math.floor(m.u * 11); put(g, 'enchanter', m.tall ? 15 : 9, m.tall ? m.S - 5 : m.cy + 11, { s: z, wide: 9 * z, i: m.p > .3 ? (cast < 17 ? cast : 6 + cast % 11) : 19 + Math.floor(m.t * 5) % 15 });
        if (m.p < .05) return;
        const s = m.tall ? 1 : Math.ceil(k / 2) / k, far = m.tall ? 1.35 : 1;
        for (let i = 0; i < 3; i++) { const e = out(clamp(m.u * 2 - .3 - i * .3)) * m.p, a = i * Math.PI * 2 / 3 + m.u * 1.1; if (e > .1) mid(g, 'dust', x + Math.cos(a) * 17 * far * e, y - 5 + Math.sin(a) * 12 * far * e, { i, s }); }
        mid(g, 'blade', x, y - 6 * m.p + Math.sin(m.t * 3));
      }
    },
    skins: {
      still(g, m, d) {
        tiles(g, m.W, 2, m.S, () => ['plank', Math.floor(d() * 4)]); tiles(g, m.W, 0, 16, (x, y) => y ? ['tailor', x] : ['darkPlank', 0]);
        put(g, 'armour', 8, 33); put(g, 'armour', m.W - 8, 33);
      },
      live(g, m, me) {                                    // they walk past one after another, and strike as they cross the middle
        const s = m.tall ? 4 : 3, gap = Math.round(m.W / 2) + 6 * s, was = me.x || 0;
        if (me.go || m.on) { me.x = was + m.dt * (m.on ? 30 : 22); if (!m.on && Math.floor(me.x / gap) > Math.floor(was / gap)) { me.x = Math.floor(me.x / gap) * gap; me.go = false; me.next = m.t + 4; } }
        else if (m.t > (me.next || (me.next = m.t + 3))) me.go = true;
        const x = me.x || 0, foot = m.cy + 5 * s;
        for (let i = Math.floor(x / gap) - 1; i <= Math.floor(x / gap) + 2; i++) {
          const at = x - i * gap; if (Math.abs(at) > m.W / 2 + 6 * s) continue;
          const who = ((i % 8) + 8) % 8, walks = [4, 4, 3, 4, 4, 3, 3, 3][who], blows = SPRITES['skin' + who][4] - 2 - walks, moving = me.go || m.on;
          const f = !moving ? 0 : Math.abs(at) < 8 && m.on ? 1 + walks + Math.min(blows - 1, Math.floor((at + 8) / 16 * blows)) : 1 + Math.floor(m.t * 8) % walks;
          put(g, 'skin' + who, m.cx + at, foot, { s, i: f, body: 8 });
        }
      }
    },
    theory: {
      still(g, m) {
        tiles(g, m.W, 2, m.S, (x, y) => ['greyTile', (x + y) % 2 ? 2 : 0]); tiles(g, m.W, 0, 16, (x, y) => ['brick', (x * 3 + y) % 2]);
        cell(g, 'furnace', 2, 8, 8); cell(g, 'furnace', 3, m.W - 16, 8); put(g, 'rack1', 9, 35); put(g, 'rack2', m.W - 9, 35); put(g, 'pots', 6, m.S - 2); if (m.tall) { put(g, 'pots', m.W - 6, m.S - 2, { i: 1 }); put(g, 'chest', m.W - 19, m.S - 2); }
      },
      live(g, m) {                                        // the smith hits the iron three times, and the blade comes off the anvil
        const x = m.cx - 3, foot = m.cy + 15, round = m.u % 2.8, blows = [.35, .85, 1.35], hit = blows.findIndex(b => round >= b - .16 && round < b + .12), on = m.p > .4;
        const glow = m.p * (.75 + .25 * Math.sin(m.t * 17));
        for (const fx of [8, m.W - 16]) { g.fillStyle = `rgb(255 150 40 / ${.5 * glow})`; g.fillRect(fx + 2, 11, 4, 5); g.fillStyle = `rgb(255 120 30 / ${.16 * glow})`; g.fillRect(fx - 1, 16, 10, 5); g.fillRect(fx + 1, 21, 6, 4); }
        if (on) { disc(g, x, foot - 18, 13 + Math.sin(m.t * 9), `rgb(70 170 255 / ${.16 * m.p})`); disc(g, x, foot - 18, 8, `rgb(150 220 255 / ${.2 * m.p})`); }
        put(g, 'anvil', x, foot, { s: 2, wide: 20, i: Math.floor(m.t * (on ? 12 : 5)) });
        put(g, 'smith', x + (on && hit >= 0 ? 14 : 18), foot + 1 - (on && hit < 0 && round < 1.35 ? 2 : 0), { s: 2, wide: 14 });
        if (!on) return;
        for (const b of blows) { const age = round - b; if (age < 0 || age > .5) continue;
          for (let i = 0; i < 12; i++) { const a = -Math.PI * (.08 + .84 * i / 11), v = 34 + (i * 7 % 5) * 7; g.fillStyle = age < .12 ? '#fff' : i % 3 ? '#ffb43c' : '#8fe0ff'; g.fillRect(snap(x + Math.cos(a) * v * age), snap(foot - 8 + Math.sin(a) * v * age + 70 * age * age), 1, 1); } }
        if (round > 1.5) { const e = clamp((round - 1.5) * 1.6); mid(g, 'blade', x, foot - 10 - 16 * out(e), { white: round < 1.75 }); }
      }
    },
    training: {
      still(g, m) {
        tiles(g, m.W, 2, m.S, (x, y) => ['sand', Math.hypot(x * T + 4 - m.cx, (y * T + 4 - m.cy) * 1.1) < 21 ? 1 : 0]); g.fillStyle = 'rgb(70 48 20 / .42)'; g.fillRect(0, 16, m.W, m.S);
        tiles(g, m.W, 0, 16, (x, y) => ['brick', (x + y) % 2]);
        for (const x of [6, m.W - 6]) { put(g, 'dummy', x, 29); put(g, 'dummy', x, m.S - 3); }
      },
      live(g, m) {                                        // the wizard strafes and fires, the boss answers in fans of five
        const big = m.tall ? 2 : 1, by = 17 + 11.5 * big + (big > 1 ? 0 : 1), foot = m.S - 3, span = m.W / 2 - 13, on = m.p > .4;
        const xAt = u => m.cx + Math.sin(Math.max(0, u) * 2.1) * span, x = on ? xAt(m.u) : m.cx; let hurt = false; const shots = [];
        if (on) for (let n = Math.max(0, Math.floor((m.u - 1.2) / .28)); n * .28 <= m.u; n++) { const age = m.u - n * .28, fx = xAt(n * .28), y = foot - 17 - age * 62; if (Math.abs(fx - m.cx) < 9 * big && y < by) { if (y > by - 7) hurt = true; continue; } if (y > 19) shots.push([fx, y]); }
        if (on) disc(g, m.cx, by, 14 * big, 'rgb(255 255 255 / .1)');
        mid(g, 'shade', m.cx, by, { s: big, i: Math.floor(m.t * (on ? 9 : 6)), white: hurt });
        if (on) for (let n = Math.max(0, Math.floor(m.u / 1.1) - 2); n * 1.1 <= m.u; n++) { const age = m.u - n * 1.1 - .3; if (age < 0) continue;
          for (let i = -2; i <= 2; i++) { const a = Math.PI / 2 + i * .6 + (n % 2 ? .3 : 0), r = 7 + age * 32, sx = m.cx + Math.cos(a) * r, sy = by + Math.sin(a) * r; if (sy < m.S + 4 && sx > -4 && sx < m.W + 4) mid(g, 'orb', sx, sy, { turn: 0, i: 0 }); } }
        for (const [sx, sy] of shots) mid(g, 'bolt', sx, sy);
        put(g, 'wizard', x, foot, { s: 2, i: on ? (m.u % .28 < .14 ? 5 : 1 + Math.floor(m.t * 8) % 3) : 0 });
      }
    },
    fame: {
      still(g, m) {
        tiles(g, m.W, 2, m.S, (x, y) => ['red', (x + y) % 2]); tiles(g, m.W, 0, 16, () => ['stone', 1]);
        if (!m.tall) { put(g, 'statue', 8, 36); put(g, 'statue', m.W - 8, 36); }
      },
      live(g, m) {                                        // the portal opens and pays in fame
        const z = m.tall ? 2 : 1, foot = m.cy + 17 * z - (m.tall ? 5 : 0), [sx, sy, w, h] = SPRITES.banner;
        for (const [bx, s] of [[8, 0], [m.W - 8, 2]]) for (const from of [ink, sheet]) for (const [dx, dy] of from === ink ? [[1 / k, 0], [-1 / k, 0], [0, 1 / k], [0, -1 / k]] : [[0, 0]]) for (let r = 0; r < h; r += 2) g.drawImage(from, sx, sy + r, w, 2, bx - 8 + dx + (r > 4 ? snap(Math.sin(m.t * 5 + r * .5 + s) * m.p * (r / 14)) : 0), 1 + r + dy, w, 2);
        if (m.p > .02) { g.fillStyle = `rgb(90 180 255 / ${.16 * m.p})`; for (let r = 0; foot - 3 + r * 2 < m.S; r++) g.fillRect(m.cx - 7 * z - r * 2, foot - 3 + r * 2, 14 * z + r * 4, 2); }
        put(g, 'gate', m.cx, foot, { s: z, i: Math.floor(m.t * (m.p > .4 ? 10 : 4)) });
        if (m.p > .02) disc(g, m.cx, foot - 8 * z, 8 * z, `rgb(190 235 255 / ${(.22 + .1 * Math.sin(m.t * 8)) * m.p})`);
        put(g, 'brazier', 6, m.S - 2, { i: Math.floor(m.t * 7) }); put(g, 'brazier', m.W - 6, m.S - 2, { i: Math.floor(m.t * 7) + 1 });
        if (m.p > .4) for (let n = Math.max(0, Math.floor((m.u - 1.5) / .15)); n * .15 <= m.u; n++) { const age = m.u - n * .15 - .1; if (age < 0) continue;
          const vx = (n % 2 ? 1 : -1) * (13 + (n * 7 % 5) * 5), x = m.cx + vx * age, y = foot - 9 * z - 62 * age + 76 * age * age; if (y < m.S - 4 && Math.abs(x - m.cx) < m.W / 2 - 3) mid(g, 'fame', x, y); }
      }
    },
    news: {
      still(g, m, d) {
        tiles(g, m.W, 2, m.S, () => ['slab', Math.floor(d() * 7)]); tiles(g, m.W, 0, 16, (x, y) => y && x % 2 ? ['boards', x % 4 === 1 ? 1 : 0] : ['darkPlank', 0]);
        put(g, 'lantern', 8, 34); put(g, 'lantern', m.W - 8, 34); put(g, 'chest', 10, m.S - 2);
      },
      live(g, m) {                                        // the crier calls it out; the season's own pieces (the page's) hop
        for (const x of [8, m.W - 8]) { if (m.p > .02) disc(g, x, 28, 9 + Math.sin(m.t * 6 + x), `rgb(255 220 120 / ${.16 * m.p})`); g.fillStyle = Math.floor(m.t * 6 + x) % 3 ? '#ffe9a0' : '#ffcf4a'; g.fillRect(x - 1, 28, 2, 2); }
        const hop = m.p > .4 && m.t * 2.4 % 1 < .5 ? 2 : 0, x = m.W - 12, foot = m.S - 2 - hop;
        put(g, 'crier', x, foot, { s: 2, i: m.p > .4 ? Math.floor(m.t * 8) : 0, flip: true }); put(g, 'megaphone', x - 11, foot - 6, { shade: 0, flip: true });
        if (m.p > .4) for (let i = 0; i < 3; i++) { const e = (m.t * 1.6 + i / 3) % 1; g.fillStyle = `rgb(255 243 208 / ${(1 - e) * .9})`; const r = 3 + e * 12, lx = x - 16; for (let a = -.6; a <= .61; a += .15) g.fillRect(snap(lx - Math.cos(a) * r), snap(foot - 10 + Math.sin(a) * r), 1, 1); }
      }
    },
    pets: {
      still(g, m, d) {
        g.fillStyle = '#14200f'; g.fillRect(0, 0, m.W, 16); tiles(g, m.W, 2, m.S, () => ['grass', d() > .9 ? 1 : 0]);
        for (let x = 0; x * T < m.W; x++) cell(g, 'tree', x % 2, x * T, 7);
        for (let i = 0; i < 9; i++) cell(g, 'flowers', i, d() * (m.W - T), 18 + d() * (m.S - 30));
        put(g, 'petGate', 8, 32); put(g, 'tree', m.W - 7, 32); put(g, 'bush', 6, m.S - 1, { i: 1 }); put(g, 'bush', m.W - 6, m.S - 1, { i: 2 });
      },
      live(g, m, me) {                                    // it walks to its food, eats, and the fame goes up
        const s = m.tall ? 4 : 3, foot = m.cy + 5 * s, reach = m.W / 2 - 4 * s - 1;
        if (me.x === undefined) Object.assign(me, { x: 0, to: 1, n: 0, ate: -9 });
        let eating = m.t - me.ate < .55; const target = m.on ? me.to * reach : 0, d = target - me.x; let step = 0;
        if (!eating && Math.abs(d) > .6) { step = Math.sign(d) * Math.min(Math.abs(d), m.dt * 26); me.x += step; me.left = d < 0; }
        else if (m.on && !eating && Math.abs(d) <= .6) { me.ate = m.t; me.n++; me.to = -me.to; eating = true; }
        if (m.on || eating) { const side = eating ? -me.to : me.to, f = eating ? me.n - 1 : me.n; if (!eating || m.t - me.ate < .25) put(g, 'food', m.cx + side * (m.W / 2 - 5), foot - 1, { i: f }); }
        put(g, 'turtle', m.cx + me.x, foot, { s, body: 8, flip: me.left, i: eating ? 3 + (m.t - me.ate < .3 ? 1 : 0) : step ? 1 + Math.floor(m.t * 7) % 2 : 0 });
        const up = m.t - me.ate; if (up > .25 && up < 1.3) mid(g, 'fame', m.cx + me.x, foot - 9 * s + 1 - out((up - .25) / 1.05) * 9);
      }
    }
  };
  // Where each stands: column 0..3 from the left, row 0 or 1.
  const TOOLS = [
    { go: 'index', at: '.ring-item[data-go="index"]', x: 0, y: 0 }, { go: 'enchant', at: '.ring-item[data-go="enchant"]', x: 1, y: 0 },
    { go: 'skins', at: '.ring-item[data-go="skins"]', x: 0, y: 1 }, { go: 'theory', at: '.ring-item[data-go="theory"]', x: 1, y: 1 },
    { go: 'training', at: 'a.training-entry', x: 2, y: 0 }, { go: 'fame', at: '.ring-item[data-go="fame"]', x: 3, y: 0 },
    { go: 'news', at: '.news-bell', x: 2, y: 1, name: 'What’s New' }, { go: 'pets', at: '.ring-item[data-go="pets"]', x: 3, y: 1 }
  ];

  const wheel = () => document.body.dataset.ring === 'wheel' && document.body.dataset.home === 'ring';
  const away = () => document.body.matches('.ring-away, .globe-wide');
  let plan = null, base = null, square = null, last = '';
  const yard = { dais: null, lamps: [], left: 0 };        // what ground() laid on the square, for what moves on it
  /* The village's height breathes by a pixel as its people walk: only a real change moves the page (and shakes the snow off). */
  let tall = 0; const steady = v => (Math.abs(v - tall) > 7 ? tall = v : tall);
  function measure() {
    const W = innerWidth, H = innerHeight, village = steady(parseFloat(document.documentElement.style.getPropertyValue('--village')) || 0);
    k = wheel() ? Math.max(2, Math.round(Math.min(W / 360, H / 225))) : 3;
    const t = T * k, cols = Math.ceil(W / t);
    const mid = Math.max(11, cols % 2 ? 11 : 12), C = Math.floor((cols - mid - 6) / 4), centre = cols - 6 - C * 4;
    const x0 = Math.round((W - cols * t) / 2), y0 = Math.round(1.75 * t);
    // Two rows of rooms: a line of wall tops, two of wall, and the floor; then the front wall.
    const F = Math.max(6, Math.floor(((H - village + t * .5 - y0) / t - 7) / 2)), R = F + 2;
    const xs = [1, 2 + C, 4 + C * 2 + centre, 5 + C * 3 + centre].map(c => x0 + c * t);
    const gate = Math.min(centre * t, 11 * t), D = Math.round((gate / k - 14) / 2) * 2 * k;
    const wide = wheel() ? C * t : 180, step = Math.ceil((wide < 210 ? 78 : wide < 260 ? 84 : 92) / k);    // the step that carries the name
    const cy = Math.round(k * 3 + (D + 14 * k) / 2), foot = y0 + 2 * (R + 1) * t, sign = cy + D / 2 + 8 * k;
    plan = { W, H, village, k, t, cols, C, R, F, centre, x0, y0, xs, ys: [y0 + t, y0 + t * (2 + R)], cx: W / 2, cy, D, gate, step, foot, sign };
    // The character in the middle of what is left under the gate: as large as it can be without a hole round it.
    const plate = document.getElementById('homeHero'), someone = plate && plate.querySelector('.roster-look'), high = plate ? plate.offsetHeight : 90, from = sign + 66;
    const zoom = Math.max(2, Math.min(k * 1.25, Math.floor((foot - from - high) * .5 / 32 * 4) / 4)), crew = Math.min(3, Math.max(2, Math.floor(zoom * 4 / k))), hero = someone ? zoom * 32 : k * 8 * crew, front = Math.round(k * 7);
    const spare = Math.max(0, foot - from - hero - front - high);
    Object.assign(plan, { zoom, crew, feet: Math.round((from + spare * .5 + hero) / k) * k, plateAt: 0, someone: Boolean(someone) }); plan.plateAt = plan.feet + front;
  }

  /* ---- the walls between the rooms, the way in, the gate ---- */
  function ground() {
    const { W, H, t, cols, C, R, centre, x0, y0, cx, cy, D } = plan, d = dice(5);
    const w = Math.ceil(W / k) + 1, h = Math.ceil(H / k) + 1, g = base.getContext('2d');
    base.width = w * k; base.height = h * k; base.style.width = w * k + 'px'; base.style.height = h * k + 'px'; g.setTransform(k, 0, 0, k, 0, 0); g.imageSmoothingEnabled = false;   // in the screen's pixels, for the black line round what stands there
    g.fillStyle = tone(12); g.fillRect(0, 0, w, h);
    const X = x0 / k, Y = y0 / k, total = 2 * (R + 1), at = (c, r) => [X + c * T, Y + r * T];
    const left = 1 + 2 * C + 1, right = left + 1 + centre;            // the two inner walls
    // The square: castle stone, and the carpet up to the gate.
    for (let r = 0; r <= total + 4; r++) for (let c = left + 1; c < right; c++) cell(g, 'stone', (c + r) % 2, ...at(c, r));
    const cw = centre % 2 ? 5 : 6, c0 = left + 1 + (centre - cw) / 2;
    g.save(); g.translate(X, Y); rug(g, c0, Math.max(3, Math.round((cy + D / 2 - y0) / t) - 1), cw, total + 8); g.restore();
    // Wall tops: a course along each row of rooms and a line between two rooms, open on the square where there is a door.
    const top = (c, r) => { const [x, y] = at(c, r); g.fillStyle = tone(40); g.fillRect(x, y, T, T); g.fillStyle = tone(52); g.fillRect(x, y, T, 1); g.fillStyle = tone(28); g.fillRect(x, y + T - 1, T, 1); if ((c * 7 + r * 3) % 4 === 0) { g.fillStyle = tone(46); g.fillRect(x + 2, y + 3, 3, 1); } };
    const wallFace = (c, r) => { const [x, y] = at(c, r); cell(g, 'brick', (c + r) % 2, x, y); g.fillStyle = tone(8, .35); g.fillRect(x, y, T, T); };
    const outer = c => c <= left || c >= right;
    for (let c = 0; c < cols; c++) if (outer(c)) { top(c, 0); top(c, R + 1); top(c, total); wallFace(c, total + 1); wallFace(c, total + 2); }
    for (const c of [0, 1 + C, left, right, right + 1 + C, cols - 1]) for (let r = 0; r <= total; r++) {
      const door = (c === left || c === right) && [0, R + 1].some(y => r >= y + 4 && r <= y + 6);
      const inside = (c === 1 + C || c === right + 1 + C) && [0, R + 1].some(y => r >= y + 4 && r <= y + 6);
      if (!door && !inside) top(c, r); else { cell(g, 'stone', 0, ...at(c, r)); if ((r - 4) % (R + 1) === 0) wallFace(c, r); }
    }
    for (let c = left + 1; c < right; c++) if (c < c0 || c >= c0 + cw) { top(c, total); wallFace(c, total + 1); wallFace(c, total + 2); }
    for (let c = 0; c < cols; c++) if (outer(c) || c < c0 || c >= c0 + cw) for (let r = total + 3; r < total + 12; r++) { const [x, y] = at(c, r); cell(g, 'slab', Math.floor(d() * 7), x, y); g.fillStyle = tone(8, .5); g.fillRect(x, y, T, T); }
    // The dais the character stands on, and lanterns along the carpet.
    const gx = cx / k, gy = cy / k, dy = plan.feet / k - 1, rx = Math.min(centre * T / 2 - 6, 34), ry = Math.round(rx * .36);
    for (const [grow, drop, level] of [[2, 4, 12], [1, 3, 40], [1, 0, 12], [0, 0, 145], [-1, 0, 90], [-5, 0, 52], [-6, 0, 77]]) {
      g.fillStyle = tone(level); const a = rx + grow, b = ry + grow * .7; for (let y = Math.ceil(-b); y < b; y++) { const s = Math.round(a * Math.sqrt(Math.max(0, 1 - ((y + .5) / b) ** 2))); g.fillRect(Math.round(gx) - s, Math.round(dy + y + drop), s * 2, 1); }
    }
    yard.dais = { x: gx, y: dy, rx, ry }; yard.lamps = [];
    for (const y of [(plan.sign + 66) / k + 12, plan.foot / k - 6]) for (const s of [-1, 1]) { const x = Math.round(gx + s * (centre * T / 2 - 8)); put(g, 'lantern', x, Math.round(y + 8)); yard.lamps.push([x, Math.round(y + 8)]); }
    // The gate: a ring of cut stones, in the game's pixels, open on the world.
    const ri = D / k / 2, ro = ri + 7, shade = [110, 90, 77, 110];
    for (let y = Math.floor(gy - ro - 1); y <= gy + ro + 1; y++) for (let x = Math.floor(gx - ro - 1); x <= gx + ro + 1; x++) {
      const dx = x + .5 - gx, dy = y + .5 - gy, r = Math.hypot(dx, dy); if (r > ro + 1) continue;
      if (r < ri) { g.clearRect(x, y, 1, 1); continue; }
      const a = (Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI) * 28, stone = Math.floor(a), joint = (a - stone) * r * 2 * Math.PI / 28 < 1;
      g.fillStyle = tone(r > ro ? 12 : r < ri + 1 ? 20 : joint ? 40 : r > ro - 1 ? 145 : r < ri + 2 ? 52 : shade[(stone * 5) % 4]); g.fillRect(x, y, 1, 1);
    }
  }
  /* What moves on the square: the stones of the gate, the dais, the lanterns; and, with no character yet, three who wait for one. */
  const SQUARE = {
    live(g, m) {
      const { D } = plan, { dais } = yard, gx = m.cx, gy = plan.cy / k, r = D / k / 2 + 4;
      for (let i = 0; i < 16; i++) {
        const a = (i + .5) / 16 * Math.PI * 2, x = Math.round(gx + Math.cos(a) * r), y = Math.round(gy + Math.sin(a) * r), always = i % 4 === 1;
        const lit = Math.max(always ? .75 : 0, m.gate * (.45 + .55 * clamp(1 - (((m.t * 9 - i) % 16 + 16) % 16) / 7)));
        g.fillStyle = tone(17); g.fillRect(x - 2, y - 2, 4, 4); if (lit < .03) continue;
        g.fillStyle = Look.tone('--c', lit); g.fillRect(x - 2, y - 2, 4, 4); g.fillStyle = Look.tone('--c-pale', lit); g.fillRect(x - 1, y - 1, 2, 2);
      }
      if (m.gate > .02) { g.strokeStyle = Look.tone('--c-pale', .75 * m.gate); g.lineWidth = 1; g.beginPath(); g.arc(gx, gy, r - 3.6, 0, 7); g.stroke(); }
      for (const [i, [x, y]] of yard.lamps.entries()) { disc(g, x - yard.left / k, y - 6, 9 + (Math.floor(m.t * 5 + i) % 3 === 0 ? 1 : 0), 'rgb(255 214 120 / .10)'); g.fillStyle = Math.floor(m.t * 6 + i * 2) % 3 ? '#fff3c4' : '#ffcf4a'; g.fillRect(x - yard.left / k - 1, y - 6, 2, 2); }
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2 + m.t * m.hero * .5, x = Math.round(gx + Math.cos(a) * (dais.rx - 3)), y = Math.round(dais.y + Math.sin(a) * (dais.ry - 2)); if (m.hero < .02) break;
        g.fillStyle = Look.tone('--c', m.hero); g.fillRect(x - 1, y - 1, 2, 2);
      }
      if (plan.someone) return;
      const s = plan.crew, step = m.hero > .4 ? 1 + Math.floor(m.t * 7) % 3 : 0;
      ['archer', 'mage', 'knight'].forEach((who, i) => put(g, who, gx + (i - 1) * 9.5 * s, dais.y + (i === 1 ? 4 : 0), { s, i: step }));
    }
  };

  /* ---- waking ---- */
  const rooms = [], spot = { p: 0, gate: 0, hero: 0, on: false };
  let frame = 0, clock = 0, drawn = 0;
  const standing = () => !document.hidden && document.body.dataset.page === 'home' && !away() && plan;
  function show(room, now, dt) {
    const g = room.life.getContext('2d'), M = room.box; if (!M || !room.life.width) return;
    const on = room.on || room.near; if (on && !room.was) room.u = 0; room.was = on;
    room.p = calm.matches ? Number(on) : clamp(room.p + (on ? 1 : -1) * dt * 4); room.u = calm.matches ? 1.62 : (room.u || 0) + dt;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, room.life.width, room.life.height); g.setTransform(k, 0, 0, k, 0, 0); g.imageSmoothingEnabled = false;
    ROOMS[room.go].live(g, Object.assign({}, M, { t: now, dt, p: room.p, u: room.u, on: on && !calm.matches }), room.mind); room.at = now;
  }
  function showSquare(now, dt) {
    if (!wheel() || !square || !square.width) return;
    const ease = (key, on) => { spot[key] = calm.matches ? Number(on) : clamp(spot[key] + (on ? 1 : -1) * dt * 4); };
    ease('gate', lit(document.getElementById('ringCore'))); ease('hero', lit(document.getElementById('homeHero')));
    const g = square.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, square.width, square.height); g.setTransform(k, 0, 0, k, 0, 0); g.imageSmoothingEnabled = false;
    SQUARE.live(g, { t: now, cx: (plan.cx - yard.left) / k, gate: spot.gate, hero: spot.hero }); spot.at = now;
  }
  const lit = el => Boolean(el) && el.matches(finger.matches ? ':focus-visible' : ':hover, :focus-visible');
  function tick(ms) {
    frame = 0; if (!standing() || calm.matches) return;
    const now = ms / 1000; if (now - drawn >= .038) {
      if (!wheel() && now - clock > .3) { clock = now; nearest(); }
      drawn = now;
      for (const room of rooms) { const busy = room.on || room.near || room.p > 0 || room.mind.go; if (busy || now - (room.at || 0) > .13) show(room, now, Math.min(.1, now - (room.at || now))); }
      if (lit(document.getElementById('ringCore')) || lit(document.getElementById('homeHero')) || spot.gate || spot.hero || now - (spot.at || 0) > .15) showSquare(now, Math.min(.1, now - (spot.at || now)));
    }
    frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (!standing()) return;
    if (calm.matches) { for (const room of rooms) show(room, .4, 0); showSquare(.4, 0); return; }
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function nearest() {                                    // no mouse on a phone: the room in the middle of the screen is the one awake
    let best = null, away = innerHeight * .42;
    for (const room of rooms) { const b = room.el.getBoundingClientRect(), d = Math.abs(b.top + b.height / 2 - innerHeight * .5) + (b.left > innerWidth / 3 ? 1 : 0); if (d < away) { away = d; best = room; } }
    const row = best && best.el.getBoundingClientRect().top; for (const room of rooms) room.near = Boolean(best) && Math.abs(room.el.getBoundingClientRect().top - row) < 4;
  }

  function dress() {
    for (const tool of TOOLS) {
      const el = document.querySelector(tool.at); if (!el) continue;
      if (!el.classList.contains('lk-room')) {
        el.classList.add('lk-room'); el.dataset.room = tool.go;
        const floor = document.createElement('canvas'), life = document.createElement('canvas'); floor.className = 'lk-floor'; life.className = 'lk-life';
        for (const c of [life, floor]) { c.setAttribute('aria-hidden', 'true'); el.prepend(c); }
        const room = { go: tool.go, el, floor, life, p: 0, mind: {}, over: false }; rooms.push(room);
        const say = () => { room.on = room.over && !finger.matches && wheel() || el.matches(':focus-visible'); el.classList.toggle('lk-on', room.on); document.body.classList.toggle('lk-busy', rooms.some(r => r.on)); wake(); };
        el.addEventListener('pointerenter', () => { room.over = true; say(); }); el.addEventListener('pointerleave', () => { room.over = false; say(); });
        el.addEventListener('focus', say); el.addEventListener('blur', say);
        if (tool.name) {                                  // the bell says the season; its own name goes over it, and its dot beside the name
          const name = Look.el('<b class="lk-name">' + tool.name + '</b>'), dot = el.querySelector('.news-bell-dot'); el.querySelector('.news-bell-words').prepend(name); if (dot) name.append(dot);
        }
      }
      if (tool.go === 'news') for (const piece of el.querySelectorAll('.news-bell-art > *')) piece.style.filter = RealmOutline.filter(5);
      // Two facts, two lines: the page joins them with a dot.
      const line = el.querySelector('.s.is-mine'); if (line) for (const node of [...line.childNodes]) if (node.nodeType === 3 && node.data.includes('\u00b7')) { node.data = node.data.replace(/\s*\u00b7\s*/, ' '); line.insertBefore(document.createElement('br'), node.nextSibling); }
      const room = rooms.find(r => r.go === tool.go), onMap = wheel(), s = el.style;
      if (onMap) { s.setProperty('--x', plan.xs[tool.x] + 'px'); s.setProperty('--y', plan.ys[tool.y] + 'px'); s.setProperty('--w', plan.C * plan.t + 'px'); s.setProperty('--h', plan.R * plan.t + 'px'); }
      const W = onMap ? plan.C * T : Math.ceil(el.clientWidth / k), H = onMap ? plan.R * T : Math.ceil(el.clientHeight / k), S = (onMap ? H : Math.floor(el.clientHeight / k)) - plan.step, key = [k, W, H, S].join();
      if (!W || room.key === key) continue; room.key = key;
      room.box = { W, S, cx: W / 2, cy: 16 + (S - 16) / 2, tall: S - 16 > 60 && W > 60 }; el.classList.toggle('lk-tall', room.box.tall); s.setProperty('--cy', room.box.cy * k + 'px'); s.setProperty('--rh', (onMap ? H * k : el.clientHeight) + 'px');
      room.floor.width = W * k; room.floor.height = H * k; room.life.width = W * k; room.life.height = S * k;
      for (const [c, high] of [[room.floor, H], [room.life, S]]) { c.style.width = W * k + 'px'; c.style.height = high * k + 'px'; }
      const g = room.floor.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.imageSmoothingEnabled = false; ROOMS[tool.go].still(g, room.box, dice(tool.go.length * 97 + 3));
      g.fillStyle = 'rgb(0 0 0 / .38)'; g.fillRect(0, 16, W, 2);
    }
  }

  const NS = 'http://www.w3.org/2000/svg';
  function ledges() {                                     // snow on the tops of the walls
    const svg = document.getElementById('ringWheel'); if (!svg) return;
    let g = svg.querySelector('.lk-ledges');
    if (!g) { g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'ring-seg lk-ledges'); svg.append(g); }
    const { x0, t, C, R, centre, y0, W } = plan, left = x0 + (2 * C + 3) * t, right = left + centre * t, rows = [y0, y0 + (R + 1) * t, y0 + 2 * (R + 1) * t];
    g.replaceChildren(...rows.flatMap(y => [[Math.max(0, x0), left], [right, W]].map(([a, b]) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', 'face'); p.setAttribute('d', `M${a} ${y + 1}H${b}v14H${a}Z`); return p; })));
  }

  /* The page's own globe, behind the gate; it comes nearer under the mouse. */
  let near = false;
  function hold(globe) {
    const inside = globe.contentWindow; if (!inside || inside.__lk) return; inside.__lk = true;
    const post = inside.postMessage.bind(inside);
    inside.postMessage = (what, ...rest) => {
      if (what && what.rotmg === 'bare' && what.on !== false && what.of && wheel() && plan && !away()) what = Object.assign({}, what, { of: (plan.D - plan.k * 4) * (near ? 1.14 : 1) / Math.min(innerWidth, innerHeight) });
      post(what, ...rest);
    };
  }
  const world = snapped => { const globe = document.getElementById('realmFrame'); if (!globe) return; hold(globe);
    if (wheel() && plan && !away()) try { globe.contentWindow.postMessage({ rotmg: 'bare', on: true, of: 1, snap: snapped !== false }, '*'); } catch (e) { /* not loaded yet */ } };

  function lay() {
    measure(); dress();
    const all = [plan.W, plan.H, plan.village, document.body.dataset.ring, plan.feet, plan.someone].join();
    if (all === last) return wake(); last = all;
    const root = document.documentElement.style;
    for (const [name, v] of Object.entries({ '--gx': plan.cx, '--gy': plan.cy, '--gd': plan.D, '--gdy': plan.cy - plan.H / 2, '--t': plan.t, '--sign': plan.sign - plan.cy + plan.D / 2, '--band': plan.y0, '--step': plan.step * k, '--plate': plan.plateAt, '--rise': plan.plateAt - plan.feet, '--foot': plan.foot })) root.setProperty('--lk' + name.slice(1), v + 'px');
    root.setProperty('--lk-k', k); root.setProperty('--lk-zoom', plan.zoom);
    document.body.dataset.lkRoom = plan.C * plan.t < 210 ? 'small' : plan.C * plan.t < 260 ? 'mid' : 'large';
    if (wheel()) {
      ground(); ledges(); world();
      yard.left = Math.round(plan.xs[1] + (plan.C + 1) * plan.t); square.width = plan.centre * plan.t; square.height = plan.foot; Object.assign(square.style, { left: yard.left + 'px', width: square.width + 'px', height: square.height + 'px' });
    }
    wake();
  }
  Look.ready('#ringStage').then(async () => {
    await loaded;
    base = Object.assign(document.createElement('canvas'), { className: 'lk-base' }); square = Object.assign(document.createElement('canvas'), { className: 'lk-square' });
    for (const c of [square, base]) { c.setAttribute('aria-hidden', 'true'); document.querySelector('.globe-stage').after(c); }
    const globe = await Look.ready('#realmFrame'); globe.addEventListener('load', world); hold(globe);
    Look.keep('#pageHome', lay);
    const core = document.getElementById('ringCore'), plate = document.getElementById('homeHero');
    const nearer = () => { const now = lit(core); if (now !== near) { near = now; world(false); } wake(); };
    for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur']) { core.addEventListener(type, nearer); plate.addEventListener(type, wake); }
    addEventListener('resize', () => requestAnimationFrame(lay)); calm.addEventListener('change', wake); document.addEventListener('visibilitychange', wake); addEventListener('pageshow', wake);
    new MutationObserver(() => requestAnimationFrame(lay)).observe(document.body, { attributes: true, attributeFilter: ['data-ring', 'data-home', 'data-page'] });
    new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.documentElement.addEventListener('look-colour', () => { last = ''; lay(); });
    let seen = ''; new MutationObserver(() => { const v = document.documentElement.style.getPropertyValue('--village'); if (v !== seen) { seen = v; lay(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  });
})();
