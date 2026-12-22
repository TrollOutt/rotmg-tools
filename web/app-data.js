/* Item and enchantment name resolution for calculator selections and hand-overs. */
/**
 * @typedef {Object} AppResolutionData
 * @property {ReadonlyMap<string, string[]>} awakenings
 * @property {ReadonlyMap<string, { itemTags: ReadonlySet<string>, tags: ReadonlySet<string> }>} byName
 * @property {ReadonlyMap<string, { labels: ReadonlySet<string> }>} [itemsByName] The client's own item records.
 * @typedef {Object} AppItemKind
 * @property {string} rank 'T12' for a tiered item, 'ST', 'UT', or nothing.
 * @property {number} tier The tier of a tiered item, -1 for the others.
 * @property {string} family 'STAFF', 'ROBE'...; empty for a ring and for the few items the client gives no family.
 * @property {string} familyName As a heading: 'Staves', 'Robes', 'Rings', 'Other weapons'.
 * @property {string} words Everything a search may find the item by, in lower case.
 * @typedef {Object} AppItemCatalogue
 * @property {ReadonlyMap<string, unknown>} index
 * @property {(name: string) => import('./items').EnchantItemDetails | null | undefined} lookup
 * @typedef {Object} AppResolvedItem
 * @property {string} name
 * @property {string | null} awokenKey
 * @property {string[]} awoken Original catalogue array, or a fresh empty fallback.
 * @property {string | null} type
 * @property {string | null} dust
 * @property {boolean} tiered
 * @property {string} note
 * @property {string | null} special
 * @property {'both' | 'wiki' | 'awakened'} source
 * @property {number} [slots]
 * @typedef {{item: string, slots?: (string | null | undefined)[] | null}} AppItemHandover
 * @typedef {Object} AppItemResolverDependencies
 * @property {() => AppResolutionData | null | undefined} getData Live parsed enchantment catalogue.
 * @property {() => AppItemCatalogue | null | undefined} getItems Live item catalogue and rebuilt index; undefined when its script is absent.
 */
var AppData = (function () {
  'use strict';

  /* The families the client labels its equipment with, each beside the ones worn by the same classes. */
  /** @type {Record<string, Record<string, string>>} */
  const FAMILIES = {
    WEAPON: { SWORD: 'Swords', FLAIL: 'Flails', DAGGER: 'Daggers', DUALBLADE: 'Dual blades', BOW: 'Bows', LONGBOW: 'Longbows',
      STAFF: 'Staves', SPELLBLADE: 'Spellblades', WAND: 'Wands', MORNINGSTAR: 'Morning stars', KATANA: 'Katanas', TACHI: 'Tachis' },
    ABILITY: { CLOAK: 'Cloaks', QUIVER: 'Quivers', SPELL: 'Spells', TOME: 'Tomes', HELM: 'Helms', SHIELD: 'Shields', SEAL: 'Seals',
      POISON: 'Poisons', SKULL: 'Skulls', TRAP: 'Traps', ORB: 'Orbs', PRISM: 'Prisms', SCEPTER: 'Scepters', SHURIKEN: 'Stars',
      WAKIZASHI: 'Wakizashi', LUTE: 'Lutes', MACE: 'Maces', SHEATH: 'Sheaths', SIGIL: 'Sigils' },
    ARMOR: { HEAVY: 'Heavy armor', LEATHER: 'Leather armor', ROBE: 'Robes' },
    RING: {}
  };
  /** @type {Record<string, string>} */
  const UNSORTED = { WEAPON: 'Other weapons', ABILITY: 'Other abilities', ARMOR: 'Other armor', RING: 'Rings' };

  /*
   * One word of a search against one item. A tier or a kind only counts as a
   * whole word: "t1" is not T12 and "ut" is not Mutilator, but "st abraham"
   * is St. Abraham's Wand. The other words may stand anywhere in what the
   * item is called and what it is.
   */
  /** @param {AppItemKind} kind @param {string} query @returns {boolean} */
  function itemMatches(kind, query) {
    return query.toLowerCase().split(/\s+/).filter(Boolean).every(word =>
      (/^(t\d+|st|ut)$/.test(word) ? kind.words.split(/[^a-z\d]+/).includes(word) : kind.words.includes(word)));
  }

  /**
   * Create once for the calculator. No names or results are cached: every call
   * reads the current sources. Resolved objects and picker lists are fresh,
   * while awakening arrays retain their original identity and order.
   * @param {AppItemResolverDependencies} deps
   */
  function createItemResolver(deps) {
    // A guarded resolution tolerates an absent source; the other legacy paths
    // still fail when asked to use an incomplete, uninitialized catalogue.
    /** @returns {AppResolutionData} */
    const data = () => /** @type {AppResolutionData} */ (deps.getData());
    /** @returns {AppItemCatalogue} */
    const items = () => /** @type {AppItemCatalogue} */ (deps.getItems());
    /** @param {string | null | undefined} name @returns {AppResolvedItem | null} */
    function resolveItem(name) {
      if (!name || !deps.getData()) return null;
      const known = deps.getItems() !== undefined ? items().lookup(name) : null;

      // Match the awakenable list case-insensitively too.
      // The plain name of an item split into colours takes the awakenings of
      // the colour it found ("Beehemoth Armor" -> "Beehemoth Armor (Blue)").
      const colour = known && typeof known.name === 'string'
        && known.name.toLowerCase().startsWith(name.trim().toLowerCase() + ' (')
        ? known.name : null;
      let awokenKey = data().awakenings.has(name) ? name
        : colour && data().awakenings.has(colour) ? colour : null;
      if (!awokenKey) {
        const target = name.trim().toLowerCase();
        for (const key of data().awakenings.keys()) if (key.toLowerCase() === target) { awokenKey = key; break; }
      }
      const awoken = awokenKey ? data().awakenings.get(awokenKey) : null;
      if (!known && !awoken) return null;

      /** @type {AppResolvedItem} */
      const resolved = {
        name: known ? known.name : /** @type {string} */ (awokenKey),
        awokenKey,
        awoken: awoken || [],
        type: known ? known.type : null,
        dust: known ? known.dust : null,
        tiered: Boolean(known && known.tiered),
        note: known && known.note ? known.note : '',
        // Alien or Neo Alien, straight from the catalogue when the item has one.
        special: known && known.base ? known.base : null,
        source: known ? (awoken ? 'both' : 'wiki') : 'awakened'
      };

      if (awoken && awoken.length) {
        const mod = data().byName.get(awoken[0]);
        if (mod) {
          if (!resolved.type) resolved.type = [...mod.itemTags][0] || null;
          // Fallback for an awakenable item the catalogue does not carry: an
          // awakened enchantment tagged ALIEN belongs to an alien base, and the
          // "Neo" reskins use the NEO_ALIEN pool. The catalogue wins when it knows.
          if (!resolved.special && mod.tags.has('ALIEN')) resolved.special = /\bneo\b/i.test(resolved.name) ? 'NEO_ALIEN' : 'ALIEN';
        }
      }
      return resolved;
    }

    // Everything the item picker can offer: named gear, tiered placeholders and
    // every awakenable item, de-duplicated.
    /** @returns {string[]} */
    function knownItemNames() {
      const names = new Set();
      if (deps.getItems() !== undefined) for (const name of items().index.keys()) names.add(name);
      if (deps.getData()) for (const name of data().awakenings.keys()) names.add(name);
      return [...names].sort((a, b) => a.localeCompare(b));
    }

    /** @param {AppItemHandover} said */
    function handoverSetup(said) {
      const resolved = resolveItem(said.item);
      const slots = (said.slots || [])
        .flatMap(asked => {
          const name = handoverEnchantName(asked);
          if (!name) return [];
          const tiers = handoverTiers(asked, name);
          return [tiers ? { name, locked: false, tiers } : { name, locked: false }];
        })
        .slice(0, 4);
      return {
        resolved,
        setup: {
          item: said.item,
          rarity: String(Math.max(slots.length, resolved && resolved.slots ? resolved.slots : 0) || ''),
          type: (resolved && resolved.type) || '',
          dust: (resolved && resolved.dust) || '',
          slots
        }
      };
    }

    /*
     * The tier a sent name carries ("Attack Bonus III"), as the tiers the slot
     * then accepts: that one or a better one. Nothing for a name without a
     * tier, or for an enchantment that has none.
     */
    /** @param {string | null | undefined} asked @param {string} name @returns {number[] | null} */
    function handoverTiers(asked, name) {
      const numeral = (/\s(I{1,3}|IV)$/.exec(String(asked)) || [])[1];
      const mod = data().byName.get(name);
      if (!numeral || name === asked || !mod || !mod.tags || !mod.tags.has('TIERED')) return null;
      const lowest = ['I', 'II', 'III', 'IV'].indexOf(numeral) + 1;
      return [1, 2, 3, 4].filter(tier => tier >= lowest);
    }

    /* An enchantment's name as this page knows it: exact, without its rank numeral, or up to spelling. */
    /** @param {string | null | undefined} name @returns {string | null} */
    function handoverEnchantName(name) {
      if (!name) return null;
      const byName = data().byName;
      if (byName.has(name)) return name;
      const bare = String(name).replace(/\s+(?:[IVX]+|\d+)$/, '').trim();
      if (byName.has(bare)) return bare;
      /** @param {string} value */
      const plain = value => String(value).replace(/\s+(?:[IVX]+|\d+)$/, '').replace(/['’\s-]+/g, ' ').trim().toLowerCase();
      const want = plain(name);
      const tier = (/\s+([IVX]+|\d+)$/.exec(String(name)) || [])[1];
      let fallback = null;
      for (const other of byName.keys()) {
        if (plain(other) !== want) continue;
        if (!tier || new RegExp('\\s' + tier + '$').test(other)) return other;
        fallback = fallback || other;
      }
      return fallback;
    }

    /*
     * What the client says an item is: its tier, or ST or UT, and its family.
     * The "Tier 9 Weapon" placeholders have no record; their name says it all.
     */
    /** @param {string} name @returns {AppItemKind} */
    function itemKind(name) {
      const resolved = resolveItem(name);
      const type = (resolved && resolved.type) || '';
      const records = data().itemsByName;
      const record = records && records.get(resolved ? resolved.name : name);
      const labels = record ? [...record.labels].map(label => label.toUpperCase()) : [];
      const tiered = labels.map(label => /^T(\d+)$/.exec(label)).find(Boolean) || (record ? null : /^Tier (\d+) /.exec(name));
      const rank = tiered ? 'T' + tiered[1]
        : labels.includes('ST') || labels.includes('TAB_ST') ? 'ST'
          : labels.includes('UT') || labels.includes('TAB_UT') ? 'UT' : '';
      const known = FAMILIES[type] || {};
      const family = labels.find(label => known[label]) || '';
      const familyName = known[family] || UNSORTED[type] || '';
      const base = resolved && resolved.special ? resolved.special.toLowerCase().replace('_', ' ') : '';
      return {
        rank, tier: tiered ? Number(tiered[1]) : -1, family, familyName,
        words: [name, rank, type, family, familyName, resolved && resolved.dust, base, ...((resolved && resolved.awoken) || [])]
          .filter(Boolean).join(' ').toLowerCase()
      };
    }
    return { resolveItem, knownItemNames, handoverEnchantName, handoverSetup, itemKind };
  }
  /* Every family heading, in the order a list of items follows. */
  const familyOrder = Object.keys(FAMILIES).flatMap(type => [...Object.values(FAMILIES[type] || {}), UNSORTED[type] || '']);
  return { createItemResolver, itemMatches, familyOrder };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AppData;
