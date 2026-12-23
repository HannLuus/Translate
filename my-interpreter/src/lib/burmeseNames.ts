// Burmese name syllable splitting, honorific helpers, email-to-name guessing,
// company extraction from email domains, and directory deduplication.

import type { DirectoryEntry } from '../types';

/**
 * Common Burmese personal name syllables (lowercase, sorted longest-first at runtime).
 * Keep this list in one place so it is easy to extend.
 */
export const BURMESE_SYLLABLES: readonly string[] = [
  'yadanar', 'sayama', 'sandar', 'nandar', 'waiyan', 'hlaing', 'nyein', 'thida',
  'khaing', 'thant', 'htoon', 'htun', 'kyaw', 'aung', 'htet', 'khin', 'myat',
  'naing', 'phyo', 'thet', 'hnin', 'pyae', 'hein', 'maung', 'myint', 'nyunt',
  'shwe', 'lwin', 'khine', 'htoo', 'thin', 'htay', 'chit', 'latt', 'paing',
  'phoo', 'thaw', 'zayar', 'kaung', 'sithu', 'thura', 'phone', 'khant', 'thuzar',
  'saya', 'zin', 'tun', 'min', 'thu', 'zar', 'win', 'wai', 'yan', 'lin', 'soe',
  'moe', 'mya', 'myo', 'zaw', 'kyi', 'hla', 'sein', 'aye', 'tin', 'than',
  'phyu', 'mon', 'cho', 'swe', 'thi', 'nwe', 'yee', 'may', 'htwe', 'kyin',
  'saw', 'kyu', 'yin', 'san', 'han', 'nay', 'daw', 'ko', 'ma', 'su', 'oo',
  'ei', 'bo', 'ye', 'u',
];

const SORTED_SYLLABLES = [...BURMESE_SYLLABLES].sort((a, b) => b.length - a.length);

export const HONORIFICS = ['U', 'Daw', 'Ko', 'Ma'] as const;
const ALL_HONORIFICS_RE = /^(U|Daw|Ko|Ma|Saya|Sayama)\s+/i;

const FREE_MAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.co.uk',
  'yahoo.com.sg',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'yandex.com',
  'mail.com',
  'gmx.com',
]);

function capWord(w: string): string {
  if (!w) return '';
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

/**
 * Split a concatenated lowercase token (e.g. "kyawzintun" or "zintun") into
 * Burmese syllables when the entire token (or clear prefix/suffix) matches known syllables.
 */
export function splitBurmeseSyllables(token: string): string[] {
  const clean = token.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return [];

  // DP to check if the whole token can be partitioned into known Burmese syllables
  const n = clean.length;
  const dp: (string[] | null)[] = new Array(n + 1).fill(null);
  dp[0] = [];

  for (let i = 0; i < n; i++) {
    if (!dp[i]) continue;
    for (const syl of SORTED_SYLLABLES) {
      if (clean.startsWith(syl, i)) {
        const nextIdx = i + syl.length;
        const candidate = [...dp[i]!, syl];
        if (!dp[nextIdx] || candidate.length < dp[nextIdx]!.length) {
          dp[nextIdx] = candidate;
        }
      }
    }
  }

  if (dp[n]) {
    return dp[n]!.map(capWord);
  }

  // Fallback: greedy prefix match if at least 2 syllables match and remainder is short
  const parts: string[] = [];
  let idx = 0;
  while (idx < n) {
    const match = SORTED_SYLLABLES.find((s) => clean.startsWith(s, idx));
    if (match && match.length >= 2) {
      parts.push(capWord(match));
      idx += match.length;
    } else {
      break;
    }
  }
  if (parts.length >= 2 && idx === n) return parts;
  if (parts.length >= 2 && n - idx >= 2) {
    parts.push(capWord(clean.slice(idx)));
    return parts;
  }

  return [capWord(clean)];
}

export function guessNameFromEmail(email: string): string {
  const local = (email.split('@')[0] ?? '').trim();
  if (!local) return email;
  // Remove trailing digits like kyaw.tun2 -> kyaw.tun
  const stripped = local.replace(/\d+$/g, '');
  const rawTokens = stripped
    .split(/[._+\-]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (rawTokens.length === 0) return capWord(local);

  const words: string[] = [];
  for (const tok of rawTokens) {
    words.push(...splitBurmeseSyllables(tok));
  }
  return words.join(' ').trim() || capWord(local);
}

export function resolveAttendeeName(email: string, displayName?: string): {
  name: string;
  guessedFromEmail: boolean;
} {
  const cleanDisplay = (displayName ?? '').trim();
  const cleanEmail = email.trim().toLowerCase();
  if (cleanDisplay && cleanDisplay.toLowerCase() !== cleanEmail && !cleanDisplay.includes('@')) {
    return { name: cleanDisplay, guessedFromEmail: false };
  }
  return { name: guessNameFromEmail(cleanEmail), guessedFromEmail: true };
}

export function getActiveHonorific(name: string): string | null {
  const m = ALL_HONORIFICS_RE.exec(name.trim());
  return m ? capWord(m[1]) : null;
}

export function applyHonorific(name: string, honorific: string): string {
  const trimmed = name.trim();
  const current = getActiveHonorific(trimmed);
  const base = trimmed.replace(ALL_HONORIFICS_RE, '').trim();
  if (current && current.toLowerCase() === honorific.toLowerCase()) {
    return base;
  }
  return base ? `${honorific} ${base}` : honorific;
}

/**
 * Extract company names from attendee email domains (skipping free-mail providers).
 * Example: "kyaw@yoma.com.mm" -> "Yoma".
 */
export function extractCompaniesFromEmails(emails: string[]): string[] {
  const seen = new Set<string>();
  const companies: string[] = [];

  for (const raw of emails) {
    const email = raw.trim().toLowerCase();
    const at = email.indexOf('@');
    if (at < 0) continue;
    const domain = email.slice(at + 1);
    if (!domain || FREE_MAIL_DOMAINS.has(domain)) continue;

    // Strip common multi-level and single-level TLDs
    const stripped = domain
      .replace(/\.(com|co|org|net|edu|gov)\.[a-z]{2}$/i, '')
      .replace(/\.(com|org|net|io|co|mm|sg|th|my|uk|us|za|ai|app|dev|tech|biz|info)$/i, '');

    const parts = stripped.split('.').filter(Boolean);
    const main = parts[parts.length - 1] ?? '';
    if (!main || main.length < 2) continue;

    const formatted = main
      .split('-')
      .map(capWord)
      .join(' ');
    const key = formatted.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      companies.push(formatted);
    }
  }

  return companies;
}

/**
 * Deduplicate people across imports by email (case-insensitive).
 * Existing user edits (name, notes, burmeseName, active) are preserved.
 */
export function dedupeAndMergeDirectory(
  existing: DirectoryEntry[],
  incoming: DirectoryEntry[],
): DirectoryEntry[] {
  const result = existing.map((e) => ({ ...e }));
  const byEmail = new Map<string, number>();

  result.forEach((entry, idx) => {
    const em = entry.email?.trim().toLowerCase();
    if (em) byEmail.set(em, idx);
  });

  let nextId = result.reduce((m, e) => Math.max(m, e.id), 0) + 1;

  for (const inc of incoming) {
    const em = inc.email?.trim().toLowerCase();
    if (em && byEmail.has(em)) {
      const idx = byEmail.get(em)!;
      const prev = result[idx];
      result[idx] = {
        ...prev,
        name: prev.name.trim() ? prev.name : inc.name,
        notes: prev.notes?.trim() ? prev.notes : inc.notes,
        burmeseName: prev.burmeseName?.trim() ? prev.burmeseName : inc.burmeseName,
        email: prev.email || inc.email,
      };
      continue;
    }

    const nameKey = inc.name.trim().toLowerCase();
    if (nameKey && inc.category === 'person') {
      const nameIdx = result.findIndex(
        (r) => r.category === 'person' && r.name.trim().toLowerCase() === nameKey,
      );
      if (nameIdx >= 0) {
        const prev = result[nameIdx];
        result[nameIdx] = {
          ...prev,
          name: prev.name.trim() ? prev.name : inc.name,
          notes: prev.notes?.trim() ? prev.notes : inc.notes,
          burmeseName: prev.burmeseName?.trim() ? prev.burmeseName : inc.burmeseName,
          email: prev.email || inc.email,
        };
        if (em) byEmail.set(em, nameIdx);
        continue;
      }
    }

    // Also avoid duplicate "Companies in this meeting: ..." place lines
    if (
      inc.category === 'place' &&
      inc.name.startsWith('Companies in this meeting:') &&
      result.some((r) => r.category === 'place' && r.name === inc.name)
    ) {
      continue;
    }

    const entry: DirectoryEntry = {
      ...inc,
      id: nextId++,
    };
    result.push(entry);
    if (em) byEmail.set(em, result.length - 1);
  }

  return result;
}
