'use strict';
/*
 * The first frame (web/index.html, data-first-frame) says where things stand
 * before app.js has arrived. It may not disagree with app.js: whatever it
 * said would jump. Both are run here, for real, over windows of every size.
 */
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
/** The text from one marker to the first `to` after it, that included. */
function sourceSlice(text, from, to) {
  const start = text.indexOf(from), end = text.indexOf(to, start);
  assert(start >= 0 && end > start, 'missing source: ' + from);
  return text.slice(start, end + to.length);
}
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const html = read('web/index.html'), app = read('web/app.js'), style = read('web/ui-style.js');
const scripts = [...html.matchAll(/<script data-first-frame>\n([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 2);
assert(html.lastIndexOf('<body', scripts[0].index) > 0 && !/<(div|img|main|header)/.test(html.slice(html.indexOf('<body'), scripts[0].index)),
  'nothing is drawn before the first of them');

function firstFrame({ W = 1600, H = 900, hash = '', hover = true, stored = null, blocked = false } = {}) {
  const props = {}, body = { dataset: {}, style: { setProperty: (name, value) => { props[name] = value; } } }, root = { dataset: {} };
  const shown = {};
  vm.runInNewContext(scripts[0][1] + scripts[1][1], {
    innerWidth: W, innerHeight: H, location: { hash }, window: { matchMedia: true }, matchMedia: () => ({ matches: !hover }),
    localStorage: { getItem: () => { if (blocked) throw new Error('blocked'); return stored; } },
    document: { body, documentElement: root, getElementById: id => (shown[id] = shown[id] || { hidden: id !== 'pageHome' }) }
  });
  return { ...body.dataset, ...root.dataset, props, shown };
}

// The arrangement: app.js's own numbers and its own function.
const constant = name => sourceSlice(app, 'const ' + name + ' =', '\n');
const world = vm.runInNewContext([
  constant('CLEAR'), constant('SPREAD'), constant('ART'), constant('BAND'), constant('R_NAT'), constant('K_MIN'), constant('R_OF_H'),
  constant('clamp'), constant('edgeFor'), sourceSlice(app, 'function worldFor(', '\n}'),
  '({ worldFor, R_LEAST, R_MOST })'
].join('\n'));
let wheels = 0, lists = 0;
for (let W = 320; W <= 3840; W += 53) for (let H = 320; H <= 2160; H += 47) {
  const got = firstFrame({ W, H }), R = world.worldFor(W, H), wheel = R >= world.R_LEAST;
  assert.equal(got.page, 'home');
  assert.equal(got.home, 'ring');
  assert.equal(got.ring, wheel ? 'wheel' : 'list', `${W}x${H}`);
  assert.equal(got.first, wheel ? undefined : 'list');
  if (wheel) {
    // measure() stands the bands CLEAR off the world, never closer than its growth: the room of the two is what app.js writes.
    assert(Math.abs(parseFloat(got.props['--core']) - 2 * R) <= 1, `${W}x${H}: the world's own size`);
    assert(Math.abs(parseFloat(got.props['--core-room']) - 2.32 * R) <= 1, `${W}x${H}: the room kept round it`);
    wheels++;
  } else lists++;
}
assert(wheels > 300 && lists > 300, 'both arrangements are met');
assert(/const GROW = \.16\b/.test(app), 'the 2.32 above is twice the world come forward by GROW');
assert.equal(firstFrame({ hover: false }).ring, 'list', 'a machine with no cursor has the column');
assert(app.includes('delete document.body.dataset.first;'), 'the hold on the entry under the column is let go when it is built');

// Every tool that has a page can be asked for by its address, and is what stands there.
const pages = vm.runInNewContext(sourceSlice(app, 'const PAGES = ', '};') + ' PAGES');
for (const [page, id] of Object.entries(pages)) {
  if (page === 'home') continue;
  for (const hash of ['#' + page, '#/' + page, '#' + page + '?open=item:Sword']) {
    const got = firstFrame({ hash });
    assert.equal(got.page, page, hash);
    assert.equal(got.shown[id].hidden, false, hash + ': its page');
    assert.equal(got.shown.pageHome.hidden, true, hash + ': not the front page');
  }
}
// The tools that take a while have their empty frames from the first frame, and no other page says it is loading.
const waits = Object.keys(vm.runInNewContext(sourceSlice(app, 'const LOADS = ', '};') + ' LOADS'));
for (const page of Object.keys(pages)) assert.equal(firstFrame({ hash: '#' + page }).loading, waits.includes(page) ? page : undefined, page + ': its empty frames');
for (const hash of ['', '#home', '#realm', '#nowhere']) assert.equal(firstFrame({ hash }).page, 'home', hash);

// The reader's own look, by the names ui-style.js gives them.
const themes = [...sourceSlice(style, 'const THEMES', '];').matchAll(/key: '([^']+)'/g)].map(match => match[1]);
assert(themes.includes('old-school') && themes.includes('slate'));
for (const theme of themes) assert.equal(firstFrame({ stored: JSON.stringify({ theme }) }).uiTheme, theme);
for (const nav of ['bar', 'side', 'menu']) assert(style.includes(`key: '${nav}'`) && firstFrame({ stored: JSON.stringify({ nav }) }).uiNav === nav, nav);
for (const stored of [null, 'null', '{', '{"theme":"<b>","nav":7}']) {
  assert.equal(firstFrame({ stored }).uiTheme, undefined);
  assert.equal(firstFrame({ stored }).uiNav, 'bar');
}
assert.equal(firstFrame({ blocked: true }).page, 'home', 'storage refused: the site\'s own look');
console.log(`First frame: ${wheels + lists} windows, ${Object.keys(pages).length} pages and ${themes.length} looks agree with app.js and ui-style.js.`);
