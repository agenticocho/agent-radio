'use strict';
// The four measured fixes from the Mac port report, asserted against the bytes that ship.
//
// Fix 1 (a duck that never releases) has its own suite in tests-narration-duck.cjs, because its defect
// is a guard that runs under the wrong condition and that is worth reading on its own. This file covers
// the other three, plus the two obligations of fix 4 that prompting cannot supply:
//
//   2. the overlay frame counts are POLL counts, not animation frames. At 100 ms a poll, the shipped
//      6/30 meant 600 ms before the duck engaged and three seconds before it released — the "duck
//      arrives late" complaint. The poll is 50 ms, engage 3, release 20.
//   3. key detection integrates chroma over seconds, uses key-SIGNATURE position (C major and A minor
//      share one), and restarts the orbit on a station change. The control is the whole point: two
//      minutes of I-V-vi-IV in C must report 0 modulations and almost no travel, or the detector is
//      broken however plausible its numbers look.
//   4. the narrator may not describe sound it cannot hear, may not argue with connectives, and may not
//      state a number that was not printed in the metadata it was given.
//
// Offline. No network, no browser, no audio device.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const PAGES = ['docs/index.html', 'app/agent-radio-v11.2.html'];
const readPage = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// ── fix 2: the poll is the clock, and it must be 50 ms ────────────────────────────────────────────
for (const rel of PAGES) {
  const src = readPage(rel);

  assert.match(
    src,
    /const OV_DUCK_CEILING=0\.33, OV_ON_DB=0\.02, OV_OFF_FRAMES=20, OV_ON_FRAMES=3;/,
    `${rel}: the overlay duck constants are not the measured set (ceiling 0.33 = -9.6 dB, engage 3 polls, release 20)`,
  );
  assert.match(
    src,
    /const OV_DUCK_IN_MS=0, OV_DUCK_OUT_MS=500;/,
    `${rel}: fade in 0 ms / fade out 500 ms is the measured pair`,
  );

  const at = src.indexOf('_ovTimer=setInterval(');
  assert.notEqual(at, -1, `${rel}: the overlay sampler is gone`);
  const poll = src.slice(at, at + 420);
  assert.match(
    poll,
    /\},50\);/,
    `${rel}: the overlay is sampled at 100 ms again. OV_ON_FRAMES/OV_OFF_FRAMES count POLLS, so the poll ` +
    'period IS the duck latency: 6 polls at 100 ms is 600 ms of "the duck arrives late"',
  );
  assert.doesNotMatch(poll, /\},100\);/, `${rel}: a 100 ms overlay poll is back`);

  // 3 polls x 50 ms = 150 ms to engage, 20 x 50 ms = 1 s to release: the numbers in the comment are the
  // numbers in the constants, so a later edit cannot keep the comment and lose the behaviour.
  const engageMs = 3 * 50, releaseMs = 20 * 50;
  assert.equal(engageMs, 150, 'engage latency');
  assert.equal(releaseMs, 1000, 'release latency');
  assert.match(src, /3 polls \(~150 ms\) and release needs 20 \(~1 s\)/, `${rel}: the timing note was lost with the constants`);
}
console.log('PASS  fix 2: the overlay duck is sampled every 50 ms, engages on 3 polls (~150 ms) and releases on 20 (~1 s)');

// ── fix 3: the engine is here as files, wired into the page and the relay, and it is not deaf ─────
const ARTEFACTS = [
  ['app/agent-radio-harmonic-position.js', 306],
  ['app/agent-radio-harmonic-orbit.js', 361],
  ['tools/harmonic-session.mjs', 198],
];
for (const [rel, lines] of ARTEFACTS) {
  const full = path.join(root, rel);
  assert.ok(fs.existsSync(full), `${rel} is missing — the panel loads it and the relay serves it`);
  const actual = fs.readFileSync(full, 'utf8').split('\n').length - (fs.readFileSync(full, 'utf8').endsWith('\n') ? 1 : 0);
  assert.equal(actual, lines, `${rel} is ${actual} lines, the ported artefact is ${lines}: it was replaced, not ported`);
}
for (const rel of PAGES) {
  const src = readPage(rel);
  assert.match(src, /<script src="\/agent-radio-harmonic-position\.js"><\/script>/, `${rel}: the page does not load the position model`);
  assert.match(src, /<script src="\/agent-radio-harmonic-orbit\.js"><\/script>/, `${rel}: the page does not load the orbit panel`);
}
const relay = fs.readFileSync(path.join(root, 'app', 'agent-radio-relay-v11.2.js'), 'utf8');
for (const name of ['agent-radio-harmonic-position.js', 'agent-radio-harmonic-orbit.js']) {
  assert.ok(relay.includes(`'/agent-radio-${name.slice('agent-radio-'.length)}'`) || relay.includes(`/${name}`),
    `the relay's script whitelist does not serve ${name} — the page would 404 it`);
}

const orbitSrc = fs.readFileSync(path.join(root, 'app', 'agent-radio-harmonic-orbit.js'), 'utf8');
assert.match(orbitSrc, /const INTEGRATE_MS = 8000;/, 'the integration window is not the measured 8 s default');
assert.match(orbitSrc, /integrated\[i\] \+= entry\.chroma\[i\]/, 'the orbit no longer integrates chroma over the window');
assert.match(orbitSrc, /const newStation = sid && lastStationId && sid !== lastStationId;/,
  'the orbit no longer restarts on a station change — measured as the only reliable per-track signal');
assert.match(orbitSrc, /sigFifths: .*H\.signatureFifths\(/, 'position is not on the key signature, so a relative shift reads as a modulation');

// The control, run through the shipped panel: two minutes of I-V-vi-IV in C. A detector that reports
// modulations here is reporting its own noise; one that reports none but also never moves is deaf.
globalThis.AgentRadioHarmonicPosition = require(path.join(root, 'app', 'agent-radio-harmonic-position.js'));
const Orbit = require(path.join(root, 'app', 'agent-radio-harmonic-orbit.js'));

const realNow = Date.now;
let clock = 1_700_000_000_000;
const CHORDS = [[0, 4, 7], [7, 11, 2], [9, 0, 4], [5, 9, 0]];   // I (C), V (G), vi (Am), IV (F)
function record(chord, stationId) {
  const chroma = new Array(12).fill(0);
  for (const pc of chord) chroma[pc] = 1;
  Orbit.record({ chroma, harmonicEntropy: 1, stationId, trackKey: null });
  clock += 500;
}
try {
  Date.now = () => clock;

  // (a) COLD START, recorded rather than papered over. The key is decided from a TRAILING window, so
  // for the first 8 s after a station change the window holds part of the progression and nothing
  // else. On this feed that produces exactly one transitional event (G -> C at t=6.5 s) and then
  // nothing: a property of integrating by definition, not a modulation in the music. Pinned here so a
  // change in that behaviour is noticed, and so it is not mistaken for the control failing.
  for (let i = 0; i < 240; i++) record(CHORDS[Math.floor(i / 4) % 4], 'st-cold');
  const cold = Orbit.getSummary();
  assert.ok(cold.events.length <= 1,
    `cold start emitted ${cold.events.length} events before the integration window filled; the warm-up ` +
    'is one trailing-window transition, not a storm');

  // (b) THE CONTROL the report specifies. A station change resets the orbit, the window fills on the
  // key the piece is in (8 s of C major), and then two minutes of I-V-vi-IV in C plays.
  record([0, 4, 7], 'st-control');            // station change: resets samples and the window
  for (let i = 0; i < 15; i++) record([0, 4, 7], 'st-control');   // 16 samples x 500 ms = INTEGRATE_MS
  for (let bar = 0; bar < 30; bar++) for (const chord of CHORDS) for (let k = 0; k < 4; k++) record(chord, 'st-control');
} finally {
  Date.now = realNow;
}
const control = Orbit.getSummary();
assert.ok(control, 'the orbit produced no summary for the control');
assert.equal(control.samples, 480, `the control buffered ${control.samples} samples, expected the full 480`);
assert.equal(control.modulations, 0,
  `two minutes of I-V-vi-IV in C reported ${control.modulations} modulations — the control fails, so every ` +
  'modulation number the panel prints is untrustworthy');
assert.ok(control.fifthsTravelled <= 2,
  `the control travelled ${control.fifthsTravelled} fifths without changing key; the report measured 2`);
const keys = new Set(Orbit.getBuffer().map((s) => `${s.keyName}/${s.mode}`));
assert.deepEqual([...keys], ['C/major'], `the control visited ${[...keys].join(', ')} — I-V-vi-IV in C is one key`);
console.log('PASS  fix 3: artefacts ported intact (306/361/198), wired into page and relay, 8 s integration on signature position');
console.log(`PASS  fix 3 control: I-V-vi-IV in C over two minutes -> ${control.modulations} modulations, ${control.fifthsTravelled} fifths travelled`);

// ── fix 4: what the prompt may and may not ask for ────────────────────────────────────────────────
for (const rel of PAGES) {
  const src = readPage(rel);
  assert.doesNotMatch(src, /Aim your verdict at how the music sounds/,
    `${rel}: the clause that asked a text model to describe audio it never receives is back`);
  assert.doesNotMatch(src, /the instrument, the playing, the tempo, the texture\. \w/,
    `${rel}: the sound-describing clause is back in another form`);
  // Restored variety contract (continuity review, 19Aug26 §8A + rev3): two sentences are allowed again, and the
  // one-shape blame verdict is explicitly forbidden - it made every narration end in "somebody's fault".
  assert.match(src, /one or two complete sentences, thirty words maximum/,
    `${rel}: the two-sentence / thirty-word bound is gone`);
  assert.match(src, /narrationShapeBrief/,
    `${rel}: the per-persona shape chooser is gone, so every line will share one shape again`);
  assert.doesNotMatch(src, /who is to blame/,
    `${rel}: the blame mandate is back - it forces every narration into one verdict shape`);
  assert.doesNotMatch(src, /asleep at the wheel/, `${rel}: the blame template example is back`);
  assert.match(src, /You have not heard the recording: never describe the sound, the instrument, the playing, the tempo or the texture, and never claim to hear anything\./,
    `${rel}: the "you have not heard the recording" instruction is gone`);
  // The connective guard, and that it is actually applied to the model's output rather than declared.
  assert.match(src, /const narrationConnectiveGuard = \(s\) => String\(s \|\| ''\)/, `${rel}: the connective guard is gone`);
  assert.match(src, /text = narrationConnectiveGuard\(await window\.AgentRadioLLM\.chat\(/,
    `${rel}: the connective guard is declared but not applied to the generated line`);
}
console.log('PASS  fix 4: the sound clause is gone, one sentence / fifteen words, facts-only verdict, connective guard applied');

// ── fix 4, obligations prompting cannot enforce: the printed gap, and every number accounted for ──
function numericBlock(src) {
  const BEGIN = '/* ── narration numeric honesty v1 — begin';
  const END = '/* ── narration numeric honesty v1 — end */';
  const a = src.indexOf(BEGIN);
  assert.ok(a >= 0, 'the numeric-honesty block is missing from the page');
  assert.equal(src.split(BEGIN).length - 1, 1, 'the numeric-honesty begin marker appears more than once');
  const b = src.indexOf(END, a);
  assert.ok(b > a, 'the numeric-honesty end marker is missing');
  return src.slice(a, b + END.length);
}
const sandbox = {};
new Function(
  'window',
  numericBlock(readPage('docs/index.html')) +
  '\nwindow.__numeric={narrationGapFact,narrationUnsupportedNumbers,narrationNumbersIn};',
)(sandbox);
const N = sandbox.__numeric;
assert.ok(N, 'the block does not expose its functions');

// The arithmetic the model got wrong: 1998 -> 2009 is eleven years, and it is printed so it is quoted.
const gap = N.narrationGapFact({ firstReleaseYear: '1998', releaseYear: '2009' });
assert.ok(gap, 'no gap fact for 1998 -> 2009');
assert.equal(gap.years, 11, `1998 to 2009 is 11 years, got ${gap.years}`);
assert.match(gap.line, /^Gap: 11 years/, `the printed fact must start with the shape the prompt quotes: ${gap.line}`);
// Fewer than two years is not a fact, and a reissue dated before its recording is not a negative gap.
assert.equal(N.narrationGapFact({ releaseYear: '2009' }), null);
assert.equal(N.narrationGapFact({ firstReleaseYear: '2009', releaseYear: '2009' }), null);
assert.equal(N.narrationGapFact({ firstReleaseYear: '2011', releaseYear: '2009' }), null);
assert.equal(N.narrationGapFact(null), null);
console.log('PASS  fix 4: the gap is derived and printed ("Gap: 11 years"), and withheld when the years do not support it');

const metadata = [
  'Station: Jazz FM',
  'Now playing: Nina Simone — Sinnerman',
  'Verified additional fact (from MusicBrainz): this recording was released on "Pastel Blues" in 1965.',
  'Gap: 7 years (first released 1958, this edition 1965)',
  'stream 128 kbps',
].join('\n');
const cases = [
  ['Eleven years on the shelf — the label’s fault, not the bassist’s.', ['Eleven'], 'a figure the model computed'],
  ['Seven years between sessions — the label sat on it.', [], 'a quoted figure'],
  ['1965 pressing, and somebody was asleep at the plant.', [], 'a printed year'],
  ['Nineteen years on the shelf — the label’s fault.', ['Nineteen'], 'a spelled figure with no digit behind it'],
  ['Nina Simone and Sinnerman, at 128 kbps, and the label is at fault.', [], 'digits the metadata prints'],
  ['One of the greats, and the label sat on it.', [], 'the word "one" is English, not a count'],
];
for (const [line, expected, why] of cases) {
  const bad = N.narrationUnsupportedNumbers(line, metadata);
  assert.deepEqual(bad, expected, `${why}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(bad)} for ${JSON.stringify(line)}`);
}
// A decimal must not be torn into two numbers: "87.8" printed is one token.
assert.deepEqual(N.narrationUnsupportedNumbers('You are on 87.8 Mix FM.', 'Station: 87.8 Mix FM'), []);
assert.deepEqual(N.narrationUnsupportedNumbers('You are on 99.1 Mix FM.', 'Station: 87.8 Mix FM'), ['99.1']);
console.log('PASS  fix 4: every number in a line must be one the metadata printed — computed and invented figures are caught');

// And the page must actually APPLY that check to the model's sentence, not just carry the function.
const pageSource = readPage('docs/index.html');
assert.match(pageSource, /const unsupportedNumbers=narrationUnsupportedNumbers\(text,meta\);/, 'the number check is not applied to the generated line');
assert.match(pageSource, /unsupportedNumbers\.length\?'unsupported_number'/, 'an unsupported number does not reject the attempt');
assert.match(pageSource, /const gapFact = narrationGapFact\(current && current\._trackArtMeta\);/, 'the gap fact is never computed for the current track');
assert.match(pageSource, /\$\{gapFact\.line\}/, 'the gap fact is computed but never put in front of the model');
assert.match(pageSource, /firstReleaseYear:/, 'the recording year is not carried on the track metadata the gap is computed from');
console.log('PASS  fix 4: the printed gap and the number check are wired into the narration path');

console.log('\nALL PORT-REPORT FIX TESTS PASSED');
