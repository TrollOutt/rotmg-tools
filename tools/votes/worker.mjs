/*
 * The votes on the new interfaces: a small service apart from the site, which
 * is only files and cannot count anything (Cloudflare Worker, D1 database).
 *
 *   POST /vote      { poll, module, voter, order: ["b","a","c"] }   best first
 *   GET  /results   { poll, modules: { index: { voters, points: { n, a, b, c } } } }
 *
 * A ballot ranks every look of one page, the one it has now among them (n):
 * the first of n is worth n points, the last 1 (a Borda count).
 *
 * One ballot each, without an account:
 *   - the browser keeps a random number (voter): voting again with it changes
 *     the ballot, it never adds one;
 *   - a connection counts once per page (PER_ADDRESS): another browser, or the
 *     same one with its storage emptied, is refused from the same address.
 * The address itself is never written down: what is kept is its HMAC under a
 * secret (SALT) that only the service holds. An IPv6 home is a whole /64, so
 * that is what counts as one connection.
 */
import CANDIDATES from '../../proposals/looks/_poll.json' with { type: 'json' };

const VOTER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The part of an address that stands for one connection. */
export function connection(address) {
  if (!address.includes(':')) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  const [head, tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const whole = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return whole.slice(0, 4).map(part => part.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

async function sealed(secret, text) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mark = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes.encode(text)));
  return [...mark.slice(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Points per proposal from the ballots: the first of n is worth n, the last 1. */
export function tally(modules, rows) {
  const out = {};
  for (const [module, looks] of Object.entries(modules)) out[module] = { voters: 0, points: Object.fromEntries(Object.keys(looks).map(id => [id, 0])) };
  for (const { module, ranking, ballots } of rows) {
    const at = out[module];
    // A ballot from before a proposal was withdrawn: its order still holds for those left.
    const order = at ? [...ranking].filter(id => id in at.points) : [];
    if (!at || order.length !== Object.keys(at.points).length) continue;
    at.voters += ballots;
    order.forEach((id, i) => { at.points[id] += (order.length - i) * ballots; });
  }
  return out;
}

async function vote(request, env, poll) {
  const text = await request.text();
  if (text.length > 400) return [413, { error: 'size' }];
  let ballot; try { ballot = JSON.parse(text); } catch { return [400, { error: 'json' }]; }
  const { module, voter, order } = ballot || {};
  if (!ballot || ballot.poll !== poll.poll || (poll.until && Date.now() > Date.parse(poll.until))) return [410, { error: 'closed' }];
  const looks = Object.hasOwn(poll.modules, module) ? Object.keys(poll.modules[module]) : [];
  if (looks.length < 2) return [400, { error: 'module' }];
  if (typeof voter !== 'string' || !VOTER.test(voter)) return [400, { error: 'voter' }];
  if (!Array.isArray(order) || order.length !== looks.length || !looks.every(id => order.includes(id))) return [400, { error: 'order' }];
  const address = request.headers.get('CF-Connecting-IP');
  if (!address || !env.SALT) return [500, { error: 'setup' }];
  const from = await sealed(env.SALT, poll.poll + '|' + connection(address));
  const ranking = order.join(''), now = new Date().toISOString();
  const changed = await env.DB.prepare('UPDATE ballots SET ranking = ?1, at = ?2 WHERE poll = ?3 AND module = ?4 AND voter = ?5')
    .bind(ranking, now, poll.poll, module, voter).run();
  if (changed.meta.changes) return [200, { ok: true, changed: true }];
  // Counting and writing in one statement: two requests at once cannot both slip under the limit.
  const added = await env.DB.prepare('INSERT INTO ballots (poll, module, voter, address, ranking, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6'
    + ' WHERE (SELECT COUNT(*) FROM ballots WHERE poll = ?1 AND module = ?2 AND address = ?4) < ?7'
    + ' ON CONFLICT (poll, module, voter) DO UPDATE SET ranking = excluded.ranking, at = excluded.at')
    .bind(poll.poll, module, voter, from, ranking, now, Number(env.PER_ADDRESS) || 1).run();
  return added.meta.changes ? [200, { ok: true }] : [409, { error: 'address' }];
}

async function results(env, poll) {
  const { results: rows } = await env.DB.prepare('SELECT module, ranking, COUNT(*) AS ballots FROM ballots WHERE poll = ?1 GROUP BY module, ranking').bind(poll.poll).all();
  return { poll: poll.poll, modules: tally(poll.modules, rows) };
}

export default {
  async fetch(request, env, _context, poll = CANDIDATES) {
    const url = new URL(request.url), origin = request.headers.get('Origin') || '';
    const known = (env.ORIGINS || '').split(',').map(text => text.trim()).filter(Boolean);
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (known.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const say = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status, headers });
    if (request.method === 'OPTIONS') {
      Object.assign(headers, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
      return say(204, null);
    }
    try {
      if (url.pathname === '/results' && request.method === 'GET') return say(200, await results(env, poll));
      if (url.pathname === '/vote' && request.method === 'POST') {
        if (!known.includes(origin)) return say(403, { error: 'origin' });
        const [status, body] = await vote(request, env, poll);
        return say(status, status === 200 ? { ...body, results: (await results(env, poll)).modules } : body);
      }
      return say(404, { error: 'path' });
    } catch (error) {
      console.error(error);
      return say(500, { error: 'service' });
    }
  }
};
