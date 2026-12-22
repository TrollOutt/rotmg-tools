'use strict';
/*
 * What stands round the pets in the Pet Fame Calculator, in the game's own pixels: the eggs of
 * every family, the dummy the pet hits, the ground it walks on, the pet yard's portal and a hero
 * for whoever has made no character yet.
 *
 *   node tools/build-pet-yard.js
 *
 * They go in the rows under the food on web/assets/pets/foods.png, and where each one is goes in
 * web/pet-fame-data.js ("yard"). tools/build-pet-fame.js, which writes both files, runs this last.
 * Everything is cut from sheets the other builders have already made of the client (the Index's,
 * Theory Crafting's, the Realm Atlas's), so it needs neither the client nor the network.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readPng, writePng } = require('./png');

const root = path.join(__dirname, '..');
const at = (...parts) => path.join(root, ...parts);
const json = (...parts) => JSON.parse(fs.readFileSync(at(...parts), 'utf8'));
const png = (...parts) => readPng(fs.readFileSync(at(...parts)));
const RARITY = ['Common', 'Uncommon', 'Rare', 'Legendary'];   // no Divine egg exists
const HERO = 'Wizard';
const PROPS = { 'Mid Plains': ['Low Forest Large Sues 2', 'Low Forest Large Pine', 'Low Forest Large Bush', 'Low Forest Small Green Bush', 'Low Forest Small White Shrooms'], 'Mid Forest': ['Pink Flowers', 'Nature Ruins Small Flower'] };

function build() {
  const dataFile = at('web', 'pet-fame-data.js'), source = fs.readFileSync(dataFile, 'utf8');
  const data = vm.runInNewContext(source + ';PetFameData');
  const { cell, cols, list } = data.foods, foodRows = Math.ceil(list.length / cols);
  const cuts = [];
  // Stood on the floor of its cell, at the left: [cell, width, height].
  const cut = (sheet, [x, y, w, h], name) => {
    if (w > cell || h > cell) throw new Error(name + ' is bigger than a cell');
    cuts.push({ sheet, x, y, w, h });
    return [foodRows * cols + cuts.length - 1, w, h];
  };
  const missing = [];
  const need = (found, name) => { if (!found) missing.push(name); return found; };

  const index = png('web', 'assets', 'index', 'sheet.png'), items = json('web', 'assets', 'index', 'item-art.json').art;
  const records = new Map(json('web', 'assets', 'index', 'index.json').records.map(one => [one.id, one]));
  const eggs = {};
  for (const family of [...new Set(data.pets.list.map(p => p.f))]) {
    const word = /[a-z]/i.test(family) ? family : '????';     // the client spells that family '? ? ? ?' on a pet and '????' on an egg
    eggs[family] = RARITY.map(r => r + ' ' + word + ' Egg').map(name => need(items[name], name) && cut(index, items[name], name));
  }
  const record = id => need(records.get(id) && records.get(id).art, id) && cut(index, records.get(id).art, id);
  const dummy = record('enemy:DPS Dummy 0'), gate = record('portal:Pet Yard Portal');

  const tiles = json('web', 'assets', 'realm-tiles', 'index.json');
  const tile = (biome, kind, name) => {
    const set = tiles[biome][kind], i = set.names.indexOf(name);
    return need(i >= 0, name) && cut(png('web', 'assets', 'realm-tiles', set.file), [i * set.tile, 0, set.tile, set.tile], name);
  };
  const ground = [tile('Mid Plains', 'ground', 'New Low Forest Grass')];
  const props = Object.entries(PROPS).flatMap(([biome, names]) => names.map(name => tile(biome, 'props', name)));

  const theory = json('data', 'TheoryCraft', 'theorycraft.json').sheet, pic = need(theory.pics['c:' + HERO], HERO), people = png('web', 'assets', 'theory', 'sheet.png');
  const pose = key => pic && pic.poses[key].map(i => cut(people, [pic.x + i * pic.w, pic.y, pic.w, pic.h], HERO));
  const hero = { idle: pose('0/0'), walk: pose('0/1') };          // seen from the side, facing right
  if (missing.length) throw new Error('not on the site\'s sheets any more: ' + missing.join(', '));

  const old = png('web', 'assets', 'pets', 'foods.png'), W = cols * cell, H = (foodRows + Math.ceil(cuts.length / cols)) * cell;
  const pixels = Buffer.alloc(W * H * 4);
  old.pixels.copy(pixels, 0, 0, W * foodRows * cell * 4);
  cuts.forEach(({ sheet, x, y, w, h }, i) => {
    const ox = (i % cols) * cell, oy = (foodRows + Math.floor(i / cols)) * cell + cell - h;
    for (let row = 0; row < h; row++) sheet.pixels.copy(pixels, ((oy + row) * W + ox) * 4, ((y + row) * sheet.width + x) * 4, ((y + row) * sheet.width + x + w) * 4);
  });
  fs.writeFileSync(at('web', 'assets', 'pets', 'foods.png'), writePng(W, H, pixels));
  data.yard = { eggs, dummy, gate, ground, props, hero };
  fs.writeFileSync(dataFile, source.slice(0, source.indexOf('var PetFameData = ')) + 'var PetFameData = ' + JSON.stringify(data) + ';\n');
  console.log(cuts.length + ' pictures for the yard and the eggs → web/assets/pets/foods.png, web/pet-fame-data.js');
}

if (require.main === module) build();
module.exports = build;
