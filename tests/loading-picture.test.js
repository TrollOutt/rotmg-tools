'use strict';
/*
 * What a tool shows while its files come in (web/app.js, LOADS): not for a
 * wait too short to see, never in the kept copy, gone when the tool is ready,
 * and counting every byte without breaking a letter in two.
 */
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const app = read('web/app.js'), Roster = require('../web/roster.js');
const begin = app.indexOf('const LOADS = {'), end = app.indexOf('window.readCounted = readCounted;');
assert(begin > 0 && end > begin, 'the loading picture can still be taken out of app.js');

function build({ BUNDLE = null, chunks = [], status = 200, roster = null } = {}) {
  const timers = [], drawn = [], waiting = { hidden: false };
  const context = vm.createContext({
    BUNDLE, TextDecoder, URL, Math, Promise, Map, Object, Error, console,
    LATE_TOOLS: { index: { name: 'The Index' }, theory: { name: 'Theory Crafting' } },
    lateToolWaiting: page => (page === 'index' ? waiting : null),
    performance: { getEntriesByName: () => (roster ? [{}] : []) },
    ...(roster ? { Roster: { store: () => roster, lookHtml: Roster.lookHtml } } : {}),
    setTimeout: (fn, ms) => { timers.push({ fn, ms, live: true }); return timers.length; },
    clearTimeout: id => { if (id) timers[id - 1].live = false; },
    fetch: async () => ({ ok: status === 200, status, body: { getReader: () => ({ read: async () => (chunks.length ? { done: false, value: chunks.shift() } : { done: true }) }) } }),
    document: {
      body: { dataset: {}, append: node => drawn.push(node) }, baseURI: 'http://site/',
      createElement: () => {
        const node = { attrs: {}, props: {}, classes: {}, lastChild: {} };
        node.style = { setProperty: (key, value) => { node.props[key] = value; } };
        node.classList = { toggle: (name, on) => { node.classes[name] = on; } };
        node.setAttribute = (key, value) => { node.attrs[key] = value; };
        node.remove = () => { drawn.splice(drawn.indexOf(node), 1); };
        return node;
      }
    }
  });
  vm.runInContext(app.slice(begin, end) + '\nglobalThis.picture = loadingPicture; globalThis.counted = readCounted;', context);
  return { context, timers, drawn, waiting, due: () => { for (const timer of timers) if (timer.live) { timer.live = false; timer.fn(); } } };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const sizes = { 'assets/theory/theorycraft.json': 3145728, 'assets/theory/access.json': 1048576 };

(async () => {
  {
    const t = build({ BUNDLE: { sizes } });
    let ready;
    t.context.picture.show('theory', new Promise(resolve => { ready = resolve; }));
    assert.equal(t.drawn.length, 0, 'a tool that opens at once never shows it');
    assert.equal(t.context.document.body.dataset.loading, 'theory', 'but its empty frames stand at once');
    assert(t.timers[0].ms >= 150 && t.timers[0].ms <= 500);
    t.due();
    assert.equal(t.drawn.length, 1);
    assert.equal(t.drawn[0].attrs.role, 'status');
    assert.equal(t.drawn[0].attrs['aria-label'], 'Loading Theory Crafting');
    assert.equal(t.drawn[0].lastChild.innerHTML, '<b>0.0</b> / 4.0 MB');
    t.context.picture.count('assets/theory/theorycraft.json', 2097152);
    assert.equal(t.drawn[0].lastChild.innerHTML, '<b>2.0</b> / 4.0 MB');
    assert.equal(t.drawn[0].props['--at'], '0.500');
    t.context.picture.count('assets/index/index.json', 9e6);
    assert.equal(t.drawn[0].props['--at'], '0.500', 'another tool\'s file is not this one\'s wait');
    ready(); await settle();
    assert.equal(t.drawn.length, 0, 'put away when the tool stands');
    assert.equal(t.context.document.body.dataset.loading, undefined);
  }
  {
    const t = build({ BUNDLE: { sizes } });
    t.context.picture.show('theory', Promise.resolve());
    await settle(); t.due();
    assert.equal(t.drawn.length, 0, 'ready before it was due: it never appears');
  }
  {
    // Left for another tool: the first one arriving late does not take the second one's picture away.
    const t = build({ BUNDLE: { sizes } });
    let first;
    t.context.picture.show('theory', new Promise(resolve => { first = resolve; }));
    t.context.picture.show('index', new Promise(() => {}));
    t.due(); first(); await settle();
    assert.equal(t.drawn.length, 1);
    assert.equal(t.drawn[0].attrs['aria-label'], 'Loading The Index');
    assert.equal(t.waiting.hidden, true, 'the list no longer says Loading under it');
    assert.equal(t.drawn[0].classes['is-uncounted'], true, 'no size known: no bar, only what has come');
    assert.equal(t.drawn[0].lastChild.innerHTML, '<b>0.0</b> MB');
  }
  {
    const t = build({ BUNDLE: { sizes } });
    t.context.picture.behind(true);
    t.context.picture.show('theory', Promise.resolve());
    t.due(); await settle();
    assert.equal(t.drawn.length, 1, 'behind the dark it stays until the dark opens');
    t.context.picture.behind(false);
    assert.equal(t.drawn.length, 0);
    // The dark is opening on one tool and another, already read, is asked for: nobody else would take its picture away.
    t.context.picture.show('theory', Promise.resolve());
    await settle(); t.due();
    assert.equal(t.drawn.length, 0, 'a tool opened while the dark opens is not covered for good');
    assert.equal(t.context.document.body.dataset.loading, undefined);
  }
  {
    // The player's own character walks alone, no taller than the site's own walkers: with its pet it is wider than the bar.
    const hero = { s: 'theory', v: '1', wide: 64, tall: 64, f: [[0, 0, 8, 8]] }, pet = { s: 'pets', v: '1', wide: 64, tall: 64, f: [[0, 0, 8, 8]] };
    const walk = art => {
      const t = build({ BUNDLE: { sizes }, roster: { active: () => null, list: () => (art === undefined ? [] : [{ name: '<b>', art }]) } });
      t.context.picture.show('theory', new Promise(() => {})); t.due();
      return t.drawn[0].innerHTML;
    };
    assert(/theory\/sheet\.png/.test(walk({ hero, pet })) && !/pets\.png/.test(walk({ hero, pet })) && !walk({ hero, pet }).includes('<b>'));
    for (const art of [undefined, null, { hero: null, pet }]) assert(walk(art).includes('load-hero'), 'no picture of its own: one of the dozen');
  }
  {
    const t = build({ BUNDLE: { cardImages: {} } });
    t.context.picture.show('theory', new Promise(() => {}));
    t.due();
    assert.equal(t.drawn.length, 0, 'the kept copy has everything inside it');
  }
  {
    const text = '{"name":"Épée – 剣"}', bytes = Buffer.from(text), cut = 10;
    const t = build({ chunks: [...bytes].map(byte => Uint8Array.of(byte)) });
    assert.equal(await t.context.counted('x.json'), text, 'a letter cut in two between chunks is put back together');
    const whole = build({ chunks: [bytes.subarray(0, cut), bytes.subarray(cut)] });
    assert.equal(await whole.context.counted('x.json'), text);
    await assert.rejects(build({ status: 503 }).context.counted('x.json'), /HTTP 503/);
  }
  // Where the dark opens (Ring.chose), and on the way out of a page, it is put away; what starts it is the page's own wait.
  assert(/loadingPicture\.behind\(true\);\n\s*const ready = routeFromHash\(\);/.test(app));
  assert(app.includes('settled(() => { loadingPicture.behind(false); veil(go, 1, 0, shed); });'));
  assert(/clearLateToolFailure\(page\);\n\s*loadingPicture\.hide\(\);/.test(app));
  assert(app.includes('if (LOADS[page]) loadingPicture.show(page, pageLoading);'));

  /* The Index's sheet, four megabytes once unpacked, is read by the card that is drawn from it - not by every page as it opens. */
  const cards = read('web/fiches-c.js');
  assert(/whenWarm\(async \(\) => \{\s*try \{\s*const img = new Image\(\);\s*img\.src = window\.RealmCardExtras\.asset\('assets\/index\/sheet\.png'\);/.test(cards),
    'the sheet waits until a card is asked for');
  console.log('Loading picture: shown, counted, left, covered and put away; letters whole; the sheet waits for a card.');
})().catch(error => { console.error(error); process.exitCode = 1; });
