'use strict';
/*
 * The themes of the Style panel: each one the panel offers has its stylesheet,
 * reaches the page and the built site, and touches nothing unless it is on.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const script = read('web/ui-style.js');
const page = read('web/index.html');
const build = read('tools/build-standalone.js');

/* ---- what the panel offers ---- */
const list = /const THEMES = \[([\s\S]*?)\];/.exec(script);
assert(list, 'the panel has a list of themes');
const keys = [...list[1].matchAll(/key: '([^']*)'/g)].map(m => m[1]);
assert.equal(keys[0], '', 'the first is the site itself');
const themes = keys.filter(Boolean);
assert(themes.length >= 2, 'and there are others');
assert.match(script, /DEFAULTS = \{ theme: ''/, 'which nobody gets without choosing it');

/* ---- each has its stylesheet, on the page and in the built site ---- */
const files = fs.readdirSync(path.join(root, 'web/themes')).filter(file => file.endsWith('.css')).map(file => file.slice(0, -4));
assert.deepEqual([...files].sort(), [...themes].sort(), 'one stylesheet per theme, and no other');
const built = /const themeNames = \[([^\]]*)\]/.exec(build);
assert(built, 'the build knows the themes');
assert.deepEqual([...built[1].matchAll(/'([^']+)'/g)].map(m => m[1]).sort(), [...themes].sort(), 'the same ones');
for (const key of themes) {
  const tag = `<link rel="stylesheet" href="themes/${key}.css" data-ui-theme-sheet>`;
  assert(page.includes(tag), key + ': linked from the page, with the mark the Skin Viewer\'s copy is made from');
  assert(build.includes(`themeStyleTag('${key}')`), key + ': written into the built page');
}
assert(page.indexOf('data-ui-theme-sheet') > page.indexOf('data-ui-style'), 'after the dressing they replace');

/* ---- a theme that is not on changes nothing ---- */
/* Every rule's every selector names its theme, on the page's root or on the Skin Viewer's host. */
const withoutComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
function blocks(css) {
  const out = [];
  let depth = 0, start = 0, prelude = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '{') { if (depth++ === 0) { prelude = css.slice(start, i).trim(); start = i + 1; } }
    else if (c === '}') { if (--depth === 0) { out.push({ prelude, body: css.slice(start, i) }); start = i + 1; } }
  }
  assert.equal(depth, 0, 'the braces close');
  return out;
}
function selectors(prelude) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < prelude.length; i++) {
    const c = prelude[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { out.push(prelude.slice(from, i).trim()); from = i + 1; }
  }
  out.push(prelude.slice(from).trim());
  return out.filter(Boolean);
}
for (const key of themes) {
  const mark = `[data-ui-theme="${key}"]`;
  const css = withoutComments(read(`web/themes/${key}.css`));
  let rules = 0;
  const check = list => {
    for (const { prelude, body } of list) {
      if (/^@(media|supports)\b/.test(prelude)) { check(blocks(body)); continue; }
      assert(!prelude.startsWith('@'), key + ': nothing of its own outside its rules (' + prelude.slice(0, 40) + ')');
      for (const selector of selectors(prelude)) {
        assert(selector.startsWith('html' + mark) || selector.startsWith(':host(' + mark) || selector.startsWith(mark + '#skinViewerRoot'),
          key + ': a rule for everybody - ' + selector.slice(0, 80));
        rules++;
      }
    }
  };
  check(blocks(css));
  assert(rules > 50, key + ': a whole style');
  for (const other of themes) {
    if (other !== key) assert(!css.includes(`data-ui-theme="${other}"`), key + ': speaks of itself only');
  }
  assert(!/url\(/.test(css), key + ': draws with colours only, nothing to fetch');
  /* A box is never marked with a bar of colour on one side. */
  assert(!/border-(left|right|top|bottom)(-width)?\s*:\s*(?:[3-9]|\d\d)px/.test(css), key + ': no thick edge on one side');
}

/* ---- under a theme the dressing is the plain one, and the reader's is kept ---- */
assert.match(script, /const PLAIN = \{ bg: 'simple', frame: 'simple', color: 'current' \}/);
assert.match(script, /const worn = \(\) => chosen\.theme \? \{ \.\.\.chosen, \.\.\.PLAIN \} : tried \? \{ \.\.\.chosen, bg: 'simple', frame: 'simple' \} : chosen;/);
assert.match(script, /if \(tried\) root\.dataset\.lookBg = chosen\.bg;/, 'an interface being tried is told the background, and lays it itself');
assert.match(script, /root\.dataset\.uiTheme = chosen\.theme; else delete root\.dataset\.uiTheme/, 'the root says which theme is on');
assert.match(script, /viewer\.dataset\.uiTheme = chosen\.theme; else delete viewer\.dataset\.uiTheme/, 'and so does the Skin Viewer\'s host');
/* Whatever was saved, only a theme that exists is put on. */
assert.match(script, /if \(!THEMES\.some\(one => one\.key === out\.theme\)\) out\.theme = DEFAULTS\.theme/);

/* ---- the two panels of the corner ---- */
/* A press on one button reaches the page, which is what closes the other panel; each used to stop it there. */
const panel = script.slice(script.indexOf('function drawMenu()'));
const opened = /open\.addEventListener\('click', \(\) => show\(menu\.hidden\)\);/;
assert.match(panel, opened, 'Style lets the press through');
assert.match(read('web/app.js'), opened, 'and so does Feedback');
/* The panel is written again on every choice: whoever chose with the keyboard is put back on the choice. */
{
  const cut = script.slice(script.indexOf('const stopOf = '), script.indexOf('function writeMenu(menu)'));
  assert(cut.length > 100, 'the redraw is extractable');
  const choice = (value, on) => {
    const one = { value, on, tabIndex: 0, matches: () => false, classList: { contains: () => one.on }, attributes: [{ name: 'data-ui-theme-pick', value }], focused: 0, focus() { this.focused++; } };
    return one;
  };
  let radios = [choice('', true), choice('slate', false), choice('old-school', false)];
  const menu = {
    contains: one => radios.includes(one),
    querySelectorAll: () => [{ querySelectorAll: () => radios }],
    querySelector: wanted => radios.find(one => wanted === '[data-ui-theme-pick="' + one.value + '"]') || null
  };
  const page = { activeElement: radios[1], getElementById: () => menu };
  const redraw = new Function('document', 'CSS', 'writeMenu', cut + '; return drawMenu;')(page, { escape: String },
    () => { radios = [choice('', false), choice('slate', true), choice('old-school', false)]; });
  redraw();
  assert.deepEqual(radios.map(one => one.focused), [0, 1, 0], 'the keyboard is back on the choice just made');
  assert.deepEqual(radios.map(one => one.tabIndex), [-1, 0, -1], 'and a group is one stop: the one chosen');
}

console.log('ui themes: ' + themes.join(', ') + ' ok');
