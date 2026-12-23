'use strict';
/*
 * The winter home scene: its pictures, its season, its wiring, and that it
 * starts without a browser in the way.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readPng } = require('../tools/png');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

/* ---- the pictures ---- */
const data = JSON.parse(read('web/assets/winter/winter.json'));
assert.equal(data.tool, 'tools/build-winter-sprites.js');
assert.equal(data.from.kind, 'client', 'the pictures are the client\'s');
const sheet = readPng(fs.readFileSync(path.join(root, 'web/assets/winter', data.sheet)));
const source = read('web/winter-scene.js');
const used = new Set([...source.matchAll(/'([a-zA-Z]+)'/g)].map(m => m[1]).filter(k => k in data.pics));
for (const [key, p] of Object.entries(data.pics)) {
  assert(p.frames >= 1 && p.w > 0 && p.h > 0, key + ': a picture');
  assert(p.x + p.w * p.frames <= sheet.width && p.y + p.h <= sheet.height, key + ': inside the sheet');
  let ink = 0;
  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) ink += sheet.pixels[(y * sheet.width + x) * 4 + 3] > 0;
  assert(ink > 8, key + ': its first frame is drawn');
}
for (const key of ['santaWalk', 'santaIdle', 'sleigh', 'reindeer', 'tree', 'snowman', 'bard', 'presentSmall', 'giftBox']) {
  assert(used.has(key), 'the scene draws ' + key);
}
assert(data.pics.santaWalk.frames > 1 && data.pics.bard.frames > 1, 'Santa walks and the Snowman Bard plays');
// Every pet is cut from its own Index rectangle: two different pets must not be the same picture.
const pixels = key => { const p = data.pics[key], out = [];
  for (let y = p.y; y < p.y + p.h; y++) out.push(sheet.pixels.subarray((y * sheet.width + p.x) * 4, (y * sheet.width + p.x + p.w) * 4).toString('hex'));
  return out.join(''); };
assert.notEqual(pixels('reindeer'), pixels('tree'), 'pets are not all the same bauble');

/* ---- the season ---- */
const end = /SEASON_END = Date\.UTC\((\d+), (\d+), (\d+)\)/.exec(source);
assert(end, 'the scene has a season end');
const crucible = JSON.parse(read('data/Updates/crucible.json')).seasons.find(s => s.season === 32);
assert(crucible, 'Season 32 is in the Crucible list');
assert.equal(new Date(Date.UTC(+end[1], +end[2], +end[3])).toISOString().slice(0, 10), crucible.to,
  'the scene ends with the season');

// A fractional display scale (125%) must not reach the canvases: it combs the snow with seams.
assert(/Math\.floor\(host\.devicePixelRatio/.test(source), 'the canvases use a whole pixel ratio');
// The canvases cover the room inside the scrollbar, so the scene is sized by it: by the window, snow slid off its edges.
assert(/W = document\.documentElement\.clientWidth/.test(source), 'the scene is as wide as what it covers');
// With less motion nothing is drawn every frame, so what moves under the snow asks for the picture again.
assert(/addEventListener\('scroll', \(\) => \{ measuredAt = 0; follow\(\); \}/.test(source)
  && /MutationObserver\(follow\)\.observe\(wheel/.test(source), 'the settled snow follows the bands and the page with less motion');
assert(/surfaces\.clear\(\);\s+measure/.test(source), 'and leaves no powder hanging');
// Less motion is obeyed until the reader presses the scene's own button; nothing asks the system behind that choice's back.
assert.equal((source.match(/reduced\.matches/g) || []).length, 1, 'one place decides whether the scene stands still');
assert(/const less = \(\) => reduced\.matches && !store\.moves\(\)/.test(source), 'and the button has the last word');
assert(/else if \(less\(\)\) store\.set\(false, true\)/.test(source), 'a press on a still scene sets it moving');
assert(/if \(!flakes\.length\) makeFlakes\(\)/.test(source), 'with its flakes back in the air');
// The village stands lower where it would cover the writing, and says how tall it is so a list of cards ends above it.
{
  const scale = /S = (W < 700 \|\| [^;]+);/.exec(source);
  assert(scale, 'the village has a scale by window');
  const of = (W, H) => vm.runInNewContext(scale[1], { W, H });
  assert.deepEqual([of(390, 844), of(1280, 720), of(768, 1024), of(1600, 900)], [2, 2, 3, 4], 'smaller on a phone and in a short window');
  const less = /const LESS = \(\) => ([^;]+);/.exec(source);
  assert(less, 'what is drawn a step smaller has a scale of its own');
  assert.deepEqual([2, 3, 4].map(S => vm.runInNewContext(less[1], { S })), [2, 2, 3], 'never one to one, where a skater is a speck');
  assert(/setProperty\('--village'/.test(source) && /var\(--village/.test(read('web/style.css')), 'and the page makes room for it');
}
// Snow comes off whatever moves, not only what changes shape: a band stepping aside sheds too,
// and when the map opens the scene stays long enough for all of it to fall.
assert(/Math\.abs\(ox - s\.ox\) \+ Math\.abs\(oy - s\.oy\) > JOLT/.test(source), 'a band that travels sheds its snow');
assert(/leavingUntil = clock\(\) \+ LEAVE/.test(source) && /active\(\) \|\| leaving\(\)/.test(source),
  'the snow is still falling while the map opens');
assert(!/crumbs\.splice\(0,/.test(source), 'the powder is thinned evenly, not cut from the oldest band');

/* ---- the page ---- */
const page = read('web/index.html');
assert(page.includes('<link rel="stylesheet" href="winter-scene.css">'), 'the page carries its look');
assert(page.includes('<script src="winter-scene.js"></script>'), 'the page carries the scene');
assert(/id="winterToggle"[^>]*aria-pressed="true"/.test(page) || /id="winterToggle"[\s\S]{0,200}aria-pressed="true"/.test(page),
  'the corner has its switch');
assert(read('tools/build-standalone.js').includes("winter: winterBundle"), 'the downloadable copy carries the pictures');

/* ---- it runs without a browser in the way ---- */
{
  const made = [];
  const canvas = () => {
    const pen = new Proxy({}, { get: (_, k) => (k === 'canvas' ? null : () => {}), set: () => true });
    const c = { className: '', hidden: false, width: 0, height: 0, setAttribute() {}, getContext: () => pen };
    made.push(c);
    return c;
  };
  const listeners = {};
  const body = { dataset: { page: 'home' }, classList: { contains: () => false }, appendChild() {} };
  const document = {
    body, hidden: false,
    createElement: canvas,
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener: (k, f) => { listeners[k] = f; }
  };
  let fetched = null;
  const host = {
    document, innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1,
    location: { search: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Image: function () { this.addEventListener = (k, f) => { this.onload = f; }; this.complete = true; this.naturalWidth = 1; },
    MutationObserver: function () { this.observe = () => {}; },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    addEventListener() {},
    fetch: url => { fetched = url; return Promise.resolve({ ok: false, json: () => null }); }
  };
  host.globalThis = host;
  vm.runInNewContext(source, Object.assign(host, { globalThis: host }));
  assert.equal(made.length, 2, 'two canvases: the sky and the snow in front');
  assert.equal(fetched, 'assets/winter/winter.json', 'the served page reads the pictures beside it');
}

console.log('Winter scene: ' + Object.keys(data.pics).length + ' client pictures, the season, the page and a dry start check out.');
