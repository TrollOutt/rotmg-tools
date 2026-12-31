/*
 * What the three Fame Sweep proposals share. The page keeps its own list of
 * dungeons and collections, out of sight, and stays the only one that counts:
 * this reads it back after every change and passes the presses on to it.
 */
(function () {
  'use strict';
  const page = () => document.getElementById('pageFame');
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const count = n => Math.round(Number(n)).toLocaleString('en');
  let wants = null;
  const kept = window.ROTMG_BUNDLE && ROTMG_BUNDLE.sources && ROTMG_BUNDLE.sources.fameText;
  const known = (kept ? Promise.resolve(kept) : fetch('../data/Fame/client-fame.txt').then(r => r.text())).then(text => { wants = EnchantFame.parse(text, ''); });

  function read() {
    const dungeons = [...document.querySelectorAll('#fameGrid .fame-tile')].map(tile => {
      const name = tile.dataset.dungeon, said = tile.querySelector('.fame-tile-check').textContent, own = wants.byName.get(name);
      const hard = /difficulty ([\d.]+) of 10/.exec(tile.title), art = tile.querySelector('.fame-tile-art');
      return { name, tile, shown: tile.querySelector('.fame-tile-name').textContent, title: tile.title, art: art && art.getAttribute('src') || '',
        runs: said === '✓' ? 1 : Number(said.slice(1)) || 0, first: own ? own.ladder[0].fame : 0, hard: hard ? Number(hard[1]) : 0,
        wanted: tile.classList.contains('is-wanted'), dim: tile.classList.contains('is-dim'),
        pips: [...tile.querySelectorAll('.fame-ladder i')].map(i => i.className), next: tile.querySelector('.fame-tile-worth').innerHTML };
    });
    const collections = [...document.querySelectorAll('#fameCollections .fame-coll')].map(row => {
      const own = wants.collections.find(c => c.id === row.dataset.collection), said = /: (\d+) of (\d+) done/.exec(row.title) || [0, 0, 0];
      return { id: row.dataset.collection, row, name: own.name, needs: new Set(own.needs.map(n => n.what)), have: Number(said[1]), all: Number(said[2]),
        worth: own.absolute, percent: own.relative, left: Number(said[2]) - Number(said[1]), done: row.classList.contains('is-done'),
        on: row.classList.contains('is-focus'), each: row.querySelector('.fame-coll-each').textContent, title: row.title };
    });
    return { dungeons, collections, chosen: collections.filter(c => c.on), sort: document.getElementById('fameSort').value };
  }

  /* draw(model) after each change of the page. host: the node the proposal draws in; its marks:
     data-fm (a dungeon: press = a rung up; right press or Backspace = one back) and data-fc (a collection). */
  function watch(host, draw) {
    const tileOf = name => document.querySelector(`#fameGrid .fame-tile[data-dungeon="${CSS.escape(name)}"]`);
    const back = name => { const less = document.querySelector(`#fameGrid [data-less="${CSS.escape(name)}"]`); if (less) less.click(); };
    host.addEventListener('click', event => {
      const one = event.target.closest('[data-fm]'), coll = event.target.closest('[data-fc]');
      if (one) { const tile = tileOf(one.dataset.fm); if (tile) tile.click(); }
      else if (coll) { const row = document.querySelector(`#fameCollections [data-collection="${CSS.escape(coll.dataset.fc)}"]`); if (row) row.click(); }
    });
    host.addEventListener('contextmenu', event => { const one = event.target.closest('[data-fm]'); if (one) { event.preventDefault(); back(one.dataset.fm); } });
    host.addEventListener('keydown', event => {
      const one = event.target.closest('[data-fm], [data-fc]'); if (!one) return;
      if (one.dataset.fm && ['Backspace', 'Delete', '-'].includes(event.key)) { event.preventDefault(); back(one.dataset.fm); }
      else if (!(one instanceof HTMLButtonElement) && ['Enter', ' '].includes(event.key)) { event.preventDefault(); one.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    });
    return known.then(() => Look.keep('#pageFame', () => {
      if (!document.querySelector('#fameGrid.fame-grid') || !document.querySelector('#fameCollections')?.children.length) return;
      const at = host.contains(document.activeElement) ? document.activeElement.dataset : null;
      draw(read());
      if (at && (at.fm || at.fc)) { const again = host.querySelector(at.fm ? `[data-fm="${CSS.escape(at.fm)}"]` : `[data-fc="${CSS.escape(at.fc)}"]`); if (again) again.focus({ preventScroll: true }); }
    }));
  }
  window.FameModel = { watch, esc, count, page };
})();
