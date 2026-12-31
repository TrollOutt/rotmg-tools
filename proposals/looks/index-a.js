/*
 * The Codex. On the overview each light is told how many pictures it holds (its width
 * follows, index-a.css), and no picture is drawn twice: neither the one its family already
 * has in the row over it, nor two things that look the same. Facts the page joins with a middle dot stand apart.
 */
(function () {
  'use strict';
  const apart = text => { const one = document.createElement('span'); one.dataset.cut = ''; one.textContent = text; return one; };
  // Which cut of which sheet a picture is, whatever its size on screen.
  const cut = one => one.src || one.style.backgroundPosition.split(' ').map(x => (parseFloat(x) / parseFloat(one.style.backgroundSize)).toFixed(4)) + one.style.backgroundImage;

  function dress(root) {
    for (const card of root.querySelectorAll('.ixb-hub > .ixb-famcard')) {
      const strip = card.querySelector('.ixb-strip'), own = card.querySelector('.ixb-tpic > *');
      if (!strip || !own) continue;
      const seen = new Set(card.matches('.is-new') ? [] : [cut(own)]);
      for (const one of strip.children) { const it = cut(one.firstElementChild); one.hidden = seen.has(it); seen.add(it); }
      card.style.setProperty('--n', strip.children.length);
    }
    // Whole rows only, now that the lights have their widths.
    for (const strip of root.querySelectorAll('.ixb-hub .ixb-strip')) {
      for (const one of strip.children) one.style.visibility = one.offsetTop + one.offsetHeight > strip.clientHeight + 1 ? 'hidden' : '';
    }
    for (const one of root.querySelectorAll('.ixb-line > span:not([data-cut]), .ixb-sub-l:not(.ixb-line):not([data-cut])')) {
      one.dataset.cut = '';
      if (one.children.length || !one.textContent.includes(' · ')) continue;
      const [first, ...rest] = one.textContent.split(' · ');
      one.textContent = first;
      if (one.matches('.ixb-sub-l')) for (const part of rest) { const next = apart(part); next.style.marginLeft = '9px'; one.append(next); }
      else one.after(...rest.map(apart));
    }
    for (const one of root.querySelectorAll('.ixb-evlines b')) if (one.textContent.includes(' · ')) one.textContent = one.textContent.replaceAll(' · ', ', ');
  }
  Look.keep('#ixbMid', dress);
  /*
   * A family is a sheet: its kinds as unequal lights, as on the overview, each with its first
   * things and what is left of it. Opened, a kind has the whole page, its sisters on a line over it.
   */
  const script = document.createElement('script'); script.src = 'looks/index-list.js';
  script.onload = () => IndexList({
    sheet: true, fill: true, grow: [2, 1.5, 1.25], dress, edge: { x: 27, y: 46 },
    sizes: (view, kinds, family) => family === 'enchants' && view === 'rows' ? [{ w: 196, h: 46, px: 40, says: 'line' }]
      : view === 'wall' && kinds < 8 ? [{ w: 128, h: 118, px: 64, says: 'name' }, { w: 102, h: 100, px: 48, says: 'name' }]
      : [{ w: 84, h: 84, px: 80 }, { w: 68, h: 68, px: 64 }, { w: 52, h: 52, px: 48 }]
  });
  document.head.append(script);
  Look.keep('#ixCard', root => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let one = walk.nextNode(); one; one = walk.nextNode()) if (one.data.includes(' · ')) one.data = one.data.replaceAll(' · ', ', ');
  });
})();
