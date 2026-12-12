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
