/*
 * Browser layer for the RotMG enchant calculator.
 *
 * Every probability, weight and cost comes from web/engine.js, which is also
 * exercised by tests/engine.test.js. This file only loads the original data
 * files, keeps the editor state and renders it.
 */
'use strict';

const ROOT = '../data/';
const SUBTYPES = ['SUMMONPOWERED', 'ALIEN', 'NEO_ALIEN'];
const RARITIES = ['uncommon', 'rare', 'legendary', 'divine'];
const SAVE_KEY = 'rotmg-enchant-calculator/v1';
// A view preference, not part of a saved setup: it belongs to the reader,
// not to the item being planned.
// Bumped when the defaults change, so a returning player sees the new ones
// rather than a stored copy of the old.
const FILTER_KEY = 'rotmg-enchant-calculator/filters/2';
// The artifacts the reader said they do not have: theirs too, not the item's.
const MISSING_KEY = 'rotmg-enchant-calculator/missing-artifacts/1';
const TABS_KEY = 'rotmg-enchant-calculator/tabs/v1';

/*
 * tools/build-standalone.js produces a single HTML file that carries the
 * original data files and every sprite as inline data: URIs, under
 * window.ROTMG_BUNDLE. That build opens straight from the file system, where
 * fetch() is blocked. Without a bundle the app falls back to fetching the
 * files from disk, which is what the local dev server serves.
 */
const BUNDLE = typeof window !== 'undefined' && window.ROTMG_BUNDLE ? window.ROTMG_BUNDLE : null;
/*
 * The served page names the Index's sheet by its address, marked with its
 * bytes, so every reader asks for the same file. Written out in full: the
 * atlas, a page in a folder of its own, reads it here too.
 */
if (BUNDLE && /^assets\//.test(BUNDLE.indexSheet || '')) BUNDLE.indexSheet = new URL(BUNDLE.indexSheet, document.baseURI).href;

const $ = id => document.getElementById(id);
const esc = value => encodeURI(String(value)).replace(/#/g, '%23');
function asset(...parts) {
  if (BUNDLE) {
    const embedded = BUNDLE.assets[parts.join('/')];
    // An asset missing from the bundle must not fall back to a relative path:
    // the <img> onerror handler hides it, which is the intended behaviour.
    return embedded || '';
  }
  return ROOT + parts.map(esc).join('/');
}
const html = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const state = {
  data: null,
  ready: false,
  // tiers: the tiers a wanted slot accepts, null for any.
  slots: [1, 2, 3, 4].map(index => ({ index, name: '', locked: false, tiers: null })),
  lastResults: null,
  picker: null,
  tabs: [],
  itemArt: null,   // the index's sheet, and where each item sits on it
  theory: null,
  itemOptimizeGoal: 'dps',
  itemOptimizeSaid: '',
  itemOptimizeBlocked: '',
  // What the last search gained, and the slots as they were before it.
  itemOptimizeGain: null,
  itemOptimizeUndo: null,
  itemOptimizeRunning: false,
  updateMade: null,   // when the update the data covers went out
  activeTab: null,
  loadingTab: false,
  lastCardItem: null,
  // Which kinds of artifact the table lists. Tarot only by default: they are
  // the ones you actually find in game.
  /*
   * The two you can go and get are on; the two you cannot are off.
   *
   * Tarot cards drop all year and the Special artifacts drop in their own
   * dungeons, so both are part of an ordinary plan. Engravings come from
   * seasonal events and Premium cards are bought with money, so neither belongs
   * in a default answer to "what should I use" — they stay one click away.
   */
  filters: { tarot: true, special: true, engraving: false, premium: false },
  // Which run is the current one, and the timer that coalesces the next.
  runId: 0,
  calcTimer: 0,
  tabTimer: 0,
  // Between the click on a tab and its setup arriving on screen (see switchTab).
  tabPending: false,
  // A calculation asked for while another tool was on screen, owed on return.
  calcStale: false,
  // Which run of the item optimiser is the current one.
  optimizeRun: 0
};

/* ------------------------------------------------------------------ *
 * Formatting                                                          *
 * ------------------------------------------------------------------ */

function count(value) {
  if (!Number.isFinite(value)) return '∞';
  return RealmI18n.number(Math.round(value));
}
function percent(value) {
  if (!(value > 0)) return '0%';
  if (value < 0.0001) return `<${RealmI18n.number(0.0001, { maximumFractionDigits: 4 })}%`;
  return `${RealmI18n.number(value, { maximumSignificantDigits: 4 })}%`;
}
function plural(value, word) { return `${value} ${word}${String(value) === '1' ? '' : 's'}`; }

// Hand control back to the browser between chunks of work. A timer is used
// rather than requestAnimationFrame, which never fires while the tab is hidden
// and would leave a long calculation stuck at "Calculating…".
const yieldToUi = () => new Promise(resolve => setTimeout(resolve, 0));

/*
 * Yield only when the frame budget is spent.
 *
 * The artifact loop used to hand control back after every one of the 25
 * artifacts. That made sense when a single one could take a moment; the whole
 * table now takes about 40 ms, and a browser clamps setTimeout(0) to some
 * milliseconds, so the yielding cost an order of magnitude more than the work
 * and the table took half a second to appear. Yielding on a time budget keeps
 * the interface responsive if the work ever grows, and costs one pause today.
 */
function budgetedYield(budgetMs) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < budgetMs) return;
    await yieldToUi();
    since = performance.now();
  };
}

/* ------------------------------------------------------------------ *
 * Sprites                                                             *
 * ------------------------------------------------------------------ */

// Enchantment sprites are stored per awakened/unique name, otherwise per
// Label family. Anything unmatched falls back to a neutral placeholder rather
// than a broken image.
function enchantIcon(mod) {
  if (!mod) return null;
  // A choice of several wears its first option's picture.
  if (mod.choice) return enchantIcon(state.data.byName.get(mod.members[0]));
  if (mod.tags.has('AWAKENED')) return mod.name;
  if (mod.tags.has('UNIQUE')) return mod.weight === 750 ? 'UNIQUEFROZEN' : 'UNIQUE';
  for (const tag of ['NEO_ALIEN', 'ALIEN', 'SINGLESTAT', 'DUALSTAT', 'PROC', 'REWARDBONUS', 'DAMAGE', 'WEAPONRANGE', 'CASTING', 'MANAREGEN', 'LIFEREGEN', 'DAMAGERESISTANCE', 'DUALREWARDBONUS']) {
    if (mod.tags.has(tag)) return tag;
  }
  return null;
}
function enchantIconHtml(mod, className) {
  const icon = enchantIcon(mod);
  const src = icon ? asset('GUI Files', 'Enchantment Icons', `${icon}.png`) : '';
  return `<img class="${className}${src ? '' : ' missing'}" ${src ? `src="${src}"` : ''} alt="" loading="lazy" onerror="this.classList.add('missing');this.removeAttribute('src')">`;
}
/*
 * An enchantment's name with each stat in it drawn in that stat's colour, as
 * everywhere else on the site. Escapes the name.
 */
const STAT_SPELLINGS = {
  life: ['Life', 'Health', 'HP'], mana: ['Mana', 'MP'], attack: ['Attack', 'Att'],
  defense: ['Defense', 'Defence', 'Def'], speed: ['Speed', 'Spd'], dexterity: ['Dexterity', 'Dex'],
  vitality: ['Vitality', 'Vit'], wisdom: ['Wisdom', 'Wis']
};
const STAT_OF_WORD = new Map(Object.entries(STAT_SPELLINGS)
  .flatMap(([stat, words]) => words.map(word => [word.toLowerCase(), stat])));
// Full words in any case ("+3 attack"); abbreviations only as the client
// writes them, so a stray "def" is never taken for a stat.
const STAT_WORD = new RegExp(`\\b(${Object.values(STAT_SPELLINGS).flat().join('|')})\\b`, 'gi');
const STAT_ABBREVIATIONS = new Set(['HP', 'Hp', 'hp', 'MP', 'Mp', 'mp', 'Att', 'Def', 'Dex', 'ATT', 'DEF', 'SPD', 'DEX', 'VIT', 'WIS']);
const statOfWord = word => word.length > 3 || STAT_ABBREVIATIONS.has(word) ? STAT_OF_WORD.get(word.toLowerCase()) || '' : '';
function tintedName(name) {
  return html(name).replace(STAT_WORD, word => {
    const stat = statOfWord(word);
    return stat ? `<span class="tint-${stat}">${word}</span>` : word;
  });
}
// One accepted option on its chip: a tradeoff by the two stats it moves,
// anything else by its name.
function optionChipHtml(name) {
  const match = /^(.+?) -(.+) Tradeoff$/.exec(name);
  return match ? `${tintedName(match[1])} −${tintedName(match[2])}` : tintedName(name);
}
// Group artwork exists only for the names in the Qt file, not for the hundred
// items the wiki mapping adds — those carry their own sprite. Guarding on that
// stops a request firing for a picture that was never shipped.
function itemSpriteName(item) {
  if (!item || !state.data || !state.data.awokenArt.has(item)) return null;
  return state.data.spriteAlias[item] || item;
}

/*
 * Artwork for an item, from the one place the site keeps it.
 *
 * The picture is a rectangle on the index's sheet, cut out of the installed
 * client - which means every page of this site draws the same item the same
 * way, and an item the game added this morning has its picture the moment the
 * index is rebuilt. What used to be here was a folder of downloaded wiki
 * renders that this page read and no other did, so the calculator and the
 * bench disagreed about which items had a picture at all.
 *
 * The awakenable group artwork stays as a second answer: it is one drawing for
 * a whole family, which is not a thing the client has a sprite for.
 */
function itemArtRect(name, awokenKey) {
  const art = state.itemArt && state.itemArt.art;
  if (!art) return null;
  return art[name] || (awokenKey ? art[awokenKey] : null) || null;
}

/*
 * A window onto that sheet, the picture's own shape kept: an eight by eight
 * ring and a sixteen by eight bow are not both squared off into the same box.
 */
function sheetArt(rect, side, className) {
  const [x, y, w, h] = rect;
  const zoom = side / Math.max(w, h);
  const sheet = state.itemArt.sheet;
  const ink = window.RealmOutline ? `filter:${window.RealmOutline.filter(zoom)};` : '';   // every sprite's one outline (outline.js)
  return `<span class="${className} sheet-art" style="${ink}width:${w * zoom}px;height:${h * zoom}px`
    + `;background-size:${sheet.wide * zoom}px ${sheet.tall * zoom}px`
    + `;background-position:${-x * zoom}px ${-y * zoom}px"></span>`;
}

function itemArt(name, awokenKey, side, className) {
  const rect = itemArtRect(name, awokenKey);
  if (rect) return sheetArt(rect, side, className);
  const group = itemSpriteName(awokenKey || name);
  const src = group ? asset('GUI Files', 'Awakenable Items', `${group}.png`) : '';
  return src ? `<img class="${className}" src="${src}" alt="" loading="lazy" onerror="this.classList.add('missing')">` : '';
}

/* ------------------------------------------------------------------ *
 * What the item itself tells us                                       *
 * ------------------------------------------------------------------ */

/*
 * Two independent sources, merged:
 *   - web/items.js, from the wiki reroll tables, gives slot + dust;
 *   - awakenedItems.txt gives the Awoken enchantment an item unlocks, and
 *     through that enchantment's own labels, the slot and whether the base is
 *     alien.
 * The second covers items the first has never heard of (the AoO sets, the
 * alien reskins), so between them most items resolve. Anything left over is
 * simply filled in by hand, and the interface says which fields it could not
 * work out.
 */
const appData = AppData.createItemResolver({
  getData: () => state.data,
  getItems: () => typeof EnchantItems !== 'undefined' ? EnchantItems : undefined
});
function resolveItem(name) { return appData.resolveItem(name); }
function knownItemNames() { return appData.knownItemNames(); }
/*
 * The special base an item has by the client's own word: Alien, Neo Alien or
 * Summon-powered. It decides what the item can roll, so an item that arrives
 * from another page, or from a tab saved without it, gets it back.
 */
function baseOf(item) {
  const resolved = item ? resolveItem(String(item)) : null;
  return resolved && resolved.special ? [resolved.special] : [];
}

/* ------------------------------------------------------------------ *
 * Configuration read from the editor                                  *
 * ------------------------------------------------------------------ */

function filledSlots() { return state.slots.filter(slot => slot.name); }
/* The tiers were asked of the enchantment that leaves, so they leave with it. */
function emptySlot(slot) { Object.assign(slot, { name: '', locked: false, tiers: null }); }

/* What one reroll costs at one to four slots, when the client states it for
   this item (all but a handful share the usual 50, 65, 80, 100). */
function rerollCostsOf(name) {
  const item = name && state.data && state.data.itemsByName && state.data.itemsByName.get(name);
  return item && Array.isArray(item.costs) && item.costs.length === 4 ? item.costs : null;
}

/* The same configuration for a setup that is not on screen: a tab of a build. */
function configOf(setup) {
  const said = setup && typeof setup === 'object' ? setup : {};
  const filled = slotsOf(said).filter(slot => slot.name);
  const open = filled.filter(slot => !slot.locked);
  const item = String(said.item || '').trim();
  return {
    slots: Number(said.rarity) || 0,
    type: said.type || '',
    dust: said.dust || '',
    item,
    costs: rerollCostsOf(item),
    subtypes: new Set([...(Array.isArray(said.subtypes) ? said.subtypes : []), ...baseOf(item)]),
    tiers: new Set(tiersOf(open[0])),
    goalTiers: open.map(slot => new Set(tiersOf(slot))),
    locks: filled.filter(slot => slot.locked).map(slot => slot.name),
    desired: open.length ? open[0].name : '',
    goals: open.slice(1).map(slot => slot.name)
  };
}

/*
 * The tiers a slot accepts. A tiered enchantment comes up in one of four
 * strengths; a slot says the lowest it would settle for, and one build may
 * want a IV here and anything there. Null stands for all four, which is also
 * what an enchantment without tiers has.
 */
const ALL_TIERS = [1, 2, 3, 4];
const TIER_NUMERAL = ['', 'I', 'II', 'III', 'IV'];
function cleanTiers(tiers) {
  const kept = Array.isArray(tiers) ? ALL_TIERS.filter(tier => tiers.some(one => Number(one) === tier)) : [];
  return kept.length && kept.length < 4 ? kept : null;
}
const tiersOf = slot => (slot && slot.tiers) || ALL_TIERS;
/* "IV", "III+", or nothing when any tier will do. */
function tierMark(tiers) {
  if (!tiers || tiers.length === 4) return '';
  const lowest = tiers[0];
  if (lowest + tiers.length !== 5) return tiers.map(tier => TIER_NUMERAL[tier]).join(', ');
  return TIER_NUMERAL[lowest] + (lowest < 4 ? '+' : '');
}

/* A wanted enchantment as the answers name it: its stat coloured, and the tier asked for. */
const wantedName = (name, tiers) => {
  const mark = tiers && isTiered(name) ? tierMark([...tiers]) : '';
  return tintedName(name) + (mark ? ` <em class="tier-mark">${mark}</em>` : '');
};

function cfg() {
  const filled = filledSlots();
  const open = filled.filter(slot => !slot.locked);
  const wanted = open.map(slot => slot.name);
  return {
    slots: Number($('rarity').value) || 0,
    type: $('itemType').value,
    dust: $('dustType').value,
    item: $('awakenedItem').value.trim(),
    costs: rerollCostsOf($('awakenedItem').value.trim()),
    subtypes: new Set([...document.querySelectorAll('#subtypePanel input:checked')].map(box => box.value)),
    tiers: new Set(tiersOf(open[0])),
    goalTiers: open.map(slot => new Set(tiersOf(slot))),
    locks: filled.filter(slot => slot.locked).map(slot => slot.name),
    desired: wanted[0] || '',
    goals: wanted.slice(1)
  };
}


/* ------------------------------------------------------------------ *
 * Optimising the enchantments on one item                             *
 * ------------------------------------------------------------------ */

const ITEM_OPTIMIZER_GOALS = [
  { id: 'dps', say: 'Damage a second' },
  { id: 'stat:hp', say: 'Life' },
  { id: 'stat:mp', say: 'Mana' },
  { id: 'stat:att', say: 'Attack' },
  { id: 'stat:def', say: 'Defense' },
  { id: 'stat:spd', say: 'Speed' },
  { id: 'stat:dex', say: 'Dexterity' },
  { id: 'stat:vit', say: 'Vitality' },
  { id: 'stat:wis', say: 'Wisdom' }
];

const ITEM_OPTIMIZER_OF_STAT = {
  HP: 'hp',
  MAXHP: 'hp',
  MP: 'mp',
  MAXMP: 'mp',
  ATT: 'att',
  DEF: 'def',
  SPD: 'spd',
  DEX: 'dex',
  VIT: 'vit',
  WIS: 'wis'
};

const ITEM_OPTIMIZER_NUMERAL = /\s+(?:[IVX]+|\d+)$/;

const ITEM_OPTIMIZER_ALIASES = new Map([
  ['mana -attacktradeoff', 'mana -attack tradeoff'],
  ['pirates expertise', "pirate's expertise"],
  ['vampric lifeforce', 'vampiric lifeforce']
]);

function itemOptimizerEnchantKey(name) {
  let key = String(name || '')
    .replace(ITEM_OPTIMIZER_NUMERAL, '')
    .trim()
    .toLowerCase();

  return ITEM_OPTIMIZER_ALIASES.get(key) || key;
}

function itemOptimizerWorth(one) {
  if (!one) return 0;

  let value = Object.values(one.worn || {})
    .reduce((sum, n) => sum + Math.abs(Number(n) || 0), 0);

  if (one.mul) {
    value += Object.values(one.mul)
      .reduce((sum, n) => sum + Math.abs((Number(n) || 1) - 1) * 100, 0);
  }

  for (const part of one.rel || []) {
    value += Math.abs(Number(part.pct) || 0) / 2;
  }

  for (const part of one.sub || []) {
    const shot = part.shots && part.shots[0];
    if (shot) value += Math.abs(Number(shot.high || shot.low) || 0) / 4;
  }

  return value;
}

async function loadItemOptimizerTheory() {
  let raw =
    BUNDLE &&
    BUNDLE.sources &&
    BUNDLE.sources.theoryText;

  if (!raw) {
    for (const url of [
      'assets/theory/theorycraft.json',
      '../data/TheoryCraft/theorycraft.json'
    ]) {
      raw = await fetch(url)
        .then(response => response.ok ? response.text() : '')
        .catch(() => '');

      if (raw) break;
    }
  }

  if (!raw) return null;

  try {
    const out = JSON.parse(raw);

    out.byItem = new Map(
      (out.items || []).map(one => [one.name, one])
    );

    // Under each name the best tier first, then the others and what the same name does on other gear.
    out.byCharm = new Map();
    out.charmOf = new Map();
    // What the client says of each tier, for the values on the tier keys.
    out.byTier = new Map();

    for (const one of out.enchants || []) {
      const key = itemOptimizerEnchantKey(one.name);
      const tier = TIER_NUMERAL.indexOf((/\s(IV|I{1,3})$/.exec(one.name) || [])[1] || '');
      if (tier > 0 && one.says) {
        if (!out.byTier.has(key)) out.byTier.set(key, []);
        out.byTier.get(key)[tier - 1] = one.says;
      }
      if (!out.byCharm.has(key)) out.byCharm.set(key, []);
      out.byCharm.get(key).push(one);
    }
    for (const kin of out.byCharm.values()) kin.sort((a, b) => itemOptimizerWorth(b) - itemOptimizerWorth(a));

    return out;
  } catch (error) {
    console.error('Item optimizer mechanics could not be loaded:', error);
    return null;
  }
}

let itemOptimizerTheoryPromise = null;

async function ensureItemOptimizerTheory() {
  if (state.theory) return state.theory;
  if (itemOptimizerTheoryPromise) return itemOptimizerTheoryPromise;

  itemOptimizerTheoryPromise = loadItemOptimizerTheory()
    .then(theory => {
      state.theory = theory;
      return theory;
    })
    .finally(() => {
      itemOptimizerTheoryPromise = null;
    });

  return itemOptimizerTheoryPromise;
}

/*
 * An enchantment as this item carries it: the Path of the Magus is one on a
 * staff and another on a bow. The client says which by the item's labels.
 */
const itemOptimizerLabels = said => String(said || '').split(',').map(one => one.trim()).filter(Boolean);
function itemOptimizerCharm(name, item) {
  if (!state.theory || !state.theory.byCharm) return null;

  const at = name + '\n' + (item ? item.name : '');
  let found = state.theory.charmOf.get(at);
  if (found === undefined) {
    const kin = state.theory.byCharm.get(itemOptimizerEnchantKey(name)) || [];
    const labels = new Set(itemOptimizerLabels(item && item.labels));
    found = kin.find(one => itemOptimizerLabels(one.fits).every(label => labels.has(label))
      && !itemOptimizerLabels(one.notFits).some(label => labels.has(label))) || kin[0] || null;
    state.theory.charmOf.set(at, found);
  }
  return found;
}

/*
 * What each tier of an enchantment gives, read off the client's own sentences:
 * "Increases Attack by 1.4" to "by 3.8". The figures that change from tier to
 * tier are the ones worth showing, each with its sign and its stat's colour.
 */
const A_NUMBER = /(\d+(?:\.\d+)?)/;
function tierSentences(name) {
  const said = state.theory && state.theory.byTier && state.theory.byTier.get(itemOptimizerEnchantKey(name));
  return said && said.length === 4 && said.every(Boolean) ? said.map(one => one.split(A_NUMBER)) : null;
}
function tierFigures(name) {
  const said = tierSentences(name);
  if (!said) return null;
  const moving = [];
  for (let at = 1; at < said[0].length; at += 2) if (said.some(one => one[at] !== said[0][at])) moving.push(at);
  return said.map(parts => moving.slice(0, 2).map(at => {
    const before = parts[at - 1], after = parts[at + 1] || '';
    const next = /^\s*([A-Za-z]+)/.exec(after);
    const stat = (next && !/^\s*%/.test(after) && statOfWord(next[1]))
      || [...before.matchAll(/[A-Za-z]+/g)].map(one => statOfWord(one[0])).filter(Boolean).pop() || '';
    const unit = /^%/.test(after) ? '%' : /^\/s/.test(after) ? '/s' : /^ seconds/.test(after) ? 's' : '';
    return { text: (/decreas|reduc/i.test(before) ? '−' : '+') + parts[at] + unit, stat };
  }));
}
/* A choice of several shows the figure its options share: every Dexterity
   tradeoff gives the same Dexterity, whatever it costs. */
function tierFiguresOf(name) {
  const all = EnchantEngine.membersOf(state.data, name)
    .filter(member => { const mod = state.data.byName.get(member); return mod && mod.tags.has('TIERED'); })
    .map(tierFigures);
  if (!all.length || all.some(one => !one)) return null;
  if (all.length === 1) return all[0];
  return ALL_TIERS.map((_, tier) => {
    const first = all[0][tier][0];
    return first && all.every(one => one[tier][0] && one[tier][0].text === first.text && one[tier][0].stat === first.stat) ? [first] : [];
  });
}
/* The share of its rolls each tier takes, over the options that have tiers. */
function tierShares(name) {
  const tiered = EnchantEngine.membersOf(state.data, name).map(member => state.data.byName.get(member))
    .filter(mod => mod && mod.tags.has('TIERED'));
  const weight = tiered.reduce((sum, mod) => sum + mod.weight, 0);
  return ALL_TIERS.map((_, at) => tiered.reduce((sum, mod) => sum + mod.weight * (mod.distribution[at] || 0), 0) / (weight || 1));
}
const isTiered = name => EnchantEngine.membersOf(state.data, name)
  .some(member => { const mod = state.data.byName.get(member); return Boolean(mod && mod.tags.has('TIERED')); });
/* The description over the tiers a slot accepts: "Increases Attack by 1.4–3.8". */
function describedOver(mod, tiers) {
  const said = !mod.members && mod.tags.has('TIERED') ? tierSentences(mod.name) : null;
  if (!said) return mod.description;
  const low = said[tiers[0] - 1], high = said[tiers[tiers.length - 1] - 1];
  return low.map((part, at) => at % 2 && part !== high[at] ? `${part}–${high[at]}` : part).join('');
}

function itemOptimizerStats(item, names) {
  const out = {
    hp: 0,
    mp: 0,
    att: 0,
    def: 0,
    spd: 0,
    dex: 0,
    vit: 0,
    wis: 0
  };

  const addWorn = worn => {
    for (const tag of Object.keys(worn || {})) {
      const key = ITEM_OPTIMIZER_OF_STAT[tag];
      if (!key) continue;

      out[key] += Number(worn[tag]) || 0;
    }
  };

  addWorn(item && item.worn);

  const charms = names
    .map(name => itemOptimizerCharm(name, item))
    .filter(Boolean);

  for (const charm of charms) {
    addWorn(charm.worn);
  }

  /*
   * Relative enchantments use Bonus Stat. For this page "this item only"
   * means the bonus supplied by the selected item and its enchantments.
   */
  const bonus = Object.assign({}, out);

  const takeRelative = part => {
    const key = ITEM_OPTIMIZER_OF_STAT[part.stat];
    const from = ITEM_OPTIMIZER_OF_STAT[part.of];

    if (!key || !from) return;

    out[key] +=
      (bonus[from] || 0) *
      (Number(part.pct) || 0) /
      100;
  };

  for (const part of (item && item.rel) || []) {
    takeRelative(part);
  }

  for (const charm of charms) {
    for (const part of charm.rel || []) {
      takeRelative(part);
    }
  }

  /*
   * Item shares are applied after relative bonuses, matching TheoryCraft.
   */
  const stood = Object.assign({}, out);

  for (const part of (item && item.share) || []) {
    const key = ITEM_OPTIMIZER_OF_STAT[part.stat];
    const from = ITEM_OPTIMIZER_OF_STAT[part.of];

    if (!key || !from) continue;

    out[key] +=
      (stood[from] || 0) *
      (Number(part.pct) || 0) /
      100;
  }

  return out;
}

function itemOptimizerScale(names, item) {
  const out = {
    dmg: 1,
    rate: 1,
    life: 1,
    fast: 1
  };

  for (const name of names) {
    const charm = itemOptimizerCharm(name, item);

    if (!charm || !charm.mul) continue;

    for (const key of Object.keys(out)) {
      if (charm.mul[key] !== undefined) {
        out[key] *= charm.mul[key];
      }
    }
  }

  return out;
}

function itemOptimizerSubs(names, item) {
  const out = [];

  for (const name of names) {
    const charm = itemOptimizerCharm(name, item);

    for (const part of (charm && charm.sub) || []) {
      out.push(part);
    }
  }

  return out;
}

const ITEM_OPTIMIZER_REFERENCE_WEAPON = {
  hand: 'weapon',
  rate: 1,
  many: 1,
  shots: [{
    low: 100,
    high: 100,
    fast: 8,
    reach: 7
  }]
};

function itemOptimizerScore(goalId, item, names) {
  const stats =
    itemOptimizerStats(item, names);

  if (goalId.startsWith('stat:')) {
    return stats[goalId.slice(5)] || 0;
  }

  const weapon =
    item &&
    item.hand === 'weapon' &&
    item.shots &&
    item.shots.length
      ? item
      : ITEM_OPTIMIZER_REFERENCE_WEAPON;

  // Theory Crafting's own count, against no armour (web/theory-engine.js).
  return TheoryEngine.weaponRate(
    weapon,
    {
      att: 75 + (stats.att || 0),
      dex: 75 + (stats.dex || 0)
    },
    0,
    itemOptimizerScale(names, item),
    itemOptimizerSubs(names, item)
  ).dps;
}

function itemOptimizerFits(
  mod,
  lockedNames,
  pickedNames
) {
  const others = [];
  let index = 1;

  for (const name of lockedNames) {
    others.push({
      index: index++,
      name,
      locked: true
    });
  }

  for (const name of pickedNames) {
    others.push({
      index: index++,
      name,
      locked: false
    });
  }

  const slot = {
    index,
    name: mod.name,
    locked: false
  };

  return !conflictWith(
    mod,
    slot,
    others
  );
}

function renderItemOptimizer(config) {
  const card = $('itemOptimizer');
  if (!card) return;

  card.hidden = !config.item;
  if (!config.item) return;

  const goals = $('itemOptimizeGoals');
  if (!goals.childElementCount) {
    $('itemOptimizeTitle').textContent = 'Optimize for';
    goals.setAttribute('role', 'group');
    goals.setAttribute('aria-labelledby', 'itemOptimizeTitle');
    goals.innerHTML = ITEM_OPTIMIZER_GOALS.map(goal =>
      `<button type="button" class="tc-goal" data-item-goal="${goal.id}"${goal.id === 'dps'
        ? ' title="A weapon is measured by its own damage. Other gear is measured by what it adds to a weapon fired with 75 ATT and 75 DEX, at 0 DEF."' : ''}>${tintedName(goal.say)}</button>`).join('');
    $('itemOptimizeUndo').textContent = 'Undo';
  }
  for (const button of goals.children) {
    const on = button.dataset.itemGoal === state.itemOptimizeGoal;
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', String(on));
  }

  const run = $('itemOptimizeRun');
  const hint = $('itemOptimizeHint');
  const visible = state.slots.slice(0, Number(config.slots) || 0);
  const openCount = visible.filter(slot => !slot.locked).length;

  run.disabled = !config.slots || !config.type || !openCount
    || state.itemOptimizeRunning || Boolean(state.itemOptimizeBlocked);
  run.textContent = state.itemOptimizeRunning
    ? (state.theory ? 'Optimizing...' : 'Loading...')
    : state.itemOptimizeBlocked ? 'No improvement' : 'Optimize';
  $('itemOptimizeUndo').hidden = !state.itemOptimizeUndo || state.itemOptimizeRunning;

  // One line beside the goals: what stands in the way, or what the search gained.
  let said = '', warn = false;
  if (state.itemOptimizeRunning) said = '';
  else if (state.itemOptimizeSaid) { said = state.itemOptimizeSaid; warn = true; }
  else if (!config.slots) said = 'Pick the rarity first.';
  else if (!config.type) said = 'Pick the slot of the item first.';
  else if (!openCount) { said = 'Every slot is marked On item.'; warn = true; }
  else if (state.itemOptimizeBlocked) { said = state.itemOptimizeBlocked; warn = true; }
  hint.classList.toggle('warn', warn);
  hint.title = said;
  hint.innerHTML = said ? tintedName(said) : optimizeGainHtml(state.itemOptimizeRunning ? null : state.itemOptimizeGain);
}

/* "1,240 → 1,515 +22%": the item without them, the item with them, at the tier the search counts on. */
function optimizeGainHtml(gain) {
  if (!gain) return '';
  const figure = value => RealmI18n.number(gain.goal === 'dps' ? Math.round(value) : Math.round(value * 10) / 10);
  return (gain.relative || !gain.from ? '' : `<span>${figure(gain.from)} → <b>${figure(gain.to)}</b></span>`)
    + `<b class="slot-gain">${gain.said}</b><small>${gain.relative ? tintedName('on a 75 ATT, 75 DEX weapon, ') : ''}at tier IV</small>`;
}
/* Damage is a share, a stat is points. */
function gainSaid(goalId, before, after) {
  return goalId === 'dps'
    ? (before > 0 ? `+${RealmI18n.number(Math.round((after / before - 1) * 1000) / 10)}%` : '')
    : `+${RealmI18n.number(Math.round((after - before) * 10) / 10)}`;
}
function undoOptimize() {
  const before = state.itemOptimizeUndo;
  if (!before) return;
  forgetOptimize();
  before.forEach((slot, index) => Object.assign(state.slots[index], slot));
  refresh();
  $('itemOptimizeRun').focus();
}

function itemOptimizerGoal() {
  return ITEM_OPTIMIZER_GOALS.find(
    one => one.id === state.itemOptimizeGoal
  ) || ITEM_OPTIMIZER_GOALS[0];
}

/*
 * A run takes up to a second and yields on the way. Its answer is for the tab
 * and the item it was started on: written into whatever was on screen when it
 * finished, it replaced another tab's enchantments. And whatever stops it, the
 * button is given back.
 */
async function optimizeCurrentItem() {
  const box = $('awakenedItem');
  const tab = state.activeTab, item = box.value.trim(), run = ++state.optimizeRun;
  // Asked at every step of the search: it reads one box, not the whole setup.
  const stale = () => run !== state.optimizeRun || state.activeTab !== tab || box.value.trim() !== item;
  try {
    await optimizeItemRun(stale);
  } finally {
    if (run === state.optimizeRun && state.itemOptimizeRunning) {
      state.itemOptimizeRunning = false;
      state.itemOptimizeSaid = '';
      renderItemOptimizer(cfg());
    }
    // Greyed out while it worked, the button lost the keyboard's place to the page.
    if (!stale() && document.activeElement === document.body && !$('itemOptimizeRun').disabled) $('itemOptimizeRun').focus({ preventScroll: true });
  }
}

async function optimizeItemRun(stale) {
  const config = cfg();
  const run = $('itemOptimizeRun');

  if (
    !config.item ||
    !config.slots ||
    !config.type
  ) {
    renderItemOptimizer(config);
    return;
  }

  if (!state.theory || typeof TheoryEngine === 'undefined') {
    state.itemOptimizeRunning = true;
    state.itemOptimizeSaid = '';
    renderItemOptimizer(config);

    const [theory, engine] = await Promise.all([ensureItemOptimizerTheory(), ensureTheoryEngine().catch(() => false)]);

    if (stale()) return;
    state.itemOptimizeRunning = false;

    if (!theory || !engine) {
      state.itemOptimizeSaid =
        'The figures could not be loaded. Try again.';
      renderItemOptimizer(config);
      return;
    }
  }

  const goal = itemOptimizerGoal();
  const item =
    state.theory.byItem.get(config.item) ||
    null;

  const visible =
    state.slots.slice(0, config.slots);

  const lockedSlots =
    visible.filter(
      slot => slot.name && slot.locked
    );

  const openSlots =
    visible.filter(
      slot => !slot.locked
    );

  const lockedNames =
    lockedSlots.map(slot => slot.name);

  if (!openSlots.length) {
    renderItemOptimizer(config);
    return;
  }

  const poolConfig = {
    item: config.item,
    type: config.type,
    slots: config.slots,
    locks: lockedNames,
    subtypes: config.subtypes
  };

  // What a plain roll or an engraving can give; the plan then says which.
  const candidates =
    EnchantEngine
      .obtainablePool(
        state.data,
        poolConfig
      )
      .filter(mod =>
        itemOptimizerCharm(mod.name, item)
      )
      .sort((a, b) =>
        a.name.localeCompare(b.name)
      );

  if (!candidates.length) {
    state.itemOptimizeSaid = '';
    state.itemOptimizeBlocked =
      'Nothing else can roll beside what is marked On item.';

    refresh();
    return;
  }

  state.itemOptimizeBlocked = '';
  state.itemOptimizeRunning = true;
  state.itemOptimizeSaid = '';
  renderItemOptimizer(config);

  await yieldToUi();
  if (stale()) return;

  const score = picked =>
    itemOptimizerScore(
      goal.id,
      item,
      lockedNames.concat(picked)
    );

  const baseScore = score([]);

  let best = {
    picked: [],
    score: baseScore,
    next: 0
  };

  let beam = [best];

  /*
   * LIMIT bounds what survives each beam level, not how much work is needed
   * to build that level. Large real pools can still mean hundreds of
   * thousands of candidate evaluations, so yield on the same frame budget as
   * the calculator without changing which candidates are considered.
   */
  const optimizerBreathe = budgetedYield(12);
  const LIMIT = 1200;
  const EPSILON = 1e-9;

  for (
    let depth = 0;
    depth < openSlots.length;
    depth++
  ) {
    const expanded = [];

    for (const branch of beam) {
      for (
        let at = branch.next;
        at < candidates.length;
        at++
      ) {
        await optimizerBreathe();
        if (stale()) return;
        const mod = candidates[at];

        if (
          !itemOptimizerFits(
            mod,
            lockedNames,
            branch.picked
          )
        ) {
          continue;
        }

        const picked =
          branch.picked.concat(mod.name);

        const value = score(picked);

        const next = {
          picked,
          score: Number.isFinite(value)
            ? value
            : -Infinity,
          next: at + 1
        };

        expanded.push(next);

        if (
          next.score >
          best.score + EPSILON
        ) {
          best = next;
        }
      }
    }

    if (!expanded.length) break;

    expanded.sort((a, b) =>
      b.score - a.score ||
      a.picked.length - b.picked.length ||
      a.picked.join('\0')
        .localeCompare(
          b.picked.join('\0')
        )
    );

    beam =
      expanded.slice(0, LIMIT);

    await yieldToUi();
    if (stale()) return;
  }

  /*
   * Put the most important result first. The calculator treats the first
   * wanted slot as the headline target for its artifact table and tier picker.
   */
  const ordered =
    best.picked
      .map(name => {
        const without =
          score(best.picked.filter(
            other => other !== name
          ));

        return {
          name,
          loss:
            best.score -
            without,
          said: gainSaid(goal.id, without, best.score)
        };
      })
      .sort((a, b) =>
        b.loss - a.loss ||
        a.name.localeCompare(b.name)
      );

  const before = state.slots.map(slot =>
    ({ name: slot.name, locked: slot.locked, tiers: slot.tiers }));

  openSlots.forEach(emptySlot);

  ordered.forEach(({ name }, index) => {
    if (openSlots[index]) {
      openSlots[index].name = name;
    }
  });

  state.itemOptimizeRunning = false;

  if (ordered.length) {
    forgetOptimize();
    state.itemOptimizeUndo = before;
    state.itemOptimizeGain = {
      from: baseScore, to: best.score, said: gainSaid(goal.id, baseScore, best.score),
      // Damage of a robe or a ring is only ever a share of a weapon's: the bare figure would mislead.
      relative: goal.id === 'dps' && !(item && item.hand === 'weapon' && item.shots && item.shots.length),
      goal: goal.id, shares: new Map(ordered.map(one => [one.name, one.said]))
    };
  } else {
    // Nothing was found, so nothing that was asked for is lost.
    before.forEach((slot, index) => Object.assign(state.slots[index], slot));
    state.itemOptimizeSaid = '';
    state.itemOptimizeBlocked = `Nothing improves ${goal.id === 'dps' ? 'damage' : goal.say} in the ${plural(openSlots.length, 'open slot')}.`;
  }

  refresh();
}

/* ------------------------------------------------------------------ *
 * Which enchantments may be typed into a slot                         *
 * ------------------------------------------------------------------ */

// Item-level eligibility, ignoring what the other slots hold. Alien and Neo
// Alien are equipment families: an enchantment of one only goes on equipment of
// that same family, and no artifact stands in for the item. See
// EnchantEngine.NOTES.alienBase for how this parts company with the Qt source.
function eligibleForItem(mod, config) {
  return EnchantEngine.eligibleForItem(state.data, config, mod);
}

/*
 * Enchantments this item type allows but this item's base family does not.
 *
 * Worth showing rather than silently dropping: someone holding an item of the
 * wrong family would otherwise just find those enchantments missing from the
 * list, with nothing to say why. The catalogue does know each item's family
 * now, so this only comes up when the slot, dust and base were set by hand.
 */
const BASE_LABEL = { ALIEN: 'Alien', NEO_ALIEN: 'Neo Alien', SUMMONPOWERED: 'Summon-powered' };

function missingBase(mod, config) {
  return EnchantEngine.missingBase(state.data, config, mod);
}

// Directional rule: `candidate` survives after `prior` when none of the
// candidate's Incompatible Labels appears among the prior's Labels.
function follows(candidate, prior) {
  return EnchantEngine.follows(candidate, prior);
}

/*
 * Can `mod` sit in `slot` given everything else already chosen?
 *  - against a locked slot the candidate must follow it;
 *  - a locked candidate must be followable by the wanted ones;
 *  - two wanted enchantments only need one workable rolling order, which the
 *    build planner then works out.
 */
function conflictWith(mod, slot, others) {
  return EnchantEngine.conflictWith(state.data, mod, slot, others);
}

function candidatesFor(slot, config) {
  const others = state.slots.filter(entry => entry.index !== slot.index);
  return state.data.enchants
    /*
     * The retired ones are not offered. The client keeps Crown, Iron Plating
     * (Legacy), Living Hive (Legacy) and their kind so that an item still
     * carrying one reads correctly, and gives them a weight of nought to say
     * they can never come out of an enchanting again. Listing something
     * nobody can roll among the things you might want is how a list stops
     * being trustworthy.
     */
    .filter(mod => eligibleForItem(mod, config))
    .filter(mod => !conflictWith(mod, slot, others))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ *
 * Rendering: configuration                                            *
 * ------------------------------------------------------------------ */

/* The client's labels as a player reads them: "PROCATTACK" is "Proc attack". */
const LABEL_WORDS = {
  SINGLESTAT: 'Single stat', DUALSTAT: 'Dual stat', WEAPONDAMAGE: 'Weapon damage', WEAPONFIRERATE: 'Fire rate',
  WEAPONRANGE: 'Weapon range', ONSHOOTSTAT: 'On shoot stat', ONHITSTAT: 'On hit stat', ONABILITYSTAT: 'On ability stat',
  DAMAGERESISTANCE: 'Damage resistance', REWARDBONUS: 'Reward', DUALREWARDBONUS: 'Dual reward', LIFEREGEN: 'Life regen',
  MANAREGEN: 'Mana regen', MPCOSTREDUCTION: 'MP cost', BULLETCREATE: 'Extra shots', STATMODMULT: 'Wisdom modifier',
  AWAKENED: 'Awakened', AWAKENEDABILITY: 'Awakened ability'
};
const labelWord = tag => LABEL_WORDS[tag]
  || (word => word.charAt(0) + word.slice(1).toLowerCase())(tag.replace(/^PROC(?=.)/, 'PROC ').replace(/_/g, ' '));

function labelChips(mod) {
  const blocking = state.data.blockingLabels;
  const tags = [...mod.tags].filter(tag => blocking.has(tag)).sort();
  const excludes = [...mod.excludes].sort();
  const chip = (kind, mark, tag) => `<i class="chip ${kind}">${mark ? `<b>${mark}</b>` : ''}${html(labelWord(tag))}</i>`;
  // Nearly always the labels it brings are the ones it refuses: one of a kind per item.
  if (tags.length && tags.join() === excludes.join()) {
    return `<span class="chips" title="One of each on an item: it brings these Labels, and cannot be rolled beside them.">${tags.map(tag => chip('one', '', tag)).join('')}</span>`;
  }
  const parts = [];
  if (tags.length) parts.push(`<span class="chips" title="Labels this enchantment brings. They remove future candidates that refuse them.">${tags.map(tag => chip('give', '+', tag)).join('')}</span>`);
  if (excludes.length) parts.push(`<span class="chips" title="Incompatible Labels: this enchantment cannot be rolled once any of these Labels is already on the item.">${excludes.map(tag => chip('refuse', '⊘', tag)).join('')}</span>`);
  return parts.join('');
}

/*
 * The four tiers of a wanted enchantment, as keys: what each gives, in its
 * stat's colour, and its share of the rolls. Pressing one says "this or
 * better", so at least one tier is always accepted.
 */
function tierKeys(slot) {
  if (!slot.name || slot.locked || !isTiered(slot.name)) return '';
  const tiers = tiersOf(slot), figures = tierFiguresOf(slot.name), shares = tierShares(slot.name);
  const said = tierSentences(slot.name);
  return `<div class="tier-keys" role="group" aria-label="Lowest tier accepted in slot ${slot.index}">${ALL_TIERS.map(tier => {
    const share = `${RealmI18n.number(shares[tier - 1] * 100, { maximumFractionDigits: 1 })}%`;
    const worth = figures ? figures[tier - 1].map(one => `<i${one.stat ? ` class="tint-${one.stat}"` : ''}>${html(one.text)}</i>`).join('') : '';
    const on = tiers.includes(tier);
    return `<button type="button" class="tier-key${on ? ' on' : ''}" data-tier="${tier}" data-tier-slot="${slot.index}" aria-pressed="${on}"`
      + ` title="${html(`Accept ${TIER_NUMERAL[tier]}${tier < 4 ? ' or better' : ' only'} · ${share} of its rolls are ${TIER_NUMERAL[tier]}`
        + (said ? ` · ${said[tier - 1].join('')}` : ''))}">`
      + `<span class="tier-top"><b>${TIER_NUMERAL[tier]}</b><small>${share}</small></span>${worth ? `<span class="tier-worth">${worth}</span>` : ''}</button>`;
  }).join('')}</div>`;
}

function renderSlots() {
  const focus = focusMark();
  drawSlots();
  focusBack(focus);
}

function drawSlots() {
  const config = cfg();
  const list = $('slotList');
  const visible = config.slots;
  const shares = state.itemOptimizeGain ? state.itemOptimizeGain.shares : null;
  list.replaceChildren();

  for (let index = 1; index <= visible; index++) {
    const slot = state.slots[index - 1];
    const mod = state.data.byName.get(slot.name);
    const card = document.createElement('div');
    card.className = `slot-card ${!slot.name ? 'is-empty' : slot.locked ? 'is-locked' : 'is-wanted'}`;
    card.dataset.slot = String(index);

    /*
     * Any one of several. A wanted slot may accept more than one enchantment,
     * and the odds are then those of landing any of them; a tradeoff family
     * lists its members here so the costs you will not pay can be taken out.
     * Only a wanted slot: an item carries one enchantment per slot.
     */
    const members = mod && !slot.locked ? EnchantEngine.membersOf(state.data, mod.name) : [];
    const many = members.length > 1;
    const isChoice = Boolean(mod && mod.choice);
    const said = mod ? describedOver(mod, slot.locked ? ALL_TIERS : tiersOf(slot)) : '';
    // A tradeoff family is one gain at several prices: its options are named by the price alone.
    const gains = new Set(members.map(name => (/^(.+?) -.+ Tradeoff$/.exec(name) || [])[1] || name));
    const optionName = name => (many && gains.size === 1 ? tintedName(name.replace(/^.+? -(.+) Tradeoff$/, '−$1')) : optionChipHtml(name));
    const orChips = many ? `
        <div class="slot-or" role="group" aria-label="Accepted in slot ${index}">
          <span class="or-lead">Any of</span>${members.map(name => `<span class="or-chip" title="${html(name)}"><span>${optionName(name)}</span><button type="button" data-drop-member="${index}" data-member="${html(name)}" aria-label="Stop accepting ${html(name)}">×</button></span>`).join('')}
        </div>` : '';
    card.innerHTML = `
      <div class="slot-index">${index}</div>
      <button class="slot-pick" type="button" data-pick="${index}">
        ${mod ? enchantIconHtml(mod, 'slot-icon') : '<span class="slot-icon empty">+</span>'}
        <span class="slot-text">
          <b${mod ? ` title="${html(mod.name)}"` : ''}>${mod ? tintedName(mod.name) : 'Choose an enchantment'}${mod && shares && shares.get(mod.name) ? ` <i class="slot-gain" title="What it adds">${shares.get(mod.name)}</i>` : ''}</b>
          ${mod ? `<small title="${html(said)}">${tintedName(said)}</small>` : ''}
        </span>
      </button>
      ${mod ? `<div class="toggle" role="group" aria-label="Slot ${index} state">
        <button type="button" data-mode="wanted" data-slot="${index}" class="${slot.locked ? '' : 'on'}" aria-pressed="${!slot.locked}" title="Not on the item yet: you want to roll it.">Wanted</button>
        <button type="button" data-mode="locked" data-slot="${index}" class="${slot.locked ? 'on' : ''}" aria-pressed="${slot.locked}" ${isChoice ? 'disabled' : ''} title="${isChoice ? 'An item carries one enchantment per slot: keep only the one it has to mark it On item.' : 'Already on the item and kept. It costs a slot and doubles every reroll.'}">On item</button>
      </div>
      <button type="button" class="ghost-x" data-remove="${index}" aria-label="Clear slot ${index}">×</button>
      <div class="slot-more">
        ${tierKeys(slot)}
        ${orChips}
        <div class="slot-foot">
          ${slot.locked ? '' : `<button type="button" class="or-add" data-or="${index}" title="Accept other enchantments in this slot too. The odds become those of landing any one of them.">${many ? '+ Add' : '+ Accept another'}</button>`}
          ${isChoice ? '' : `<span class="slot-labels">${labelChips(mod)}</span>`}
        </div>
      </div>` : ''}`;
    list.append(card);
  }
}

function renderSubtypes() {
  const panel = $('subtypePanel');
  const type = $('itemType').value;
  if (!panel.childElementCount) {
    for (const subtype of SUBTYPES) {
      const label = document.createElement('label');
      label.className = 'chip-toggle';
      label.innerHTML = `<input type="checkbox" value="${subtype}"><img src="${asset('GUI Files', 'Item Types', `${subtype}.png`)}" alt="" onerror="this.remove()"><span>${BASE_LABEL[subtype]}</span>`;
      panel.append(label);
    }
  }
  for (const box of panel.querySelectorAll('input')) {
    const allowed = box.value === 'SUMMONPOWERED' ? ['ABILITY', 'ARMOR'].includes(type) : type !== 'ABILITY';
    box.disabled = !allowed;
    if (!allowed) box.checked = false;
    box.closest('label').classList.toggle('disabled', !allowed);
    box.closest('label').classList.toggle('on', box.checked);
  }
}

function renderHeaderIcons(config) {
  // Only touch src when it actually changes: reassigning it on every refresh
  // makes the browser re-request and re-decode the sprite, which flickers.
  const set = (element, src) => {
    if (src) {
      if (element.getAttribute('src') !== src) element.src = src;
      element.style.display = '';
    } else {
      element.removeAttribute('src');
      element.style.display = 'none';
    }
  };
  set($('typeIcon'), config.type ? asset('GUI Files', 'Item Types', `${config.type.toLowerCase()}.png`) : '');
  set($('dustIcon'), config.dust ? asset('GUI Files', 'Dust Types', `${config.dust}.png`) : '');
  renderRarityKeys(config);
  renderItemCard(config);
}

/* How many slots the copy has, as the game's own gems. Pressing one is the whole question. */
const RARITY_NAMES = ['Uncommon', 'Rare', 'Legendary', 'Divine'];
function renderRarityKeys(config) {
  const box = $('rarityKeys');
  if (!box.childElementCount) {
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Enchantment slots on your copy');
    box.innerHTML = RARITY_NAMES.map((name, index) => `<button type="button" class="rarity-key" data-rarity="${index + 1}" aria-pressed="false">
      <img src="${asset('GUI Files', 'Item Rarities', `${RARITIES[index]}_scaled_8x.png`)}" alt="">
      <span><b>${name}</b><small>${plural(index + 1, 'slot')}</small></span></button>`).join('');
  }
  box.classList.toggle('is-asking', !config.slots);
  for (const key of box.children) key.setAttribute('aria-pressed', String(Number(key.dataset.rarity) === config.slots));
}

const TYPE_LABEL = { WEAPON: 'Weapon', ABILITY: 'Ability', ARMOR: 'Armor', RING: 'Ring' };

/*
 * The item's own facts, shown instead of being asked for. The manual controls
 * stay in the page but folded away; they open by themselves whenever the item
 * could not settle something, so an unlisted item is never a dead end.
 */
function renderItemCard(config) {
  const card = $('itemCard');
  const status = $('awakenedStatus');
  const override = $('manualOverride');
  // Only take the panel open or shut when the item itself changed, so a user
  // who opened it to look at something does not have it closed underneath them.
  const itemChanged = state.lastCardItem !== config.item;
  state.lastCardItem = config.item;

  drawItemWall(!config.item);
  if (!config.item) {
    // Nothing chosen: the wall of items, and none of the fields the item is
    // going to answer for us.
    card.hidden = true;
    $('raritySection').hidden = true;
    override.hidden = true;
    status.hidden = true;
    override.classList.remove('needed');
    if (itemChanged) override.open = false;
    return;
  }
  $('raritySection').hidden = false;
  override.hidden = false;
  status.hidden = true;

  const resolved = resolveItem(config.item);
  card.hidden = false;

  if (!resolved) {
    card.className = 'item-card unknown';
    card.innerHTML = `
      <div class="item-art"><span class="item-art-fallback">?</span></div>
      <div class="item-facts">
        <b>${html(config.item)}</b>
        <span class="muted">Not in the item list — nothing could be filled in.</span>
      </div>
      <div class="item-actions">
        <button type="button" class="browse" id="changeItem">Change</button>
        <button type="button" class="ghost-x" id="clearItem" aria-label="Remove this item">×</button>
      </div>`;
    status.hidden = false;
    status.className = 'note warn';
    status.textContent = 'Unknown item. Set the slot, dust and base by hand below; the calculation itself is unaffected.';
    if (itemChanged) override.open = true;
    override.classList.add('needed');
    return;
  }

  const missing = [];
  if (!resolved.type) missing.push('slot');
  if (!resolved.dust) missing.push('dust');

  const own = itemArt(resolved.name, resolved.awokenKey, 38, 'item-art-pic');
  const typeSrc = resolved.type ? asset('GUI Files', 'Item Types', `${resolved.type.toLowerCase()}.png`) : '';
  const art = own
    || (typeSrc ? `<img class="as-type" src="${typeSrc}" alt="">` : '<span class="item-art-fallback">?</span>');

  const facts = [];
  if (resolved.type) facts.push(`<i class="fact type">${html(TYPE_LABEL[resolved.type] || resolved.type)}</i>`);
  else facts.push('<i class="fact todo">slot unknown</i>');
  if (resolved.dust) facts.push(`<i class="fact dust ${html(resolved.dust.toLowerCase())}">${dustIcon(resolved.dust)}${html(resolved.dust)} dust</i>`);
  else facts.push('<i class="fact todo">dust unknown</i>');
  if (resolved.special) facts.push(`<i class="fact special">${html(BASE_LABEL[resolved.special] || resolved.special)}</i>`);
  const { rank } = appData.itemKind(resolved.name);
  if (rank) facts.push(`<i class="fact plain">${rank}</i>`);

  const awoken = resolved.awoken;
  card.className = `item-card${missing.length ? ' partial' : ''}`;
  card.innerHTML = `
    <div class="item-art">${art}</div>
    <div class="item-facts">
      <b>${html(resolved.name)}</b>
      <span class="fact-row">${facts.join('')}</span>
      ${awoken.length
        ? `<span class="item-awoken">Unlocks ${awoken.map(name => `${enchantIconHtml(state.data.byName.get(name), 'awoken-icon')}<b>${html(name)}</b>`).join(', ')} — and no other Awakened enchantment.</span>`
        : ''}
      ${resolved.note ? `<span class="muted">${html(resolved.note)}</span>` : ''}
    </div>
    <div class="item-actions">
      <button type="button" class="browse" id="changeItem">Change</button>
      <button type="button" class="ghost-x" id="clearItem" aria-label="Remove this item">×</button>
    </div>`;

  if (missing.length) {
    status.hidden = false;
    status.className = 'note warn';
    status.innerHTML = `The wiki's reroll tables do not cover this one yet, so the <b>${missing.join(' and ')}</b> could not be worked out. Set ${missing.length > 1 ? 'them' : 'it'} by hand below.`;
    if (itemChanged) override.open = true;
    override.classList.add('needed');
  } else {
    override.classList.remove('needed');
    if (itemChanged) override.open = false;
  }
}

/* What left the slots, said until the setup changes: the sprites or the page arriving redraw the same one. */
let droppedFrom = '';
function sayDropped(dropped, setup) {
  if (!dropped.length && setup === droppedFrom) return;
  droppedFrom = dropped.length ? setup : '';
  const hint = $('slotHint');
  hint.hidden = !dropped.length;
  hint.className = 'note warn';
  hint.textContent = dropped.length
    ? `Removed from the slots — no longer possible with this configuration: ${dropped.join(', ')}.` : '';
}

function refresh() {
  if (!state.ready) return;
  renderSubtypes();
  let config = cfg();


  // Drop any slot entry that the current item or the other slots invalidate,
  // and tell the user which ones went, so a silent disappearance never puzzles.
  const dropped = [];
  for (let guard = 0; guard < 8; guard++) {
    config = cfg();
    const broken = state.slots.find(slot => {
      if (!slot.name) return false;
      const mod = state.data.byName.get(slot.name);
      if (!mod) return true;
      if (slot.index > config.slots) return true;
      if (!eligibleForItem(mod, config)) return true;
      return Boolean(conflictWith(mod, slot, state.slots.filter(other => other.index !== slot.index)));
    });
    if (!broken) break;
    /*
     * A choice loses only the options that no longer fit, and stays as long
     * as one does: changing the item should not throw away the whole list.
     */
    const choice = state.data.byName.get(broken.name);
    if (choice && choice.choice && broken.index <= config.slots) {
      const others = state.slots.filter(other => other.index !== broken.index);
      const fits = name => {
        const one = state.data.byName.get(name);
        return Boolean(one && eligibleForItem(one, config) && !conflictWith(one, broken, others));
      };
      const keep = choice.members.filter(fits);
      if (keep.length) {
        dropped.push(...choice.members.filter(name => !keep.includes(name)));
        broken.name = EnchantEngine.choiceGoal(state.data, keep);
        continue;
      }
    }
    dropped.push(broken.name);
    emptySlot(broken);
  }

  config = cfg();
  renderHeaderIcons(config);
  renderSlots();
  renderItemOptimizer(config);
  sayDropped(dropped, JSON.stringify(captureSetup()));
  loadTierValues();
  const ready = renderCalculateState(config);
  saveSetup();

  // Every change re-runs the whole table. It costs a few hundred milliseconds
  // at worst, which is less than the round trip to a button and back.
  if (ready) { beginResultSwap(config); scheduleCalculation(); }
  else if (state.lastResults) { state.runId++; clearResults(); }
}

/*
 * Runs are coalesced and versioned. Clicking through slots fires refresh()
 * several times in a row, and a run yields to the interface between artifacts,
 * so without a generation counter an older run could finish last and paint
 * results for a configuration that no longer exists.
 */
function scheduleCalculation() {
  clearTimeout(state.calcTimer);
  // With another tool on screen the run is owed, not made: a saved setup used
  // to cost half a second of work behind the home page on every visit.
  if (document.body.dataset.page !== 'enchant') { state.calcStale = true; return; }
  state.calcTimer = setTimeout(() => { runCalculation(); }, 90);
}

/*
 * The tier values come with the Theory Crafting data, which is only asked for
 * once a tiered enchantment is on screen; until it lands the keys show their
 * numerals and shares.
 */
function loadTierValues() {
  if (state.theory || !state.slots.some(slot => slot.name && isTiered(slot.name))) return;
  // Behind another tool nobody reads them: a megabyte the front page has no use for.
  if (document.body.dataset.page !== 'enchant') { state.calcStale = true; return; }
  ensureItemOptimizerTheory().then(theory => { if (theory) { renderSlots(); renderItemOptimizer(cfg()); } });
}

/*
 * What is still missing before the odds mean anything. Returns the list, so
 * the same answer drives both the hint and whether a run may start.
 */
function whatIsMissing(config) {
  const missing = [];
  // Slot and dust follow from the item, so asking for them before an item is
  // chosen would send the user hunting for controls that are not even shown.
  if (!config.item) missing.push('an item');
  if (!config.slots) missing.push('a rarity');
  if (config.item && !config.type) missing.push('an item type');
  if (config.item && !config.dust) missing.push('a dust type');
  if (!state.data.byName.has(config.desired)) missing.push('at least one wanted enchantment');
  const overloaded = config.locks.length + 1 + config.goals.length > config.slots && state.data.byName.has(config.desired);
  return { missing, overloaded, ready: !missing.length && !overloaded };
}

function renderCalculateState(config) {
  const { missing, overloaded, ready } = whatIsMissing(config);
  const hint = $('calculateHint');
  /*
   * Only the one thing worth interrupting for. Listing what has not been
   * filled in yet is the interface reading its own form back at you, and
   * the form is right there; asking for more slots than the item has is a
   * dead end you cannot see from the slots themselves.
   */
  hint.hidden = !overloaded;
  hint.textContent = overloaded
    ? 'The locked and wanted enchantments together need more slots than the item has.'
    : '';
  hint.className = `note${overloaded ? ' warn' : ''}`;
  return ready;
}

/* ------------------------------------------------------------------ *
 * Enchantment picker                                                  *
 * ------------------------------------------------------------------ */

// Whoever had focus just before the picker opened, so closing it can hand
// focus back instead of dropping it to the document body. A selection
// (unlike Escape/backdrop/close) is usually followed by a synchronous
// rerender that throws the original node away, so alongside the node itself
// we keep a selector built from its id or data-* attributes — stable
// identity a rerender reconstructs — to find its replacement.
let pickerOpener = null;

function cssEscape(value) {
  return (window.CSS && CSS.escape) ? CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');
}

/*
 * The tab strip and the slot list are rebuilt whole on every change, and the
 * control that had the focus goes with the old markup: a keyboard was dropped
 * back to the top of the page after almost every action. What stands in the
 * same place afterwards gets the focus back.
 */
function focusMark() {
  const el = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement : null;
  return el ? { el, locator: pickerOpenerLocator(el) } : null;
}
function focusBack(saved) {
  if (saved && !isFocusable(saved.el)) restorePickerFocus(saved);
}

function pickerOpenerLocator(el) {
  if (el.id) return `#${cssEscape(el.id)}`;
  const dataAttrs = [...el.attributes].filter(attr => attr.name.startsWith('data-'));
  if (!dataAttrs.length) return null;
  return el.tagName.toLowerCase() + dataAttrs.map(attr => `[${attr.name}="${cssEscape(attr.value)}"]`).join('');
}

function isFocusable(el) {
  return !!el && document.contains(el) && typeof el.focus === 'function' && !el.disabled && el.offsetParent !== null;
}

function rememberPickerOpener() {
  const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  pickerOpener = el ? { el, locator: pickerOpenerLocator(el) } : null;
}

// Deferred to a microtask: closePicker() is always followed, in the same
// synchronous handler, by whatever the selection does next (refresh(),
// onFieldChange(), a borrowed picker's onPick callback) — those already run
// and settle the DOM before a microtask gets a turn, so this sees the
// rerendered tree rather than racing it.
function restorePickerFocus(saved) {
  if (!saved) return;
  if (isFocusable(saved.el)) { saved.el.focus(); return; }
  if (!saved.locator) return;
  const again = document.querySelector(saved.locator);
  if (isFocusable(again)) again.focus();
}

function pickerFocusable() {
  const root = $('pickerBackdrop').querySelector('.picker');
  if (!root) return [];
  return [...root.querySelectorAll('button, input, [tabindex]')]
    .filter(el => !el.disabled && el.tabIndex !== -1 && el.offsetParent !== null);
}

function trapPickerTab(event) {
  const focusable = pickerFocusable();
  if (!focusable.length) { event.preventDefault(); return; }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !focusable.includes(active)) { event.preventDefault(); last.focus(); }
  } else if (active === last || !focusable.includes(active)) {
    event.preventDefault(); first.focus();
  }
}

function openPicker(index, or) {
  rememberPickerOpener();
  const slot = state.slots[index - 1];
  const config = cfg();
  const candidates = candidatesFor(slot, config);
  const others = state.slots.filter(entry => entry.index !== index);
  const blocked = state.data.enchants
    .filter(mod => eligibleForItem(mod, config))
    .map(mod => ({ mod, conflict: conflictWith(mod, slot, others) }))
    .filter(entry => entry.conflict && entry.conflict.reason !== 'duplicate');

  const wrongBase = state.data.enchants
    .map(mod => ({ mod, missing: missingBase(mod, config) }))
    .filter(entry => entry.missing);

  // Cleared on every open: a filter left on from the last slot would look like
  // an item that can suddenly roll almost nothing.
  state.picker = { index, candidates, blocked, wrongBase, kinds: new Set(), stats: new Set(), or: Boolean(or) };
  renderPickerKinds();
  $('pickerTitle').textContent = or ? `Slot ${index} · any one of these` : `Slot ${index}`;
  $('pickerSub').textContent = or
    ? 'Tick every enchantment you would accept here'
    : `${candidates.length} available · ${blocked.length} removed by the other slots`
      + (wrongBase.length ? ` · ${wrongBase.length} need another base` : '');
  $('pickerSearch').value = '';
  $('pickerSearch').placeholder = 'Search by name, description or label…';
  $('pickerBackdrop').hidden = false;
  renderPickerList('');
  $('pickerSearch').focus();
  // The rows give the span of the four tiers once the values are in.
  if (!state.theory) {
    const mine = state.picker;
    ensureItemOptimizerTheory().then(theory => {
      if (theory && state.picker === mine && !$('pickerList').contains(document.activeElement)) renderPickerList($('pickerSearch').value);
    });
  }
}

/*
 * Two toggles over the list: Awoken and Unique.
 *
 * Those are the two kinds a player hunts on purpose — one is the item's own
 * enchantment, the other the rare one worth spending a card on — and both are
 * scattered through a list of a hundred stat bonuses. Neither is on to begin
 * with, so the picker still opens on everything the item can roll, and turning
 * both on shows either kind rather than nothing.
 */
/*
 * And one per stat: Attack shows what gives or costs Attack. The client labels
 * every one of them with the stat (ATTACK, DEXTERITY...), a tradeoff with both
 * of its stats. A family only counts for the stat all its members share - the
 * one it gains - since its own labels are copied from its first member.
 */
const PICKER_STATS = [
  ['LIFE', 'Life'], ['MANA', 'Mana'], ['ATTACK', 'Attack'], ['DEFENSE', 'Defense'],
  ['SPEED', 'Speed'], ['DEXTERITY', 'Dexterity'], ['VITALITY', 'Vitality'], ['WISDOM', 'Wisdom']
];
function hasStat(mod, stat) {
  if (!mod.members) return mod.tags.has(stat);
  return mod.members.every(name => {
    const member = state.data.byName.get(name);
    return Boolean(member && member.tags.has(stat));
  });
}

function renderPickerKinds() {
  const bar = $('pickerKinds');
  if (!bar.querySelector('[data-stat]')) {
    bar.insertAdjacentHTML('beforeend', '<span class="picker-kinds-gap" aria-hidden="true"></span>'
      + PICKER_STATS.map(([stat, word]) => `<button type="button" class="filter-chip stat-chip" data-stat="${stat}" aria-pressed="false"><span class="tint-${word.toLowerCase()}">${word}</span> <b></b></button>`).join(''));
  }
  const own = bar.querySelector('.item-filters');
  if (own) own.hidden = true;
  const stats = state.picker.stats || (state.picker.stats = new Set());
  for (const button of bar.querySelectorAll('[data-stat]')) {
    const stat = button.dataset.stat;
    const on = stats.has(stat);
    const total = state.picker.candidates.filter(mod => hasStat(mod, stat)).length;
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', String(on));
    button.hidden = total === 0;
    button.querySelector('b').textContent = String(total);
  }
  const counts = { AWAKENED: 0, UNIQUE: 0 };
  for (const mod of state.picker.candidates) {
    for (const kind of Object.keys(counts)) if (mod.tags.has(kind)) counts[kind]++;
  }
  for (const button of bar.querySelectorAll('[data-kind]')) {
    const kind = button.dataset.kind;
    const on = state.picker.kinds.has(kind);
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', String(on));
    button.hidden = counts[kind] === 0;
    button.innerHTML = `${kind === 'AWAKENED' ? 'Awakened' : 'Unique'} <b>${counts[kind]}</b>`;
  }
  // The separator only between two groups; the bar as long as one has a chip.
  const kinds = bar.querySelector('[data-kind]:not([hidden])'), statChips = bar.querySelector('[data-stat]:not([hidden])');
  bar.querySelector('.picker-kinds-gap').hidden = !(kinds && statChips);
  bar.hidden = !(kinds || statChips);
}

function togglePickerStat(stat) {
  if (!state.picker) return;
  const stats = state.picker.stats || (state.picker.stats = new Set());
  if (stats.has(stat)) stats.delete(stat);
  else stats.add(stat);
  renderPickerKinds();
  renderPickerList($('pickerSearch').value);
}

function togglePickerKind(kind) {
  if (!state.picker) return;
  if (state.picker.kinds.has(kind)) state.picker.kinds.delete(kind);
  else state.picker.kinds.add(kind);
  renderPickerKinds();
  renderPickerList($('pickerSearch').value);
}

function renderPickerList(query) {
  const term = RealmI18n.canonicalSearch(query);
  const kinds = state.picker.kinds;
  const stats = state.picker.stats || new Set();
  // Within Awoken/Unique, or within the stats, either one will do; a kind and
  // a stat together narrow: Unique and Attack is a unique Attack enchantment.
  const wanted = entry => (!kinds.size || [...kinds].some(kind => entry.tags.has(kind)))
    && (!stats.size || [...stats].some(stat => hasStat(entry, stat)));
  const matches = entry => wanted(entry) && (!term
    || entry.name.toLowerCase().includes(term)
    || entry.description.toLowerCase().includes(term)
    || [...entry.tags].some(tag => tag.toLowerCase().includes(term)));
  const or = state.picker.or;
  const accepted = or ? EnchantEngine.membersOf(state.data, state.slots[state.picker.index - 1].name || '').filter(Boolean) : [];
  // A row is ticked when everything it stands for is accepted: one
  // enchantment, or every member of a family.
  const chosen = mod => Boolean(or) && EnchantEngine.membersOf(state.data, mod.name).every(name => accepted.includes(name));
  const shown = state.picker.candidates.filter(matches);
  // What is already accepted comes first, so it can be seen and unticked.
  if (or) shown.sort((a, b) => Number(chosen(b)) - Number(chosen(a)));
  const hidden = state.picker.blocked.filter(entry => matches(entry.mod));
  const offBase = (state.picker.wrongBase || []).filter(entry => matches(entry.mod));

  // What it would bring to the build it was opened for, when whoever opened it can tell (openEnchantPicker's `gain`).
  const gain = mod => {
    const said = state.picker.gain && state.picker.gain(mod.name);
    return said ? `<span class="picker-gain is-${html(said.tone)}" title="${html(said.title || '')}">${html(said.says)}</span>` : '';
  };
  const row = mod => {
    const via = EnchantEngine.engravingsFor(state.data, mod)[0];
    return `
    <button type="button" class="picker-row${chosen(mod) ? ' is-chosen' : ''}" data-name="${html(mod.name)}"${or ? ` aria-pressed="${chosen(mod)}"` : ''}>
      ${or ? `<span class="picker-tick" aria-hidden="true">${chosen(mod) ? '✓' : ''}</span>` : ''}
      ${enchantIconHtml(mod, 'picker-icon')}
      <span class="picker-text">
        <b>${tintedName(mod.name)}</b>
        <small>${tintedName(state.picker.pick ? mod.description : describedOver(mod, ALL_TIERS))}</small>
        ${via ? `<small class="picker-via">Only through the ${html(via)}</small>` : ''}
        <span class="slot-labels">${labelChips(mod)}</span>
      </span>
      ${gain(mod)}<span class="picker-weight" title="Base roll weight before any artifact multiplier">${count(mod.weight)}</span>
    </button>`;
  };

  const reason = conflict => ({
    'after-lock': `blocked by the locked “${conflict.other.name}”`,
    'before-wanted': `“${conflict.other.name}” could not be rolled after it`,
    mutual: `no rolling order works with “${conflict.other.name}”`
  })[conflict.reason] || 'incompatible';

  const baseNames = missing => missing.map(key => BASE_LABEL[key] || key).join(' + ');

  const offBaseHtml = offBase.length ? `
    <div class="picker-section">Needs a different base</div>
    <p class="picker-hint">An enchantment of the Alien or Neo Alien family only goes on
      equipment of that same family. Pick your item by name and its family comes with it;
      if you set the slot by hand instead, tick the base under
      <b>Set the slot, dust and base by hand</b>.</p>
    ` + offBase.map(entry => `
      <div class="picker-row disabled" title="${html(baseNames(entry.missing))} base required">
        ${enchantIconHtml(entry.mod, 'picker-icon')}
        <span class="picker-text"><b>${tintedName(entry.mod.name)}</b><small>${html(baseNames(entry.missing))} base required</small></span>
      </div>`).join('') : '';

  $('pickerList').innerHTML = shown.length || hidden.length || offBase.length
    ? shown.map(row).join('') + (hidden.length
      ? `<div class="picker-section">Removed by the other slots</div>` + hidden.map(entry => `
        <div class="picker-row disabled" title="${html(reason(entry.conflict))}">
          ${enchantIconHtml(entry.mod, 'picker-icon')}
          <span class="picker-text"><b>${tintedName(entry.mod.name)}</b><small>${html(reason(entry.conflict))}</small></span>
        </div>`).join('')
      : '') + offBaseHtml
    : '<div class="picker-empty">Nothing matches that search.</div>';
  if (or) {
    $('pickerFooter').innerHTML = `<span>${accepted.length} accepted · ${accepted.length > 1 ? 'any one of them counts' : 'tick more to accept any of them'}</span>`
      + '<button type="button" class="secondary picker-done" data-picker-done>Done</button>';
  } else {
    $('pickerFooter').textContent = `${shown.length} selectable`;
  }
}

function closePicker() {
  $('pickerBackdrop').hidden = true;
  state.picker = null;
  const saved = pickerOpener;
  pickerOpener = null;
  queueMicrotask(() => restorePickerFocus(saved));
}

/*
 * The same dialogue, lent out.
 *
 * Theory crafting needs exactly this - a searchable list of enchantments with
 * their labels and their weights - and building a second one guaranteed the
 * two would look different within a month. It hands in what may be chosen,
 * what to say at the top, and what to do with the answer.
 */
window.openEnchantPicker = function (options) {
  if (!state.data) return false;
  rememberPickerOpener();
  state.picker = {
    index: 0,
    candidates: options.candidates || [],
    blocked: [],
    wrongBase: [],
    kinds: new Set(),
    stats: new Set(),
    pick: options.onPick,
    gain: options.gain
  };
  renderPickerKinds();
  $('pickerTitle').textContent = options.title || 'Choose an enchantment';
  $('pickerSub').textContent = options.sub || '';
  $('pickerSearch').value = '';
  $('pickerSearch').placeholder = 'Search by name, description or label…';
  $('pickerBackdrop').hidden = false;
  renderPickerList('');
  $('pickerSearch').focus();
  return true;
};

/* And the dataset it was built from, for anybody who needs the same rules. */
window.enchantRules = () => state.data;

/*
 * A thing handed over from the index to the bench: an item into the slot it
 * belongs in, a class as the class, an enemy as the thing being fought. The
 * bench decides what it can use; anything it cannot is ignored.
 */
window.benchWith = function (said) {
  if (!said) return false;
  location.hash = 'theory';
  routeFromHash();
  /*
   * The page reads its data on first opening, so the hand-over waits for it -
   * and for its script, which is only fetched the first time the page is
   * opened. It used to give up when the script was not there yet, so "Fight
   * it" from the Index or the atlas did nothing at all until Theory Crafting
   * had been opened once by hand.
   */
  const tryIt = (left) => {
    if (typeof TheoryCraft !== 'undefined' && typeof TheoryCraft.put === 'function'
      && TheoryCraft.put(said)) return;
    if (left > 0) setTimeout(() => tryIt(left - 1), 150);
  };
  tryIt(100);
  return true;
};

/*
 * An item handed over from the bench.
 *
 * Somebody who has just been told to put four enchantments on a weapon wants
 * to know what that will cost before they believe it, and that is this page's
 * only question - so the item and what is meant to go on it arrive here
 * rather than being typed in again. What cannot be resolved is dropped rather
 * than guessed: an enchantment this page does not know is one it cannot price.
 */
function handoverSetup(said) { return appData.handoverSetup(said); }
function handoverEnchantName(name) { return appData.handoverEnchantName(name); }

/*
 * One item handed over from the Index, in a tab of its own. It used to be
 * written into whichever tab was open, so pricing a helm threw away the
 * hourglass somebody had been working on. Only a tab with nothing in it yet
 * is used as it is.
 */
window.enchantThis = function (said) {
  if (!said || !said.item || !state.data) return false;
  finishTabSwap();
  const setup = handoverSetup(said).setup;
  const current = state.tabs.find(tab => tab.id === state.activeTab);
  // Enchantments chosen before the item are work too.
  const blank = !current || (!(current.setup && current.setup.item) && !$('awakenedItem').value && state.slots.every(slot => !slot.name));
  if (blank) {
    applySetup(setup);
    refresh();
  } else {
    saveSetup();               // bank the tab that was on screen
    const taken = new Set(state.tabs.map(tab => tab.id));
    let tab = newTab(setup);
    while (taken.has(tab.id)) tab = newTab(setup);
    state.tabs.push(tab);
    state.activeTab = tab.id;
    state.loadingTab = true;   // stop applySetup's edits from writing back
    applySetup(setup);
    state.loadingTab = false;
    clearResults();
    refresh();
    persistTabs();
    renderTabs();
  }
  location.hash = 'enchant';
  routeFromHash();
  return true;
};

/*
 * A whole build handed over from the bench: one new tab per item, each built
 * by the same hand-over as a single item and each holding only its own
 * enchantments. The tabs already open are left exactly as they were - this
 * adds, it never overwrites. An item this page cannot place is reported back
 * rather than given a tab it could do nothing with, and does not stop the
 * others.
 */
function tabsForBuild(list, group) {
  const tabs = [], skipped = [];
  const taken = new Set(state.tabs.map(tab => tab.id));
  for (const said of Array.isArray(list) ? list : []) {
    if (!said || !said.item) continue;
    const handed = handoverSetup(said);
    if (!handed.resolved) { skipped.push(said.item); continue; }
    let tab = newTab(handed.setup);
    while (taken.has(tab.id)) tab = newTab(handed.setup);
    taken.add(tab.id);
    /* The four came as one build and stay together as one: a group in the
       tab strip, under the build's own name, closed together or one by one. */
    if (group) tab.group = { id: group.id, label: group.label };
    tabs.push(tab);
  }
  return { tabs, skipped };
}

/* Whether this page can take an item at all - the one answer the bench asks
   before it offers to send anything, so the two never disagree. */
window.enchantCan = name => (state.data ? Boolean(name && resolveItem(name)) : null);

window.enchantBuild = function (list, options) {
  if (!state.data) return null;
  finishTabSwap();
  const label = String((options && options.label) || 'Build').slice(0, 60);
  let groupId;
  do groupId = 'g' + Math.random().toString(36).slice(2, 9);
  while (state.tabs.some(tab => tab.group && tab.group.id === groupId));
  const made = tabsForBuild(list, { id: groupId, label });
  if (!made.tabs.length) return { opened: [], skipped: made.skipped };
  saveSetup();                 // bank the tab that was on screen
  state.tabs.push(...made.tabs);
  state.activeTab = made.tabs[0].id;
  state.loadingTab = true;     // stop applySetup's edits from writing back
  applySetup(made.tabs[0].setup);
  state.loadingTab = false;
  clearResults();
  refresh();
  persistTabs();
  renderTabs();
  /* Said on this page, since this is the page that is now on the screen. */
  sayTabNote(made.skipped.length
    ? 'Not sent: the game does not let ' + made.skipped.join(', ') + ' be enchanted.'
    : '');
  location.hash = 'enchant';
  routeFromHash();
  return { opened: made.tabs.map(tab => tab.label), skipped: made.skipped };
};

function sayTabNote(text) {
  const note = $('tabNote');
  if (!note) return;
  note.textContent = text;
  note.hidden = !text;
}

/* ------------------------------------------------------------------ *
 * Item picker                                                         *
 * ------------------------------------------------------------------ */

// Sprite for an item row: its own artwork when we have it, otherwise the icon
// for its slot so the list still reads at a glance.
function itemArtHtml(resolved, name, side = 26) {
  const own = itemArt(name, resolved && resolved.awokenKey, side, 'picker-icon');
  if (own) return own;
  if (resolved && resolved.type) {
    const src = asset('GUI Files', 'Item Types', `${resolved.type.toLowerCase()}.png`);
    if (src) return `<img class="picker-icon as-type" src="${src}" alt="" loading="lazy" onerror="this.classList.add('missing')">`;
  }
  return '<span class="picker-icon empty">?</span>';
}

/*
 * Every item once, with what the client says it is. Made on the first ask and
 * kept: the picker and the wall read the same list. An "(SB)" copy hangs from
 * its original instead of doubling the list.
 */
let itemList = null;
function itemEntries() {
  if (itemList) return itemList;
  const names = knownItemNames(), known = new Set(names);
  itemList = names.map(name => ({ name, resolved: resolveItem(name), kind: appData.itemKind(name), copy: '' }));
  const byName = new Map(itemList.map(entry => [entry.name, entry]));
  for (const entry of itemList) {
    const original = / \(SB\)$/.test(entry.name) ? entry.name.slice(0, -5) : '';
    if (original && known.has(original)) { entry.copyOf = original; byName.get(original).copy = entry.name; }
  }
  return itemList;
}

/* The filters over the items: within a group either one will do, two groups narrow. */
const itemFilters = { type: new Set(), rank: new Set(), dust: new Set() };
const ITEM_RANKS = [['T', 'T', 'Tiered'], ['ST', 'ST', 'Set items'], ['UT', 'UT', 'Untiered']];
const ITEM_DUSTS = ['Green', 'Red', 'Purple'];

function itemFilterHtml() {
  const chip = (group, value, inside, title) => {
    const on = itemFilters[group].has(value);
    return `<button type="button" class="filter-chip${on ? ' on' : ''}" data-item-filter="${group}" data-value="${value}" aria-pressed="${on}"`
      + `${title ? ` title="${title}" aria-label="${title}"` : ''}>${inside}</button>`;
  };
  return Object.entries(TYPE_LABEL).map(([type, word]) =>
    chip('type', type, `<img class="chip-pic" src="${asset('GUI Files', 'Item Types', `${type.toLowerCase()}.png`)}" alt="">${word}`)).join('')
    + '<span class="picker-kinds-gap" aria-hidden="true"></span>'
    + ITEM_RANKS.map(([value, word, title]) => chip('rank', value, word, title)).join('')
    + '<span class="picker-kinds-gap" aria-hidden="true"></span>'
    + ITEM_DUSTS.map(dust => chip('dust', dust, `<img class="chip-pic" src="${asset('GUI Files', 'Dust Types', `${dust}.png`)}" alt="">`, `${dust} dust`)).join('');
}
function clearItemFilters() { for (const group of Object.values(itemFilters)) group.clear(); }
function toggleItemFilter(button) {
  const group = itemFilters[button.dataset.itemFilter], value = button.dataset.value;
  if (group.has(value)) group.delete(value); else group.add(value);
}

function matchingItems(query) {
  const term = RealmI18n.canonicalSearch(query);
  const { type, rank, dust } = itemFilters;
  // The copies answer only when they are asked for by name.
  const copies = /\bsb\b/.test(term);
  return itemEntries().filter(({ resolved, kind, copyOf }) => (!copyOf || copies)
    && (!type.size || type.has(resolved && resolved.type))
    && (!rank.size || rank.has(kind.tier >= 0 ? 'T' : kind.rank))
    && (!dust.size || dust.has(resolved && resolved.dust))
    && (!term || AppData.itemMatches(kind, term.replace(/[()]/g, ' '))));
}
/* The best tiers first, then the sets, then the untiered, each by name. */
const byRank = (a, b) => b.kind.tier - a.kind.tier || a.kind.rank.localeCompare(b.kind.rank) || a.name.localeCompare(b.name);
const rankMark = kind => (kind.rank ? `<i class="rank rank-${kind.tier >= 0 ? 't' : kind.rank.toLowerCase()}">${kind.rank}</i>` : '');

async function openItemPicker() {
  await ensureItemArt();
  rememberPickerOpener();
  state.picker = { kind: 'item' };
  // Cleared on every open, as in the enchantment picker.
  clearItemFilters();
  drawItemFilters();
  $('pickerTitle').textContent = 'Choose your item';
  $('pickerSub').textContent = '';
  $('pickerSearch').value = '';
  $('pickerSearch').placeholder = 'Name, family or kind: t12 staff, ut bow, alien…';
  $('pickerBackdrop').hidden = false;
  renderItemPickerList('');
  $('pickerSearch').focus();
}

/* The bar is the enchantment picker's too: its chips are put back when that one opens. */
function drawItemFilters() {
  const bar = $('pickerKinds');
  bar.hidden = false;
  bar.querySelectorAll('[data-stat], [data-kind], .picker-kinds-gap').forEach(one => { one.hidden = true; });
  let own = bar.querySelector('.item-filters');
  if (!own) {
    own = document.createElement('span');
    own.className = 'item-filters';
    bar.append(own);
  }
  own.hidden = false;
  own.innerHTML = itemFilterHtml();
}

const ITEM_ROWS = 400;
function renderItemPickerList(query) {
  const found = matchingItems(query);
  // Without a word typed, the list goes by name; a search or a filter puts the best tiers first.
  const shown = found.slice().sort(query.trim() || Object.values(itemFilters).some(group => group.size) ? byRank : (a, b) => a.name.localeCompare(b.name))
    .slice(0, ITEM_ROWS);
  $('pickerList').innerHTML = shown.length ? shown.map(({ name, resolved, kind, copy }) => {
    const says = [];
    if (resolved && resolved.special) says.push(BASE_LABEL[resolved.special] || resolved.special);
    if (resolved && resolved.awoken && resolved.awoken.length) says.push(`unlocks ${resolved.awoken[0]}`);
    if (resolved && !resolved.dust) says.push('dust unknown');
    return `<div class="item-line"><button type="button" class="picker-row item-row" data-item="${html(name)}">
      ${itemArtHtml(resolved, name)}
      <b>${html(name)}</b><small>${html(says.join(' · '))}</small>
      ${resolved && resolved.dust ? dustIcon(resolved.dust) : ''}${rankMark(kind) || '<i class="rank"></i>'}
    </button>${copy ? `<button type="button" class="item-copy" data-item="${html(copy)}" title="${html(copy)}">SB</button>` : ''}</div>`;
  }).join('') : '<div class="picker-empty">Nothing matches that search.</div>';
  $('pickerFooter').textContent = `${plural(count(found.length), 'item')}${found.length > ITEM_ROWS ? `, the first ${ITEM_ROWS} listed` : ''}`;
}

/*
 * The first thing on the page while no item is chosen: every item the
 * calculator knows, as its own sprite, family by family. What the character
 * of this tab wears stands first, and the artifacts stand at the side with
 * the stats each one favours.
 */
let wall = null;
function drawItemWall(show) {
  const layout = $('pageEnchant').querySelector('.layout');
  layout.classList.toggle('is-choosing', show);
  const returns = Boolean(wall && wall.hidden && show);
  if (wall && wall.hidden === show) {
    wall.hidden = !show;
    fillSetupGear();
  }
  if (!show) return;
  // Built only when it is looked at, and once the sprites are known, or known not to come.
  if (document.body.dataset.page !== 'enchant' || !(state.itemArt || state.itemArtFailed)) { state.calcStale = true; return; }
  const first = !wall;
  if (first) {
    wall = document.createElement('section');
    wall.id = 'itemWall';
    wall.className = 'card item-wall';
    wall.setAttribute('aria-label', 'Choose your item');
    wall.innerHTML = `<div class="wall-top">
        <h2>Choose your item</h2>
        <input id="wallSearch" type="search" autocomplete="off" spellcheck="false" aria-label="Search the items" placeholder="Name, family or kind: t12 staff, ut bow, alien…">
        <div id="wallFilters" class="wall-filters" role="group" aria-label="Which items to show"></div>
        <span id="wallCount" class="wall-count" role="status"></span>
      </div>
      <div class="wall-main"><div id="wallMine" class="wall-mine" hidden></div><div id="wallList" class="wall-list"></div></div>
      <aside id="wallShelf" class="wall-shelf" aria-label="Artifacts"></aside>
      <div id="wallTip" class="wall-tip" role="presentation" hidden></div>`;
    layout.prepend(wall);
    bindItemWall();
  }
  if (first || returns) {
    // Another setup starts from the whole wall, not from the last search.
    $('wallSearch').value = '';
    clearItemFilters();
    renderWallList();
  } else if (state.itemArt && wall.dataset.bare) renderWallList();   // the pictures, read since
  wall.dataset.bare = state.itemArt ? '' : '1';
  renderWallMine();
  renderWallShelf();
}

/* The largest whole number of screen pixels to a sprite pixel that fits: a wall of them shows any other. */
function crispSide(name, awokenKey, most) {
  const rect = itemArtRect(name, awokenKey);
  const long = rect ? Math.max(rect[2], rect[3]) : most;
  return Math.max(1, Math.floor(most / long)) * long;
}

const WALL_NAMED = 60;
function renderWallList() {
  $('wallFilters').innerHTML = `<span class="item-filters">${itemFilterHtml()}</span>`;
  const found = matchingItems($('wallSearch').value).sort(byRank);
  // Few enough to read, or no sprite to know them by: each one says its name.
  const named = found.length <= WALL_NAMED || !state.itemArt;
  const families = new Map(AppData.familyOrder.map(name => [name, []]));
  // The placeholders ("Tier 9 Weapon") are a row of their own, for whoever does not know the item's name.
  const any = new Map(Object.keys(TYPE_LABEL).map(type => [type, []]));
  for (const entry of found) {
    if (entry.resolved && entry.resolved.tiered) any.get(entry.resolved.type).push(entry);
    else (families.get(entry.kind.familyName) || families.get('Rings')).push(entry);
  }
  const cell = ({ name, resolved, kind }) =>
    `<button type="button" class="wall-item" tabindex="-1" data-item="${html(name)}" aria-label="${html(`${name}${kind.rank ? `, ${kind.rank}` : ''}`)}">`
    + `${itemArtHtml(resolved, name, crispSide(name, resolved && resolved.awokenKey, 32))}${named ? `<b>${html(name)}</b>${rankMark(kind)}` : ''}</button>`;
  const row = (title, entries, inside) => (entries.length
    ? `<section class="wall-family"><h3>${title}<small>${entries.length}</small></h3><div class="wall-items${named ? ' is-named' : ''}">${inside}</div></section>` : '');
  $('wallList').innerHTML = [...families].map(([title, entries]) => row(title, entries, entries.map(cell).join(''))).join('')
    + [...any].map(([type, entries]) => row(`Any ${TYPE_LABEL[type].toLowerCase()}`, entries, entries.map(({ name, kind }) =>
      `<button type="button" class="wall-item is-tier" tabindex="-1" data-item="${html(name)}" aria-label="${html(name)}">${kind.rank}</button>`).join(''))).join('')
    || '<p class="picker-empty">Nothing matches that search.</p>';
  $('wallCount').textContent = plural(count(found.length), 'item');
  const first = $('wallList').querySelector('.wall-item');
  if (first) first.tabIndex = 0;
}

/* The four items the character of this tab wears, larger, beside its own sprite. */
function renderWallMine() {
  const box = $('wallMine');
  const one = typeof Roster !== 'undefined' ? Roster.store().linkedTo('enchant', state.activeTab) : null;
  const worn = one ? Roster.HANDS.map(hand => one.gear && one.gear[hand]).filter(name => name && resolveItem(name)) : [];
  box.hidden = !worn.length;
  box.innerHTML = worn.length ? `<span class="wall-who">${one.art.hero ? Roster.lookHtml(one, 40) : ''}<b>${html(one.name)}</b></span>${worn.map(name =>
    `<button type="button" class="wall-item is-worn" data-item="${html(name)}">${itemArt(name, null, crispSide(name, null, 40), 'wall-worn-pic')}<b>${html(name)}</b>${rankMark(appData.itemKind(name))}</button>`).join('')}` : '';
}

/*
 * An artifact in two words: the stats it makes likelier and by how much, or,
 * when it favours no stat, what it favours instead.
 */
const FAVOUR_WORDS = { LIFE: 'HP', MANA: 'MP', ATTACK: 'ATT', DEFENSE: 'DEF', SPEED: 'SPD', DEXTERITY: 'DEX', VITALITY: 'VIT', WISDOM: 'WIS' };
function artifactFavours(artifact) {
  const lifted = artifact.rules.filter(rule => rule.multiplier > 1).map(rule => ({ rule, keys: [...rule.keys] }));
  const stats = lifted.find(({ keys }) => keys.some(key => FAVOUR_WORDS[key]));
  if (stats) {
    return stats.keys.filter(key => FAVOUR_WORDS[key]).map(key => `<span class="tint-${key.toLowerCase()}">${FAVOUR_WORDS[key]}</span>`).join(' ')
      + ` <small>×${RealmI18n.number(stats.rule.multiplier)}</small>`;
  }
  // An engraving is its one enchantment; the others name the kind they favour.
  const best = lifted.find(({ rule }) => rule.multiplier >= 1e6) || lifted[0];
  if (!best) return '';
  const said = best.keys.slice(0, 2).map(key => html(/^[A-Z_\d]+$/.test(key) ? labelWord(key) : key)).join(', ');
  return best.rule.multiplier >= 1e6 ? said : `${said} <small>×${RealmI18n.number(best.rule.multiplier)}</small>`;
}
function renderWallShelf() {
  const missing = blacklistedArtifacts();
  const kinds = Object.keys(KIND_LABEL);
  $('wallShelf').innerHTML = `<h3>Artifacts</h3><p>Press the ones you don't have</p>${kinds.map(kind => {
    const all = state.data.artifacts.filter(one => artifactKind(one) === kind).sort((a, b) => a.name.localeCompare(b.name));
    const on = state.filters[kind];
    return `<button type="button" class="filter-chip${on ? ' on' : ''}" data-shelf-kind="${kind}" aria-pressed="${on}">${KIND_LABEL[kind]} <b>${all.length}</b></button>${on
      ? `<div class="shelf-items">${all.map(one => `<button type="button" class="shelf-item" data-shelf="${html(one.name)}" aria-label="${html(one.name)}, ${artifactFavours(one).replace(/<[^>]+>/g, '')}" aria-pressed="${!missing.has(one.name)}"
          title="${html(missing.has(one.name) ? `${one.name}: you don't have it` : one.name)}">${artifactIconHtml(one.name, 'artifact-icon')}<span>${artifactFavours(one)}</span></button>`).join('')}</div>` : ''}`;
  }).join('')}`;
}

function bindItemWall() {
  const tip = $('wallTip');
  const say = target => {
    const cell = target && target.closest ? target.closest('.wall-item[data-item]') : null;
    tip.hidden = !cell || Boolean(cell.querySelector('b'));
    if (tip.hidden) return;
    const name = cell.dataset.item, resolved = resolveItem(name), { rank } = appData.itemKind(name);
    tip.innerHTML = `<b>${html(name)}</b>${rank ? `<i class="rank rank-${/^T/.test(rank) ? 't' : rank.toLowerCase()}">${rank}</i>` : ''}${resolved && resolved.dust ? dustIcon(resolved.dust) : ''}`
      + (resolved && resolved.awoken.length ? `<small>unlocks ${html(resolved.awoken[0])}</small>` : '');
    const box = cell.getBoundingClientRect(), own = wall.getBoundingClientRect();
    const left = Math.min(Math.max(box.left + box.width / 2 - tip.offsetWidth / 2, own.left + 8), own.right - tip.offsetWidth - 8);
    const above = box.top - tip.offsetHeight - 6;
    tip.style.left = `${left - own.left}px`;
    tip.style.top = `${(above > own.top ? above : box.bottom + 6) - own.top}px`;
  };
  wall.addEventListener('pointerover', event => { if (event.pointerType !== 'touch') say(event.target); });
  wall.addEventListener('pointerleave', () => say(null));
  wall.addEventListener('focusin', event => say(event.target));
  wall.addEventListener('focusout', () => say(null));
  wall.querySelector('.wall-main').addEventListener('scroll', () => say(null), { passive: true });
  $('wallSearch').addEventListener('input', renderWallList);
  wall.addEventListener('click', event => {
    const filter = event.target.closest('[data-item-filter]');
    if (filter) {
      toggleItemFilter(filter);
      renderWallList();
      $('wallFilters').querySelector(`[data-item-filter="${filter.dataset.itemFilter}"][data-value="${filter.dataset.value}"]`).focus();
      return;
    }
    const kind = event.target.closest('[data-shelf-kind]'), shelf = event.target.closest('[data-shelf]');
    if (kind || shelf) {
      if (kind) toggleKind(kind.dataset.shelfKind);
      else markArtifact(shelf.dataset.shelf, !blacklistedArtifacts().has(shelf.dataset.shelf));
      renderWallShelf();
      const again = kind ? `[data-shelf-kind="${kind.dataset.shelfKind}"]` : `[data-shelf="${CSS.escape(shelf.dataset.shelf)}"]`;
      $('wallShelf').querySelector(again).focus();
      return;
    }
    const item = event.target.closest('[data-item]');
    if (item) chooseItem(item.dataset.item);
  });
  // The wall is one stop of the Tab key; the arrows walk it, Enter from the search takes the first.
  wall.addEventListener('keydown', event => {
    const search = event.target === $('wallSearch'), from = event.target.closest('#wallList .wall-item');
    if (!search && !from) return;
    const items = [...$('wallList').querySelectorAll('.wall-item')];
    let to = null;
    if (search) {
      if (event.key === 'Enter' && items[0]) { event.preventDefault(); chooseItem(items[0].dataset.item); return; }
      if (event.key === 'ArrowDown') to = items[0];
    } else {
      const at = items.indexOf(from), box = from.getBoundingClientRect();
      if (event.key === 'ArrowRight') to = items[at + 1];
      if (event.key === 'ArrowLeft') to = items[at - 1];
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const down = event.key === 'ArrowDown';
        let line = null;
        for (let index = at + (down ? 1 : -1); items[index]; index += down ? 1 : -1) {
          const other = items[index].getBoundingClientRect();
          if (Math.abs(other.top - box.top) < 4) continue;
          if (line !== null && Math.abs(other.top - line) > 4) break;
          line = other.top;
          if (!to || Math.abs(other.left - box.left) < Math.abs(to.getBoundingClientRect().left - box.left)) to = items[index];
        }
        if (!to && !down) to = $('wallSearch');
      }
      if (!/^Arrow/.test(event.key)) return;
    }
    if (!to) return;
    event.preventDefault();
    if (from) from.tabIndex = -1;
    if (to !== $('wallSearch')) to.tabIndex = 0;
    to.focus();
    to.scrollIntoView({ block: 'nearest' });
  });
}

/* ------------------------------------------------------------------ *
 * Results                                                             *
 * ------------------------------------------------------------------ */

function dustIcon(type) {
  if (!type || type === 'na') return '';
  return `<img class="dust-icon" src="${asset('GUI Files', 'Dust Types', `${type}.png`)}" alt="${type} dust">`;
}

/*
 * Artifacts fall into three kinds, plus the baseline.
 *   none     "No Artifact" — always listed, everything else is judged against it
 *   premium  bought with real money: "Premium" in the name
 *   tarot    the ordinary tarot cards, found in game
 *   special  the rest: technologies, cores, cogs, ingots
 */
// How many enchantments the user is hunting: one is a question about which
// artifact, several is a question about what order.
function goalCount(config) {
  return [config.desired, ...config.goals].filter(Boolean).length;
}

/*
 * Which family an artifact belongs to, for the filter above the table.
 *
 * The engraving group comes from the client's own item labels rather than from
 * the name: it marks twenty of the fifty-one, nearly all of them seasonal, and
 * they behave differently enough to be worth separating — most cost no dust at
 * all and every one of them is consumed on every reroll rather than half the
 * time.
 */
function artifactKind(artifact) {
  const name = typeof artifact === 'string' ? artifact : artifact.name;
  const labels = typeof artifact === 'string' ? null : artifact.labels;
  if (name === 'No Artifact') return 'none';
  if (/premium/i.test(name)) return 'premium';
  if (/tarot/i.test(name)) return 'tarot';
  if (labels && labels.has('ENGRAVING')) return 'engraving';
  if (/engraving/i.test(name)) return 'engraving';
  return 'special';
}

const KIND_LABEL = { tarot: 'Tarot', special: 'Special', engraving: 'Engraving', premium: 'Premium' };

/*
 * Artwork exists for the 25 artifacts the original Qt assets covered; the
 * client defines 51. One of the 26 is only a rename — the client calls it
 * Premium Silver Card where the assets are filed under the older name — and
 * the rest simply have no picture here. They are ranked and priced like any
 * other; the icon slot is left empty.
 */
const ARTIFACT_ART_ALIAS = { 'Premium Silver Card': 'Premium Silver Tarot Card' };
const artifactIcon = name =>
  asset('GUI Files', 'Artifact Icons', `${ARTIFACT_ART_ALIAS[name] || name}.png`);

/*
 * An artifact the folder has no drawing for yet - Weird Fungus came with the
 * 1 December update and the wiki page the scrape reads had no picture of it -
 * is still a client item, so the Index sheet has its sprite: that is drawn in
 * the same box rather than leaving a hole beside the name.
 */
function artifactIconHtml(name, className) {
  return `<img${className ? ` class="${className}"` : ''} src="${artifactIcon(name)}" alt="" loading="lazy"`
    + ` data-artifact="${html(name)}" onerror="artifactArtFallback(this)">`;
}
window.artifactArtFallback = function (img) {
  const name = img.dataset.artifact;
  const side = Math.round(img.getBoundingClientRect().width) || 26;
  img.removeAttribute('onerror');
  img.style.visibility = 'hidden';
  ensureItemArt().then(() => {
    const rect = itemArtRect(name);
    if (rect && img.isConnected) img.outerHTML = sheetArt(rect, side, `${img.className} artifact-sheet`.trim());
  });
};

/*
 * Which rows the table lists.
 *
 * Ten is enough: past that the chances are an order of magnitude apart and the
 * rows are scenery. On top of the ten come the ones you need to see whether or
 * not you asked for them — the baseline, the genuinely cheapest artifact, and
 * a Premium good enough to reach the top three. Any of those coming from a
 * group you have not selected is greyed rather than dropped, and clicking it
 * selects that group.
 */
const TABLE_ROWS = 10;

function isAllowedRow(row) {
  const kind = artifactKind(row.artifact);
  return kind === 'none' || (state.filters[kind] && !blacklistedArtifacts().has(row.artifact.name));
}

function tableRows(every) {
  // An artifact marked unavailable is not a row to compare with: it is listed
  // beside the filters, where it can be taken back.
  const all = every.filter(row => !blacklistedArtifacts().has(row.artifact.name));
  const allowed = all.filter(isAllowedRow);
  const keep = new Set(allowed.slice(0, TABLE_ROWS));

  const baseline = all.find(row => artifactKind(row.artifact) === 'none');
  if (baseline) keep.add(baseline);

  const viable = all.filter(row => row.odds > 0);
  const cheapest = viable.length ? viable.reduce((a, b) => b.dust < a.dust ? b : a) : null;
  if (cheapest) keep.add(cheapest);

  for (const row of all.slice(0, 3)) {
    if (artifactKind(row.artifact) === 'premium') keep.add(row);
  }

  // all is already sorted by chance, so filtering it keeps the order.
  const rows = all.filter(row => keep.has(row));
  const off = new Set(rows.filter(row => !isAllowedRow(row)));

  // When the cheapest is out of reach, the cheapest one you can actually use
  // still deserves to be pointed at.
  const affordable = viable.filter(isAllowedRow);
  const cheapestMine = cheapest && off.has(cheapest) && affordable.length
    ? affordable.reduce((a, b) => b.dust < a.dust ? b : a)
    : null;

  return { rows, off, cheapest, cheapestMine };
}

/*
 * The artifacts you are willing to use. "No Artifact" is always among them:
 * it is the baseline, and a plan that may not decline an artifact is not a
 * plan. With several wanted enchantments this is a constraint on the search,
 * not a filter over an answer already computed.
 */
/*
 * Turning a group on or off. With one goal the table is already computed and
 * only its rows change; with several, the plan has to be searched again over
 * the new set, so the whole calculation runs.
 */
function applyFilterChange() {
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(state.filters)); } catch (error) { /* private mode */ }
  const config = cfg();
  const auditOpen = !$('auditCard').hidden;
  if (goalCount(config) > 1) runCalculation();
  else if (state.lastResults) { renderResults(state.lastResults, config); renderSummary(state.lastResults, config); }
  // An open explanation follows the selection rather than going stale.
  if (auditOpen && goalCount(config) === 1) showAudit(null);
}

function toggleKind(kind) {
  state.filters[kind] = !state.filters[kind];
  applyFilterChange();
}

function enableKind(kind) {
  if (state.filters[kind]) return;
  state.filters[kind] = true;
  applyFilterChange();
}

function blacklistedArtifacts() {
  if (!state.artifactBlacklist) state.artifactBlacklist = new Set();
  return state.artifactBlacklist;
}

function markArtifact(name, missing) {
  if (missing) blacklistedArtifacts().add(name); else blacklistedArtifacts().delete(name);
  saveMissingArtifacts();
  applyFilterChange();
}

function allowedArtifacts() {
  const blocked = blacklistedArtifacts();
  return state.data.artifacts.filter(artifact => {
    const kind = artifactKind(artifact);
    return kind === 'none' || (state.filters[kind] && !blocked.has(artifact.name));
  });
}

function artifactFilterHtml() {
  // Keyed off KIND_LABEL so a new family cannot be counted as NaN.
  const counts = {};
  for (const kind of Object.keys(KIND_LABEL)) counts[kind] = 0;
  for (const artifact of state.data.artifacts) {
    const kind = artifactKind(artifact);
    if (kind !== 'none') counts[kind]++;
  }
  const blocked = [...blacklistedArtifacts()].sort((a, b) => a.localeCompare(b));

  return `<div class="filter-chips" role="group" aria-label="Which artifacts you are willing to use">
    <span class="filter-caption">Artifacts</span>
    ${Object.keys(KIND_LABEL).map(kind => `
      <button type="button" class="filter-chip${state.filters[kind] ? ' on' : ''}" data-kind="${kind}"
        aria-pressed="${state.filters[kind]}">${KIND_LABEL[kind]} <b>${counts[kind]}</b></button>`).join('')}
    ${blocked.length ? `
      <span class="filter-caption">You don't have</span>
      ${blocked.map(name => `
        <button type="button" class="filter-chip artifact-missing" data-artifact-restore="${html(name)}"
          title="${html(`I have ${name}: use it again`)}">${artifactIconHtml(name, 'chip-art')}${html(name)}</button>`).join('')}
    ` : ''}
  </div>`;
}

function renderResults(allRows, config) {
  const body = $('results').tBodies[0];
  if (!allRows.length) { body.innerHTML = '<tr><td colspan="6" class="empty">No artifact can roll this target.</td></tr>'; return; }

  const { rows, off, cheapest, cheapestMine } = tableRows(allRows);
  if (!rows.length) { body.innerHTML = '<tr><td colspan="6" class="empty">Every artifact that can roll this is marked unavailable.</td></tr>'; return; }

  body.replaceChildren(...rows.map(row => {
    const kind = artifactKind(row.artifact);
    const isOff = off.has(row);
    const tr = document.createElement('tr');
    tr.className = [!row.odds ? 'dead' : '', row === cheapest && !isOff ? 'best-cost' : '', isOff ? 'off-group' : ''].filter(Boolean).join(' ');
    if (isOff) {
      tr.dataset.kind = kind;
      tr.title = `${KIND_LABEL[kind]} artifacts are not in your selection — click to add them.`;
    }

    const approx = row.exact === false ? '≈ ' : '';
    const badge = row === cheapest ? '<em class="tag">cheapest</em>'
      : row === cheapestMine ? '<em class="tag">cheapest of yours</em>' : '';
    const groupTag = isOff ? `<button type="button" class="tag locked-group">+ ${html(KIND_LABEL[kind])}</button>` : '';
    const lack = kind === 'none' || isOff ? ''
      : `<button type="button" class="plan-dismiss" data-blacklist-artifact="${html(row.artifact.name)}" title="I don't have this" aria-label="I don't have ${html(row.artifact.name)}"><span>I don't have this</span></button>`;

    tr.innerHTML = `
      <td><div class="artifact-cell">${artifactIconHtml(row.artifact.name, 'artifact-icon')}<span>${html(row.artifact.name)}</span>${badge}${groupTag}${lack}</div></td>
      <td class="num" title="${row.exact === false ? `Sampled estimate over ${count(row.samples)} runs — the exact tree exceeded its budget.` : 'Exact weighted-tree calculation.'}">${approx}${percent(row.odds)}</td>
      <td class="num">${row.odds ? count(row.rerolls) : '∞'}</td>
      <td class="num strong">${row.odds ? `${dustIcon(config.dust)}${count(row.dust)}<small class="row-rerolls">${plural(count(row.rerolls), 'reroll')}</small>` : '∞'}</td>
      <td class="num muted">${row.artifactDust ? `${dustIcon(row.artifactDustType)}${count(row.artifactDust)}` : '—'}</td>
      <td class="num">${row.odds ? count(row.artifactsUsed) : '∞'}</td>`;
    return tr;
  }));
}

/*
 * What a goal weighs in one draw. A family weighs what its members weigh
 * together: the family itself is never in the pool, so asking for its own id
 * would say nought per cent for a goal that is in fact the easiest of its kind.
 */
function goalWeightIn(pool, name) {
  let total = 0;
  for (const member of EnchantEngine.membersOf(state.data, name)) {
    const mod = state.data.byName.get(member);
    if (mod) total += pool.weights.get(mod.id) || 0;
  }
  return total;
}

function renderSummary(rows, config) {
  const panel = $('summary');
  const goals = [config.desired, ...config.goals].filter(Boolean);
  const multi = goals.length > 1;
  const viable = rows.filter(row => row.odds > 0);

  // It is part of whichever answer is showing, not a card of its own above
  // it: straight under that card's heading, the plan's or the table's.
  const host = $(multi ? 'planCard' : 'artifactCard');
  const heading = host.querySelector(':scope > header');
  if (heading.nextElementSibling !== panel) heading.after(panel);

  if (!viable.length && !multi) {
    panel.hidden = false;
    panel.innerHTML = `<div class="summary-title bad">“${html(config.desired)}” cannot be rolled with this configuration.</div><p class="note">Check the locked slots: one of their Labels is probably in the target's Incompatible Labels.</p>`;
    return;
  }

  const rolls = EnchantEngine.rollsRemaining(config);
  // value + what it means, on one line each. Five tiles of nineteen-point type
  // cost two hundred pixels, and with four slots that was enough to push the
  // build plan off the screen — which is the one thing the layout is for.
  const figure = (value, label, hint) =>
    `<span class="figure"${hint ? ` title="${html(hint)}"` : ''}><b>${value}</b><small>${label}</small></span>`;

  // With several targets the plan below carries every figure, step by step.
  let figures = '';
  if (!multi) {
    // Named from the artifacts that may be used: the others are not an answer.
    const usable = viable.filter(isAllowedRow);
    const from = usable.length ? usable : viable;
    const bestOdds = from.reduce((best, row) => row.odds > best.odds ? row : best);
    const bestDust = from.reduce((best, row) => row.dust < best.dust ? row : best);
    const pool = EnchantEngine.weightedPool(state.data, config, bestDust.artifact);
    const perSlot = pool.total ? goalWeightIn(pool, config.desired) / pool.total * 100 : 0;
    figures = [
      figure(percent(bestOdds.odds), `best per reroll · ${html(bestOdds.artifact.name)}`),
      figure(`${dustIcon(config.dust)}${count(bestDust.dust)}`, `cheapest · ${html(bestDust.artifact.name)}`),
      figure(percent(perSlot), 'on a single slot'),
      figure(rolls, `random slot${rolls === 1 ? '' : 's'} per reroll`, `${config.slots} total, ${config.locks.length} locked`),
      figure(`×${Math.pow(2, config.locks.length)}`, 'dust per reroll', 'Doubles with every lock')
    ].join('');
  }

  const title = multi
    ? `Targets: <b>${goals.map((name, index) => wantedName(name, config.goalTiers[index])).join(' + ')}</b>`
    : `Target: ${enchantIconHtml(state.data.byName.get(config.desired), 'inline-icon')} <b>${wantedName(config.desired, config.tiers)}</b>`;

  panel.innerHTML = `
    <div class="summary-head">
      <div class="summary-title">${title}</div>
      ${multi ? '' : `<button id="showAudit" type="button" class="secondary">${$('auditCard').hidden ? 'Explain these odds' : 'Hide the explanation'}</button>`}
    </div>
    <div class="summary-line">
      ${artifactFilterHtml()}
      ${figures ? `<div class="summary-figures">${figures}</div>` : ''}
    </div>`;
  panel.hidden = false;
}

/* ------------------------------------------------------------------ *
 * Audit                                                               *
 * ------------------------------------------------------------------ */

// The button opens and closes it; the × in its header does the same.
function toggleAudit() {
  if ($('auditCard').hidden) showAudit(null);
  else hideAudit();
}

function hideAudit() {
  $('auditCard').hidden = true;
  state.auditStep = null;
  const button = $('showAudit');
  if (button) button.textContent = 'Explain these odds';
  for (const why of document.querySelectorAll('#buildPlan [data-why]')) why.setAttribute('aria-expanded', 'false');
}

/* A mean number of rerolls: "4.43" while the decimals carry the sum, "1,204" past that. */
const meanRerolls = value => (value < 100 ? RealmI18n.number(value, { maximumFractionDigits: 2 }) : count(value));

/*
 * The odds worked through by hand: those of the one target, with the cheapest
 * artifact you may use, or those of one step of the plan, with that step's
 * artifact, what is locked by then and what it hunts.
 */
function showAudit(stepIndex) {
  const step = Number.isInteger(stepIndex) && state.lastPlan ? state.lastPlan.path[stepIndex] : null;
  const base = cfg();
  const config = step ? Object.assign({}, base, { locks: [...base.locks, ...step.locked] }) : base;
  const rows = state.lastResults || [];
  // The explanation must describe an artifact you would actually use, so it
  // follows the same selection the table and the plan follow.
  const viable = rows.filter(row => row.odds > 0 && isAllowedRow(row));
  const artifact = step ? step.artifact
    : viable.length ? viable.reduce((best, row) => row.dust < best.dust ? row : best).artifact : state.data.byArtifact.get('No Artifact');
  const target = state.data.byName.get(config.desired);
  // What the step hunts: what it would lock if it came up alone.
  const hunted = step ? (step.hunt.length ? step.hunt : step.likelyGain) : [config.desired];
  const card = $('auditCard');
  card.hidden = false;
  $('auditFor').textContent = `${step ? `step ${stepIndex + 1}, ` : 'worked through '}with ${artifact.name}`;
  state.auditStep = step ? stepIndex : null;
  const button = $('showAudit');
  if (button) button.textContent = 'Hide the explanation';
  for (const why of document.querySelectorAll('#buildPlan [data-why]')) why.setAttribute('aria-expanded', String(Boolean(step) && Number(why.dataset.why) === stepIndex));

  const pool = EnchantEngine.weightedPool(state.data, config, artifact);
  const targetWeight = hunted.reduce((sum, name) => sum + goalWeightIn(pool, name), 0);
  if (!targetWeight) {
    $('auditResult').innerHTML = '<p class="note warn">The target is not in the eligible pool for this configuration, so its chance is exactly 0.</p>';
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  const rolls = EnchantEngine.rollsRemaining(config);
  /*
   * The same figure the table shows (EnchantEngine.evaluate): a choice of
   * several takes the accepted tiers inside the walk, a single enchantment
   * afterwards as the share of its tiers you would settle for. Leaving that
   * out, the explanation promised odds several times the table's.
   */
  const exact = step
    ? EnchantEngine.oddsAny(state.data, config, artifact, hunted)
    : target && target.choice
    ? EnchantEngine.oddsAny(state.data, config, artifact, [config.desired], { acceptedTiers: config.tiers })
    : EnchantEngine.oddsAny(state.data, config, artifact, [config.desired]);
  const tierShare = !step && target && !target.choice ? EnchantEngine.tierMultiplier(target, artifact, config.tiers) : 1;
  // A step stands on the plan's own figure: every outcome it would lock.
  const wantedOdds = step ? step.progressChance : exact.odds * tierShare;
  const perSlot = targetWeight / pool.total * 100;
  const naive = 100 * (1 - Math.pow(1 - perSlot / 100, rolls));
  const cost = EnchantEngine.costFor(config, wantedOdds, artifact, config.dust);

  // What the locks removed, so the pool size is verifiable by hand.
  const unlocked = Object.assign({}, config, { locks: [] });
  const openPool = EnchantEngine.eligiblePool(state.data, unlocked, artifact);
  const present = new Set(pool.mods.map(mod => mod.id));
  const removed = openPool.filter(mod => !present.has(mod.id));
  const labels = [...EnchantEngine.lockedLabels(state.data, config)].filter(label => state.data.blockingLabels.has(label)).sort();

  // Biggest single contributors, so the weighted pool is legible.
  const heaviest = pool.mods.slice().sort((a, b) => pool.weights.get(b.id) - pool.weights.get(a.id)).slice(0, 8);

  $('auditResult').innerHTML = `
    <p class="note">Scenario: <b>${hunted.map(tintedName).join(' or ')}</b> on a ${config.slots}-slot ${html(config.type.toLowerCase())} with <b>${html(artifact.name)}</b>${config.item ? ` (${html(config.item)})` : ''}.</p>

    <ol class="audit-steps">
      <li>
        <h3>Build the Eligible Pool</h3>
        <p>Start from the ${openPool.length} enchantments this ${html(config.type.toLowerCase())} can roll${config.item ? ' with the selected item' : ''}, then remove what the ${plural(config.locks.length, 'lock')} forbid.</p>
        <dl>
          <dt>Labels carried by the locks</dt><dd>${labels.length ? `<span class="chips">${labels.map(label => `<i class="chip one">${html(labelWord(label))}</i>`).join('')}</span>` : '<span class="muted">none</span>'}</dd>
          <dt>Removed by those Labels or already locked</dt><dd>${removed.length}</dd>
          <dt>Remaining candidates</dt><dd><b>${pool.mods.length}</b></dd>
        </dl>
        ${removed.length ? `<details><summary>${removed.length} removed candidates</summary><p class="removed-list">${removed.map(mod => html(mod.name)).join(' · ')}</p></details>` : ''}
      </li>

      <li>
        <h3>Weight the Pool for ${html(artifact.name)}</h3>
        <p>Each candidate keeps its base weight unless the artifact multiplies it. An artifact states several rules and every one that matches applies in turn, so two matching rules compound rather than compete. The result is truncated to an integer, as the game does.</p>
        <dl>
          <dt>Total weight of the pool</dt><dd><b>${count(pool.total)}</b></dd>
          ${hunted.map(name => {
            const own = goalWeightIn(pool, name), mod = state.data.byName.get(name), from = mod ? mod.weight : own;
            return `<dt>${tintedName(name)}</dt><dd><b>${count(own)}</b>${own !== from ? ` <span class="muted">(base ${count(from)} × ${RealmI18n.number(own / from, { maximumFractionDigits: 2 })})</span>` : ''}</dd>`;
          }).join('')}
        </dl>
        <details><summary>Heaviest candidates in the pool</summary><table class="mini"><tbody>${heaviest.map(mod => `<tr><td>${html(mod.name)}</td><td class="num">${count(pool.weights.get(mod.id))}</td><td class="num muted">${RealmI18n.number(pool.weights.get(mod.id) / pool.total * 100, { maximumFractionDigits: 2 })}%</td></tr>`).join('')}</tbody></table></details>
      </li>

      <li>
        <h3>One Slot</h3>
        <p class="formula">${count(targetWeight)} ÷ ${count(pool.total)} = <b>${percent(perSlot)}</b></p>
      </li>

      <li>
        <h3>${plural(rolls, 'Slot')} in One Reroll</h3>
        <p>The slots are not independent: whatever the first slot rolls adds its Labels, which removes every remaining candidate that refuses them, and the mod itself leaves the pool. The engine enumerates every weighted path.</p>
        <dl>
          <dt>Exact chance over ${plural(rolls, 'slot')}</dt><dd><b>${percent(exact.odds)}</b>${exact.exact === false ? ' <span class="muted">(sampled)</span>' : ''}</dd>
          <dt>Naive 1 − (1 − p)<sup>${rolls}</sup></dt><dd class="muted">${percent(naive)} — ${naive > exact.odds ? 'too optimistic' : 'too pessimistic'}, because the pool shrinks between slots</dd>
          <dt>Tree size</dt><dd class="muted">${count(exact.nodes)} states enumerated</dd>
          ${step && percent(wantedOdds) !== percent(exact.odds) ? `<dt>Worth locking at this step</dt><dd><b>${percent(wantedOdds)}</b> <span class="muted">in a tier you accept</span></dd>` : ''}
          ${tierShare !== 1 ? `<dt>In a tier you accept</dt><dd>× ${RealmI18n.number(tierShare, { maximumSignificantDigits: 4 })} = <b>${percent(wantedOdds)}</b></dd>` : ''}
        </dl>
      </li>

      <li>
        <h3>Turn It Into Dust</h3>
        <p class="formula">
          one reroll = ${count((config.costs && config.costs[config.slots - 1]) || EnchantEngine.BASE_COSTS[config.slots])} base × 2<sup>${config.locks.length}</sup> = <b>${count(cost.perReroll)}</b> ${html(config.dust)}<br>
          mean rerolls = 100 ÷ ${RealmI18n.number(wantedOdds, { maximumSignificantDigits: 4 })} = <b>${meanRerolls(cost.rerolls)}</b><br>
          expected total = ${count(cost.perReroll)} × ${meanRerolls(cost.rerolls)}${artifact.cost.dust === config.dust ? ` + ${count(artifact.cost.value * Math.pow(2, config.locks.length))} × ${meanRerolls(cost.rerolls)}` : ''} = <b>${count(cost.dust)}</b> ${html(config.dust)}
        </p>
        <p class="note">Half of all players finish within ${count(cost.medianRerolls)} rerolls; the mean is higher than the median because the tail is long.${artifact.cost.dust !== 'na' && artifact.cost.dust !== config.dust ? ` This artifact also costs about ${count(cost.artifactDust)} ${html(artifact.cost.dust)} dust, billed separately.` : ''}</p>
      </li>
    </ol>

    <details class="audit-assumptions">
      <summary>Rules and known divergences from the Qt original</summary>
      <ul>
        <li>${html(EnchantEngine.NOTES.incompatibility)}</li>
        <li>${html(EnchantEngine.NOTES.qtDivergence)}</li>
        <li>${html(EnchantEngine.NOTES.duplicateRoll)}</li>
        <li>${html(EnchantEngine.NOTES.artifactsUsed)}</li>
        <li>${html(EnchantEngine.NOTES.plannerPolicy)}</li>
      </ul>
    </details>`;
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ------------------------------------------------------------------ *
 * Build plan                                                          *
 * ------------------------------------------------------------------ */

/*
 * What a plan may be searched over. `goals` is changed in place where an
 * option of a choice has to be left out.
 */
function planInputs(goals) {
  // The plan may only use artifacts you said you would use. Unlike the single
  // target table, this is a constraint on the search: a cheaper order that
  // needs a card you do not have is not an answer.
  const artifacts = allowedArtifacts();

  /*
   * An enchantment only an engraving gives brings its engravings along.
   * Engravings are off unless you turn them on, and asking for Retrowinds
   * Weapon with them off has exactly one honest answer - the Retrowinds
   * Engraving - so it is searched rather than reported as impossible. One
   * you have marked unavailable stays out.
   */
  const blocked = blacklistedArtifacts();
  const broughtIn = [];
  const unreachable = [];
  /*
   * In a choice of several, an option whose only engraving you marked
   * unavailable is left out, and the others still answer the slot. Only a
   * goal with nothing left is out of reach.
   */
  const setAside = [];
  goals.forEach((goal, index) => {
    const members = EnchantEngine.membersOf(state.data, goal);
    const out = [];
    for (const name of members) {
      const via = EnchantEngine.engravingsFor(state.data, state.data.byName.get(name));
      if (via.length && !via.some(one => !blocked.has(one))) out.push({ name, via: via[0] });
    }
    if (out.length === members.length) { unreachable.push(...out); return; }
    if (out.length) {
      setAside.push(...out);
      goals[index] = EnchantEngine.choiceGoal(state.data, members.filter(name => !out.some(one => one.name === name)));
    }
  });
  for (const goal of goals) {
    for (const name of EnchantEngine.membersOf(state.data, goal)) {
      const via = EnchantEngine.engravingsFor(state.data, state.data.byName.get(name));
      for (const one of via.filter(engraving => !blocked.has(engraving))) {
        const artifact = state.data.byArtifact.get(one);
        if (artifact && !artifacts.includes(artifact)) { artifacts.push(artifact); broughtIn.push(one); }
      }
    }
  }
  return { artifacts, broughtIn, unreachable, setAside };
}

/*
 * What a plan burns, as a shopping list: one line of sprites and numbers,
 * the item's own dust first, then the other colours and the artifacts.
 */
function needsHtml(needs, rerolls, own) {
  const tile = (art, value, name, hint) =>
    `<span class="need" title="${html(hint)}">${art}<span><b>${value}</b><small>${html(name)}</small></span></span>`;
  const dusts = [...needs.dust].sort((a, b) => (b[0] === own) - (a[0] === own) || b[1] - a[1]);
  const used = [...needs.artifacts].sort((a, b) => b[1] - a[1]);
  return dusts.map(([type, amount]) => tile(dustIcon(type), count(amount), `${type} dust`,
    `${count(amount)} ${type} dust on average${type === own ? '' : ', for the artifacts'}`)).join('')
    + used.map(([name, amount]) => tile(artifactIconHtml(name, ''), `×${artifactCount(amount)}`, name,
      `About ${artifactCount(amount)} ${name}: a reroll does not always use one up`)).join('')
    + tile('', count(rerolls), Math.round(rerolls) === 1 ? 'reroll' : 'rerolls', `${count(rerolls)} rerolls on average`);
}
const artifactCount = amount => count(Math.max(1, amount));

/*
 * Which of the wanted enchantments cannot go together: one that cannot be
 * rolled at all here, else the first two that no order puts on the same item.
 */
function whatBlocks(config, goals, artifacts) {
  const works = names => {
    const plan = EnchantEngine.planGoals(state.data, Object.assign({}, config, { goalTiers: null, tiers: null }), names, { artifacts });
    return Boolean(plan && plan.feasible);
  };
  const say = name => `<b>${tintedName(name)}</b>`;
  const alone = goals.find(goal => !works([goal]));
  if (alone) return `${say(alone)} cannot be rolled${config.locks.length ? ` beside ${config.locks.map(say).join(' and ')}` : ' on this item'}.`;
  for (let one = 0; one < goals.length; one++) {
    for (let other = one + 1; other < goals.length; other++) {
      if (!works([goals[one], goals[other]])) return `${say(goals[one])} and ${say(goals[other])} never go on the same item: each refuses the other's Labels.`;
    }
  }
  return `Any two of these can share an item, but no order brings all ${goals.length}.`;
}

async function renderBuildPlan(config) {
  const card = $('planCard');
  const output = $('buildPlan');
  const goals = [config.desired, ...config.goals].filter(Boolean);
  if (goals.length < 2) return;

  const planGeneration =
    state.runId;

  if (!output.textContent.trim()) output.innerHTML = '<p class="note">Solving the cheapest lock order…</p>';
  await yieldToUi();

  /*
   * PERF/LIFECYCLE:
   * Navigation and newer calculator runs are allowed to win while this task
   * yields. Do not start a long synchronous probability walk afterwards.
   */
  if (
    document.body.dataset.page !== 'enchant'
    || state.runId !== planGeneration
  ) {
    // Left mid-way: the plan on screen is the previous one, and is owed again.
    if (document.body.dataset.page !== 'enchant') state.calcStale = true;
    return;
  }

  const { artifacts, broughtIn, unreachable, setAside } = planInputs(goals);
  if (unreachable.length) {
    output.innerHTML = unreachable.map(one =>
      `<p class="note warn">${html(one.name)} only comes from the ${html(one.via)}, which you marked unavailable.</p>`).join('');
    return;
  }

  /*
   * PERF:
   * The exact multi-goal planner can visit many state/artifact pairs.
   * Keep every individual probability walk synchronous, but yield between
   * artifacts once the normal UI compute budget has been spent.
   */
  const planBreathe =
    budgetedYield(12);

  const plan =
    await EnchantEngine.planGoalsAsync(
      state.data,
      config,
      goals,
      {
        artifacts,
        breathe: planBreathe,
        cancelled: () =>
          document.body.dataset.page !== 'enchant'
          || state.runId !== planGeneration
      }
    );

  if (!plan) {
    if (document.body.dataset.page !== 'enchant') state.calcStale = true;
    return;
  }

  if (!plan.feasible) {
    output.innerHTML = plan.reason === 'slots'
      ? '<p class="note warn">These enchantments need more slots than the item has.</p>'
      : `<p class="note warn">${whatBlocks(config, goals, artifacts)}</p>`;
    return;
  }
  state.lastPlan = plan;

  const dust = amount => `${dustIcon(config.dust)}${count(amount)}`;
  // What rolls is named by its own options: each is held to the tiers of its goal.
  const tiersByGoal = new Map(goals.flatMap((goal, index) =>
    [goal, ...EnchantEngine.membersOf(state.data, goal)].map(name => [name, config.goalTiers[index]])));

  const steps = plan.path.map((step, index) => {
    const sameDustArtifact = step.artifactCharge > 0
      && step.artifactDustType === config.dust;
    const primaryAttempt = step.perReroll
      + (sameDustArtifact ? step.artifactCharge : 0);

    // Every attempt at this step costs the same and leaves it with the same
    // chance, so the time spent here is geometric: what this step alone is
    // expected to cost, before the next one starts.
    const stepRerolls = 100 / step.progressChance;
    const stepDust = primaryAttempt * stepRerolls;

    // The item's own dust leads; an artifact paid in the same dust is folded
    // into it, one paid in another colour has its own figure beside it.
    const otherDust = step.artifactCharge > 0 && !sameDustArtifact;
    const uses = stepRerolls * (step.artifact.consumeProb || 0);

    // What to do with one wanted enchantment by itself; the several that land
    // together and are all locked are one line, the odds of any of them. They
    // skip a step, which is why the total is a little under the sum of the steps.
    const simpleDecisions = (step.decisions || [])
      .filter(decision => decision.rolled.length === 1);
    const together = (step.decisions || [])
      .filter(decision => decision.rolled.length > 1 && decision.action === 'lock' && decision.chance > 0);

    // What you keep carries its sprite, so it is recognised on the item the
    // moment it lands; what you throw back stays plain text.
    const decisionRow = (decision, reroll) => {
      const name = decision.rolled[0];
      const mod = !reroll && state.data.byName.get(name);
      return `
        <div class="plan-action-row">
          <span class="plan-action-name">${mod ? enchantIconHtml(mod, 'inline-icon') : ''}<span>${wantedName(name, tiersByGoal.get(name) || tiersByGoal.get(EnchantEngine.membersOf(state.data, name)[0]))}${reroll ? '<i> alone</i>' : ''}</span></span>
          <span class="plan-action-chance">${percent(decision.chance)}</span>
        </div>`;
    };

    const lockDecisions = simpleDecisions.filter(decision => decision.action === 'lock');
    const rerollDecisions = simpleDecisions.filter(decision => decision.action === 'reroll');
    const lockFinishes = step.locked.length + 1 >= goals.length;

    const policy = `
      <div class="plan-policy">
        <section class="plan-policy-group lock">
          <h4><span aria-hidden="true">✓</span> ${lockFinishes ? 'Lock &amp; finish' : 'Lock &amp; continue'}</h4>
          ${lockDecisions.length
            ? lockDecisions.map(decision => decisionRow(decision, false)).join('')
            : '<div class="plan-action-empty">No single enchantment to lock here</div>'}
          ${together.length ? `<div class="plan-action-row fallback" title="${html(together.map(decision => decision.rolled.join(' + ') + ': ' + percent(decision.chance)).join('\n') + '\nThey skip a step, so the total is a little under the sum of the steps.')}">
            <span class="plan-action-name">Several at once</span>
            <span class="plan-action-chance">${percent(together.reduce((sum, decision) => sum + decision.chance, 0))}</span>
          </div>` : ''}
        </section>

        <section class="plan-policy-group reroll">
          <h4><span aria-hidden="true">↻</span> Reroll</h4>
          ${rerollDecisions.map(decision => decisionRow(decision, true)).join('')}
          <div class="plan-action-row fallback">
            <span class="plan-action-name">Anything else</span>
          </div>
        </section>
      </div>`;

    return `
      <li>
        <span class="plan-step">${index + 1}</span>

        <div class="plan-head">
          <div class="plan-goal">
            <div class="plan-target">
              ${artifactIconHtml(step.artifact.name, '')}
              <span>${html(step.artifact.name)}</span>
              ${uses ? `<b class="plan-uses" title="${html(`About ${artifactCount(uses)} for this step: a reroll does not always use one up`)}">×${artifactCount(uses)}</b>` : ''}
              ${artifactKind(step.artifact) !== 'none'
                ? `<button type="button" class="plan-dismiss" data-blacklist-artifact="${html(step.artifact.name)}">I don't have this</button>`
                : ''}
            </div>
          </div>
          <div class="plan-finish" title="On average, for this step alone">
            <span><b>${dust(stepDust)}</b>${otherDust ? `<b class="is-other">${dustIcon(step.artifactDustType)}${count(step.artifactCharge * stepRerolls)}</b>` : ''}</span>
            <small>${count(stepRerolls)} reroll${Math.round(stepRerolls) === 1 ? '' : 's'}</small>
          </div>
        </div>

        <div class="plan-meta">
          <span><b>${percent(step.progressChance)}</b> to lock something
            <button type="button" class="plan-dismiss plan-why" data-why="${index}" aria-expanded="false" aria-controls="auditCard" aria-label="Why ${percent(step.progressChance)} at step ${index + 1}">Why</button></span>
          <span><b>${dust(primaryAttempt)}</b>${otherDust ? `<b>${dustIcon(step.artifactDustType)}${count(step.artifactCharge)}</b>` : ''} a reroll</span>
        </div>

        ${policy}
      </li>`;
  }).join('');


  output.innerHTML = `
    <div class="plan-total" role="group" aria-label="What the whole plan takes, on average">${needsHtml(plan.needs, plan.rerolls, config.dust)}</div>
    ${setAside.length ? `<p class="note">Left out of ${setAside.length === 1 ? 'its choice' : 'their choices'}: ${setAside.map(one =>
      `${tintedName(one.name)}, which only comes from the ${html(one.via)}`).join('; ')}, marked unavailable.</p>` : ''}
    ${broughtIn.length ? `<p class="note">Engravings are off, but ${broughtIn.map(html).join(', ')} ${broughtIn.length === 1 ? 'was' : 'were'}
      searched anyway: what you asked for comes from nowhere else.</p>` : ''}
    <ol class="plan-steps">${steps}</ol>`;
}

/* ------------------------------------------------------------------ *
 * Orchestration                                                       *
 * ------------------------------------------------------------------ */

/*
 * Swapping the artifact table for the build plan.
 *
 * Two rules, both learned by getting them wrong. The cards never share the
 * layout: cross-fading them left one sitting under the other for a sixth of a
 * second, and the column snapped upwards the moment the first was removed —
 * which is what read as abrupt, not the speed. And the leaving card settles
 * backwards while the arriving one rises, so the two halves feel like one
 * movement rather than two cuts.
 *
 * setTimeout rather than requestAnimationFrame throughout: a background tab
 * never paints, so a class removed on the next frame would never be removed at
 * all and the card would come back invisible.
 */
const SWAP_OUT = 300;   // must match the leaving transition in style.css
const SWAP_IN = 420;    // and the entering one
const RESULT_CARDS = ['artifactCard', 'planCard'];

/*
 * While the work area is still stepping aside and back, nothing inside it
 * moves on its own.
 *
 * Switching tabs is one movement: the layout leaves in the direction of
 * travel and the new one arrives. The cards inside were running their own
 * arrival on top of that and landing a beat after it settled — the summary
 * a full three hundred milliseconds late — which is what made changing tabs
 * look like a fault correcting itself rather than a page turning.
 *
 * 190 ms out plus 300 ms in, and a little to spare. Past that window the
 * calculation has genuinely taken a while and a card appearing is news, so it
 * arrives the way it always did.
 */
const TAB_SETTLE_MS = 560;
function midTabSwap() {
  return Date.now() - (state.tabSwappedAt || 0) < TAB_SETTLE_MS;
}

function hideResultCard(card) {
  // One still waiting to come in must not: it would throw out the card that replaces it.
  clearTimeout(card.revealTimer);
  if (card.hidden) return false;
  clearTimeout(card.swapTimer);
  if (midTabSwap()) {
    card.classList.remove('entering', 'leaving');
    card.hidden = true;
    return false;                      // nothing is leaving, so nothing waits
  }
  card.classList.remove('entering');
  card.classList.add('leaving');
  card.leaveStartedAt = Date.now();
  card.swapTimer = setTimeout(() => {
    card.hidden = true;
    card.classList.remove('leaving');
  }, SWAP_OUT);
  return true;
}

/*
 * Brings a card in once whatever is leaving has finished leaving.
 *
 * Deliberately not tied to the calculation finishing. The plan search can hold
 * the main thread for a second or more, and hanging the reveal off the end of
 * it left the screen with neither card on it for most of that time. The card
 * arrives with its waiting message instead, and fills in when the numbers do.
 */
function scheduleReveal(id) {
  const card = $(id);
  if (!card.hidden && !card.classList.contains('leaving')) return;
  const leaving = RESULT_CARDS.map($).filter(other => other !== card && other.classList.contains('leaving'));
  const wait = leaving.reduce((most, other) =>
    Math.max(most, SWAP_OUT - (Date.now() - (other.leaveStartedAt || 0))), 0);
  clearTimeout(card.revealTimer);
  card.revealTimer = setTimeout(() => {
    for (const other of leaving) {
      clearTimeout(other.swapTimer);
      other.hidden = true;
      other.classList.remove('leaving');
    }
    revealResultCard(card);
  }, Math.max(0, wait));
}

function revealResultCard(card) {
  if (!card.hidden && !card.classList.contains('leaving')) return;
  clearTimeout(card.swapTimer);
  if (midTabSwap()) {
    card.classList.remove('entering', 'leaving');
    card.hidden = false;
    return;
  }
  // The starting state has to be in place before the card enters the layout,
  // or it flashes at full opacity for one frame.
  card.classList.remove('leaving');
  card.classList.add('entering');
  card.hidden = false;
  card.swapTimer = setTimeout(() => card.classList.remove('entering'), 30);
}

// Takes away whatever is not `id`. Bringing `id` in is the caller's business,
// because only the caller knows when its content is ready to be looked at.
function hideOtherResultCards(id) {
  for (const other of RESULT_CARDS) if (other !== id) hideResultCard($(other));
}

/*
 * Starts the swap, if one is due. Called the moment the configuration changes
 * rather than when the calculation starts: waiting for the debounce and the
 * first artifacts meant three quarters of a second passed between the click
 * and anything moving, which is most of what made the change feel abrupt —
 * nothing, nothing, nothing, then everything at once.
 *
 * Idempotent, so calling it again from the calculation costs nothing.
 */
function beginResultSwap(config) {
  const incoming = goalCount(config) > 1 ? 'planCard' : 'artifactCard';
  const card = $(incoming);
  if (!card.hidden && !card.classList.contains('leaving')) return;
  hideOtherResultCards(incoming);
  if (incoming === 'planCard') $('buildPlan').innerHTML = '<p class="note">Solving the cheapest lock order…</p>';
  scheduleReveal(incoming);
}

async function runCalculation() {
  const config = cfg();
  if (!whatIsMissing(config).ready) return;
  const generation = ++state.runId;
  beginResultSwap(config);

  const rows = [];
  const breathe = budgetedYield(12);
  for (let index = 0; index < state.data.artifacts.length; index++) {
    await breathe();
    if (state.runId !== generation) return;          // a newer change won
    rows.push(EnchantEngine.evaluate(state.data, config, state.data.artifacts[index]));
    $('progressBar').style.width = `${(index + 1) / state.data.artifacts.length * 100}%`;
  }
  rows.sort((a, b) => b.odds - a.odds);
  state.lastResults = rows;

  // One wanted enchantment is a question about artifacts; several is a
  // question about order. Showing both at once only made each harder to read.
  const multi = goalCount(config) > 1;
  if (!multi) renderResults(rows, config);
  renderSummary(rows, config);
  hideAudit();
  await renderBuildPlan(config);
  if (state.runId !== generation) return;

  // No line about how many artifacts were counted or whether the rows are
  // exact: the progress bar already showed the work, and a sampled row says so
  // on the row itself, with a ≈ and the sample count in its tooltip. The pill
  // in the masthead answers the question a player actually has — whether these
  // numbers still match the game.
  $('progressBar').style.width = '0%';
}

// Everything a finished run put on screen, taken back down.


/* ------------------------------------------------------------------ *
 * Wiring                                                              *
 * ------------------------------------------------------------------ */

function bind() {
  // Its own fields only: bound to every select of the site, sorting Fame Sweep reran the calculator.
  document.querySelectorAll('#pageEnchant select, #pageEnchant input[list]').forEach(element => {
    element.addEventListener('change', () => onFieldChange(element));
    // While typing, only react once the value is a complete item we recognise —
    // that is what makes picking from the suggestion list apply straight away.
    element.addEventListener('input', () => { if (element.id !== 'awakenedItem' || resolveItem(element.value)) onFieldChange(element); });
  });
  document.querySelectorAll('[data-clear]').forEach(button => button.addEventListener('click', () => { $(button.dataset.clear).value = ''; refresh(); }));
  $('subtypePanel').addEventListener('change', event => {
    // ALIEN and NEO_ALIEN are mutually exclusive bases.
    if (event.target.checked && event.target.value !== 'SUMMONPOWERED') {
      for (const box of $('subtypePanel').querySelectorAll('input')) if (box !== event.target && box.value !== 'SUMMONPOWERED') box.checked = false;
    }
    refresh();
  });
  $('itemOptimizeGoals').addEventListener('click', event => {
    const goal = event.target.closest('[data-item-goal]');
    if (!goal) return;

    state.itemOptimizeGoal = goal.dataset.itemGoal;
    // The way back stays open: another goal changes nothing on the item.
    const back = state.itemOptimizeUndo;
    forgetOptimize();
    state.itemOptimizeUndo = back;
    saveSetup();
    renderItemOptimizer(cfg());
  });

  $('itemOptimizeRun').addEventListener('click', () => {
    optimizeCurrentItem();
  });
  $('itemOptimizeUndo').addEventListener('click', undoOptimize);

  $('slotList').addEventListener('click', event => {
    const pick = event.target.closest('[data-pick]');
    if (pick) { openPicker(Number(pick.dataset.pick)); return; }
    const tier = event.target.closest('[data-tier]');
    if (tier) {
      const lowest = Number(tier.dataset.tier);
      state.slots[Number(tier.dataset.tierSlot) - 1].tiers = cleanTiers(ALL_TIERS.filter(one => one >= lowest));
      refresh();
      return;
    }
    const or = event.target.closest('[data-or]');
    if (or) { openPicker(Number(or.dataset.or), true); return; }
    const drop = event.target.closest('[data-drop-member]');
    if (drop) {
      forgetOptimize();
      const slot = state.slots[Number(drop.dataset.dropMember) - 1];
      const keep = EnchantEngine.membersOf(state.data, slot.name).filter(name => name !== drop.dataset.member);
      slot.name = keep.length ? EnchantEngine.choiceGoal(state.data, keep) || '' : '';
      refresh();
      return;
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) {
      forgetOptimize();
      emptySlot(state.slots[Number(remove.dataset.remove) - 1]);
      refresh();
      return;
    }
    const mode = event.target.closest('[data-mode]');
    if (mode) {
      const slot = state.slots[Number(mode.dataset.slot) - 1];
      const wantLocked = mode.dataset.mode === 'locked';
      if (slot.locked === wantLocked) return;
      const chosen = state.data.byName.get(slot.name);
      if (wantLocked && chosen && chosen.choice) return;
      forgetOptimize();
      const previous = slot.locked;
      slot.locked = wantLocked;
      const mod = state.data.byName.get(slot.name);
      if (mod && conflictWith(mod, slot, state.slots.filter(other => other.index !== slot.index))) slot.locked = previous;
      refresh();
    }
  });

  $('pickerBackdrop').addEventListener('click', event => { if (event.target === $('pickerBackdrop')) closePicker(); });
  $('pickerClose').addEventListener('click', closePicker);
  $('pickerKinds').addEventListener('click', event => {
    const stat = event.target.closest('[data-stat]');
    if (stat) { togglePickerStat(stat.dataset.stat); return; }
    const button = event.target.closest('[data-kind]');
    if (button) { togglePickerKind(button.dataset.kind); return; }
    const filter = event.target.closest('[data-item-filter]');
    if (!filter) return;
    toggleItemFilter(filter);
    drawItemFilters();
    renderItemPickerList($('pickerSearch').value);
    const again = $('pickerKinds').querySelector(`[data-item-filter="${filter.dataset.itemFilter}"][data-value="${filter.dataset.value}"]`);
    if (again) again.focus();
  });
  // From the search box, Enter takes the first row and the arrows walk the list.
  $('pickerBackdrop').addEventListener('keydown', event => {
    const search = event.target === $('pickerSearch');
    const from = search ? null : event.target.closest('#pickerList .picker-row');
    if ((!search && !from) || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key) || (from && event.key === 'Enter')) return;
    const rows = [...$('pickerList').querySelectorAll('button.picker-row')];
    const at = from ? rows.indexOf(from) : -1;
    event.preventDefault();
    if (event.key === 'Enter') { if (rows[0]) rows[0].click(); return; }
    const to = event.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : at - 1;
    const next = to >= 0 ? rows[to] : $('pickerSearch');
    if (next) { next.focus(); next.scrollIntoView({ block: 'nearest' }); }
  });
  $('pickerSearch').addEventListener('input', event => {
    if (state.picker && state.picker.kind === 'item') renderItemPickerList(event.target.value);
    else renderPickerList(event.target.value);
  });
  $('pickerList').addEventListener('click', event => {
    const itemRow = event.target.closest('[data-item]');
    if (itemRow) {
      closePicker();
      chooseItem(itemRow.dataset.item);
      return;
    }
    const row = event.target.closest('.picker-row[data-name]');
    if (!row) return;
    /*
     * Somebody else may have opened this. The theory crafting page fills the
     * same list with its own candidates and hands in what to do with the
     * answer, so that both pages choose an enchantment through one dialogue
     * rather than two that drift apart.
     */
    if (state.picker.pick) {
      const chose = state.picker.pick;
      closePicker();
      chose(row.dataset.name);
      return;
    }
    const slot = state.slots[state.picker.index - 1];
    forgetOptimize();
    if (state.picker.or) {
      // Ticking adds what the row stands for, unticking takes it out; the
      // dialogue stays open for the next one.
      const accepted = EnchantEngine.membersOf(state.data, slot.name || '').filter(Boolean);
      const rowMembers = EnchantEngine.membersOf(state.data, row.dataset.name);
      const ticked = rowMembers.every(name => accepted.includes(name));
      const next = ticked
        ? accepted.filter(name => !rowMembers.includes(name))
        : accepted.concat(rowMembers.filter(name => !accepted.includes(name)));
      slot.name = next.length ? EnchantEngine.choiceGoal(state.data, next) || '' : '';
      slot.locked = false;
      refresh();
      if (state.picker) {
        renderPickerList($('pickerSearch').value);
        // The list was redrawn under the keyboard: back onto the row just ticked.
        const again = [...$('pickerList').querySelectorAll('[data-name]')].find(one => one.dataset.name === row.dataset.name);
        if (again && typeof again.focus === 'function') again.focus();
      }
      return;
    }
    if (slot.name !== row.dataset.name) slot.tiers = null;
    slot.name = row.dataset.name;
    closePicker();
    refresh();
  });
  $('pickerFooter').addEventListener('click', event => {
    if (event.target.closest('[data-picker-done]')) closePicker();
  });
  document.addEventListener('keydown', event => {
    if ($('pickerBackdrop').hidden) return;
    if (event.key === 'Escape') { closePicker(); return; }
    if (event.key === 'Tab') trapPickerTab(event);
  });

  $('rarityKeys').addEventListener('click', event => {
    const key = event.target.closest('[data-rarity]');
    if (!key) return;
    $('rarity').value = key.dataset.rarity;
    onFieldChange($('rarity'));
  });
  $('itemCard').addEventListener('click', event => {
    if (event.target.closest('#changeItem')) { openItemPicker(); return; }
    if (event.target.closest('#clearItem')) clearItem();
  });
  $('tabBar').addEventListener('click', event => {
    if (event.target.closest('[data-group-menu]')) {
      const swatch = event.target.closest('[data-group-colour]');
      if (swatch) updateGroup(swatch.dataset.group, { colour: swatch.dataset.groupColour });
      return;
    }
    sayTabNote('');
    const fold = event.target.closest('[data-toggle-group]');
    if (fold) { toggleGroup(fold.dataset.toggleGroup); return; }
    const sum = event.target.closest('[data-total-group]');
    if (sum) {
      state.openTotal = state.openTotal === sum.dataset.totalGroup ? null : sum.dataset.totalGroup;
      state.editingGroup = null;
      renderTabs();
      const again = $('tabBar').querySelector('[data-total-group="' + CSS.escape(sum.dataset.totalGroup) + '"]');
      if (again) again.focus();
      return;
    }
    const edit = event.target.closest('[data-edit-group]');
    if (edit) {
      state.openTotal = null;
      state.editingGroup = state.editingGroup === edit.dataset.editGroup ? null : edit.dataset.editGroup;
      renderTabs();
      const field = $('tabBar').querySelector('[data-group-name]');
      if (field) { field.focus(); field.select(); }
      return;
    }
    const group = event.target.closest('[data-close-group]');
    if (group) { event.stopPropagation(); closeGroup(group.dataset.closeGroup); return; }
    const close = event.target.closest('[data-close]');
    if (close) { event.stopPropagation(); closeTab(close.dataset.close); return; }
    if (event.target.closest('#tabAdd')) { addTab(); return; }
    const tab = event.target.closest('[data-tab]');
    if (tab) switchTab(tab.dataset.tab);
  });
  /* The name is kept as it is typed, and the panel shuts on Enter, Escape or
     a click anywhere else. */
  $('tabBar').addEventListener('change', event => {
    const field = event.target.closest('[data-group-name]');
    if (!field) return;
    const label = field.value.trim().slice(0, 60);
    if (label) updateGroup(field.dataset.groupName, { label });
  });
  $('tabBar').addEventListener('keydown', event => {
    // The close cross sits inside the tab's own button and takes no focus:
    // Delete on the tab is how a keyboard closes it.
    if (event.key === 'Escape' && state.openTotal) {
      const id = state.openTotal;
      state.openTotal = null;
      renderTabs();
      const button = $('tabBar').querySelector('[data-total-group="' + CSS.escape(id) + '"]');
      if (button) button.focus();
      return;
    }
    const onTab = event.key === 'Delete' && event.target.closest('[data-tab]');
    if (onTab && state.tabs.length > 1) {
      event.preventDefault();
      closeTab(onTab.dataset.tab);
      const now = $('tabBar').querySelector('[data-tab="' + CSS.escape(state.activeTab) + '"]');
      if (now) now.focus();
      return;
    }
    const field = event.target.closest('[data-group-name]');
    if (!field || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    const id = field.dataset.groupName;
    if (event.key === 'Enter') {
      const label = field.value.trim().slice(0, 60);
      if (label) updateGroup(id, { label });
    }
    state.editingGroup = null;
    renderTabs();
    const back = $('tabBar').querySelector('[data-edit-group="' + CSS.escape(id) + '"]');
    if (back) back.focus();
  });
  document.addEventListener('click', event => {
    // A target the strip has just redrawn away was inside it, not outside.
    if (!(state.editingGroup || state.openTotal) || !event.target.isConnected
      || event.target.closest('#tabBar .tab-group')) return;
    state.editingGroup = null;
    state.openTotal = null;
    renderTabs();
  });
  /*
   * The atlas frame. Shut, it swallows nothing: the map inside it takes no
   * pointer at all, so a click anywhere on it opens it out rather than
   * panning a map the size of a postcard. Open, the map has the pointer and
   * the ways out are the cross, the key, and anywhere off the frame.
   */
  wireSaying();
  keepCornerRoom();

  const globeBox = document.getElementById('globeBox');
  if (globeBox) {
    // With no atlas to open, the panel asks for it again instead of opening out on an error.
    const openBox = () => { if (atlasFailed) pointAtAtlas(); else setGlobe(true); };
    globeBox.addEventListener('click', () => { if (!globeWide()) openBox(); });
    globeBox.addEventListener('keydown', event => {
      if (globeWide() || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      openBox();
    });
  }
  window.addEventListener('online', () => { atlasTries = 0; askAtlasNow(); });
  watchGlobe();
  const globeBack = document.getElementById('globeBack');
  if (globeBack) globeBack.addEventListener('click', closeGlobe);
  const globeShut = document.getElementById('globeShut');
  if (globeShut) {
    globeShut.addEventListener('click', event => { event.stopPropagation(); shutAtlasIndex(); closeGlobe(); });
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && globeWide()) escapeAtlas();
  });
  $('summary').addEventListener('click', event => { if (event.target.id === 'showAudit') toggleAudit(); });
  $('auditClose').addEventListener('click', hideAudit);
  // A greyed row is an invitation: clicking it adds its group to the selection.
  $('results').addEventListener('click', event => {
    const lack = event.target.closest('[data-blacklist-artifact]');
    if (lack) { markArtifact(lack.dataset.blacklistArtifact, true); return; }
    const row = event.target.closest('tr.off-group');
    if (row) enableKind(row.dataset.kind);
  });
  $('buildPlan').addEventListener('click', event => {
    const button = event.target.closest('[data-blacklist-artifact]');
    if (button) { markArtifact(button.dataset.blacklistArtifact, true); return; }
    const why = event.target.closest('[data-why]');
    if (!why) return;
    const step = Number(why.dataset.why);
    if (!$('auditCard').hidden && state.auditStep === step) hideAudit(); else showAudit(step);
  });

  $('summary').addEventListener('click', event => {
    const restore = event.target.closest('[data-artifact-restore]');
    if (restore) { markArtifact(restore.dataset.artifactRestore, false); return; }

    const chip = event.target.closest('[data-kind]');
    if (!chip) return;
    toggleKind(chip.dataset.kind);
  });

}

/* ------------------------------------------------------------------ *
 * The shared sky behind every tool page                               *
 * ------------------------------------------------------------------ */

// The Atlas paints 460 fixed stars: its fourth-power brightness curve leaves
// most of them close to the threshold and lets the occasional bright point
// carry the field.  Keep the same number and seed here, but paint them once
// into the module host rather than spending a frame loop on page decoration.
const MODULE_STARS = 460;
// Six streaks on an eighteen-second round trip average one crossing every
// three seconds - roughly double the atlas' own meteors on the way in, four
// of them firing every eleven to thirty-seven seconds for about one every
// six. See web/assets/atlas/index.html's STARS/METEORS block for that math;
// it is not reread here, only matched.
const SHOOTING_STARS = 6;
const SHOOTING_CYCLE = 18;

/*
 * The module sky's own rich-star language, built once into the otherwise
 * empty .starfield host so the opacity rules that gate that host - off for
 * the way in, on for every tool page - gate this exactly the same way with
 * no extra wiring. The normal field is a single static, DPR-aware canvas;
 * only the existing occasional meteors still animate as DOM elements.
 */
function buildStarLanguage(host) {
  if (!host || host.dataset.stars) return;
  host.dataset.stars = '1';
  let value = 987654321;
  const random = () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 4294967296);
  const stars = [];
  for (let i = 0; i < MODULE_STARS; i++) {
    const lit = Math.pow(random(), 4);
    stars.push({
      x: random(), y: random(),
      lit: 0.16 + lit * 0.84,
      size: 0.5 + lit * 1.5,
      warm: random()
    });
    // Advance through the Atlas' live-twinkle fields too, so every later
    // point keeps the same fixed-seed position and colour as its sky.
    random();
    random();
  }
  const canvas = document.createElement('canvas');
  canvas.className = 'module-star-canvas';
  host.appendChild(canvas);
  const paintStars = () => {
    const box = canvas.getBoundingClientRect();
    const width = Math.round(box.width), height = Math.round(box.height);
    if (!width || !height) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const star of stars) {
      const ink = star.warm < 0.62 ? '198, 214, 255'
        : star.warm < 0.86 ? '255, 248, 232' : '255, 214, 178';
      ctx.fillStyle = 'rgba(' + ink + ',' + star.lit.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(star.x * width, star.y * height, star.size, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  paintStars();
  // Resize is the only reason the normal field is painted again; this also
  // catches display-DPR changes that browsers report with a resize.
  window.addEventListener('resize', paintStars);
  const pieces = [];
  // Evenly spaced round-robin rather than independently random starts, so
  // six streaks on one cycle length land one every CYCLE/6 seconds instead
  // of clumping and leaving gaps.
  for (let i = 0; i < SHOOTING_STARS; i++) {
    const angle = 18 + random() * 20;
    pieces.push('<i class="shooting-star" style="'
      + `left:${(random() * 90).toFixed(2)}%;top:${(random() * 45).toFixed(2)}%;`
      + `--a:${angle.toFixed(1)}deg;`
      + `animation-duration:${SHOOTING_CYCLE}s;`
      + `animation-delay:-${(i * (SHOOTING_CYCLE / SHOOTING_STARS)).toFixed(2)}s"></i>`);
  }
  host.insertAdjacentHTML('beforeend', pieces.join(''));
}

/*
 * The sky behind the tool pages: the starfield, built once. The drifting
 * realms that used to lie over it - an aurora and a scatter of sprites -
 * are gone rather than paused: the way in stands on the atlas, and a tool
 * page stands on this.
 */
function initStarfield() {
  buildStarLanguage(document.querySelector('.starfield'));
}

/* ------------------------------------------------------------------ *
 * Remembering the setup                                               *
 * ------------------------------------------------------------------ */

/*
 * The whole editor is kept in this browser only. Every access is guarded:
 * storage can be unavailable in a private window, and on some browsers it
 * throws outright for pages opened from the file system.
 */
function captureSetup() {
  return {
    rarity: $('rarity').value,
    type: $('itemType').value,
    dust: $('dustType').value,
    item: $('awakenedItem').value,
    subtypes: [...document.querySelectorAll('#subtypePanel input:checked')].map(box => box.value),
    optimizeGoal: state.itemOptimizeGoal,
    // One list for the whole setup, as it was before each slot had its own: a page left open since then still reads it.
    ...(() => {
      const lists = state.slots.filter(slot => slot.name).map(slot => JSON.stringify(slot.tiers || null));
      return lists.length && lists[0] !== 'null' && lists.every(list => list === lists[0]) ? { tiers: JSON.parse(lists[0]).map(String) } : {};
    })(),
    slots: state.slots.map(slot => (slot.tiers
      ? { name: slot.name, locked: slot.locked, tiers: slot.tiers } : { name: slot.name, locked: slot.locked }))
  };
}

// Called on every edit: keep the active tab in step with the editor, then
// write the whole set of tabs out.
function saveSetup() {
  // During a swap the editor still shows the tab being left, already banked:
  // saving now would write it into the tab being arrived at.
  if (!state.ready || state.loadingTab || state.tabPending) return;
  const tab = state.tabs.find(entry => entry.id === state.activeTab);
  if (!tab) return;
  tab.setup = captureSetup();
  tab.label = labelForSetup(tab.setup);
  persistTabs();
  renderTabs();
}

/* The four slots a saved setup describes. */
function slotsOf(saved) {
  // One list of tiers used to stand for every slot (saved.tiers); a slot that
  // says nothing of its own still follows it.
  const everySlot = cleanTiers(saved.tiers);
  return [0, 1, 2, 3].map(index => {
    const entry = Array.isArray(saved.slots) ? saved.slots[index] : null;
    // A choice of several is saved by its spelling and made again from it.
    const name = entry && EnchantEngine.resolveGoal(state.data, entry.name);
    if (!name) return { name: '', locked: false, tiers: null };
    const mod = state.data.byName.get(name);
    return {
      name,
      locked: Boolean(entry.locked) && !(mod && mod.choice),
      tiers: Array.isArray(entry.tiers) ? cleanTiers(entry.tiers) : everySlot
    };
  });
}

/* Anything changed by hand: the figures and the way back are no longer true. */
function forgetOptimize() {
  state.itemOptimizeSaid = '';
  state.itemOptimizeBlocked = '';
  state.itemOptimizeGain = null;
  state.itemOptimizeUndo = null;
}

function applySetup(saved) {
  if (!saved || typeof saved !== 'object') saved = {};
  $('rarity').value = saved.rarity || '';
  $('itemType').value = saved.type || '';
  $('dustType').value = saved.dust || '';
  $('awakenedItem').value = saved.item || '';
  renderSubtypes();
  const subtypes = saved.subtypes || [], base = baseOf(saved.item);
  for (const box of document.querySelectorAll('#subtypePanel input')) {
    box.checked = base.includes(box.value) || (typeof subtypes.includes === 'function' && subtypes.includes(box.value));
  }
  slotsOf(saved).forEach((slot, index) => Object.assign(state.slots[index], slot));
  state.lastCardItem = saved.item || '';
  state.itemOptimizeGoal =
    ITEM_OPTIMIZER_GOALS.some(
      one => one.id === saved.optimizeGoal
    )
      ? saved.optimizeGoal
      : 'dps';
  forgetOptimize();
  // refresh() drops anything the restored combination no longer allows.
}

/* ------------------------------------------------------------------ *
 * Setups, kept side by side like browser tabs                         *
 * ------------------------------------------------------------------ */

/*
 * Each tab is one saved configuration, held in this browser only. Switching
 * tabs writes the current editor into the tab you are leaving and loads the
 * one you are going to, so nothing is ever lost by clicking away.
 */
function labelForSetup(setup) {
  if (setup && setup.item) return setup.item;
  const wanted = (setup && Array.isArray(setup.slots) ? setup.slots : []).filter(slot => slot && slot.name);
  if (wanted.length) return wanted[0].name;
  return 'Empty setup';
}

const newTab = setup => ({ id: `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, setup: setup || {}, label: labelForSetup(setup) });

// Keep rejected storage untouched until the recovery button preserves its raw
// contents. Editor changes, tab switches and reset can still work in memory.
let rejectedTabs = null;

function persistTabs() {
  if (rejectedTabs !== null) return;
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify({ tabs: state.tabs, active: state.activeTab }));
  } catch (error) { /* storage unavailable — the app still works, it just forgets */ }
}

function loadTabs() {
  let stored = null, raw;                // left undefined when the storage could not be read: nothing may then be written over it
  rejectedTabs = null;
  try { raw = localStorage.getItem(TABS_KEY); stored = JSON.parse(raw || 'null'); } catch (error) { stored = null; }
  if (stored && Array.isArray(stored.tabs) && stored.tabs.length) {
    state.tabs = stored.tabs.filter(tab => tab && tab.id);
    if (state.tabs.length !== stored.tabs.length) rejectedTabs = raw;
    if (!state.tabs.length) state.tabs = [newTab({})];
    state.activeTab = state.tabs.some(tab => tab.id === stored.active) ? stored.active : state.tabs[0].id;
    return;
  }
  // Malformed JSON or an unusable envelope can also contain recoverable data.
  rejectedTabs = raw;
  // Carry over the single setup saved by earlier versions.
  let legacy = null;
  try { legacy = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (error) { legacy = null; }
  state.tabs = [newTab(legacy || {})];
  state.activeTab = state.tabs[0].id;
}

// The filter is a reading preference and survives a reload, but a stored value
// that has gone stale must never switch a kind on that the user did not ask for.
function loadFilters() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(FILTER_KEY) || 'null'); } catch (error) { saved = null; }
  if (!saved) return;
  for (const kind of Object.keys(state.filters)) {
    if (typeof saved[kind] === 'boolean') state.filters[kind] = saved[kind];
  }
}

/*
 * The artifacts you do not have are a fact about you, not about one item: one
 * list for every tab. Each tab used to hold its own (setup.artifactBlacklist);
 * the first load gathers those.
 */
function loadMissingArtifacts() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(MISSING_KEY) || 'null'); } catch (error) { saved = null; }
  if (Array.isArray(saved)) { state.artifactBlacklist = new Set(saved.filter(name => typeof name === 'string')); return; }
  state.artifactBlacklist = new Set(state.tabs.flatMap(tab => {
    const old = tab.setup && tab.setup.artifactBlacklist;
    return Array.isArray(old) ? old.filter(name => typeof name === 'string') : [];
  }));
  if (state.artifactBlacklist.size) saveMissingArtifacts();
}
function saveMissingArtifacts() {
  try { localStorage.setItem(MISSING_KEY, JSON.stringify([...state.artifactBlacklist])); } catch (error) { /* private mode */ }
}

function resumeTabSaving() {
  if (rejectedTabs === null) return;
  const recoveryKey = TABS_KEY + '/recovery';
  try {
    // Never replace a different backup, or data another tab has since changed.
    if (localStorage.getItem(TABS_KEY) !== rejectedTabs) throw Error('Saved tabs changed');
    const backup = localStorage.getItem(recoveryKey);
    if (backup !== null && backup !== rejectedTabs) throw Error('Recovery backup exists');
    if (backup === null) localStorage.setItem(recoveryKey, rejectedTabs);
    if (localStorage.getItem(recoveryKey) !== rejectedTabs
      || localStorage.getItem(TABS_KEY) !== rejectedTabs) throw Error('Backup not verified');
  } catch (error) {
    const notice = $('tabRecovery');
    if (notice) notice.querySelector('span').textContent = 'Could not preserve the original saved tabs. Saving remains paused. ';
    return;
  }
  rejectedTabs = null;
  persistTabs();
  renderTabs();
}

function renderTabs() {
  const focus = focusMark();
  drawTabs();
  focusBack(focus);
}

function drawTabs() {
  const bar = $('tabBar');
  let notice = $('tabRecovery');
  // Only what was read and refused can be backed up: a browser that keeps nothing has lost no tab.
  if (typeof rejectedTabs !== 'string') {
    if (notice) notice.remove();
  } else if (!notice) {
    notice = document.createElement('p');
    notice.id = 'tabRecovery';
    notice.className = 'note warn';
    notice.setAttribute('role', 'status');
    const message = document.createElement('span');
    message.textContent = 'Some saved tabs could not be restored. Changes stay temporary until you back up the original saved tabs and enable saving. ';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Back up original tabs and enable saving';
    button.addEventListener('click', resumeTabSaving);
    notice.append(message, button);
    bar.before(notice);
  }
  bar.replaceChildren();
  /*
   * A build sent over from Theory Crafting arrives as a group: its tabs stand
   * together in a bracket headed by the build's name, which also closes the
   * lot of them. Groups are runs of neighbours - a tab is only ever added
   * after the others - so each run gets one bracket.
   */
  let into = bar, openGroup = null;
  for (const tab of state.tabs) {
    const group = tab.group && tab.group.id ? tab.group : null;
    if (!group || !openGroup || openGroup !== group.id) {
      into = bar;
      openGroup = null;
      if (group) {
        const members = state.tabs.filter(one => one.group && one.group.id === group.id);
        const colour = GROUP_COLOURS[group.colour] ? group.colour : 'blue';
        const box = document.createElement('div');
        box.className = 'tab-group' + (group.collapsed ? ' is-collapsed' : '')
          + (members.some(one => one.id === state.activeTab) ? ' has-active' : '');
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', group.label);
        box.style.setProperty('--g', GROUP_COLOURS[colour]);
        const head = document.createElement('span');
        head.className = 'tab-group-head';
        /* The name is the fold: pressed, the group shuts down to its chip
           and opens again - the way a browser folds a tab group away. */
        head.innerHTML = `<button type="button" class="tab-group-name" data-toggle-group="${html(group.id)}"`
          + ` aria-expanded="${group.collapsed ? 'false' : 'true'}"`
          + ` title="${group.collapsed ? 'Show' : 'Fold away'} the tabs of ${html(group.label)}">`
          + `<span class="tab-group-label">${html(group.label)}</span>`
          + `<span class="tab-group-count">${members.length}</span></button>`
          + `<button type="button" class="tab-group-sum" data-total-group="${html(group.id)}"`
          + ` aria-expanded="${state.openTotal === group.id ? 'true' : 'false'}"`
          + ` title="What ${html(group.label)} takes in all">${dustIcon('Red')}Total</button>`
          + `<button type="button" class="tab-group-edit" data-edit-group="${html(group.id)}"`
          + ` aria-expanded="${state.editingGroup === group.id ? 'true' : 'false'}"`
          + ` title="Rename or recolour ${html(group.label)}" aria-label="Rename or recolour ${html(group.label)}">✎</button>`
          + `<span class="tab-group-close" data-close-group="${html(group.id)}" role="button"`
          + ` title="Close every tab of ${html(group.label)}" aria-label="Close every tab of ${html(group.label)}">×</span>`;
        box.append(head);
        if (state.editingGroup === group.id) box.append(groupMenu(group, colour));
        if (state.openTotal === group.id) box.append(groupTotal(group));
        bar.append(box);
        into = box;
        openGroup = group.id;
      }
    }
    if (tab.group && tab.group.collapsed) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `tab${tab.id === state.activeTab ? ' active' : ''}`;
    button.dataset.tab = tab.id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(tab.id === state.activeTab));
    if (state.tabs.length > 1) button.setAttribute('aria-keyshortcuts', 'Delete');
    button.title = tab.label;
    button.innerHTML = `${typeof Roster !== 'undefined' ? Roster.tabLook('enchant', tab.id) : ''}${tabArt(tab)}<span class="tab-label">${html(tab.label)}</span>${state.tabs.length > 1 ? `<span class="tab-close" data-close="${html(tab.id)}" role="button" aria-label="Close ${html(tab.label)}">×</span>` : ''}`;
    into.append(button);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'tab-add';
  add.id = 'tabAdd';
  add.title = 'Start another setup';
  add.setAttribute('aria-label', 'New setup');
  add.append('New');
  bar.append(add);
  // Which of the shared characters (roster.js) this setup belongs to.
  if (typeof Roster !== 'undefined') {
    if (!setupPicker) {
      // A tab wears its character's look: it is drawn again when a character changes.
      Roster.store().subscribe(() => renderTabs());
      setupPicker = Roster.picker(document, 'enchant', {
        current: () => state.activeTab,
        go: id => {
          if (!state.tabs.some(tab => tab.id === id)) return false;
          switchTab(id);
          return true;
        },
        make: true
      });
    }
    setupPicker.refresh();
    // Beside the title, where ten tabs cannot push it onto a line of its own.
    const head = $('pageEnchant').querySelector('.masthead-row');
    if (setupPicker.element.parentNode !== head) head.append(setupPicker.element);
    if (!setupGear) {
      setupGear = document.createElement('span');
      setupGear.className = 'roster-gear-pick';
      setupGear.addEventListener('click', event => {
        const button = event.target.closest('[data-gear]');
        const field = $('awakenedItem');
        if (!button || !field) return;
        field.value = button.dataset.gear;
        onFieldChange(field);
      });
      Roster.store().subscribe(fillSetupGear);
    }
    fillSetupGear();
    if (setupGear.parentNode !== head) setupPicker.element.before(setupGear);
  }
}

/* The item of a tab, as itself: a build of four reads as weapon, ability, armor and ring. */
function tabArt(tab) {
  const name = tab.setup && tab.setup.item;
  return name && state.itemArt ? itemArt(name, null, 16, 'tab-art') : '';
}

let setupPicker = null;
let setupGear = null;

/*
 * The items the character's Theory Crafting build wears, beside the picker:
 * one press puts that item in the calculator, so enchanting what you wear is
 * not a search for something you already chose once.
 */
function fillSetupGear() {
  if (!setupGear) return;
  if (wall && !wall.hidden) renderWallMine();
  const one = Roster.store().linkedTo('enchant', state.activeTab);
  // Only what the calculator can enchant: an item its list does not hold would open on an empty card.
  const names = one ? Roster.HANDS.map(hand => one.gear && one.gear[hand]).filter(name => name && resolveItem(name)) : [];
  // The wall shows the same four, larger.
  setupGear.hidden = !names.length || Boolean(wall && !wall.hidden);
  setupGear.innerHTML = names.length ? '<span class="roster-gear-say">Its gear</span>' + names.map(name =>
    `<button type="button" class="roster-gear-item" data-gear="${html(name)}" title="${html('Enchant ' + name)}" aria-label="${html('Enchant ' + name)}">`
    + (itemArt(name, null, 22, 'roster-gear-art') || html(name.slice(0, 2))) + '</button>').join('') : '';
}

/* A character opened from the Characters page: its own tab, or a new one for it. */
function openWantedSetup() {
  if (typeof Roster === 'undefined') return;
  Roster.openWanted('enchant', {
    exists: id => state.tabs.some(tab => tab.id === id),
    go: id => switchTab(id),
    make: () => { addTab(); return state.activeTab; }
  });
}

/*
 * Switching tab replaces everything on screen at once, which without a
 * transition is indistinguishable from a glitch. The work area steps aside in
 * the direction of travel — a tab to the right leaves towards the left — and
 * the new setup arrives from the other side.
 *
 * The swap itself is deferred until the old content has gone, for the same
 * reason the artifact table and the build plan never share the layout: two
 * states visible at once is what reads as broken.
 */
const TAB_SWAP_MS = 190;

/*
 * The arrival a tab click has promised and not yet delivered. Until it runs
 * the strip says one tab and the editor shows another, so nothing may be
 * saved (saveSetup) and anything that opens, closes or resets tabs delivers
 * it first: a second click inside the 190 ms used to write the first tab's
 * setup into the second.
 */
let pendingSwap = null;
function finishTabSwap() {
  if (!pendingSwap) return;
  clearTimeout(state.tabTimer);
  pendingSwap();
}

function switchTab(id) {
  if (id === state.activeTab) return;
  const target = state.tabs.find(tab => tab.id === id);
  if (!target) return;
  if (target.group && target.group.collapsed) {
    for (const tab of state.tabs) if (tab.group && tab.group.id === target.group.id) tab.group.collapsed = false;
  }

  const layout = document.querySelector('.layout');
  const from = state.tabs.findIndex(tab => tab.id === state.activeTab);
  const to = state.tabs.findIndex(tab => tab.id === id);
  layout.style.setProperty('--dir', to > from ? '1' : '-1');

  saveSetup();                 // bank the tab we are leaving
  state.tabSwappedAt = Date.now();
  state.activeTab = id;
  persistTabs();               // the tab strip highlights the new one at once
  renderTabs();

  clearTimeout(state.tabTimer);
  layout.classList.remove('tab-entering');
  layout.classList.add('tab-leaving');
  state.tabPending = true;
  pendingSwap = () => {
    pendingSwap = null;
    state.tabPending = false;
    state.loadingTab = true;   // stop applySetup's edits from writing back
    applySetup(target.setup);
    state.loadingTab = false;
    clearResults();
    refresh();
    layout.classList.remove('tab-leaving');
    layout.classList.add('tab-entering');
    state.tabTimer = setTimeout(() => layout.classList.remove('tab-entering'), 30);
  };
  state.tabTimer = setTimeout(pendingSwap, TAB_SWAP_MS);
}

function addTab() {
  finishTabSwap();
  saveSetup();
  const tab = newTab({});
  state.tabs.push(tab);
  state.activeTab = tab.id;
  state.loadingTab = true;
  applySetup({});
  state.loadingTab = false;
  clearResults();
  refresh();
  persistTabs();
  focusWallSearch();
}

function closeTab(id) {
  finishTabSwap();
  const index = state.tabs.findIndex(tab => tab.id === id);
  if (index < 0 || state.tabs.length < 2) return;
  const wasActive = state.tabs[index].id === state.activeTab;
  state.tabs.splice(index, 1);
  if (wasActive) {
    const next = state.tabs[Math.min(index, state.tabs.length - 1)];
    state.activeTab = next.id;
    state.loadingTab = true;
    applySetup(next.setup);
    state.loadingTab = false;
    clearResults();
  }
  refresh();
  persistTabs();
  renderTabs();
}

/*
 * A group's own colours: the page's accent and five more from the same
 * palette the rest of the site already speaks in, so a group never reads as
 * a warning or a tier it is not.
 */
const GROUP_COLOURS = {
  blue: '#79c5e8', gold: '#ffcb70', green: '#86d98e',
  purple: '#c79bf0', rose: '#ff9c8a', grey: '#9aa4ba'
};

/* The small panel a group is renamed and recoloured in. */
function groupMenu(group, colour) {
  const menu = document.createElement('div');
  menu.className = 'tab-group-menu';
  menu.dataset.groupMenu = group.id;
  menu.innerHTML = `<label class="tab-group-field"><span>Name</span>`
    + `<input type="text" maxlength="60" data-group-name="${html(group.id)}" value="${html(group.label)}"></label>`
    + `<div class="tab-group-swatches" role="group" aria-label="Group colour">`
    + Object.entries(GROUP_COLOURS).map(([name, value]) =>
      `<button type="button" class="tab-group-swatch${name === colour ? ' is-on' : ''}" data-group-colour="${name}"`
      + ` data-group="${html(group.id)}" style="--swatch:${value}" aria-pressed="${name === colour}"`
      + ` title="${name}" aria-label="${name}"></button>`).join('')
    + `</div>`;
  return menu;
}

/*
 * What the whole build takes: one row per item and the sums under them. Each
 * item is planned as its own tab plans it, one after the other between two
 * frames, and kept until its setup or the artifacts you may use change.
 */
const groupPlans = new Map();
const planKey = setup => JSON.stringify([setup.item, setup.rarity, setup.type, setup.dust, setup.subtypes || [], setup.slots, setup.tiers,
  state.filters, [...blacklistedArtifacts()].sort()]);
const groupTabs = id => state.tabs.filter(tab => tab.group && tab.group.id === id);
const setupOf = tab => tab.setup || {};
let totalRun = 0, totalAsked = '';

async function planSetup(setup, options) {
  const config = configOf(setup);
  const { missing, overloaded, ready } = whatIsMissing(config);
  if (!ready) return { why: overloaded ? 'needs more slots' : config.slots ? 'nothing wanted' : `needs ${missing[0]}` };
  const goals = [config.desired, ...config.goals].filter(Boolean);
  const { artifacts, unreachable } = planInputs(goals);
  if (unreachable.length) return { why: `needs ${unreachable[0].via}` };
  const plan = await EnchantEngine.planGoalsAsync(state.data, config, goals, Object.assign({ artifacts }, options));
  if (!plan) return null;                                  // no longer asked for
  return plan.feasible ? { needs: plan.needs, rerolls: plan.rerolls, own: config.dust } : { why: 'no order works' };
}

async function runGroupTotal(id) {
  const asked = groupTabs(id).map(tab => planKey(setupOf(tab))).join();
  if (asked === totalAsked) return;
  totalAsked = asked;
  const run = ++totalRun;
  const cancelled = () => run !== totalRun || state.openTotal !== id || document.body.dataset.page !== 'enchant';
  const breathe = budgetedYield(12);
  if (groupPlans.size > 60) groupPlans.clear();
  await yieldToUi();
  for (const tab of groupTabs(id)) {
    const key = planKey(setupOf(tab));
    if (groupPlans.has(key)) continue;
    const answer = cancelled() ? null : await planSetup(setupOf(tab), { breathe, cancelled });
    if (!answer) { if (run === totalRun) totalAsked = ''; return; }
    groupPlans.set(key, answer);
    const box = $('tabBar').querySelector('[data-group-total]');
    if (box) box.innerHTML = groupTotalRows(id);
  }
}

function groupTotalRows(id) {
  const sum = { needs: { dust: new Map(), artifacts: new Map() }, rerolls: 0 };
  let waiting = 0, counted = 0;
  const add = (into, from) => { for (const [name, amount] of from) into.set(name, (into.get(name) || 0) + amount); };
  const rows = groupTabs(id).map(tab => {
    const plan = groupPlans.get(planKey(setupOf(tab)));
    if (!plan) waiting++;
    else if (plan.needs) { counted++; add(sum.needs.dust, plan.needs.dust); add(sum.needs.artifacts, plan.needs.artifacts); sum.rerolls += plan.rerolls; }
    const figures = !plan ? '<span class="total-why">…</span>'
      : !plan.needs ? `<span class="total-why">${html(plan.why)}</span>`
        : [...plan.needs.dust].sort((a, b) => (b[0] === plan.own) - (a[0] === plan.own))
          .map(([type, amount]) => `<span>${dustIcon(type)}${count(amount)}</span>`).join('');
    return `<button type="button" class="total-row${tab.id === state.activeTab ? ' is-on' : ''}" data-tab="${html(tab.id)}" title="${html(`Open ${tab.label}`)}">`
      + `<span class="total-art">${itemArt(setupOf(tab).item, null, 24, 'total-pic')}</span><b>${html(tab.label)}</b>`
      + `<span class="total-dust">${figures}</span>`
      + `<span class="total-rolls">${plan && plan.needs ? plural(count(plan.rerolls), 'reroll') : ''}</span></button>`;
  }).join('');
  const total = waiting ? '<p class="total-sum total-why">Adding up…</p>'
    : counted ? `<div class="total-sum">${needsHtml(sum.needs, sum.rerolls, '')}</div>` : '';
  return rows + total;
}

function groupTotal(group) {
  const box = document.createElement('div');
  box.className = 'tab-group-menu group-total';
  box.dataset.groupTotal = group.id;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', `What ${group.label} takes, on average`);
  box.innerHTML = groupTotalRows(group.id);
  runGroupTotal(group.id);
  return box;
}

/* Every tab of a group carries its own copy of the group, so a change is
   written into each of them and kept with the tabs. */
function updateGroup(id, patch) {
  let changed = false;
  for (const tab of state.tabs) {
    if (tab.group && tab.group.id === id) { Object.assign(tab.group, patch); changed = true; }
  }
  if (!changed) return;
  persistTabs();
  renderTabs();
}

/*
 * Folded away, a group is its chip alone. Folding the group the editor is
 * showing moves the editor to the nearest tab that can still be seen outside
 * it, so what is on the screen is never a tab that cannot be seen; with none,
 * the group folds and its chip stays lit as the one being worked on.
 */
function toggleGroup(id) {
  const member = state.tabs.find(tab => tab.group && tab.group.id === id);
  if (!member) return;
  const folding = !member.group.collapsed;
  if (folding && member.group && state.tabs.some(tab => tab.id === state.activeTab
    && tab.group && tab.group.id === id)) {
    const at = state.tabs.findIndex(tab => tab.id === state.activeTab);
    /* Only a tab that can already be seen: one inside another folded group
       would unfold that group on arrival, so folding one build opened the
       other - which is the opposite of what was asked. */
    const outside = state.tabs
      .map((tab, index) => ({ tab, index }))
      .filter(one => !(one.tab.group && (one.tab.group.id === id || one.tab.group.collapsed)))
      .sort((a, b) => Math.abs(a.index - at) - Math.abs(b.index - at))[0];
    if (outside) {
      updateGroup(id, { collapsed: true });
      switchTab(outside.tab.id);
      return;
    }
  }
  updateGroup(id, { collapsed: folding });
}

/* Every tab of one sent build at once. The strip is never left empty: if the
   group was all there was, an empty setup takes its place. */
function closeGroup(id) {
  finishTabSwap();
  const leaving = state.tabs.filter(tab => tab.group && tab.group.id === id);
  if (!leaving.length) return;
  const wasActive = leaving.some(tab => tab.id === state.activeTab);
  const at = state.tabs.findIndex(tab => tab.group && tab.group.id === id);
  state.tabs = state.tabs.filter(tab => !(tab.group && tab.group.id === id));
  if (!state.tabs.length) state.tabs = [newTab({})];
  if (wasActive) {
    const next = state.tabs[Math.min(at, state.tabs.length - 1)];
    state.activeTab = next.id;
    state.loadingTab = true;
    applySetup(next.setup);
    state.loadingTab = false;
    clearResults();
  }
  refresh();
  persistTabs();
  renderTabs();
}

function clearItem() {
  forgetOptimize();
  $('awakenedItem').value = '';
  $('rarity').value = '';
  $('itemType').value = '';
  $('dustType').value = '';
  for (const box of document.querySelectorAll('#subtypePanel input')) box.checked = false;
  state.slots.forEach(emptySlot);
  state.lastCardItem = null;
  clearResults();
  refresh();
  focusWallSearch();
}
/* Nothing chosen: the typing starts on the search. A finger would only get the keyboard over the items. */
function focusWallSearch() {
  if (wall && !wall.hidden && !window.matchMedia('(hover: none)').matches) $('wallSearch').focus();
}

function clearResults() {
  clearTimeout(state.calcTimer);
  state.lastResults = null;
  for (const id of RESULT_CARDS) {
    const card = $(id);
    clearTimeout(card.swapTimer);
    clearTimeout(card.revealTimer);
    card.classList.remove('entering', 'leaving');
  }
  $('artifactCard').hidden = false;
  $('summary').hidden = true;
  $('planCard').hidden = true;
  $('auditCard').hidden = true;
  $('progressBar').style.width = '0%';
  $('results').tBodies[0].innerHTML = '<tr><td colspan="6" class="empty">Choose an item, a rarity, and what you want on it.</td></tr>';
}

// Wipes every tab, unless rejected storage is still awaiting recovery.
function resetSetup() {
  finishTabSwap();
  state.tabs = [newTab({})];
  state.activeTab = state.tabs[0].id;
  state.loadingTab = true;
  applySetup({});
  state.loadingTab = false;
  clearResults();
  renderTabs();
  refresh();
  if (rejectedTabs !== null) return;
  try {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(TABS_KEY);
  } catch (error) { /* nothing to clear */ }
}

function chooseItem(name) {
  const field = $('awakenedItem');
  field.value = name;
  onFieldChange(field);
  // What asked for the item is gone from the page: the next question takes the focus.
  setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = $('rarityKeys').querySelector('button');
    if (isFocusable(next)) next.focus();
  }, 0);
}

function onFieldChange(element) {
  forgetOptimize();
  // Naming the item settles its slot, its dust and its alien base. Whatever
  // could not be worked out is left exactly as the user had it.
  if (element.id === 'awakenedItem') {
    const resolved = resolveItem(element.value);
    // The number of slots belongs to the copy in your hands, not to the item,
    // so carrying it over from the previous item would be a guess. Clear it.
    if (element.value !== state.lastCardItem) $('rarity').value = '';
    if (resolved) {
      state.lastResolved = resolved;
      if (resolved.name && resolved.name !== element.value) element.value = resolved.name;
      // Fill in what the item settles, and clear what it does not: leaving a
      // value from a previous item would look deduced when it is not.
      $('itemType').value = resolved.type || '';
      $('dustType').value = resolved.dust || '';
      for (const box of $('subtypePanel').querySelectorAll('input')) {
        box.checked = resolved.special === box.value;
      }
    } else if (!element.value) {
      state.lastResolved = null;
    }
  }
  refresh();
}


/*
 * One base of item artwork: the index's sheet, and nothing else.
 *
 * There used to be two sets here and neither knew about the other, so a folder
 * of downloaded wiki renders was folded into the pieces the last update
 * shipped, and the join was written out at length because it was fiddly. Both
 * are gone. The index cuts every object out of the installed client onto one
 * sheet; this page reads a name to rectangle projection of it, the bench reads
 * the same, and the picture of an item is the same picture wherever the site
 * draws it. An update needs no work at all: rebuild the index and its items
 * arrive wearing the art the client came with.
 */

/*
 * Reading that index also settles which client the data was read from, which
 * the status line wants and has no other cheap way to learn. Kept here so
 * that the line costs no fetch of its own. The day of that client comes
 * first: the notes carry the day their season began, and a fix shipped two
 * weeks later is in the data all the same (the Index says the same day).
 */
function newsMadeOn(index) {
  if (!index) return null;
  return index.made || (index.notes && index.notes.date) || null;
}

/*
 * The way into What's New says which update it opens on, in the update's own
 * words - so it is never last season's title on this season's page.
 */
function dressNewsBell(index) {
  const bell = document.querySelector('.news-bell');
  const notes = index && index.notes;
  if (!bell || !notes) return;
  const text = bell.querySelector('.news-bell-text'), kick = bell.querySelector('.news-bell-kick');
  if (text && notes.title) text.textContent = notes.title;
  if (kick && notes.subtitle) kick.textContent = notes.subtitle.split(' — ')[0];
  const art = bell.querySelector('.news-bell-art');
  if (art) art.replaceChildren(...newsFaces(index).map(one => {
    const pic = document.createElement('span'), zoom = 24 / Math.max(one.tile, one.height);
    const url = (BUNDLE && BUNDLE.whatsNew && BUNDLE.whatsNew.art && BUNDLE.whatsNew.art[one.file]) || 'assets/whats-new/' + one.file;
    pic.style.cssText = 'width:' + one.tile * zoom + 'px;height:' + one.height * zoom + 'px;background-size:' + one.tile * one.frames * zoom + 'px 100%';
    pic.style.backgroundImage = 'url("' + url + '")';
    return pic;
  }));
}

/* Three pictures of what the update brought: a piece of gear of each kind first, then whatever else it has. No picture twice. */
function newsFaces(index) {
  const drawers = (index && index.drawers) || {}, found = [], seen = new Set();
  const kinds = ['weapons', 'abilities', 'armour', 'rings', 'skins', 'equipment', 'places'];
  const lists = kinds.map(kind => ((drawers[kind] && drawers[kind].added) || [])
    .map(one => one && one.sprite && one.sprite.clips && one.sprite.clips.stand)
    .filter(clip => clip && clip.file && clip.tile > 0 && clip.height > 0 && clip.frames > 0));
  for (let turn = 0; found.length < 3 && lists.some(list => list.length > turn); turn++) {
    for (const list of lists) {
      const clip = list[turn];
      if (!clip || seen.has(clip.file) || found.length === 3) continue;
      seen.add(clip.file); found.push(clip);
    }
  }
  return found;
}

/*
 * The free voucher on the way in. The note beside the bell glows until it has
 * been opened once (remembered in this browser); opening it shows the code,
 * to copy, and what it gives. Each reward that the Index holds shows its card
 * on hover and opens its record on click. The voucher before it is shown
 * below the code, dimmed, so whoever copied that one sees this code is not it.
 * To retire the voucher, delete the note from index.html (or empty VOUCHER.code).
 */
const VOUCHER = {
  id: 'happy-halloween-2',
  code: '', // SPOOKYREALM ran out with the 2026-11-03 update.
  title: 'Happy Halloween 2',
  previous: { id: 'happy-halloween-1', code: 'HALLOWEEN2026', title: 'Happy Halloween 1' },
  rewards: [
    ['Halloween Mystery Bag', 3], ['Candy of Extreme Wisdom', 1], ['Candy of Extreme Life', 1],
    ['Candy of Extreme Mana', 1], ['Candy of Extreme Vitality', 1], ['Droplet of Bloody Ambrosia', 1]
  ]
};
/*
 * The served Index, asked for once however many pages want it at the same time
 * (the voucher and the Index page each read it; ROT-C-05). A failed read is
 * forgotten, so a later ask tries again.
 */
function sharedIndexText() {
  const shared = window.ROTMG_SHARED_DATA || (window.ROTMG_SHARED_DATA = {});
  const requests = shared.requests || (shared.requests = {});
  const url = 'assets/index/index.json';
  if (!requests[url]) {
    const asked = requests[url] = readCounted(url, { cache: 'no-cache' });
    asked.catch(() => { if (requests[url] === asked) delete requests[url]; });
  }
  return requests[url];
}
window.sharedIndexText = sharedIndexText;
let voucherRecords = null;
function voucherIndex() {
  if (voucherRecords) return voucherRecords;
  voucherRecords = (async () => {
    const shared = window.ROTMG_SHARED_DATA || (window.ROTMG_SHARED_DATA = {});
    let said = shared.index || null;
    if (!said) {
      let raw = BUNDLE && BUNDLE.sources && BUNDLE.sources.indexText;
      if (!raw) raw = await sharedIndexText().catch(() => '');
      if (!raw) return new Map();
      said = JSON.parse(raw);
      shared.index = said;
    }
    const wanted = new Set(VOUCHER.rewards.map(r => 'item:' + r[0]));
    const found = new Map();
    for (const one of said.records) if (wanted.has(one.id)) found.set(one.id, one);
    await ensureItemArt();
    return found;
  })().catch(() => new Map());
  return voucherRecords;
}
function voucherArt(one, side) {
  if (!one || !one.art || !state.itemArt) return '';
  const [x, y, w, h] = one.art, zoom = side / Math.max(w, h), sheet = state.itemArt.sheet;
  return '<span class="ix-cell"><span class="ix-art" style="' + (window.RealmOutline ? 'filter:' + window.RealmOutline.filter(zoom) + ';' : '') + 'width:' + w * zoom + 'px;height:' + h * zoom
    + 'px;background-image:var(--ix-sheet,var(--sheet));background-size:' + sheet.wide * zoom + 'px ' + sheet.tall * zoom
    + 'px;background-position:' + -x * zoom + 'px ' + -y * zoom + 'px"></span></span>';
}
function initVoucher() {
  const note = document.getElementById('voucherNote');
  if (!note || !VOUCHER.code) return;
  const key = 'voucher-seen-' + VOUCHER.id;
  const copiedKey = 'voucher-copied-' + VOUCHER.id;
  const wasCopied = () => { try { return localStorage.getItem(copiedKey) === '1'; } catch (_) { return false; } };
  const seen = () => { try { return localStorage.getItem(key) === '1'; } catch (_) { return false; } };
  const prev = VOUCHER.previous;
  const prevCopied = () => { try { return !!prev && localStorage.getItem('voucher-copied-' + prev.id) === '1'; } catch (_) { return false; } };
  note.hidden = false;
  note.classList.toggle('is-new', !seen());
  note.classList.toggle('is-copied', wasCopied());
  const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let veil = null, tip = null, records = new Map();

  const hideTip = () => { if (tip) tip.hidden = true; };
  const showTip = from => {
    const one = records.get('item:' + from.dataset.name);
    if (!one) return;
    if (!tip) { tip = document.createElement('div'); tip.className = 'voucher-tip'; tip.hidden = true; document.body.appendChild(tip); }
    const about = String(one.about || '').replace(/\\n|\n/g, ' ').replace(/\s+/g, ' ').trim();
    const facts = (one.does || []).map(d => d.join(': ')).join(' · ');
    tip.innerHTML = voucherArt(one, 48) + '<div><p class="k">' + esc(one.family || 'Consumable') + '</p><b>' + esc(one.said || one.name) + '</b>'
      + (about ? '<p class="d">' + esc(about) + '</p>' : '') + (facts ? '<p class="f">' + esc(facts) + '</p>' : '') + '</div>';
    tip.hidden = false;
    const at = from.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, at.left + at.width / 2 - w / 2)) + 'px';
    tip.style.top = (at.bottom + 8 + h < innerHeight ? at.bottom + 8 : Math.max(8, at.top - 8 - h)) + 'px';
  };

  const close = () => { hideTip(); if (veil) veil.hidden = true; note.focus(); };
  const copy = async button => {
    let ok = false;
    try { await navigator.clipboard.writeText(VOUCHER.code); ok = true; } catch (_) {
      const range = document.createRange();
      range.selectNodeContents(veil.querySelector('code'));
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
      try { ok = document.execCommand('copy'); } catch (__) { /* the code stays selected for ctrl+C */ }
    }
    button.textContent = RealmI18n.t(ok ? 'voucher.copied' : 'voucher.press');
    button.classList.toggle('is-done', ok);
    if (ok) { button.classList.add('is-spent'); note.classList.add('is-copied'); try { localStorage.setItem(copiedKey, '1'); } catch (_) { /* greyed for this visit only */ } }
    setTimeout(() => { button.textContent = RealmI18n.t('voucher.copy'); button.classList.remove('is-done'); }, 1800);
  };
  const build = () => {
    veil = document.createElement('div');
    veil.className = 'voucher-veil'; veil.hidden = true;
    veil.innerHTML = '<div class="voucher-panel" role="dialog" aria-modal="true" aria-labelledby="voucherTitle">'
      + '<button type="button" class="voucher-x" aria-label="' + esc(RealmI18n.t('voucher.close')) + '">×</button>'
      + '<h2 id="voucherTitle">' + esc(VOUCHER.title) + (prev ? ' <span class="voucher-new">' + esc(RealmI18n.t('voucher.new')) + '</span>' : '') + '</h2>'
      + '<p>' + esc(RealmI18n.t('voucher.intro')) + '</p>'
      + '<div class="voucher-code"><code>' + esc(VOUCHER.code) + '</code><button type="button" class="voucher-copy">' + esc(RealmI18n.t('voucher.copy')) + '</button></div>'
      + (prev ? '<div class="voucher-old"><span class="voucher-old-k">' + esc(RealmI18n.t('voucher.previous')) + ' · ' + esc(prev.title) + '</span>'
        + '<code>' + esc(prev.code) + '</code>' + (prevCopied() ? '<span class="voucher-old-done">' + esc(RealmI18n.t('voucher.copied')) + '</span>'
        + '<p>' + esc(RealmI18n.t('voucher.previousCopied')) + '</p>' : '') + '</div>' : '')
      + '<h3>' + esc(RealmI18n.t('voucher.rewards')) + '</h3><div class="voucher-rewards">' + VOUCHER.rewards.map(([name, n]) =>
        '<button type="button" class="voucher-reward" data-name="' + esc(name) + '"><span class="voucher-art"></span><span>' + esc(name) + ' <b>×' + n + '</b></span></button>').join('') + '</div>'
      + '<p class="voucher-how">' + esc(RealmI18n.t('voucher.how')) + '</p></div>';
    if (wasCopied()) veil.querySelector('.voucher-copy').classList.add('is-spent');
    document.body.appendChild(veil);
    veil.addEventListener('click', event => {
      if (event.target === veil || event.target.closest('.voucher-x')) return close();
      const button = event.target.closest('.voucher-copy');
      if (button) return copy(button);
      const reward = event.target.closest('.voucher-reward.has-card');
      if (reward) { close(); location.hash = RealmRoutes.indexHash('item:' + reward.dataset.name); routeFromHash(); }
    });
    veil.addEventListener('mouseover', event => { const r = event.target.closest('.voucher-reward'); if (r && !r.contains(event.relatedTarget)) showTip(r); });
    veil.addEventListener('mouseout', event => { const r = event.target.closest('.voucher-reward'); if (r && !r.contains(event.relatedTarget)) hideTip(); });
    veil.addEventListener('focusin', event => { const r = event.target.closest('.voucher-reward'); if (r) showTip(r); });
    veil.addEventListener('focusout', hideTip);
    veil.addEventListener('scroll', hideTip, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && veil && !veil.hidden) close(); });
  };
  /* What the Index holds of each reward: its picture now, its card on hover. */
  const dress = () => voucherIndex().then(found => {
    records = found;
    veil.querySelectorAll('.voucher-reward').forEach(button => {
      const one = found.get('item:' + button.dataset.name);
      if (!one) return;
      button.querySelector('.voucher-art').innerHTML = voucherArt(one, 40);
      button.classList.add('has-card');
    });
  });

  note.addEventListener('click', () => {
    if (!veil) { build(); dress(); }
    veil.hidden = false;
    veil.querySelector('.voucher-copy').focus();
    note.classList.remove('is-new');
    try { localStorage.setItem(key, '1'); } catch (_) { /* it simply glows again next visit */ }
  });
}

async function loadUpdateMade() {
  if (BUNDLE) {
    // The served page carries the headline alone (tools/build-standalone.js); the kept copy, the whole of it.
    const news = (BUNDLE.whatsNew || {}).bell || (BUNDLE.whatsNew || {}).index;
    state.updateMade = newsMadeOn(news);
    dressNewsBell(news);
    return;
  }
  try {
    const news = await fetch('assets/whats-new/index.json', { cache: 'no-cache' }).then(response => response.ok ? response.json() : Promise.reject(new Error('HTTP ' + response.status)));
    state.updateMade = newsMadeOn(news);
    dressNewsBell(news);
  } catch (error) {
    /* only the date line loses, and it says nothing rather than a wrong one */
  }
}

// The calculator and Index share this embedded sheet in inherited CSS variables.
// Keep one resource for the document; revoking it on picker close breaks reuse.
let indexSheetStyle = null;
function indexSheetStyleUrl() {
  if (indexSheetStyle) return indexSheetStyle;
  const source = (BUNDLE && BUNDLE.indexSheet) || 'assets/index/sheet.png';
  if (!source.startsWith('data:image/png;base64,')) return source;
  try {
    const binary = atob(source.slice('data:image/png;base64,'.length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    indexSheetStyle = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    return indexSheetStyle;
  } catch (_) {
    return source;
  }
}

let itemArtLoading = null;
function ensureItemArt() {
  if (state.itemArt) return Promise.resolve(state.itemArt);
  if (itemArtLoading) return itemArtLoading;

  // The sheet's address, once, for every picture on the calculator to point at.
  document.documentElement.style.setProperty('--sheet',
    'url(' + indexSheetStyleUrl() + ')');

  if (BUNDLE && BUNDLE.itemArt) {
    state.itemArt = BUNDLE.itemArt;
    return Promise.resolve(state.itemArt);
  }

  itemArtLoading = fetch('assets/index/item-art.json', { cache: 'no-cache' })
    .then(response => response.ok ? response.json() : Promise.reject(new Error('HTTP ' + response.status)))
    .then(art => {
      state.itemArt = art;
      // The sheet these rectangles were cut for, never a cached one from another build.
      const mark = !(BUNDLE && BUNDLE.indexSheet) && (art.from && art.from.build ? art.from.build + '-' : '') + (art.built || '');
      if (mark) document.documentElement.style.setProperty('--sheet', 'url(assets/index/sheet.png?v=' + encodeURIComponent(mark) + ')');
      return art;
    })
    .catch(() => { state.itemArtFailed = true; itemArtLoading = null; return null; });

  return itemArtLoading;
}


/* ------------------------------------------------------------------ *
 * Which client these numbers came from                                *
 * ------------------------------------------------------------------ *
 * tools/read-client.js reads an installed game client and writes what
 * it found to data/client-changes.txt, newest reading first. All the
 * page takes from it is the head of that first line: when the client
 * was last read, and which build it was. That is the whole of what a
 * player needs — how old these odds are, and against what.
 *
 * There is no friendlier version number to show. DECA ships the client
 * with Unity's application version left empty, so the build id is the
 * only thing that names one build apart from another.
 */
async function readChanges() {
  if (BUNDLE) return BUNDLE.changes || '';
  try {
    const response = await fetch(ROOT + 'client-changes.txt');
    return response.ok ? await response.text() : '';
  } catch (error) {
    return '';   // opened from disk, or never recorded; the line says so
  }
}

// "## 2026-08-23 — build 9476…"
function parseChanges(text) {
  const head = /^##\s*(\S+)\s+—\s+build\s+(\S+)/m.exec(text || '');
  return head ? { date: head[1], build: head[2] } : null;
}

// "2026-08-23" as a player would read it.
function newsDate(iso) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!parts) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(parts[3])} ${months[Number(parts[2]) - 1]} ${parts[1]}`;
}

/*
 * How old the news is, and how old the numbers are.
 *
 * Two different dates, and the line used to carry only the second of them
 * with a build id after it - so a visitor reading "client of 23 Aug" had
 * no way to tell whether the site knew about the update that shipped on
 * the first of September, and the build id, which is the one thing here
 * that means nothing to anybody, had the most room. The build has gone to
 * the tooltip and the update the data has been brought up to is on the
 * line instead.
 *
 * Both dates rather than the newer of the two, because they are not
 * interchangeable: the update date says which patch the items and the
 * notes cover, the client date says when the enchanting odds themselves
 * were last read out of a client, and showing only the newer would claim
 * the odds are as fresh as the news.
 */
function renderClientNews(reading) {
  const line = $('status');
  const made = state.updateMade;
  if (!reading) {
    line.textContent = made
      ? `Game data · update of ${newsDate(made)}`
      : 'Game data from the enchantment documents';
    line.title = 'No game client has been read against these numbers yet.';
    return;
  }
  /*
   * The update, and only the update. The client reading and its build id
   * are what the numbers were taken from rather than what they are about,
   * and neither means anything to anyone reading the page - so both live in
   * the tooltip, where the one person who wants them can find them.
   */
  line.textContent = made
    ? `Game data · update of ${newsDate(made)}`
    : `Game data · client of ${newsDate(reading.date)}`;
  line.title = (made ? `The items and the notes cover the update of ${newsDate(made)}. ` : '')
    + `The enchanting odds were read from an installed RotMG client of `
    + `${newsDate(reading.date)}, build ${reading.build}.`;
}
async function readSources() {
  if (BUNDLE) return BUNDLE.sources;
  const [clientModText, clientArtifactText, clientItemText, awakenText] = await Promise.all([
    fetch(ROOT + ['Enchantment documents', 'client-enchantments.txt'].map(esc).join('/')).then(response => response.ok ? response.text() : Promise.reject(new Error('HTTP ' + response.status))),
    fetch(ROOT + ['Artifacts', 'client-artifacts.txt'].map(esc).join('/')).then(response => response.ok ? response.text() : Promise.reject(new Error('HTTP ' + response.status))),
    fetch(ROOT + ['Items', 'client-items.txt'].map(esc).join('/')).then(response => response.ok ? response.text() : Promise.reject(new Error('HTTP ' + response.status))),
    fetch(ROOT + ['Awakened Items', 'awakenedItems.txt'].map(esc).join('/')).then(response => response.ok ? response.text() : Promise.reject(new Error('HTTP ' + response.status)))
  ]);
  return { clientModText, clientArtifactText, clientItemText, awakenText };
}

/*
 * When the page is being served (GitHub Pages, a local server), offer the
 * single-file copy sitting next to it so visitors can keep it. Opened from
 * disk there is nothing to offer: the file they have already is that copy.
 */
// GPL-3.0 §5(a) asks a modified work to carry a notice that it was changed and
// "a relevant date". The date comes from the build; it identifies the version,
// not the author — the licence never requires naming yourself.
/*
 * The licence notice, wherever it is still shown. The calculator no longer
 * carries one - the way in does, once, for the whole site.
 */
function renderModifiedDate() {
  const when = BUNDLE && BUNDLE.built ? ` on ${BUNDLE.built}` : '';
  for (const id of ['modifiedOn', 'modifiedOnHome']) {
    const node = document.getElementById(id);
    if (node) node.textContent = when;
  }
}

/*
 * Saying something back.
 *
 * A page like this only hears what is wrong with it if there is a way to say
 * so from inside it, at the moment the thing goes wrong - so the way to say
 * it sits in the corner that belongs to every page, and it takes the page you
 * were on with it rather than asking you to describe where you were.
 *
 * Nothing on this site runs on a server: it is files, served as files, and
 * a page of files cannot send mail. So the letter is handed to a relay that
 * holds the mailbox on its own side - the form posts what you wrote, the
 * relay puts it where it goes - and the address itself is nowhere in this
 * page: not in the markup, not in the script, not in the offline copy.
 */
const SAY_RELAY = 'https://api.web3forms.com/submit';
/*
 * The form's own key. It is meant to be public - Web3Forms says so on the
 * page it hands it out on - because it can do exactly one thing: put a
 * message into the one mailbox it belongs to. It cannot read that mailbox
 * and it cannot send anything in anybody's name.
 */
const SAY_KEY = 'e52c9a8a-0e93-4265-9087-706b9aef1410';
const SAY_PAGE = {
  home: 'the way in', enchant: 'the enchant calculator', theory: 'theory crafting',
  fame: 'fame sweep', news: "what's new"
};
let sayKind = 'Bug';

/*
 * How often one person may write.
 *
 * The relay carries a fixed number of messages a month for nothing, and they
 * are shared by everybody who uses the page - so one impatient hand on the
 * button, or one form left submitting in a loop, spends what everybody else's
 * reports were going to be carried by. A few minutes between messages and a
 * handful a day is more than anybody with something to say needs, and it
 * leaves the month intact.
 *
 * It is kept in the browser, which means it holds for the ordinary case - the
 * same person pressing send again - and not against somebody setting out to
 * get round it. Nothing served as files can do better than that, and the
 * relay counts its own quota on its side regardless.
 */
const SAY_KEEP = 'rotmg-enchant-calculator/say';
const SAY_WAIT = 30 * 60 * 1000;         // between one message and the next
const SAY_MOST = 2;                      // in one day
/*
 * And where a conversation goes instead. Two messages is enough to report
 * anything; a back and forth is a different thing and wants somewhere it can
 * actually happen, which a form that only goes one way is not.
 */
const SAY_REDDIT = 'https://www.reddit.com/user/TrollOutYT/';

function sayLog() {
  try {
    const was = JSON.parse(localStorage.getItem(SAY_KEEP) || 'null');
    if (was && typeof was === 'object') return was;
  } catch (e) { /* a private window, or storage turned off */ }
  return { last: 0, day: '', count: 0 };
}

function sayToday() {
  return new Date().toISOString().slice(0, 10);
}

/* Empty when it may be sent, or the reason it may not. */
function sayHeldBack() {
  const log = sayLog();
  const since = Date.now() - (log.last || 0);
  if (since < SAY_WAIT) {
    const left = Math.ceil((SAY_WAIT - since) / 60000);
    return 'just sent one - you can send another in '
      + (left <= 1 ? 'a minute' : left + ' minutes');
  }
  if (log.day === sayToday() && log.count >= SAY_MOST) {
    return 'that is two today';
  }
  return '';
}

function saySent() {
  const log = sayLog();
  const today = sayToday();
  try {
    localStorage.setItem(SAY_KEEP, JSON.stringify({
      last: Date.now(),
      day: today,
      count: log.day === today ? (log.count || 0) + 1 : 1
    }));
  } catch (e) { /* nothing remembered; the relay still counts its own */ }
}

/* Where the writer was standing, which is half of any report worth having. */
function sayWhere() {
  const page = document.body.dataset.page || 'home';
  return (SAY_PAGE[page] || page) + (globeWide() ? ' · atlas open' : '');
}

function sayTitle() {
  return '[Realm Tools] ' + sayKind + ' — ' + sayWhere();
}

function sayContext() {
  return ['Where: ' + sayWhere(),
    'Build: ' + ((BUNDLE && BUNDLE.built) || 'unknown'),
    'Screen: ' + window.innerWidth + '×' + window.innerHeight,
    'Browser: ' + navigator.userAgent].join('\n');
}

/* What is written under what was written. */
function sayLetter(said, from) {
  return said + '\n\n—\n' + sayContext()
    + (from ? '\nReply to: ' + from : '');
}

/*
 * How much room the corner is taking, told to the rest of the page.
 *
 * The corner floats, so nothing under it knows it is there; the mastheads
 * used to stop short by 172px, which was one button plus another button's
 * width copied out by hand. Three buttons, a label dropped under 760px, a
 * browser with wider default text or a longer word in another language all
 * make that number wrong in one direction or the other.
 *
 * So it is measured instead, whenever the row's own box changes: --corner-w
 * is what the mastheads keep clear, --corner-h is how far down the page it
 * reaches, and corner-wrapped says it has spilled onto a second line and the
 * mastheads should start under it rather than beside it.
 */
function keepCornerRoom() {
  const corner = document.getElementById('corner');
  if (!corner) return;
  const root = document.documentElement;
  const measure = () => {
    const box = corner.getBoundingClientRect();
    root.style.setProperty('--corner-w', Math.ceil(box.width) + 'px');
    root.style.setProperty('--corner-h', Math.ceil(box.height) + 'px');
    // One row is however tall the tallest button standing is; more is a wrap.
    let one = 0;
    for (const button of corner.children) one = Math.max(one, button.getBoundingClientRect().height);
    // At the foot of the side menu the buttons stand one under the other: no second row to keep clear of.
    const stacked = getComputedStyle(corner).flexDirection === 'column';
    document.body.classList.toggle('corner-wrapped', !stacked && one > 0 && box.height > one + 2);
  };
  measure();
  // The page has gone under the row: the strip it stands on is drawn (style.css).
  const over = () => corner.classList.toggle('is-over', window.scrollY > 4);
  window.addEventListener('scroll', over, { passive: true });
  over();
  if (window.ResizeObserver) new ResizeObserver(measure).observe(corner);
  else window.addEventListener('resize', measure);
  // Web fonts land after the first paint and change every label's width.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure).catch(() => {});
}

function wireSaying() {
  const box = document.getElementById('sayBox');
  const open = document.getElementById('sayOpen');
  const menu = document.getElementById('sayMenu');
  if (!box || !open || !menu) return;
  const ask = document.getElementById('sayAsk');
  const text = document.getElementById('sayText');
  const from = document.getElementById('sayFrom');
  const said = document.getElementById('saySaid');
  const send = document.getElementById('saySend');
  const note = document.getElementById('sayNote');

  note.innerHTML = 'Goes to the one person who makes this - nothing but what '
    + 'you write and the four lines under it. To talk rather than report, '
    + '<a href="' + SAY_REDDIT + '" target="_blank" rel="noopener">u/TrollOutYT</a> '
    + 'on reddit.';

  const done = document.getElementById('sayDone');
  let hideDone = 0;

  const show = on => {
    menu.hidden = !on;
    open.setAttribute('aria-expanded', String(on));
    if (!on) return;
    clearTimeout(hideDone);
    done.hidden = true;
    // Whether there is anything to say about sending, said before they write.
    const held = sayHeldBack();
    said.textContent = held;
    send.disabled = !!held;
    // Blocked is not a dead end: there is a person at the other end of that.
    if (held) said.innerHTML = html(held) + ' — <a href="' + SAY_REDDIT
      + '" target="_blank" rel="noopener">say it on reddit</a>';
    text.focus();
  };
  const askFor = () => {
    ask.textContent = sayKind === 'Bug'
      ? 'What did you do, and what happened instead?'
      : 'What would you like it to do?';
  };

  open.addEventListener('click', () => show(menu.hidden));
  menu.addEventListener('click', event => {
    // Its own name for it: the calculator has chips of its own called kinds.
    const pick = event.target.closest('[data-say-kind]');
    if (!pick) return;
    sayKind = pick.dataset.sayKind;
    for (const one of menu.querySelectorAll('[data-say-kind]')) {
      one.classList.toggle('is-on', one === pick);
    }
    askFor();
  });
  document.addEventListener('click', event => {
    if (!menu.hidden && !box.contains(event.target)) show(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) { show(false); open.focus(); }
  });
  askFor();

  menu.addEventListener('submit', async event => {
    event.preventDefault();
    const words = text.value.trim();
    if (!words) { text.focus(); return; }
    if (document.getElementById('sayBot').checked) { show(false); return; }
    const held = sayHeldBack();
    if (held) { said.textContent = held; send.disabled = true; return; }

    send.disabled = true;
    said.textContent = 'sending…';
    try {
      const answer = await fetch(SAY_RELAY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: SAY_KEY,
          subject: sayTitle(),
          from_name: 'Realm Tools',
          replyto: from.value.trim() || undefined,
          message: sayLetter(words, from.value.trim())
        })
      });
      const got = await answer.json().catch(() => ({}));
      if (!answer.ok || got.success === false) throw new Error(got.message || 'refused');
      /*
       * Sent, said where the button was and not inside a panel that is about
       * to close: the panel goes, and a line takes its place under the corner
       * for a few seconds. Anything else and the reader is left wondering
       * whether pressing it did anything at all.
       */
      text.value = '';
      from.value = '';
      said.textContent = '';
      saySent();
      show(false);
      done.hidden = false;
      clearTimeout(hideDone);
      hideDone = setTimeout(() => { done.hidden = true; }, 5000);
    } catch (error) {
      /*
       * A relay that is down, or a network that is not there, must not eat
       * what somebody has just taken the trouble to write. Every word of it
       * stays in the box, and the box stays open.
       */
      said.textContent = 'could not send — it is still here, try again';
    } finally {
      send.disabled = false;
    }
  });
}

function renderOfflineOffer() {
  const note = document.getElementById('offlineCopy');
  if (!note) return;                     // the footer that held it is gone
  if (!BUNDLE || !/^https?:$/.test(location.protocol)) { note.hidden = true; return; }
  note.hidden = false;
  note.innerHTML = '<a href="Realm-Tools.html" download>Download this page</a> to keep it and use it offline — it is one self-contained file.';
}

async function load() {
  try {
    const sources = await readSources();
    state.data = EnchantEngine.buildDataset(sources);
    EnchantItems.loadClient(sources.clientItemText);
    await loadUpdateMade();
    initVoucher();
    if (document.body.dataset.page === 'enchant') await ensureItemArt();
    renderModifiedDate();
    initStarfield();
    renderOfflineOffer();
    state.ready = true;
    renderClientNews(parseChanges(await readChanges()));
    loadFilters();
    loadTabs();
    loadMissingArtifacts();
    renderTabs();
    state.loadingTab = true;
    applySetup((state.tabs.find(tab => tab.id === state.activeTab) || {}).setup);
    state.loadingTab = false;
    refresh();
  } catch (error) {
    console.error(error);
    $('status').textContent = location.protocol === 'file:'
      ? 'This copy of index.html needs the local server. Use the single-file build (Realm-Tools.html) to open it straight from disk.'
      : 'Could not read the data files.';
    $('status').classList.add('bad');
  }
}

/* ------------------------------------------------------------------ *
 * Which tool you are looking at                                       *
 * ------------------------------------------------------------------ *
 * Four pages behind one address, keyed on the hash so the browser own
 * back button works and a link can point straight at a tool. The
 * enchant calculator loads its data at startup either way — it is a
 * couple of hundred milliseconds and it means the page is ready when
 * you pick it. Fame Sweep loads its own the first time you open it.
 */
/*
 * The atlas has no page of its own any more: it is a frame on the way in,
 * and 'realm' means the way in with that frame opened out.
 */
const PAGES = { home: 'pageHome', enchant: 'pageEnchant', fame: 'pageFame',
  news: 'pageNews', theory: 'pageTheory', index: 'pageIndex', skins: 'pageSkins', pets: 'pagePets',
  characters: 'pageCharacters' };

/*
 * Pointed at the atlas once, and not before the way in has painted.
 *
 * It is a megabyte or two of ground and it is now on the landing page, so
 * it waits for the browser to be idle rather than joining the queue in
 * front of the thing people came for. Opening it out asks for it at once,
 * since by then it is the thing people came for.
 */
let atlasAsked = false;
let atlasFailed = false;                 // it was asked for and did not come
function pointAtAtlas() {
  if (atlasAsked) return;
  atlasAsked = true;
  const frame = document.getElementById('realmFrame');
  if (!frame || frame.src) return;
  const missing = document.getElementById('realmMissing');
  const button = missing && missing.querySelector('button');
  if (button) button.disabled = true;
  // Asked for again after a failure, the note stays until there is a world to show in its place.
  const show = () => { frame.hidden = false; if (missing) missing.hidden = true; };
  if (!atlasFailed) show();
  const unavailable = again => {
    frame.hidden = true;
    if (missing) missing.hidden = false;
    if (button) button.disabled = false;
    // Not for good: it is asked for again by itself, by the button, and the next time the atlas is wanted.
    if (again) { atlasAsked = false; atlasFailed = true; if (location.protocol === 'file:') sendToSite(missing); else { offerAtlasAgain(missing); askAtlasLater(); } }
    // Said where the world would be while that is what is on the screen: the arrangement is seen to once it is closed.
    if (again && globeWide()) return;
    /*
     * And with no world, there is nothing to arrange round one.
     *
     * The front page is the modules laid round the realm; without the realm
     * it is five labels round a hole. So the cards come back - which is
     * what the kept copy gets, the ground being a folder of pictures that
     * cannot travel inside a single downloaded page.
     */
    if (typeof Ring !== 'undefined') Ring.set(false, false);
  };
  // The kept HTML deliberately omits the Atlas; use its normal missing-map view.
  if (BUNDLE && BUNDLE.cardImages) {
    unavailable(false);
    // And no empty box where the world would be: the note under the cards says where it is.
    const box = document.getElementById('globeBox');
    if (box) box.hidden = true;
    return;
  }
  const base = (window.ATLAS_BASE || 'assets/atlas/');
  /* A server that says no is believed. One that does not answer, or trips over
     itself, is asked twice more: a single lost request used to take the world
     off the page until it was reloaded. */
  const ask = left => fetch(base + 'atlas.json', { method: 'HEAD' })
    .then(response => { if (response.status >= 500) throw new Error('HTTP ' + response.status); return response; })
    .catch(error => {
      if (!left) throw error;
      return new Promise(wait => setTimeout(wait, 1200)).then(() => ask(left - 1));
    });
  ask(2)
    .then(response => {
      if (!response.ok) throw new Error('no atlas');
      if (atlasFailed) {
        atlasFailed = false;
        atlasTries = 0;
        show();
        // The cards stood in for it; the front page goes back round the world.
        if (typeof Ring !== 'undefined' && document.body.dataset.page === 'home') { Ring.wanted(); Ring.aside(globeWide()); }
      }
      frame.addEventListener('load', () => {
        /* It said hello while it was being read, and has been the reader's since: `load` waits for
           the last tile of ground, and telling it again would close what they have opened by then. */
        if (atlasHeard) return;
        atlasPace = '';                  // a fresh document knows nothing yet
        paceAtlas();
        tellAtlas({ rotmg: 'settle', frames: 12 });
        /*
         * And with nothing written on it.
         *
         * The atlas prints counts and a hint along its bottom edge, addressed
         * to somebody reading a map. In a panel the height of a letterbox
         * that is four lines across the world, and nobody in front of the
         * front page is reading them. They come back when it is opened out,
         * which is when there is a map to read.
         *
         * No `of` with it: only the writing goes. How the world is framed in
         * the panel is the ordinary fit and stays that way.
         */
        tellAtlas({ rotmg: 'settle', frames: 12 });
        dressAtlas(true);              // it has only just arrived; no glide
      });
      /* In the language the page around it is in. The frame reads the same
         stored preference and would nearly always agree on its own; the one
         case it cannot is a page being shown in a language by its address,
         which the frame's own address knows nothing about. */
      const marked = BUNDLE && BUNDLE.beside && BUNDLE.beside[base + 'index.html'];
      const src = (marked || base + 'index.html')
        + (window.RealmI18n ? (marked ? '&' : '?') + 'lang=' + encodeURIComponent(RealmI18n.locale) : '');
      /* Asked of the server first, so a changed atlas is the one loaded
         rather than the copy the browser kept from an earlier visit - a
         frame given its address late is otherwise handed that copy even
         after a hard reload. "Not modified" costs nothing. The built page
         names the atlas with a digest of its bytes, so a changed one has a
         new address already, and asking first only downloaded it twice. */
      const served = !marked && /^https?:$/.test(location.protocol);
      (served ? fetch(src, { cache: 'no-cache' }).catch(() => {}) : Promise.resolve())
        .then(() => { frame.src = src; });
    })
    .catch(() => unavailable(true));
}
/*
 * A connection that dropped for a moment is not a site without an atlas: it is
 * asked for again by itself, less and less often, and as soon as the browser
 * says it is back on line. A file opened from the disk never answers.
 */
let atlasTries = 0, atlasLater = 0;
function askAtlasLater() {
  if (atlasTries >= 6 || !/^https?:$/.test(location.protocol)) return;
  clearTimeout(atlasLater);
  atlasLater = setTimeout(askAtlasNow, Math.min(60000, 4000 * 2 ** atlasTries++));
}
function askAtlasNow() {
  if (atlasFailed && document.body.dataset.page === 'home') pointAtAtlas();
}
/* A page opened from the disk is never allowed to read the atlas beside it: asking again would not
   help, so the note says so and gives the address where the atlas is. */
function sendToSite(missing) {
  if (!missing || missing.querySelector('a')) return;
  missing.textContent = 'The atlas cannot load from a file opened on the disk.';
  const link = document.createElement('a');
  link.className = 'realm-again';
  link.href = 'https://trolloutt.github.io/rotmg-tools/';
  link.textContent = 'Open the website';
  link.addEventListener('click', event => event.stopPropagation());
  missing.append(link);
}
function offerAtlasAgain(missing) {
  if (!missing || missing.querySelector('button')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'realm-again';
  button.textContent = 'Try again';
  button.addEventListener('click', event => { event.stopPropagation(); pointAtAtlas(); });
  missing.append(button);
}

/*
 * Open out, or put back - and the map grows with the frame.
 *
 * The frame is taken out of the flow at exactly the rectangle it already
 * occupies, so nothing moves, and then told to be the window instead. The
 * transition is on the four edges, which means a real layout change every
 * frame rather than a stretched picture - and that is the point, because
 * what is inside is a map that has to re-lay itself out to be zoomed rather
 * than magnified. The atlas is told to keep re-fitting for the same half
 * second, so the two move as one and the whole thing reads as a zoom in.
 *
 * It also comes to rest just past the distance Oryx starts at, which the
 * atlas works out for itself: a letterbox panel puts the opening view
 * inside his reach and he ends up most of the picture, which is no use in
 * front of a map somebody is about to read.
 */
const GLOBE_TAKES = 780;                 // milliseconds the frame takes
/*
 * And what the atlas is given to settle into it, counted in its own frames.
 * Rather more than half a second of them, because the frame it is being
 * given is four times the one it had and it will be busy fetching ground
 * for it - a count it draws through cannot be missed the way a deadline can.
 */
const GLOBE_FRAMES = 66;

/*
 * What the atlas is wearing, decided in one place.
 *
 * Three things have an opinion about it - the router, the frame opening out,
 * and the ring - and they were each telling the atlas directly. That is three
 * messages racing on every move between them, and the last one to speak wins
 * whether or not it knew the most: coming home from the opened-out map, the
 * ring asked for its distance and the frame closing behind it then said "no
 * distance", which left the world filling the window with a ring drawn round
 * it. There is no order of those three calls that is right, because none of
 * them knows what the other two are doing.
 *
 * So none of them says anything now. They change the page and call this,
 * which reads the page and says one thing. Calling it twice is harmless,
 * calling it from the wrong place is harmless, and there is nothing to keep
 * in step.
 */
/*
 * How long the world takes to go anywhere the ring sends it, and the one
 * place that number is written.
 *
 * The world, the modules and the writing all make the same journey when the
 * map is opened or shut, and "the same" means starting together and landing
 * together - so the atlas is given the length in milliseconds, the stylesheet
 * is given it as a custom property, and neither can drift from the other.
 */
const TRIP = 1500;

/*
 * And the other two lengths of the same kind, here beside it rather than
 * inside the ring: the way through a module is started in there and finished
 * out here, where "All tools" is caught, so a length declared in the closure
 * was a length half the journey could not read.
 */
const TAKE = 460;                        // ms a chosen module takes to become the window
const CLOSE = 620;                       // ms the dark takes to close on a module, or to open
const WAIT_MOST = 6000;                  // the longest the cover will ever wait for a page
const QUIET = 80;                        // and how long nothing happening means it has arrived
/* Less motion asked of the system: a page is changed at once, with no cover, and the map opens without the journey. */
const lessMotion = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/*
 * How long the cover waits between the two halves of a journey: exactly as
 * long as the page behind it takes, and no longer.
 *
 * There is no length written down for this one, and that is the point. A page
 * that arrives in eighty milliseconds should not be held under a black sheet
 * for four hundred because four hundred was somebody's guess, and the index,
 * which has eleven megabytes of records to read, should not be shown half
 * built for the same reason. So the wait is the page's own work - what it is
 * fetching from this site, the pictures it has asked for, the fonts it is
 * written in - and the cover lifts on the first frame after all of that has
 * gone quiet.
 *
 * Only this site's own fetches count. The visitor counter and the feedback
 * relay are somebody else's machine answering when it feels like it, and a
 * page is not unfinished because a counter somewhere is slow.
 *
 * `WAIT_MOST` is the one length here, and it is a rescue rather than a pace: a
 * page that never finishes must not take the front door with it.
 */
const flying = new Set();
if (typeof window.fetch === 'function' && !window.fetch.watched) {
  const passed = window.fetch.bind(window);
  const watch = (...args) => {
    let mine = true;
    try {
      const url = new URL(typeof args[0] === 'string' ? args[0] : args[0].url, location.href);
      mine = url.origin === location.origin;
    } catch (error) { /* a relative path this old browser cannot parse; count it */ }
    if (!mine) return passed(...args);
    const token = { at: performance.now(), expiry: 0 };
    flying.add(token);
    const drop = () => {
      clearTimeout(token.expiry);
      flying.delete(token);
    };
    /*
     * settled() gives up after WAIT_MOST, so a fetch that has not answered by
     * then can no longer affect the cover. Do not retain its tracking token
     * forever if the browser/network leaves the request pending forever.
     */
    token.expiry = setTimeout(drop, WAIT_MOST);
    return passed(...args).then(answer => { drop(); return answer; },
      error => { drop(); throw error; });
  };
  watch.watched = true;
  window.fetch = watch;
}

function settled(done) {
  const began = performance.now();
  let stopped = began, look = 0;
  /* Anything else the page pulls in - the modules a viewer imports, a picture
     a stylesheet asks for - which arrives by no road this can count from the
     near end. It cannot say one is on its way, only that one has just landed,
     which is enough: a page still fetching is a page that keeps landing
     things, and the pause never opens. */
  let ears = null;
  if (window.PerformanceObserver) {
    try {
      ears = new PerformanceObserver(() => { stopped = performance.now(); });
      ears.observe({ type: 'resource', buffered: false });
    } catch (error) { ears = null; }
  }
  const enough = () => { if (ears) ears.disconnect(); done(); };
  const rescue = setTimeout(() => { cancelAnimationFrame(look); enough(); }, WAIT_MOST);
  const again = () => {
    const now = performance.now();
    const here = $(PAGES[document.body.dataset.page] || '');
    const busy = [...flying].some(one => one.at > began - 60)
      || (document.fonts && document.fonts.status === 'loading')
      || (here && [...here.querySelectorAll('img')].some(image => !image.complete));
    /* A pause rather than a frame: pages fetch a thing, read it, and ask for
       the next thing, and the breath between two of those is not the end of
       the work. Long enough to tell a chain from an ending, short enough that
       a page with nothing to fetch is not kept waiting for one. */
    if (busy) stopped = now;
    if (now - stopped < QUIET && now - began < WAIT_MOST) { look = requestAnimationFrame(again); return; }
    clearTimeout(rescue);
    enough();
  };
  look = requestAnimationFrame(again);
}

function dressAtlas(snap, over) {
  /* Opened out to the window it is a map, and a map is read: everything it
     writes belongs to somebody reading one. It is only handed back at the end
     of the journey out, because holding it bare for the movement is what stops
     the atlas snapping its own view forward as the box begins to grow. */
  if (globeWide() && !globeMoving) {
    tellAtlas({ rotmg: 'bare', on: false, snap: false, over });
    focusAtlas();
    return;
  }
  // Scenery takes no keys.
  const frame = document.getElementById('realmFrame');
  if (frame && document.activeElement === frame) frame.blur();
  /* Otherwise it is scenery, and the only question is how much of the frame
     the world should fill. The ring knows, because it is drawing a ring round
     it; nobody else does, and null leaves the framing alone. */
  const of = (typeof Ring !== 'undefined' && Ring.is()) ? Ring.worldShare() : null;
  tellAtlas({ rotmg: 'bare', on: true, of, snap: !!snap, over });
}

/*
 * And the one thing the frame says back.
 *
 * Opened out over the front page there is no margin round it to click on, so
 * the sky inside the frame is the margin - which is what everybody reaches
 * for anyway when a thing is open over something else. The frame reports the
 * tap; closing is this page's business, because the frame does not know it
 * was ever opened.
 */
window.addEventListener('message', event => {
  const frame = document.getElementById('realmFrame');
  if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return;
  const said = event.data;
  if (!said) return;
  /*
   * It has just started and does not yet know how big the world is meant to
   * be. It is told here rather than on the frame's load event, which is the
   * difference between a world that is the right size on its first frame and
   * one drawn at the size of the whole frame and then shrunk into place:
   * `load` waits for every tile of ground, and the atlas paints long before
   * that.
   */
  if (said.rotmg === 'hello') {
    atlasPace = '';                      // a fresh document knows nothing yet
    paceAtlas();
    dressAtlas(true);                    // and no glide: it has only just arrived
    atlasHeard = true;
    sayAtlasWanted();
    return;
  }
  if (said.rotmg === 'panel') { besideAtlasPanel(said); return; }
  if (said.rotmg === 'train') { trainOnAtlas(said.fight); return; }
  /* A thing on the map, asked to be opened in the Index. The id is checked
     by the same route the Index's own links go through. While the atlas is
     open it is shown in a drawer over the atlas's panel rather than by
     leaving the map, so putting it away is back where the reader was. */
  if (said.rotmg === 'index') {
    if (!RealmRoutes.indexHash(said.id)) return;
    if (atlasOpenOut()) { openAtlasIndex(said.id, true); return; }
    if (globeWide()) setGlobe(false);
    window.openIndexRecord(said.id);
    return;
  }
  if (said.rotmg === 'index-close') {
    shutAtlasIndex();
    return;
  }

  // Nothing left to put away on the map: the sky was pressed, or Escape was (and the keyboard goes back to the front page).
  if (said.rotmg !== 'sky' || !globeWide()) return;
  if (said.keys) byKeys = true;
  closeGlobe();
});

/*
 * The keyboard follows what is being looked at: the map while it is opened
 * out, so its keys work without a click on it first.
 */
function focusAtlas() {
  const frame = document.getElementById('realmFrame');
  if (frame && frame.src && globeWide() && !document.querySelector('.training-overlay')) frame.focus({ preventScroll: true });
}

/*
 * Escape while this page has the keys. One layer to a press: the record laid
 * over the map, then whatever the map has open - it knows, so it is asked, and
 * says "sky" when it has nothing left to close - then the atlas. A window over
 * all of it (the search, the Training Ground) answers for itself.
 */
function escapeAtlas() {
  if (document.querySelector('dialog[open], .training-overlay')) return;
  const drawer = document.getElementById('atlasIndex');
  if (drawer && !drawer.hidden) shutAtlasIndex();
  else if (atlasHeard) tellAtlas({ rotmg: 'escape' });
  else setGlobe(false);
}

/*
 * "Find it on the map", from the Index: the atlas opened, and told what to
 * look for - at once, or as soon as it has said it can hear.
 */
let atlasHeard = false, atlasWanted = '';
function findOnAtlas(name) {
  atlasWanted = String(name || '');
  if (!atlasOpenOut()) {
    location.hash = 'realm';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  sayAtlasWanted();
}
function sayAtlasWanted() {
  if (!atlasHeard || !atlasWanted) return;
  tellAtlas({ rotmg: 'find', name: atlasWanted });
  atlasWanted = '';
}
window.findOnAtlas = findOnAtlas;

/*
 * A dungeon's boss, trained from the map: its fight opens over the atlas, which
 * stands still behind it and has the keyboard back once it is left.
 */
function trainOnAtlas(fight) {
  if (!/^[a-z-]+$/.test(String(fight))) return;
  openTrainingOverlay(trainingPage() + 'bosses/' + characterInHand() + '#' + fight);
  const layer = document.querySelector('.training-overlay');
  if (!layer) return;
  paceAtlas();
  new MutationObserver((changes, watching) => {
    paceAtlas();
    if (layer.isConnected) return;
    watching.disconnect();
    focusAtlas();
  }).observe(document.body, { childList: true, attributes: true, attributeFilter: ['class'] });
}

/*
 * The atlas's panel, as the atlas reports it: open or not, and how wide. The
 * cross stands beside it rather than on its heading and its own cross. A panel
 * that comes up from the bottom, as it does on a phone, is no width at all.
 */
function besideAtlasPanel(said) {
  const box = document.getElementById('globeBox');
  if (!box) return;
  const wide = said.open ? Math.max(0, Math.min(4000, Math.round(Number(said.wide) || 0))) : 0;
  box.style.setProperty('--atlas-panel', wide + 'px');
  box.classList.toggle('has-atlas-panel', Boolean(said.open) && wide > 0);
  if (said.open) warmAtlasIndex(); else shutAtlasIndex();
}

/*
 * The Index's two largest files, sent for while the panel is being read, so
 * the first record opened from it is not a wait of several megabytes. Fetched
 * and no more: reading them in is a tenth of a second in which the map would
 * stand still, and that is left for the press that wants it.
 */
let atlasIndexWarm = false;
function warmAtlasIndex() {
  const line = /** @type {any} */ (navigator).connection;
  if (atlasIndexWarm || (BUNDLE && BUNDLE.cardImages) || typeof RealmIndex !== 'undefined' || (line && line.saveData)) return;
  atlasIndexWarm = true;
  const send = () => {
    sharedIndexText().catch(() => {});
    fetch('assets/index/realmeye-enrichment.json').then(reply => reply.ok ? reply.blob() : Promise.reject(new Error('HTTP ' + reply.status))).catch(() => {});
  };
  if (window.requestIdleCallback) requestIdleCallback(send, { timeout: 2000 }); else setTimeout(send, 600);
}

/* Open out over the page: the home ring's map, or the panel opened wide. */
const atlasOpenOut = () => document.body.classList.contains('ring-away') || globeWide();

/*
 * The Index, without leaving the atlas.
 *
 * A drop or a creature in the atlas's panel used to open its Index page,
 * which took the reader off the map - and back from there was the front page,
 * with the zone and its panel gone. Now the Index's own card is drawn in a
 * drawer that stands exactly over the atlas's panel. Links inside it walk on
 * inside it, Back steps back through them to the zone, and the full Index is
 * one button away for anyone who does want to go.
 */
const atlasIndexTrail = [];
let atlasIndexAsk = 0;


/*
 * ============================================================
 * Atlas Index drawer UI
 * ============================================================
 */

/* The record that is open, as the map is told it: which, and how much of the map it covers. */
let atlasRecord = '';
function sayAtlasRecord() {
  const drawer = document.getElementById('atlasIndex');
  const open = Boolean(drawer && !drawer.hidden);
  tellAtlas({ rotmg: 'record', open, id: open ? atlasRecord : '', wide: open ? drawer.offsetWidth : 0 });
}


/*
 * As wide as the reader wants, up to the atlas panel on the right with a
 * strip of the map left between them - not a fixed share of the window, which
 * stopped the record short of the width its two columns need.
 */
function atlasIndexWidthBounds(drawer) {
  const box = drawer && (drawer.closest('.globe-box') || drawer.parentElement);
  const room = box && box.clientWidth
    ? box.clientWidth
    : (window.innerWidth || document.documentElement.clientWidth || 1200);
  const panel = box
    ? parseFloat(getComputedStyle(box).getPropertyValue('--atlas-panel')) || 0
    : 0;

  return {
    min: 280,
    max: Math.max(280, room - panel - 120)
  };
}


function setAtlasIndexWidth(
  drawer,
  wide,
  keep
) {
  if (!drawer) return;

  const bounds =
    atlasIndexWidthBounds(drawer);

  const number =
    Number(wide);

  const wanted =
    Number.isFinite(number)
      ? number
      : 480;

  const next =
    Math.round(
      Math.max(
        bounds.min,
        Math.min(
          bounds.max,
          wanted
        )
      )
    );

  drawer.style.setProperty(
    '--atlas-index-width',
    next + 'px'
  );
  sayAtlasRecord();

  if (keep) {
    try {
      localStorage.setItem(
        'atlas-index-width',
        String(next)
      );
    } catch (error) {
      // storage indisponible
    }
  }
}


function restoreAtlasIndexWidth(drawer) {
  if (!drawer) return;

  let saved = null;

  try {
    saved =
      localStorage.getItem(
        'atlas-index-width'
      );
  } catch (error) {
    saved = null;
  }

  if (saved !== null) {
    setAtlasIndexWidth(
      drawer,
      saved,
      false
    );
  }
}


function resetAtlasIndexWidth(drawer) {
  if (!drawer) return;

  drawer.style.removeProperty(
    '--atlas-index-width'
  );
  sayAtlasRecord();

  try {
    localStorage.removeItem(
      'atlas-index-width'
    );
  } catch (error) {
    // storage indisponible
  }
}

async function openAtlasIndex(id, fresh) {
  const drawer = document.getElementById('atlasIndex');
  const card = document.getElementById('atlasIndexCard');
  const wait = document.getElementById('atlasIndexWait');
  if (!drawer || !card) { window.openIndexRecord(id); return; }

  restoreAtlasIndexWidth(drawer);

  const ask = ++atlasIndexAsk;
  if (fresh) atlasIndexTrail.length = 0;
  drawer.hidden = false;
  if (wait) wait.hidden = false;
  atlasRecord = id;
  sayAtlasRecord();
  // The keyboard goes to the record, and stays in it when a link inside it is followed.
  const hold = () => { if (!drawer.contains(document.activeElement)) document.getElementById('atlasIndexBack').focus({ preventScroll: true }); };
  hold();
  let got = null;
  try {
    await ensureIndexPage();
    got = typeof RealmIndex !== 'undefined' && RealmIndex.card ? await RealmIndex.card(id) : null;
  } catch (error) { console.error(error); }
  if (ask !== atlasIndexAsk) return;           // a later one was asked for meanwhile
  if (wait) wait.hidden = true;
  if (!got) {
    if (!atlasIndexTrail.length) shutAtlasIndex();
    return;
  }
  if (atlasIndexTrail[atlasIndexTrail.length - 1] !== got.id) atlasIndexTrail.push(got.id);
  card.innerHTML = got.html;
  if (got.sheet) card.style.setProperty('--ix-sheet', got.sheet);
  card.scrollTop = 0;
  hold();
}
function shutAtlasIndex() {
  const drawer = document.getElementById('atlasIndex');

  atlasIndexAsk++;

  atlasIndexTrail.length = 0;

  if (!drawer || drawer.hidden) return;

  const held = drawer.contains(document.activeElement);
  drawer.hidden = true;
  sayAtlasRecord();
  if (held) focusAtlas();

  const card =
    document.getElementById(
      'atlasIndexCard'
    );

  if (card) {
    card.innerHTML = '';
  }
}
/* Leaving the atlas for somewhere else the card points at. */
function leaveAtlasFor(go) {
  shutAtlasIndex();
  if (globeWide()) setGlobe(false);
  go();
}
{
  const drawer = document.getElementById('atlasIndex');
  if (drawer) {
    const shut = document.getElementById('atlasIndexBack');
    if (shut) { shut.title = 'Close'; shut.setAttribute('aria-label', 'Close'); }
    drawer.addEventListener('click', event => {
      event.stopPropagation();             // not a click on the atlas's box
      const here = atlasIndexTrail[atlasIndexTrail.length - 1];
      if (event.target.closest('#atlasIndexBack')) {
        shutAtlasIndex();
        return;
      }
      if (event.target.closest('#atlasIndexFull')) {
        if (here) leaveAtlasFor(() => window.openIndexRecord(here));
        return;
      }
      const open = event.target.closest('[data-open]');
      if (open) { openAtlasIndex(open.dataset.open, false); return; }
      const door = event.target.closest('[data-door]');
      // The map is what this one opens, and it is already here.
      if (door && door.dataset.door === 'atlas' && here) { shutAtlasIndex(); RealmIndex.door('atlas', here); return; }
      if (door && here && typeof RealmIndex !== 'undefined' && RealmIndex.door) {
        leaveAtlasFor(() => RealmIndex.door(door.dataset.door, here));
        return;
      }
      const skinDoor = event.target.closest('[data-skin-target]');
      if (skinDoor && typeof window.openSkinViewerTarget === 'function') {
        let target = null;
        try { target = JSON.parse(decodeURIComponent(skinDoor.dataset.skinTarget)); }
        catch (error) { console.error('Invalid Skin Viewer target', error); }
        if (target) leaveAtlasFor(() => window.openSkinViewerTarget(target));
      }
    });
    // Its keys are its own: Enter on one of its buttons is not the atlas's
    // box being asked to open, and Escape puts the drawer away, not the atlas.
    drawer.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') shutAtlasIndex();
    });
    /*
     * Its handle resizes the atlas panel underneath, which then reports its
     * new width back like any other change - so the record follows it.
     */
    const grip = document.getElementById('atlasIndexGrip');
    if (grip) {
      let from = null;
      grip.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        from = { x: event.clientX, wide: drawer.getBoundingClientRect().width };
        grip.setPointerCapture(event.pointerId);
        drawer.classList.add('is-sizing');
      });
      grip.addEventListener('pointermove', event => {
        if (!from) return;
        setAtlasIndexWidth(
          drawer,
          from.wide + (event.clientX - from.x),
          false
        );
      });
      const done = event => {
        if (!from) return;
        setAtlasIndexWidth(
          drawer,
          from.wide + (event.clientX - from.x),
          true
        );
        from = null;
        drawer.classList.remove('is-sizing');
      };
      grip.addEventListener('pointerup', done);
      grip.addEventListener('pointercancel', done);
      grip.addEventListener('click', event => event.stopPropagation());
      grip.addEventListener('dblclick', event => {
        event.stopPropagation();
        resetAtlasIndexWidth(drawer);
      });
    }
  }
}

function tellAtlas(what) {
  const frame = document.getElementById('realmFrame');
  if (!frame || !frame.contentWindow) return;
  try { frame.contentWindow.postMessage(what, '*'); }
  catch (error) { /* not loaded yet; it is told again on load */ }
}

/* The rectangle it opens out to: the window, less a margin to click in. */
function globeRoom() {
  const pad = Math.max(18, Math.min(44, Math.round(window.innerHeight * 0.032)));
  return { top: pad, left: pad,
    width: Math.max(120, window.innerWidth - pad * 2),
    height: Math.max(120, window.innerHeight - pad * 2) };
}

function placeGlobe(box, at) {
  box.style.top = at.top + 'px';
  box.style.left = at.left + 'px';
  box.style.width = at.width + 'px';
  box.style.height = at.height + 'px';
}

/*
 * What the atlas in the frame should be spending.
 *
 * It is a whole world - ground, clouds, weather, everything walking about -
 * and it costs the same whether it is the page or a thumbnail in the corner
 * of one. Three states, decided here and nowhere else:
 *
 *   full     it is what is being looked at, opened out over the window
 *   slow     it is the picture on the way in, a few frames a second
 *   still    it is behind another page, scrolled off, or the tab is away
 *
 * Told rather than guessed: the frame is another document and knows none of
 * this - which page is open, where the box has scrolled to, whether anyone
 * is even at the machine.
 */
let atlasPace = '';
function paceAtlas() {
  const box = document.getElementById('globeBox');
  let want = 'still';
  if (!document.hidden && document.body.dataset.page === 'home' && box) {
    /*
     * And full while the frame is on the move, whichever way it is going.
     *
     * The box changes size sixty times a second while it opens or shuts, and
     * the map inside re-fits itself to that box on the frames it draws. At
     * thirty it re-fits on every other one, so half the frames of the
     * movement show the map at the size the box was two frames ago - which is
     * not a slower animation, it is a flickering one. The saving is for a box
     * that is standing still.
     */
    want = (globeWide() || globeMoving) ? 'full' : (globeSeen ? 'slow' : 'still');
    // A fight opened from the map is played over it: what cannot be seen is not drawn.
    if (globeWide() && document.body.classList.contains('training-open')) want = 'still';
  }
  if (want === atlasPace) return;
  atlasPace = want;
  tellAtlas({ rotmg: 'pace', pace: want });
}

let globeSeen = true;
let globeMoving = false;
function watchGlobe() {
  const box = document.getElementById('globeBox');
  if (!box || typeof IntersectionObserver === 'undefined') return;
  new IntersectionObserver(entries => {
    for (const one of entries) globeSeen = one.isIntersecting;
    paceAtlas();
  }, { rootMargin: '80px' }).observe(box);
}
document.addEventListener('visibilitychange', paceAtlas);

/*
 * Two things lie over a page instead of being one: the map opened out and the
 * Training Ground. Each has an address of its own, so the browser's Back
 * closes it and a reload keeps the Training Ground up. Closed by its own
 * button, it gives the address back: a step back when opening it was a step
 * forward (the entry says so), or the address of the page it lay on.
 */
const layerOf = hash => (/^#(realm|training)(?![\w-])/.exec(hash) || [])[1] || '';
function pushLayer(hash) {
  try { history.pushState({ layer: true }, '', hash); return true; }
  catch (error) { return false; /* a file:// copy, which may refuse */ }
}
function leaveLayer(layer) {
  if (layerOf(location.hash) !== layer) return;
  if (history.state && history.state.layer) {
    // The page's own step back: a fight played inside the Training Ground's frame left steps of its own in history.back().
    if (window.navigation && navigation.canGoBack) navigation.back().finished.catch(() => {});
    else history.back();
    return;
  }
  const page = document.body.dataset.page;
  try { history.replaceState(null, '', location.pathname + location.search + (page === 'home' ? '' : '#' + page)); }
  catch (error) { /* a file:// copy, which may refuse */ }
}
/* Behind the ring the map is scenery, and the world in the middle is its button: neither its box nor its frame takes the keyboard until it is opened out. */
function reachGlobe() {
  const shut = document.body.dataset.home === 'ring' && !globeWide();
  for (const id of ['globeBox', 'realmFrame']) {
    const one = document.getElementById(id);
    if (one) one.tabIndex = shut ? -1 : 0;
  }
  // And the other way round: opened out, the map covers the front page's buttons, and Tab went on through what nobody could see.
  const covered = globeWide() && document.body.dataset.page === 'home';
  for (const one of document.querySelectorAll('#corner, .home-corner, .home-notes')) /** @type {HTMLElement} */ (one).inert = covered;
}
function closeGlobe() {
  setGlobe(false);
  leaveLayer('realm');
}

let globeSettling = 0;
function setGlobe(open) {
  const box = document.getElementById('globeBox');
  const back = document.getElementById('globeBack');
  const already = globeWide();
  if (box) box.setAttribute('aria-expanded', String(open));
  if (open) pointAtAtlas();
  if (!box) {
    document.body.classList.toggle('globe-wide', open);
    if (back) back.hidden = !open;
    return;
  }
  if (open === already) return;

  /*
   * Opened out from the ring, which is not an opening at all.
   *
   * On that front page the world is already the window: there is one frame,
   * it is the ground the whole page stands on, and what "open the atlas"
   * means there is that the world stops being scenery and becomes a map you
   * can read. Nothing has to grow out of anything. So there is no box to pin,
   * no rectangle to travel, and no shade to lay over the page behind -
   * because there is no page behind. The arrangement stands aside, the map
   * zooms where it already is, and the cross in the corner brings it back.
   */
  if (typeof Ring !== 'undefined' && Ring.is()) {
    document.body.classList.toggle('globe-wide', open);
    if (back) back.hidden = true;
    reachGlobe();
    Ring.aside(open);
    paceAtlas();
    tellAtlas({ rotmg: 'settle', frames: GLOBE_FRAMES });
    clearTimeout(globeSettling);
    /*
     * One journey, both ways.
     *
     * The world goes to the fit a map is read at, or comes back to the size
     * the modules were arranged round, and it takes TRIP to do it either way.
     * The modules leave and come back over the same TRIP, on the same curve,
     * so the two are one movement rather than two things happening near each
     * other. Nothing waits for anything: they all start now and they all land
     * at the same moment.
     */
    dressAtlas(lessMotion(), TRIP);
    return;
  }

  // Where it is now, before anything is changed about it.
  const here = box.getBoundingClientRect();
  box.classList.add('is-moving');
  box.style.position = 'fixed';
  placeGlobe(box, { top: here.top, left: here.left, width: here.width, height: here.height });
  void box.offsetWidth;                  // and let that stand as the start

  document.body.classList.toggle('globe-wide', open);
  if (back) back.hidden = !open;
  reachGlobe();
  /*
   * Shutting the map is not a move through the router - the cross and the
   * margin round it both say so directly - so the arrangement that stood
   * aside for it has to be put back from here. Before the box is told where
   * to go, because where it goes is wherever the stage is by then, and with
   * the ring back the stage is the whole window again.
   */
  if (!open && typeof Ring !== 'undefined') Ring.aside(false);
  if (open) {
    placeGlobe(box, globeRoom());
  } else {
    const stage = document.querySelector('.globe-stage');
    const room = stage ? stage.getBoundingClientRect() : here;
    placeGlobe(box, { top: room.top, left: room.left, width: room.width, height: room.height });
  }

  // Paced before it is told to settle: a still frame cannot settle into
  // anything, since the settling is counted one drawn frame at a time.
  globeMoving = true;
  paceAtlas();
  tellAtlas({ rotmg: 'settle', frames: GLOBE_FRAMES });

  /*
   * Going back in, the writing goes at once: it has no business in a panel
   * and the panel is what this is about to be again. Going out, `globeMoving`
   * is set just above, so this leaves it bare for the whole journey - which
   * is what stops the atlas snapping its view forward as the box grows.
   */
  dressAtlas(false);

  /*
   * And handed back to the layout once it has arrived. Left pinned, it would
   * be a fixed box the size of a hole in a column that has since been
   * resized - so the inline pinning comes off and the stage owns it again.
   *
   * The writing comes back here too, at the end of the journey out rather
   * than the start. Bare is also what stops the atlas snapping its own view
   * onto Oryx's distance the moment the box begins to grow, so holding it for
   * the whole movement is what makes the enlargement start at the size the
   * panel actually was. `snap: false` hands it over without a jump: only the
   * target moves, and by then the view is already at it.
   */
  clearTimeout(globeSettling);
  globeSettling = setTimeout(() => {
    box.classList.remove('is-moving');
    globeMoving = false;
    paceAtlas();
    dressAtlas(false);             // arrived, so a wide frame gets its writing
    if (!globeWide()) {
      box.style.position = '';
      box.style.top = ''; box.style.left = ''; box.style.width = ''; box.style.height = '';
    }
  }, GLOBE_TAKES + 60);
}

/* Opened out, it is the window, so it follows the window - when it was pinned
   there by hand. Opened from the ring it never was: the stylesheet already
   makes it the window, and pinning it here wrote the size the window had at
   the first resize into the box for good, so growing the window afterwards
   left the map in a corner of it with the page's old sky showing beside. */
window.addEventListener('resize', () => {
  const box = document.getElementById('globeBox');
  if (box && globeWide() && box.style.position === 'fixed') placeGlobe(box, globeRoom());
});
const globeWide = () => document.body.classList.contains('globe-wide');
let famePageReady = false;
let famePageLoading = null;

function openFamePage() {
  if (famePageReady) return Promise.resolve(true);
  if (famePageLoading) return famePageLoading;

  famePageLoading = (async () => {
    try {
      const bundled = BUNDLE && BUNDLE.sources;
      const text = bundled && bundled.fameText ? bundled.fameText
        : await fetch(ROOT + ['Fame', 'client-fame.txt'].map(esc).join('/')).then(response => response.ok ? response.text() : Promise.reject(new Error('HTTP ' + response.status)));
      const info = bundled && bundled.dungeonText ? bundled.dungeonText
        : await fetch(ROOT + ['Fame', 'dungeon-pages.txt'].map(esc).join('/')).then(response => response.ok ? response.text() : Promise.reject(new Error('HTTP ' + response.status)));
      const overrides = bundled && bundled.overrideText ? bundled.overrideText
        : await fetch(ROOT + ['Fame', 'availability-overrides.txt'].map(esc).join('/'))
          .then(response => response.ok ? response.text() : Promise.reject(new Error('HTTP ' + response.status))).catch(() => '');

      await Promise.resolve(
        FamePage.init(text, BUNDLE ? BUNDLE.assets : null, info, overrides)
      );
      famePageReady = true;
      return true;
    } catch (error) {
      console.error(error);
      famePageReady = false;
      const box = $('fameGrid');
      if (box) box.innerHTML = '<p class="note warn">Could not read the fame bonuses. Check your connection and open this page again.</p>';
      return false;
    } finally {
      famePageLoading = null;
    }
  })();

  return famePageLoading;
}

/*
 * Not every build has every page.
 *
 * The downloadable copy leaves the Skin Viewer out - it reads seventy-five
 * megabytes of sheets beside the page, which a file opened from disk cannot
 * do - so the build removes its card and its page from that copy. A hash
 * kept from the website would then name a page that is not there, and asking
 * a page that does not exist to hide itself took the whole router down with
 * it. So a page the build left out simply is not a page, and the address
 * falls back to the way in.
 */
/* Which page is already on screen, so that being asked for it again can be
   told apart from arriving at it. The first frame may have put one there
   already (the top of index.html): that page is not arriving either. */
let shownPage = document.body.dataset.page || null;
let pageLoading = Promise.resolve();

let theoryScriptLoading = null;
function ensureTheoryPage() {
  const run = () => {
    if (typeof TheoryCraft === 'undefined') return false;
    if (document.body.dataset.page !== 'theory') return true;
    // TheoryCraft.start() owns the complete first-start promise, through its
    // data loads, wiring and first paint. Keep the black cover attached to it.
    return TheoryCraft.start();
  };

  if (typeof TheoryCraft !== 'undefined') return Promise.resolve(run());

  if (!theoryScriptLoading) {
    const placeholder = document.querySelector('script[data-lazy-src="theorycraft.js"]');
    if (!placeholder) {
      return Promise.reject(new Error('Theory Crafting script placeholder is missing.'));
    }
    const enginePlaceholder = document.querySelector('script[data-lazy-src="theory-engine.js"]');
    if (typeof TheoryEngine === 'undefined' && !enginePlaceholder) {
      return Promise.reject(new Error('Theory engine script placeholder is missing.'));
    }

    theoryScriptLoading = new Promise((resolve, reject) => {
      const failed = () => {
        theoryScriptLoading = null;
        reject(new Error('Could not load Theory Crafting.'));
      };
      const loadTheory = () => loadLateScript(placeholder, resolve, failed);
      // Keep both scripts lazy, and execute the pure dependency first.
      if (typeof TheoryEngine !== 'undefined') loadTheory();
      else loadLateScript(enginePlaceholder, loadTheory, failed);
    });
  }

  return theoryScriptLoading.then(run);
}

/* Theory Crafting's arithmetic alone, for a page that counts with it but does not show it. */
let theoryEngineLoading = null;
function ensureTheoryEngine() {
  if (typeof TheoryEngine !== 'undefined') return Promise.resolve(true);
  if (!theoryEngineLoading) {
    theoryEngineLoading = new Promise((resolve, reject) => {
      const placeholder = document.querySelector('script[data-lazy-src="theory-engine.js"]');
      const failed = () => { theoryEngineLoading = null; reject(new Error('Could not load the Theory engine.')); };
      if (placeholder) loadLateScript(placeholder, () => resolve(true), failed); else failed();
    });
  }
  return theoryEngineLoading;
}

/*
 * A module script added after the page has loaded, asked of the server first.
 *
 * A browser keeps a script it has seen and, for one inserted late, often hands
 * that copy back even after a hard reload - so a change to the Index or to
 * Theory Crafting could go on not being there for somebody who had already
 * opened it once. One revalidating request refreshes the cached copy (the
 * server answers "not modified" when nothing changed), and the script tag then
 * reads the fresh one. A copy opened from disk has no server to ask and loads
 * as it always did.
 *
 * The built page names each file with a digest of its bytes, so a changed file
 * already has a new address and that first request would only download the
 * script a second time: with a version, the script tag alone is enough.
 */
function loadLateScript(placeholder, onload, onerror) {
  // The built page names each lazy file with a digest of its bytes (tools/build-standalone.js).
  const version = placeholder.dataset.version;
  const src = placeholder.dataset.lazySrc + (version ? '?v=' + encodeURIComponent(version) : '');
  const add = () => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = onload;
    script.onerror = () => { script.remove(); onerror(); };
    placeholder.before(script);
  };
  const served = /^https?:$/.test(location.protocol) && typeof fetch === 'function';
  if (!served || version) { add(); return; }
  fetch(src, { cache: 'no-cache' }).catch(() => {}).then(add);
}

/*
 * What a tool shows while its files come in.
 *
 * Somebody from the game, walking along a bar as it fills, and how much has
 * arrived under them. In the middle of the window, over whatever is there: the
 * tool's empty frames when its address was opened, the dark when it was
 * reached from the front page (.ring-sheet, which stays shut until the tool is
 * ready). Only once there is a wait worth showing - a tool that opens at once
 * never does - and put away with it, by hide() where the dark opens.
 *
 * `LOADS` is the files a tool cannot open without. Their sizes come from the
 * build (BUNDLE.sizes): the server compresses them, so what it says of their
 * length is not what arrives here. The page read from web/ has no sizes, and
 * says only what has come.
 */
const LOADS = {
  index: ['assets/index/index.json'],
  theory: ['assets/theory/theorycraft.json', 'assets/theory/access.json']
};
const LOAD_AFTER = 250;                  // ms a tool may take before there is anything to show
const loadingPicture = (() => {
  const got = new Map();                 // bytes in, by file
  let box = null, timer = 0, files = [], dark = false;
  /*
   * The character played here, without its pet, if its picture has already
   * come down for the front page, never one to be fetched ahead of the tool's
   * own files; else one of the dozen that walk past the Skin Viewer's module.
   */
  function walker() {
    const roster = typeof Roster !== 'undefined' ? Roster.store() : null;
    const one = roster && (roster.active() || roster.list()[0]);
    const look = one && one.art ? Roster.lookHtml({ art: { hero: one.art.hero } }, 64) : '';
    const sheets = [...look.matchAll(/url\('([^']+)'\)/g)].map(match => new URL(match[1], document.baseURI).href);
    return sheets.length && sheets.every(url => performance.getEntriesByName(url).length) ? look
      : '<i class="load-hero" style="--who:' + Math.floor(Math.random() * 12) + '"></i>';
  }
  const mb = bytes => (bytes / 1048576).toFixed(1);
  function say() {
    if (!box) return;
    const sum = of => files.reduce((all, file) => all + (of(file) || 0), 0);
    const sizes = (BUNDLE && BUNDLE.sizes) || {}, all = sum(file => sizes[file]), here = sum(file => got.get(file));
    box.classList.toggle('is-uncounted', !all);
    box.style.setProperty('--at', all ? Math.min(1, here / all).toFixed(3) : '.5');
    box.lastChild.innerHTML = '<b>' + mb(here) + '</b>' + (all ? ' / ' + mb(all) : '') + ' MB';
  }
  function hide() {
    clearTimeout(timer);
    delete document.body.dataset.loading;
    if (box) box.remove();
    box = null;
  }
  function show(page, until) {
    hide();
    // The kept copy has everything inside it: nothing comes in.
    if (BUNDLE && BUNDLE.cardImages) return;
    files = LOADS[page];
    document.body.dataset.loading = page;
    const waiting = lateToolWaiting(page);
    if (waiting) waiting.hidden = true;
    const mine = timer = setTimeout(() => {
      box = document.createElement('div');
      box.className = 'load-picture';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-label', 'Loading ' + LATE_TOOLS[page].name);
      box.innerHTML = '<div class="load-who" aria-hidden="true">' + walker() + '</div><div class="load-bar"></div><p aria-hidden="true"></p>';
      document.body.append(box);
      say();
    }, LOAD_AFTER);
    // Behind the dark there may be pictures still to come: it stays until the dark opens (behind).
    Promise.resolve(until).finally(() => { if (timer === mine && !dark) hide(); });
  }
  /* Said by whoever shuts the dark on a tool (Ring.chose), and again as it opens. */
  function behind(yes) {
    dark = yes;
    if (!yes) hide();
  }
  return { show, hide, behind, count(file, bytes) { got.set(file, bytes); say(); } };
})();
/* A file as text, counted while it comes in. */
async function readCounted(url, options) {
  loadingPicture.count(url, 0);
  const answer = await fetch(url, options);
  if (!answer.ok) throw new Error('HTTP ' + answer.status);
  if (!answer.body || !answer.body.getReader) return answer.text();
  const reader = answer.body.getReader(), letters = new TextDecoder();
  let text = '', here = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + letters.decode();
    text += letters.decode(value, { stream: true });
    here += value.length;
    loadingPicture.count(url, here);
  }
}
window.readCounted = readCounted;

/*
 * A tool that could not be fetched says so, with a way to ask again, instead
 * of standing on "Loading" for good. Only when the tool really is missing -
 * its scripts, or the data it said it cannot open without (missingData): any
 * other error from a tool that did load keeps to the console.
 */
const LATE_TOOLS = {
  index: { name: 'The Index', here: () => typeof RealmIndex !== 'undefined' && typeof RealmIndexBrowse !== 'undefined' },
  theory: { name: 'Theory Crafting', here: () => typeof TheoryCraft !== 'undefined' },
  news: { name: 'What’s New', here: () => false },
  pets: { name: 'The Pet Fame Calculator', here: () => typeof PetFame !== 'undefined' },
  /* Its script can be here and its pictures not. A module that failed is asked for again only by a new page. */
  skins: { name: 'The Skin Viewer', here: () => skinViewerUp, again: () => (window.SkinViewer ? routeFromHash() : location.reload()) }
};
let askedAgain = '';
function lateToolFailed(page) {
  return error => {
    console.error(error);
    const tool = LATE_TOOLS[page];
    const host = $(PAGES[page]);
    if (!tool || (tool.here() && !(error && error.missingData)) || !host || document.body.dataset.page !== page) return false;
    let note = host.querySelector('.late-failed');
    if (!note) {
      note = document.createElement('p');
      note.className = 'late-failed';
      note.setAttribute('role', 'alert');
      const head = host.querySelector('.masthead');
      if (head) head.after(note); else host.prepend(note);
    }
    // The Index's list says "Loading" until its script draws it: not while this is shown.
    const waiting = lateToolWaiting(page);
    if (waiting) waiting.hidden = true;
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'link-button';
    again.textContent = 'Try again';
    // showPage puts the note away and asks for the scripts again.
    again.addEventListener('click', () => { if (document.body.dataset.page === page) { askedAgain = page; (tool.again || routeFromHash)(); } });
    const still = document.createElement('i');
    still.className = 'late-failed-hero';
    still.setAttribute('aria-hidden', 'true');
    note.replaceChildren(still, tool.name + ' could not be loaded. Check your connection, then ', again, '.');
    // Asked by keyboard and refused again: the button under the finger is the new one.
    if (askedAgain === page && document.activeElement === document.body) again.focus();
    askedAgain = '';
    return false;
  };
}
function lateToolWaiting(page) {
  const mid = page === 'index' ? $('ixbMid') : null;
  return mid ? mid.querySelector('.ixb-none') : null;
}
// Each new attempt (Try again, or coming back to the page) starts without the old note.
function clearLateToolFailure(page) {
  const host = LATE_TOOLS[page] ? $(PAGES[page]) : null;
  const note = host ? host.querySelector('.late-failed') : null;
  if (!note) return;
  note.remove();
  const waiting = lateToolWaiting(page);
  if (waiting) waiting.hidden = false;
}

/*
 * The Pet Fame Calculator reads three files the first time it is opened - its arithmetic,
 * what the client says about pets and food, and the page itself - and nobody who came for
 * another tool pays for them. They go in that order, each needing the one before.
 */
let petsScriptLoading = null;
/* Only the Pet Fame Calculator's data: the Characters page names pets without opening the calculator. */
let petDataLoading = null;
/*
 * The player's corner on the home page: the character last played, drawn
 * from the sprite it keeps (roster.js), and the Training Ground taking it
 * along. The single-file copy has no Training Ground to go to.
 */
/*
 * Where the Training Ground page is. The build assembles it as training/index.html
 * beside the page it serves, and writes the entry under the world into that page.
 * The page as it is in web/ (the local preview) has neither: web/training holds
 * only the parts, so it goes to the last build's copy in docs/.
 */
function trainingPage() {
  const built = document.querySelector('.training-entry:not([data-from-web])');
  return BUNDLE || built || !/\/web\/(index\.html)?$/.test(location.pathname) ? 'training/' : '../docs/training/';
}
/* The character in hand, as every door to the Training Ground brings it. */
function characterInHand() {
  const roster = typeof Roster === 'undefined' ? null : Roster.store(), one = roster && (roster.active() || roster.list()[0]);
  return one ? '?character=' + encodeURIComponent(one.id) : '';
}
let homeHeroWired = false;
function drawHomeHero() {
  if (typeof Roster === 'undefined') return;
  const roster = Roster.store();
  if (!homeHeroWired) {
    homeHeroWired = true;
    roster.subscribe(() => { if (document.body.dataset.page === 'home') drawHomeHero(); });
    showTrainingEntry();
  }
  const one = roster.active() || roster.list()[0] || null;
  const art = $('homeHeroArt'), name = $('homeHeroName'), line = $('homeHeroLine');
  if (!art || !name || !line) return;
  art.innerHTML = one ? Roster.lookHtml(one, 34) : '';
  name.textContent = one ? one.name : 'One character, every tool.';
  line.innerHTML = !one ? ''
    : one.stats ? '<span class="home-plate-bar is-hp"><b>HP</b>' + one.stats.hp + '</span><span class="home-plate-bar is-mp"><b>MP</b>' + one.stats.mp + '</span>'
    : '<span class="home-plate-class">' + html(one.klass || 'No class yet') + '</span>';
  const training = document.querySelector('.training-entry');
  if (training) training.setAttribute('href', trainingPage() + 'bosses/' + characterInHand());
}

/*
 * The Training Ground under the world. The build writes it into the page it
 * serves (tools/build-standalone.js, <!--TRAINING_ENTRY-->); the page as it
 * is in web/ has only the marker, so there it is fetched and put in the same
 * place. The single-file copy has no Training Ground to go to.
 */
function showTrainingEntry() {
  if (BUNDLE || document.querySelector('.training-entry')) return;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT);
  let mark = null;
  while (!mark && walk.nextNode()) if ((walk.currentNode.nodeValue || '').trim() === 'TRAINING_ENTRY') mark = walk.currentNode;
  if (!mark) return;
  const text = file => fetch('training/' + file).then(r => (r.ok ? r.text() : ''));
  Promise.all([text('entry.html'), text('entry.css')]).then(([markup, css]) => {
    if (!markup || !mark.parentNode || document.querySelector('.training-entry')) return;
    const holder = document.createElement('template');
    holder.innerHTML = '<style>' + css + '</style>' + markup;
    for (const link of holder.content.querySelectorAll('a.training-entry')) {
      link.setAttribute('data-from-web', '');
      link.setAttribute('href', trainingPage());
    }
    mark.replaceWith(holder.content);
    drawHomeHero();
  }).catch(() => {});
}

/*
 * The Training Ground opens over the home page: its hall of windows comes up in
 * a layer above the world, which stays there behind the glass. The hall's own
 * "Back to the home" and Escape close the layer (the hall asks by a message);
 * a fight chosen in it is played in the layer too. A click with a modifier
 * still opens the page itself.
 */
function openTrainingOverlay(href, arrived) {
  if (document.querySelector('.training-overlay')) return;
  if (!arrived) {
    const asked = new URL(href, location.href);
    pushLayer('#training' + asked.search + asked.hash);
  }
  const from = document.activeElement;
  const layer = document.createElement('div');
  layer.className = 'training-overlay';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', 'Training Ground');
  const frame = document.createElement('iframe');
  frame.title = 'Training Ground';
  frame.src = href;
  frame.allow = 'fullscreen; gamepad';
  layer.appendChild(frame);
  document.body.appendChild(layer);
  document.body.classList.add('training-open');
  // The glass shows once the page inside says it is drawn, fonts and pictures in; one that never says shows after a while.
  // Not on its load event: that came before its fonts and pictures, and the hall flickered in.
  const show = () => layer.classList.add('is-ready');
  const fallback = setTimeout(show, 3000);
  let closing = false;
  const remove = () => {
    if (!layer.isConnected) return;      // said twice: a second step back would leave the page under it
    window.removeEventListener('message', onMessage);
    document.removeEventListener('keydown', onKey);
    clearTimeout(fallback);
    layer.remove();
    leaveLayer('training');
    // To what opened it; or to its card, or the menu's own button when the panel it was chosen in has folded.
    const back = [from, document.querySelector('a.training-entry'), document.querySelector('.site-nav-open')]
      .find(one => one && one !== document.body && one.getClientRects().length);
    if (back) back.focus({ preventScroll: true });
  };
  // The hall sinks its windows first, then says close; the veil lifts while they sink.
  const leaving = () => {
    if (closing) return;
    closing = true;
    document.body.classList.remove('training-open');
    layer.classList.add('is-leaving');
  };
  const onMessage = event => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow || !event.data) return;
    const type = event.data.type;
    if (type === 'realm-tools/training-ready') show();
    else if (type === 'realm-tools/training-leaving') leaving();
    else if (type === 'realm-tools/training-close') { leaving(); setTimeout(remove, 200); }
  };
  // Escape while the page has the keys, or the browser's Back: ask the hall to leave; a page that does not answer (a fight) is closed here.
  const ask = () => {
    if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'realm-tools/training-leave' }, location.origin);
    setTimeout(() => { if (!closing) { leaving(); setTimeout(remove, 420); } }, 160);
  };
  const onKey = event => { if (event.key === 'Escape') ask(); };
  layer.addEventListener('rotmg-leave', ask);
  window.addEventListener('message', onMessage);
  document.addEventListener('keydown', onKey);
  frame.addEventListener('load', () => frame.focus(), { once: true });
}
document.addEventListener('click', event => {
  const link = event.target instanceof Element ? event.target.closest('a.training-entry') : null;
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  openTrainingOverlay(link.href);
});

/* The Pet Fame Calculator's engine alone: the pets' abilities and what each does (the Characters page). */
let petEngineLoading = null;
function loadPetEngine() {
  if (typeof PetFameEngine !== 'undefined') return Promise.resolve();
  if (!petEngineLoading) {
    const holder = document.querySelector('script[data-lazy-src="pet-fame-engine.js"]');
    petEngineLoading = holder ? new Promise((resolve, reject) => {
      loadLateScript(holder, resolve, () => { petEngineLoading = null; reject(new Error('Could not load the pet abilities.')); });
    }) : Promise.reject(new Error('The pet engine placeholder is missing.'));
  }
  return petEngineLoading;
}

function loadPetData() {
  if (typeof PetFameData !== 'undefined') return Promise.resolve();
  if (petsScriptLoading) return petsScriptLoading;
  if (!petDataLoading) {
    const holder = document.querySelector('script[data-lazy-src="pet-fame-data.js"]');
    petDataLoading = holder ? new Promise((resolve, reject) => {
      loadLateScript(holder, resolve, () => { petDataLoading = null; reject(new Error('Could not load the pets.')); });
    }) : Promise.reject(new Error('The pet data placeholder is missing.'));
  }
  return petDataLoading;
}

function ensurePetsPage() {
  const run = () => (typeof PetFame === 'undefined' ? false : PetFame.start());
  if (typeof PetFame !== 'undefined') return Promise.resolve(run());
  if (!petsScriptLoading) {
    const names = ['pet-fame-engine.js', 'pet-fame-data.js', 'pet-fame.js'];
    const holders = names.map(name => document.querySelector('script[data-lazy-src="' + name + '"]'));
    if (holders.some(holder => !holder)) return Promise.reject(new Error('A Pet Fame script placeholder is missing.'));
    petsScriptLoading = holders.reduce((chain, holder) => chain.then(() => new Promise((resolve, reject) => {
      // Already read for the Characters page.
      if (holder.dataset.lazySrc === 'pet-fame-data.js' && petDataLoading) { petDataLoading.then(resolve, reject); return; }
      if (holder.dataset.lazySrc === 'pet-fame-engine.js' && petEngineLoading) { petEngineLoading.then(resolve, reject); return; }
      loadLateScript(holder, resolve, () => { petsScriptLoading = null; reject(new Error('Could not load the Pet Fame Calculator.')); });
    })), Promise.resolve());
    // Whichever of the three failed, the next opening asks again.
    petsScriptLoading.catch(() => { petsScriptLoading = null; });
  }
  return petsScriptLoading.then(run);
}

let indexScriptLoading = null;
function ensureIndexPage(open) {
  // The cards' own data (web/fiches-c.js) is read from here on, beside the Index, not by the home page.
  const cards = typeof window !== 'undefined' ? window.RealmCardExtras : null;
  if (cards && typeof cards.warm === 'function') cards.warm();
  /*
   * The records are asked for beside the scripts that read them rather than
   * after, and without them there is no page to draw: the built site says so
   * here, before anything has been written on it.
   */
  const records = typeof BUNDLE !== 'undefined' && BUNDLE && !BUNDLE.sources.indexText && document.body.dataset.page === 'index'
    ? sharedIndexText().catch(error => { error.missingData = true; throw error; }) : null;
  if (records) records.catch(() => {});
  const run = async () => {
    await records;
    if (typeof RealmIndex === 'undefined') return false;
    if (document.body.dataset.page !== 'index') return true;
    // Both APIs expose the whole first-start promise. Keep that promise
    // attached to the navigation so the black cover stays down through
    // parsing, facet construction and the first Index render.
    const ready = open ? RealmIndex.open(open) : RealmIndex.start();
    // The families, the list and their filters (web/index-browse.js) are drawn once the records are read.
    if (typeof RealmIndexBrowse === 'undefined') return ready;
    return Promise.resolve(ready).then(ok => RealmIndexBrowse.mount().then(() => ok));
  };

  if (typeof RealmIndex !== 'undefined' && typeof RealmIndexBrowse !== 'undefined') return Promise.resolve(run());

  if (!indexScriptLoading) {
    const late = name => new Promise((resolve, reject) => {
      if (name === 'index-search.js' ? typeof IndexSearch !== 'undefined'
        : name === 'index-filter.js' ? typeof IndexFilter !== 'undefined'
        : name === 'index-grouping.js' ? typeof IndexGrouping !== 'undefined'
        : name === 'index-families.js' ? typeof IndexFamilies !== 'undefined'
        : name === 'index-page.js' ? typeof RealmIndex !== 'undefined' : typeof RealmIndexBrowse !== 'undefined') { resolve(); return; }
      const placeholder = document.querySelector('script[data-lazy-src="' + name + '"]');
      if (!placeholder) { reject(new Error('Index script placeholder is missing: ' + name)); return; }
      loadLateScript(placeholder, resolve, () => reject(new Error('Could not load ' + name + '.')));
    });
    // Pure Index models, then the card's records and browse interface.
    indexScriptLoading = new Promise((resolve, reject) => {
      late('index-search.js').then(() => late('index-filter.js')).then(() => late('index-grouping.js')).then(() => late('index-families.js')).then(() => late('index-page.js')).then(() => late('index-browse.js')).then(resolve, error => {
        indexScriptLoading = null;
        reject(error);
      });
    });
  }

  return indexScriptLoading.then(run);
}

let enchantPageLoading = null;
function ensureEnchantPage() {
  if (enchantPageLoading) return enchantPageLoading;

  enchantPageLoading = Promise.resolve(appLoading)
    .then(() => {
      if (!state.ready) return false;
      // A total left half-way stopped when the page went.
      if (state.openTotal) renderTabs();
      const owed = () => {
        if (document.body.dataset.page !== 'enchant') return;
        state.calcStale = false;
        refresh();
      };
      if (state.itemArt) { if (state.calcStale) owed(); return true; }
      return ensureItemArt().then(() => { owed(); return true; });
    })
    .finally(() => {
      enchantPageLoading = null;
    });

  return enchantPageLoading;
}

function ensureNewsPage() {
  if (typeof WhatsNew === 'undefined') return Promise.resolve(false);
  if (document.body.dataset.page !== 'news') return Promise.resolve(true);
  // The Index first: the page reads what every thing is from it, and its card opens in a window of the page.
  return ensureIndexPage().catch(() => false)
    .then(() => WhatsNew.init(BUNDLE && BUNDLE.whatsNew));
}

let skinPageLoading = null;
let skinViewerUp = false;
function ensureSkinPage() {
  const mount = () => {
    if (!window.SkinViewer) throw new Error('Could not load the Skin Viewer.');
    if (document.body.dataset.page !== 'skins') return true;

    return window.SkinViewer.mount(
      $('skinViewerRoot'),
      { integrated: true }
    ).then(viewer => {
      skinViewerUp = true;
      if (document.body.dataset.page === 'skins') viewer.setActive(true);
      return true;
    });
  };

  if (window.SkinViewer) return Promise.resolve(mount());
  if (skinPageLoading) return skinPageLoading;

  /*
   * app.js is immediately before the Skin Viewer module in index.html.
   * On a direct #skins cold start the parser has therefore not reached that
   * module yet. DOMContentLoaded waits for module scripts, after which mount()
   * either exists and exposes its whole createViewer promise, or the module
   * genuinely failed and the page says so.
   */
  const parsed = document.readyState !== 'loading' ? Promise.resolve() : new Promise(resolve => {
    document.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
  });
  skinPageLoading = parsed.then(mount).finally(() => {
    skinPageLoading = null;
  });

  return skinPageLoading;
}

/*
 * Reached by the keyboard, a page starts at its title: what was pressed has
 * gone with the page it was on, and the browser would leave the keyboard - and
 * a screen reader - at the top of the document with nothing said. The menu can
 * stand in for the title (site-nav.css): then it is the page itself.
 */
let byKeys = false;
document.addEventListener('keydown', () => { byKeys = true; }, true);
document.addEventListener('pointerdown', () => { byKeys = false; }, true);
function standAt(page) {
  for (const one of [page && page.querySelector('h1'), page]) {
    if (!one) continue;
    one.tabIndex = -1;
    one.focus({ preventScroll: true });
    if (document.activeElement === one) return;
  }
}

function showPage(name) {
  if (state.picker) closePicker();
  // Theory's first question is a modal window: left open behind another page, it kept that page from the mouse and the keyboard.
  const asking = $('tcWelcome');
  if (name !== 'theory' && asking && asking.open) asking.close();
  // The kept copy has no map in it to open.
  const wideOpen = name === 'realm' && !(BUNDLE && BUNDLE.cardImages);
  const here = key => Boolean(PAGES[key]) && Boolean($(PAGES[key]));
  const page = wideOpen ? 'home' : (here(name) ? name : 'home');
  for (const [key, id] of Object.entries(PAGES)) {
    const node = $(id);
    if (node) node.hidden = key !== page;
  }
  document.body.dataset.page = page;
  // Navigation normally relies on settled() watching fetches and images.
  // A dynamically inserted script is invisible to that watcher until it has
  // finished downloading, so expose its own promise to the black cover.
  pageLoading = Promise.resolve();
  clearLateToolFailure(page);
  loadingPicture.hide();
  if (page === 'enchant') {
    pageLoading = ensureEnchantPage().then(ok => {
      if (ok) openWantedSetup();
      return ok;
    }).catch(error => {
      console.error(error);
      return false;
    });
  }
  if (page === 'fame') {
    pageLoading = openFamePage().then(ok => {
      if (ok && FamePage.openWanted) FamePage.openWanted();
      // The tiles are fitted to the room, which a window resized while another
      // tool was open may have changed.
      // render() ends by fitting them again, and redraws nothing that has not changed.
      if (ok) requestAnimationFrame(() => { if (document.body.dataset.page === 'fame') FamePage.render(); });
      return ok;
    }).catch(error => {
      console.error(error);
      return false;
    });
  }
  // What's New reads its own index the first time it is opened, the same way
  // Fame Sweep does: it is a megabyte of pictures and nobody who came for the
  // calculator should pay for it.
  if (page === 'news') {
    pageLoading = ensureNewsPage().catch(lateToolFailed('news'));
  }
  /*
   * And the same for theory crafting, which is most of a megabyte of items,
   * enchantments and things to hit. It reads it once, the first time it is
   * asked for, and nobody who came for the enchanter pays for it.
   */
  if (page === 'theory') {
    pageLoading = ensureTheoryPage().catch(lateToolFailed('theory'));
  }
  /*
   * And the index, which is some twelve megabytes of records: it is read
   * the first time somebody asks for it and not a moment before, the same way
   * the other two heavy pages are.
   */
  if (page === 'pets') {
    pageLoading = ensurePetsPage().catch(lateToolFailed('pets'));
  }
  // A tool's tabs and picker draw each character as it looks: a character made in a tool gets its picture here.
  if ((page === 'theory' || page === 'enchant' || page === 'fame' || page === 'pets') && typeof CharactersPage !== 'undefined') {
    CharactersPage.fillArt().catch(() => {});
  }
  // The shared list of characters (roster.js); it reads the pets' names off the Pet Fame data.
  if (page === 'characters' && typeof CharactersPage !== 'undefined') {
    pageLoading = CharactersPage.start({ loadPets: () => Promise.all([loadPetData(), loadPetEngine().catch(() => {})]), useItemSheet: ensureItemArt, get trainingPage() { return trainingPage(); } }).catch(error => {
      console.error(error);
      return false;
    });
  }
  if (page === 'index') {
    pageLoading = ensureIndexPage().catch(lateToolFailed('index'));
  }
  if (page === 'skins') {
    pageLoading = ensureSkinPage().catch(lateToolFailed('skins'));
  } else if (window.SkinViewer) {
    window.SkinViewer.unmount();
  }
  if (LOADS[page]) loadingPicture.show(page, pageLoading);
  /*
   * The frame is asked for while the browser is idle, and only on the page
   * that holds it. Anything else that was open is put away.
   */
  if (page === 'home') drawHomeHero();
  if (page === 'home') {
    /* Not in the column: the world is put away there, and the frame waits
       until the atlas is opened (see where the ring is laid out). */
    const whenIdle = () => { if (document.body.dataset.ring !== 'list' || globeWide()) pointAtAtlas(); };
    if (window.requestIdleCallback) requestIdleCallback(whenIdle, { timeout: 1500 });
    else setTimeout(whenIdle, 700);
  }
  /*
   * The ring is an arrangement of the home page rather than a page of its
   * own, so coming home puts back whichever of the two you last chose, and
   * opening the atlas out to the window takes it off for as long as that
   * lasts - without forgetting that you wanted it.
   */
  if (typeof Ring !== 'undefined') {
    /* The arrangement is brought up first and stood aside second, in that
       order and every time. Arriving straight at `#realm` - a bookmark, a
       reload with the map open - is a home page that has never been built
       standing in the state that only makes sense once it has: without this
       the ring is still off when the map is asked for, the map finds no
       arrangement to open out of, and falls back on hauling the panel from
       the other front page across the window. */
    if (page !== 'home') Ring.set(false, false);
    // While the atlas cannot be had the cards stand in, rather than the ring round a hole.
    else if (!atlasFailed || wideOpen) { Ring.wanted(); Ring.aside(wideOpen); }
  }
  if (page === 'home' && (typeof Ring === 'undefined' || !Ring.is())) dressHomeCards();

  setGlobe(wideOpen);
  paceAtlas();
  window.scrollTo(0, 0);

  /*
   * The page that just became visible rises into place rather than cutting in,
   * on the same curve as the cards inside it. It has to be unhidden first for
   * the starting state to take, hence the one-frame delay before releasing it.
   *
   * A page that just became visible, and no other. Opening the atlas out is
   * not an arrival - the page it happens on was already here, and nothing
   * about it changed but what the world in the middle is showing. Replaying
   * the arrival on it was the whole of what looked like a second world being
   * drawn: for a third of a second the page it is on starts at nothing and
   * rises, so the frame that fills the window goes with it, and what is
   * behind the frame - the drifting realms, which are only ever invisible
   * because the world covers them - comes through as if it had been waiting
   * there.
   *
   * And never the ring at all. Its page is the world: ground does not rise
   * into place. Worse, the transform that would lift it makes the page a
   * containing block, and a containing block takes `position: fixed` away
   * from the window - so for as long as the lift lasts, the frame is laid out
   * inside a box the size of the page and the world sits in a rectangle off
   * the middle of the screen. That is the boxed atlas, and it was never a
   * second one.
   */
  const arrived = page !== shownPage;
  shownPage = page;
  if (arrived && byKeys) standAt($(PAGES[page]));
  const ground = page === 'home' && document.body.dataset.home === 'ring';
  if (!arrived || ground) return;
  for (const node of [$(PAGES[page]), page === 'home' ? $('homeCards') : null]) {
    if (!node) continue;
    clearTimeout(node.arrivalTimer);
    node.classList.remove('page-entering', 'is-fresh');
    void node.offsetWidth;
    node.classList.add(node.id === 'homeCards' ? 'is-fresh' : 'page-entering');
    if (node.id !== 'homeCards') {
      node.arrivalTimer = setTimeout(() => node.classList.remove('page-entering'), 30);
    }
  }
}

function routeFromHash() {
  /*
   * The address may carry more than the page: a build handed over from one
   * tool to another rides behind a question mark, and the page is the part
   * in front of it.
   */
  const route = RealmRoutes.parse(location.hash);
  showPage(route.page);
  if (route.page === 'index' && route.open) {
    pageLoading = ensureIndexPage(route.open).catch(lateToolFailed('index'));
    loadingPicture.show('index', pageLoading);
  }
  return pageLoading;
}

window.openIndexRecord = async function (id) {
  const hash = RealmRoutes.indexHash(id);
  if (!hash) return false;
  if (location.hash !== '#' + hash) location.hash = hash;
  showPage('index');
  await ensureIndexPage();
  if (typeof RealmIndex === 'undefined') return false;
  return RealmIndex.open(id);
};

window.openSkinViewerTarget = async function (target) {
  // The single-file copy has no Skin Viewer to go to.
  if (!target || typeof target !== 'object' || !$(PAGES.skins)) return false;
  // The address may already carry a look (#skins?skin=…): the viewer puts the new one in its place.
  if (RealmRoutes.parse(location.hash).page !== 'skins') location.hash = 'skins';
  showPage('skins');
  // Not here yet, or not coming: the page says which.
  if (!window.SkinViewer) return false;
  const viewer = await window.SkinViewer.mount(
    $('skinViewerRoot'),
    { integrated: true }
  );
  viewer.setActive(true);
  return viewer.select(target);
};

document.addEventListener('click', event => {
  const go = event.target.closest('[data-go]');
  if (!go) return;
  event.preventDefault();
  const to = go.dataset.go;
  if (to !== 'realm' || !pushLayer('#realm')) location.hash = to === 'home' ? '' : to;
  routeFromHash();
});
/* The Training Ground, asked for by the address: over the page that is there. */
function trainingFromHash() {
  // Not in the single-file download, which has no Training Ground (and no Training button).
  if (BUNDLE && !document.querySelector('a.training-entry')) return false;
  let asked = location.hash.slice('#training'.length);
  try { asked = decodeURIComponent(asked); } catch (error) { asked = ''; }
  // An address that names no character brings the one in hand, as every other door does.
  if (!/^[?#]/.test(asked)) asked = '';
  if (asked[0] !== '?') asked = characterInHand() + asked;
  openTrainingOverlay(trainingPage() + 'bosses/' + asked, true);
  return true;
}
window.addEventListener('hashchange', event => {
  if (layerOf(location.hash) === 'training' && trainingFromHash()) return;
  const training = document.querySelector('.training-overlay');
  if (training) training.dispatchEvent(new Event('rotmg-leave'));
  // Off a layer and back on the page under it, which stands as it was left: not opened a second time, nor taken to its top.
  const page = RealmRoutes.parse(location.hash).page;
  const stands = page === 'realm' ? globeWide() : page === document.body.dataset.page && !globeWide();
  if (stands && layerOf(new URL(event.oldURL || location.href).hash)) return;
  routeFromHash();
});

/*
 * The pictures on the way-in cards, resolved the same way as every other
 * sprite: from disk when the page is served, from the bundle when it is the
 * single-file copy, where "../data" does not exist.
 *
 * Written as something that dresses one node rather than a loop over the
 * page, because the ring builds its own cards long after this file has run
 * and would otherwise have to keep a second copy of the strip arithmetic -
 * and a second copy is the one that goes stale.
 */
function dressArt(image) {
  const path = String(image.dataset.art || '');
  /*
   * Two kinds of picture, told apart by where they are asked for.
   *
   * Nearly all of them are sprites cut out of the client and read from the
   * data folder. One is a frame of a creature, which the site already carries
   * beside itself for What's New - and which the single-file copy does not
   * carry beside anything, because it has no beside: the build reads those
   * frames into the bundle under their own file names, so that is where this
   * looks when there is a bundle to look in.
   */
  let src;
  if (path.startsWith('assets/')) {
    /* Beside the page. Most of those are carried across by the build and can
       simply be asked for; the odd one is a creature's frame that only ever
       travelled inside the bundle, under its own file name, so that is looked
       at first and the path stands as the answer when it is not there. The
       served page may know a lighter copy of it by another address. */
    const file = path.slice(path.lastIndexOf('/') + 1);
    const kept = BUNDLE && BUNDLE.whatsNew && BUNDLE.whatsNew.art;
    src = (kept && kept[file]) || (BUNDLE && ((BUNDLE.cardImages && BUNDLE.cardImages[path]) || (BUNDLE.beside && BUNDLE.beside[path]))) || path;
  } else {
    const [folder, file] = path.split('/');
    src = folder && file ? asset('GUI Files', folder, file) : '';
  }
  if (!src) { image.remove(); return; }
  /*
   * One picture, or twenty on a strip. The index's book is an animation, so
   * its card holds the strip as a background and walks along it; an image
   * would have to be told the size of one frame, and the card would rather
   * decide its own size.
   */
  if (image.tagName === 'IMG') { if (image.getAttribute('src') !== src) image.src = src; return; }
  image.style.backgroundImage = 'url(' + src + ')';
  /*
   * How many frames there are is the strip's own business, not something the
   * stylesheet should be told twice. The cells are square, so the count is the
   * picture's width over its height - and the animation is written out here
   * because steps() cannot be given a custom property.
   */
  const strip = new Image();
  strip.addEventListener('load', () => {
    const many = Math.max(1, Math.round(strip.naturalWidth / strip.naturalHeight));
    image.style.backgroundSize = (many * 100) + '% 100%';
    /*
     * Forward and back rather than round and round, and slowly.
     *
     * The strip is the light coming and going over an open book, so running it
     * one way and jumping back to the start read as a loop of film rather than
     * as a light breathing. Alternating turns the same eight drawings into a
     * rise and a fall, and holds the quiet frame at each end for a beat, which
     * is where the pause belongs. A quarter of a second a frame: any faster
     * and the sparkle flickers instead of glimmering.
     */
    /*
     * Two kinds of strip. A book's pages go forward and back, because the
     * strip is a light moving over it and a light that jumps home is a light
     * blinking. A row of people walking past only ever goes one way: coming
     * back would be the parade reversing into itself.
     */
    /* On the ring the pulse is the frame's, not the picture's (see .ring-art in the stylesheet). */
    const pulse = image.closest('.ring-art') ? '' : ', enchanting 4.4s ease-in-out infinite';
    image.style.animation = image.classList.contains('is-walk')
      ? 'index-book ' + (many * 0.18).toFixed(2) + 's'
        + ' steps(' + many + ', jump-none) infinite'
      : 'index-book ' + (many * 0.26).toFixed(2) + 's'
        + ' steps(' + many + ', jump-none) infinite alternate'
        + pulse;
  });
  strip.src = src;
}
/* The cards' own pictures wait until the cards stand (Ring.set): beside the ring nobody sees them. */
function dressHomeCards() {
  for (const image of document.querySelectorAll('#homeCards [data-art]')) dressArt(image);
}
for (const image of document.querySelectorAll('[data-art]')) if (!image.closest('#homeCards')) dressArt(image);


bind();
const appLoading = load();


/* --------------------------------------------------------------------
 * How many people are here.
 *
 * Three numbers: how many have ever come, how many came today, and how many
 * are on the site at this moment.
 *
 * The site is a folder of files on a static host, so nothing of ours runs
 * when somebody opens it and nothing of ours can count. The numbers come from
 * Abacus, which keeps a tally under a name and hands it back. It is told the
 * name and nothing else, and if it is away or blocked the line never appears.
 *
 * The first two are counted once a day per browser, because the question is
 * how many people came and not how many times somebody pressed reload.
 *
 * The third has no business being possible with a plain counter, and is done
 * like this: every open page adds one to a tally named after the current
 * minute, once a minute, for as long as it is the tab being looked at. A
 * minute that has finished therefore holds one mark per page that was open
 * during it, which is as close to "how many are here" as anything gets
 * without a server. The minute just gone is read rather than the one running,
 * because the one running is still filling up. A page nobody is looking at
 * stops marking, and drops out of the count within the minute.
 * ------------------------------------------------------------------ */
(function countVisitors() {
  /*
   * Only the published site is counted. A copy on localhost, a preview
   * address, or the downloaded file opened from disk is somebody working on
   * the page or keeping it, not somebody who came, and every one of them
   * would otherwise add to the real tally. Those pages never ask Abacus
   * anything, so the line stays hidden there.
   */
  const published = location.protocol === 'https:'
    && location.hostname === 'trolloutt.github.io'
    && location.pathname.startsWith('/rotmg-tools/');
  if (!published) return;
  const ABACUS = 'https://abacus.jasoncameron.dev/rotmg-realm-atlas/';
  const put = (into, n) => {
    const cell = document.getElementById(into);
    if (cell) cell.textContent = RealmI18n.number(n);
    const box = document.getElementById('seen');
    if (box) box.hidden = false;
  };
  const ask = (verb, key, into) => fetch('https://abacus.jasoncameron.dev/'
    + verb + '/rotmg-realm-atlas/' + key)
    .then(r => (r.ok ? r.json() : null))
    .then(said => { if (said && typeof said.value === 'number' && into) put(into, said.value); })
    .catch(() => { /* offline, blocked, or away: say nothing */ });

  const day = new Date().toISOString().slice(0, 10);
  let counted = null;
  try { counted = localStorage.getItem('atlas-counted'); } catch (no) { counted = null; }
  const first = counted !== day;
  if (first) { try { localStorage.setItem('atlas-counted', day); } catch (no) { /* private */ } }
  const verb = first ? 'hit' : 'get';
  ask(verb, 'all', 'seenAll');
  ask(verb, 'd' + day.replace(/-/g, ''), 'seenToday');

  // And the minute-by-minute mark that makes "here now" possible.
  const minuteName = when => 'm' + new Date(when).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  let marked = '';
  /*
   * The minute just gone is the honest number - it has finished filling, so
   * it holds one mark per page that was open during it. But a minute nobody
   * marked was never created and the service answers 404 for a name it has
   * never seen, so when that happens the minute now running is read instead.
   * It is still filling and will read low for a moment; it is never nothing,
   * because this page has just marked it.
   */
  const readHere = key => fetch('https://abacus.jasoncameron.dev/get/rotmg-realm-atlas/' + key)
    .then(r => (r.ok ? r.json() : null))
    .then(said => (said && typeof said.value === 'number' ? said.value : null))
    .catch(() => null);

  function tick() {
    if (document.hidden) return;
    const now = Date.now();
    const mine = minuteName(now);
    if (mine !== marked) { marked = mine; ask('hit', mine, null); }
    readHere(minuteName(now - 60000))
      .then(n => (n === null ? readHere(mine) : n))
      .then(n => { if (n !== null) put('seenNow', n); });
  }
  tick();
  setInterval(tick, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
})();

/* ---------------- the ring home ---------------- *
 *
 * The other front page: the modules laid round the realm rather than under
 * it. The same ways in as the cards and the same atlas behind them - it is an
 * arrangement, not a second copy of anything - and it is a switch rather than
 * a replacement, because it is prettier than the cards and harder to read,
 * and an arrival should get the readable one.
 *
 * ---- what decides what ----
 *
 * One chain, and nothing outside it gets a say:
 *
 *   the window decides how big the world is drawn;
 *   the world decides where the modules stand and how big they are;
 *   the modules decide whether this arrangement is possible at all.
 *
 * So the world is the only thing measured against the window, and everything
 * else is measured in worlds. A module is a horizontal band whose inner end
 * is an arc concentric with the world - the same curve, standing off it, so
 * it reads as something laid round the world rather than a shape that
 * happens to be near one. The band is only as long as its own contents: a
 * picture, a name, a line and, when it opens, a description. Not to the edge
 * of the window, because a band with empty room in it is a band that would
 * have given up on a narrower window for no reason, and how narrow a window
 * this arrangement survives is exactly the question the last link in the
 * chain answers.
 *
 * When the world has been squeezed to where a module can no longer show its
 * picture and its writing properly, there is no arrangement left to make and
 * the same modules become a plain column of cards with no world behind them.
 * That is also what a machine with no cursor gets, since the whole of the
 * movement is a band opening under one.
 *
 * ---- the movement ----
 *
 * A band under the cursor opens: out towards the edge of the window, in over
 * the world - its arc keeps its size and slides, so the curve stays the
 * world's curve - and sideways until the gap to its neighbour is a hairline.
 * Its leading end stops being a wall and becomes haze, so the world can be
 * seen through what is crossing it. Everything else steps back: the other
 * bands off towards their own edges and dimmed, the world under a veil.
 * Coming to the world instead puts all of them out and brings it forward.
 *
 * Nothing in here runs until the switch is thrown for the first time.
 */
/*
 * `var`, and on purpose. The router runs long before this line does, and it
 * asks whether the ring is there with `typeof` - which answers "undefined"
 * for a var that has not been reached yet and throws for a const, because a
 * const is in its temporal dead zone until its own line executes. The guard
 * has to be able to run before the thing it guards exists.
 */
var Ring = (() => {

/*
 * The arrangement, in worlds.
 *
 * CLEAR is small on purpose. The arc is the world's own curve and it is meant
 * to be read as lying on it, so it stands off by a fourteenth of a radius and
 * no more - twenty-odd pixels of daylight at any size anybody will see this
 * at. Everything that follows is paid for by that: an arc that hugs the world
 * is barely taller than the world, and three bands have to nest inside that
 * height rather than stack past it.
 *
 * REACH is the one number that is not a taste. A band's inner end is an arc,
 * and an arc of radius r says nothing at all about a height further than r
 * from its middle; past about nine tenths of the way the curve is so nearly
 * flat that the band's corner sweeps most of the way across the window. So
 * nine tenths of the arc is the whole of the height there is to stand bands
 * in, and it is a bound rather than a plan: a band is as tall as what is
 * written in it, three of them sit SPREAD of their own heights apart, and if
 * that will not go inside the bound they close up until it does.
 *
 * They used to divide that height between them instead, which is what a band
 * that runs the width of the window wants - it is a shelf, and a shelf is as
 * tall as the wall. These are not shelves. A band a hundred tall with two
 * hundred of air in it is a module that gave up on a shorter window for the
 * sake of nothing at all.
 */
const CLEAR = .09;                       // how near the arc comes to the world
const REACH = .86;                       // and how much of it a band may stand in
const OVER = -.9;                        // where its near edge goes, open
const FADE_REST = .08, FADE_OPEN = .6;   // how deep the haze runs, in worlds
const SPREAD = 1.15;                     // how far apart the bands sit, in bands
const PUSH = .32;                        // how far they stand off when it wakes
const ASIDE = .35;                       // and the share of that a neighbour steps
const GROW = .16;                        // how much bigger the world is drawn then
const ROWS = 3;

/*
 * And the module's own box, in pixels at its natural size.
 *
 * A band is this wide and no wider: two margins, a picture, a gap and a
 * column for the writing. SAY is not a taste either - it is what the longest
 * line any module leads with measures at the size it is set in, which is why
 * it is an odd number. The description is not in it and does not have to be,
 * because the band it belongs to is wider by then.
 *
 * The picture is deliberately the smaller half of this. It is a thumbnail
 * standing beside a name, not an illustration with a caption, and every
 * pixel it is given is a pixel of window the arrangement needs before it
 * will fit - which is to say, a window it gives up on for a bigger picture.
 *
 * K is what turns the box into something measured in worlds after all - the
 * scale the whole module is drawn at, which follows the world up and down
 * between two limits. Below K_MIN the writing stops being writing; above
 * K_MAX a front page starts looking like a poster.
 */
const ART = 60, SAY = 212, PAD_IN = 13, GAP_IN = 12, PAD_Y = 17;
const BAND = PAD_IN * 2 + ART + GAP_IN + SAY;
const R_NAT = 164;                       // the world this box is natural beside
const K_MIN = .85, K_MAX = 1.7;
const SAY_OPEN = .45;                    // share of the room an open band gains

/* What the world is allowed to be. R_OF_H is the proportion it looks right
   at; the rest are the sizes past which something else breaks. R_LEAST is
   the whole of the last link in the chain: under it a row is shorter than
   the block that has to stand in it, and there is no arrangement left to
   make. */
const R_OF_H = .225, R_MOST = 280, R_LEAST = 140;

/*
 * Six places, five of them taken.
 *
 * `side` is which half of the window a band lies in and `row` which of the
 * three it is, so the arrangement is declared rather than counted out - and
 * the empty place, bottom right, is empty because nothing has asked for it
 * yet. A sixth module is a sixth entry here and nothing else: the geometry
 * has always drawn three rows a side.
 */
// The kept HTML omits the Skin Viewer. Its ring must offer the same pages
// as its cards, without requesting artwork for a tool that is not present.
/* What the atlas says of itself: under the world in the wide arrangement, on
   its card in the column. */
const ATLAS_LINE = 'The living realm, zone by zone.';
const ATLAS_DETAIL = 'Fly over the whole realm, come down to its creatures, and open a zone to see who lives there and what they drop.';
const MODULES = [
  { side: -1, row: 0, go: 'enchant', name: 'Enchant Calculator',
    line: 'What an enchantment really costs.',
    detail: 'Describe the item you hold, mark what you want on it, and compare '
          + 'every artifact and every order to roll them in.',
    art: 'Page Art/Enchanting.png' },
  { side: -1, row: 1, go: 'theory', name: 'Theory Crafting',
    line: 'What a build would actually do.',
    detail: 'Dress a class in anything the game has, enchant every slot, and '
          + "watch the damage move as the enemy's defense rises.",
    art: 'Page Art/Forge.png' },
  { side: -1, row: 2, go: 'fame', name: 'Fame Sweep',
    line: 'Which dungeons are worth the trip.',
    detail: 'Tick off what you have finished and it works out what the '
          + 'collection bonuses have paid, and where to go next.',
    art: "Dungeon Icons/Oryx's Sanctuary.gif" },
  { side: 1, row: 0, go: 'index', name: 'Index',
    line: 'Everything the game has, in one place.',
    detail: RealmI18n.t('home.index.detail'),
    art: 'Page Art/Index.png', film: true },
  { side: 1, row: 1, go: 'skins', name: 'Skin Viewer',
    line: 'Client skins, dyes and real animations.',
    detail: 'Browse every client skin, combine clothing and accessory dyes, '
          + 'save favourites, and inspect them on the real Realm Atlas.',
    /* A parade rather than a rack: thirteen of them walking past one after
       another, cut out of the viewer's own sheet by tools/build-ring-walk.js.
       What the page does is show people wearing the game's clothes, and a
       still of the clothes was a picture of the wrong half of that. */
    art: 'assets/skins/generated/walk.png', film: true, walk: true },
  /*
   * And the sixth place, which is taken by something that is not built yet.
   *
   * It stands in the arrangement because that is what it will be, and it is
   * greyed and takes no cursor because it is not that yet. A module that will
   * exist is a better thing to put in a hole than a hole, and a greyed one
   * that cannot be pressed says what it is without a word of explanation.
   */
  { side: 1, row: 2, go: 'pets', name: 'Pet Fame Calculator',
    line: 'What feeding a pet really costs.',
    detail: 'Work out what a feed is worth at each rank, what carrying a pet '
          + 'to the next one takes, and which food is the cheapest way there.',
    // Kept with the other cards' pictures: What's New is rebuilt every update and this turtle was last season's.
    art: 'Page Art/Pet Fame.png' }
].filter(m => !m.go || document.getElementById(PAGES[m.go]));

const NS = 'http://www.w3.org/2000/svg';
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const el = (name, into, attrs) => {
  const node = document.createElementNS(NS, name);
  for (const k in (attrs || {})) node.setAttribute(k, attrs[k]);
  if (into) into.append(node);
  return node;
};

/* The margin the whole arrangement keeps off the window. */
const edgeFor = W => clamp(Math.round(W * .02), 20, 48);

/*
 * How big the world is drawn in a window of this size - the first link in
 * the chain, and the only measurement the window is asked for.
 *
 * Four answers, and the smallest wins. The proportion it looks right at; the
 * size past which it stops being a world and becomes a wall; the height,
 * which has to hold a stack of rows nine tenths of an arc tall; and the
 * width, which has to hold the arc's stand-off and a module's box beside it
 * on each side. The width is the awkward one, because the box grows with the
 * world it is beside - so the two are solved together, and then again at
 * each end where the box has stopped growing and the world has not.
 */
function worldFor(W, H) {
  const edge = edgeFor(W);
  /* Three bands, SPREAD apart, and a band is a picture and two margins tall -
     `(ART + 2*PAD_Y) * k`, with k the world over R_NAT, which is what turns a
     height back into a world. */
  const byH = (H - 2 * edge) / (2 * SPREAD + 1) * R_NAT / (ART + 2 * PAD_Y);
  const half = W / 2 - edge;
  const lin = half / ((1 + CLEAR) + BAND / R_NAT);
  const byW = lin < R_NAT * K_MIN ? (half - BAND * K_MIN) / (1 + CLEAR)
            : lin > R_NAT * K_MAX ? (half - BAND * K_MAX) / (1 + CLEAR)
            : lin;
  return Math.min(R_OF_H * H, R_MOST, byH, byW);
}

/*
 * When the arrangement is not on offer at all.
 *
 * Two questions and no breakpoints. Can this machine hover? - because the
 * whole of the movement is a band opening under a cursor, and `hover: none`
 * is how a browser answers that. And is there a world big enough to arrange
 * anything around? - which is the size question asked of the arrangement
 * itself rather than of the window, so it is answered by the same arithmetic
 * that lays the thing out and cannot drift from it. A pixel width written in
 * the stylesheet would be a guess at this answer, kept in a second place.
 */
let hoverless = null;
function noHover() {
  if (!hoverless && window.matchMedia) hoverless = window.matchMedia('(hover: none)');
  return hoverless ? hoverless.matches : false;
}
function narrow() {
  return noHover() || worldFor(window.innerWidth, window.innerHeight) < R_LEAST;
}

let parts = null, stage = null, wheel = null, core = null, glow = null, shade = null;
let waves = null, coming = 0;
/*
 * Each band floats on its own clock, a fixed share of the float's 7.4s
 * behind the one before. The bands' drawing is one picture, so their float
 * is drawn in twenty-four steps a cycle (see ring-drift-steps in the
 * stylesheet) rather than every frame - and the share is ten of those steps,
 * so all six bands step at the same instant and the picture is painted once a
 * step, not six times.
 */
const DRIFT_OFFSET = 10 * 7.4 / 24;
let planetOn = false, run = 0, on = false, geo = null, openAt = null, stood = false;

/*
 * Which of them is forward, and what that means for the rest.
 *
 * One band coming forward is also every other thing on the page going back,
 * or the one in front is simply brighter than its neighbours rather than
 * being the only thing being read. So the others step off towards their own
 * edge - a third of the distance they take when the world wakes, which is
 * the same movement said more quietly - and they lose most of their light.
 *
 * All of that is one class on the body and nothing else. Stepping aside, the
 * longer step when the world wakes, and leaving altogether when the map takes
 * the window are three lengths of the same movement, so they are three
 * lengths written in one place, eased by the stylesheet, and the frame loop
 * has only the shape of a band left to draw. It also means the writing, which
 * is html and could never have been moved by the drawing, travels with the
 * band it belongs to instead of being faded out where it stood.
 *
 * Said from the state rather than by each band telling its neighbours,
 * because the cursor crosses from one band straight into the next and two of
 * them would be giving orders about the same frame.
 */
function spread() {
  document.body.classList.toggle('ring-open', !planetOn && !!openAt);
}

/*
 * The whole arrangement, worked out once a resize and read by everything.
 *
 * In pixels rather than in a box of a hundred units, because the arrangement
 * is the window now and not a square drawn in the middle of one: a viewBox
 * that is the window's own size means the numbers the drawing uses and the
 * numbers the writing is placed by are the same numbers, and neither has to
 * be converted into the other to be laid over it.
 */
function measure() {
  const W = Math.max(320, window.innerWidth), H = Math.max(320, window.innerHeight);
  const edge = edgeFor(W);
  const R = Math.max(60, worldFor(W, H));
  const k = clamp(R / R_NAT, K_MIN, K_MAX);
  const Ri = R * (1 + CLEAR);
  const cx = W / 2, cy = H / 2;
  /* How tall the writing is, which the picture decides - a name and its line
     together are shorter than the thumbnail beside them at every scale - and
     how tall the band is, which is that and its air. Both of them scale with
     the world and neither has a fixed part, because a fixed part is a thing
     that stops shrinking when the world does: the gap between two bands is
     what is left of the arc once three of them have stood in it, and it would
     be eaten from both ends on a small window and gape on a large one. */
  const block = ART * k;
  const h = block + 2 * PAD_Y * k;
  /* And how far apart they stand, which is now simply a share of how tall
     they are: the arc used to decide it, by being the only height there was,
     and what it decided was an even gap on one window and a chasm on the
     next. A band is the thing that has a size here; the air between two of
     them is a fraction of that and nothing else. */
  const step = h * SPREAD;

  const rows = [];
  for (let i = 0; i < ROWS; i++) {
    const mid = cy + (i - 1) * step;
    /* How far an open band grows is not settled here - it is whatever the
       writing that comes out of it needs, which only the browser can say, so
       each band measures its own in `place`. */
    const row = { mid, y0: mid - h / 2, y1: mid + h / 2 };
    /* Where the writing comes nearest the world is where the arc crowds it
       most, and so where the band has to stop to be a rectangle for the whole
       height of what is standing in it. The writing, not the band: a band's
       own top and bottom are air, and measuring to them would cost every one
       of them the width of a curve nothing is written in.

       `hold` is that distance out from the middle - which for the middle band
       is the whole arc, since it straddles the world's own line. */
    const dy = clamp(cy, mid - block / 2, mid + block / 2) - cy;
    row.near = cy + dy;
    row.hold = Math.sqrt(Math.max(1, Ri * Ri - dy * dy));
    rows.push(row);
  }
  /*
   * And one outer end for all three.
   *
   * Each band could start where its own writing runs out, and then no two of
   * them would begin at the same place: the middle row is crowded hardest by
   * the arc, so it would reach further out than the other two and the side of
   * the arrangement would be ragged. They all start where the hungriest of
   * them has to - which is the middle row, always - and the two outer rows
   * spend what that gives them on their own writing rather than on air.
   */
  geo = { W, H, cx, cy, R, Ri, k, edge, rows,
    band: BAND * k, pad: PAD_IN * k, out: Ri + BAND * k,
    /* Where the arc's near edge lands when the band is the whole window: past
       the far side of it, in the same units the other two clearances are in,
       so growing into the page is the same movement as opening over the
       world and not a second mechanism beside it. */
    whole: -(1 + (cx + 60) / R) };
  return geo;
}

/*
 * The middle of a band's inner arc, for a given clearance.
 *
 * The arc is always the world's own curve, stood off by CLEAR; what moves is
 * where its middle sits. At rest that is the middle of the world and the two
 * are concentric. Slid across, the band carries the same curve over the
 * world - which is what an open one does, and why `clear` may be negative:
 * it is where the near edge of the arc lands, in worlds, out from the
 * world's own edge.
 */
/*
 * How much bigger the world is being drawn than it is laid out, eased.
 *
 * The world comes forward under the cursor, and a band whose end was worked
 * out for the world at rest is then a band the world has grown into: near the
 * top and bottom of a band the world gains more width than the band steps
 * aside, and the two meet. Everything about a band's inner end is a distance
 * from the middle of the world, so scaling all of them by what the world is
 * doing is the whole of following it - the arc keeps its clearance, in worlds,
 * whatever size a world happens to be.
 */
let grown = 1;

const bowAt = (side, clear, w) =>
  geo.cx - side * (w === undefined ? grown : w) * (geo.Ri - geo.R * (1 + clear));

/*
 * And where that arc stands at a given height, on the band's own side.
 *
 * Past REACH of the way up it, the height is clamped rather than the answer:
 * an arc that near its own pole is turning so fast that another few pixels of
 * height would sweep the end of the band most of the way across the window,
 * and at the pole itself it says nothing at all. So the end is the world's
 * curve while the curve still means something and a straight line above and
 * below that - which is the only part of a band that ever reaches past the
 * arc, and the reason a band may now be any height it likes.
 */
const inner = (side, y, bow, w) => {
  const Ri = geo.Ri * (w === undefined ? grown : w);
  const dy = Math.min(Math.abs(y - geo.cy), REACH * Ri);
  return bow + side * Math.sqrt(Math.max(0, Ri * Ri - dy * dy));
};

function build() {
  stage = document.getElementById('ringStage');
  wheel = document.getElementById('ringWheel');
  core = document.getElementById('ringCore');
  if (!stage || !wheel || !core) return false;
  const defs = wheel.querySelector('defs');
  glow = wheel.querySelector('#ringGlow');
  measure();
  parts = [];

  /* The world going back, which is a patch of dark over it and nothing more.
     First into the drawing, so every band stands in front of it - including
     the one that has come forward over the top of the world. */
  shade = el('circle', wheel, { class: 'ring-shade' });

  /*
   * And what the world does when the cursor arrives at it: three rings
   * leaving its edge, one after another, the way rings leave a drop.
   *
   * Drawn rather than lit, because a glow that pulses is a thing blinking at
   * you and rings going outward are a thing that has been touched. They are
   * held still - the animation is paused - until the cursor is actually on
   * the world, so a front page nobody is pointing at is a front page with
   * nothing running on it.
   */
  /*
   * On a drawing of their own, laid just under the bands and given a layer of
   * its own. A ring swelling inside the bands' drawing made the whole of it -
   * six bands with their blurred light and their picture - be painted again
   * on every frame the cursor spent on the world; alone, a swell repaints
   * three circles.
   */
  let sheet = document.getElementById('ringWaveSheet');
  if (!sheet) {
    sheet = el('svg', null, { id: 'ringWaveSheet', class: 'ring-wheel ring-wave-sheet',
      'aria-hidden': 'true', preserveAspectRatio: 'none' });
    wheel.before(sheet);
  }
  const rings = el('g', sheet, { class: 'ring-ripple' });
  waves = [];
  for (let i = 0; i < 3; i++) {
    waves.push(el('circle', rings, { class: 'ring-wave',
      style: 'animation-delay:' + (i * 1.14).toFixed(2) + 's' }));
  }

  for (const m of MODULES) {
    /* The whole band, from one state object, so every piece of it is drawn
       from the same numbers on the same frame. `out` is how far the outer end
       stands from the middle; `bow` is where the arc's middle has got to. */
    const now = { bow: 0, y0: 0, y1: 0, out: 0 };
    const row = () => geo.rows[m.row];
    const outer = () => geo.cx + m.side * now.out;
    const sweep = m.side < 0 ? 0 : 1;

    /* The inner end, from the top corner down to the bottom one: a straight
       drop where the arc has run out, then the arc, then another drop. Down
       the near side of the world and bulging away from it - anticlockwise on
       the left of the page and clockwise on the right, which is the whole
       difference between an end that hugs the world and one that swallows it.
       Never half a turn, so the large-arc flag is always nought. */
    const top = () => inner(m.side, now.y0, now.bow);
    const foot = () => inner(m.side, now.y1, now.bow);
    const bow = () => {
      const Ri = geo.Ri * grown;
      const lim = REACH * Ri;
      const a = geo.cy - lim, b = geo.cy + lim;
      const t0 = clamp(now.y0, a, b), t1 = clamp(now.y1, a, b);
      let d = '';
      if (now.y0 < t0) d += ' L ' + inner(m.side, t0, now.bow) + ' ' + t0;
      if (t0 < t1) d += ' A ' + Ri + ' ' + Ri + ' 0 0 ' + sweep
        + ' ' + inner(m.side, t1, now.bow) + ' ' + t1;
      if (now.y1 > t1) d += ' L ' + foot() + ' ' + now.y1;
      return d;
    };

    const lipPath = () => 'M ' + top() + ' ' + now.y0 + bow();
    const face = () => 'M ' + outer() + ' ' + now.y0
      + ' L ' + top() + ' ' + now.y0 + bow()
      + ' L ' + outer() + ' ' + now.y1 + ' Z';
    const capPath = () => 'M ' + outer() + ' ' + now.y0 + ' L ' + outer() + ' ' + now.y1;
    /* The two long edges: each runs from the outer end to the arc along the
       height it started at, and stays on it however far the band is drawn. */
    const edges = () => 'M ' + outer() + ' ' + now.y0 + ' L ' + top() + ' ' + now.y0
      + ' M ' + outer() + ' ' + now.y1 + ' L ' + foot() + ' ' + now.y1;

    /*
     * The dissolve.
     *
     * An open band is drawn over the world rather than up to it, and a band
     * that simply lay across the world would hide the thing it is arranged
     * around. What opens instead is a band whose leading end stops being
     * there: one radial gradient about the middle of the band's own arc,
     * clear at that arc and solid a little way back from it, used as a mask.
     * At rest the fade is a sliver and the arc reads as an edge; open, the
     * leading end is haze and the world can be seen through what crosses it.
     *
     * About the arc's middle rather than the world's, so the haze follows the
     * end of the band wherever the arc has been slid to - which is the only
     * centre that stays true when the band is standing over the world.
     *
     * It is hung on the group only while the band is actually opening, and
     * taken off the moment it is shut. A mask is not a cheap attribute: it
     * puts the group in an offscreen buffer the size of the mask and rebuilds
     * that whenever anything inside it changes, and five of them standing
     * over a canvas that is painting a turning world is most of what this
     * costs. Shut, none of them exist - which is the state all five are in
     * for the whole of the other movement, the one where the world comes
     * forward.
     */
    const at = m.go;
    const grad = el('radialGradient', defs, { id: 'ringFade-' + at,
      gradientUnits: 'userSpaceOnUse' });
    const melt = el('stop', grad, { offset: 0, 'stop-color': '#fff' });
    const firm = el('stop', grad, { offset: 1, 'stop-color': '#fff' });
    const veil = el('mask', defs, { id: 'ringMask-' + at, maskUnits: 'userSpaceOnUse' });
    const sheet = el('rect', veil, { fill: 'url(#ringFade-' + at + ')' });

    /*
     * Two groups, one inside the other, because a band does two unrelated
     * things with the same property. The outer one drifts, slowly and for
     * ever; the inner one steps aside, stands off and leaves. One element
     * has one `transform`, and a transition and an animation on it would be
     * two answers to the same question - so they are given one each.
     */
    const drift = el('g', wheel, { class: 'ring-drift',
      style: 'animation-delay:' + (-DRIFT_OFFSET * MODULES.indexOf(m)).toFixed(3) + 's' });
    const g = el('g', drift, { class: 'ring-seg ' + (m.side < 0 ? 'left' : 'right')
      + (m.soon ? ' is-soon' : '') });
    /* The light a band sits in, which is the same outline blurred and laid
       under it. One path, and the blur is a filter on the path rather than on
       the group: what has to be held offscreen is then a soft line and not the
       whole band with its picture and its writing in it. */
    const lift = el('path', g, { class: 'lift', filter: 'url(#ringBlur)' });
    const back = el('path', g, { class: 'back' });  // dims the sky it stands on
    const skin = el('path', g, { class: 'face' });  // and the light on top of it
    const lip = el('path', g, { class: 'lip' });    // the arc, against the world
    const cap = el('path', g, { class: 'cap' });    // the outer end, the one that goes
    const side = el('path', g, { class: 'end' });   // and the two long edges

    /*
     * The writing, and the picture with it.
     *
     * Plain HTML laid over the drawing rather than put inside it. It is a
     * name, a line and a paragraph beside a picture, which is a thing the
     * browser already knows how to set; a foreignObject would be the same
     * thing spelled so that it cannot be styled from the stylesheet with
     * everything else, and would have to be measured in the drawing's units
     * besides.
     *
     * A button, because in the narrow arrangement this block is the whole of
     * the card and there is nothing else to press. That also gives the wide
     * arrangement something a keyboard can reach: the band itself is a
     * drawing and takes no focus, so the block takes it and opens the band
     * from there. `data-go` is read by the page's own handler, so where a
     * module leads is written down once.
     */
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'ring-item ' + (m.side < 0 ? 'left' : 'right')
      + (m.soon ? ' is-soon' : '');
    /* No destination and no focus for one that is not built: `data-go` is
       what the page's own handler reads, so leaving it off is the whole of
       not being able to go there. */
    if (m.soon) item.disabled = true; else item.dataset.go = m.go;
    /* And the writing drifts on the same clock as the band it belongs to,
       from its own wrapper for the same reason. */
    item.innerHTML = '<span class="ring-float" style="animation-delay:'
      + (-DRIFT_OFFSET * MODULES.indexOf(m)).toFixed(3) + 's">'
      + '<span class="ring-art"></span>'
      + '<span class="ring-copy"><span class="t"></span>'
      + '<span class="s"></span><span class="d"></span></span></span>';
    const art = document.createElement(m.film ? 'span' : 'img');
    art.className = 'ring-art-pic' + (m.film ? ' is-film' : '')
      + (m.walk ? ' is-walk' : '');
    art.dataset.art = m.art;
    if (!m.film) art.alt = '';
    item.querySelector('.ring-art').append(art);
    dressArt(art);
    item.querySelector('.t').textContent = m.name;
    if (m.soon) item.querySelector('.t').insertAdjacentHTML('beforeend', '<i>soon</i>');
    item.querySelector('.s').textContent = m.line;
    item.querySelector('.d').textContent = m.detail;
    stage.append(item);

    /* Writing an attribute marks it dirty whether or not it says anything
       new, and most frames of most bands say nothing new. */
    const put = (node, name, value) => {
      const said = String(value);
      if (node.getAttribute(name) !== said) node.setAttribute(name, said);
    };

    let open = 0, wantOpen = 0;          // 0 shut, 1 under the cursor
    let grow = 0;                        // px it gains above and below, open
    let veiled = false;

    function draw() {
      const r = row();
      now.bow = bowAt(m.side, mix(CLEAR, OVER, open));
      now.y0 = r.y0 - grow * open;
      now.y1 = r.y1 + grow * open;
      /* Shut, every band on a side starts on the same line, one box further
         out than the arc crowds the middle row. Open, it steps out by a
         margin and no more: everything it actually gains is inward, over the
         world, and running the outer end to the edge of the window was taking
         room for the sake of taking it. */
      now.out = mix(geo.out, geo.out + geo.pad * 1.6, open);

      const shape = face();
      put(lift, 'd', shape);
      put(back, 'd', shape);
      put(skin, 'd', shape);
      put(lip, 'd', lipPath());
      put(cap, 'd', capPath());
      put(cap, 'opacity', Math.max(0, 1 - open * 1.7).toFixed(3));
      put(side, 'd', edges());

      const wants = open > 0.002;
      if (wants !== veiled) {
        veiled = wants;
        if (wants) g.setAttribute('mask', 'url(#ringMask-' + at + ')');
        else g.removeAttribute('mask');
      }
      if (wants) {
        /* How deep the haze runs is measured in worlds: what it has to cover
           is the world the leading end is crossing. The gradient's own reach
           is whatever puts the far corner of the band inside it, since past
           the last stop a gradient is the last stop and the band would be
           solid out there anyway. */
        const fade = geo.R * mix(FADE_REST, FADE_OPEN, open);
        const far = Math.hypot(outer() - now.bow, geo.H);
        put(grad, 'cx', now.bow.toFixed(2));
        put(grad, 'cy', geo.cy);
        put(grad, 'r', far.toFixed(2));
        put(melt, 'offset', (geo.Ri / far).toFixed(4));
        put(melt, 'stop-opacity', (1 - open * .88).toFixed(3));
        put(firm, 'offset', ((geo.Ri + fade) / far).toFixed(4));
      }
    }

    /*
     * Where the writing stands, which is decided once a resize and not once a
     * frame: the band comes to the writing, the writing stays where it was.
     *
     * The block is the band less its two margins, and the band is the block
     * plus them - the same box said from either end, which is what keeps a
     * module exactly as long as it needs to be. Two widths, because an open
     * band has crossed the world and a paragraph set to the shut width would
     * be a narrow column standing in the middle of it. Not all of what it
     * gains: the leading end is haze, and writing carried out into the haze
     * is writing set on nothing.
     *
     * Handed to the stylesheet as custom properties rather than as `left` and
     * `width`, because in the narrow arrangement this block is a card in a
     * column and must not be carrying a position from the wide one.
     */
    function place() {
      const r = row();
      /* Laid out for the world at rest, whatever the world is doing now. */
      const shut = inner(m.side, r.near, bowAt(m.side, CLEAR, 1), 1);
      const over = inner(m.side, r.near, bowAt(m.side, OVER, 1), 1);
      /* The block is what is left of the band once its two margins and the
         curve at its inner end are taken out - so the two outer rows, which
         the arc crowds less, are wider here than the middle one. */
      const wide = Math.max(120, geo.out - r.hold - geo.pad * 2);
      const off = geo.cx - geo.out + geo.pad;
      item.style.setProperty('--x', Math.round(off) + 'px');
      item.style.setProperty('--y', Math.round((r.y0 + r.y1) / 2) + 'px');
      item.style.setProperty('--w', Math.round(wide) + 'px');
      item.style.setProperty('--w2',
        Math.round(wide + Math.abs(over - shut) * SAY_OPEN) + 'px');

      /*
       * And how tall this band has to be when it opens.
       *
       * Not a guess, and not a number in a stylesheet: the description runs
       * to three lines in one module and two in another, and which it is
       * depends on the width the band has by then - which depends on the
       * world, which depends on the window. So a block is made to stand in
       * its open state off the side of the page and asked how tall it came
       * out. It costs one layout a resize, and it is the only thing that can
       * promise a band is never shorter than what is written in it.
       *
       * A copy, and not the block itself. Asking an element for its height is
       * asking the browser to work the page out there and then, which settles
       * the style it has at that moment - so opening the real block, however
       * briefly, gives it a state to transition back out of, and every drag
       * of the window edge flashed five descriptions on and faded them off
       * again. A copy has nothing to go back to: it is born open and thrown
       * away, and it is never drawn.
       */
      const ghost = item.cloneNode(true);
      ghost.classList.add('is-sizing');
      ghost.classList.remove('on');
      stage.append(ghost);
      const tall = ghost.offsetHeight;
      ghost.remove();
      /* The band's own, not the row's. Two bands share a row - one each side -
         and their descriptions run to different lengths, so a figure kept on
         the row was whichever of the two was worked out second, and the other
         one opened into a band too short for it. */
      grow = Math.max(0, (tall + 2 * PAD_Y * geo.k - (r.y1 - r.y0)) / 2);

      /* The mask's own box, which is what the browser has to find room for
         offscreen, so it is the window and a hair rather than anything
         generous: nothing masked ever reaches outside it. */
      for (const node of [veil, sheet]) {
        node.setAttribute('x', -40); node.setAttribute('y', -40);
        node.setAttribute('width', geo.W + 80); node.setAttribute('height', geo.H + 80);
      }
    }

    const lit = yes => {
      g.classList.toggle('on', yes);
      item.classList.toggle('on', yes);
    };
    const want = yes => {
      if (planetOn && yes) return;
      wantOpen = yes ? 1 : 0;
      lit(yes);
      nudge();                           // the shape of it is drawn, not styled
      if (yes) openAt = m.go; else if (openAt === m.go) openAt = null;
      spread();
    };

    parts.push({
      go: m.go, draw, place,
      still: () => Math.abs(wantOpen - open) < .003,
      ease: delta => { open += (wantOpen - open) * closes(.075, delta); },
      land: () => { open = wantOpen; },
      shut: () => { wantOpen = 0; lit(false); },
      /*
       * The band's own outline at any point between where it sits and the
       * whole window, asked for without disturbing what it is currently
       * doing. It is what the sheet that covers the page is cut from: the
       * cover starts as this band exactly, so there is no moment where one
       * shape is swapped for another.
       */
      /* The middle of the box this module occupies, which is where the dark
         closes on the way back. Worked out rather than measured, because by
         then the arrangement has been put away and has no rectangle left. */
      spot: () => ({ x: geo.cx + m.side * (geo.out + row().hold) / 2, y: row().mid }),
      shape: at => {
        const r = row(), keep = Object.assign({}, now);
        now.bow = bowAt(m.side, mix(CLEAR, geo.whole, at));
        now.y0 = mix(r.y0, -24, at);
        now.y1 = mix(r.y1, geo.H + 24, at);
        now.out = mix(geo.out, geo.cx + 60, at);
        const d = face();
        Object.assign(now, keep);
        return d;
      }
    });

    if (m.soon) continue;             // nothing to open, and nowhere to go
    /*
     * The writing is what answers the cursor, not the band it stands in.
     *
     * A band is most of a quarter of the window and nearly all of it is the
     * dark it is drawn on: crossing that corner on the way to somewhere else
     * opened a module, which is a page that reacts to being walked over. What
     * is actually being offered is a name, a line and a picture, so that is
     * the thing with the listeners on it - and it is a button, so this is
     * also what a keyboard was already reaching for.
     */
    item.addEventListener('pointerenter', () => want(true));
    item.addEventListener('pointerleave', () => want(false));
    /*
     * Chosen, rather than followed.
     *
     * A link takes you off the page the instant it is pressed, which on a
     * page that is an arrangement of places reads as the arrangement being
     * thrown away. What happens instead is that the one that was pressed
     * becomes the window - it is already the right shape, it only has to
     * grow - and the page it leads to comes up behind it once it has. The
     * stopped propagation is what keeps the page's own handler for `data-go`
     * from doing it the plain way underneath.
     */
    item.addEventListener('click', event => {
      if (narrow() || !on) return;       // the column follows its links plainly
      event.preventDefault();
      event.stopPropagation();
      chose(m.go);
    });
    /* Reached by keyboard, the band opens the same way, so what is described
       is what is lit. Only in the wide arrangement: in the column the block
       is an ordinary card and there is no band behind it to open. */
    item.addEventListener('focus', () => { if (!narrow()) want(true); });
    item.addEventListener('blur', () => { if (!narrow()) want(false); });
  }
  /*
   * And the atlas, as a card of its own, for the column.
   *
   * In the wide arrangement the atlas is the world in the middle and needs
   * no card. The column has no middle: the world is put away with the wheel,
   * and with it went the only way in to the atlas - on a phone it could not
   * be reached at all. So the column gets the card the wheel does not need,
   * first in the list, with the realm's own far level as its picture. It
   * goes where the world goes when it is clicked: 'realm'.
   */
  const atlasCard = document.createElement('button');
  atlasCard.type = 'button';
  atlasCard.className = 'ring-item ring-atlas-card';
  atlasCard.dataset.go = 'realm';
  atlasCard.innerHTML = '<span class="ring-float"><span class="ring-art"><span class="ring-planet"></span></span>'
    + '<span class="ring-copy"><span class="t"></span><span class="s"></span><span class="d"></span></span></span>';
  atlasCard.querySelector('.t').textContent = 'Realm Atlas';
  atlasCard.querySelector('.s').textContent = ATLAS_LINE;
  atlasCard.querySelector('.d').textContent = ATLAS_DETAIL;
  const firstCard = stage.querySelector('.ring-item');
  if (firstCard) firstCard.before(atlasCard);
  return true;
}

/*
 * One clock for all of them.
 *
 * Five loops would mean five callbacks, five style recalculations and five
 * chances for the browser to lay the page out again inside a single frame -
 * for a movement that is almost always all of them moving together.
 */
/*
 * How far to close the remaining distance this frame.
 *
 * Counted in seconds, not in frames. It was a flat fraction per frame, which
 * is the same movement only while the frame rate is - and the two moments a
 * page is least likely to be at sixty are the moment it has just loaded and
 * the moment a map has just put itself away. Those are exactly the moments
 * somebody notices: the first band they opened crept, the next one snapped,
 * and nothing in the page had changed between them.
 *
 * `tau` is the time the distance would take to close to a third of itself, so
 * a movement is the same length of time on any machine and simply drawn with
 * fewer pictures on a slow one.
 */
let ticked = 0;
const closes = (tau, delta) => 1 - Math.exp(-delta / tau);

function tick(now) {
  const delta = ticked ? Math.min(.1, (now - ticked) / 1000) : 1 / 60;
  ticked = now;
  /* The world's own size is one value for all of them - it belongs to the
     world, not to any band - so it is eased here and read by every draw. */
  let moving = false;
  const want = planetOn ? 1 + GROW : 1;
  if (Math.abs(want - grown) < .0008) grown = want;
  else { grown += (want - grown) * closes(.095, delta); moving = true; }
  for (const one of parts) {
    if (one.still()) one.land(); else { one.ease(delta); moving = true; }
    one.draw();
  }
  run = moving ? requestAnimationFrame(tick) : 0;
  if (!run) ticked = 0;                  // and the next one starts its own clock
}
function nudge() { if (!run && parts) { ticked = 0; run = requestAnimationFrame(tick); } }

/*
 * The world.
 *
 * How big it is drawn is not the atlas's business to guess: it is the middle
 * of an arrangement drawn on top of it, and everything else on the page has
 * been measured out from it. So the page works out the fraction of the
 * window the world should fill and says so - every time the arrangement is
 * measured, and every time the cursor arrives at it or leaves. The atlas
 * eases there on its own, which is what makes coming closer a movement
 * rather than a jump.
 */
let told = null;

/* Also where the world's own patch is sized, since the two are the same
   number and reading it here is what keeps them the same. Nothing at all in
   the narrow arrangement, where there is no world: `null` hands the framing
   back to the ordinary fit. */
function worldShare() {
  if (!stage || narrow()) return null;
  if (!geo) measure();
  const across = geo.R * 2 * (1 + (planetOn ? GROW : 0));
  /* On the body rather than the stage, because the world's size is also what
     places the bell above it, and the bell is page furniture standing outside
     the arrangement. */
  document.body.style.setProperty('--core', Math.round(across) + 'px');
  /* And the most room the world ever takes: the dark arc the bands stand off
     at, or the world itself come forward under the cursor, whichever reaches
     further. The name and the bell above it are sized against this rather
     than against the world of the moment, so they never move while it
     breathes and it never grows up into them. */
  document.body.style.setProperty('--core-room',
    Math.round(Math.max(geo.Ri * 2, geo.R * 2 * (1 + GROW))) + 'px');
  return across / Math.min(window.innerWidth, window.innerHeight);
}

function tellAtlasSize(snap) {
  if (!on || !stage) return;
  const of = worldShare();
  if (!snap && told !== null && of !== null && Math.abs(of - told) < 0.002) return;
  told = of;
  dressAtlas(snap);
}

/*
 * Where the reader left each tool, in place of its slogan: the item of the
 * open Enchant tab, the open Theory Crafting build, the dungeons ticked and the
 * fame held. Read from what those tools keep in this browser, so nothing is
 * loaded for it but the list of dungeons, and only once one is ticked. A tool
 * nothing was done in keeps its line.
 */
let dungeonsInAll = 0, dungeonsAsked = false;
function leftAt(go) {
  const kept = key => { try { return JSON.parse(localStorage.getItem(key) || 'null') || {}; } catch (e) { return {}; } };
  const openOne = (list, mine) => { const all = Array.isArray(list) ? list.filter(one => one && typeof one === 'object') : []; return all.find(mine) || all[0]; };
  if (go === 'enchant') {
    const was = kept(TABS_KEY), tab = openOne(was.tabs, one => one.id === was.active);
    const said = labelForSetup(tab ? tab.setup : kept(SAVE_KEY));
    return typeof said !== 'string' || said === labelForSetup(null) ? null : [[said]];
  }
  if (go === 'theory') {
    const was = kept('rotmg.theorycraft.v1'), one = openOne(was.tabs, (tab, at) => at === was.onTab);
    // Opening the page is enough to save its starter Wizard: alone, under its own name and bare of enchantments, it is nobody's build yet.
    const starter = one && was.tabs.length === 1 && one.klass === 'Wizard' && one.name === 'Wizard build'
      && !Object.values(one.gear || {}).some(worn => worn && Array.isArray(worn.ench) && worn.ench.some(Boolean));
    return one && !starter && typeof one.name === 'string' && one.name.trim() ? [[one.name.trim()]] : null;
  }
  if (go === 'fame') {
    // Counted as the page counts it (fame-page.js, load), the one sweep kept before there were characters included.
    const was = kept('rotmg-enchant-calculator/fame/characters'), one = openOne(was.characters, each => each.id === was.active)
      || { done: kept('rotmg-enchant-calculator/fame/done'), base: kept('rotmg-enchant-calculator/fame/base') };
    const done = Array.isArray(one.done) ? new Set(one.done.filter(name => typeof name === 'string')).size : 0, base = Math.floor(Number(one.base)) || 0;
    const parts = [];
    if (done) parts.push([dungeonsInAll ? done + ' / ' + dungeonsInAll : String(done), done === 1 && !dungeonsInAll ? 'dungeon' : 'dungeons']);
    if (base > 0) parts.push([count(base), 'base fame', 'is-fame']);
    return parts.length ? parts : null;
  }
  return null;
}
function countDungeons() {
  dungeonsAsked = true;
  const bundled = BUNDLE && BUNDLE.sources && BUNDLE.sources.fameText;
  Promise.resolve(bundled || fetch(ROOT + ['Fame', 'client-fame.txt'].map(esc).join('/')).then(r => r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
    .then(text => { dungeonsInAll = EnchantFame.parse(text).dungeons.length; if (tellWhere()) fit(); })
    .catch(() => { dungeonsAsked = false; });
}
function tellWhere() {
  if (!stage) return false;
  let changed = false;
  for (const m of MODULES) {
    const line = stage.querySelector('.ring-item[data-go="' + m.go + '"] .s'), mine = leftAt(m.go);
    if (!line) continue;
    const was = line.textContent;
    line.classList.toggle('is-mine', Boolean(mine));
    line.toggleAttribute('data-i18n-skip', Boolean(mine));   // the reader's own words, and the game's
    line.replaceChildren();
    if (!mine) line.textContent = m.line;
    else mine.forEach(([figure, unit, kind], at) => {
      const b = document.createElement('b');
      b.textContent = figure;
      if (kind) b.className = kind;
      line.append(at ? ' \u00b7 ' : '', b, unit ? ' ' + unit : '');
    });
    if (mine && m.go === 'fame' && !dungeonsAsked) countDungeons();
    changed = changed || line.textContent !== was;
  }
  return changed;
}

/*
 * Laying it out, which is the whole of what a resize costs.
 *
 * Which arrangement the window can have is settled first, because in the
 * narrow one there is nothing to measure and nothing to draw. Otherwise the
 * window is measured, the writing is put where the measurement says, and
 * every band is drawn once at whatever it was already doing. Nothing here
 * starts a frame loop: a window being dragged is asking the browser for a
 * great deal already, and the bands are not moving on their own account
 * while it is.
 */
function fit() {
  if (!on || !stage) return;
  const wide = !narrow();
  /* Left alone while the map has the window: this would otherwise hand the
     column its layout mid-flight, and the column has no world behind it. */
  if (!stood) document.body.dataset.ring = wide ? 'wheel' : 'list';
  if (!wide) {
    told = null;
    rest();
    dressAtlas(false);
    paceAtlas();
    return;
  }
  measure();
  wheel.setAttribute('viewBox', '0 0 ' + geo.W + ' ' + geo.H);
  document.getElementById('ringWaveSheet')?.setAttribute('viewBox', '0 0 ' + geo.W + ' ' + geo.H);
  /* Measured and drawn even while the map has the window, so that shutting it
     hands back an arrangement that already fits - but not shown, which is the
     one thing standing aside means. */
  /* The one number the stylesheet needs out of all this: how big a module is
     drawn, which is how big its picture and its writing are. */
  stage.style.setProperty('--k', geo.k.toFixed(4));
  /* The one length the stylesheet and the atlas both move over. On the body,
     because the name and the bell are outside the stage and wait on it too. */
  document.body.style.setProperty('--trip', (lessMotion() ? 0 : TRIP) + 'ms');
  /* The three lengths of the one sideways movement: a neighbour stepping
     back, all of them standing off the world it has woken, and all of them
     leaving the window to the map. Written here because they are worked out
     from the world, and read by the stylesheet because that is what eases
     them. */
  stage.style.setProperty('--push', Math.round(geo.R * PUSH) + 'px');
  stage.style.setProperty('--aside', Math.round(geo.R * PUSH * ASIDE) + 'px');
  stage.style.setProperty('--flee', Math.round(geo.cx + geo.Ri + 80) + 'px');
  /* And how far the arc itself comes out when the world wakes, which is not
     the same as how far the band steps aside: the outer end moves by the one
     and the inner end by both, so what a band really does when the world
     comes forward is get shorter by this. */
  stage.style.setProperty('--swell', Math.round(geo.Ri * GROW) + 'px');
  if (glow) {
    glow.setAttribute('cx', geo.cx);
    glow.setAttribute('cy', geo.cy);
    glow.setAttribute('r', Math.round(geo.R * 2.8));
  }
  if (shade) {
    shade.setAttribute('cx', geo.cx);
    shade.setAttribute('cy', geo.cy);
    shade.setAttribute('r', Math.round(geo.R * 1.03));
  }
  /* The rings start at the edge the world has when it is the one being
     looked at, since that is the only time they are ever seen. */
  if (waves) for (const wave of waves) {
    wave.setAttribute('cx', geo.cx);
    wave.setAttribute('cy', geo.cy);
    wave.setAttribute('r', Math.round(geo.R * (1 + GROW)));
  }
  /* There is a world to show again - in the wide arrangement. The column has
     no world in it: the frame is there and measures nothing, and pointing it
     at the atlas anyway had every phone fetch the map, its ground and its sky
     and run a realm nobody could see. There it waits until it is opened. */
  if (!narrow()) pointAtAtlas();
  for (const one of parts) { one.place(); one.draw(); }
  tellAtlasSize(true);
  paceAtlas();
}

/*
 * Going through a module, and coming back out of it.
 *
 * The module that was pressed becomes the page - it is already the right
 * shape, it only has to grow - and what it grows into is a sheet over the
 * whole window. The page is changed behind that sheet and given a moment to
 * put itself together before anybody sees it, which is the point of the whole
 * thing: the wait for a page is spent watching something rather than watching
 * a page arrive in pieces.
 *
 * The sheet is its own drawing on top of everything, not the band itself.
 * The band is one shape among six inside the arrangement, with the writing of
 * all six laid over it - so a band growing could never cover its neighbours'
 * names, whatever it did, because they are in front of it. What covers a page
 * has to be in front of the page.
 *
 * Cut from the band's own outline at the moment it is pressed, so there is no
 * frame where one shape is exchanged for another: it starts as that module,
 * exactly, and ends as the window.
 */
let went = '', cover = null, coverPath = null, coverRun = 0;
let shutFade = null, shutRect = null;
/* The last fifth of the shutter's radius is its edge rather than its rim: the
   dark arrives as a gradient, not as a circle drawn round the page. */
const SOFT = .8;

function sheet() {
  if (cover) return cover;
  cover = document.createElementNS(NS, 'svg');
  cover.setAttribute('class', 'ring-sheet');
  cover.setAttribute('aria-hidden', 'true');
  /*
   * The shutter: a circle of daylight in the middle of the dark, which closes.
   * It is a mask rather than a second shape, so what shuts is the cover
   * itself and there is never a moment with two sheets to keep in step.
   * Beyond its radius a radial gradient is its last stop, so the whole of the
   * window outside the circle is covered without anything being drawn there.
   */
  const spare = el('defs', cover, {});
  shutFade = el('radialGradient', spare, { id: 'ringShut', gradientUnits: 'userSpaceOnUse' });
  el('stop', shutFade, { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0 });
  el('stop', shutFade, { offset: SOFT, 'stop-color': '#fff', 'stop-opacity': 0 });
  el('stop', shutFade, { offset: 1, 'stop-color': '#fff', 'stop-opacity': 1 });
  const veil = el('mask', spare, { id: 'ringShutMask', maskUnits: 'userSpaceOnUse' });
  shutRect = el('rect', veil, { fill: 'url(#ringShut)' });
  coverPath = el('path', cover, {});
  document.body.append(cover);
  return cover;
}

/*
 * Draws the cover at `at` - 0 is the band it came from, 1 is the window - and
 * fills it in as it goes. It is see-through at the start because at the start
 * it is lying exactly on the band it was cut from, and a second copy of a
 * band drawn over the band is a thing nobody should be able to notice.
 */
function paint(one, at) {
  const box = sheet();
  box.setAttribute('viewBox', '0 0 ' + geo.W + ' ' + geo.H);
  coverPath.setAttribute('d', one.shape(at));
  coverPath.setAttribute('fill-opacity', Math.min(1, at * 2.2).toFixed(3));
  coverPath.setAttribute('stroke-opacity', (Math.max(0, 1 - at * 1.6) * .5).toFixed(3));
  box.style.opacity = '1';
}

function walk(one, from, to, over, done) {
  cancelAnimationFrame(coverRun);
  const began = performance.now();
  const step = now => {
    const t = Math.min(1, (now - began) / over);
    const e = t * t * (3 - 2 * t);
    paint(one, from + (to - from) * e);
    if (t < 1) coverRun = requestAnimationFrame(step); else if (done) done();
  };
  coverRun = requestAnimationFrame(step);
}

function chose(go) {
  const one = parts && parts.find(part => part.go === go);
  if (!one || lessMotion()) { went = ''; location.hash = go; routeFromHash(); return; }
  went = go;
  walk(one, 0, 1, TAKE, () => {
    /* Covered. The page is changed where it cannot be seen doing it, and the
       cover stays down until that page is actually there - however long that
       takes - before opening again out of the module it grew from. */
    location.hash = go;
    loadingPicture.behind(true);
    const ready = routeFromHash();
    // Keep the cover fully shut while a lazy page script itself is arriving.
    // Once it has run, settled() takes over and waits for the fetches/images
    // that page started before the cover opens again.
    Promise.resolve(ready).finally(() => {
      settled(() => { loadingPicture.behind(false); veil(go, 1, 0, shed); });
    });
  });
}

/*
 * And back out, which is the same journey with the same two halves: the dark
 * closes on the module's place, the arrangement is put back underneath it
 * while there is nothing to see, and the cover shrinks away into the module
 * it will be standing in.
 */
function grew(go) {
  went = '';
  settled(() => {
    /* Found now rather than then: the window may have been resized behind the
       cover, in which case the arrangement underneath is a new one and the
       band this came from is a band that no longer exists. */
    const one = parts && parts.find(part => part.go === go);
    if (!one) { shed(); return; }
    walk(one, 1, 0, TAKE, shed);
  });
}

function shed() {
  if (!cover) return;
  cover.remove();
  cover = null; coverPath = null; shutFade = null; shutRect = null;
  // Deferred page work can now run without stealing frames from the reveal.
  window.dispatchEvent(new Event('rotmgtransitionend'));
}

/*
 * The dark closing on the place a module stands, or opening out of it.
 *
 * Not a flat fade, which darkens everywhere at once and says nothing about
 * where you are going or where you have been. This shuts from the far corners
 * inwards, and the last lit thing on the screen is the spot the module stood
 * in; opening, the first thing lit is the same spot. Both journeys therefore
 * begin and end in the one place, and the eye is already there when the page
 * arrives.
 *
 * `from` and `to` are 0 for a clear window and 1 for a covered one.
 */
function veil(go, from, to, done) {
  const one = parts && parts.find(part => part.go === go);
  const W = window.innerWidth, H = window.innerHeight;
  const box = sheet();
  cancelAnimationFrame(coverRun);
  box.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  coverPath.setAttribute('d', 'M -60 -60 H ' + (W + 60) + ' V ' + (H + 60) + ' H -60 Z');
  coverPath.setAttribute('fill-opacity', 1);
  coverPath.setAttribute('stroke-opacity', 0);
  box.style.transition = 'none';
  /* Nothing to close on - no arrangement was standing when this page was
     opened - so the plain fade, which is what the shutter improves on and not
     what it replaces. */
  if (!one || !geo) {
    coverPath.removeAttribute('mask');
    box.style.opacity = from >= .5 ? '1' : '0';
    void box.offsetWidth;
    box.style.transition = 'opacity ' + CLOSE + 'ms ease';
    box.style.opacity = to >= .5 ? '1' : '0';
    setTimeout(done, CLOSE);
    return;
  }
  box.style.opacity = '1';

  const spot = one.spot();
  const at = { x: clamp(spot.x, 0, W), y: clamp(spot.y, 0, H) };
  /* Wide enough that the whole window is inside the shutter's clear middle
     when it is open, edge and all - otherwise the first frame of a fade is
     already grey in the far corner, which is a flinch rather than a fade. */
  const far = (Math.max(Math.hypot(at.x, at.y), Math.hypot(W - at.x, at.y),
    Math.hypot(at.x, H - at.y), Math.hypot(W - at.x, H - at.y)) + 40) / SOFT;
  shutFade.setAttribute('cx', at.x);
  shutFade.setAttribute('cy', at.y);
  shutRect.setAttribute('x', -60); shutRect.setAttribute('y', -60);
  shutRect.setAttribute('width', W + 120); shutRect.setAttribute('height', H + 120);
  coverPath.setAttribute('mask', 'url(#ringShutMask)');

  const began = performance.now();
  const step = now => {
    const t = Math.min(1, (now - began) / CLOSE);
    const e = t * t * (3 - 2 * t);
    const shut = from + (to - from) * e;
    shutFade.setAttribute('r', Math.max(.01, far * (1 - shut)).toFixed(2));
    if (t < 1) { coverRun = requestAnimationFrame(step); return; }
    /* Covered, so the mask has nothing left to say and is taken off before
       whatever comes next draws on the sheet. Clear, and it is the sheet that
       has nothing left to say: it is hidden on this frame rather than a frame
       later, because a frame of an unmasked sheet is a black window. */
    if (to >= .5) coverPath.removeAttribute('mask');
    else box.style.opacity = '0';
    if (done) done();
  };
  shutFade.setAttribute('r', (far * (1 - from)).toFixed(2));
  coverRun = requestAnimationFrame(step);
}

/* Kept under its old name because the way out of a module calls it from
   outside: the dark arriving is the same thing whichever door it is at. */
function blanket(go, done) { veil(go, 0, 1, done); }

/* The world is not a module, so clicking it does what clicking it does on the
   other front page: opens the atlas out to the whole window. The arrangement
   stands down while that lasts and is put back when you come home.

   Named rather than written where it is attached, because the switch can be
   thrown any number of times and the browser only drops a duplicate listener
   if it is the same function - which a fresh arrow written at the point of
   attachment never is. */
function wide() { if (!pushLayer('#realm')) location.hash = 'realm'; routeFromHash(); }

/*
 * Standing down while the atlas has the window, without taking the
 * arrangement off the body.
 *
 * This is not the switch being turned off, and the difference is the whole of
 * how the atlas opens out from here. In this arrangement the world is already
 * drawn over the whole window: opening it out is a change in what it is
 * showing, not in where it is. Taking the ring's layout off first - which is
 * what turning the switch off does - hands the frame back to the panel it
 * occupies on the other front page, and the journey out then starts from a
 * picture of that page, for the length of one frame, before growing out of
 * it. What is left on the body instead is the ring's own framing, so the
 * world is where it already was and only the writing round it goes.
 *
 * The column has no world on show, but it has the same frame behind it: the
 * atlas opens out of the column the way it does out of the wheel, into the
 * whole window, and the column is put back when it is closed. (It used to be
 * the switch here - the other front page, whose panel is wider than a phone -
 * which did not matter while the column had no way in to the atlas at all.)
 */
function aside(yes) {
  if (!on) return;
  /* Out of the column the frame takes the window as it does out of the wheel,
     but there are no bands to send away: they were never placed, so they are
     put out of sight rather than asked to leave. */
  const flat = yes && narrow();
  if (flat) document.body.dataset.ring = 'wheel';
  document.body.classList.toggle('ring-flat', flat);
  /* Coming back only counts if it was actually away. Every arrival at the
     front page passes through here, and marking them all as returns from the
     map gave each of them the map's own length for a second and a half - so
     the first band opened after walking back out of a module crept. */
  const returning = !yes && stood;
  stood = yes;
  /* A class rather than another value of `data-ring`, so that everything the
     wide arrangement is laid out by stays true while it leaves: a band that
     has stopped being placed cannot glide anywhere. */
  document.body.classList.toggle('ring-away', yes);
  /* Off the window's edge the bands are not to be tabbed through; the world takes the keyboard back when the map closes. */
  stage.inert = yes;
  if (returning && byKeys && (document.activeElement === document.body || document.activeElement.closest('#globeBox'))) {
    const way = [core, stage.querySelector('.ring-atlas-card')].find(one => one && one.getClientRects().length);
    if (way) way.focus({ preventScroll: true });
  }
  if (!yes) document.body.dataset.ring = narrow() ? 'list' : 'wheel';
  /* Coming back is slower than going, and waits a beat: what it is coming
     back over is a map putting itself away, and arriving on top of that would
     be two things moving at once with neither of them finished. */
  clearTimeout(coming);
  document.body.classList.toggle('ring-coming', returning);
  /* Dropped the moment the return has landed and not a breath later: while it
     is on, every band carries the journey's own length, so a module opened in
     the meantime stepped its neighbours aside over a second and a half. */
  if (returning) coming = setTimeout(() => document.body.classList.remove('ring-coming'), (lessMotion() ? 0 : TRIP) + 80);
  if (yes) rest();
}

function wake() {
  if (narrow()) return;
  planetOn = true;
  openAt = null;
  document.body.classList.add('ring-near');
  for (const one of parts) one.shut();
  nudge();                               // and the world begins to come forward
  spread();
  tellAtlasSize(false);
}
function rest() {
  planetOn = false;
  openAt = null;
  document.body.classList.remove('ring-near');
  if (parts) for (const one of parts) one.shut();
  nudge();
  spread();
  tellAtlasSize(false);
}

/*
 * `remember` is what separates a choice from a detour. Throwing the switch is
 * a choice and is kept; being taken off it - because the atlas was opened out
 * to the window, or because you went to a module - is a detour, and coming
 * home afterwards should put you back where you were.
 */
function set(want, remember) {
  if (want && !parts && !build()) return;
  const change = want !== on;
  on = want;
  /*
   * Written every time, not only on a change. The whole of the layout hangs
   * off these two attributes - the cards hidden, the atlas promoted from a
   * panel to the page, the corner row moved, and which of the two
   * arrangements the window is having - so if either ever drifted from `on`,
   * what you would get is the ordinary front page wearing half of this one.
   * Setting them again when they already say the right thing costs nothing
   * and takes that whole class of breakage away.
   */
  stood = false;
  document.body.dataset.home = on ? 'ring' : 'cards';
  document.body.dataset.ring = on ? (narrow() ? 'list' : 'wheel') : '';
  reachGlobe();
  delete document.body.dataset.first;    // the modules are here (index.html, data-first-frame)
  if (!on && document.body.dataset.page === 'home') dressHomeCards();
  const stageBox = document.getElementById('ringStage');
  if (stageBox) stageBox.hidden = !on;
  const knob = document.getElementById('ringWay');
  if (knob) knob.setAttribute('aria-pressed', String(on));
  if (!change) return;
  document.body.classList.remove('ring-away');
  if (remember !== false) {
    try { localStorage.setItem('rotmg-home', on ? 'ring' : 'cards'); } catch (e) {}
  }

  if (on) {
    core.addEventListener('pointerenter', wake);
    core.addEventListener('pointerleave', rest);
    core.addEventListener('click', wide);
    /* A window dragged across the size where the arrangement gives way is not
       a resize the stylesheet can answer on its own: the atlas has to be put
       away or brought back with it. Same for a machine that gains or loses a
       cursor, which is a tablet being docked. */
    window.addEventListener('resize', fit);
    if (hoverless && hoverless.addEventListener) hoverless.addEventListener('change', fit);
    tellWhere();
    fit();
  } else {
    rest();
    window.removeEventListener('resize', fit);
    if (hoverless && hoverless.removeEventListener) hoverless.removeEventListener('change', fit);
    core.removeEventListener('pointerenter', wake);
    core.removeEventListener('pointerleave', rest);
    core.removeEventListener('click', wide);
    told = null;
    dressAtlas(want);                  // and one voice says what that means
    paceAtlas();
  }
}

/* What was chosen, last time anybody chose. */
function stored() {
  try { return localStorage.getItem('rotmg-home') === 'ring'; } catch (e) { return false; }
}

return {
  set,
  aside,
  /* What was gone through last, and the two halves of the way back into it. */
  went: () => went,
  blanket,
  grew,
  is: () => on,
  worldShare,
  wheel: () => on && !narrow(),
  /*
   * The front page, and not one of two.
   *
   * The cards and the switch that used to choose between them are still in
   * the file: they are what a copy with no ground beside it falls back on,
   * since the world is a folder of pictures and a folder cannot be carried
   * inside a single downloaded page. `pointAtAtlas` puts them back if the
   * ground turns out not to be there. Nothing else reaches them.
   *
   * What this settles is the thing that could not be had both ways: one
   * front page means one world, in one frame, and opening it out is that
   * frame changing what it shows rather than a second one arriving over the
   * first.
   */
  wanted: () => set(true, false),
  /* The atlas is loaded lazily and may arrive after the switch was thrown, so
     the size is said again once it is there. */
  greet: () => { told = null; tellAtlasSize(true); },
  fit
};
})();

/*
 * The switch, and what it remembers.
 *
 * A choice about which front page you want is a choice you make once, so it
 * is kept - but only for this browser, and the cards are still what an
 * arrival with nothing stored gets.
 */
{
  const knob = document.getElementById('ringWay');
  if (knob) knob.addEventListener('click', () => Ring.set(!Ring.is(), true));
}

/*
 * And the way back out of a module.
 *
 * "All tools" is the same journey read backwards, so it is taken the same
 * way: the page goes first, and only once it has is the arrangement put back
 * with the band it came out of standing at the size of the window, shrinking
 * into its place. Caught before the page's own handler for `data-go`, which
 * would otherwise have cut straight to it.
 */
document.addEventListener('click', event => {
  /* Not `Ring.is()`: the arrangement is off while a module has the page, and
     what says we came out of one is that a band was left standing open. */
  const back = event.target.closest('[data-go="home"]');
  if (!back || !Ring.went() || lessMotion()) return;
  if (document.body.dataset.page === 'home') return;
  event.preventDefault();
  event.stopPropagation();
  const from = Ring.went();
  Ring.blanket(from, () => {
    location.hash = '';
    routeFromHash();
    Ring.grew(from);
  });
}, true);

/*
 * And the first route, from here rather than from the middle of the file.
 *
 * `var Ring` is hoisted but not assigned until the line above has run, so a
 * route taken any earlier asks `typeof Ring` and is told "undefined" - and
 * every guard in this file that offers the ring a say then quietly skips it.
 * That is survivable for a page that opens on the modules, which get built a
 * moment later anyway, and not at all for one that opens on the atlas: the
 * map goes looking for a front page that has not been made yet and settles
 * for the other one's panel, pinned across a window it does not fit.
 *
 * Nothing else here minds waiting. `load` is asynchronous and reads no part
 * of the page, and `bind` only attaches listeners to things that are already
 * in the document.
 *
 * And it never opens on the map.
 *
 * `#realm` is not a page somebody went to, it is the front page with the
 * world opened out on it - and shutting it does not take the address back,
 * because shutting it is not a move through the router. So the address is
 * left on the map long after the map has gone, and a reload on it dropped
 * you into a map with the arrangement standing aside behind it, which reads
 * as the page having failed to load. The front page is where a fresh page
 * starts, every time; the address is put straight on the way so that a
 * second reload says the same thing as the first.
 */
/*
 * The Training Ground is shown over the home page: opened on its own (a link,
 * a bookmark), it sends the browser here with #training and what it was asked
 * for (training/bosses ?character=… #fight), and the home puts it up again in
 * its layer.
 */
if (layerOf(location.hash) === 'training') {
  showPage('home');
  if (!trainingFromHash()) leaveLayer('training');
} else if (RealmRoutes.parse(location.hash).page === 'realm') {
  try { history.replaceState(null, '', location.pathname + location.search); }
  catch (error) { /* a file:// copy, which may refuse - the route below still holds */ }
  showPage('home');
} else {
  routeFromHash();
}
