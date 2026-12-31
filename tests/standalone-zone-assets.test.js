'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const theory = read('web/theorycraft.js');
const cards = read('web/fiches-c.js');
const app = read('web/app.js');
const file = 'assets/realm-biomes/floral-escape.png';
const bytes = fs.readFileSync(path.join(__dirname, '../web', file));
const source = 'data:image/png;base64,' + bytes.toString('base64');

async function main() {
  const blobs = [], window = { ROTMG_BUNDLE: { cardImages: { [file]: source } } };
  const context = { window, Uint8Array, Blob,
    atob: value => Buffer.from(value, 'base64').toString('binary'),
    URL: { createObjectURL(blob) { blobs.push(blob); return 'blob:zone-' + blobs.length; } } };
  // Exercise the existing card resolver, including its document-lifetime URL cache.
  vm.runInNewContext(cards.slice(cards.indexOf('  const cardBundle ='), cards.indexOf('  const esc ='))
    + '\nwindow.RealmCardExtras = { asset: cardAssetUrl };', context);
  const harness = { ...context, module: { exports: {} },
    TheoryEngine: require('../web/theory-engine'), BuildProgression: require('../web/progression') };
  vm.runInNewContext(theory.replace('return { start, share, open, put };', 'return { zonePicture };'), harness);
  const picture = harness.module.exports.zonePicture;
  const zone = { icon: file }, expected = src => '<img class="tc-zone-file" width="44" height="44" src="' + src + '" alt="">';
  assert.equal(picture(zone, 44), expected('blob:zone-1'));
  assert.equal(picture(zone, 44), expected('blob:zone-1'));
  assert.equal(window.RealmCardExtras.asset(file), 'blob:zone-1');
  assert.equal(blobs.length, 1, 'Theory and cards share one existing resource URL');
  assert.deepEqual(Buffer.from(await blobs[0].arrayBuffer()), bytes, 'The committed PNG bytes are unchanged');
  window.ROTMG_BUNDLE = { sources: {} }; // The served build also has a bundle, without cardImages.
  assert.equal(picture(zone, 44), expected(file));
  assert.equal(picture({ icon: file + '?v=build' }, 44), expected(file + '?v=build'));
  window.ROTMG_BUNDLE = { cardImages: { [file]: source } };
  delete window.RealmCardExtras;
  assert.equal(picture(zone, 44), expected(source), 'Embedded fallback works before card helpers are available');
  assert.equal(picture(null, 44), '');

  const atlas = app.slice(app.indexOf('let atlasAsked = false;'), app.indexOf('const GLOBE_TAKES'));
  /* `answers` is one reply for every request, or one for each in turn; a reply that is an error is a request lost. */
  async function probe(bundle, answers, wide = false, protocol = 'test:') {
    const buttons = [], box = { hidden: false };
    const frame = { src: '', hidden: false, addEventListener(kind, run) { if (kind === 'load') frame.loaded = run; } }, calls = [], ring = [], told = [];
    const missing = { hidden: true, querySelector: () => buttons[0] || null, append: one => buttons.push(one) };
    const ctx = { BUNDLE: bundle, window: {}, globeWide: () => wide, setTimeout: run => { run(); return 0; }, clearTimeout() {},
      document: { getElementById: id => id === 'realmFrame' ? frame : id === 'globeBox' ? box : missing, body: { dataset: { page: 'home' } },
        createElement: () => ({ addEventListener(kind, run) { this.press = () => run({ stopPropagation() {} }); } }) },
      Ring: { set: (...args) => ring.push(args), wanted: () => ring.push('wanted'), aside: on => ring.push(['aside', on]) },
      location: { protocol }, atlasPace: '', atlasHeard: false, paceAtlas() {}, tellAtlas: what => told.push(what.rotmg), dressAtlas: () => told.push('bare'),
      fetch: async (...args) => {
        const answer = Array.isArray(answers) ? answers[Math.min(calls.length, answers.length - 1)] : answers;
        calls.push(args);
        if (answer instanceof Error) throw answer;
        return typeof answer === 'number' ? { ok: answer < 400, status: answer } : { ok: answer };
      } };
    vm.runInNewContext(atlas + '\npointAtAtlas(); pointAtAtlas();', ctx);
    const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
    await settle();
    return { frame, missing, box, calls, ring, buttons, settle, ctx, told };
  }
  const offline = await probe({ cardImages: {} }, false);
  assert.equal(offline.calls.length, 0, 'The kept HTML never probes the omitted Atlas');
  assert.equal(offline.box.hidden, true, 'and leaves no empty box where the world would be');
  const absent = await probe({ sources: {} }, false);
  assert.equal(absent.box.hidden, false);
  assert.equal(absent.calls.length, 1);
  assert.equal(absent.calls[0][0], 'assets/atlas/atlas.json');
  assert.equal(absent.calls[0][1].method, 'HEAD');
  for (const result of [offline, absent]) {
    assert.equal(result.frame.hidden, true);
    assert.equal(result.missing.hidden, false);
    assert.deepEqual(Array.from(result.ring[0]), [false, false]);
  }
  const served = await probe({ sources: {} }, true);
  assert.equal(served.frame.src, 'assets/atlas/index.html', 'Served Atlas still loads normally');
  assert.equal(served.frame.hidden, false);

  // The frame's load waits for the last tile of ground: once the Atlas has said hello it is not told how to stand again,
  // which would close the place somebody has opened by then.
  served.ctx.atlasHeard = true;
  served.frame.loaded();
  assert.deepEqual(served.told, []);
  served.ctx.atlasHeard = false;
  served.frame.loaded();
  assert(served.told.includes('settle') && served.told.includes('bare'), 'one that was never heard from is still told');

  // One request lost, or a server that tripped, does not take the world off the page.
  const lost = await probe({ sources: {} }, [new Error('lost'), 503, true]);
  assert.equal(lost.calls.length, 3, 'A lost request and a 5xx are each asked again');
  assert.equal(lost.frame.src, 'assets/atlas/index.html');
  assert.equal(lost.missing.hidden, true);
  assert.equal(lost.ring.length, 0, 'and the front page is left as it is');
  // Down for good: said once, with a way to ask again that brings everything back.
  const down = await probe({ sources: {} }, [new Error('1'), new Error('2'), new Error('3'), true]);
  assert.equal(down.calls.length, 3);
  assert.equal(down.missing.hidden, false);
  assert.equal(down.buttons.length, 1);
  down.buttons[0].press();
  await down.settle();
  assert.equal(down.frame.src, 'assets/atlas/index.html', 'Try again loads the Atlas without reloading the page');
  assert.equal(down.frame.hidden, false);
  assert.equal(down.missing.hidden, true);
  assert.equal(down.ring[1], 'wanted', 'and the front page goes back round the world');
  // On a server, a longer cut mends itself: it is asked for again with nobody pressing anything, and not for ever.
  const cut = await probe({ sources: {} }, [new Error('1'), new Error('2'), new Error('3'), true], false, 'https:');
  assert.equal(cut.frame.src, 'assets/atlas/index.html', 'the Atlas comes back by itself');
  assert.equal(cut.missing.hidden, true);
  assert.equal(cut.ring[1], 'wanted');
  const gone = await probe({ sources: {} }, 404, false, 'https:');
  for (let i = 0; i < 10; i++) await gone.settle();
  assert.equal(gone.calls.length, 7, 'and a site without one is left alone after six more tries');
  // Opened as a file, the page can never have it: no button that cannot work, but the address where it is.
  const disk = await probe({ sources: {} }, new Error('blocked'), false, 'file:');
  assert.match(disk.missing.textContent, /file opened on the disk/);
  assert.equal(disk.buttons.length, 1);
  assert.equal(disk.buttons[0].textContent, 'Open the website');
  assert.match(disk.buttons[0].href, /^https:\/\//);
  // While the Atlas is what is open, the arrangement behind it is not pulled out from under it.
  const open = await probe({ sources: {} }, new Error('down'), true);
  assert.equal(open.missing.hidden, false);
  assert.equal(open.ring.length, 0);
  assert.equal(offline.buttons.length, 0, 'The kept copy has no Atlas to ask for');

  console.log('Standalone zones: shared exact PNG, unchanged served URLs, identical missing-Atlas fallback.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
