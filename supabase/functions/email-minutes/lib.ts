export type ActionItem = {
  task: string;
  owner?: string;
  due?: string;
};

export type MeetingMinutesPayload = {
  executiveSummary?: string;
  summary?: string;
  decisions?: string[];
  actionItems?: Array<string | ActionItem>;
  actionItemsDetailed?: ActionItem[];
  openQuestions?: string[];
  attendanceBlock?: string;
  chronologicalRecord?: string;
};

export type SavedMeetingForEmail = {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  minutes: MeetingMinutesPayload | null;
  segments?: Array<{ segmentIndex?: number; english?: string; burmese?: string; speaker?: string }> | null;
  people_snapshot?: {
    people?: Array<{ name?: string; position?: string }>;
    attendanceBlock?: string;
  } | null;
};

export type EmailLanguage = 'en' | 'en_my';

export const MAX_RECIPIENTS = 20;
export const MAX_SENDS_PER_HOUR = 10;
export const APP_URL = 'https://meetings.vetrojunction.com/';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateRecipients(raw: unknown): { ok: true; emails: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: 'Please pick at least one recipient email address.' };
  }
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      return { ok: false, error: 'All recipients must be valid email addresses.' };
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > 254 || !EMAIL_RE.test(trimmed)) {
      return { ok: false, error: `Invalid email address: ${trimmed}` };
    }
    const lower = trimmed.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      emails.push(trimmed);
    }
  }
  if (emails.length === 0) {
    return { ok: false, error: 'Please pick at least one recipient email address.' };
  }
  if (emails.length > MAX_RECIPIENTS) {
    return { ok: false, error: `Maximum ${MAX_RECIPIENTS} recipients per email.` };
  }
  return { ok: true, emails };
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMeetingDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function extractActionRows(minutes: MeetingMinutesPayload): ActionItem[] {
  if (Array.isArray(minutes.actionItemsDetailed) && minutes.actionItemsDetailed.length > 0) {
    return minutes.actionItemsDetailed
      .filter((a) => a && typeof a.task === 'string' && a.task.trim())
      .map((a) => ({
        task: a.task.trim(),
        ...(a.owner?.trim() ? { owner: a.owner.trim() } : {}),
        ...(a.due?.trim() ? { due: a.due.trim() } : {}),
      }));
  }
  if (!Array.isArray(minutes.actionItems)) return [];
  const rows: ActionItem[] = [];
  for (const item of minutes.actionItems) {
    if (typeof item === 'string' && item.trim()) {
      rows.push({ task: item.trim() });
    } else if (item && typeof item === 'object' && typeof item.task === 'string' && item.task.trim()) {
      rows.push({
        task: item.task.trim(),
        ...(item.owner?.trim() ? { owner: item.owner.trim() } : {}),
        ...(item.due?.trim() ? { due: item.due.trim() } : {}),
      });
    }
  }
  return rows;
}

export function renderMinutesEmail(opts: {
  meeting: SavedMeetingForEmail;
  note?: string;
  language: EmailLanguage;
  senderEmail?: string;
}): { subject: string; html: string; text: string } {
  const { meeting, note, language } = opts;
  const title = (meeting.title || 'Meeting').trim();
  const dateStr = formatMeetingDate(meeting.created_at);
  const subject = `Minutes: ${title} — ${dateStr}`;
  const minutes = meeting.minutes ?? {};
  const summary = (minutes.executiveSummary || minutes.summary || '').trim() || 'No summary recorded.';
  const attendanceBlock = (
    minutes.attendanceBlock ||
    meeting.people_snapshot?.attendanceBlock ||
    ''
  ).trim();
  const decisions = Array.isArray(minutes.decisions) ? minutes.decisions.filter((d) => typeof d === 'string' && d.trim()) : [];
  const actionRows = extractActionRows(minutes);
  const openQuestions = Array.isArray(minutes.openQuestions)
    ? minutes.openQuestions.filter((q) => typeof q === 'string' && q.trim())
    : [];
  const meetingUrl = `${APP_URL}?meeting=${encodeURIComponent(meeting.id)}`;

  const burmeseLines =
    language === 'en_my' && Array.isArray(meeting.segments)
      ? meeting.segments
          .map((s) => (typeof s?.burmese === 'string' ? s.burmese.trim() : ''))
          .filter(Boolean)
      : [];
  const burmeseExcerpt = burmeseLines.slice(0, 12);

  const noteHtml = note?.trim()
    ? `<div style="margin:0 0 20px;padding:12px 16px;background:#f4f7fb;border-left:4px solid #2563eb;border-radius:6px;color:#1e293b;font-size:14px;line-height:1.5;">${escapeHtml(note.trim()).replace(/\n/g, '<br>')}</div>`
    : '';

  const decisionsHtml = decisions.length
    ? `<ul style="margin:8px 0 0;padding-left:20px;color:#1e293b;font-size:14px;line-height:1.6;">${decisions.map((d) => `<li style="margin-bottom:4px;">${escapeHtml(d)}</li>`).join('')}</ul>`
    : `<p style="margin:8px 0 0;color:#64748b;font-size:14px;">None recorded.</p>`;

  const actionsHtml = actionRows.length
    ? `<table style="width:100%;border-collapse:collapse;margin-top:8px;font-size:14px;color:#1e293b;">
        <thead>
          <tr style="background:#f1f5f9;text-align:left;">
            <th style="padding:8px 10px;border:1px solid #e2e8f0;width:28px;"></th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;">Task</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;">Who</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;">When</th>
          </tr>
        </thead>
        <tbody>
          ${actionRows
            .map(
              (a) => `<tr>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;text-align:center;">&#9744;</td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;">${escapeHtml(a.task)}</td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;color:#475569;">${a.owner ? escapeHtml(a.owner) : '—'}</td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;color:#475569;">${a.due ? escapeHtml(a.due) : '—'}</td>
          </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
    : `<p style="margin:8px 0 0;color:#64748b;font-size:14px;">None recorded.</p>`;

  const questionsHtml = openQuestions.length
    ? `<ul style="margin:8px 0 0;padding-left:20px;color:#1e293b;font-size:14px;line-height:1.6;">${openQuestions.map((q) => `<li style="margin-bottom:4px;">${escapeHtml(q)}</li>`).join('')}</ul>`
    : `<p style="margin:8px 0 0;color:#64748b;font-size:14px;">None recorded.</p>`;

  const burmeseHtml =
    language === 'en_my'
      ? `<div style="margin-top:22px;">
          <h2 style="margin:0 0 6px;font-size:15px;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Burmese original (မြန်မာမူရင်း)</h2>
          ${
            burmeseExcerpt.length
              ? `<ul style="margin:8px 0 0;padding-left:20px;color:#334155;font-size:14px;line-height:1.7;">${burmeseExcerpt.map((line) => `<li style="margin-bottom:4px;">${escapeHtml(line)}</li>`).join('')}</ul>${
                  burmeseLines.length > burmeseExcerpt.length
                    ? `<p style="margin:8px 0 0;color:#64748b;font-size:13px;">Showing first ${burmeseExcerpt.length} of ${burmeseLines.length} Burmese segments. Open the link below for the full bilingual transcript.</p>`
                    : ''
                }`
              : `<p style="margin:8px 0 0;color:#64748b;font-size:14px;">No Burmese transcript segments saved for this meeting.</p>`
          }
        </div>`
      : '';

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px 12px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0f172a;color:#ffffff;padding:20px 24px;">
        <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#93c5fd;margin-bottom:4px;">Meeting Minutes</div>
        <h1 style="margin:0;font-size:20px;font-weight:700;line-height:1.3;">${escapeHtml(title)}</h1>
        <div style="margin-top:4px;font-size:13px;color:#cbd5e1;">${escapeHtml(dateStr)}</div>
      </div>
      <div style="padding:24px;">
        ${noteHtml}
        ${
          attendanceBlock
            ? `<div style="margin:0 0 18px;"><p style="margin:0;color:#1e293b;font-size:14px;line-height:1.6;">${escapeHtml(attendanceBlock)}</p></div>`
            : ''
        }
        <div>
          <h2 style="margin:0 0 6px;font-size:15px;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Summary</h2>
          <p style="margin:0;color:#1e293b;font-size:14px;line-height:1.6;">${escapeHtml(summary).replace(/\n/g, '<br>')}</p>
        </div>
        <div style="margin-top:22px;">
          <h2 style="margin:0 0 6px;font-size:15px;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Decisions</h2>
          ${decisionsHtml}
        </div>
        <div style="margin-top:22px;">
          <h2 style="margin:0 0 6px;font-size:15px;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Action items</h2>
          ${actionsHtml}
        </div>
        <div style="margin-top:22px;">
          <h2 style="margin:0 0 6px;font-size:15px;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">Open questions</h2>
          ${questionsHtml}
        </div>
        ${burmeseHtml}
        <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e2e8f0;">
          <a href="${escapeHtml(meetingUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px;font-weight:600;">View full transcript in app</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:14px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
        Sent with Myanmar Meeting Assistant — by Vetro Junction · <a href="${APP_URL}" style="color:#2563eb;text-decoration:none;">${APP_URL}</a>
      </div>
    </div>
  </body>
</html>`;

  const textLines = [
    subject,
    '',
    ...(note?.trim() ? [`Note: ${note.trim()}`, ''] : []),
    ...(attendanceBlock ? [attendanceBlock, ''] : []),
    'SUMMARY',
    summary,
    '',
    'DECISIONS',
    ...(decisions.length ? decisions.map((d) => `- ${d}`) : ['None recorded.']),
    '',
    'ACTION ITEMS',
    ...(actionRows.length
      ? actionRows.map((a) => `- [ ] ${a.task}${a.owner ? ` (Who: ${a.owner})` : ''}${a.due ? ` (When: ${a.due})` : ''}`)
      : ['None recorded.']),
    '',
    'OPEN QUESTIONS',
    ...(openQuestions.length ? openQuestions.map((q) => `- ${q}`) : ['None recorded.']),
    ...(language === 'en_my' && burmeseExcerpt.length
      ? ['', 'BURMESE ORIGINAL', ...burmeseExcerpt.map((b) => `- ${b}`)]
      : []),
    '',
    `Full transcript: ${meetingUrl}`,
    '',
    `Sent with Myanmar Meeting Assistant — by Vetro Junction (${APP_URL})`,
  ];

  return { subject, html, text: textLines.join('\n') };
}

export type EmailMinutesDeps = {
  requireUser: (req: Request) => Promise<{ user: { id: string; email?: string } } | { response: Response }>;
  fetchMeeting: (meetingId: string) => Promise<SavedMeetingForEmail | null>;
  countRecentSends: (userId: string, sinceIso: string) => Promise<number>;
  recordSend: (userId: string, meetingId: string, recipientCount: number) => Promise<void>;
  sendWithResend: (opts: {
    to: string[];
    replyTo?: string;
    subject: string;
    html: string;
    text: string;
  }) => Promise<{ ok: boolean; dryRun?: boolean; error?: string }>;
};

const JSON_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export async function handleEmailMinutes(req: Request, deps: EmailMinutesDeps): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: JSON_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const gate = await deps.requireUser(req);
  if ('response' in gate) return gate.response;
  const { user } = gate;

  let body: {
    meetingId?: unknown;
    recipients?: unknown;
    note?: unknown;
    language?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON' }, 400);
  }

  const meetingId = typeof body?.meetingId === 'string' ? body.meetingId.trim() : '';
  if (!meetingId) {
    return jsonResponse({ error: 'meetingId is required' }, 400);
  }

  const recipientCheck = validateRecipients(body?.recipients);
  if (!recipientCheck.ok) {
    return jsonResponse({ error: recipientCheck.error }, 400);
  }

  const language: EmailLanguage = body?.language === 'en_my' ? 'en_my' : 'en';
  const note = typeof body?.note === 'string' ? body.note.slice(0, 2000) : undefined;

  const meeting = await deps.fetchMeeting(meetingId);
  if (!meeting || meeting.user_id !== user.id) {
    return jsonResponse({ error: 'Meeting not found' }, 404);
  }
  if (!meeting.minutes) {
    return jsonResponse({ error: 'Minutes have not been generated for this meeting yet.' }, 400);
  }

  const sinceIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const recentCount = await deps.countRecentSends(user.id, sinceIso);
  if (recentCount >= MAX_SENDS_PER_HOUR) {
    return jsonResponse(
      { error: `Rate limit reached: maximum ${MAX_SENDS_PER_HOUR} minutes emails per hour.` },
      429,
    );
  }

  const rendered = renderMinutesEmail({
    meeting,
    note,
    language,
    senderEmail: user.email,
  });

  const sent = await deps.sendWithResend({
    to: recipientCheck.emails,
    replyTo: user.email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });

  if (!sent.ok) {
    return jsonResponse({ error: sent.error || 'Failed to send email' }, 502);
  }

  await deps.recordSend(user.id, meeting.id, recipientCheck.emails.length);

  return jsonResponse({
    ok: true,
    sentCount: recipientCheck.emails.length,
    dryRun: Boolean(sent.dryRun),
  });
}
