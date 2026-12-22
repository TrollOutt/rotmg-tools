'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
// Test-only access to the UI closure, with the arithmetic engine supplied below.
module.exports = function(sources, raw, withEngine = true, globals = {}) {
  const file = path.join(__dirname, '../web/theorycraft.js');
  const original = fs.readFileSync(file, 'utf8');
  const marker = 'return { start, share, open, put };';
  if (!original.includes(marker)) throw new Error('Theory harness return marker moved');
  const script = original.replace(marker, `return {
    statsOf, setsOn, scaleOf, subOf, landed, weaponRate, abilityRate, regenOf, fightOf, costOf, specialsOf, temperOf, wornEffects, standOf,
    charmNamed, locksOn, rollableEnchantsFor, enchantFitsItem, plainly, enchantKey, worth, NUMERAL,
    setRules(value) { rules = value; },
    numbersFor, optimiseSteps, optimise, optimiseAsync, scoreOf, goalsOf, bestAlone, shareOf, sharesOf, aimOf, accessible, beatenOnes, enchantsFor, itemsFor, compatibleItemsFor,
    setGearInfo(value) { gearInfo = value; },
    indexItemAliases, fresh, GOALS, loadStatusInfo, effectsFor, fxOf, durationOf,
    distanceControl, wireDistance, syncDistance, normaliseDistance, distanceOf, packBuild, unpackBuild, takeAddress, recall, keep, sayGoal,
    tabsNow() { return { tabs, onTab, build }; },
    recalled() { build = tabs[onTab]; return build; },
    setStatusInfo(value) { statusInfo = value; },
    limitedFrom, setLimited(value) { limitedNames = value; },
    prepareAccessible, searchItems, setSlots, mended, shortEnch, doesEnch, goalMeasure, withoutPiece, wearing, gainOf, byGain, putOn, noteUndo, undoLast, upgradesFrom, measuredLike, fightFigures, slotApart, lasting, movedBy, handoverFor, buildHandover, gearSignature, alternativesOf, bareOf, firesAtOnce, rateSays,
    progression(catalogue, saved) { access = catalogue; profile = saved; beatenSearch.invalidate(); },
    configure(raw) {
      profile = { version: 1, mode: 'best', zones: [] };
      data = raw; data.byClass = {}; data.byItem = {}; data.byEnch = {}; data.byBoss = {};
      for (const one of data.classes) data.byClass[one.name] = one;
      for (const one of data.items) data.byItem[one.name] = one;
      for (const one of data.enchants) data.byEnch[one.id] = one;
      for (const one of data.bosses) data.byBoss[one.name] = one;
    }, use(state) { build = state; }, setData(value) { data = value; }
  };`);
  const context = { window: { ROTMG_BUNDLE: { sources } }, module: { exports: {} }, console,
    performance: require('perf_hooks').performance, setTimeout,
    TheoryEngine: require('../web/theory-engine'),
    BuildProgression: require('../web/progression'), ...globals };
  if (withEngine) context.EnchantEngine = require('../web/engine');
  vm.runInNewContext(script, context, { filename: file });
  const api = context.module.exports;
  api.configure(JSON.parse(JSON.stringify(raw)));
  return api;
};
