'use strict';
// Training Ground lobby: everything on one screen, no Level setting, a fixed internal level.
const assert = require('assert/strict');
const fs = require('fs'), path = require('path');
const read = file => fs.readFileSync(path.join(__dirname, '..', 'web/training', file), 'utf8').replace(/\r\n/g, '\n');

const html = read('ui.html'), code = read('ui_code.js'), game = read('ui_game.js');
const engine = read('engine.js'), shell = read('shell.css');

// Level is gone from the interface: the three editable totals are SPD, Max HP and DEF.
assert(!/Level/i.test(html), 'no Level label in the menu');
assert.deepEqual([...html.matchAll(/class="stat" data-key="(\w+)"/g)].map(m => m[1]), ['spd', 'hp', 'def']);

// The engine still needs one: it is pinned to the historical default, whatever an old save says,
// so scenarios, fixtures and record keys keep their meaning.
const engineLevel = engine.match(/hard: false, mode: 'solo', rspeed: 0[^}]*/)[0] && engine.match(/lvl: (\d+)/)[1];
assert.equal(engineLevel, '5');
assert.match(code, new RegExp('const FIXED_LEVEL=' + engineLevel + ';'));
assert(/function clampSettings\(\)\{SETTINGS\.lvl=FIXED_LEVEL;/.test(code), 'saved levels are overridden');
assert(!/lvl:\[/.test(code.match(/const LIM=\{[^}]*\}/)[0]), 'no editable range for the level');
assert(/lvl:SETTINGS\.lvl/.test(code), 'the engine still receives the pinned level');
assert(/o\.lvl/.test(game), 'record keys keep their level slot, so saved records stay readable');

// One screen: who, the fight and the King side by side, the way in among them; the rest is one click away in a list of its own.
assert(!/data-step|class="pane"/.test(html), 'no steps to go through');
const at = id => { const i = html.indexOf(id); assert(i > 0, id + ' is on the page'); return i; };
const order = ['id="whoList"', 'id="classList"', 'data-key="spd"', 'data-set="mode"', 'data-set="hard"', 'data-set="chases"', 'id="start"', 'id="scores"', 'id="belt"'].map(at);
assert.deepEqual(order, [...order].sort((a, b) => a - b), 'you, the fight, the King, the belt');
const page = read('page.html');
const opens = [...(html + page).matchAll(/data-drawer="(\w+)"/g)].map(m => m[1]).sort();
assert.deepEqual(opens, ['ability', 'armor', 'boost', 'handicap', 'keys', 'ring']);
assert.deepEqual([...html.matchAll(/data-pop="(\w+)"[^>]*hidden>/g)].map(m => m[1]).sort(), opens, 'each opens its list, closed at first');
assert.match(page, /id="gameMenu"[^>]*hidden/, 'nothing to pause before a run');
assert(!/PROTOTYPE/i.test(html));

// A box is marked by a whole border, never by a strip along one edge.
for (const css of [read('ui.css'), shell]) assert(!/border-left:\s*[2-9]px|inset [2-9]px 0 0/.test(css));
console.log('training layout ok');
