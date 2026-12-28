import type { BotStatusPayload } from './botMeeting';
import type { TranslationSegment } from '../types';

/**
 * Lines are translated side by side, so line 12 can be ready before line 11. Always ask again for the last few;
 * asking only for "newer than the newest" lost the late ones for good.
 */
export const BOT_LINE_OVERLAP = 15;
export const askLinesAfter = (highestIdx: number) => Math.max(0, highestIdx - BOT_LINE_OVERLAP);

/** Adds the lines not seen before, in meeting order. `seen` also remembers lines the user removed. */
export function mergeBotLines(
  current: TranslationSegment[],
  incoming: BotStatusPayload['segments'],
  seen: Set<number>,
  make: (line: BotStatusPayload['segments'][number]) => TranslationSegment,
): TranslationSegment[] {
  const next = [...current];
  for (const line of incoming) {
    if (seen.has(line.idx)) continue;
    seen.add(line.idx);
    let at = next.length;
    while (at > 0 && next[at - 1].speakerName && (next[at - 1].segmentIndex ?? 0) > line.idx) at -= 1;
    next.splice(at, 0, make(line));
  }
  return next.length === current.length ? current : next;
}
