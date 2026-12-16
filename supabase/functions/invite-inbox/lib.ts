import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { parseIcs } from '../_shared/calendar/ics.ts';
import { filterMeetingPeople, stripInviteBoilerplate } from '../_shared/calendar/invite.ts';
import type { Person } from '../_shared/calendar/providers.ts';
import type { AuthUser } from '../_shared/supabaseAuth.ts';

export const DEFAULT_INBOX_ADDRESS = 'meetings@vetrojunction.com';
export const RESEND_USER_AGENT = 'MyanmarMeetingAssistant/1.0';
export const MAX_SVIX_DRIFT_SECONDS = 300;
export const INBOX_RETENTION_DAYS = 60;

export type InboxMeetingStatus = 'new' | 'used' | 'cancelled';

export type InboxPerson = {
  name: string;
  email: string;
  guessed: boolean;
};

export type ParsedInvite = {
  icalUid: string | null;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  allDay: boolean;
  organizer: Person | null;
  people: InboxPerson[];
  agenda: string;
  joinUrl: string | null;
  cancelled: boolean;
};

export type StoredInboxMeeting = {
  id: string;
  user_id: string;
  email_id: string;
  ical_uid: string | null;
  received_at: string;
  title: string;
  starts_at: string | null;
  ends_at: string | null;
  all_day: boolean;
  organizer: Person | null;
  people: InboxPerson[];
  agenda: string;
  join_url: string | null;
  status: InboxMeetingStatus;
  from_email: string;
  updated_at?: string;
};

export type StoredInboxAddress = {
  id: string;
  user_id: string;
  email: string;
  verified_at: string;
  created_at: string;
};

export type StoredPendingInvite = {
  id: string;
  email_id: string;
  user_id: string | null;
  from_email: string;
  parsed: ParsedInvite | null;
  token_hash: string;
  expires_at: string;
};

export type ResendReceivedEmail = {
  id?: string;
  from?: string;
  to?: string[];
  subject?: string;
  raw?: { download_url?: string };
};

export type InviteInboxDeps = {
  requireUser: (req: Request) => Promise<{ user: AuthUser } | { response: Response }>;
  inboxAddress?: string;
  webhookSecret?: string;
  resendInboundKey?: string;
  appPublicUrl?: string;
  now?: () => number;
  fetchReceivedEmail: (emailId: string) => Promise<ResendReceivedEmail>;
  fetchRawMime: (downloadUrl: string) => Promise<Uint8Array>;
  sendReplyEmail: (opts: {
    to: string;
    subject: string;
    text: string;
    from: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  findUserIdByEmail: (email: string) => Promise<string | null>;
  isEmailAlreadyProcessed: (emailId: string) => Promise<boolean>;
  upsertInboxMeeting: (row: {
    user_id: string;
    email_id: string;
    ical_uid: string | null;
    title: string;
    starts_at: string | null;
    ends_at: string | null;
    all_day: boolean;
    organizer: Person | null;
    people: InboxPerson[];
    agenda: string;
    join_url: string | null;
    status: InboxMeetingStatus;
    from_email: string;
  }) => Promise<{ status: InboxMeetingStatus }>;
  cancelInboxMeetingByUid: (userId: string, icalUid: string) => Promise<boolean>;
  storePendingInvite: (row: {
    email_id: string;
    user_id: string | null;
    from_email: string;
    parsed: ParsedInvite | null;
    token_hash: string;
    expires_at: string;
  }) => Promise<void>;
  shouldThrottleReply: (fromEmail: string, nowMs: number) => Promise<boolean>;
  recordReplySent: (fromEmail: string, nowMs: number) => Promise<void>;
  listUserMeetings: (userId: string) => Promise<StoredInboxMeeting[]>;
  markUserMeeting: (userId: string, id: string, status: InboxMeetingStatus) => Promise<boolean>;
  deleteUserMeeting: (userId: string, id: string) => Promise<boolean>;
  listUserAddresses: (userId: string) => Promise<StoredInboxAddress[]>;
  removeUserAddress: (userId: string, id: string) => Promise<boolean>;
  consumePendingByTokenHash: (
    tokenHash: string,
    userId: string,
    nowIso: string,
  ) => Promise<{
    ok: boolean;
    error?: string;
    status?: number;
    email?: string;
    movedCount?: number;
  }>;
  cleanupOldInvites?: () => Promise<void>;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function getEnv(key: string, fallback = ''): string {
  try {
    return (
      (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env?.get(
        key,
      ) || fallback
    );
  } catch {
    return fallback;
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateLinkToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function verifySvixSignature(
  rawBody: string,
  headers: Headers,
  secret: string,
  nowMs = Date.now(),
): Promise<{ ok: boolean; reason: string }> {
  const svixId = headers.get('svix-id')?.trim() || '';
  const svixTs = headers.get('svix-timestamp')?.trim() || '';
  const svixSig = headers.get('svix-signature')?.trim() || '';
  if (!svixId || !svixTs || !svixSig) {
    return { ok: false, reason: 'missing svix headers' };
  }
  if (!secret) {
    return { ok: false, reason: 'missing webhook secret' };
  }
  const tsNum = Number(svixTs);
  if (!Number.isFinite(tsNum)) {
    return { ok: false, reason: 'bad timestamp' };
  }
  const drift = Math.abs(nowMs / 1000 - tsNum);
  if (drift > MAX_SVIX_DRIFT_SECONDS) {
    return { ok: false, reason: `timestamp drift ${Math.round(drift)}s` };
  }

  const rawSecret = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(rawSecret);
  } catch {
    return { ok: false, reason: 'signing secret is not base64' };
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signed = `${svixId}.${svixTs}.${rawBody}`;
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(signed));
  const expected = bytesToBase64(new Uint8Array(sigBuf));

  for (const part of svixSig.split(/\s+/)) {
    const comma = part.indexOf(',');
    if (comma > 0) {
      const version = part.slice(0, comma);
      const value = part.slice(comma + 1);
      if (version === 'v1' && timingSafeEqual(expected, value)) {
        return { ok: true, reason: 'ok' };
      }
    }
  }
  return { ok: false, reason: 'no matching v1 signature' };
}

export function extractBareEmail(raw: string): string {
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(raw);
  if (m) return m[1].trim().toLowerCase();
  const m2 = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(raw);
  return m2 ? m2[0].trim().toLowerCase() : '';
}

export function isAddressedToInbox(recipients: string[], inboxAddress: string): boolean {
  const target = inboxAddress.trim().toLowerCase();
  return recipients.some((r) => extractBareEmail(String(r)) === target);
}

export function isAutoReplyOrLoop(
  headers: Record<string, string[]>,
  fromEmail: string,
  subject: string,
  inboxAddress: string,
): string | null {
  const fromLower = fromEmail.trim().toLowerCase();
  const inboxLower = inboxAddress.trim().toLowerCase();
  if (!fromLower || fromLower === inboxLower) return 'own_address';
  if (/^(mailer-daemon|postmaster)@/i.test(fromLower)) return 'mailer_daemon';

  const autoSubmitted = (headers['auto-submitted'] ?? []).join(' ').trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return 'auto_submitted';

  const xAutoreply = (headers['x-autoreply'] ?? []).join(' ').trim();
  if (xAutoreply) return 'x_autoreply';

  const precedence = (headers['precedence'] ?? []).join(' ').trim().toLowerCase();
  if (precedence === 'auto_reply' || precedence === 'junk') return 'precedence_auto';

  if (/^(automatic reply|auto-?reply|out of office|oof)\s*:/i.test(subject.trim())) {
    return 'oof_subject';
  }
  return null;
}

export function failsSpoofGuard(headers: Record<string, string[]>): boolean {
  const authResults = (headers['authentication-results'] ?? []).join(' \n ').toLowerCase();
  if (!authResults) return false;
  if (/\bdmarc\s*=\s*fail\b/.test(authResults)) return true;
  const spfFail = /\bspf\s*=\s*fail\b/.test(authResults);
  const dkimFail = /\bdkim\s*=\s*fail\b/.test(authResults);
  return spfFail && dkimFail;
}

// --- Lightweight RFC 2822 / MIME parser ---

function decodeRfc2047Word(encoded: string): string {
  return encoded.replace(/=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi, (_, charset, enc, data) => {
    try {
      let bytes: Uint8Array;
      if (enc.toUpperCase() === 'B') {
        bytes = base64ToBytes(data);
      } else {
        const qp = data.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_m: string, hex: string) =>
          String.fromCharCode(parseInt(hex, 16)),
        );
        bytes = new Uint8Array(qp.length);
        for (let i = 0; i < qp.length; i++) bytes[i] = qp.charCodeAt(i);
      }
      return new TextDecoder(charset.trim(), { fatal: false }).decode(bytes);
    } catch {
      return data;
    }
  });
}

function splitHeadersAndBody(rawText: string): {
  headers: Record<string, string[]>;
  body: string;
} {
  const norm = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const sep = norm.indexOf('\n\n');
  const headerBlock = sep >= 0 ? norm.slice(0, sep) : norm;
  const body = sep >= 0 ? norm.slice(sep + 2) : '';

  const unfolded: string[] = [];
  for (const line of headerBlock.split('\n')) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += ' ' + line.trim();
    } else if (line.trim()) {
      unfolded.push(line);
    }
  }

  const headers: Record<string, string[]> = {};
  for (const line of unfolded) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const name = line.slice(0, idx).trim().toLowerCase();
    const val = decodeRfc2047Word(line.slice(idx + 1).trim());
    if (!headers[name]) headers[name] = [];
    headers[name].push(val);
  }
  return { headers, body };
}

function parseContentType(raw: string | undefined): {
  mimeType: string;
  boundary?: string;
  charset?: string;
  name?: string;
} {
  const val = raw || 'text/plain';
  const parts = val.split(';').map((s) => s.trim());
  const mimeType = parts[0].toLowerCase();
  let boundary: string | undefined;
  let charset: string | undefined;
  let name: string | undefined;

  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf('=');
    if (eq <= 0) continue;
    const k = parts[i].slice(0, eq).trim().toLowerCase();
    let v = parts[i].slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) v = v.slice(1, -1);
    if (k === 'boundary') boundary = v;
    else if (k === 'charset') charset = v;
    else if (k === 'name') name = v;
  }
  return { mimeType, boundary, charset, name };
}

function parseFilename(headers: Record<string, string[]>, ctName?: string): string {
  const cd = (headers['content-disposition'] ?? []).join('; ');
  const m = /filename\*?=(?:UTF-8''|"?)([^";\n]+)"?/i.exec(cd);
  if (m) return decodeURIComponent(m[1].trim());
  return ctName || '';
}

function decodeBody(body: string, cte: string, charset = 'utf-8'): string {
  const encoding = cte.trim().toLowerCase();
  let bytes: Uint8Array;
  if (encoding === 'base64') {
    try {
      bytes = base64ToBytes(body);
    } catch {
      return body;
    }
  } else if (encoding === 'quoted-printable') {
    const joined = body.replace(/=\n/g, '');
    const arr: number[] = [];
    for (let i = 0; i < joined.length; i++) {
      if (joined[i] === '=' && /^[0-9A-F]{2}/i.test(joined.slice(i + 1, i + 3))) {
        arr.push(parseInt(joined.slice(i + 1, i + 3), 16));
        i += 2;
      } else {
        arr.push(joined.charCodeAt(i) & 0xff);
      }
    }
    bytes = new Uint8Array(arr);
  } else {
    return body;
  }

  try {
    return new TextDecoder(charset, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

type MimeLeaf = {
  mimeType: string;
  filename: string;
  text: string;
};

function collectMimeLeaves(rawText: string, depth = 0): {
  topHeaders: Record<string, string[]>;
  leaves: MimeLeaf[];
} {
  const { headers, body } = splitHeadersAndBody(rawText);
  if (depth > 8) return { topHeaders: headers, leaves: [] };

  const ct = parseContentType(headers['content-type']?.[0]);
  const cte = headers['content-transfer-encoding']?.[0] || '7bit';

  if (ct.mimeType.startsWith('multipart/') && ct.boundary) {
    const marker = `--${ct.boundary}`;
    const chunks = body.split(marker);
    const leaves: MimeLeaf[] = [];
    for (let i = 1; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (chunk.startsWith('--')) break;
      const trimmed = chunk.replace(/^\n/, '').replace(/\n$/, '');
      if (!trimmed) continue;
      const sub = collectMimeLeaves(trimmed, depth + 1);
      leaves.push(...sub.leaves);
    }
    return { topHeaders: headers, leaves };
  }

  if (ct.mimeType === 'message/rfc822') {
    const decoded = cte === 'base64' || cte === 'quoted-printable' ? decodeBody(body, cte, ct.charset) : body;
    const sub = collectMimeLeaves(decoded, depth + 1);
    return { topHeaders: headers, leaves: sub.leaves };
  }

  const text = decodeBody(body, cte, ct.charset || 'utf-8');
  const filename = parseFilename(headers, ct.name);
  return {
    topHeaders: headers,
    leaves: [{ mimeType: ct.mimeType, filename, text }],
  };
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseAddressList(raw: string): Person[] {
  const results: Person[] = [];
  // Split on commas outside quotes
  const parts: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') inQuote = !inQuote;
    else if ((ch === ',' || ch === ';') && !inQuote) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());

  for (const part of parts) {
    const angle = /^(.*)<([^<>\s]+@[^<>\s]+)>$/.exec(part);
    if (angle) {
      const name = angle[1].trim().replace(/^["']|["']$/g, '').trim();
      const email = angle[2].trim().toLowerCase();
      results.push({ name, email });
    } else {
      const email = extractBareEmail(part);
      if (email) results.push({ name: '', email });
    }
  }
  return results;
}

function cleanSubject(raw: string): string {
  let s = raw.trim();
  while (/^(re|fwd?|fw|အကြောင်းပြန်|ထပ်ဆင့်)\s*:\s*/i.test(s)) {
    s = s.replace(/^(re|fwd?|fw|အကြောင်းပြန်|ထပ်ဆင့်)\s*:\s*/i, '').trim();
  }
  return s || '(no title)';
}

function extractIcsCancelMeta(icsText: string): {
  cancelled: boolean;
  uid: string | null;
  title: string;
} {
  const norm = icsText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
  const methodCancel = /^METHOD:CANCEL\b/im.test(norm);
  const statusCancelled = /^STATUS:CANCELLED\b/im.test(norm);
  const uidMatch = /^UID[^:]*:(.*)$/im.exec(norm);
  const sumMatch = /^SUMMARY[^:]*:(.*)$/im.exec(norm);
  return {
    cancelled: methodCancel || statusCancelled,
    uid: uidMatch ? uidMatch[1].trim() : null,
    title: sumMatch ? sumMatch[1].trim() : '(cancelled meeting)',
  };
}

function parseForwardedHeaderBlock(
  bodyText: string,
  topSubject: string,
  topFrom: string,
  inboxAddress: string,
): ParsedInvite {
  const norm = bodyText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = norm.split('\n');

  // Find forwarded divider if present, otherwise inspect from top
  let startIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (
      /^-{3,}\s*Forwarded message\s*-{3,}$/i.test(t) ||
      /^-{3,}\s*Original Message\s*-{3,}$/i.test(t) ||
      /^_{10,}$/.test(t) ||
      /^-{3,}\s*မူရင်းစာ\s*-{3,}$/.test(t)
    ) {
      startIdx = i + 1;
      break;
    }
  }

  const labelRe =
    /^(From|Sent|Date|When|To|Cc|Subject|Organizer|မှ|ပို့သည်|ရက်စွဲ|အချိန်|သို့|မိတ္တူ|အကြောင်းအရာ)\s*:\s*(.*)$/i;

  const extracted: {
    from?: string;
    to: string[];
    cc: string[];
    subject?: string;
    when?: string;
  } = { to: [], cc: [] };

  let bodyStartIdx = startIdx;
  let foundHeaderCount = 0;

  for (let i = startIdx; i < Math.min(lines.length, startIdx + 30); i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      if (foundHeaderCount >= 2) {
        bodyStartIdx = i + 1;
        break;
      }
      continue;
    }
    const m = labelRe.exec(trimmed);
    if (m) {
      foundHeaderCount++;
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      if (key === 'from' || key === 'organizer' || key === 'မှ') extracted.from = val;
      else if (key === 'to' || key === 'သို့') extracted.to.push(val);
      else if (key === 'cc' || key === 'မိတ္တူ') extracted.cc.push(val);
      else if (key === 'subject' || key === 'အကြောင်းအရာ') extracted.subject = val;
      else if (key === 'when' || key === 'date' || key === 'sent' || key === 'ပို့သည်' || key === 'ရက်စွဲ' || key === 'အချိန်') {
        if (!extracted.when) extracted.when = val;
      }
      bodyStartIdx = i + 1;
    } else if (foundHeaderCount >= 2) {
      bodyStartIdx = i;
      break;
    }
  }

  const orgList = extracted.from ? parseAddressList(extracted.from) : parseAddressList(topFrom);
  const organizer = orgList[0] ?? null;
  const attendees: Person[] = [
    ...extracted.to.flatMap((v) => parseAddressList(v)),
    ...extracted.cc.flatMap((v) => parseAddressList(v)),
  ];

  // Filter rooms, bots, and inboxAddress
  const filtered = filterMeetingPeople(organizer, attendees, [inboxAddress]);
  const people: InboxPerson[] = filtered.map((p) => ({
    name: p.name,
    email: p.email,
    guessed: !p.name.trim(),
  }));

  const remainingBody = (foundHeaderCount >= 2 ? lines.slice(bodyStartIdx) : lines).join('\n');
  const { agenda, joinUrl } = stripInviteBoilerplate(remainingBody, undefined, 1000);

  let startsAt: string | null = null;
  if (extracted.when) {
    const parsedMs = Date.parse(extracted.when);
    if (Number.isFinite(parsedMs)) startsAt = new Date(parsedMs).toISOString();
  }

  return {
    icalUid: null,
    title: cleanSubject(extracted.subject || topSubject),
    startsAt,
    endsAt: null,
    allDay: false,
    organizer,
    people,
    agenda,
    joinUrl: joinUrl ?? null,
    cancelled: false,
  };
}

export function parseRawInviteMime(
  rawBytes: Uint8Array,
  fallbackSubject = '',
  fallbackFrom = '',
  inboxAddress = DEFAULT_INBOX_ADDRESS,
): {
  headers: Record<string, string[]>;
  fromEmail: string;
  subject: string;
  autoReplyReason: string | null;
  spoofFailed: boolean;
  invite: ParsedInvite;
} {
  const rawText = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
  const { topHeaders, leaves } = collectMimeLeaves(rawText);

  const fromHeader = topHeaders['from']?.[0] || fallbackFrom;
  const fromEmail = extractBareEmail(fromHeader);
  const subject = topHeaders['subject']?.[0] || fallbackSubject;

  const autoReplyReason = isAutoReplyOrLoop(topHeaders, fromEmail, subject, inboxAddress);
  const spoofFailed = failsSpoofGuard(topHeaders);

  // 1. Look for text/calendar or .ics attachment (including inside message/rfc822)
  const icsLeaves = leaves.filter(
    (l) =>
      l.mimeType === 'text/calendar' ||
      l.mimeType === 'application/ics' ||
      l.filename.toLowerCase().endsWith('.ics'),
  );

  for (const icsLeaf of icsLeaves) {
    const cancelMeta = extractIcsCancelMeta(icsLeaf.text);
    if (cancelMeta.cancelled) {
      return {
        headers: topHeaders,
        fromEmail,
        subject,
        autoReplyReason,
        spoofFailed,
        invite: {
          icalUid: cancelMeta.uid,
          title: cancelMeta.title,
          startsAt: null,
          endsAt: null,
          allDay: false,
          organizer: null,
          people: [],
          agenda: '',
          joinUrl: null,
          cancelled: true,
        },
      };
    }

    try {
      const events = parseIcs(icsLeaf.text);
      if (events.length > 0) {
        const ev = events[0];
        const { agenda, joinUrl } = stripInviteBoilerplate(ev.notes, ev.join, 1000);
        const filtered = filterMeetingPeople(ev.organizer, ev.attendees, [inboxAddress]);
        const people: InboxPerson[] = filtered.map((p) => ({
          name: p.name,
          email: p.email,
          guessed: !p.name.trim(),
        }));
        return {
          headers: topHeaders,
          fromEmail,
          subject,
          autoReplyReason,
          spoofFailed,
          invite: {
            icalUid: ev.key || null,
            title: ev.title || cleanSubject(subject),
            startsAt: ev.start || null,
            endsAt: ev.end || null,
            allDay: ev.allDay,
            organizer: ev.organizer ?? null,
            people,
            agenda,
            joinUrl: joinUrl ?? null,
            cancelled: false,
          },
        };
      }
    } catch {
      // Fall through to header block parser if .ics is malformed
    }
  }

  // 2. No calendar part: parse forwarded header block in text/plain or text/html
  const plainLeaf = leaves.find((l) => l.mimeType === 'text/plain');
  const htmlLeaf = leaves.find((l) => l.mimeType === 'text/html');
  const bodyText = plainLeaf?.text || (htmlLeaf ? stripHtmlToText(htmlLeaf.text) : '');

  const invite = parseForwardedHeaderBlock(bodyText, subject, fromHeader, inboxAddress);
  return {
    headers: topHeaders,
    fromEmail,
    subject,
    autoReplyReason,
    spoofFailed,
    invite,
  };
}

function formatWhenShort(startsAt: string | null, allDay: boolean): string {
  if (!startsAt) return 'time not listed';
  try {
    const d = new Date(startsAt);
    if (allDay) {
      return d.toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      });
    }
    return d.toLocaleString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    });
  } catch {
    return startsAt;
  }
}

export function buildKnownSenderReply(invite: ParsedInvite): { subject: string; text: string } {
  const when = formatWhenShort(invite.startsAt, invite.allDay);
  const count = invite.people.length;
  const title = invite.title || 'Meeting';
  return {
    subject: `Got it: ${title}`,
    text: [
      `Got it: '${title}', ${when}, ${count} ${count === 1 ? 'person' : 'people'}. Open Myanmar Meeting Assistant → Prepare meeting → From your invitations.`,
      '',
      `ရရှိပါပြီ - '${title}' (${when}၊ လူ ${count} ဦး)။ Myanmar Meeting Assistant ကိုဖွင့်ပြီး Prepare meeting → From your invitations တွင် ကြည့်နိုင်ပါသည်။`,
    ].join('\n'),
  };
}

export function buildUnknownSenderReply(linkUrl: string): { subject: string; text: string } {
  return {
    subject: 'Link your email to Myanmar Meeting Assistant',
    text: [
      `We received your meeting invitation, but this email address is not linked to a Myanmar Meeting Assistant account. Tap here to link it (sign in first): ${linkUrl}`,
      '',
      `သင့်အစည်းအဝေးဖိတ်စာကို လက်ခံရရှိပါပြီ။ သို့သော် ဤအီးမေးလ်လိပ်စာသည် Myanmar Meeting Assistant အကောင့်နှင့် ချိတ်ဆက်ထားခြင်းမရှိသေးပါ။ ချိတ်ဆက်ရန် ဤလင့်ခ်ကို နှိပ်ပါ (အရင်ဆုံး Sign in ဝင်ပါ): ${linkUrl}`,
    ].join('\n'),
  };
}

let lastCleanupMs = 0;

export async function handleInviteInbox(req: Request, deps: InviteInboxDeps): Promise<Response> {
  const corsResp = handleCors(req);
  if (corsResp) return corsResp;

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const inboxAddress = (
    deps.inboxAddress ||
    getEnv('INVITE_INBOX_ADDRESS', DEFAULT_INBOX_ADDRESS)
  )
    .trim()
    .toLowerCase();
  const appPublicUrl = (
    deps.appPublicUrl ||
    getEnv('APP_PUBLIC_URL', 'https://translate.lucas-dev-server.tech')
  ).replace(/\/+$/, '');
  const nowMs = deps.now ? deps.now() : Date.now();
  const fromHeader = `Myanmar Meeting Assistant <${inboxAddress}>`;

  // Daily 60-day cleanup (best-effort)
  if (deps.cleanupOldInvites && nowMs - lastCleanupMs > 24 * 60 * 60 * 1000) {
    lastCleanupMs = nowMs;
    await deps.cleanupOldInvites().catch(() => {});
  }

  const hasSvix =
    req.headers.has('svix-id') ||
    req.headers.has('svix-timestamp') ||
    req.headers.has('svix-signature');
  const hasAuth = req.headers.get('Authorization')?.startsWith('Bearer ');

  // 1. Resend Svix webhook path
  if (hasSvix || !hasAuth) {
    const rawBody = await req.text();
    const secret = deps.webhookSecret ?? getEnv('RESEND_INBOUND_WEBHOOK_SECRET');
    const verified = await verifySvixSignature(rawBody, req.headers, secret, nowMs);
    if (!verified.ok) {
      return json({ error: 'Invalid webhook signature' }, 401);
    }

    let payload: { type?: string; data?: { email_id?: string; from?: string; to?: string[]; subject?: string } };
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return json({ error: 'Invalid JSON' }, 400);
    }

    if (payload.type && payload.type !== 'email.received') {
      return json({ ok: true, ignored: payload.type });
    }

    const emailId = payload.data?.email_id?.trim() || '';
    if (!emailId) {
      return json({ ok: true, ignored: 'missing_email_id' });
    }

    const recipients = Array.isArray(payload.data?.to) ? payload.data!.to! : [];
    if (recipients.length > 0 && !isAddressedToInbox(recipients, inboxAddress)) {
      return json({ ok: true, ignored: 'wrong_recipient' });
    }

    if (await deps.isEmailAlreadyProcessed(emailId)) {
      return json({ ok: true, deduped: true });
    }

    const received = await deps.fetchReceivedEmail(emailId);
    const downloadUrl = received.raw?.download_url;
    if (!downloadUrl) {
      return json({ ok: true, ignored: 'no_download_url' });
    }

    const rawBytes = await deps.fetchRawMime(downloadUrl);
    const parsed = parseRawInviteMime(
      rawBytes,
      received.subject || payload.data?.subject || '',
      received.from || payload.data?.from || '',
      inboxAddress,
    );

    if (parsed.autoReplyReason) {
      return json({ ok: true, ignored: parsed.autoReplyReason });
    }
    if (parsed.spoofFailed) {
      return json({ ok: true, ignored: 'spoof_guard' });
    }
    if (!parsed.fromEmail) {
      return json({ ok: true, ignored: 'no_sender' });
    }

    const userId = await deps.findUserIdByEmail(parsed.fromEmail);
    if (userId) {
      if (parsed.invite.cancelled && parsed.invite.icalUid) {
        await deps.cancelInboxMeetingByUid(userId, parsed.invite.icalUid);
        return json({ ok: true, cancelled: true });
      }
      await deps.upsertInboxMeeting({
        user_id: userId,
        email_id: emailId,
        ical_uid: parsed.invite.icalUid,
        title: parsed.invite.title,
        starts_at: parsed.invite.startsAt,
        ends_at: parsed.invite.endsAt,
        all_day: parsed.invite.allDay,
        organizer: parsed.invite.organizer,
        people: parsed.invite.people,
        agenda: parsed.invite.agenda,
        join_url: parsed.invite.joinUrl,
        status: parsed.invite.cancelled ? 'cancelled' : 'new',
        from_email: parsed.fromEmail,
      });

      if (!parsed.invite.cancelled) {
        const reply = buildKnownSenderReply(parsed.invite);
        await deps.sendReplyEmail({
          to: parsed.fromEmail,
          subject: reply.subject,
          text: reply.text,
          from: fromHeader,
        });
      }
      return json({ ok: true, matched: true });
    }

    // Unknown sender -> store pending + reply once per address per day
    const token = generateLinkToken();
    const tokenHash = await sha256Hex(token);
    const expiresAt = new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString();

    await deps.storePendingInvite({
      email_id: emailId,
      user_id: null,
      from_email: parsed.fromEmail,
      parsed: parsed.invite,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });

    const throttled = await deps.shouldThrottleReply(parsed.fromEmail, nowMs);
    if (!throttled) {
      const linkUrl = `${appPublicUrl}/?link-inbox=${encodeURIComponent(token)}`;
      const reply = buildUnknownSenderReply(linkUrl);
      await deps.sendReplyEmail({
        to: parsed.fromEmail,
        subject: reply.subject,
        text: reply.text,
        from: fromHeader,
      });
      await deps.recordReplySent(parsed.fromEmail, nowMs);
    }

    return json({ ok: true, pending: true });
  }

  // 2. Authenticated app operations
  const auth = await deps.requireUser(req);
  if ('response' in auth) return auth.response;
  const { user } = auth;

  let body: { op?: string; id?: string; status?: InboxMeetingStatus; token?: string; email?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const op = body.op || '';

  if (op === 'list') {
    const [meetings, addresses] = await Promise.all([
      deps.listUserMeetings(user.id),
      deps.listUserAddresses(user.id),
    ]);
    return json({
      inboxAddress,
      primaryEmail: user.email || '',
      meetings,
      addresses,
    });
  }

  if (op === 'mark') {
    if (!body.id || (body.status !== 'new' && body.status !== 'used' && body.status !== 'cancelled')) {
      return json({ error: 'Invalid id or status' }, 400);
    }
    await deps.markUserMeeting(user.id, body.id, body.status);
    return json({ ok: true });
  }

  if (op === 'delete') {
    if (!body.id) return json({ error: 'Missing id' }, 400);
    await deps.deleteUserMeeting(user.id, body.id);
    return json({ ok: true });
  }

  if (op === 'link') {
    const token = (body.token || '').trim();
    if (!token) return json({ error: 'Missing token' }, 400);
    const tokenHash = await sha256Hex(token);
    const res = await deps.consumePendingByTokenHash(tokenHash, user.id, new Date(nowMs).toISOString());
    if (!res.ok) {
      return json({ error: res.error || 'Invalid or expired link' }, res.status || 400);
    }
    return json({ ok: true, email: res.email, movedCount: res.movedCount ?? 0 });
  }

  if (op === 'addresses') {
    const addresses = await deps.listUserAddresses(user.id);
    return json({ primaryEmail: user.email || '', addresses });
  }

  if (op === 'add-address') {
    const email = extractBareEmail(body.email || '');
    if (!email) return json({ error: 'Please enter a valid email address.' }, 400);
    if (user.email && email === user.email.trim().toLowerCase()) {
      return json({ error: 'This is already your account email address.' }, 400);
    }

    // Abuse guard: at most one confirmation email per target address per day.
    if (await deps.shouldThrottleReply(email, nowMs)) {
      return json({ error: 'We already sent a link to this address today. Please check that inbox (and spam).' }, 429);
    }
    await deps.recordReplySent(email, nowMs);

    const token = generateLinkToken();
    const tokenHash = await sha256Hex(token);
    const expiresAt = new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString();
    await deps.storePendingInvite({
      email_id: `link-${crypto.randomUUID()}`,
      user_id: user.id,
      from_email: email,
      parsed: null,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });

    const linkUrl = `${appPublicUrl}/?link-inbox=${encodeURIComponent(token)}`;
    await deps.sendReplyEmail({
      to: email,
      subject: 'Confirm your email for Myanmar Meeting Assistant invitations',
      text: [
        `Tap here to link ${email} to your Myanmar Meeting Assistant account (sign in first): ${linkUrl}`,
        '',
        `သင့် Myanmar Meeting Assistant အကောင့်နှင့် ${email} ကို ချိတ်ဆက်ရန် ဤလင့်ခ်ကို နှိပ်ပါ (အရင်ဆုံး Sign in ဝင်ပါ): ${linkUrl}`,
      ].join('\n'),
      from: fromHeader,
    });
    return json({ ok: true, email });
  }

  if (op === 'remove-address') {
    if (!body.id) return json({ error: 'Missing id' }, 400);
    await deps.removeUserAddress(user.id, body.id);
    return json({ ok: true });
  }

  return json({ error: 'Unknown operation' }, 400);
}
