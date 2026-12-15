const MYANMAR_DIGITS: Record<string, string> = {
  '၀': '0',
  '၁': '1',
  '၂': '2',
  '၃': '3',
  '၄': '4',
  '၅': '5',
  '၆': '6',
  '၇': '7',
  '၈': '8',
  '၉': '9',
};

export function normalizeMyanmarDigits(input: string): string {
  return input.replace(/[၀-၉]/g, (ch) => MYANMAR_DIGITS[ch] ?? ch);
}

/**
 * Parse a Kyat amount from a KBZPay / WavePay notification or SMS text
 * (supports English and Burmese digits, commas, .00 decimals, Ks / MMK / ကျပ်).
 */
export function parseMyanmarPaymentAmount(text: string): number | null {
  if (!text || typeof text !== 'string') return null;
  const normalized = normalizeMyanmarDigits(text);

  // 1. Prefer amounts explicitly tagged with currency (Ks, MMK, Kyat, ကျပ်)
  const currencyAfter = normalized.match(
    /(\d{1,3}(?:,\d{3})+|\d{3,9})(?:\.\d{1,2})?\s*(?:mmk|ks|kyat|kyats|ကျပ်)/i,
  );
  if (currencyAfter?.[1]) {
    const val = Number(currencyAfter[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return Math.round(val);
  }

  // 2. Currency before number (e.g. "MMK 50,037" or "ငွေကျပ် 50,037")
  const currencyBefore = normalized.match(
    /(?:mmk|ks|kyat|ကျပ်|ငွေကျပ်)\s*[:\-]?\s*(\d{1,3}(?:,\d{3})+|\d{3,9})(?:\.\d{1,2})?/i,
  );
  if (currencyBefore?.[1]) {
    const val = Number(currencyBefore[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return Math.round(val);
  }

  // 3. Fallback: only if payment keywords are present, pick first plausible Kyat-sized number
  const hasPaymentContext = /(?:received|transfer|credited|paid|လက်ခံ|ရရှိ|ငွေ)/i.test(normalized);
  if (!hasPaymentContext) return null;

  const allNums = normalized.match(/\b\d{1,3}(?:,\d{3})+\b|\b[1-9]\d{3,7}\b/g);
  if (allNums) {
    for (const token of allNums) {
      const clean = token.replace(/,/g, '');
      if (clean.startsWith('09') || clean.length >= 9) continue;
      const val = Number(clean);
      if (Number.isFinite(val) && val >= 1000 && val <= 10_000_000) {
        return Math.round(val);
      }
    }
  }

  return null;
}

/**
 * Pick a unique Kyat amount = baseKyat + tail (1..99) that is not in `usedAmounts`.
 * Falls back to 100..999 if all 99 tails are occupied in the 48h window.
 */
export function pickUniqueKyatAmount(
  baseKyat: number,
  usedAmounts: Iterable<number>,
  randomFn: () => number = Math.random,
): number {
  const used = new Set<number>(Array.from(usedAmounts, (n) => Math.round(Number(n))));
  const candidates: number[] = [];
  for (let tail = 1; tail <= 99; tail++) {
    const amt = baseKyat + tail;
    if (!used.has(amt)) candidates.push(amt);
  }
  if (candidates.length > 0) {
    const idx = Math.floor(randomFn() * candidates.length);
    return candidates[Math.min(idx, candidates.length - 1)];
  }
  for (let tail = 100; tail <= 999; tail++) {
    const amt = baseKyat + tail;
    if (!used.has(amt)) return amt;
  }
  throw new Error('No unique Kyat amount available');
}

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateMyanmarRefCode(randomFn: () => number = Math.random): string {
  let code = 'MM-';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(randomFn() * REF_ALPHABET.length);
    code += REF_ALPHABET[Math.min(idx, REF_ALPHABET.length - 1)];
  }
  return code;
}
