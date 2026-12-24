import { requireUser } from '../_shared/billing.ts';
import { rest } from '../_shared/supabaseAuth.ts';
import {
  type EmailMinutesDeps,
  handleEmailMinutes,
  type SavedMeetingForEmail,
} from './lib.ts';

const defaultDeps: EmailMinutesDeps = {
  requireUser,
  async fetchMeeting(meetingId: string) {
    let res = await rest(
      `saved_meetings?id=eq.${encodeURIComponent(meetingId)}&select=id,user_id,title,created_at,minutes,segments,people_snapshot&limit=1`,
    );
    if (!res.ok) {
      res = await rest(
        `saved_meetings?id=eq.${encodeURIComponent(meetingId)}&select=id,user_id,title,created_at,minutes,segments&limit=1`,
      );
    }
    if (!res.ok) throw new Error(`Failed to load meeting (${res.status})`);
    const rows = (await res.json()) as SavedMeetingForEmail[];
    return rows?.[0] ?? null;
  },
  async countRecentSends(userId: string, sinceIso: string) {
    const res = await rest(
      `minutes_emails?user_id=eq.${encodeURIComponent(userId)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=id`,
    );
    if (!res.ok) throw new Error(`Failed to check rate limit (${res.status})`);
    const rows = (await res.json()) as Array<{ id: string }>;
    return Array.isArray(rows) ? rows.length : 0;
  },
  async recordSend(userId: string, meetingId: string, recipientCount: number) {
    const res = await rest('minutes_emails', {
      method: 'POST',
      body: JSON.stringify({
        user_id: userId,
        meeting_id: meetingId,
        recipients: recipientCount,
      }),
    });
    if (!res.ok) {
      console.warn('[email-minutes] failed to log send in minutes_emails:', res.status);
    }
  },
  async sendWithResend(opts) {
    if (Deno.env.get('NOTIFY_DRY_RUN') === 'true') {
      console.log('[DRY_RUN] email-minutes', {
        to: opts.to,
        replyTo: opts.replyTo,
        subject: opts.subject,
      });
      return { ok: true, dryRun: true };
    }
    const apiKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('RESEND_FROM_EMAIL') || 'Myanmar Meeting Assistant <onboarding@resend.dev>';
    if (!apiKey) {
      return { ok: false, error: 'RESEND_API_KEY is not configured' };
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: opts.to,
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error('[email-minutes] Resend error:', res.status, errText);
      return { ok: false, error: `Email delivery failed (${res.status})` };
    }
    return { ok: true };
  },
};

Deno.serve((req) => handleEmailMinutes(req, defaultDeps));
