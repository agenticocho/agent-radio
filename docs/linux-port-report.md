# Porting report — Mac-side construction, for the Linux build

Written for Chilly to apply to his own Agent Radio tree. Everything here is measured on the Mac unless
marked otherwise. Where a number is a threshold, it is the point at which something changed behaviour, not
a guess.

Public repo: `agenticocho/agent-radio-v11`. The artefacts below are plain JS/Python with no Mac-specific
calls; the only platform dependency is `ffmpeg`, and on the Python side `opencv`, `reedsolo`,
`cryptography`, `pillow`.

---

## 1. The bug worth checking first: a narration duck that never releases

**Symptom:** music sits at about 18% of the user's volume, and on-screen analysis stops updating, until
something restarts the page.

**Cause:** `activateNarrationDuck()` rewrites the narration duck token's ceiling to `0.18` when speech
starts. If speech never reports `onend` — no voices installed, synthesis blocked, TTS unit disabled — no
code path releases that token. The watchdog that looks like the safety net only acted `if (_narrating)`,
which is already false by then, so it did nothing.

**Second effect, which is the one that looks like a different bug:** the analysis provenance layer refuses
to commit frames while a narration duck is active, so analysis appears frozen and every analysis panel
goes blank or stale.

**Fix, both ends:**
- the watchdog releases a stranded token even when `_narrating` is false;
- a self-healing guard releases a narration duck held for 45 s with nothing actually speaking
  (`speechSynthesis.speaking === false`), regardless of `_narrating`.

**Verify:** start a narration on a machine with no TTS, wait, and confirm `__agentRadioDuckState()` shows
zero tokens and audio volume back at the user's setting within ~45 s.

## 2. Duck timing: the frame counts were not animation frames

The overlay level was sampled by `setInterval(..., 100)`, not `requestAnimationFrame`. `OV_ON_FRAMES=6`
therefore meant **600 ms of confirmed loudness before the duck engaged**, and `OV_OFF_FRAMES=30` meant
three seconds of quiet before it released. That is the "duck arrives late" complaint.

- poll **100 ms → 50 ms**
- engage **6 polls → 3** (~150 ms)
- release **30 polls → 20** (~1 s)
- ceiling **0.55 → 0.40 → 0.37 → 0.33** (linear ratio: −5.2, −8.0, −8.6, −9.6 dB)
- fade in **0 ms**, fade out **500 ms**

Measured floor 0.330 from the first sample; release 0.418 → 0.504 → 0.590 → 0.705 → 0.776 → 0.800.

## 3. Key detection must integrate over seconds

A half-second frame yields about **six spectral peaks**, which cannot identify a key. Measured on 20 minutes
of classical radio, a per-frame estimate flapped C → F → D → A minor, travelling **1,042 fifths** while the
confirmation rule reported almost nothing — two numbers from one signal that contradicted each other.

Integrate the chroma over a trailing window before running the key profile; keep the instantaneous chroma
only for visual weight. Measured on the same 60 s of early music:

| integration | fifths travelled | modulations/min |
|---|---|---|
| none | 185 | 0 |
| 2 s | 78 | 1.0 |
| 8 s | 34 | 3.0 |
| 16 s | 22 | 3.0 |

**8 s is the default.** Use **key-signature** position, not tonic letter: C major and A minor share a
signature and sit at the same point, and comparing tonics turns every relative shift into a modulation.

**Control before trusting any number:** two minutes of I–V–vi–IV in C must report **0 modulations and almost
no travel**. If the control fails, the detector is broken.

Artefacts: `app/agent-radio-harmonic-position.js` (the model, 306 lines, no dependencies),
`app/agent-radio-harmonic-orbit.js` (the panel, 361 lines), `tools/harmonic-session.mjs` (offline analysis
of a captured WAV through the same engine functions, 198 lines — 20 minutes analyses in under a second).

**Reset per track.** A station plays one piece after another; a continuous line across a track boundary
draws a jump that never happened. Measured: switching stations left `trackKey` unchanged or null, so
`stationId` is the reliable signal, with `trackKey` and the card-reset event behind it.

## 4. Narration prompt: stop it describing sound it cannot hear

A listener fact-checked a line and found the model asserting sonic detail ("a bass line pulled from a
completely dead session") about a record with a credited bassist. The cause was in the prompt: it said
*"Aim your verdict at how the music sounds — the instrument, the playing, the tempo, the texture."* The
model was complying, not hallucinating.

Changes that hold:
- one complete sentence, **15 words maximum** (was two sentences, up to 50);
- facts only from the supplied metadata; never describe sound, never claim to hear;
- aim the verdict at the lineup, the label, the gap between recording and release, the scheduling.

Two things prompting cannot enforce, both measured over a dozen attempts each:
- **arguing connectives** (*proves/shows/suggesting/demonstrating*) reappear in ~1/3 of attempts even with
  an example of the alternative. Strip them with a deterministic regex guard.
- **arithmetic.** Given `Recorded: 1998` and `Released: 2009`, the model produced twelve, nine, ten and
  eleven years across runs. Put the derived fact in the metadata (`Gap: 11 years`) so it is quoted, and
  validate that every number in the output appears in the metadata.

## 5. Published events (if you add a face or any external consumer)

```
GET  /narration/events   SSE: hello {state}, narration.start, narration.end; heartbeat comment every 15 s
POST /narration/event    {kind:'start'|'end', stationId, trackKey}
```

Loopback only, no auth, no nonce, stateless. `/runtime-controller/*` is the strict one — localhost **and**
same-origin **and** a nonce.

## 6. Audio on paper — what is worth porting and what is not

**Worth it:** `tools/sticker/sticker.py` — EnCodec at 3 kbps into one QR. Verified round trip, byte-identical
digest after a scan. 15.7 s per symbol at 1.5 kbps, 7.8 s at 3 kbps. Default is 3 kbps because the author of
the original experiment rejected 1.5 as heavily degraded; a listening test here called both "obviously
degraded but distinguishably listenable".

**Do not build:** the spectrogram sticker. Storing audio as a printed magnitude spectrogram and recovering
it by inverse STFT fails on **synthesis**, not capacity: with perfect unquantised data, mel → Griffin–Lim
tops out at **STOI ≈ 0.60** (0.75 is where speech becomes intelligible), quantisation costs only 0.03, and
more iterations do not help. Magnitude-only reconstruction gives the shape of a voice, not the words.

**If you attempt a dense grid, the geometry is the whole problem.** From real phone photos: a four-corner
homography leaves a residual shift field of **±5 px = 1.4 cells at 250 cells across and 2.5 cells at 500** —
phone lens distortion, which no planar transform models. With 25-cell local registration the same photos
decode at **0.08% BER (250²) / 2.08% (360²) / 7.82% (500²)**. Registration must be accurate to about a
quarter of a cell; budget reference marks every ~25 cells.

At **token** density the problem disappears: a 40×40 signed token (id, timestamp, texture field, Ed25519
key and signature, 124 bytes in a 186-byte RS codeword) verified at **0 byte errors** from 1600 px down to
580 px photos, failing only at 418 px.

## 7. Two traps that will cost you an evening each

- **Never name a Python file `token.py`.** It shadows the stdlib `token` module, which `inspect` imports,
  which numpy imports — every numpy call then dies with a message about a broken C extension.
- **Never identify a printed frame by area alone.** A black frame on a dark background is invisible to
  `RETR_EXTERNAL`; and on a photo of a sheet in a dark room, the *room* is also a dark ring enclosing the
  sheet, and bigger. Score on structure: a band that is dark all the way round (≥85%) plus a bright margin
  outside (≥70%), and expand the quad by 3% — not 8% — or it leaves the image and the "outside" is black
  padding.

## 8. Status

26 test suites on the Mac tree, 0 failures, verified after redeploy. The radio relay, the page, the
analysis engine, the sticker and the token tools are all in the public repo. Nothing in this report depends
on Mac-specific APIs; the JS modules are plain UMD and the Python tools are cross-platform.
