/*
 * The Chest: things stand on shelves by their picture alone, and what the page says of
 * the one under the pointer or the keyboard is read on the plate at the foot of the
 * window, from the page's own line. Where the picture does not tell one from the next
 * (statuses, enchantments, the answers to a search) the lines keep their words.
 */
(function () {
  'use strict';
  const SHELVED = ['gear', 'enemies', 'sets', 'skins', 'bag'];
  let plate, said = null;

  function look(one) {
    if (!plate || !one || one === said) return;
    const art = one.querySelector('.ixb-art, .ixb-pic, .ixb-glyph');
    const name = (one.querySelector(':scope > span > b, :scope > b') || {}).textContent || (one.title || one.getAttribute('aria-label') || one.textContent).split(' · ')[0].split(': ')[0];
    if (!art || !name) return;
    said = one;
    const pic = art.cloneNode(true), side = parseFloat(pic.style.width) || 28;
    // Eight, sixteen or thirty-two of the game's pixels: all three stand whole at 96 or 64.
    pic.style.zoom = (side > 20 ? 80 / side : 48 / side);
    plate.querySelector('.vault-pic').replaceChildren(pic);
    const head = plate.querySelector('.vault-name'), line = plate.querySelector('.vault-line'), tier = one.querySelector('.ixb-tier');
    head.replaceChildren(name, ...(tier ? [tier.cloneNode(true)] : []));
    const words = one.querySelector('.ixb-line'), other = one.querySelector('.ixb-sub-l:not(.ixb-line)'), bits = [];
    if (words) for (const part of words.children) {
      if (part.matches('.ixb-holder')) continue;
      if (part.children.length) { bits.push(part.cloneNode(true)); continue; }
      for (const text of part.textContent.split(' · ')) bits.push(Look.el('<span></span>')), bits.at(-1).textContent = text;
    } else {
      const text = other ? other.textContent : (one.title || '').split(' · ').slice(1).join(', ');
      if (text) bits.push(Look.el('<span></span>')), bits.at(-1).textContent = text.replaceAll(' · ', ', ');
    }
    line.replaceChildren(...bits);
    plate.hidden = false;
  }

  // A family of the overview: its name, how many it holds, and what the page says of it.
  function tell(head) {
    if (!plate || !head || head === said) return;
    said = head;
    const pic = head.querySelector('.ixb-tpic > *').cloneNode(true), many = document.createElement('small'), line = document.createElement('span');
    pic.style.zoom = 80 / (parseFloat(pic.style.width) || 30);
    many.textContent = head.querySelector('small').textContent;
    line.textContent = (head.parentElement.querySelector(':scope > p') || {}).textContent || '';
    plate.querySelector('.vault-pic').replaceChildren(pic);
    plate.querySelector('.vault-name').replaceChildren(head.querySelector('b').textContent, many);
    plate.querySelector('.vault-line').replaceChildren(line);
    plate.hidden = false;
  }

  // Which cut of which sheet a picture is, whatever its size on screen.
  const cut = one => one.src || one.style.backgroundPosition.split(' ').map(x => (parseFloat(x) / parseFloat(one.style.backgroundSize)).toFixed(4)) + one.style.backgroundImage;
  /*
   * The overview's shelves: three to a cupboard where the window is tall enough, else two,
   * and each cupboard no wider than its things can fill (--most, index-c.css).
   */
  function share() {
    const root = document.getElementById('ixbMid'), hub = root && root.querySelector('.ixb-hub');
    if (!hub) return;
    const strips = [...hub.querySelectorAll('.ixb-strip')];
    for (const strip of strips) {
      const seen = new Set();
      for (const one of strip.children) { const it = cut(one.firstElementChild); one.hidden = seen.has(it); seen.add(it); }
      strip.shown = seen.size;
    }
    for (const strip of strips) strip.style.removeProperty('--shelves');
    for (const shelves of innerWidth > 760 ? [3, 2] : [2]) {
      hub.style.setProperty('--shelves', shelves);
      for (const strip of strips) {
        const across = Math.ceil(strip.shown / shelves), most = across * (shelves - 1) < strip.shown ? across : Math.max(1, Math.floor(strip.shown / shelves));
        strip.parentElement.style.setProperty('--most', most * 50 + 8 + 'px');
      }
      if (root.scrollHeight <= root.clientHeight) break;
    }
    // Never a shelf more than there are rows to stand on it (a phone's cupboards are as wide as the page).
    for (const strip of strips) strip.style.setProperty('--shelves', Math.min(hub.style.getPropertyValue('--shelves'), Math.ceil(strip.shown / Math.max(1, Math.floor(strip.clientWidth / 50)))));
    for (const strip of strips) for (const one of strip.children) one.style.visibility = one.offsetTop + one.offsetHeight > strip.clientHeight + 1 ? 'hidden' : '';
  }

  Look.ready('#ixBody').then(body => {
    // The page's name is what the plate says until something is looked at.
    const name = document.querySelector('#pageIndex > .masthead');
    if (name) body.append(name);
    new ResizeObserver(() => requestAnimationFrame(share)).observe(document.getElementById('ixbMid'));
    plate = Look.el('<div class="vault-look" aria-hidden="true" hidden><span class="vault-pic"></span><span class="vault-say"><span class="vault-name"></span><span class="vault-line"></span></span></div>');
    body.append(plate);
    const seen = event => { if (!event.target.closest) return; tell(event.target.closest('#ixbMid .ixb-hub .ixb-t')); look(event.target.closest('#ixbMid [data-pick]:not(.ixb-vars button)')); };
    body.addEventListener('pointerover', seen);
    body.addEventListener('focusin', seen);
  });

  // Its drawers down the side, one open: what is in it stands on shelves over all the room there is.
  const script = document.createElement('script'); script.src = 'looks/index-list.js';
  script.onload = () => IndexList({ sheet: false, fill: true, whole: 150, grow: [2, 1.5, 1.25], sizes: () => [], nav: (bar, root) => root.querySelector('#ixbList').before(bar), dress });
  document.head.append(script);

  Look.keep('#ixbMid', root => {
    share();
    dress(root);
    // Nothing looked at yet, or the wall was drawn again: the open thing, else the first of the wall.
    if (said && said.isConnected) return;
    said = null;
    const first = root.querySelector('#ixbList .is-on[data-pick]') || root.querySelector('#ixbList [data-pick]');
    if (first) look(first); else if (plate) plate.hidden = true;
  });
  function dress(root) {
    root.classList.toggle('vault-shelves', SHELVED.includes(root.dataset.fam));
    for (const one of root.querySelectorAll('.ixb-line > span:not([data-cut])')) {
      one.dataset.cut = '';
      if (one.children.length || !one.textContent.includes(' · ')) continue;
      const [first, ...rest] = one.textContent.split(' · ');
      one.textContent = first;
      one.after(...rest.map(text => { const next = Look.el('<span data-cut></span>'); next.textContent = text; return next; }));
    }
    for (const one of root.querySelectorAll('.ixb-evlines b')) if (one.textContent.includes(' · ')) one.textContent = one.textContent.replaceAll(' · ', ', ');
  }
  Look.keep('#ixCard', root => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let one = walk.nextNode(); one; one = walk.nextNode()) if (one.data.includes(' · ')) one.data = one.data.replaceAll(' · ', ', ');
  });
})();
