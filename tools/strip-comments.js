'use strict';
/*
 * The comments that stand on lines of their own, left out of a page.
 *
 * The site's sources explain themselves at length, and the page it serves is
 * those sources written into one document: read by a browser, a third of the
 * weight of its scripts and styles was explanation. tools/build-standalone.js
 * takes it out of the served page only. The files in web/ keep every word,
 * and so do the copy made to be downloaded and the scripts loaded beside the
 * page.
 *
 * Nothing else is touched: no renaming, no reflowing, no comment that shares
 * its line with code. So what runs is the source, line for line, and an error
 * still names something that can be searched for. A comment saying who a thing
 * belongs to is kept.
 */
const KEEP = /licen[cs]e|copyright|\bGPL\b|@preserve/i;
/* After one of these, a slash opens a pattern; after anything else it divides. */
const BEFORE_PATTERN = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'await', 'yield']);

/** Every comment of a script, as [start, end) with the end before the newline. */
function commentsOfScript(text) {
  const found = [];
  const inTemplate = [];           // the brace depth each open ${ } was entered at
  let at = 0, depth = 0, last = '';
  const template = () => {         // from inside a template to its end, or to its next ${
    while (at < text.length) {
      if (text[at] === '\\') { at += 2; continue; }
      if (text[at] === '`') { at++; last = '`'; return; }
      if (text[at] === '$' && text[at + 1] === '{') { at += 2; inTemplate.push(++depth); last = '{'; return; }
      at++;
    }
  };
  while (at < text.length) {
    const ch = text[at], next = text[at + 1];
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', at);
      found.push([at, end < 0 ? text.length : end]);
      at = end < 0 ? text.length : end;
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', at + 2);
      found.push([at, end < 0 ? text.length : end + 2]);
      at = end < 0 ? text.length : end + 2;
    } else if (ch === '"' || ch === "'") {
      for (at++; at < text.length && text[at] !== ch && text[at] !== '\n'; at++) if (text[at] === '\\') at++;
      at++;
      last = ch;
    } else if (ch === '`') {
      at++;
      template();
    } else if (ch === '/' && (last === '' || BEFORE_PATTERN.has(last) || /^[([{,;=:!&|?+\-*%~^<>}]$/.test(last))) {
      let bracket = false;
      for (at++; at < text.length && text[at] !== '\n'; at++) {
        if (text[at] === '\\') at++;
        else if (text[at] === '[') bracket = true;
        else if (text[at] === ']') bracket = false;
        else if (text[at] === '/' && !bracket) break;
      }
      at++;
      last = '/re/';
    } else if (/[\w$]/.test(ch)) {
      const from = at;
      while (at < text.length && /[\w$]/.test(text[at])) at++;
      last = text.slice(from, at);
    } else {
      at++;
      if (ch === '{') depth++;
      if (ch === '}') {
        if (inTemplate[inTemplate.length - 1] === depth) { inTemplate.pop(); depth--; template(); continue; }
        depth--;
      }
      if (!/\s/.test(ch)) last = ch;
    }
  }
  return found;
}

/** And of a stylesheet, where only a quoted string can hide one. */
function commentsOfStyle(text) {
  const found = [];
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '"' || text[at] === "'") {
      const quote = text[at];
      for (at++; at < text.length && text[at] !== quote && text[at] !== '\n'; at++) if (text[at] === '\\') at++;
    } else if (text[at] === '/' && text[at + 1] === '*') {
      const end = text.indexOf('*/', at + 2);
      found.push([at, end < 0 ? text.length : end + 2]);
      at = (end < 0 ? text.length : end + 2) - 1;
    }
  }
  return found;
}

function without(text, comments) {
  let out = '', from = 0;
  for (const [start, end] of comments) {
    const line = text.lastIndexOf('\n', start - 1) + 1;
    let after = end;
    while (after < text.length && (text[after] === ' ' || text[after] === '\t' || text[after] === '\r')) after++;
    // Something else stands on its first line or on its last: it stays, exactly as written.
    if (text.slice(line, start).trim() || (after < text.length && text[after] !== '\n')) continue;
    if (KEEP.test(text.slice(start, end))) continue;
    out += text.slice(from, line);
    from = Math.min(text.length, after + 1);
  }
  return out + text.slice(from);
}

const stripScript = text => without(text, commentsOfScript(text));
const stripStyle = text => without(text, commentsOfStyle(text));

module.exports = { stripScript, stripStyle };
