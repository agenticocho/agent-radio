# When narrations stop playing

The page can enter Narrate/Stop cycling with no audio. Both causes seen so far are upstream of the page,
and both are invisible from the UI.

## 1. The narrator model returns nothing

`POST http://127.0.0.1:19081/v1/chat/completions` hangs — connection accepted, no bytes, no error. The
service still reports `/health` 200 and still lists its models, so a liveness probe says it is fine.

    curl -sS -m 90 http://127.0.0.1:19081/v1/models            # 200, looks healthy
    curl -sS -m 90 -X POST .../chat/completions -d '{...}'      # hangs

The script never arrives, so the page waits, aborts, and retries. Fix: restart the service and re-test with
the **real model id** from /v1/models — `Spark-X2.5-4B-JANG_8M` — because a wrong id returns 404 and looks
like a different fault. Measured after restart: 1.9 s.

## 2. The TTS engine returns audio that cannot belong to its text

Roughly one request in three came back 16-29 s long for a three-word line. The server refused those with
`synthesis_duration_mismatch` (503), which is correct — foreign audio on air is worse than silence — but a
single attempt meant the station simply had no narration often.

Fix is at the source, not in the guard: the same request is retried up to three times inside the duration
check (`RETRY duration_mismatch` in `neutts.stdout.log`). Measured after: 10/10 short lines returned 200.

## What the page can tell you

The page reports one summary per utterance to `GET /narration/diag` on the relay:

- `{event:"attach_refused", reason:"ctx_suspended"}` — audio was never touched; lip-sync declined rather
  than muting the narration
- `{event:"attach_ok", ctx:"running"}` — the analyser is driving the mouth
- `{frames, rmsMax, mouthMax}` — what the analyser actually measured during the utterance

## 3. The voice engine generates up to its whole context window

`neuTTS._infer_ggml` calls the backbone with `max_tokens=self.max_context`, so generation only stops when the
model emits its end token. When it fails to, a three-word line becomes **29 seconds of audio** and the call
takes 25-100 s; the duration guard then refuses the result, the client retries, and the station appears to
start narrating and stop.

The fix is a per-chunk cap in the announcement server, applied around each `infer` call and restored after:

    tts.max_context = min(base, 96 + 28 * words)

Measured before: 5.4 s, 31.7 s, 38.2 s, one 102.7 s, one 503. After: eight consecutive 200s, worst case
30 s on a cold process, steady state 1.4-6.3 s, and no refusals.

Do **not** fix this by recycling the process on a counter. That was tried: the port is dead for a cold start
(~20 s) every cycle, so the cure is worse than the disease. Recycle only if a synthesis is slow, and only
after the response has been sent.

## 4. Contention from other agents is enough to look like a fault

Two 35B-class engines holding 16.2 GB pinned in Metal plus a 32 GB download on a 32 GB machine produced:
voice latency swings of 1.6 s to 34 s for identical lines, and :19081 accepting connections then returning
zero bytes for 90 s (twice). Both symptoms vanished once the load did. Check `memory_pressure` and
`vm.swapusage` before blaming the code, and check who else is running models on this box.
