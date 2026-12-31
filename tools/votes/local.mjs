/* The vote service on this machine: the same worker, its database a file (or memory) read by Node. */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import worker, { tally } from './worker.mjs';

function database(file) {
  const db = new DatabaseSync(file);
  db.exec(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  return {
    prepare: sql => ({
      bind(...values) {
        // D1 numbers its parameters (?1, ?2); node:sqlite takes them by name.
        const given = Object.fromEntries(values.map((value, i) => ['?' + (i + 1), value]).filter(([name]) => new RegExp('\\' + name + '(?!\\d)').test(sql)));
        return {
          run: async () => ({ meta: { changes: Number(db.prepare(sql).run(given).changes) } }),
          all: async () => ({ results: db.prepare(sql).all(given) })
        };
      }
    })
  };
}
export function localVotes({ file = ':memory:', origins = '', perAddress = 1, poll } = {}) {
  const env = { DB: database(file), SALT: 'this machine only', ORIGINS: origins, PER_ADDRESS: String(perAddress) };
  /** @param {string} address who asks, which Cloudflare writes on a real request */
  const ask = (path, { method = 'GET', body, origin = origins, address = '127.0.0.1' } = {}) => {
    const headers = { Origin: origin };
    if (address) headers['CF-Connecting-IP'] = address;
    return worker.fetch(new Request('http://votes' + path, { method, body, headers }), env, null, poll);
  };
  /** The standings, read from the database: the service does not give them. @param {any} of */
  ask.standings = async (of = poll) => tally(of.modules, (await env.DB.prepare('SELECT module, ranking, COUNT(*) AS ballots FROM ballots WHERE poll = ?1 GROUP BY module, ranking').bind(of.poll).all()).results);
  return ask;
}
