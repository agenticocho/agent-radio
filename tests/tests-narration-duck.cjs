'use strict';
// A narration duck that nobody releases: the page must not be able to strand one.
//
// The defect, measured on the Mac and present here: activateNarrationDuck() lowers a token's ceiling
// to 0.18 when speech starts. If speech never ends — no voices, synthesis blocked, the TTS unit
// disabled — nothing restores it. The listener gets two symptoms: music at ~18% of their volume, and
// an analysis panel that stops updating, because the provenance layer will not commit frames while a
// duck is held. One cause, two bugs.
//
// These assertions are structural because the failure is structural: a guard that only runs when
// `_narrating` is true cannot release a token that outlived the flag. A behavioural test needs a
// browser with a voice engine and 45 seconds of wall clock; this catches the regression that matters
// — someone reinstating the guard, or deleting the sweep — in milliseconds.
//
// Offline. No network, no browser.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'docs', 'index.html'), 'utf8');
const appPage = fs.readFileSync(path.join(root, 'app', 'agent-radio-v11.2.html'), 'utf8');

for (const [name, src] of [['docs/index.html', page], ['app/agent-radio-v11.2.html', appPage]]) {
  // 1. The primitive exists and is reachable for a test.
  assert.match(src, /function releaseStrandedDucks\(/, `${name}: no stranded-duck release`);
  assert.match(src, /window\.__agentRadioReleaseStranded=/, `${name}: the release is not callable from a test`);
  assert.match(src, /window\.__agentRadioDuckState=/, `${name}: the duck state function the report names is missing`);

  // 2. Tokens carry the time they were taken, or "held 45 s" cannot be evaluated.
  assert.match(src, /_duckTokens\.set\(token,\{[^}]*at:Date\.now\(\)/, `${name}: duck tokens carry no timestamp`);

  // 3. THE WATCHDOG RELEASES OUTSIDE THE `_narrating` GUARD. This is the regression: the guard is
  //    what made the watchdog do nothing in the exact case that stranded the token.
  const watchdog = src.slice(src.indexOf('function armNarrationWatchdog'), src.indexOf('function armNarrationWatchdog') + 900);
  assert.match(watchdog, /if\(_narrating\) endNarration\('watchdog_timeout'\);/, `${name}: the watchdog no longer ends a live narration`);
  const afterGuard = watchdog.slice(watchdog.indexOf("if(_narrating) endNarration('watchdog_timeout');"));
  assert.match(
    afterGuard,
    /releaseStrandedDucks\(/,
    `${name}: the watchdog only acts when _narrating is true — a stranded token outlives the flag, so this is the bug`,
  );

  // 4. The 45 s self-healing sweep exists, is keyed on `speechSynthesis.speaking === false`, and
  //    exempts the microphone — holding a duck while recording is what that duck is for.
  assert.match(src, /STRANDED_DUCK_MS=45000/, `${name}: the 45 s ceiling is gone`);
  assert.match(src, /setInterval\(\(\)=>\{ try\{ releaseStrandedDucks\('self_heal_45s'/, `${name}: the self-healing sweep is gone`);
  const release = src.slice(src.indexOf('function releaseStrandedDucks'), src.indexOf('function releaseStrandedDucks') + 900);
  assert.match(release, /speechSynthesis&&window\.speechSynthesis\.speaking/, `${name}: the sweep does not consult speechSynthesis.speaking`);
  assert.match(release, /if\(speaking\) return 0/, `${name}: the sweep would cut a duck while something is actually being said`);
  assert.match(release, /owner==='microphone'\) continue/, `${name}: the sweep would release the microphone duck`);

  // 5. The ceiling the defect set is still the ceiling: 0.18, not something the sweep invented.
  assert.match(src, /d\.ceiling=0\.18/, `${name}: activateNarrationDuck no longer sets the documented ceiling`);
}

console.log('PASS a stranded duck is releasable by the watchdog, by a 45 s sweep, and by hand');
console.log('PASS the sweep consults speechSynthesis.speaking and leaves the microphone duck alone');
