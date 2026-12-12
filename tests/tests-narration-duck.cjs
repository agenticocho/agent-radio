'use strict';
// A narration duck that nobody releases: the page must not be able to strand one.
//
// THE FIX WAS ALREADY UPSTREAM. The port card said "narration duck references in page: 14", which was
// true and did not answer the question that mattered — whether any of them RELEASES a token whose
// speech never ended. Upstream cc9a0ad/8b4ee7c had already answered it: the watchdog releases outside
// its `_narrating` guard, and a five-second sweep releases a held narration token while nothing is
// speaking. My first pass at this added a second, duplicate guard and broke the block's syntax with an
// `else if` inserted between the two — the page then failed to parse in BOTH files, caught by
// tests-favorites-order.cjs, which compiles the inline scripts. This test now asserts the shipped
// implementation instead of my discarded one.
//
// One deliberate deviation from the report, recorded here rather than quietly: the report specifies a
// 45 s guard; upstream releases after 15 s (three consecutive five-second checks), with the reason
// written in the code — "fifteen seconds of a ducked, silent voice is a strand, not a slow start".
// Asserted below as 15 s, because that is what ships, and flagged in the commit message so the number
// is not discovered later as a bug.
//
// Offline. No network, no browser.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

for (const rel of ['docs/index.html', 'app/agent-radio-v11.2.html']) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8');

  // 0. The page must PARSE. A guard that ships inside a syntax error is not a guard, and this is the
  //    check that caught the duplicate implementation.
  const blocks = [...src.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 5, `${rel}: expected inline scripts, found ${blocks.length}`);
  blocks.forEach((b, i) => {
    try {
      new vm.Script(b);
    } catch (e) {
      assert.fail(`${rel}: inline script block ${i} does not parse — ${e.message}`);
    }
  });

  // 1. The watchdog releases OUTSIDE the `_narrating` guard. The guard is the defect: a token outlives
  //    the flag, so a watchdog that only acts when the flag is set does nothing in the stranded case.
  const wdStart = src.indexOf('function armNarrationWatchdog');
  assert.notEqual(wdStart, -1, `${rel}: no armNarrationWatchdog`);
  const watchdog = src.slice(wdStart, wdStart + 1400);
  const guardAt = watchdog.indexOf("if(_narrating) endNarration('watchdog_timeout');");
  assert.notEqual(guardAt, -1, `${rel}: the watchdog no longer ends a live narration`);
  const afterGuard = watchdog.slice(guardAt);
  assert.match(
    afterGuard,
    /else if\(_narrationDuckToken!==null\) releaseNarrationDuck\(/,
    `${rel}: the watchdog only acts when _narrating is true — a stranded token outlives the flag, which is the bug`,
  );

  // 2. The five-second sweep exists, is keyed on speechSynthesis.speaking, and releases the narration
  //    token specifically rather than every duck in the map (the microphone duck must survive).
  const sweepAt = src.indexOf('let _narrationStrandedSince=null;');
  assert.notEqual(sweepAt, -1, `${rel}: no stranded-narration sweep`);
  const sweep = src.slice(sweepAt, sweepAt + 1400);
  assert.match(sweep, /setInterval\(\(\)=>\{/, `${rel}: the sweep is not on an interval`);
  assert.match(sweep, /\},5000\)/, `${rel}: the sweep no longer runs every five seconds`);
  assert.match(sweep, /speechSynthesis&&window\.speechSynthesis\.speaking/, `${rel}: the sweep does not consult speechSynthesis.speaking`);
  assert.match(sweep, /if\(speaking\)\{ _narrationStrandedSince=null; return; \}/, `${rel}: the sweep would cut a duck while a voice is speaking`);
  assert.match(sweep, /releaseNarrationDuck\(token,400\)/, `${rel}: the sweep does not release the narration token`);
  assert.match(sweep, />=15000/, `${rel}: the 15 s threshold moved — see the note at the top of this file`);
  assert.doesNotMatch(sweep, /releaseStrandedDucks|_duckTokens\.delete/, `${rel}: the sweep must release the narration token, not every duck`);

  // 3. The state function the report names is present, so a person can watch the tokens.
  assert.match(src, /__agentRadioDuckState/, `${rel}: __agentRadioDuckState is gone`);
}

console.log('PASS both pages parse, and a stranded narration duck is released by the watchdog and by a 5 s sweep');
console.log('PASS the sweep is keyed on speechSynthesis.speaking and releases only the narration token (15 s, not the report\'s 45 s)');
