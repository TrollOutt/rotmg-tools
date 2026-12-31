'use strict';
/*
 * The menu every tool page shares (web/site-nav.js): it offers pages that
 * exist, draws each with its own picture, stands where the Style panel says,
 * and is in the built site.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const nav = read('web/site-nav.js'), css = read('web/site-nav.css'), style = read('web/ui-style.js');
const page = read('web/index.html'), build = read('tools/build-standalone.js'), app = read('web/app.js');

/* ---- every tool goes somewhere ---- */
const list = /const TOOLS = \[([\s\S]*?)\n  \];/.exec(nav);
assert(list, 'the menu has a list of tools');
const tools = [...list[1].matchAll(/\{ go: '([^']+)'/g)].map(m => m[1]);
const pages = [.../const PAGES = \{([\s\S]*?)\};/.exec(app)[1].matchAll(/(\w+): '(\w+)'/g)];
for (const [, key, id] of pages) {
  if (key === 'home') continue;
  assert(tools.includes(key), key + ': a page the menu offers');
  assert(page.includes('id="' + id + '"'), key + ': on the page');
  assert.equal(id, 'page' + key[0].toUpperCase() + key.slice(1), key + ': found by the name the menu looks for');
}
assert.deepEqual(tools.filter(go => !pages.some(p => p[1] === go)).sort(), ['realm', 'training'], 'and two ways in that are not pages');
assert.equal(new Set(tools).size, tools.length, 'each once');

/* ---- each picture is its own: the strip's cells follow the list ---- */
const cells = [...read('tools/build-nav-art.py').matchAll(/^    \('(\w+)', /gm)].map(m => m[1]);
assert.deepEqual(cells, tools, 'the strip is cut in the order of the list');
const strip = fs.readFileSync(path.join(root, 'web/assets/ui/nav.png'));
assert.equal(strip.readUInt32BE(16), 48 * tools.length, 'one 48-pixel cell each');
assert.equal(strip.readUInt32BE(20), 48);

/* ---- where it stands ---- */
const places = [.../const NAVS = \[([\s\S]*?)\];/.exec(style)[1].matchAll(/key: '([^']+)'/g)].map(m => m[1]);
assert.deepEqual(places, ['bar', 'side', 'menu']);
for (const place of places) assert(css.includes('html[data-ui-nav="' + place + '"] .site-nav'), place + ': drawn');
assert.match(style, /DEFAULTS = \{ theme: '', nav: 'bar'/, 'the bar unless the reader chose otherwise');
assert.match(style, /dataset\.uiNav = chosen\.nav/, 'and the choice reaches the page');

/* ---- in the built site ---- */
for (const tag of ['<link rel="stylesheet" href="site-nav.css">', '<script src="site-nav.js"></script>']) {
  assert(page.includes(tag), 'on the page: ' + tag);
  assert(build.includes(tag), 'written into the build: ' + tag);
}
assert.equal(css.split(/url\((?!#)/).length, 2, 'one picture in the style, the one the build writes into it');   // url(#…) is the black line's filter
assert(css.includes('url(assets/ui/nav.png)'));

console.log('site nav: ok');
