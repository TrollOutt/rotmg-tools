/* What every proposal's script can use. Loaded in the head, before the page. */
(function () {
  'use strict';
  /* The node, once it is in the page. */
  function ready(selector) {
    return new Promise(done => {
      const now = document.querySelector(selector);
      if (now) return done(now);
      const watch = new MutationObserver(() => { const one = document.querySelector(selector); if (one) { watch.disconnect(); done(one); } });
      watch.observe(document, { childList: true, subtree: true });
    });
  }
  /*
   * The pages write their boxes again (innerHTML) on nearly every action, so what a
   * proposal adds or moves is put back each time: fn(root) runs now and after every
   * change under the node, once a frame, and its own changes do not call it again.
   */
  function keep(selector, fn, options) {
    return ready(selector).then(root => {
      let asked = false;
      const watch = new MutationObserver(() => { if (!asked) { asked = true; requestAnimationFrame(run); } });
      const listen = () => watch.observe(root, Object.assign({ childList: true, subtree: true }, options));
      function run() { asked = false; watch.disconnect(); try { fn(root); } catch (error) { console.error('look:', error); } listen(); }
      run();
      return run;
    });
  }
  function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

  /*
   * The reader's colour (Style panel). A proposal is written in greys and one accent,
   * and never in a hue of its own:
   *   rgb(var(--g8)) ... rgb(var(--g210))   a grey of that level, warmed or cooled by the colour
   *   rgb(var(--c)), --c-pale, --c-deep     the colour itself, its light and its dark; --on-c is what is written on it
   * All are three channels, so rgb(var(--g24) / .8) holds too. ui-style.js writes the
   * colour on the page's root (--ui-hi) at the start and at every choice.
   */
  const LEVELS = [8, 12, 17, 20, 24, 28, 34, 40, 46, 52, 60, 66, 77, 90, 110, 145, 160, 175, 210];
  const root = document.documentElement, worn = new Set([root]);
  let tones = {};
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const light = c => c.map(v => v / 255).map(v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  function dye() {
    const said = getComputedStyle(root).getPropertyValue('--ui-hi').trim() || '201 137 71', own = said.split(/\s+/).map(Number);
    const tint = Number(getComputedStyle(root).getPropertyValue('--ui-tint-a')) || 0;
    const mean = Math.max(1, (own[0] + own[1] + own[2]) / 3);
    const strong = Math.min(1, (/-b$/.test(root.dataset.look || '') ? .2 : .42) * (.75 + tint * 2.5));
    const next = {};
    for (const level of LEVELS) next['--g' + level] = own.map(v => Math.max(0, Math.min(255, Math.round(level * (1 + strong * (level < 100 ? 1 : .35) * (v / mean - 1)))))).join(' ');
    let lit = own;
    while (light(lit) < .3) lit = mix(lit, [255, 255, 255], .1);      // a dark colour of the reader's own still reads on the page
    Object.assign(next, { '--c': lit.join(' '), '--c-pale': mix(lit, [255, 255, 255], .62).join(' '), '--c-deep': mix(lit, [0, 0, 0], .42).join(' '), '--on-c': '18 14 10' });
    if (JSON.stringify(next) === JSON.stringify(tones)) return;
    tones = next;
    for (const one of worn) wear(one);
    root.dispatchEvent(new CustomEvent('look-colour'));
  }
  /* Another document (the Atlas in its frame) is given them on its own root, now and at every choice. */
  function wear(one) {
    worn.add(one);
    for (const name in tones) one.style.setProperty(name, tones[name]);
    if (texture) one.style.setProperty('--tex', texture); else one.style.removeProperty('--tex');
  }
  /*
   * The reader's background (Style panel), one of the site's grey pictures. What it has above and below its own
   * mean is made a thin light and shade, laid over the surface under it: that one keeps its level and its colour.
   *   background: var(--tex,) var(--plate)
   * It stands still behind the whole window, so two boxes side by side show one picture.
   */
  let laid = '', texture = '';
  function lay() {
    const key = root.dataset.lookBg || 'simple';
    if (key === laid) return;
    laid = key;
    const put = said => { if (key !== laid) return; const old = texture; texture = said; for (const one of worn) wear(one); if (old) URL.revokeObjectURL(old.slice(5, old.indexOf('")'))); };
    if (key === 'simple') { put(''); return; }
    const source = new Image();
    source.onload = () => {
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
      canvas.width = source.naturalWidth; canvas.height = source.naturalHeight;
      pen.drawImage(source, 0, 0);
      const picture = pen.getImageData(0, 0, canvas.width, canvas.height), data = picture.data;
      let mean = 0;
      for (let i = 0; i < data.length; i += 4) mean += data[i + 1];
      mean /= data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        const off = (data[i + 1] - mean) * .8, up = off > 0;
        data[i] = data[i + 1] = data[i + 2] = up ? 255 : 0;
        data[i + 3] = up ? off * 1.12 : Math.min(150, -off * 9);
      }
      pen.putImageData(picture, 0, 0);
      const still = matchMedia('(pointer: coarse)').matches ? '' : ' fixed';
      canvas.toBlob(blob => { if (blob) put('url("' + URL.createObjectURL(blob) + '") center / max(1672px, 100vw, 178vh) auto' + still); }, 'image/webp', .9);
    };
    source.src = new URL('assets/ui/backgrounds/' + key + '.webp', document.baseURI).href;
  }
  dye(); lay();
  new MutationObserver(() => { dye(); lay(); }).observe(root, { attributes: true, attributeFilter: ['style', 'data-look-bg'] });
  /* For a canvas: Look.tone('--g24', .8) is 'rgb(26 24 20 / .8)'. Drawn again on 'look-colour', sent to the root. */
  const tone = (name, alpha) => 'rgb(' + tones[name] + (alpha === undefined ? '' : ' / ' + alpha) + ')';

  /*
   * A list longer than its room is turned, not scrolled: whole rows, two arrows and the
   * page's number, the wheel and the page keys turning it too. The list keeps its own
   * content and its own scroll events, so a list the page fills as it goes still fills.
   * A screen without a wheel or a mouse (a phone) scrolls it with a finger as ever.
   *   Look.pages(list, { bar })   bar: where the arrows go (default: right after the list)
   */
  function pages(list, options) {
    if (list.lookPages) return list.lookPages();
    const bar = el('<div class="look-pages" role="group" aria-label="Pages"><button type="button" aria-label="Previous page">‹</button><span></span><button type="button" aria-label="Next page">›</button></div>');
    const [back, said, on] = bar.children;
    /* The page's height in whole rows: what the last row on screen would cut goes to the next page. */
    const step = () => {
      const box = list.getBoundingClientRect(), top = box.top + list.clientTop, room = list.clientHeight;
      let cut = room;
      for (const one of list.querySelectorAll(options && options.row || ':scope > *')) {
        const at = one.getBoundingClientRect();
        if (at.height && at.height < room && at.top - top < room - 1 && at.bottom - top > room + 1) cut = Math.min(cut, at.top - top);
      }
      return cut > room * .4 ? cut : room;
    };
    let past = [];
    const turn = way => {
      if (way > 0) { const go = step(); if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) return; past.push(list.scrollTop); list.scrollTop += go; }
      else list.scrollTop = past.length ? past.pop() : Math.max(0, list.scrollTop - list.clientHeight);
      draw();
    };
    const draw = () => {
      const room = list.clientHeight, all = list.scrollHeight, many = all > room + 1;
      if (!list.scrollTop) past = [];
      list.classList.toggle('is-paged', many);
      bar.hidden = !many;
      const last = Math.max(1, Math.ceil(all / Math.max(1, room))), end = list.scrollTop + room >= all - 1, at = end ? Math.max(last, past.length + 1) : Math.min(last, Math.max(past.length, Math.round(list.scrollTop / Math.max(1, room))) + 1);
      const now = at + ' / ' + Math.max(last, at);
      if (said.textContent !== now) said.textContent = now;   // written only when it changes: a look that watches its page would be asked again at every frame
      back.disabled = list.scrollTop < 1; on.disabled = end;
    };
    back.onclick = () => turn(-1); on.onclick = () => turn(1);
    let still = 0;
    list.addEventListener('wheel', event => {
      if (event.ctrlKey || !list.classList.contains('is-paged') || matchMedia('(pointer: coarse)').matches) return;
      event.preventDefault();
      if (event.timeStamp - still < 140 || !event.deltaY) return;
      still = event.timeStamp; turn(Math.sign(event.deltaY));
    }, { passive: false });
    list.addEventListener('keydown', event => { const way = { PageDown: 1, PageUp: -1 }[event.key]; if (way) { event.preventDefault(); turn(way); } });
    list.addEventListener('scroll', draw, { passive: true });
    new ResizeObserver(draw).observe(list);
    new MutationObserver(() => { if (bar.isConnected || list.isConnected) draw(); }).observe(list, { childList: true, subtree: true });
    if (options && options.bar) options.bar.append(bar); else list.after(bar);
    list.lookPages = draw;
    draw();
    return draw;
  }
  /*
   * A card that ends just past its room is not worth a second page: first the empty edge under it
   * goes, then its last line ("More about it", closed) goes under the shortest column. True once it fits.
   */
  function fits(card) {
    const over = () => card.scrollHeight > card.clientHeight + 1;
    card.style.paddingBottom = '';
    if (!over()) return true;
    card.style.paddingBottom = '0px';
    if (!over()) return true;
    const more = card.querySelector('.pk-more:not([open])'), grid = more && more.previousElementSibling, end = card.getBoundingClientRect().top - card.scrollTop + card.clientHeight;
    if (grid && grid.matches('.pk-grid')) {
      const under = col => col.lastElementChild ? col.lastElementChild.getBoundingClientRect().bottom : col.getBoundingClientRect().top;
      const cols = [...grid.children].filter(col => col.getClientRects().length).sort((a, b) => under(a) - under(b));
      const gap = more.getBoundingClientRect().top - grid.getBoundingClientRect().bottom;
      if (cols.length > 1 && under(cols[cols.length - 1]) <= end && under(cols[0]) + Math.max(gap, 12) + more.offsetHeight <= end) { cols[0].append(more); if (!over()) return true; }
    }
    card.style.paddingBottom = '';
    return false;
  }
  window.Look = { ready, keep, el, wear, tone, pages, fits };
})();
