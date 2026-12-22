export type CertificateAiResult = {
  is_dica_certificate: boolean;
  company_name_en: string;
  company_name_my: string;
  registration_number: string;
  registration_date: string;
  confidence: number;
  reasons: string[];
};

export const ALREADY_USED_MESSAGE =
  'This company has already used its free trial. You can buy hours below, starting at 1 hour.';

export const REJECTED_MESSAGE =
  'We could not verify your company. You can still buy hours.';

export const CERTIFICATE_PROMPT = `You are verifying a Myanmar DICA (Directorate of Investment and Company Administration) Certificate of Incorporation / Company Registration Certificate.
Inspect this image/document carefully and return JSON only:
{
  "is_dica_certificate": <boolean: true only if this is an official Myanmar DICA / MyCO Certificate of Incorporation or Company Registration Certificate>,
  "company_name_en": "<company name in English as printed, or empty string>",
  "company_name_my": "<company name in Burmese Unicode as printed, or empty string>",
  "registration_number": "<company registration number as printed, or empty string>",
  "registration_date": "<registration date as printed, or empty string>",
  "confidence": <number 0.0 to 1.0>,
  "reasons": ["<short reason if anything looks unclear, mismatched, edited, or not a DICA certificate>"]
}`;

/** Convert Burmese digits (၀–၉) to ASCII 0–9. */
export function burmeseToAsciiDigits(input: string): string {
  return input.replace(/[\u1040-\u1049]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x1040 + 0x30),
  );
}

/**
 * Normalise a Myanmar DICA company registration number:
 * - Convert Burmese digits (၀–၉) to 0–9
 * - Remove words "Registration", "Reg", "No" (case-insensitive)
 * - Remove spaces, dashes, dots, slashes, colons, commas, underscores
 * - Lower-case (preserves old-format numbers with letters like "123 of 2010-2011" -> "123of20102011")
 * - Drop leading zeros for pure-digit numbers only if the remaining number is still valid (non-empty)
 */
export function normalizeRegNo(raw: string): string {
  if (!raw) return '';
  let s = burmeseToAsciiDigits(raw).trim();
  s = s.replace(/\b(registration|reg|no)\b/gi, '');
  s = s.replace(/[\s\-./\\:,_#]+/g, '').toLowerCase();
  if (!s) return '';
  if (/^\d+$/.test(s)) {
    const stripped = s.replace(/^0+/, '');
    return stripped.length > 0 ? stripped : s;
  }
  return s;
}

/**
 * Normalise phone number for duplicate-phone blocking.
 * Converts Burmese digits to ASCII, strips non-digits, and maps local Myanmar 09... -> 959...
 */
export function normalizePhone(raw: string): string {
  const digits = burmeseToAsciiDigits(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('09') && digits.length >= 8) {
    return `95${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Normalise company name for matching typed name vs certificate name:
 * case-insensitive, punctuation-insensitive, and treats Co., Ltd / Company Limited variants as equal.
 */
export function normalizeCompanyNameForMatch(name: string): string {
  if (!name) return '';
  let s = name.toLowerCase().trim();
  s = s.replace(/[.,'"&()\-_/\\]+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  // Normalize common corporate suffix variants to a canonical token
  s = s
    .replace(/\bcompany\s+limited\b/g, 'ltd')
    .replace(/\bco\s+limited\b/g, 'ltd')
    .replace(/\bco\s+ltd\b/g, 'ltd')
    .replace(/\bprivate\s+limited\b/g, 'pte ltd')
    .replace(/\bpvt\s+ltd\b/g, 'pte ltd')
    .replace(/\blimited\b/g, 'ltd');
  return s.replace(/\s+/g, ' ').trim();
}

export function companyNamesMatch(typed: string, extracted: string): boolean {
  const a = normalizeCompanyNameForMatch(typed);
  const b = normalizeCompanyNameForMatch(extracted);
  if (!a || !b) return false;
  return a === b;
}

export type CertificateDecision =
  | { decision: 'auto_approve'; reason: string }
  | { decision: 'auto_reject'; reason: string }
  | { decision: 'pending'; reason: string };

export function evaluateCertificateDecision(opts: {
  typedCompanyName: string;
  regNoNorm: string;
  aiResult: Partial<CertificateAiResult> | null;
  aiRegNoNormAlreadyUsed: boolean;
}): CertificateDecision {
  if (opts.aiRegNoNormAlreadyUsed) {
    return {
      decision: 'auto_reject',
      reason: 'Registration number read from certificate is already used.',
    };
  }

  const ai = opts.aiResult;
  if (!ai) {
    return { decision: 'pending', reason: 'AI check unavailable; manual review required.' };
  }

  const reasons: string[] = [];
  if (ai.is_dica_certificate !== true) {
    reasons.push('Not clearly identified as a DICA certificate');
  }
  const conf = typeof ai.confidence === 'number' ? ai.confidence : 0;
  if (conf < 0.8) {
    reasons.push(`Low confidence (${conf.toFixed(2)})`);
  }
  const aiRegNorm = normalizeRegNo(ai.registration_number ?? '');
  if (!aiRegNorm || aiRegNorm !== opts.regNoNorm) {
    reasons.push('Registration number mismatch');
  }
  if (!companyNamesMatch(opts.typedCompanyName, ai.company_name_en ?? '')) {
    reasons.push('Company name mismatch');
  }

  if (reasons.length === 0) {
    return { decision: 'auto_approve', reason: 'Auto-approved by AI certificate check.' };
  }

  return {
    decision: 'pending',
    reason: reasons.join('; '),
  };
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
