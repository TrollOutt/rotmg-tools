'use strict';
/*
 * The Training Ground's other bosses: Dodge Hell Training (Raphael Parreira,
 * https://github.com/raphaelbp12/dodge-hell-training), built from a local
 * clone and kept in web/assets/dodge-hell/. tools/build-training.js copies it
 * beside the Test of Patience page, as training/bosses/.
 *
 * Built as Realm Tools hosts it (VITE_HOST=realm-tools): its pages are found
 * relative to where it is served, it reads the characters of the site's own
 * storage (web/roster.js), and its header leads back to the site. The game's
 * pictures are the client's, cut by Realm Tools into the clone's
 * app/src/assets/rotmg-sprites (kept out of that repository).
 *
 *   node tools/vendor-dodge-hell.js [path to the clone's app folder]
 *
 * Default clone: ../dodge-hell-training/app beside this repository. What was
 * built (commit, branch, local changes) is written to SOURCE.json.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const app = path.resolve(process.argv[2] || process.env.DODGE_HELL_APP || path.join(root, '..', 'dodge-hell-training', 'app'));
const target = path.join(root, 'web', 'assets', 'dodge-hell');

if (!fs.existsSync(path.join(app, 'package.json'))) {
  console.error('No Dodge Hell clone at ' + app + '. Pass the path of its app folder.');
  process.exit(1);
}
const run = command => execSync(command, { cwd: app, stdio: 'inherit', env: { ...process.env, VITE_HOST: 'realm-tools' } });
const say = command => { try { return execSync(command, { cwd: app, encoding: 'utf8' }).trim(); } catch (_) { return ''; } };

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dodge-hell-'));
run('npx tsc -b');
run(`npx vite build --base=./ --outDir "${out}" --emptyOutDir`);

fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(out, target, { recursive: true });
fs.rmSync(out, { recursive: true, force: true });
const source = {
  project: 'Dodge Hell Training',
  author: 'Raphael Parreira',
  repository: 'https://github.com/raphaelbp12/dodge-hell-training',
  commit: say('git rev-parse HEAD'),
  branch: say('git rev-parse --abbrev-ref HEAD'),
  localChanges: say('git status --porcelain').split('\n').filter(Boolean).length,
  built: new Date().toISOString()
};
fs.writeFileSync(path.join(target, 'SOURCE.json'), JSON.stringify(source, null, 2) + '\n');
console.log('Dodge Hell ' + source.commit.slice(0, 8) + ' (' + source.branch + ', ' + source.localChanges + ' local changes) -> web/assets/dodge-hell/');
