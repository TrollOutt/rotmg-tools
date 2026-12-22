'use strict';
/* What the served page leaves out (tools/strip-comments.js): explanation, and never a character of code. */
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const { stripScript, stripStyle } = require('../tools/strip-comments');
const run = code => vm.runInNewContext(code);

const kept = [
  ['a comment beside code', 'const a = 1; // one\na'],
  ['a comment inside a line', 'const a = /* one */ 1;\na'],
  ['text that looks like one', "const a = '/*';\nconst b = '// no';\nconst c = \"*/\";\na + b + c"],
  ['a pattern that looks like one', 'const a = /[/*]+/;\nconst b = "x/*y".replace(/\\/\\*/, "-");\na.source + b'],
  ['a template that looks like one', 'const a = `\n// inside\n/* too */\n${[1].map(n => `\n// deeper ${n}\n`).join()}\n`;\na'],
  ['division', 'const a = 8, b = 2;\nconst c = a / b / 2; const d = (a) / b;\nc + d'],
  ['a licence', '/* Copyright its author, GPL */\n1']
];
for (const [name, code] of kept) {
  assert.equal(stripScript(code), code, name + ' is left exactly as written');
  run(code);
}
const dressed = '/*\n * Why.\n */\nconst a = 3;\n  // and how\nconst t = `\n// kept`;\n  /* one line */\na + t';
assert.equal(stripScript(dressed), 'const a = 3;\nconst t = `\n// kept`;\na + t');
assert.equal(run(stripScript(dressed)), run(dressed));
assert.equal(stripScript('return\n/* a line kept apart */\n1'), 'return\n1', 'the line breaks a statement ends on are still there');

const css = '/* why */\n.a { content: "/* no */"; }  /* beside */\n  /* two\n     lines */\n.b { background: url(x.png); }\n';
assert.equal(stripStyle(css), '.a { content: "/* no */"; }  /* beside */\n.b { background: url(x.png); }\n');

// The site's own sources: they still compile, and what is gone is only whole lines of comment.
const web = path.join(__dirname, '..', 'web');
let files = 0;
for (const name of fs.readdirSync(web).filter(name => name.endsWith('.js'))) {
  const source = fs.readFileSync(path.join(web, name), 'utf8').replace(/\r\n/g, '\n'), lean = stripScript(source);
  new vm.Script(lean, { filename: name });
  assert(lean.length <= source.length && stripScript(lean) === lean, name + ': a second pass finds nothing more');
  let at = 0;
  const lines = source.split('\n');
  for (const line of lean.split('\n')) {
    while (at < lines.length && lines[at] !== line) at++;
    assert(at < lines.length, name + ': every line served is a line written, in order');
    at++;
  }
  files++;
}
console.log(`Comments left out: ${kept.length} traps held, ${files} scripts still compile.`);
