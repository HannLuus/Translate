# Task 20 — My voice is part of the ONE conversation (no "You" vs "Them" split) + proper echo rejection

Written by Claude, 23 Dec 2026, after task 19. Lucas, live test: *"I said I want my voice included. But it only recorded the other person's voice, and showed it as ME.
That is completely wrong. It should just be part of the normal conversation. I do not know why you want to separate it."*
Cause: the laptop speakers play the other person; the microphone picks that up; the mic channel then labels it as the user. Task 19 gave a level-based
echo guard; it is not enough. Do task 19 first (it must be pushed); this task builds on it. Do not touch `supabase/functions`.

## Build
1. **One timeline, no "You" label.** Lines from the microphone and from the meeting audio appear in the same list, same style, ordered by
   time, with NO "You"/"Them" tag, colour split or separate column. (If the code needs the origin internally, keep it in data only.)
   English lines stay English; Burmese lines show their English translation as today. Wording: "My voice" setting stays as the single
   "Include my voice" tick + the "My voice: listening" pill from task 19.
2. **Reject speaker bleed properly (reference-signal check).** The tab-capture stream is the exact digital copy of what plays through the speakers.
   Compute, per utterance, the **envelope correlation** between the mic and the tab audio (20 ms RMS envelopes, lags 0-400 ms, take the best lag):
   - correlation > 0.55 AND the tab audio was active (RMS above its noise floor) for > 50% of the utterance → it is the other person coming out of the
     speakers: **drop it** (never send to the server).
   - If the user talks over the other person (mixed), keep it only when the mic envelope has clear parts where the tab audio is quiet.
   - When the tab audio is quiet, never drop (that is the user speaking).
   Pure function `isSpeakerBleed(micEnvelope, tabEnvelope, ...)` with vitest cases: pure bleed (delayed, attenuated copy + room noise) → drop; user alone → keep; user over
   quiet tab → keep; both at once with gaps → keep.
3. **Second safety net, text level.** Before showing a mic line, compare it with the last ~90 s of lines that came from the meeting audio
   (English translations): if the normalised English text is a near duplicate (word-overlap similarity > 0.7 on ≥ 5 words), drop the mic line.
   Unit-test it. The diagnostics counter from task 19 shows how many were dropped by each rule.
4. i18n only if wording changes; Burmese lines marked `// REVIEW: Thuzar (task 20)`.

## Tests and report
- vitest as above; build must be clean. Playwright (15 s timeouts, `timeout 600`): fake mic file + fake tab stream with the same audio delayed 120 ms →
  zero mic utterances sent; mic-only burst → sent; screenshots show ONE list without labels.
- Report `handoff/reports/20-one-conversation-and-echo.md-REPORT.md` in plain English. Commit, push branch `feature/document-translation`, never main. Stop.
