'use strict';
// --from-dir: pages saved from a real browser enter the archive with no request
// at all; a saved challenge page is a failure, never content.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const monitor = require('../tools/watch-realmeye.js');

const page = slug => `<!doctype html><html><head><title>${slug} - the RotMG Wiki</title></head>` +
  `<body><div class="wiki-page"><h1>${slug}</h1><p>${slug} text</p></div></body></html>`;
const CHALLENGE = '<!doctype html><html><head><title>Just a moment...</title></head><body>Checking</body></html>';

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'realmeye-from-dir-'));
  const dir = path.join(tmp, 'saved');
  fs.mkdirSync(dir);
  for (const slug of ['teratoma', 'sacred-lute', 'orbs', 'weird-fungus']) fs.writeFileSync(path.join(dir, slug + '.html'), page(slug));
  fs.writeFileSync(path.join(dir, 'blocked.html'), CHALLENGE);
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a page');

  const out = path.join(tmp, 'out');
  const opts = monitor.parseArgs(['--from-dir', dir, '--out', out, '--delay', '0']);
  opts.request = async () => { throw new Error('network must not be used'); };
  const log = console.log;
  console.log = () => {};
  const write = process.stdout.write;
  process.stdout.write = () => true;
  let result;
  try { result = await monitor.crawlOnce(opts); } finally { console.log = log; process.stdout.write = write; }

  const pages = result.snapshot.pages;
  assert.deepStrictEqual(pages.map(p => p.url.split('/wiki/')[1]).sort(),
    ['blocked', 'orbs', 'sacred-lute', 'teratoma', 'weird-fungus']);
  const ok = pages.filter(p => p.status === 200 && p.rawHash && !p.error);
  assert.deepStrictEqual(ok.map(p => p.url.split('/wiki/')[1]).sort(), ['orbs', 'sacred-lute', 'teratoma', 'weird-fungus']);
  assert.ok(pages.find(p => p.url.endsWith('/blocked')).error, 'a saved challenge page is an error');
  assert.ok(fs.existsSync(path.join(out, 'latest.json')));
  console.log('realmeye-from-dir.test.js: ok');
})().catch(e => { console.error(e); process.exit(1); });
