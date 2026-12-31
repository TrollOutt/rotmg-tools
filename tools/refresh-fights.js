'use strict';
/*
 * Which object carries a boss's row and which one Theory fights, settled again
 * in the Index that is there.
 *
 *   node tools/refresh-fights.js && node tools/build-theorycraft.js && node tools/build-quick-search.js
 *
 * For a change in those two rules (tools/index-rows.js, tools/index-fights.js),
 * run by the same functions the next ordinary update calls. The client at hand
 * may be older than the one the Index was built from (see
 * tools/refresh-enchant-shots.js), so every figure is the record's own; the
 * client is asked only what no record holds, whether an object is a <Quest />
 * and which drawing it wears, and only about an object it describes exactly as
 * its record does.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const client = require('./client-objects');
const rows = require('./index-rows');
const { realmCast, portraits, boutOf, asBout, settle } = require('./index-fights');
const { assign, project } = require('./index-model');
const { radiusOf } = require('./build-gear-effects');
const { parse, stringify, withField } = require('./index-json');
const { readPng, writePng } = require('./png');

const workingName = record => record.alias || record.name;
const labelsOf = text => String(text || '').split(',').map(one => one.trim()).filter(Boolean);
/* The object the record was read from, if this client still says the same of it. */
function bodyOf(record, bodies) {
  const body = bodies.get(workingName(record));
  const said = tag => { const v = client.tag(body, tag); return v === undefined ? undefined : Number(v); };
  return body && said('MaxHitPoints') === record.hp && said('Defense') === record.def
    && labelsOf(client.tag(body, 'Labels')).join() === (record.labels || []).join() ? body : null;
}

/*
 * The rows of the names whose choice changed. The folds are the same, said the
 * same way of each declaration: they move to the one that carries the row now.
 */
function carryRows(records) {
  const groups = new Map(), moved = [];
  for (const one of records.values()) {
    if (one.kind !== 'enemy' && one.kind !== 'portal') continue;
    const key = one.kind + '|' + one.name;
    (groups.get(key) || groups.set(key, []).get(key)).push(one);
  }
  for (const here of groups.values()) {
    const had = here.find(one => !one.folded);
    // Only a name folded by itself: with a namesake spelled otherwise, or under another name, the build has more to say.
    if (here.length < 2 || !had || had.folds?.length !== here.length || had.said !== had.name) continue;
    // What the build knows when it chooses: that the name is fought, on the first of them.
    const offered = here.some(one => one.role);
    const now = rows.pick(here.map(one => ({ ...one, folded: undefined, fight: offered && one === here[0] ? 1 : undefined })));
    if (now.id === had.id) continue;
    const told = here.map(one => ({ name: one.name, alias: one.alias }));
    rows.tellApart(told);
    here.forEach((one, i) => {
      const row = one.id === now.id, said = row ? one.name : told[i].said;
      let out = withField(one, 'said', said, one.god ? 'god' : 'about');
      out = withField(out, 'folds', row ? had.folds : undefined, 'said');
      out = withField(out, 'folded', row ? undefined : now.id, out.said ? 'said' : 'god');
      records.set(one.id, out);
    });
    moved.push([had.id, now.id]);
  }
  return moved;
}

function refresh(index, bodies, root) {
  const cast = realmCast(root), portrait = portraits(root);
  const records = new Map(index.records.map(one => [one.id, one]));
  const moved = carryRows(records), left = [];
  const quest = record => {
    if (record.role) return record.quest;
    const body = bodyOf(record, bodies);
    if (!body) { left.push(record.id + ': not the object this client has, so whether it is a quest is not said'); return undefined; }
    return /<Quest\s*\/>/.test(body) || undefined;
  };
  const facts = record => ({ id: workingName(record), name: record.name, hp: record.hp, def: record.def, labels: record.labels || [], quest: record.quest });
  const all = [];
  for (const record of records.values()) {
    if (record.kind !== 'enemy' || record.availability) continue;
    const bout = boutOf(facts(record), cast);
    if (bout) all.push(bout);
  }
  const byWorkingName = new Map([...records.values()].filter(one => one.kind === 'enemy').map(one => [workingName(one), one]));
  // In the order the Index already keeps them where the life is the same.
  const fights = settle(records, all, (record, role) => asBout(facts(record), role));
  const chosen = new Map(fights.map(one => [byWorkingName.get(one.id).id, one]));
  const FIELDS = ['clientId', 'hero', 'quest', 'role', 'benchArt', 'benchStrip', 'benchPic', 'variant'];
  for (const [id, record] of records) {
    if (record.kind !== 'enemy') continue;
    const one = chosen.get(id);
    let out = withField(withField(record, 'fight', undefined), 'fight', record.fight, 'about');
    records.set(id, out);
    if (!one && !record.role) continue;
    const fields = {};
    if (one) {
      assign(fields, 'bosses', { ...one, quest: quest(record), ...(record.role ? { strip: record.benchStrip, art: record.benchArt } : portrait(one)), pic: record.benchPic });
      fields.variant = one.variant;
    }
    let after = ['immune', 'conditions', 'folded', 'folds', 'said', 'god', 'boss', 'about'].find(key => key in record);
    for (const field of FIELDS) {
      out = withField(out, field, fields[field], after);
      if (field in out) after = field;
    }
    records.set(id, out);
  }
  index.records = [...records.values()];
  index.views.theory.bosses = [...chosen.keys()];
  return { moved, left };
}

/* ---------------- their pictures ---------------- */
const cell = (sheet, x, y, w, h) => {
  const pixels = Buffer.alloc(w * h * 4);
  for (let j = 0; j < h; j++) sheet.pixels.copy(pixels, j * w * 4, ((y + j) * sheet.width + x) * 4, ((y + j) * sheet.width + x + w) * 4);
  return { pixels, width: w, height: h };
};
/* A drawing without the empty rows and columns around it, to be compared. */
function drawing(sheet, x, y, w, h) {
  const lit = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (sheet.pixels[((y + j) * sheet.width + x + i) * 4 + 3] > 8) lit.push([i, j]);
  if (!lit.length) return '';
  const xs = lit.map(at => at[0]), ys = lit.map(at => at[1]);
  const left = Math.min(...xs), top = Math.min(...ys), wide = Math.max(...xs) - left + 1;
  const cut = cell(sheet, x + left, y + top, wide, Math.max(...ys) - top + 1);
  return wide + ':' + cut.pixels.toString('base64');
}

/*
 * A strip for each boss Theory did not have. The Index's own sheet was drawn
 * from the client the Index was built from, and says which strip is right. One
 * rectangle there is one drawing in that client (tools/index-sprites.js), so an
 * object with the rectangle of one that has a strip shares it. Otherwise
 * theory-sprites.js cuts it from the client at hand, if that still draws the
 * creature the same; or it is the Index's still, until the next update.
 */
function pictures(index, bodies, had, indexSheet, theorySheet) {
  const pics = index.theorySheet.pics, how = { shared: [], cut: [], still: [] };
  const members = new Set(index.views.theory.bosses);
  const strips = new Map(index.records.filter(one => one.art && pics['t:' + workingName(one)]).map(one => [one.art.join(), pics['t:' + workingName(one)]]));
  const lacking = index.records.filter(one => members.has(one.id) && !had.has(one.id) && one.art && !one.benchPic);
  const known = lacking.map(one => [workingName(one), bodyOf(one, bodies)]).filter(([, body]) => body);

  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'rotmg-fights-'));
  const cut = { bosses: known.map(([id]) => ({ id, name: id })), items: [], classes: [], enchants: [] };
  require('./theory-sprites')({ root: at, facts: cut,
    documents: new Map([['Objects.000.xml', known.map(([id, body]) => '<Object id="' + id + '">' + body + '</Object>').join('\n')], ['Enchantments.xml', '']]),
    readAsset: name => { const file = path.join(client.CLIENT, name); return fs.existsSync(file) ? fs.readFileSync(file) : null; } });
  const own = readPng(fs.readFileSync(path.join(at, 'web/assets/theory/sheet.png')));
  fs.rmSync(at, { recursive: true });

  // The first room left at the end of a row, so that no strip already there moves.
  const taken = Object.values(pics).map(p => ({ x: p.x, y: p.y, w: p.w * p.frames, h: p.h }));
  const room = (w, h) => {
    for (const y of [...new Set(taken.map(one => one.y))].sort((a, b) => a - b)) {
      const row = taken.filter(one => one.y < y + h && one.y + one.h > y);
      const x = Math.max(...row.map(one => one.x + one.w));
      if (x + w <= theorySheet.width && y + h <= theorySheet.height) return { x, y };
    }
    throw new Error('no room on the Theory sheet');
  };
  const put = (sheet, x, y, w, h) => {
    const to = room(w, h);
    for (let j = 0; j < h; j++) sheet.pixels.copy(theorySheet.pixels, ((to.y + j) * theorySheet.width + to.x) * 4, ((y + j) * sheet.width + x) * 4, ((y + j) * sheet.width + x + w) * 4);
    taken.push({ ...to, w, h });
    return to;
  };

  for (const one of lacking) {
    const id = workingName(one), key = 't:' + id, looks = drawing(indexSheet, ...one.art);
    const body = bodyOf(one, bodies), shared = strips.get(one.art.join()), mine = cut.sheet.pics[key];
    const size = body ? Math.max(10, Math.min(400, Number(client.tag(body, 'Size') || 100))) : (shared || {}).size || 100;
    const drawn = mine && [...Array(mine.frames).keys()].some(n => drawing(own, mine.x + n * mine.w, mine.y, mine.w, mine.h) === looks);
    if (shared) { pics[key] = { ...shared, size }; how.shared.push(id); }
    else if (drawn) { pics[key] = { ...mine, ...put(own, mine.x, mine.y, mine.w * mine.frames, mine.h) }; how.cut.push(id); }
    else {
      const [x, y, w, h] = one.art;
      pics[key] = { ...put(indexSheet, x, y, w, h), w, h, frames: 1, size, visibleFrames: [{ x: 0, y: 0, w, h }] };
      how.still.push(id);
    }
    index.records[index.records.indexOf(one)] = withField(one, 'benchPic', key, 'art');
  }
  const used = new Set(index.records.filter(one => members.has(one.id)).map(one => one.benchPic));
  for (const key of Object.keys(pics)) if (key.startsWith('t:') && !used.has(key)) delete pics[key];
  return how;
}

/* How big each of them is (gear-effects.json): as it was for an object Theory had, else as the client at hand says it. */
function sizes(before, targets, index, bodies) {
  const had = new Map(before.map(one => [one.id, targets[one.name]]));
  const records = new Map(index.records.filter(one => one.role).map(one => [workingName(one), one]));
  const now = {};
  for (const one of project(index).bosses) {
    const body = had.get(one.id) === undefined && bodyOf(records.get(one.id), bodies);
    const size = body ? radiusOf(body) : had.get(one.id);
    if (size !== undefined) now[one.name] = size;
  }
  return now;
}

if (require.main === module) {
  const root = path.join(__dirname, '..'), at = file => path.join(root, file);
  const files = ['data/Index/index.json', 'web/assets/index/index.json'].map(at);
  const bodies = client.load().byId, text = fs.readFileSync(files[0], 'utf8');
  if (fs.readFileSync(files[1], 'utf8') !== text) throw new Error('the two copies of the Index differ');
  const index = parse(text), sheet = readPng(fs.readFileSync(at('web/assets/theory/sheet.png')));
  const had = new Set(index.views.theory.bosses), before = project(index).bosses;
  const done = refresh(index, bodies, root);
  const how = pictures(index, bodies, had, readPng(fs.readFileSync(at('web/assets/index/sheet.png'))), sheet);
  for (const file of files) fs.writeFileSync(file, stringify(index));
  if (how.cut.length + how.still.length) fs.writeFileSync(at('web/assets/theory/sheet.png'), writePng(sheet.width, sheet.height, sheet.pixels));
  const gear = JSON.parse(fs.readFileSync(at('web/assets/index/gear-effects.json'), 'utf8'));
  gear.targets = sizes(before, gear.targets, index, bodies);
  fs.writeFileSync(at('web/assets/index/gear-effects.json'), JSON.stringify(gear) + '\n');
  const search = JSON.parse(fs.readFileSync(at('data/Index/search.json'), 'utf8'));
  search.records = index.records.map(one => [one.id, one.said || one.name, one.kind, one.alias || '', one.hidden ? 1 : 0]);
  fs.writeFileSync(at('data/Index/search.json'), JSON.stringify(search) + '\n');
  for (const [from, to] of done.moved) console.log('  the row goes from ' + from + ' to ' + to);
  for (const [kind, ids] of Object.entries(how)) console.log('  pictures ' + kind + ': ' + (ids.join(', ') || 'none'));
  for (const one of done.left) console.log('  ' + one);
}

module.exports = { refresh, pictures, sizes };
