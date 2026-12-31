'use strict';
/*
 * A portal for every dungeon the Fame Sweep lists.
 *
 *     node tools/client-portals.js
 *
 * The pictures come from RealmEye (tools/fetch-sprites.js), which draws a new
 * dungeon some time after the client ships it. Until then the tile stood
 * empty. The client has the portal the day the dungeon lands: this cuts it off
 * the Index's sheet and draws it as the others are drawn, enlarged by whole
 * pixels inside the game's thin black line. A picture already there is never
 * replaced. Needs no network; run by `npm run project-data`.
 *
 *     data/GUI Files/Dungeon Icons/<dungeon>.png
 */
const fs = require('fs'), path = require('path');
const { readPng, writePng } = require('./png');
const root = path.join(__dirname, '..');
const DIR = path.join(root, 'data', 'GUI Files', 'Dungeon Icons');
const SCALE = 5, EDGE = 5;      // 16 pixels to 90, as RealmEye draws a portal of that size

const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const fame = require('../web/fame').parse(read('data/Fame/client-fame.txt'));
const missing = fame.dungeons.map(dungeon => dungeon.name)
  .filter(name => !['png', 'gif'].some(kind => fs.existsSync(path.join(DIR, name + '.' + kind))));
if (!missing.length) { console.log('Every fame dungeon has its portal.'); process.exit(0); }

const portals = new Map(JSON.parse(read('data/Index/index.json')).records
  .filter(record => record.kind === 'portal' && record.art).map(record => [record.name, record.art]));
const sheet = readPng(fs.readFileSync(path.join(root, 'web/assets/index/sheet.png')));

function portal([left, top, wide, high]) {
  const width = wide * SCALE + EDGE * 2, height = high * SCALE + EDGE * 2;
  const pixels = Buffer.alloc(width * height * 4);
  const solid = (x, y) => {
    const sx = Math.floor((x - EDGE) / SCALE), sy = Math.floor((y - EDGE) / SCALE);
    if (sx < 0 || sy < 0 || sx >= wide || sy >= high) return -1;
    const at = ((top + sy) * sheet.width + left + sx) * 4;
    return sheet.pixels[at + 3] ? at : -1;
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const to = (y * width + x) * 4, from = solid(x, y);
    if (from >= 0) sheet.pixels.copy(pixels, to, from, from + 4);
    else if ([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => solid(x + dx, y + dy) >= 0))) pixels[to + 3] = 255;
  }
  return writePng(width, height, pixels);
}

for (const name of missing) {
  const art = portals.get(name);
  if (!art) { console.log('No portal in the client for ' + name); continue; }
  fs.writeFileSync(path.join(DIR, name + '.png'), portal(art));
  console.log('Drew the portal of ' + name);
}
