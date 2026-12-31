/*
 * The vote on the new interfaces.
 *
 *   node tests/look-vote.test.js
 *
 * The service (tools/votes/worker.mjs) runs here as it does online, its
 * database in memory; the ballot's own arithmetic is cut out of
 * web/look-vote.js. Nothing here opens a browser or reaches a network.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const looks = path.join(root, 'proposals', 'looks');
const plain = value => JSON.parse(JSON.stringify(value));

/* What is up for the vote exists: its sheet, its picture, and the look the page has now beside it. */
const shipped = JSON.parse(read('proposals/looks/_poll.json'));
assert(shipped.until === '' || Number.isFinite(Date.parse(shipped.until)), '_poll.json: until is a date, or empty while the vote is not open');
for (const [module, names] of Object.entries(shipped.modules)) {
  const ids = Object.keys(names);
  assert(ids[0] === 'n' && ids.length >= 2 && ids.length <= 4, module + ': the look it has now, then one to three proposals');
  for (const id of ids) {
    for (const file of [`shots/${module}-${id}.webp`, ...(id === 'n' ? [] : [`${module}-${id}.css`])]) assert(fs.existsSync(path.join(looks, file)), 'proposals/looks/' + file + ' is missing');
  }
}

/* Giving points: each amount once, and the last one goes by itself. */
{
  const source = read('web/look-vote.js'), from = source.indexOf('  function give('), to = source.indexOf('  /* ---------------- the panel, out of reach');
  assert(from > 0 && to > from, 'web/look-vote.js: the points are not where this test looks for them');
  const { give, ranking } = vm.runInNewContext(source.slice(from, to) + '\n({ give, ranking })');
  const three = ['a', 'b', 'c'], points = {};
  give(three, points, 'b', 3);
  assert.deepEqual(plain(points), { b: 3 });
  assert.equal(ranking(three, points), '', 'an unfinished ballot is not a ranking');
  give(three, points, 'a', 1);
  assert.deepEqual(plain(points), { b: 3, a: 1, c: 2 }, 'the last amount goes by itself');
  assert.equal(ranking(three, points), 'bca');
  give(three, points, 'a', 3);
  assert.deepEqual(plain(points), { b: 1, a: 3, c: 2 }, 'taking an amount another holds swaps the two');
  give(three, points, 'a', 3);
  assert.deepEqual(plain(points), { b: 1, a: 3, c: 2 }, 'pressing a place already given leaves it given');
  const two = {};
  give(['b', 'c'], two, 'c', 2);
  assert.equal(ranking(['b', 'c'], two), 'cb');
}

/* What is left to send, and what was refused: said from what the browser keeps. */
{
  const source = read('web/look-vote.js'), lines = source.split('\n').filter(line => /^  const (opinion|unsent|refused) = /.test(line));
  assert.equal(lines.length, 3);
  const state = (none, points, cast) => plain(vm.runInNewContext("const looksOf = () => ['n', 'a', 'b'], ranking = (ids, points) => ids.every(id => points[id]) ? [...ids].sort((a, b) => points[b] - points[a]).join('') : '';\n"
    + lines.join('\n') + "\n[opinion('index'), unsent('index'), refused('index')]", { kept: { none: none ? { index: true } : {}, points: { index: points }, cast: cast ? { index: cast } : {} } }));
  const all = { a: 3, n: 2, b: 1 };
  assert.deepEqual(state(false, { a: 3 }, ''), ['', false, false], 'an unfinished order is left to do');
  assert.deepEqual(state(false, all, ''), ['anb', true, false], 'an order waits to be sent');
  assert.deepEqual(state(false, all, 'anb'), ['anb', false, false], 'sent');
  assert.deepEqual(state(false, all, 'nab'), ['anb', true, false], 'changed since it was sent');
  assert.deepEqual(state(false, all, '!anb'), ['anb', false, true], 'refused: not asked for again');
  assert.deepEqual(state(true, {}, ''), ['-', true, false], 'no opinion is an answer');
  assert.deepEqual(state(true, {}, 'anb'), ['-', true, false], 'no opinion after a vote takes it back');
}

/* Published only once there is somewhere to count: until then the site carries nothing of it. */
{
  const build = read('tools/build-standalone.js'), page = read('web/index.html');
  for (const tag of ['  <script src="look-loader.js"></script>\n', '<script src="look-vote.js"></script>\n']) assert(page.includes(tag), 'web/index.html no longer has ' + tag.trim());
  const origin = /const VOTE_ORIGIN = '([^']*)';/.exec(read('web/look-vote.js'))[1];
  assert(!read('web/look-vote.js').includes('/results'), 'the page does not ask how the vote stands');
  assert(origin === '' || /^https:\/\/[^/]+$/.test(origin), 'VOTE_ORIGIN is an origin, without a path');
  assert(build.includes('if (voteOrigin[1]) remoteOrigins.push(voteOrigin[1]);'), 'the published policy opens the vote\'s own origin');
  const offline = path.join(root, 'docs', 'Realm-Tools.html');
  if (fs.existsSync(offline)) assert(!fs.readFileSync(offline, 'utf8').includes('rotmg-look-votes'), 'the downloadable copy has no vote');
}

(async () => {
  const load = file => import(require('url').pathToFileURL(path.join(root, file)).href);
  const { connection, tally } = await load('tools/votes/worker.mjs');
  const { localVotes } = await load('tools/votes/local.mjs');

  assert.equal(connection('203.0.113.7'), '203.0.113.7');
  assert.equal(connection('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(connection('2001:db8:0:1::5'), connection('2001:0db8:0000:0001:aaaa:bbbb:cccc:dddd'), 'an IPv6 home is one connection');
  assert.notEqual(connection('2001:db8:0:1::5'), connection('2001:db8:0:2::5'));

  assert.deepEqual(tally({ index: { a: '', b: '' } }, [{ module: 'index', ranking: 'cab', ballots: 2 }, { module: 'gone', ranking: 'ab', ballots: 1 }]),
    { index: { voters: 2, points: { a: 4, b: 2 } } }, 'a withdrawn proposal leaves the order of the others');

  const site = 'https://site.example', poll = { poll: 'p1', modules: { index: { a: 'A', b: 'B', c: 'C' }, training: { b: 'B', c: 'C' }, home: { a: 'A' } } };
  const ask = localVotes({ origins: site, poll });
  const voter = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const cast = async (who, order, { address = '203.0.113.' + who, module = 'index', ...rest } = {}) => {
    const answer = await ask('/vote', { method: 'POST', address, body: JSON.stringify({ poll: 'p1', module, voter: voter(who), order: [...order], ...rest.ballot }), origin: rest.origin || site });
    return [answer.status, await answer.json()];
  };
  const points = async module => (await ask.standings())[module];

  assert.equal((await cast(1, 'bac'))[0], 200);
  assert.deepEqual(await points('index'), { voters: 1, points: { a: 2, b: 3, c: 1 } }, '3 points, then 2, then 1');
  assert.equal((await cast(1, 'cab', { address: '198.51.100.9' }))[0], 200, 'the same browser changes its vote from anywhere');
  assert.deepEqual(await points('index'), { voters: 1, points: { a: 2, b: 1, c: 3 } }, 'changed, not added');
  assert.deepEqual(await cast(2, 'abc', { address: '203.0.113.1' }), [409, { error: 'address' }], 'another browser on the same connection is refused');
  assert.equal((await cast(2, 'cb', { address: '203.0.113.1', module: 'training' }))[0], 200, 'but each page is its own vote');
  assert.deepEqual(await points('training'), { voters: 1, points: { b: 1, c: 2 } }, 'two proposals: 2 points, then 1');
  const rush = await Promise.all([11, 12, 13, 14].map(who => cast(who, 'abc', { address: '192.0.2.1' })));
  assert.deepEqual(rush.map(one => one[0]).sort(), [200, 409, 409, 409], 'at once, one of them counts');
  assert.deepEqual(await points('index'), { voters: 2, points: { a: 5, b: 3, c: 4 } });

  for (const [order, more, status] of [['ab', {}, 400], ['aab', {}, 400], ['abz', {}, 400], ['a', { module: 'home' }, 400], ['abc', { module: 'constructor' }, 400],
    ['abc', { ballot: { voter: 'me' } }, 400], ['abc', { ballot: { poll: 'p0' } }, 410], ['abc', { origin: 'https://other.example' }, 403]]) {
    assert.equal((await cast(20, order, more))[0], status, order + ' ' + JSON.stringify(more));
  }
  assert.equal((await ask('/vote', { method: 'POST', body: 'x'.repeat(500) })).status, 413);
  assert.equal((await ask('/vote', { method: 'POST', body: '{' })).status, 400);
  assert.equal((await ask('/vote', { method: 'POST', body: '{' })).headers.get('Access-Control-Allow-Origin'), site);
  assert.deepEqual(await points('index'), { voters: 2, points: { a: 5, b: 3, c: 4 } }, 'nothing refused was counted');

  /* No opinion after all: the ballot is taken back, this browser's only, and the connection may vote again. */
  assert.deepEqual(await cast(1, ''), [200, { ok: true }]);
  assert.deepEqual(await points('index'), { voters: 1, points: { a: 3, b: 2, c: 1 } }, 'one ballot less');
  assert.equal((await cast(2, 'cba', { address: '203.0.113.1' }))[0], 200, 'the connection is free again');

  /* How the vote stands is told to nobody, a voter included. */
  assert.equal((await ask('/results')).status, 404);
  assert.deepEqual((await cast(2, 'cab', { address: '203.0.113.1' }))[1], { ok: true, changed: true });

  /* Open until its last minute, closed after it. */
  for (const [until, status] of [[Date.now() + 6e4, 200], [Date.now() - 1, 410]]) {
    const timed = localVotes({ origins: site, poll: { ...poll, until: new Date(until).toISOString() } });
    const answer = await timed('/vote', { method: 'POST', body: JSON.stringify({ poll: 'p1', module: 'index', voter: voter(1), order: ['a', 'b', 'c'] }) });
    assert.equal(answer.status, status);
    assert.equal((await timed.standings()).index.voters, status === 200 ? 1 : 0);
  }

  /* The address is never written down. */
  const file = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'votes-')), 'v.sqlite');
  const kept = localVotes({ file, origins: site, poll });
  assert.equal((await kept('/vote', { method: 'POST', address: '203.0.113.77', body: JSON.stringify({ poll: 'p1', module: 'index', voter: voter(1), order: ['a', 'b', 'c'] }) })).status, 200);
  const bytes = fs.readdirSync(path.dirname(file)).map(name => fs.readFileSync(path.join(path.dirname(file), name), 'latin1')).join('');
  assert(bytes.includes(voter(1)) && !bytes.includes('203.0.113.77'), 'the database holds the ballot and not the address');

  console.log('Vote on the new interfaces: ballot, points, one per connection, until its last day.');
})().catch(error => { console.error(error); process.exit(1); });
