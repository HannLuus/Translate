/** Same duplicate-line rule the browser uses (textMerge.isDuplicateSegment). */

function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean);
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  a.forEach((w) => {
    if (b.has(w)) intersection++;
  });
  return intersection / new Set([...a, ...b]).size;
}

export function isDuplicateSegment(candidate: string, lastLine: string): boolean {
  const c = candidate.trim();
  const l = lastLine.trim();
  if (!c || !l) return false;
  if (c === l) return true;
  if (c.includes(l) || l.includes(c)) {
    const shorter = c.length <= l.length ? c : l;
    const longer = c.length > l.length ? c : l;
    if (shorter.length / longer.length >= 0.85) return true;
  }
  return jaccard(new Set(tokenize(c)), new Set(tokenize(l))) >= 0.72;
}

/**
 * interpret() also reports `english_detected` in fallbackReason. That is NOT a failure: the person spoke
 * English and the English text is right there. Dropping it made English speakers vanish from the meeting
 * (28 Dec 2026: 45 lines lost). Anything else in fallbackReason is a real failure.
 */
export function readInterpretResult(result: {
  englishText: string;
  burmeseText: string;
  fallbackReason?: string | null;
}): { english: string; burmese: string; failure: string | null } {
  const spokeEnglish = result.fallbackReason === 'english_detected';
  return {
    english: result.englishText.trim().replace(/^\[English\]\s*/, ''),
    burmese: result.burmeseText.trim(),
    failure: spokeEnglish ? null : result.fallbackReason || null,
  };
}

export function shouldDropInterpretResult(english: string, burmese: string, lastEnglish: string): string | null {
  const eng = english.trim();
  const my = burmese.trim();
  if (!eng && !my) return 'empty';
  if (eng && isDuplicateSegment(eng, lastEnglish)) return 'duplicate_text';
  return null;
}
