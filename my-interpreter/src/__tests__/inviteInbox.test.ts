import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
  getAccessToken: () => null,
}));
import {
  handleInviteInbox,
  verifySvixSignature,
  type InviteInboxDeps,
  type StoredInboxAddress,
  type StoredInboxMeeting,
  type StoredPendingInvite,
} from '../../../supabase/functions/invite-inbox/lib.ts';
import {
  inboxMeetingToCalendarEvent,
  sortInboxMeetings,
  type InboxMeetingItem,
} from '../services/inviteInboxApi';
import { extractCompaniesFromEmails, resolveAttendeeName } from '../lib/burmeseNames';

const TEST_SECRET = 'whsec_' + Buffer.from('super-secret-webhook-key-32bytes').toString('base64');

async function signSvix(body: string, svixId: string, tsSec: number, secret = TEST_SECRET) {
  const keyBytes = Uint8Array.from(Buffer.from(secret.slice('whsec_'.length), 'base64'));
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${svixId}.${tsSec}.${body}`),
  );
  return {
    'svix-id': svixId,
    'svix-timestamp': String(tsSec),
    'svix-signature': `v1,${Buffer.from(sig).toString('base64')}`,
  };
}

function loadFixture(name: string): Uint8Array {
  const p = resolve(__dirname, '../../../supabase/functions/invite-inbox/fixtures', name);
  return new Uint8Array(readFileSync(p));
}

function createMemoryDeps(fixtures: Record<string, Uint8Array>) {
  const meetings: StoredInboxMeeting[] = [];
  const pending: StoredPendingInvite[] = [];
  const addresses: StoredInboxAddress[] = [];
  const sentEmails: Array<{ to: string; subject: string; text: string; from: string }> = [];
  const throttle = new Map<string, number>();
  const users = new Map<string, string>([['kyaw@yoma.com.mm', 'user-kyaw']]);
  let nowMs = 1_766_000_000_000;

  const deps: InviteInboxDeps = {
    webhookSecret: TEST_SECRET,
    inboxAddress: 'meetings@vetrojunction.com',
    appPublicUrl: 'https://translate.lucas-dev-server.tech',
    now: () => nowMs,
    async requireUser(req) {
      const auth = req.headers.get('Authorization');
      if (auth === 'Bearer token-thuzar') {
        return { user: { id: 'user-thuzar', email: 'thuzar@gmail.com' } };
      }
      if (auth === 'Bearer token-kyaw') {
        return { user: { id: 'user-kyaw', email: 'kyaw@yoma.com.mm' } };
      }
      return { response: new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }) };
    },
    async fetchReceivedEmail(emailId) {
      return {
        id: emailId,
        to: ['meetings@vetrojunction.com'],
        raw: { download_url: `https://mock.resend.local/raw/${emailId}` },
      };
    },
    async fetchRawMime(url) {
      const id = url.split('/').pop()!;
      const bytes = fixtures[id];
      if (!bytes) throw new Error(`Missing fixture ${id}`);
      return bytes;
    },
    async sendReplyEmail(opts) {
      sentEmails.push(opts);
      return { ok: true };
    },
    async findUserIdByEmail(email) {
      const lower = email.toLowerCase();
      if (users.has(lower)) return users.get(lower)!;
      return addresses.find((a) => a.email === lower)?.user_id ?? null;
    },
    async isEmailAlreadyProcessed(emailId) {
      return (
        meetings.some((m) => m.email_id === emailId) ||
        pending.some((p) => p.email_id === emailId)
      );
    },
    async upsertInboxMeeting(row) {
      if (row.ical_uid) {
        const existing = meetings.find(
          (m) => m.user_id === row.user_id && m.ical_uid === row.ical_uid,
        );
        if (existing) {
          existing.email_id = row.email_id;
          existing.title = row.title;
          existing.starts_at = row.starts_at;
          existing.ends_at = row.ends_at;
          existing.people = row.people;
          existing.agenda = row.agenda;
          existing.join_url = row.join_url;
          return { status: existing.status };
        }
      }
      meetings.push({
        id: `mtg-${meetings.length + 1}`,
        received_at: new Date(nowMs).toISOString(),
        ...row,
      });
      return { status: row.status };
    },
    async cancelInboxMeetingByUid(userId, icalUid) {
      const existing = meetings.find((m) => m.user_id === userId && m.ical_uid === icalUid);
      if (existing) existing.status = 'cancelled';
      return Boolean(existing);
    },
    async storePendingInvite(row) {
      pending.push({ id: `pend-${pending.length + 1}`, ...row });
    },
    async shouldThrottleReply(email, ms) {
      const prev = throttle.get(email.toLowerCase());
      return prev !== undefined && ms - prev < 24 * 60 * 60 * 1000;
    },
    async recordReplySent(email, ms) {
      throttle.set(email.toLowerCase(), ms);
    },
    async listUserMeetings(userId) {
      return meetings.filter((m) => m.user_id === userId);
    },
    async markUserMeeting(userId, id, status) {
      const m = meetings.find((x) => x.id === id && x.user_id === userId);
      if (m) m.status = status;
      return Boolean(m);
    },
    async deleteUserMeeting(userId, id) {
      const idx = meetings.findIndex((x) => x.id === id && x.user_id === userId);
      if (idx >= 0) meetings.splice(idx, 1);
      return idx >= 0;
    },
    async listUserAddresses(userId) {
      return addresses.filter((a) => a.user_id === userId);
    },
    async removeUserAddress(userId, id) {
      const idx = addresses.findIndex((a) => a.id === id && a.user_id === userId);
      if (idx >= 0) addresses.splice(idx, 1);
      return idx >= 0;
    },
    async consumePendingByTokenHash(tokenHash, userId, nowIso) {
      const row = pending.find((p) => p.token_hash === tokenHash);
      if (!row || row.expires_at < nowIso) return { ok: false, error: 'Expired', status: 400 };
      const email = row.from_email.toLowerCase();
      addresses.push({
        id: `addr-${addresses.length + 1}`,
        user_id: userId,
        email,
        verified_at: nowIso,
        created_at: nowIso,
      });
      let movedCount = 0;
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i].from_email === email) {
          const p = pending[i];
          if (p.parsed) {
            await deps.upsertInboxMeeting({
              user_id: userId,
              email_id: p.email_id,
              ical_uid: p.parsed.icalUid,
              title: p.parsed.title,
              starts_at: p.parsed.startsAt,
              ends_at: p.parsed.endsAt,
              all_day: p.parsed.allDay,
              organizer: p.parsed.organizer,
              people: p.parsed.people,
              agenda: p.parsed.agenda,
              join_url: p.parsed.joinUrl,
              status: 'new',
              from_email: email,
            });
            movedCount++;
          }
          pending.splice(i, 1);
        }
      }
      return { ok: true, email, movedCount };
    },
  };

  return { deps, meetings, pending, addresses, sentEmails, setNow: (ms: number) => (nowMs = ms) };
}

describe('invite-inbox edge function', () => {
  it('verifies Svix signatures (good, bad, old timestamp)', async () => {
    const nowMs = 1_766_000_000_000;
    const body = JSON.stringify({ type: 'email.received', data: { email_id: 'e1' } });
    const goodHeaders = new Headers(await signSvix(body, 'msg_1', Math.floor(nowMs / 1000)));
    expect((await verifySvixSignature(body, goodHeaders, TEST_SECRET, nowMs)).ok).toBe(true);

    const badHeaders = new Headers({
      ...Object.fromEntries(goodHeaders),
      'svix-signature': 'v1,bad',
    });
    expect((await verifySvixSignature(body, badHeaders, TEST_SECRET, nowMs)).ok).toBe(false);

    const oldHeaders = new Headers(
      await signSvix(body, 'msg_2', Math.floor(nowMs / 1000) - 400),
    );
    expect((await verifySvixSignature(body, oldHeaders, TEST_SECRET, nowMs)).ok).toBe(false);
  });

  it('processes Outlook, Gmail, header-only, update, cancel, auto-reply, dmarc=fail, and unknown sender fixtures', async () => {
    const fixtures: Record<string, Uint8Array> = {
      'outlook-1': loadFixture('outlook-forward.eml'),
      'gmail-1': loadFixture('gmail-forward.eml'),
      'header-1': loadFixture('header-only-forward.eml'),
      'update-1': loadFixture('update-invite.eml'),
      'cancel-1': loadFixture('cancel-invite.eml'),
      'auto-1': loadFixture('auto-reply.eml'),
      'dmarc-1': loadFixture('dmarc-fail.eml'),
    };
    const state = createMemoryDeps(fixtures);
    const nowSec = Math.floor(1_766_000_000_000 / 1000);

    async function postWebhook(emailId: string) {
      const body = JSON.stringify({
        type: 'email.received',
        data: { email_id: emailId, to: ['meetings@vetrojunction.com'] },
      });
      const headers = new Headers(await signSvix(body, `svix-${emailId}`, nowSec));
      const req = new Request('http://localhost/invite-inbox', { method: 'POST', headers, body });
      return await handleInviteInbox(req, state.deps);
    }

    // 1. Outlook forward (text/calendar)
    const r1 = await postWebhook('outlook-1');
    expect(r1.status).toBe(200);
    expect(state.meetings).toHaveLength(1);
    expect(state.meetings[0].title).toBe('Weekly ops sync');
    expect(state.meetings[0].people).toHaveLength(3);
    expect(state.meetings[0].join_url).toContain('teams.microsoft.com');
    expect(state.meetings[0].agenda).toBe('Review Q4 fuel delivery targets.');
    expect(state.sentEmails).toHaveLength(1);
    expect(state.sentEmails[0].text).toContain("Got it: 'Weekly ops sync'");

    // 2. Dedupe on same email_id
    const rDup = await postWebhook('outlook-1');
    expect((await rDup.json()).deduped).toBe(true);

    // 3. Same UID update preserves user status ('used')
    state.meetings[0].status = 'used';
    const rUpd = await postWebhook('update-1');
    expect(rUpd.status).toBe(200);
    expect(state.meetings).toHaveLength(1);
    expect(state.meetings[0].title).toBe('Weekly ops sync (moved to 11:00)');
    expect(state.meetings[0].status).toBe('used');

    // 4. Cancel marks row cancelled
    const rCan = await postWebhook('cancel-1');
    expect(rCan.status).toBe(200);
    expect(state.meetings[0].status).toBe('cancelled');

    // 5. Header-only forward
    const rHdr = await postWebhook('header-1');
    expect(rHdr.status).toBe(200);
    expect(state.meetings).toHaveLength(2);
    expect(state.meetings[1].title).toBe('Mandalay branch kickoff');
    expect(state.meetings[1].people).toHaveLength(4);
    expect(state.meetings[1].join_url).toContain('zoom.us/j/987654321');

    // 6. Auto-reply ignored
    const rAuto = await postWebhook('auto-1');
    expect((await rAuto.json()).ignored).toBe('auto_submitted');

    // 7. dmarc=fail ignored
    const rDmarc = await postWebhook('dmarc-1');
    expect((await rDmarc.json()).ignored).toBe('spoof_guard');

    // 8. Unknown sender -> pending + throttled reply + link moves into inbox_meetings
    const rUnknown = await postWebhook('gmail-1');
    expect((await rUnknown.json()).pending).toBe(true);
    expect(state.pending).toHaveLength(1);
    const replyText = state.sentEmails[state.sentEmails.length - 1].text;
    const match = /\?link-inbox=([A-Za-z0-9_-]+)/.exec(replyText);
    expect(match).toBeTruthy();

    const linkReq = new Request('http://localhost/invite-inbox', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-thuzar', 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'link', token: match![1] }),
    });
    const linkRes = await handleInviteInbox(linkReq, state.deps);
    const linkJson = await linkRes.json();
    expect(linkJson).toEqual({ ok: true, email: 'thuzar@gmail.com', movedCount: 1 });
    expect(state.addresses).toHaveLength(1);
  });
});

describe('frontend invite inbox list -> apply path', () => {
  it('sorts upcoming non-cancelled meetings first and converts to CalendarEventItem for review/apply', () => {
    const items: InboxMeetingItem[] = [
      {
        id: 'old-cancelled',
        email_id: 'e-1',
        ical_uid: null,
        received_at: new Date(Date.now() - 60_000).toISOString(),
        title: 'Cancelled sync',
        starts_at: new Date(Date.now() + 3600_000).toISOString(),
        ends_at: null,
        all_day: false,
        people: [],
        agenda: '',
        join_url: null,
        status: 'cancelled',
        from_email: 'kyaw@yoma.com.mm',
      },
      {
        id: 'upcoming-1',
        email_id: 'e-2',
        ical_uid: 'uid-2',
        received_at: new Date(Date.now() - 120_000).toISOString(),
        title: 'Pathein AMC review',
        starts_at: new Date(Date.now() + 7200_000).toISOString(),
        ends_at: null,
        all_day: false,
        people: [
          { name: 'U Kyaw Zin Tun', email: 'kyaw@yoma.com.mm', guessed: false },
          { name: '', email: 'khin.thida@yoma.com.mm', guessed: true },
        ],
        agenda: 'Generator AMC',
        join_url: 'https://teams.microsoft.com/l/meetup-join/123',
        status: 'new',
        from_email: 'kyaw@yoma.com.mm',
      },
    ];

    const sorted = sortInboxMeetings(items);
    expect(sorted.map((m) => m.id)).toEqual(['upcoming-1', 'old-cancelled']);

    const ev = inboxMeetingToCalendarEvent(sorted[0]);
    expect(ev.id).toBe('inbox:upcoming-1');
    expect(ev.title).toBe('Pathein AMC review');
    expect(ev.people).toHaveLength(2);
    expect(resolveAttendeeName(ev.people[1].email, ev.people[1].name).name).toBe('Khin Thida');
    expect(extractCompaniesFromEmails(ev.people.map((p) => p.email))).toEqual(['Yoma']);
  });

  it('migration defines RLS and revokes inbox_pending from client roles', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../../supabase/migrations/20261216120000_invite_inbox.sql'),
      'utf8',
    );
    expect(sql).toContain('alter table public.inbox_meetings enable row level security');
    expect(sql).toContain('alter table public.inbox_addresses enable row level security');
    expect(sql).toContain('revoke all on public.inbox_pending from anon, authenticated');
    expect(sql).toContain('cleanup_old_inbox_invites');
  });
});
