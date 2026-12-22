'use strict';
/*
 * The published Index, written back as its publisher writes it.
 *
 * tools/database/publish_index.py writes data/Index/index.json in Python: a
 * very small number as 1e-06 and the keys that are numbers in the order of
 * their letters, where JSON.stringify says 0.000001 and puts them by value. A
 * tool that corrects a few records (tools/refresh-*.js) reads the file, changes
 * them and writes it with this, so that nothing else in thirteen megabytes
 * moves. `read` refuses a file this would not give back byte for byte.
 */
const number = v => (v !== 0 && Math.abs(v) < 1e-4 ? v.toExponential().replace(/e-(\d)$/, 'e-0$1') : JSON.stringify(v));
const keysOf = o => { const keys = Object.keys(o); return keys.some(k => /^\d+$/.test(k)) ? keys.sort() : keys; };
const write = v => (Array.isArray(v) ? '[' + v.map(write).join(',') + ']'
  : v && typeof v === 'object' ? '{' + keysOf(v).filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + write(v[k])).join(',') + '}'
    : typeof v === 'number' ? number(v) : JSON.stringify(v));

const stringify = value => write(value) + '\n';
function parse(text) {
  const value = JSON.parse(text);
  if (stringify(value) !== text) throw new Error('this file was not written by publish_index.py: it would not keep its bytes');
  return value;
}
/* The keys of what a record holds, in the order the publisher keeps them. */
const sorted = value => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => [k, sorted(value[k])]))
    : value);
/* The record with a field set, beside the one it stands after when it is new, or without it. */
function withField(record, field, value, after) {
  const out = {};
  for (const [key, had] of Object.entries(record)) {
    if (key !== field) out[key] = had;
    else if (value !== undefined) out[key] = sorted(value);
    if (key === after && !(field in record) && value !== undefined) out[field] = sorted(value);
  }
  if (value !== undefined && !(field in out)) out[field] = sorted(value);
  return out;
}

module.exports = { parse, stringify, sorted, withField };
