'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// A separate HTTP page. Nothing from the engine is embedded in home or download.
function buildTraining(root, pagesDir) {
  const source = path.join(root, 'web', 'training');
  const target = path.join(pagesDir, 'training');
  fs.mkdirSync(target, { recursive: true });
  const read = file => fs.readFileSync(path.join(source, file), 'utf8').replace(/\r\n/g, '\n');
  const assets = Object.fromEntries(['floor', 's_shade', 's_tendril', 's_arrow_blue', 's_arrow_red', 's_spike_blue', 's_spike_red', 's_fog', 's_king',
    's_player_right', 's_player_up', 's_player_left', 's_player_down'].map(name => [name, `assets/${name}.png`]));
  const catalog = require('./training-catalog').readTrainingCatalog(root);
  const { readPng, writePng } = require('./png');
  // The classes, as Theory Crafting cuts them from the client: a row each, standing then the three steps of the walk.
  const theory = JSON.parse(fs.readFileSync(path.join(root, 'data/TheoryCraft/theorycraft.json'), 'utf8'));
  const people = readPng(fs.readFileSync(path.join(root, 'web/assets/theory/sheet.png')));
  const classArt = { wide: 32, tall: catalog.classes.length * 8, rows: Object.fromEntries(catalog.classes.map((c, row) => [c.name, row])) };
  const classPixels = Buffer.alloc(classArt.wide * classArt.tall * 4);
  for (const { name } of catalog.classes) {
    const kind = theory.classes.find(c => c.name === name), pic = kind && theory.sheet.pics[kind.pic];
    const steps = pic && [pic.poses['0/0'][0], ...pic.poses['0/1']];
    if (!steps || steps.length !== 4 || pic.h !== 8) throw new Error('Training class without its four 8 x 8 frames: ' + name);
    // A frame is padded to the right for the longer attack frames: the figure itself is its first 8 pixels.
    for (const [at, step] of steps.entries()) for (let y = 0; y < 8; y++) {
      const from = ((pic.y + y) * people.width + pic.x + step * pic.w) * 4;
      for (let x = 8; x < pic.w; x++) if (people.pixels[from + x * 4 + 3]) throw new Error('Training class wider than 8 pixels: ' + name);
      people.pixels.copy(classPixels, ((classArt.rows[name] * 8 + y) * classArt.wide + at * 8) * 4, from, from + 32);
    }
  }
  fs.writeFileSync(path.join(target, 'classes.png'), writePng(classArt.wide, classArt.tall, classPixels));
  fs.writeFileSync(path.join(target, 'data.js'), `const ROOM=${read('room.json')};\nconst SPRITES=${read('assets/sprites.json')};\nconst ASSETS=${JSON.stringify(assets)};\nconst CLASS_ART=${JSON.stringify(classArt)};\n`);
  // Cut only the projected icons from the canonical Index sheet.
  const sheet = readPng(fs.readFileSync(path.join(root, 'web/assets/index/sheet.png')));
  const icons = [...catalog.equipment, ...catalog.consumables, ...catalog.excluded].filter(it => it.icon);
  const cell = 16, wide = 128, tall = Math.max(cell, Math.ceil(icons.length / 8) * cell);
  const pixels = Buffer.alloc(wide * tall * 4);
  for (const [i, it] of icons.entries()) {
    const [x, y, w, h] = it.icon, ox = (i % 8) * cell, oy = Math.floor(i / 8) * cell;
    if (w > cell || h > cell) throw new Error('Training icon exceeds cell: ' + it.id);
    for (let row = 0; row < h; row++) sheet.pixels.copy(pixels, ((oy + row) * wide + ox) * 4,
      ((y + row) * sheet.width + x) * 4, ((y + row) * sheet.width + x + w) * 4);
    it.icon = [ox, oy, w, h];
  }
  fs.writeFileSync(path.join(target, 'catalog.js'), `const TRAINING_CATALOG=${JSON.stringify(catalog)};\n`);
  fs.writeFileSync(path.join(target, 'icons.png'), writePng(wide, tall, pixels));
  for (const file of ['engine.js', 'index-combat.js', 'renderer.js', 'ui_code.js', 'ui_game.js', 'ui_gear.js', 'ui_bg.js', 'loop.js', 'ui.css', 'shell.css', 'PROVENANCE.md']) {
    fs.writeFileSync(path.join(target, file), read(file));
  }
  // The characters the site keeps (web/roster.js): the training page reads the same list.
  fs.writeFileSync(path.join(target, 'roster.js'), fs.readFileSync(path.join(root, 'web', 'roster.js'), 'utf8').replace(/\r\n/g, '\n'));
  for (const folder of ['assets', 'fonts']) fs.cpSync(path.join(source, folder), path.join(target, folder), { recursive: true });
  // Every other boss, phase by phase: Dodge Hell Training as tools/vendor-dodge-hell.js built it.
  const bosses = path.join(root, 'web', 'assets', 'dodge-hell');
  fs.rmSync(path.join(target, 'bosses'), { recursive: true, force: true });
  if (fs.existsSync(path.join(bosses, 'index.html'))) fs.cpSync(bosses, path.join(target, 'bosses'), { recursive: true });
  // The page loads its parts as separate files. Each URL carries a digest of its content,
  // so a browser holding an older part cannot run it beside newer ones.
  const page = read('page.html').replace('<!--TRAINING_UI-->', () => read('ui.html'))
    .replace(/(src|href)="([\w.-]+\.(?:js|css))"/g, (all, attr, file) => {
      const digest = crypto.createHash('sha256').update(fs.readFileSync(path.join(target, file))).digest('hex').slice(0, 10);
      return `${attr}="${file}?v=${digest}"`;
    });
  fs.writeFileSync(path.join(target, 'index.html'), page);
}

module.exports = { buildTraining };
