/*
 * The Ledger: what a line of gear says under its name is put back in columns -
 * damage, shots, range, mana, then the eight stats - and the name of each part of the
 * list becomes the head of its table. The page's own lines and buttons stay as they
 * are; the words under the name are only hidden while the columns say them.
 */
(function () {
  'use strict';
  const STATS = [['HP', '#58cfda'], ['MP', '#f4d24c'], ['ATT', '#ca46dd'], ['DEF', '#8b9cb3'], ['SPD', '#58da6e'], ['DEX', '#ff5f2a'], ['VIT', '#dd0c32'], ['WIS', '#4b9be7']];
  const FACTS = [['dmg', 'Damage'], ['shots', 'Shots'], ['range', 'Range'], ['cost', 'Mana']];
  const cell = (kind, text, colour) => { const one = document.createElement('i'); one.className = 'rg rg-' + kind; one.textContent = text; if (colour) one.style.color = colour; return one; };

  /* What the words of one line say, by column. */
  function read(line) {
    const said = { stats: {}, note: '' };
    for (const part of line.children) {
      if (part.matches('.ixb-holder')) continue;
      const figures = part.querySelectorAll('b');
      if (figures.length) {
        for (const one of figures) {
          const m = /^([+\-−]?[\d.,]+)\s*(\w+)$/.exec(one.textContent.trim());
          if (!m) said.note += one.textContent + ' ';
          else if (m[2] === 'MP' && !/^[+\-−]/.test(m[1])) said.cost = m[1];
          else said.stats[m[2]] = [m[1], one.style.color];
        }
        continue;
      }
      const text = part.textContent.replace(/\u00a0/g, ' '), hit = /^([\d.,–]+)(?: (?:×|up to ×)([\d–]+))? dmg(?: \+(\d+) shots?)?/.exec(text), far = /range ([\d.]+)/.exec(text);
      if (!hit && !far) { said.note += text; continue; }
      if (hit) { said.dmg = hit[1]; if (hit[2]) said.shots = '×' + hit[2]; if (hit[3]) said.shots = '+' + hit[3]; }
      if (far) said.range = far[1];
    }
    return said;
  }

  /* Where the columns do not fit, the words come back: without the dot between them. */
  function apart(line) {
    for (const one of [...line.children]) {
      if (one.children.length || !one.textContent.includes(' · ')) continue;
      const [first, ...rest] = one.textContent.split(' · ');
      one.textContent = first;
      one.after(...rest.map(text => { const next = document.createElement('span'); next.textContent = text; return next; }));
    }
    return line;
  }

  function table(rows) {
    const lines = [...rows.children].filter(row => row.querySelector('.ixb-line'));
    if (!lines.length) { rows.classList.toggle('has-place', !!rows.querySelector('.ixb-sub-l')); return head(rows, null); }
    const used = new Set((rows.dataset.used || '').split(' ').filter(Boolean));
    const found = lines.map(row => row.rgSaid || (row.rgSaid = read(apart(row.querySelector('.ixb-line')))));
    for (const said of found) {
      for (const [k] of FACTS) if (said[k]) used.add(k);
      for (const k of Object.keys(said.stats)) used.add(k);
    }
    const facts = FACTS.filter(([k]) => used.has(k)), stats = STATS.filter(([k]) => used.has(k)), key = [...facts, ...stats].map(([k]) => k).join(' ');
    rows.dataset.used = key;
    rows.classList.add('is-table');
    const widths = { dmg: '74px', shots: '36px', range: '38px', cost: '38px' };
    const cols = '36px minmax(0, 1fr) ' + facts.map(([k]) => widths[k]).join(' ') + ' ' + stats.map(() => 'minmax(29px, 36px)').join(' ') + ' 52px';
    // Two tables side by side only where a name still has its room: 170 px for it, and what the columns take.
    const least = 36 + 170 + 52 + stats.length * 31 + facts.reduce((sum, [k]) => sum + parseFloat(widths[k]), 0) + 'px';
    rows.style.setProperty('--cols', cols);
    rows.style.setProperty('--least', least);
    lines.forEach((row, at) => {
      if (row.dataset.rg === key) return;
      row.dataset.rg = key;
      row.querySelectorAll(':scope > .rg').forEach(one => one.remove());
      const said = found[at], end = row.querySelector('.ixb-end'), cells = [];
      if (said.note && !said.dmg && !Object.keys(said.stats).length) {
        const note = cell('note', said.note.trim()); note.style.gridColumn = '3 / span ' + (facts.length + stats.length); cells.push(note);
      } else {
        for (const [k] of facts) cells.push(cell(k, said[k] || ''));
        for (const [k] of stats) cells.push(cell('stat', said.stats[k] ? said.stats[k][0] : '', said.stats[k] && said.stats[k][1]));
      }
      if (end) end.before(...cells); else row.append(...cells);
    });
    head(rows, key, cols, facts, stats, least);
  }

  /* The head of a table: the part's own name, and what each column is. */
  function head(rows, key, cols, facts, stats, least) {
    let top = rows.previousElementSibling;
    if (!key) return;
    if (!top || !top.matches('.ixb-grp, .rg-bare')) { top = Look.el('<div class="rg-bare"></div>'); rows.before(top); }
    if (top.dataset.rg === key) return;
    top.dataset.rg = key;
    top.classList.add('is-table');
    top.style.setProperty('--least', least);
    top.querySelectorAll('.rg-labels').forEach(one => one.remove());
    const labels = Look.el('<span class="rg-labels" aria-hidden="true"></span>');
    for (let n = 0; n < 4; n++) {
      const set = Look.el('<span class="rg-set"><i></i><i></i></span>');
      set.style.gridTemplateColumns = cols;
      set.append(...facts.map(([k, say]) => cell(k, say)), ...stats.map(([k, colour]) => cell('stat', k, colour)));
      labels.append(set);
    }
    top.append(labels);
  }

  /* The heads of the tables hold under the line of tools, whatever its height. */
  const bar = root => { const line = root.querySelector('.ixb-head > .ixb-right') || root.querySelector('.ixb-head > div'); if (line) root.style.setProperty('--bar', Math.max(42, line.offsetHeight) + 'px'); };
  function dress(root) { for (const one of root.querySelectorAll('.ixb-evlines b')) if (one.textContent.includes(' · ')) one.textContent = one.textContent.replaceAll(' · ', ', '); }
  Look.keep('#ixbMid', root => { if (root.matches('.il-wait')) return; if (!root.matches('.il-on')) for (const rows of root.querySelectorAll('.ixb-rows')) table(rows); bar(root); dress(root); });
  /*
   * One kind is a page of the register: its table fills the pane and is turned, and the kinds,
   * with what the filters leave of each, are the branches of the tree at the left.
   */
  const script = document.createElement('script'); script.src = 'looks/index-list.js';
  script.onload = () => IndexList({
    sheet: false, fill: true, whole: 150, grow: [2, 5 / 3, 4 / 3], sizes: () => [], dress,
    nav: menu => { const open = document.querySelector('#ixbRail .ixb-fams > .ixb-fam:is(.is-on, .is-in)'); if (open) open.after(menu); },
    page: (rows, live) => {
      if (!rows.matches('.ixb-rows')) return;
      // The answers to a search are of every family: no columns for them, what each one is stands at the end of its line.
      if (!live.fam) { rows.classList.add('is-mixed'); for (const line of rows.querySelectorAll('.ixb-line')) apart(line); return; }
      delete rows.dataset.used;
      rows.classList.remove('is-table', 'has-place');
      table(rows);
      const top = rows.previousElementSibling;
      if (top) top.prepend(live.shown ? live.shown.title : live.root.querySelector('h2').lastChild.textContent.replace(/^[ ›]+/, ''));
    }
  });
  document.head.append(script);
  Look.ready('#ixbMid').then(root => new ResizeObserver(() => bar(root)).observe(root));
  Look.keep('#ixCard', root => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let one = walk.nextNode(); one; one = walk.nextNode()) if (one.data.includes(' · ')) one.data = one.data.replaceAll(' · ', ', ');
  });
})();
