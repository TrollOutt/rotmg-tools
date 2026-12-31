'use strict';
/*
 * A new interface being tried, worn before anything is drawn (?look=index-b).
 *
 * The proposals are kept apart from the site (proposals/looks, published as
 * looks/): a stylesheet over the page's own, and a script that runs once the
 * page's are done. Without the parameter nothing here does anything.
 *
 * What the reader chose in the Style panel holds: their colour is the one the
 * proposal is drawn in (looks/_kit.js), and choosing another is kept as ever.
 * The menu's place, the theme, the background and the frame are the proposal's
 * own: the page is told the plain ones, their rows leave the panel, and the
 * reader's are left as they were.
 *
 * Which ones may be voted for, and the vote itself: look-vote.js.
 */
(() => {
  /** @type {any} The browser: the type check has no DOM (tsconfig.json). */
  const host = globalThis;
  const asked = /[?&]look=([a-z]+-[a-c])(?=&|$)/.exec(host.location.search);
  if (!asked || asked[1].startsWith('training-')) return;   // the Training Ground is a page of its own: look-vote.js dresses it
  const look = asked[1], style = 'rotmg-ui-style-v2', store = host.Storage.prototype, get = store.getItem, set = store.setItem;
  host.document.documentElement.dataset.look = look;
  const own = () => { try { return JSON.parse(get.call(host.localStorage, style) || '{}') || {}; } catch (e) { return {}; } };
  store.getItem = function (/** @type {string} */ key) {
    return key === style ? JSON.stringify({ ...own(), theme: '', nav: 'bar', bg: 'simple', frame: 'simple' }) : get.call(this, key);
  };
  store.setItem = function (/** @type {string} */ key, /** @type {string} */ value) {
    if (key !== style) { set.call(this, key, value); return; }
    const { color, custom, tint } = JSON.parse(value);
    set.call(this, key, JSON.stringify({ ...own(), color, custom, tint }));
  };
  // Written, not appended: the page waits for the sheet, and the proposal's script comes after every one of the page's.
  host.document.write('<style>.ui-style-row:has([data-ui-nav-pick], [data-ui-theme-pick], [data-ui-look], [data-ui-bg], [data-ui-frame], [data-ui-slide="clear"]), .ui-style-reset { display: none !important; }</style>'
    + '<link rel="stylesheet" href="looks/' + look + '.css"><script src="looks/_kit.js"></' + 'script>'
    + '<script defer src="looks/' + look + '.js"></' + 'script>');
})();
