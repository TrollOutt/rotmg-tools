'use strict';
/*
 * One black line round every sprite - a character, a creature, an item, an icon -
 * on every page. The ground, and the pictures whose file carries a line, have none laid on.
 *
 * The rule is two fifteenths of a sprite pixel, never under one screen pixel
 * (web/outline.js). It lives in four places that cannot import each other - the
 * shared script, the Skin Viewer's shader module, the Atlas page, and the
 * filters on the pages' CSS pictures - so this test holds them to one number,
 * and holds every place that draws a sprite to the one way of laying it on.
 *
 * It also holds the line OUT of the pictures: a line baked into a sheet has one
 * thickness at every zoom, cannot be told from black art afterwards, and would
 * be drawn twice beside the one the pages lay on.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { readPng } = require('../tools/png');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const fail = message => { console.error('FAIL: ' + message); process.exit(1); };
const assert = (ok, message) => { if (!ok) fail(message); };

/* ---------------- one number ---------------- */
const shared = require('../web/outline.js');
assert(shared.RATIO === 2 / 15, 'web/outline.js: the line is two fifteenths of a sprite pixel');
const rendererSource = read('web/skins/renderer.js');
const renderer = 'data:text/javascript;base64,' + Buffer.from(rendererSource).toString('base64');
const probe = `import { OUTLINE_RATIO, outlinePixels } from ${JSON.stringify(renderer)};
  console.log(JSON.stringify({ ratio: OUTLINE_RATIO, at: [1, 3, 4, 6, 8, 15, 30, 60].map(s => outlinePixels(s)) }));`;
const theirs = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '--eval', probe], { encoding: 'utf8' }));
assert(theirs.ratio === shared.RATIO, 'web/skins/renderer.js carries another ratio than web/outline.js');
[1, 3, 4, 6, 8, 15, 30, 60].forEach((scale, i) => {
  assert(Math.abs(theirs.at[i] - shared.spritePixels(scale)) < 1e-12,
    'the Skin Viewer\'s line and web/outline.js\'s differ at ' + scale + ' screen pixels to a sprite pixel');
});
// A line is never thinner than a screen pixel, and is two fifteenths once that is more than one.
assert(shared.screenPixels(3) === 1 && shared.screenPixels(8) === 1 && shared.screenPixels(30) === 4 && shared.screenPixels(60) === 8,
  'whole-pixel widths: 1 up to 11 screen pixels to a sprite pixel, then two fifteenths of it');
// The Atlas page carries web/outline.js itself, put in when the page is built: it has no second copy of the rule.
assert(read('tools/atlas-viewer.html').includes('<script>/*OUTLINE*/</script>') && !/INK_RATIO|inkPixels/.test(read('tools/atlas-viewer.html')),
  'tools/atlas-viewer.html must take web/outline.js at build time, not carry a rule of its own');
assert(read('web/assets/atlas/index.html').includes('const RATIO = 2 / 15;') && read('web/assets/atlas/index.html').includes('function card(img, sx, sy, sw, sh, k, t)'),
  'web/assets/atlas/index.html does not carry the current web/outline.js: node tools/realm-atlas-build.js --page-only --publish');
assert(read('web/assets/atlas/index.html').includes('if (inked) drawInked(img, sx, sy, sw, sh, left, top, w2, h2, artPixel);'),
  'web/assets/atlas/index.html is not built from tools/atlas-viewer.html: node tools/realm-atlas-build.js --page-only --publish');

/* ---------------- every place that draws a sprite lays the line on ---------------- */
const skinsApp = read('web/skins/app.js');
assert(/function fitDraw\(ctx,img,rect,size,inked=false\)/.test(skinsApp) && skinsApp.includes('window.RealmOutline.draw(ctx,img,rect.x'),
  'the Skin Viewer\'s thumbnails must lay the line on through RealmOutline.draw');
assert(skinsApp.includes("return makeThumb(f?{sheet:f.atlas,rect:f.rect}:null,size,'',true)}")
  && skinsApp.includes("return makeThumb(c?.icon,size,'class-thumb',true)}")
  && skinsApp.includes('fitDraw(c.getContext(\'2d\'),img,frame.rect,size,true)'),
'a skin\'s thumbnail, a class\'s and a favourite\'s are someone: they are drawn inked');
assert((skinsApp.match(/makeThumb\(d\.icon,(size|18),'[^']+'/g) || []).length === 3 && !/makeThumb\(d\.icon,(size|18),'[^']+'\)/.test(skinsApp), 'a dye\'s icon is drawn inked');

const fiches = read('web/fiches-c.js');
assert(!/pen\.drawImage\(\s*skins,/.test(fiches) && !/pen\.drawImage\(theory, classPic/.test(fiches)
  && /RealmOutline\.draw\(pen, skins,/.test(fiches) && /RealmOutline\.draw\(pen, theory, classPic/.test(fiches)
  && /RealmOutline\.draw\(\s*pen,\s*sheet,/.test(fiches),
'the fiche\'s shooter, class and skin canvases lay the line on through RealmOutline.draw');
for (const file of ['web/fiches-c.js', 'web/index-browse.js', 'web/index-page.js', 'web/whats-new.js', 'web/theorycraft.js', 'web/app.js', 'web/characters-page.js', 'web/site-nav.js', 'web/snake-board.js']) {
  assert(/RealmOutline\.filter\(/.test(read(file)), file + ' lays no line on the pictures it cuts');
}

const theory = read('web/theorycraft.js');
// A second function of the same name later in the file takes over silently: the simulation drew nothing for it once.
assert((theory.match(/function inkedDraw\(/g) || []).length === 1, 'web/theorycraft.js: inkedDraw is declared more than once');
assert(/function inkedDraw\(pen, img, sx, sy, sw, sh, dx, dy, dw, dh, inked\)/.test(theory)
  && theory.includes('drawPiece(pen, bolt, frame, -wide / 2, high / 2, high, false)'),
'the duel draws the class, the target and the bolts inked');
assert(theory.includes('face.style.filter = window.RealmOutline.filter(portrait.zoom)')
  && theory.includes("' style=\"' + inkOf(zoom) + 'width:' + fit.width"),
'the class portrait and the target icons wear the line');

// Whatever the kind: a rule by kind left the items bare.
for (const [file, name] of [['web/fiches-c.js', 'inkOf'], ['web/index-browse.js', 'inkOf'], ['web/index-page.js', 'ink'], ['web/whats-new.js', 'inked']]) {
  const rule = new RegExp('const ' + name + ' = [^\\n]*').exec(read(file));
  assert(rule && !/kind|class/.test(rule[0]), file + ': the line goes on every picture, not by kind');
}
// The artifacts and the dusts have files that carry the whole line; their half-scale copies have it on two sides only.
assert(!/-div2/.test(read('web/app.js')), 'web/app.js asks for a half-scale picture, whose line goes round two sides only');
for (const file of ['web/pet-fame.js', 'web/winter-scene.js']) assert(read(file).includes('RealmOutline.draw('), file + ' draws its sprites without the line');
for (const [file, what] of [['web/site-nav.css', '.site-nav-art'], ['web/fiches-c.css', '.pc-bag'], ['web/style.css', '.ring-art-pic'], ['web/style.css', '.news-bell-art span']]) {
  assert(new RegExp(what.replace(/\./g, '\\.') + '[^{}]*\\{[^}]*filter:\\s*url\\(#rt-ink-1\\)').test(read(file)), file + ': ' + what + ' wears no line');
}

const atlas = read('tools/atlas-viewer.html');
assert(atlas.includes('if (inked) drawInked(img, sx, sy, sw, sh, left, top, w2, h2, artPixel);')
  && atlas.includes('const inked = cls || !(sprite.combat && carriesLine.has(sprite.file));'),
'the Atlas draws every creature but a combat picture that still carries a line through drawInked');
assert(atlas.includes('drawInked(held.img, held.box.x, held.box.y, held.box.w, held.box.h,'),
  'the Atlas draws a landmark boss inked');
assert(/else drawInked\(thingArt, sx, pic\[1\], pic\[2\], pic\[3\],/.test(atlas) && atlas.includes('if (pic[9]) ctx.drawImage(thingArt'),
  'the Atlas draws its scenery inked, but for a picture that carries a line');
assert(atlas.includes('else drawInked(img, frame * sw, 0, sw, sh, -wide / 2, -tall / 2, wide, tall, 1);')
  && atlas.includes('if (carriesLine.has(s.visual.file)) ctx.drawImage(img, frame * sw'),
'the Atlas draws its projectiles inked, but for a picture that carries a line');
// The people and creatures in the character card and the spectator's frame are drawn, not styled: the same call as every canvas here.
assert(/^function portrait\(canvas, kind\) \{/m.test(atlas) && atlas.includes('else RealmOutline.draw(pen, img, sx, sy, sw, sh, x, y, w, h, cls ? 1 : SS);')
  && !atlas.includes('background-image:url(\' + asset(\'life/'),
'the Atlas panel pictures of creatures wear the line');
assert(skinsApp.includes('else inked(bg,thingArt,sx,pic[1]') && skinsApp.includes('else inked(fx,img,(v.x||0)+frame*sw')
  && skinsApp.includes('const carriesLine=new Set(realmCombat?.carriesLine||[]);'),
'the Skin Viewer draws the atlas scenery and projectiles inked');
assert(/RealmOutline\.draw\(pen, bolts,/.test(fiches) && theory.includes('drawPiece(pen, bolt, frame, -wide / 2, high / 2, high, false)'),
  'the bolts of the fiche and of the duel are drawn inked');

const index = read('web/index.html');
assert(/<script src="outline\.js"><\/script>/.test(index) && index.indexOf('outline.js') < index.indexOf('engine.js'),
  'outline.js must load before the pages that draw with it');
assert(read('tools/build-standalone.js').includes('outlineSource'), 'the standalone build must carry outline.js');

/* ---------------- no line in the pictures ---------------- */
{
  /*
   * A creature's own strip, with a line baked in, has flat black on every pixel
   * of its edge. Bare, only the art's own black is there: well under a fifth of
   * an edge over the whole set (a sprite drawn mostly in black has more of its own).
   */
  const dir = path.join(root, 'web/assets/atlas/life');
  let edge = 0, black = 0;
  for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.png'))) {
    const { width: w, height: h, pixels: p } = readPng(fs.readFileSync(path.join(dir, name)));
    const clear = (x, y) => x < 0 || y < 0 || x >= w || y >= h || p[(y * w + x) * 4 + 3] === 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (p[i + 3] < 200 || !(clear(x - 1, y) || clear(x + 1, y) || clear(x, y - 1) || clear(x, y + 1))) continue;
      edge++;
      if (p[i] + p[i + 1] + p[i + 2] < 12) black++;
    }
  }
  assert(edge > 0, 'no creature strips found in web/assets/atlas/life');
  assert(black / edge < 0.2, 'the creatures\' files carry a baked line (' + Math.round(100 * black / edge)
    + '% of their edges are flat black): the page draws it - node tools/recover-life.js --write');
  // The scenery and the combat pictures were cut bare from the client too (tools/recover-bare.js).
  const things = JSON.parse(read('web/assets/atlas/things.json'));
  const combat = JSON.parse(read('web/assets/atlas/combat.json'));
  assert(things.bare === true && combat.bare === true && Array.isArray(combat.carriesLine),
    'things.png and combat/ are not cut bare: node tools/recover-bare.js --write');
  assert(things.pics.filter(p => p && p[9]).length <= 20 && combat.carriesLine.length <= 20,
    'more pictures keep their own line than the client could not account for');
  {
    // Bare, flat black is only the art's own on the edges of what was cut; a line would be nearly all of it.
    const { width: w, height: h, pixels: p } = readPng(fs.readFileSync(path.join(root, 'web/assets/atlas/things.png')));
    const clear = (x, y) => x < 0 || y < 0 || x >= w || y >= h || p[(y * w + x) * 4 + 3] === 0;
    let edge = 0, black = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (p[i + 3] < 200 || !(clear(x - 1, y) || clear(x + 1, y) || clear(x, y - 1) || clear(x, y + 1))) continue;
      edge++;
      if (p[i] + p[i + 1] + p[i + 2] < 12) black++;
    }
    assert(black / edge < 0.35, 'things.png carries a baked line (' + Math.round(100 * black / edge) + '% of its edges are flat black)');
  }
  assert(read('tools/refine-outline.js').includes('const out = bared(readPng(readFile(file)));'),
    'tools/refine-outline.js must leave the creatures bare');
}

console.log('Outline: one rule (two fifteenths of a sprite pixel, one screen pixel at least) in the shared script, the Skin Viewer, the Atlas and the page filters; every place that draws a sprite lays it on; no creature file carries a line.');
