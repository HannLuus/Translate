import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../lib/supabase', () => ({
  getValidAccessToken: async () => 'test-token',
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }) },
  },
}));
import {
  extractActionRows,
  handleEmailMinutes,
  renderMinutesEmail,
  validateRecipients,
  type EmailMinutesDeps,
  type SavedMeetingForEmail,
} from '../../../supabase/functions/email-minutes/lib.ts';
import { normalizeMinutes } from '../api';
import { getActionItemRows } from '../lib/meetingFormat';
import { findMeetingSearchHit, splitHighlightParts } from '../lib/meetingSearch';
import type { SavedMeetingRow } from '../services/meetingsDb';

const SAMPLE_MEETING: SavedMeetingForEmail = {
  id: '11111111-1111-1111-1111-111111111111',
  user_id: 'user-owner',
  title: 'Pathein Weekly Ops',
  created_at: '2026-12-15T10:00:00.000Z',
  minutes: {
    executiveSummary: 'Reviewed generator fuel stock and confirmed Friday delivery.',
    decisions: ['Switch to supplier B for January'],
    actionItems: ['Ko Aung Min — Confirm diesel quote (Friday)'],
    actionItemsDetailed: [
      { task: 'Confirm diesel quote', owner: 'Ko Aung Min', due: 'Friday' },
      { task: 'Send updated roster' },
    ],
    openQuestions: ['Is warehouse gate open on Sunday?'],
  },
  segments: [
    { segmentIndex: 1, english: 'Let us confirm the fuel order.', burmese: 'ဆီမှာယူမှုကို အတည်ပြုကြရအောင်။' },
  ],
};

function makeDeps(overrides: Partial<EmailMinutesDeps> = {}): EmailMinutesDeps {
  return {
    requireUser: async () => ({ user: { id: 'user-owner', email: 'lucas@vetrojunction.co.za' } }),
    fetchMeeting: async (id) => (id === SAMPLE_MEETING.id ? SAMPLE_MEETING : null),
    countRecentSends: async () => 0,
    recordSend: async () => {},
    sendWithResend: async () => ({ ok: true, dryRun: true }),
    ...overrides,
  };
}

function makeReq(body: unknown): Request {
  return new Request('https://example.test/functions/v1/email-minutes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-jwt' },
    body: JSON.stringify(body),
  });
}

describe('email-minutes validation, auth, rate limit, and rendering', () => {
  it('validates recipients: rejects empty, invalid, and >20; deduplicates valid emails', () => {
    expect(validateRecipients([]).ok).toBe(false);
    expect(validateRecipients(['not-an-email']).ok).toBe(false);

    const twentyOne = Array.from({ length: 21 }, (_, i) => `u${i}@example.com`);
    expect(validateRecipients(twentyOne).ok).toBe(false);

    const valid = validateRecipients(['Alice@Example.com', 'alice@example.com', 'bob@example.com']);
    expect(valid).toEqual({ ok: true, emails: ['Alice@Example.com', 'bob@example.com'] });
  });

  it('returns 404 when meeting belongs to another user (owner check)', async () => {
    const res = await handleEmailMinutes(
      makeReq({ meetingId: SAMPLE_MEETING.id, recipients: ['a@b.com'], language: 'en' }),
      makeDeps({
        requireUser: async () => ({ user: { id: 'other-user', email: 'other@example.com' } }),
      }),
    );
    expect(res.status).toBe(404);
  });

  it('enforces max 10 sends per user per hour (returns 429)', async () => {
    const res = await handleEmailMinutes(
      makeReq({ meetingId: SAMPLE_MEETING.id, recipients: ['a@b.com'], language: 'en' }),
      makeDeps({
        countRecentSends: async () => 10,
      }),
    );
    expect(res.status).toBe(429);
  });

  it('renders branded HTML email with action table, reply-to, footer, and Burmese original when en_my', () => {
    const enEmail = renderMinutesEmail({
      meeting: SAMPLE_MEETING,
      note: 'Please check action #1',
      language: 'en',
      senderEmail: 'lucas@vetrojunction.co.za',
    });
    expect(enEmail.subject).toBe('Minutes: Pathein Weekly Ops — 15 Dec 2026');
    expect(enEmail.html).toContain('Confirm diesel quote');
    expect(enEmail.html).toContain('Ko Aung Min');
    expect(enEmail.html).toContain('Friday');
    expect(enEmail.html).toContain('Sent with Myanmar Meeting Assistant — by Vetro Junction');
    expect(enEmail.html).toContain('https://meetings.vetrojunction.com/?meeting=');
    expect(enEmail.html).not.toContain('မြန်မာမူရင်း');

    const myEmail = renderMinutesEmail({
      meeting: SAMPLE_MEETING,
      language: 'en_my',
    });
    expect(myEmail.html).toContain('မြန်မာမူရင်း');
    expect(myEmail.html).toContain('ဆီမှာယူမှုကို အတည်ပြုကြရအောင်။');
  });

  it('handles legacy string-only actionItems in extractActionRows', () => {
    const rows = extractActionRows({
      actionItems: ['Call Yangon office', 'Send invoice'],
    });
    expect(rows).toEqual([{ task: 'Call Yangon office' }, { task: 'Send invoice' }]);
  });
});

describe('sharper action items parsing and backwards compatibility', () => {
  it('parses actionItems with and without owner/due and preserves actionItems string[]', () => {
    const normalized = normalizeMinutes({
      executiveSummary: 'Summary',
      chronologicalRecord: 'Record',
      decisions: ['Approved'],
      actionItems: [
        { task: 'Prepare budget', owner: 'Daw Su Su', due: 'Monday' },
        { task: 'Check generator' },
      ] as unknown as string[],
      openQuestions: [],
    });

    expect(normalized.actionItemsDetailed).toEqual([
      { task: 'Prepare budget', owner: 'Daw Su Su', due: 'Monday' },
      { task: 'Check generator' },
    ]);
    expect(normalized.actionItems).toEqual([
      'Daw Su Su — Prepare budget (Monday)',
      'Check generator',
    ]);
    expect(getActionItemRows(normalized)).toEqual(normalized.actionItemsDetailed);
  });

  it('renders old string-only minutes without actionItemsDetailed', () => {
    const legacy = normalizeMinutes({
      summary: 'Old summary',
      cleanedTranscript: 'Old transcript',
      decisions: [],
      actionItems: ['Legacy task 1', 'Legacy task 2'],
      openQuestions: [],
    });
    expect(getActionItemRows(legacy)).toEqual([
      { task: 'Legacy task 1' },
      { task: 'Legacy task 2' },
    ]);
  });
});

describe('past meetings search (Burmese + English + migration RLS)', () => {
  const row: SavedMeetingRow = {
    id: 'm1',
    title: 'Yangon Supply Call',
    capture_mode: 'desktop',
    segments: [
      { segmentIndex: 1, english: 'We need spare filters.', burmese: 'အပိုဇကာတွေ လိုအပ်ပါတယ်။' },
      { segmentIndex: 2, english: 'Deliver on Tuesday.', burmese: 'အင်္ဂါနေ့ ပို့ပေးပါမယ်။' },
    ],
    minutes: {
      executiveSummary: 'Discussed spare filters.',
      chronologicalRecord: '',
      decisions: [],
      actionItems: ['Order filters'],
      openQuestions: [],
      cleanedTranscript: '',
      summary: 'Discussed spare filters.',
    },
    recording_seconds_used: 120,
    created_at: '2026-12-15T08:00:00Z',
    updated_at: '2026-12-15T08:05:00Z',
  };

  it('finds Burmese word in transcript segment and splits highlight parts', () => {
    const hit = findMeetingSearchHit(row, 'အပိုဇကာ');
    expect(hit).not.toBeNull();
    expect(hit?.segmentIndex).toBe(1);
    const parts = splitHighlightParts(hit!.snippet, 'အပိုဇကာ');
    expect(parts.some((p) => p.match && p.text === 'အပိုဇကာ')).toBe(true);
  });

  it('migration defines minutes_emails RLS and security invoker search_saved_meetings with pg_trgm', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../../supabase/migrations/20261215160000_email_minutes_and_search.sql'),
      'utf8',
    );
    expect(sql).toContain('create table if not exists public.minutes_emails');
    expect(sql).toContain('create policy "minutes_emails_select_own"');
    expect(sql).toContain('create extension if not exists pg_trgm');
    expect(sql).toContain('gin_trgm_ops');
    expect(sql).toContain('security invoker');
    expect(sql).toContain('search_saved_meetings(q text)');
  });
});
