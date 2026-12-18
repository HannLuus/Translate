export type MyanmarPayMethodId = 'kbzpay' | 'wavepay' | 'bank';

export type MyanmarPaymentEnvConfig = {
  kbzQr?: string;
  kbzText?: string;
  waveQr?: string;
  waveText?: string;
  bankText?: string;
};

export type ConfiguredMyanmarTab = {
  id: MyanmarPayMethodId;
  qrUrl?: string;
  lines: string[];
};

export type MyanmarGrantStatusRow = {
  id: string;
  status: string;
  proof_path?: string | null;
  proof_submitted_at?: string | null;
  rejected_at?: string | null;
  rejected_reason?: string | null;
  reference_code?: string | null;
  created_at: string;
};

export type MyanmarGrantBanner =
  | { state: 'checking'; sentAt: string }
  | { state: 'rejected'; referenceCode: string | null };

export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const ALLOWED_PROOF_EXTS = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'pdf', 'webp', 'gif']);
const ALLOWED_PROOF_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

function splitLines(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

export function getConfiguredMyanmarTabs(config: MyanmarPaymentEnvConfig): ConfiguredMyanmarTab[] {
  const tabs: ConfiguredMyanmarTab[] = [];
  const kbzQr = config.kbzQr?.trim() || undefined;
  const kbzLines = splitLines(config.kbzText);
  if (kbzQr || kbzLines.length > 0) {
    tabs.push({ id: 'kbzpay', qrUrl: kbzQr, lines: kbzLines });
  }

  const waveQr = config.waveQr?.trim() || undefined;
  const waveLines = splitLines(config.waveText);
  if (waveQr || waveLines.length > 0) {
    tabs.push({ id: 'wavepay', qrUrl: waveQr, lines: waveLines });
  }

  const bankLines = splitLines(config.bankText);
  if (bankLines.length > 0) {
    tabs.push({ id: 'bank', lines: bankLines });
  }

  return tabs;
}

export function validateProofFile(file: {
  name: string;
  size: number;
  type?: string;
}): { ok: true } | { ok: false; reason: 'too_large' | 'unsupported_type' } {
  if (file.size > MAX_PROOF_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = (file.type ?? '').toLowerCase();
  const extOk = ext !== '' && ALLOWED_PROOF_EXTS.has(ext);
  const mimeOk = mime !== '' && (ALLOWED_PROOF_MIMES.has(mime) || mime.startsWith('image/'));
  if (!extOk && !mimeOk) {
    return { ok: false, reason: 'unsupported_type' };
  }
  return { ok: true };
}

export function formatRelativeAgo(iso: string, lang: 'en' | 'my', nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) {
    return lang === 'my' ? 'ယခုလေးတင်' : 'just now';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) {
    return lang === 'my' ? 'ယခုလေးတင်' : 'just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'my' ? `${diffMin} မိနစ်အကြာ` : `${diffMin} m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return lang === 'my' ? `${diffHours} နာရီအကြာ` : `${diffHours} h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return lang === 'my' ? `${diffDays} ရက်အကြာ` : `${diffDays} d ago`;
}

export function deriveMyanmarGrantBanner(
  grant: MyanmarGrantStatusRow | null | undefined,
): MyanmarGrantBanner | null {
  if (!grant) return null;
  if (grant.status === 'pending' && (grant.proof_path || grant.proof_submitted_at)) {
    return { state: 'checking', sentAt: grant.proof_submitted_at ?? grant.created_at };
  }
  if (grant.status === 'rejected') {
    return { state: 'rejected', referenceCode: grant.reference_code ?? null };
  }
  return null;
}
