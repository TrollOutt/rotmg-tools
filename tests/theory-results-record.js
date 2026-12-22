'use strict';
/*
 * Records tests/theory-results-corpus.json again.
 *
 *   node tests/theory-results-record.js          lists the cases that differ
 *   node tests/theory-results-record.js --write  and writes them
 *
 * For a deliberate change of what a search starts from or answers, and only
 * once every case listed here has been looked at: the corpus is what holds the
 * search still otherwise. Without --write nothing is touched, and a corpus
 * that already matches is never written again.
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const file = path.join(__dirname, 'theory-results-corpus.json');
const corpus = JSON.parse(fs.readFileSync(file, 'utf8'));
const was = JSON.parse(zlib.gunzipSync(Buffer.from(corpus.gzip, 'base64')));
const now = JSON.parse(JSON.stringify({
  synthetic: require('./theory-results-harness').exercise(require('../web/theory-engine').createResults),
  real: require('./theory-results-cases')()
}));

// Every leaf that differs, as path: before -> after.
function moves(a, b, at, out) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) moves(a[key], b[key], at + '.' + key, out);
  } else out.push(at + ': ' + JSON.stringify(a) + ' -> ' + JSON.stringify(b));
  return out;
}
const moved = [];
for (const part of ['synthetic', 'real']) {
  now[part].forEach((row, i) => {
    const list = moves(was[part][i], row, part + '[' + i + ']', []);
    if (list.length) moved.push(...list);
  });
}
console.log(moved.length ? moved.slice(0, 60).join('\n') + '\n' + moved.length + ' value(s) differ' : 'The corpus already matches.');
if (moved.length && process.argv.includes('--write')) {
  corpus.gzip = zlib.gzipSync(JSON.stringify(now), { level: 9 }).toString('base64');
  fs.writeFileSync(file, JSON.stringify(corpus, null, 2) + '\n');
  console.log('Written.');
}
