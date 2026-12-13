'use strict';
// Contract tests for the Emotional card's wording.
//
// Three faults were found in it and all three were silent: a categorical threshold that put 'bright' words
// on the wrong half of the valence axis, a cache key built from rounded valence/arousal (so the phrase
// re-picked up to twenty times a second), and an estimator that normalised harmonic entropy by max(1,h),
// which is 1 for every h >= 1 and capped valence at .74 - leaving the brightest words unreachable no
// matter what was playing. None of them threw, so nothing caught them.

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REL = 'docs/agent-radio-musical-affect.js';
const AFFECT = fs.readFileSync(path.join(__dirname, '..', REL), 'utf8');
const ADAPTER = fs.readFileSync(path.join(__dirname, '..', 'docs/agent-radio-live-native-adapter.js'), 'utf8');

// ── 1. Region thresholds must not contradict the axis they claim to read ─────────────────────────
assert.match(AFFECT, /if\(v>=\.60&&a>=\.62\)return 'bright'/,
  `${REL}: the energetic-and-positive case no longer wins over 'tense', so high-energy joy reads as anger`);
assert.doesNotMatch(AFFECT, /v<\.42\?'dark'/,
  `${REL}: 'bright' can once again start below neutral valence (.42), labelling dark music with bright words`);
assert.doesNotMatch(AFFECT, /a>\.63\|\|t>\.64\?'tense'/,
  `${REL}: 'tense' is selected on arousal alone again, ignoring valence entirely`);
assert.match(AFFECT, /if\(a<\.30\)return 'low'/, `${REL}: the quiet-music guard is gone`);

// ── 2. The phrase must not be re-picked from a rounded measurement ──────────────────────────────
assert.doesNotMatch(AFFECT, /Math\.round\(vm\.valence\*10\)/,
  `${REL}: the cache key is built from rounded valence again, so the phrase can flip every frame`);
assert.match(AFFECT, /key=`\$\{genreTrack\}\|\$\{genreFamily\}\|\$\{r\}\|\$\{vm\.arc\}`/,
  `${REL}: the cache key no longer scopes to track|family|region|arc`);

// ── 3. Variety: the avoidance window must not starve the pool ───────────────────────────────────
assert.match(AFFECT, /genreRecent\.slice\(-3\)/,
  `${REL}: the avoidance window is wider than three again, which leaves only a few of the eight words eligible`);

// ── 4. The estimator must be able to reach the bright end at all ────────────────────────────────
assert.doesNotMatch(ADAPTER, /Math\.max\(1,value\(s\.harmonicEntropy/,
  'docs/agent-radio-live-native-adapter.js: harmonic entropy is normalised by max(1,h) again, which caps valence at .74');
assert.match(ADAPTER, /Math\.log2\(14\)/,
  'docs/agent-radio-live-native-adapter.js: harmonic entropy is no longer normalised to the 14 key classes');

// ── 5. The shipped copy must be the edited copy ─────────────────────────────────────────────────
// app/agent-radio-musical-affect.js is a second copy and the relay serves that one; generator scripts do not
// refresh these modules, so an edit to docs/ alone changes nothing that a listener sees.
for (const f of ['agent-radio-musical-affect.js', 'agent-radio-live-native-adapter.js']) {
  const a = fs.readFileSync(path.join(__dirname, '..', 'docs', f), 'utf8');
  const b = fs.readFileSync(path.join(__dirname, '..', 'app', f), 'utf8');
  assert.equal(b, a, `app/${f} is out of sync with docs/${f} - the relay serves the app copy`);
}

console.log('PASS  Emotional card: honest thresholds, stable phrase per region, reachable bright end, copies in sync');
