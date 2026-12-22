'use strict';
/*
 * The Atlas the page fetches is the Atlas the tools wrote.
 *
 * tools/pack-atlas.py leaves a lossless WebP beside every chunk of ground and
 * beside the large pictures, and the page asks for those. The PNG stays, and
 * the tools go on rewriting it - so a WebP can be left behind, a picture of
 * ground that has since changed. tiles.json records which PNG each one was
 * made from; this fails when one is missing or out of date, and the remedy is
 * always the same: npm run atlas:pack.
 */
const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'web', 'assets', 'atlas');
const atlas = JSON.parse(fs.readFileSync(path.join(dir, 'atlas.json'), 'utf8'));
const again = 'run npm run atlas:pack';

assert.equal(atlas.tiles, 'webp', 'The published Atlas has not been packed: ' + again);
const made = JSON.parse(fs.readFileSync(path.join(dir, 'tiles.json'), 'utf8')).from;
const sha1 = file => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');

let chunks = 0;
const wanted = [];
for (const level of atlas.levels) {
  for (const name of level.chunks) wanted.push('z' + level.z + '/' + name);
  chunks += level.chunks.length;
}
for (const name of atlas.packed || []) wanted.push(name);
for (const key of wanted) {
  const png = path.join(dir, key + '.png'), webp = path.join(dir, key + '.webp');
  assert(fs.existsSync(png), key + '.png is listed and missing');
  assert(fs.existsSync(webp), key + '.webp is missing: ' + again);
  assert.equal(made[key], sha1(png), key + '.png has changed since its WebP was made: ' + again);
  const head = fs.readFileSync(webp).subarray(0, 16).toString('latin1');
  assert(/^RIFF....WEBPVP8L/s.test(head), key + '.webp is not a lossless WebP');
}
assert.deepEqual(Object.keys(made).sort(), wanted.slice().sort(), 'tiles.json lists exactly what the manifest does');

// The far levels go on until the realm is a small picture, and each is one step from the last.
atlas.levels.forEach((level, i) => assert.equal(level.z, i, 'levels are numbered from the ground up'));
const across = Math.max(atlas.bounds.maxX - atlas.bounds.minX, atlas.bounds.maxY - atlas.bounds.minY) + 1;
const far = atlas.levels[atlas.levels.length - 1];
assert(across * atlas.px / (1 << far.z) <= 128, 'the furthest level holds the realm in 128 pixels or fewer: ' + again);

// And the page that is served knows: it is rebuilt from the same manifest.
const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
assert(page.includes('"tiles":"webp"'), 'web/assets/atlas/index.html was built before the Atlas was packed: ' + again);
assert(page.includes('"packed":' + JSON.stringify(atlas.packed)), 'the page and the manifest disagree on the packed pictures');
const viewer = fs.readFileSync(path.join(root, 'tools', 'atlas-viewer.html'), 'utf8');
assert(viewer.includes("A.tiles === 'webp' ? '.webp' : '.png'"), 'the viewer still serves PNG from an atlas that has not been packed');
// The Skin Viewer stands its character on the same ground: it reads the same pictures, by the same rule.
const skinViewer = fs.readFileSync(path.join(root, 'web', 'skins', 'app.js'), 'utf8');
assert(skinViewer.includes("realmAtlas.tiles==='webp'?'.webp':'.png'") && !/z\$\{z\}\/\$\{name\}\.png/.test(skinViewer),
  'the Skin Viewer asks for PNG ground the packed Atlas no longer ships');

/* The people on the map are cut from the Theory sheet, at places the Index gives and the page carries: laid out again
   without the page being written again, everybody's head and legs came from the wrong cells. */
{
  const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const carried = JSON.parse(/const CLASS_PICS = (\{.*\});/.exec(page)[1]);
  const sheet = JSON.parse(fs.readFileSync(path.join(root, 'web', 'assets', 'index', 'index.json'), 'utf8')).theorySheet.pics;
  const now = new Set(Object.keys(sheet).filter(key => key.startsWith('c:')).map(key => JSON.stringify([sheet[key].x, sheet[key].y, sheet[key].w, sheet[key].h, sheet[key].poses])));
  assert(Object.keys(carried).length >= 18, 'every class has its place');
  for (const [type, pic] of Object.entries(carried)) {
    assert(now.has(JSON.stringify([pic.x, pic.y, pic.w, pic.h, pic.poses])),
      'class ' + type + ' is cut from an old place on the Theory sheet: run node tools/realm-atlas-build.js --page-only --publish');
  }
}

console.log(`Atlas pack: ${chunks} chunks on ${atlas.levels.length} levels and ${(atlas.packed || []).length} pictures, each WebP made from the PNG beside it.`);
