/* Weighted Index name search. Record classification and catalogue ownership stay with the caller. */
/**
 * @typedef {Object} IndexSearchFilters Eligibility flags supplied by the catalogue.
 * @property {boolean | readonly string[]} [hidden]
 * @property {boolean} [communityOnly]
 */
/**
 * @typedef {IndexSearchFilters & IndexSearchName} IndexSearchRecord
 * @typedef {Object} IndexSearchName
 * @property {string} id
 * @property {string} kind
 * @property {string} [name]
 * @property {string} [said]
 * @property {string} [clientId]
 * @property {boolean | number} [dev]
 */
/**
 * @template {IndexSearchRecord} R
 * @typedef {[score: number, length: number, record: R]} IndexSearchHit
 */
/**
 * @template {IndexSearchRecord} R
 * @typedef {Object} IndexSearchDependencies
 * @property {() => readonly R[]} getRecords Live catalogue, in its original insertion order.
 * @property {(record: R) => boolean} isTechnical Live picture classification.
 * @property {(record: R) => string} kindSay Live role classification.
 * @property {(record: R) => boolean} isGear Live equipment classification.
 * @property {() => ReadonlyMap<string, IndexSearchNarrow<R>>} [getNarrows] Words that name a property (a tier, a slot, a class) rather than a thing; read by ask() alone.
 * @property {(a: R, b: R) => number} [compare] The order of what those words alone bring.
 */
/**
 * @template {IndexSearchRecord} R
 * @typedef {Object} IndexSearchNarrow
 * @property {string} say The property in words, as the page shows it back.
 * @property {'tier' | 'hand' | 'slot' | 'class'} sort Two of one sort widen, two sorts narrow.
 * @property {(record: R) => boolean} test
 */
/**
 * @template {IndexSearchRecord} R
 * @typedef {Object} IndexSearchAnswer
 * @property {R[]} hits
 * @property {IndexSearchNarrow<R>[]} narrows The words of the term read as properties.
 * @property {R[]} near The nearest names, when nothing answers.
 */
var IndexSearch = (function () {
  'use strict';
  /* ---------------- search ---------------- */
  /* What players type for the places they go most. */
  /** @type {Record<string, string>} */
  const SHORT = {
    o1: "Oryx's Castle", o2: "Oryx's Chamber", o3: "Oryx's Sanctuary", lh: 'Lost Halls', mv: 'Moonlight Village',
    udl: 'Undead Lair', ot: 'Ocean Trench', shats: 'The Shatters', shatts: 'The Shatters', cult: 'Cultist Hideout',
    nest: 'The Nest', tomb: 'Tomb of the Ancients', abby: 'Abyss of Demons', dwd: 'Deadwater Docks', lod: 'Lair of Draconis',
    pcave: 'Pirate Cave', wc: 'Wine Cellar', mbc: 'Marble Colossus'
  };
  /* And for words of a name: read as well as what was typed, never instead of it. */
  /** @type {Record<string, string>} */
  const WORD = { hp: 'health', mp: 'magic', spd: 'speed', dbow: 'doom bow', cbow: 'coral bow' };
  /**
   * Create once per browse interface. Callbacks are read on each search; cached
   * normalized names retain the original per-record WeakMap lifetime.
   * @template {IndexSearchRecord} R
   * @param {IndexSearchDependencies<R>} deps
   */
  function createSearch(deps) {
    // How much a reader is likely to mean a kind of thing.
    /** @param {R} r */
    const weight = r => {
      if (r.kind === 'portal' || r.kind === 'class' || r.kind === 'status' || r.kind === 'place' || r.kind === 'set' || r.kind === 'event') return 0;
      if (deps.isTechnical(r) || r.dev) return 6;
      if (r.kind === 'enemy') return /Hero|Encounter|Boss|God/.test(deps.kindSay(r)) ? 1 : 3;
      if (deps.isGear(r)) return 1;
      if (r.kind === 'skin' || r.kind === 'enchant') return 2;
      return 3;
    };
    /*
     * Forgiving matching. A name is read as plain words - no apostrophes, no
     * punctuation - so "oryxs castle" finds Oryx's Castle; a plural finds the
     * singular ("mads" finds Mad Lab); and a word of four letters or more may
     * be one letter off (two from seven), so "javlin" still finds the Mad
     * Javelin. It only speaks when the plain matches are few: a typo should
     * rescue a search, not bury a good one under near misses.
     */
    /** @param {unknown} s */
    const plain = s => String(s).toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const STOP = new Set(['of', 'the', 'a']);
    // A name's plain words, worked out once per record rather than on every key.
    /** @type {WeakMap<R, string[]>} */
    const wordsOf = new WeakMap();
    /** @param {R} r */
    const plainWords = r => {
      let got = wordsOf.get(r);
      if (!got) wordsOf.set(r, got = plain(r.said || r.name).split(' ').filter(w => w && !STOP.has(w)));
      return got;
    };
    // Edits between two words, two letters swapped counting as one ("sheild"); gives up past the most allowed.
    /** @param {string} a @param {string} b @param {number} most */
    function near(a, b, most) {
      if (Math.abs(a.length - b.length) > most) return false;
      /** @type {number[] | null} */
      let before = null;
      let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
      for (let i = 1; i <= a.length; i++) {
        const row = [i];
        let low = i;
        for (let j = 1; j <= b.length; j++) {
          row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
          if (before && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
          if (row[j] < low) low = row[j];
        }
        if (low > most) return false;
        before = prev; prev = row;
      }
      return prev[b.length] <= most;
    }
    // One typed word against one word of a name: the start of it, its singular, or nearly it.
    /** @param {string} w @param {string} nw */
    function wordBegins(w, nw) {
      return nw.startsWith(w) || (w.length > 3 && w.endsWith('s') && nw.startsWith(w.slice(0, -1)));
    }
    /** @param {string} w @param {string} nw */
    function wordFits(w, nw) {
      if (wordBegins(w, nw)) return true;
      if (w.length < 4) return false;
      const most = w.length >= 7 ? 2 : 1;
      return near(w, nw, most) || (nw.length > w.length && near(w, nw.slice(0, w.length), most));
    }
    /** @param {string} term @returns {IndexSearchHit<R>[]} */
    function rank(term) {
      const t = term.trim().toLowerCase();
      if (!t) return [];
      const words = t.split(/\s+/).filter(w => w && !STOP.has(w));
      const loose = plain(t).split(' ').filter(w => w && !STOP.has(w));
      const meant = Object.prototype.hasOwnProperty.call(SHORT, t) && String(SHORT[t]).toLowerCase();
      // Each typed word compiled once per search, not once per record (ROT-C-15).
      const starts = words.map(w => new RegExp('(^|[\\s\'(-])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      /** @type {IndexSearchHit<R>[]} */
      const hits = [];
      /** @type {R[]} */
      const maybe = [];
      for (const r of deps.getRecords()) {
        if (r.hidden || (r.communityOnly && r.kind !== 'place')) continue;
        const n = String(r.said || r.name).toLowerCase();
        const bare = n.replace(/^the\s+/, '');
        let rank;
        if (meant && n === meant) rank = -1;
        else if (n === t || bare === t) rank = 0;
        else if (bare.startsWith(t) || n.startsWith(t)) rank = 1;
        else if (words.length && starts.every(start => start.test(n))) rank = 2;
        else if (words.length && words.every(w => n.includes(w))) rank = 3;
        // The client's own name for it, which is what a reader holding a data mine types.
        else if (r.clientId && r.clientId.toLowerCase() !== n && r.clientId.toLowerCase().includes(t)) rank = 3;
        else {
          if (loose.length) maybe.push(r);
          continue;
        }
        hits.push([rank * 10 + weight(r), n.length, r]);
      }
      if (hits.length < 20 && loose.length) {
        for (const r of maybe) {
          const nws = plainWords(r);
          if (loose.every(w => nws.some(nw => wordFits(w, nw)))) hits.push([40 + weight(r), String(r.said || r.name).length, r]);
        }
      }
      hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      return hits;
    }

    /** @param {string} term @param {number} [limit] @returns {R[]} */
    function search(term, limit = 60) {
      return rank(term).slice(0, limit).map(h => h[2]);
    }

    /** @param {R} r */
    const nameOf = r => String(r.said || r.name);
    /** @param {R} r */
    const offered = r => !r.hidden && !(r.communityOnly && r.kind !== 'place') && !r.dev;
    /*
     * What the page answers with: the matching above, read the way a player
     * means it.
     *   - What is worn comes before what lies in a bag: a dye or a blueprint
     *     that only starts with the word is no better than any name holding it.
     *   - Three letters or fewer are the start of a word, not any three inside
     *     one ("ut" is not Brute), unless nothing starts with them.
     *   - A letter off is for a word nobody has: "crown" is not Brown.
     *   - "ut ring", "t14 sword", "st wizard": the words that name a tier, a
     *     kind of gear or a class narrow, the others are matched by name. A
     *     class alone is a name (the Wizard, his skins); beside a tier or a
     *     kind of gear it means what that class can hold.
     */
    /** @param {string} term @param {number} [limit] @returns {IndexSearchAnswer<R>} */
    function ask(term, limit = 60) {
      const typed = plain(term).replace(/\btier (?=\d)/g, 't').split(' ').filter(Boolean);
      if (!typed.length) return { hits: rank(term).slice(0, limit).map(h => h[2]), narrows: [], near: [] };
      /** @type {Map<R, IndexSearchHit<R>>} */
      const best = new Map();
      /** @param {string} t */
      const take = t => {
        for (const [score, length, r] of rank(t)) {
          const at = score >= 10 && score < 20 && r.kind === 'item' && weight(r) === 3 ? score + 10 : score;
          const was = best.get(r);
          if (!was || at < was[0]) best.set(r, [at, length, r]);
        }
      };
      take(term);
      /** @param {string} w */
      const longer = w => Object.prototype.hasOwnProperty.call(WORD, w) ? WORD[w] : w;
      if (typed.some(w => longer(w) !== w)) take(typed.map(longer).join(' '));
      let named = [...best.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const short = typed.filter(w => w.length <= 3 && !STOP.has(w));
      if (short.length) {
        /** @param {R} r */
        const begins = r => { const ws = plain(nameOf(r)).split(' '); return short.every(w => ws.some(x => x.startsWith(w))); };
        const begun = named.filter(h => h[0] < 30 || begins(h[2]));
        if (begun.length) named = begun;
      }
      const loose = typed.filter(w => !STOP.has(w));
      /** @param {R} r */
      const holds = r => loose.every(w => plainWords(r).some(nw => wordBegins(w, nw)));
      if (named.some(h => h[0] < 30 || (h[0] >= 40 && holds(h[2])))) named = named.filter(h => h[0] < 40 || holds(h[2]));
      const words = deps.getNarrows ? deps.getNarrows() : new Map();
      let narrows = /** @type {IndexSearchNarrow<R>[]} */ (typed.map(w => words.get(w) || words.get(w.replace(/s$/, ''))).filter(Boolean));
      if (!narrows.some(n => n.sort !== 'class')) narrows = [];
      if (narrows.length) {
        const rest = typed.filter(w => !words.has(w) && !words.has(w.replace(/s$/, '')) && !STOP.has(w));
        const sorts = [...new Set(narrows.map(n => n.sort))];
        const held = deps.getRecords().filter(r => offered(r)
          && sorts.every(sort => narrows.some(n => n.sort === sort && n.test(r)))
          && rest.every(w => plainWords(r).some(nw => wordFits(w, nw))));
        if (deps.compare) held.sort(deps.compare);
        // A tier is a name only where the name holds that very word (St. Abraham's Wand), not wherever "st" begins one.
        const ranks = typed.filter(w => (words.get(w) || {}).sort === 'tier');
        const exact = named.filter(h => h[0] < 30 && ranks.every(w => plain(nameOf(h[2])).split(' ').includes(w))).map(h => h[2]);
        // What holds the words in its name and only lies in a bag (Mystery Wizard ST Crate) comes after what is worn.
        /** @param {R} r */
        const bagged = r => r.kind === 'item' && weight(r) >= 3;
        if (held.length || exact.length) return { hits: [...new Set([...exact.filter(r => !bagged(r)), ...held, ...exact.filter(bagged)])].slice(0, limit), narrows: held.length ? [...new Set(narrows)] : [], near: [] };
      }
      const hits = named.slice(0, limit).map(h => h[2]);
      return { hits, narrows: [], near: hits.length ? [] : nearest(typed) };
    }
    /*
     * The nearest names to a term nothing answers: each typed word against the
     * closest word of the name, by how much of it would have to change. A name
     * that shares nothing with it is not near.
     */
    /** @param {string[]} typed @returns {R[]} */
    function nearest(typed) {
      const asked = typed.filter(w => !STOP.has(w) && w.length > 2 && w.length < 24);
      if (!asked.length) return [];
      // The same words come back in thousands of names: each is measured once.
      /** @type {Map<string, number>[]} */
      const known = asked.map(() => new Map());
      /** @param {string} w @param {string} nw */
      const gap = (w, nw) => {
        const reach = Math.max(1, Math.floor(w.length * .5)), start = nw.slice(0, w.length);
        for (let most = 0; most <= reach; most++) if (near(w, nw, most) || near(w, start, most)) return most / w.length;
        return 1;
      };
      /** @type {IndexSearchHit<R>[]} */
      const out = [];
      for (const r of deps.getRecords()) {
        if (!offered(r) || deps.isTechnical(r)) continue;
        let far = 0;
        asked.forEach((w, i) => {
          let low = 1;
          for (const nw of plainWords(r)) {
            let one = known[i].get(nw);
            if (one === undefined) known[i].set(nw, one = gap(w, nw));
            if (one < low) low = one;
          }
          far += low;
        });
        far /= asked.length;
        if (far <= .55) out.push([far * 100 + weight(r), nameOf(r).length, r]);
      }
      return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 12).map(h => h[2]);
    }
    return { search, rank, ask };
  }
  return { createSearch };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = IndexSearch;
