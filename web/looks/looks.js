/*
 * Style proposals: whole looks for the site, to be compared on the real pages.
 *
 * A look is one stylesheet (looks/look-<key>.css) whose every rule is scoped
 * under html[data-look="<key>"], laid over the site's own stylesheets. This
 * script loads them, keeps the one that was chosen, and puts a small switch
 * at the foot of the window to go from one to the other on any page. The
 * choice is also taken from the address (?look=a), so a link opens a look.
 *
 * Nothing here is part of the site yet: it is what a choice is made from.
 * To retire it, remove its script tag from index.html and this folder.
 */
(() => {
  /*
   * The type check runs without the DOM library (tsconfig.json), so the
   * browser is reached through globalThis and typed loosely.
   */
  /** @type {any} */
  const host = globalThis;
  const document = host.document;
  if (!document || !document.body) return;

  const KEY = 'rotmg-look-proposal';
  /** @type {{ key: string, say: string, about: string }[]} */
  const LOOKS = [
    { key: '', say: 'Actuel', about: 'Le site tel qu’il est en ligne.' },
    { key: 'a', say: 'A · Client', about: 'Les fenêtres du jeu : gris anthracite, angles droits, biseaux, texte ombré.' },
    { key: 'b', say: 'B · Ardoise', about: 'Sobre et aéré : aplats sans cadres, grands titres, une seule couleur d’accent.' },
    { key: 'c', say: 'C · Marbre', about: 'Clair, comme le Nexus de jour : pierre pâle, bleu roi et or, titres à empattements.' }
  ];
  /** @param {string} key */
  const known = key => LOOKS.some(one => one.key === key);

  const base = new host.URL('looks/', document.baseURI).href;
  for (const one of LOOKS) {
    if (!one.key) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = base + 'look-' + one.key + '.css';
    link.dataset.look = one.key;
    document.head.appendChild(link);
  }
  const chrome = document.createElement('link');
  chrome.rel = 'stylesheet';
  chrome.href = base + 'looks.css';
  document.head.appendChild(chrome);

  /** @returns {string} */
  function stored() {
    try { return host.localStorage.getItem(KEY) || ''; } catch (_) { return ''; }
  }
  /** @param {string} key */
  function keep(key) {
    try { if (key) host.localStorage.setItem(KEY, key); else host.localStorage.removeItem(KEY); } catch (_) { /* applied all the same */ }
  }

  /*
   * The Skin Viewer draws inside a shadow root and the atlas inside a frame:
   * neither sees the page's root. Custom properties cross a shadow boundary,
   * so the look's colours reach the Skin Viewer already; what it needs told
   * is which look it is, for the few rules that are more than a colour.
   */
  /** @param {string} key */
  function tellRoots(key) {
    const viewer = document.getElementById('skinViewerRoot');
    if (viewer) { if (key) viewer.dataset.look = key; else delete viewer.dataset.look; }
    const shadow = viewer && viewer.shadowRoot;
    if (shadow && !shadow.querySelector('link[data-look-shadow]')) {
      for (const one of LOOKS) {
        if (!one.key) continue;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = base + 'look-' + one.key + '.css';
        link.dataset.lookShadow = one.key;
        shadow.appendChild(link);
      }
    }
  }

  /*
   * The reader's own dressing (the Style button: a background picture, an
   * ornate frame, a colour) is laid over every box with rules a look could
   * only fight. So while a look is on, the dressing is set to plain, and what
   * the reader had chosen is kept aside and given back with "Actuel".
   */
  const UI_KEY = 'rotmg-look-proposal-ui';
  /** @param {string} key */
  function dressing(key) {
    const ui = host.UIStyle;
    if (!ui) return;
    let aside = null;
    try { aside = host.localStorage.getItem(UI_KEY); } catch (_) { return; }
    if (key && !aside) {
      try { host.localStorage.setItem(UI_KEY, JSON.stringify(ui.get())); } catch (_) { return; }
      ui.set({ bg: 'simple', frame: 'simple', color: 'current' });
    } else if (!key && aside) {
      try { ui.set(JSON.parse(aside)); host.localStorage.removeItem(UI_KEY); } catch (_) { /* left plain */ }
    }
  }

  let current = '';
  /** @type {any} */
  let bar = null;
  /** @param {string} key */
  function apply(key) {
    current = known(key) ? key : '';
    if (current) document.documentElement.dataset.look = current;
    else delete document.documentElement.dataset.look;
    keep(current);
    tellRoots(current);
    dressing(current);
    if (bar) {
      for (const button of bar.querySelectorAll('button[data-look-key]')) {
        button.setAttribute('aria-pressed', String(button.dataset.lookKey === current));
      }
      const about = LOOKS.find(one => one.key === current);
      bar.querySelector('.looks-about').textContent = about ? about.about : '';
    }
  }

  function build() {
    bar = document.createElement('div');
    bar.className = 'looks-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Propositions de style');
    const name = document.createElement('span');
    name.className = 'looks-name';
    name.textContent = 'Style';
    bar.appendChild(name);
    for (const one of LOOKS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.lookKey = one.key;
      button.textContent = one.say;
      button.title = one.about;
      button.addEventListener('click', () => apply(one.key));
      bar.appendChild(button);
    }
    const about = document.createElement('span');
    about.className = 'looks-about';
    bar.appendChild(about);
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'looks-fold';
    fold.setAttribute('aria-label', 'Replier la barre des propositions');
    fold.textContent = '–';
    fold.addEventListener('click', () => {
      const folded = bar.classList.toggle('is-folded');
      fold.textContent = folded ? '+' : '–';
    });
    bar.appendChild(fold);
    document.body.appendChild(bar);
  }

  const asked = new host.URLSearchParams(host.location.search).get('look');
  build();
  apply(asked !== null && known(asked) ? asked : stored());

  /*
   * The Skin Viewer makes its shadow root when first opened, and attaching a
   * shadow root is not a change the page can observe. So it is looked for on
   * every change of the page, on every change of address, and for a few
   * seconds after each of those - opened straight on the viewer, nothing else
   * in the page moves once the root is there.
   */
  let looking = 0;
  function lookForRoots() {
    tellRoots(current);
    host.clearInterval(looking);
    let left = 20;
    looking = host.setInterval(() => {
      tellRoots(current);
      if (--left <= 0) host.clearInterval(looking);
    }, 250);
  }
  new host.MutationObserver(() => tellRoots(current))
    .observe(document.body, { childList: true, subtree: true });
  host.addEventListener('hashchange', lookForRoots);
  lookForRoots();
})();
