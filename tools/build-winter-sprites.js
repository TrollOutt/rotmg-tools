#!/usr/bin/env node
'use strict';
/*
 * The winter home scene's pictures, cut from the client.
 *
 *     node tools/build-winter-sprites.js
 *
 * web/winter-scene.js draws Santa, his sleigh, the reindeer, snowmen, trees,
 * penguins and presents over the home page for the Oryxmas season. Every one
 * of them is the game's own drawing: walking characters come from the
 * client's sprite registry (client-data/spritesheet.bin, read by
 * tools/spritesheet.js), objects from their own texture, and pets from the
 * rectangle the Index already cut for them on web/assets/index/sheet.png -
 * the registry files pets under an atlas whose index points elsewhere, so
 * reading them there gives every pet the same red bauble.
 *
 * Output: web/assets/winter/winter.png, one strip per picture stacked in a
 * column, and web/assets/winter/winter.json saying where each one is and how
 * many frames it has. Run it again after a client update if a picture moves.
 */
const fs = require('fs');
const path = require('path');
const png = require('./png');
const spritesheet = require('./spritesheet');
const objects = require('./client-objects');

const root = path.join(__dirname, '..');
const CLIENT = objects.CLIENT;
const OUT = path.join(root, 'web', 'assets', 'winter');

/*
 * What the scene uses. "walk" and "idle" take the side-facing run of an
 * animated object; "still" its single texture; "index" the Index record's own
 * rectangle. Side-facing frames look right, as everything in the game does.
 */
const WANTED = [
  ['santaWalk', 'walk', 'Santa'],
  ['santaIdle', 'idle', 'Santa'],
  ['reindeerRogue', 'walk', 'Reindeer Rogue'],
  ['elf', 'walk', 'Winter Elven Archer'],
  ['bard', 'idle', 'Snowman Bard'],
  ['lilSnowman', 'walk', "RSM Lil' Snowman Plains"],
  ['yeti', 'walk', 'Mini Yeti'],
  ['sleigh', 'still', 'XN Sleigh Red'],
  ['bag', 'still', "Santa's Bag"],
  ['presentSmall', 'still', 'Oryxmas Present Small'],
  ['presentMedium', 'still', 'Oryxmas Present Medium'],
  ['presentLarge', 'still', 'Oryxmas Present Large'],
  ['presentRealm', 'still', 'Oryxmas Realm Present'],
  ['reindeer', 'index', 'Holly Reindeer Pet Skin'],
  ['jollySnowman', 'index', 'Jolly Snowman Pet Skin'],
  ['snowman', 'index', 'Snowman'],
  ['tree', 'index', 'Oryxmas Tree Pet Skin'],
  ['giftBox', 'index', 'Gift-wrapped Box Pet Skin'],
  ['gingerbread', 'index', 'Gingerbread Man Pet Skin'],
  ['elfPet', 'index', 'Beefcake Elf Pet Skin'],
  ['penguin', 'index', 'Penguin Pet Skin'],
  ['skater', 'index', 'Ice Skating Penguin Pet Skin'],
  ['santaPenguin', 'index', "Santa's Penguin Pet Skin"],
  ['holidayPenguin', 'index', 'Holiday Penguin Pet Skin']
];

function main() {
  if (!objects.available()) {
    console.error('  no extracted client at ' + CLIENT + ' (npm run extract-client-data, or ROTMG_CLIENT_DATA)');
    process.exit(1);
  }
  const registry = spritesheet.read(fs.readFileSync(path.join(CLIENT, 'spritesheet.bin')));
  const stills = new Map(registry.still.map(a => [a.name, new Map(a.sprites.map(s => [s.index, s]))]));
  const sheets = new Map();
  const sheetOf = name => {
    if (!sheets.has(name)) {
      const file = path.join(CLIENT, 'textures', name + '.png');
      sheets.set(name, fs.existsSync(file) ? png.readPng(fs.readFileSync(file)) : null);
    }
    return sheets.get(name);
  };
  const indexSheet = png.readPng(fs.readFileSync(path.join(root, 'web', 'assets', 'index', 'sheet.png')));
  const index = JSON.parse(fs.readFileSync(path.join(root, 'web', 'assets', 'index', 'index.json'), 'utf8'));
  const records = index.records || index;
  const { byId } = objects.load();

  const textureOf = body => {
    for (const kind of ['AnimatedTexture', 'Texture']) {
      const block = new RegExp('<' + kind + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + kind + '>').exec(body);
      const file = block && /<File>([^<]+)<\/File>/.exec(block[1]);
      const at = block && /<Index>([^<]+)<\/Index>/.exec(block[1]);
      if (file && at) return { moving: kind === 'AnimatedTexture', atlas: file[1].trim(), index: Number(at[1]) };
    }
    return null;
  };

  // Each picture as frames: [{ sheet, x, y, w, h }].
  const pictures = [];
  for (const [key, how, name] of WANTED) {
    let frames = null;
    if (how === 'index') {
      const r = records.find(one => one.name === name && one.art);
      if (r) frames = [{ image: indexSheet, x: r.art[0], y: r.art[1], w: r.art[2], h: r.art[3] }];
    } else {
      const body = byId.get(name), art = body && textureOf(body);
      if (art && how === 'still' && !art.moving) {
        const s = (stills.get(art.atlas) || new Map()).get(art.index);
        if (s) frames = [{ image: sheetOf(s.sheet), ...s.rect }];
      } else if (art && art.moving) {
        // The side-facing run of the first set; a creature with no side run
        // (some draw only one facing) gives whichever it has.
        const action = how === 'walk' ? 1 : 0;
        const all = registry.animated.filter(f => f.atlas === art.atlas && f.index === art.index && f.action === action);
        const set = Math.min(...all.map(f => f.set));
        const facing = all.some(f => f.direction === spritesheet.SIDE) ? spritesheet.SIDE
          : Math.min(...all.map(f => f.direction));
        const run = all.filter(f => f.set === set && f.direction === facing);
        if (run.length) frames = run.map(f => ({ image: sheetOf(f.sheet), ...f.rect }));
      }
    }
    if (!frames || frames.some(f => !f.image)) throw new Error('no picture for ' + key + ' (' + name + ')');
    pictures.push({ key, name, frames });
  }

  // Lay each picture out as a strip of equal cells, the drawing stood on the
  // floor of its cell; strips stacked down one column.
  const layout = {};
  let width = 0, height = 0;
  for (const p of pictures) {
    p.cellW = Math.max(...p.frames.map(f => f.w));
    p.cellH = Math.max(...p.frames.map(f => f.h));
    p.y = height;
    height += p.cellH + 1;
    width = Math.max(width, p.cellW * p.frames.length);
  }
  const out = Buffer.alloc(width * height * 4);
  for (const p of pictures) {
    p.frames.forEach((f, n) => {
      const ox = n * p.cellW + ((p.cellW - f.w) >> 1), oy = p.y + p.cellH - f.h;
      for (let y = 0; y < f.h; y++) {
        const from = ((f.y + y) * f.image.width + f.x) * 4;
        f.image.pixels.copy(out, ((oy + y) * width + ox) * 4, from, from + f.w * 4);
      }
    });
    layout[p.key] = { name: p.name, x: 0, y: p.y, w: p.cellW, h: p.cellH, frames: p.frames.length };
  }

  const provenance = fs.existsSync(path.join(CLIENT, 'provenance.json'))
    ? JSON.parse(fs.readFileSync(path.join(CLIENT, 'provenance.json'), 'utf8')) : {};
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'winter.png'), png.writePng(width, height, out));
  fs.writeFileSync(path.join(OUT, 'winter.json'), JSON.stringify({
    built: new Date().toISOString(),
    from: { kind: 'client', build: provenance.build || null, date: provenance.date || null },
    tool: 'tools/build-winter-sprites.js',
    sheet: 'winter.png',
    pics: layout
  }, null, 1) + '\n');
  console.log('  ' + pictures.length + ' pictures, ' + width + 'x' + height + ' -> web/assets/winter/');
}

main();
