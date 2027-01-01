'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const scripts = pkg.scripts || {};

const deployCritical = [
  'lint-modules.test.js',
  'quick-search.test.js',
  'site-nav.test.js',
  'training-ground.test.js',
  'training-index.test.js',
  'training-consumables.test.js',
  'training-swaps.test.js',
  'training-layout.test.js',
  'app-data.test.js',
  'app-storage.test.js',
  'source-slice.test.js',
  'atlas-combat.test.js',
  'atlas-pack.test.js',
  'atlas-data.test.js',
  'atlas-geometry.test.js',
  'atlas-spatial.test.js',
  'atlas-fights.test.js',
  'atlas-smoothness.test.js',
  'build-handover.test.js',
  'engine.test.js',
  'enchant-optimization.test.js',
  'enchant-app.test.js',
  'enchant-shots.test.js',
  'shared-figures.test.js',
  'i18n.test.js',
  'index-extras.test.js',
  'fetch-client.test.js',
  'realmeye-link-report.test.js',
  'realmeye-recent.test.js',
  'hub-news.test.js',
  'corpus-record.test.js',
  'fiches-data.test.js',
  'fiches-community.test.js',
  'whats-new-archive.test.js',
  'review-server.test.js',
  'fiches-forge.test.js',
  'fiches-dropped-by.test.js',
  'fetch-status.test.js',
  'home-navigation.test.js',
  'home-snake.test.js',
  'winter-scene.test.js',
  'ui-themes.test.js',
  'index-quality.test.js',
  'index-stat-boosts.test.js',
  'index-search.test.js',
  'index-filter.test.js',
  'index-facets.test.js',
  'index-grouping.test.js',
  'index-families.test.js',
  'index-sheet.test.js',
  'index-sheet-style.test.js',
  'progression.test.js',
  'progression-slider.test.js',
  'realm-events.test.js',
  'projections.test.js',
  'realm-brush-engine.test.js',
  'realm-contract.test.js',
  'router-contract.test.js',
  'module-links.test.js',
  'first-frame.test.js',
  'loading-picture.test.js',
  'strip-comments.test.js',
  'outline.test.js',
  'pet-fame.test.js',
  'roster.test.js',
  'runtime-lifecycle.test.js',
  'skin-viewer-data.test.js',
  'skin-viewer-animation.test.js',
  'sprite-animation.test.js',
  'skins.test.js',
  'sprite-contract.test.js',
  'status-effects.test.js',
  'standalone-zone-assets.test.js',
  'storage-contract.test.js',
  'test-gate.test.js',
  'theory-optimization.test.js',
  'theory-range-regen.test.js',
  'theory-results.test.js',
  'theory-sheet-style.test.js',
  'theory-oracle.test.js',
  'theory.test.js',
  'ui-cache.test.js',
  'visit-counter.test.js',
  'look-vote.test.js',
  'whats-new-sheet.test.js',
  'whats-new.test.js',
  // Pipeline guards (ROT-B-01 to B-15), offline.
  'availability-floor.test.js',
  'client-order.test.js',
  'client-textures.test.js',
  'data-drift.test.js',
  'index-ids.test.js',
  'realmeye-crawl-guard.test.js',
  'realmeye-from-dir.test.js',
  'realmeye-monitor.test.js',
  'realmeye-recent-gaps.test.js',
  'realmeye-sprite-guard.test.js'
];

const buildCritical = [
  'standalone.test.js'
];

const special = {};

const commandHas = (script, file) =>
  String(scripts[script] || '').includes(`node tests/${file}`);

for (const file of deployCritical) {
  assert(
    commandHas('test', file),
    `CI-GATE: ${file} must run in npm test before deployment`
  );
}

for (const file of buildCritical) {
  assert(
    commandHas('build', file),
    `CI-GATE: ${file} must run in npm run build`
  );
}

assert(!commandHas('test', 'standalone.test.js'),
  'CI-GATE: generated artifact checks must not run before the build');
const buildCommands = scripts.build.split(' && ');
assert(buildCommands.indexOf('node tools/build-standalone.js') >= 0
  && buildCommands.indexOf('node tests/standalone.test.js') > buildCommands.indexOf('node tools/build-standalone.js'),
  'CI-GATE: standalone artifact checks must run after build-standalone.js');

for (const [file, script] of Object.entries(special)) {
  assert(
    commandHas(script, file),
    `CI-GATE: ${file} must remain assigned to npm run ${script}`
  );
}

const discovered = fs.readdirSync(path.join(root, 'tests'))
  .filter(name => name.endsWith('.test.js'))
  .sort();

const classified = [
  ...deployCritical,
  ...buildCritical,
  ...Object.keys(special)
].sort();

assert.deepEqual(
  discovered,
  classified,
  'CI-GATE: every *.test.js must be explicitly assigned to a test gate'
);

console.log(`test gate: ${discovered.length} test files explicitly classified`);
