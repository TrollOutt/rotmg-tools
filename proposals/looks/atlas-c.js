/*
 * "The HUD": the map worn the way the game wears its own screen. The tools are a row
 * of inventory slots at the bottom, the talk stands at the bottom left with the search
 * as the line under it, the place under the pointer is announced at the top, and what
 * is opened is the game's side window.
 */
(function () {
  'use strict';
  /* A list turned by pages: a row the foot of the page would cut is not shown there, it is on the next one, whole. */
  function trim(list, rows) {
    const at = list.getBoundingClientRect(); let cut = 0;
    if (list.classList.contains('is-paged')) for (const one of list.querySelectorAll(rows)) { const r = one.getBoundingClientRect(); if (r.height && r.height < at.height && r.top < at.bottom - 1 && r.bottom > at.bottom + 1) cut = Math.max(cut, at.bottom - r.top); }
    list.style.clipPath = cut && cut < at.height * .6 ? 'inset(0 0 ' + Math.ceil(cut) + 'px 0)' : '';
  }

  function dress(frame) {
    let w, d;
    try { w = frame.contentWindow; d = frame.contentDocument; } catch (e) { return; }
    if (!d || !d.getElementById('knobs') || d.documentElement.classList.contains('lk-atlas')) return;
    d.documentElement.classList.add('lk-atlas');
    const sheet = d.createElement('link'); sheet.rel = 'stylesheet'; sheet.href = new URL('looks/atlas-c.css', document.baseURI).href; d.head.append(sheet);
    // The page's own pixel letters, for the frame too.
    const letters = document.querySelector('link[href*="Jersey"]') || [...document.styleSheets].find(s => /Jersey/.test(s.href || ''));
    if (letters) { const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = letters.href; d.head.append(l); }
    const id = name => d.getElementById(name), hud = id('hud'), small = w.matchMedia('(max-width: 620px)'), panel = id('panel');
    Look.wear(d.documentElement);                     // the reader's colour, in this document too

    // The talk and its line, one block; the slots and what stands over them, another.
    const talk = Object.assign(d.createElement('div'), { id: 'lkTalk' }), belt = Object.assign(d.createElement('div'), { id: 'lkBelt' });
    talk.append(id('chat'), id('find'));
    belt.append(id('watching'), id('knobs'));
    hud.append(talk, belt, id('zone'));

    // The world stands clear of the slots.
    const home = w.homeView;
    w.homeView = box => { const at = home(box); return Object.assign({}, at, { scale: Math.max(.02, at.scale * (small.matches ? 1 : .86)) }); };

    /*
     * One part of a place at a time, only where both do not stand in the window: what falls there, or who lives there,
     * under the same two headings. The one opened folds the other; which one it was is kept from place to place.
     */
    const body = d.getElementById('panelBody'); let folk = false;
    const ROWS = '.gate, .tiers, .drops-row > *, .tier-run';
    const share = () => {
      const fall = body.querySelector('.fold-part'), who = d.getElementById('castPart');
      panel.classList.remove('lk-one', 'lk-folk');
      if (small.matches || !panel.classList.contains('is-open') || !fall || !who || fall.classList.contains('folded')) return;
      const list = fall.querySelector('.fold-body'), bar = fall.querySelector('.look-pages');
      if (bar) bar.hidden = true;                    // it takes room of its own: without it first
      if (body.scrollHeight <= body.clientHeight + 1) return;
      if (body.querySelector('.is-sought')) folk = !fall.querySelector('.is-sought');
      panel.classList.add('lk-one'); panel.classList.toggle('lk-folk', folk);
      fall.querySelector('.fold').setAttribute('aria-expanded', String(!folk));
      if (bar) list.lookPages(); else if (!folk && list.scrollHeight > list.clientHeight + 1) Look.pages(list, { row: ROWS });
      trim(list, ROWS); list.onscroll = () => trim(list, ROWS);
    };
    // Where the window has the width, the panel opens wider than the viewer's own 420, unless the reader has pulled it to a width.
    let pulled = ''; try { pulled = w.localStorage.getItem('atlas.panel'); } catch (e) { /* no storage */ }
    if (!pulled && w.innerWidth >= 1600) { w.postMessage({ rotmg: 'panel-width', wide: 484 }, '*'); setTimeout(() => panel.classList.remove('is-sizing'), 200); }
    let asked = false;
    const ask = () => { if (!asked) { asked = true; w.requestAnimationFrame(() => { asked = false; share(); }); } };
    new w.MutationObserver(ask).observe(body, { childList: true, subtree: true });
    new w.ResizeObserver(ask).observe(panel);
    new w.MutationObserver(ask).observe(d.documentElement, { attributes: true, attributeFilter: ['style'] });
    body.addEventListener('click', event => {
      if (!panel.classList.contains('lk-one')) { if (event.target.closest('.fold')) ask(); return; }
      if (event.target.closest('.fold')) { event.stopPropagation(); folk = !folk; share(); }
      else if (event.target.closest('[data-tab]')) { folk = true; share(); }
    }, true);
    body.addEventListener('load', ask, true);            // a picture that arrives takes its room
    body.addEventListener('focusin', event => { if (event.target.closest('[data-tab]') && panel.classList.contains('lk-one') && !folk) { folk = true; ask(); } });

    /* A finger has no place of its own over the map: only what it presses is named. */
    const touch = d.createElement('script'); touch.textContent = "canvas.addEventListener('pointermove', event => { if (event.pointerType !== 'mouse') { pointer = null; hovered = 0; hoveredBeacon = null; } });"; d.head.append(touch);

    const size = img => { if (img.naturalWidth) img.style.width = img.style.height = img.naturalWidth * (img.closest('.beast') ? .5 : 1) + 'px'; };
    const faces = () => { for (const img of d.querySelectorAll('#panelBody img.face')) if (img.complete && img.naturalWidth) size(img); else img.addEventListener('load', () => size(img), { once: true }); };
    new w.MutationObserver(faces).observe(id('panelBody'), { childList: true, subtree: true }); faces();
  }
  /* The record opened beside the map is turned as well. */
  Look.ready('#atlasIndexCard').then(card => {
    const rows = 'a, button, p, summary, h2, h3, h4, img, canvas, .pd-node, .ix-block > *', small = matchMedia('(max-width: 820px), (pointer: coarse)');
    if (small.matches) return;
    Look.pages(card, { row: rows });
    let asked = false; const ask = () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; trim(card, rows); }); } };
    card.addEventListener('scroll', ask, { passive: true }); card.addEventListener('load', ask, true);
    new MutationObserver(ask).observe(card, { childList: true, subtree: true }); new ResizeObserver(ask).observe(card);
  });
  Look.ready('#realmFrame').then(frame => { frame.addEventListener('load', () => dress(frame)); dress(frame); });
})();
