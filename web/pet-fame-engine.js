/*
 * The Pet Fame Calculator's arithmetic: pure, no page in it.
 *
 * Feeding: every item's feed power goes to every unlocked ability at once.
 * Each ability spends it on its own curve (step L→L+1 = base·1.08^(L−1),
 * base 20 / 400÷13 / 200÷3), so the first climbs fastest and the third
 * slowest, and an ability at its cap simply stops. That model reproduces
 * RealmEye's tables (data/Pets/realmeye-pets.json).
 *
 * Effects: RealmEye's mapped values at levels 1, 30, 50, 70, 90, 100 where
 * the wiki has them; elsewhere the client's PetBehavior min → max, spread by
 * the shape the mapped abilities share for that curve name.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PetFameEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const RARITY = ['Common', 'Uncommon', 'Rare', 'Legendary', 'Divine'];
  const CAP = [30, 50, 70, 90, 100];
  const UNLOCK = [0, 1, 3];                   // rarity at which slot 1, 2, 3 opens
  const FEED = [{ fame: 15, gold: 5 }, { fame: 50, gold: 12 }, { fame: 175, gold: 30 }, { fame: 625, gold: 60 }, { fame: 1750, gold: 150 }];
  const FUSE = [{ fame: 525, gold: 100 }, { fame: 1750, gold: 240 }, { fame: 7000, gold: 600 }, { fame: 26250, gold: 1800 }];
  const YARD = [null, { fame: 525, gold: 150 }, { fame: 3500, gold: 400 }, { fame: 43750, gold: 1200 }, { fame: 87500, gold: 2000 }];
  const BASE = [20, 400 / 13, 200 / 3];
  const COLOR = ['#c9c2d4', '#5ac45a', '#168cc7', '#ca7aff', '#ffd026'];
  const SLOT_COLOR = ['#ffcb70', '#79c5e8', '#e98bd8'];
  const AT = [1, 30, 50, 70, 90, 100];

  const step = (n, l) => BASE[n] * Math.pow(1.08, l - 1);
  const rarityOfLevel = l => CAP.findIndex(c => l <= c);
  const unlocked = r => UNLOCK.filter(u => r >= u).length;

  /* ---------------- effects ---------------- */
  const SHAPE = {
    exp_incr: [0, .05, .1625, .375, .7375, 1],   // Heal / Magic Heal amount, Electric damage, Decoy duration all fit it
    linear: AT.map(l => (l - 1) / 99),
    dim: [0, .687, .816, .893, .953, 1],         // Heal delay
    exp_decr: [0, .625, .833, .917, .958, 1]     // Attack delay
  };
  const span = (a, b, shape) => SHAPE[shape].map(f => a + (b - a) * f);
  // [label, unit, values at AT, mapped on RealmEye?, digits]
  const EFFECT = {
    'Heal': { fx: 'heal', group: 'Support', stats: [['Heals', 'HP', [10, 14, 23, 40, 69, 90], 1, 0], ['Every', 's', [10, 3.82, 2.66, 1.96, 1.42, 1], 1, 2]], per: 'HP' },
    'Magic Heal': { fx: 'mana', group: 'Support', stats: [['Restores', 'MP', [1, 3, 8, 17, 33, 45], 1, 0], ['Every', 's', [10, 3.82, 2.66, 1.96, 1.42, 1], 1, 2]], per: 'MP' },
    'Attack Close': { fx: 'shoot', range: 4.5, group: 'Attack', stats: [['Damage', '', [7, 17, 39, 80, 130, 200], 1, 0], ['Every', 's', [5, 2, 1, .6, .4, .2], 1, 2], ['Range', 'tiles', [4.5, 4.5, 4.5, 4.5, 4.5, 4.5], 1, 2]], per: 'dmg' },
    'Attack Mid': { fx: 'shoot', range: 6.75, group: 'Attack', stats: [['Damage', '', [5, 12, 25, 60, 121, 150], 1, 0], ['Every', 's', [5, 2, 1, .6, .4, .2], 1, 2], ['Range', 'tiles', [6.75, 6.75, 6.75, 6.75, 6.75, 6.75], 1, 2]], per: 'dmg' },
    'Attack Far': { fx: 'shoot', range: 9, group: 'Attack', stats: [['Damage', '', [3, 8, 19, 40, 76, 100], 1, 0], ['Every', 's', [5, 2, 1, .6, .4, .2], 1, 2], ['Range', 'tiles', [9, 9, 9, 9, 9, 9], 1, 0]], per: 'dmg' },
    'Electric': { fx: 'zap', group: 'Attack', stats: [['Damage', '', span(5, 300, 'exp_incr'), 1, 0], ['Zaps every', 's', span(1, .2, 'dim'), 0, 2], ['Paralyze', '%', span(0, 20, 'linear'), 0, 0], ['for', 's', [.4, 1, 1.5, 2, 3, 4], 1, 1], ['Reach', 'tiles', span(.35, 2, 'linear'), 0, 2]], per: 'dmg' },
    'Decoy': { fx: 'decoy', group: 'Defense', stats: [['Lures for', 's', [3, 3.15, 3.75, 4.8, 6.7, 8], 1, 1], ['Radius', 'tiles', [3, 6, 9, 10, 11, 12], 1, 0], ['Cooldown', 's', [10.67, 5.6, 4.95, 4.3, 3.7, 3], 1, 1]], per: 's' },
    'Savage': { fx: 'savage', group: 'Movement', stats: [['Charges up to', 'tiles', span(2.5, 8, 'dim'), 0, 1], ['Every', 's', span(8, .8, 'exp_incr'), 0, 1]], per: 'tiles' },
    'Rising Fury': { fx: 'fury', group: 'Attack', stats: [['Blast up to', '', span(100, 1500, 'exp_incr'), 0, 0], ['Full charge in', 's', span(5, 2, 'linear'), 0, 1], ['Radius', 'tiles', span(3, 8, 'exp_incr'), 0, 1], ['Cooldown', 's', span(3.6, .2, 'exp_decr'), 0, 1]], per: 'dmg' }
  };
  const ABILITIES = Object.keys(EFFECT);
  function at(values, level) {
    for (let i = 1; i < AT.length; i++) if (level <= AT[i]) {
      const t = (level - AT[i - 1]) / (AT[i] - AT[i - 1]);
      return values[i - 1] + (values[i] - values[i - 1]) * t;
    }
    return values[values.length - 1];
  }
  function effect(name, level) {
    return EFFECT[name].stats.map(([label, unit, values, mapped, digits]) => ({ label, unit, mapped, value: at(values, level), digits }));
  }

  /* ---------------- the road ---------------- */
  /*
   * From `levels` at rarity r to Divine. Before each fusion the pet is fed
   * until the first `upTo` open abilities (1, 2 or 3) are at the cap; the second pet is assumed to match it, so a fusion keeps the levels
   * and lifts the cap. Returns one segment per rarity with the feed power it
   * takes and a sampler of levels inside it.
   */
  function road(r, levels, upTo) {
    const segs = [];
    let lv = levels.slice();
    for (let k = 0; k < 5; k++) {
      if (k < r) { segs.push(null); continue; }
      const open = unlocked(k);
      const start = lv.map((l, n) => (n < open ? Math.max(1, l) : 0));
      const need = start.map((l, n) => (n >= open || n >= upTo ? 0 : fpTo(n, l, CAP[k])));
      const fp = Math.max(0, ...need);
      const end = start.map((l, n) => (n < open ? levelAfter(n, l, fp, CAP[k]) : 0));
      segs.push({ k, start, end, fp, need, open });
      lv = end;
    }
    return segs;
  }
  /* The road of a pet that already exists: the stages it has passed are the standard ones, marked `past`, and the rest starts from its own levels. */
  function roadOf(r, levels, upTo) {
    const std = road(0, [1, 1, 1], upTo);
    return road(r, levels, upTo).map((g, k) => g || Object.assign({ past: true }, std[k]));
  }
  function fpTo(n, from, to) { let s = 0; for (let l = from; l < to; l++) s += step(n, l); return s; }
  // Subtracting a hundred steps from their own sum leaves a hair less than the last one takes: without
  // the margin a pet fed to 90 stopped at 89.999… and the next stage charged the whole level again.
  const HAIR = 1e-6;
  function levelAfter(n, from, fp, cap) {
    let l = from;
    while (l < cap && fp >= step(n, l) - HAIR) { fp -= step(n, l); l++; }
    return l + (l < cap ? Math.max(0, fp) / step(n, l) : 0);           // fractional, for drawing
  }

  /*
   * A point of a road is the feed power given since its start; `base` is where the pet stands, and nothing is before it.
   * locate: the stage and the exact (fractional) levels at a point. reach: the first point where ability n is at `level`,
   * which is `base` itself when the pet is already there. stand: the point where a pet of rarity k has its 1st ability at `level`.
   */
  function locate(segs, base, fp) {
    let left = Math.max(fp, base);
    for (const g of segs) {
      if (!g.past && (left <= g.fp || g.k === 4)) {
        const f = Math.min(left, g.fp);
        const exact = g.start.map((l, n) => (n < g.open ? levelAfter(n, l, f, CAP[g.k]) : 0));
        return { k: g.k, fpIn: f, exact, lv: exact.map(Math.floor) };
      }
      left -= g.fp;
    }
  }
  function reach(segs, base, n, level) {
    const total = segs.reduce((s, g) => s + g.fp, 0);
    if (locate(segs, base, base).lv[n] >= level) return base;
    if (locate(segs, base, total).lv[n] < level) return total;
    let lo = base, hi = total;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (locate(segs, base, mid).lv[n] >= level) hi = mid; else lo = mid; }
    return hi;
  }
  // Where a stage begins: a hair past the end of the one before, which is that stage still, fed and ready to fuse.
  const stageStart = (segs, k) => segs.slice(0, k).reduce((s, g) => s + g.fp, 0) + (k ? .01 : 0);
  const stand = (segs, k, level) => Math.max(stageStart(segs, k), reach(segs, 0, 0, level));

  /*
   * What a stretch of the road costs, from the point `a` to the point `b`, each { k, fp }: the
   * stage, and the feed power fed inside it. Feeding is whole items, each paying the stage's fee
   * (and its shop price in gold); every fusion passed pays its own fee, and the yard if it is not owned.
   *
   * A fusion eats a second pet. With `all`, that one is paid for too: hatched Common, fed and
   * fused up to the same stage, so a Divine stands on sixteen Common eggs. `std` is that road,
   * from a Common egg; `segs` is the one this pet is on.
   */
  const feeOf = (food, k, pay) => FEED[k][pay] + (pay === 'gold' ? food.gold || 0 : 0);
  function made(std, k, food, pay) {
    const items = Math.ceil(std[k].fp / food.fp);
    const one = { fp: std[k].fp, items, feed: items * feeOf(food, k, pay), fuse: 0 };
    if (!k) return one;
    const under = made(std, k - 1, food, pay);
    return { fp: one.fp + 2 * under.fp, items: one.items + 2 * under.items, feed: one.feed + 2 * under.feed, fuse: FUSE[k - 1][pay] + 2 * under.fuse };
  }
  function bill(segs, a, b, { std = segs, pay = 'fame', food, yard = 0, all = false }) {
    const out = { fp: 0, items: 0, feed: 0, fuse: 0, yard: 0, all: 0 };
    for (let k = a.k; k <= b.k; k++) {
      // A hair of feed power is a point just past a fusion, not one more item to buy.
      const fp = Math.max(0, (k === b.k ? b.fp : segs[k].fp) - (k === a.k ? a.fp : 0)), items = fp < .5 ? 0 : Math.ceil(fp / food.fp);
      out.fp += fp; out.items += items; out.feed += items * feeOf(food, k, pay);
      if (k === b.k) break;
      out.fuse += FUSE[k][pay];
      if (k + 1 > yard) out.yard += YARD[k + 1][pay];
      if (!all) continue;
      const second = made(std, k, food, pay);
      out.fp += second.fp; out.items += second.items; out.feed += second.feed; out.fuse += second.fuse;
    }
    out.all = out.feed + out.fuse + out.yard;
    return out;
  }

  /* ---------------- the cheapest Legendary ---------------- */
  /*
   * What one Legendary pet costs when it starts from eggs of rarity `egg`
   * (0 Common … 3 Legendary). Eggs cost no fame: they drop. A Legendary egg
   * only needs a Rare yard to hatch; every other road ends in a fusion of two
   * Rares, which needs the Legendary yard.
   *
   * goal 'any': nothing fed. Fusing unfed pets gives a Legendary whose cap
   *   is the parents' first ability + 20, so 21: a Legendary that stays weak.
   * goal 'cap': each stage fed to its cap before fusing (the first `upTo`
   *   abilities), so the Legendary arrives with the full cap of 90.
   * goal 'max': as 'cap', then fed at Legendary up to 90.
   *
   * `food` prices the feeding: whole items, each paying the stage's fee
   * (and its shop price in gold). `yard` is the tier already owned.
   */
  function cheapest(egg, goal, upTo, yard, pay, food) {
    const fee = k => FEED[k][pay] + (pay === 'gold' ? food.gold || 0 : 0);
    const segs = road(egg, [1, 1, 1], upTo);
    const stages = [];
    let feed = 0, fuse = 0;
    for (let k = egg; k <= 3; k++) {
      const pets = Math.pow(2, 3 - k), g = segs[k];
      const fed = goal !== 'any' && (k < 3 || goal === 'max') ? g.fp : 0;
      const items = Math.ceil(fed / food.fp);
      // Unfed all the way, every level stays at 1; otherwise a stage starts where the fusion left it.
      const from = (goal === 'any' ? [1, 1, 1] : g.start).slice(0, g.open).map(Math.floor);
      const s = { k, pets, fp: fed, items, feed: pets * items * fee(k), fuse: k < 3 ? pets / 2 * FUSE[k][pay] : 0,
        from, to: (fed ? g.end.slice(0, g.open) : from).map(Math.floor) };
      feed += s.feed; fuse += s.fuse;
      stages.push(s);
    }
    const need = egg === 3 ? 2 : 3;
    let yards = 0;
    for (let t = yard + 1; t <= need; t++) yards += YARD[t][pay];
    const last = stages[stages.length - 1];
    const cap = egg === 3 || goal !== 'any' ? CAP[3] : 21;
    return { egg, eggs: Math.pow(2, 3 - egg), need, yard: yards, feed, fuse, next: feed + fuse, total: feed + fuse + yards, cap, levels: last.to, stages };
  }

  /* ---------------- food ---------------- */
  /*
   * What a food is worth to a pet at stage k, null when it cannot be paid for.
   * Fame: feed power over that stage's fee (the same for every item, so the order is the feed power's).
   * Gold: feed power per gold over the road from this stage to its end, shop price and every stage's
   * fee in it: a cheap bite is dear when each one also pays the fee, so the best of the list is
   * the one that makes the road cheapest.
   */
  function worth(food, segs, k, options) {
    if (options.pay === 'fame') return food.fp / FEED[k].fame;
    if (!food.gold) return null;
    const last = segs[segs.length - 1], rest = bill(segs, { k, fp: 0 }, { k: last.k, fp: last.fp }, Object.assign({}, options, { food }));
    return rest.feed ? rest.fp / rest.feed : null;
  }

  const fmt = n => Math.round(n).toLocaleString('en-US');
  // Ten million and over is a whole number of millions, and a whole number
  // keeps its zeros: only the decimals of the smaller ones are trimmed.
  const short = n => n >= 999500
    ? (n >= 9.995e6 ? String(Math.round(n / 1e6)) : (n / 1e6).toFixed(2).replace(/\.?0+$/, '')) + 'M'
    : n >= 1e4 ? Math.round(n / 1e3) + 'k' : fmt(n);
  const num = (v, d) => (d ? v.toFixed(d).replace(/\.?0+$/, '') : Math.round(v).toString());

  return { RARITY, CAP, UNLOCK, FEED, FUSE, YARD, COLOR, SLOT_COLOR, ABILITIES, EFFECT, step, rarityOfLevel, unlocked, effect, road, roadOf, fpTo, levelAfter, locate, reach, stageStart, stand, bill, cheapest, worth, fmt, short, num };
});
