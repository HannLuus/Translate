import {
  handleInviteInbox,
  verifySvixSignature,
  type InviteInboxDeps,
  type StoredInboxAddress,
  type StoredInboxMeeting,
  type StoredPendingInvite,
} from './lib.ts';

function assert(cond: unknown, msg = 'Assertion failed'): asserts cond {
  if (!cond) throw new Error(msg);
}

function assertEquals<T>(actual: T, expected: T, msg = ''): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg}\nExpected: ${b}\nActual:   ${a}`);
}

const TEST_SECRET = 'whsec_' + btoa('super-secret-webhook-key-32bytes');

async function signSvix(body: string, svixId: string, tsSec: number, secret = TEST_SECRET) {
  const raw = atob(secret.slice('whsec_'.length));
  const keyBytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) keyBytes[i] = raw.charCodeAt(i);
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
  let bin = '';
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return {
    'svix-id': svixId,
    'svix-timestamp': String(tsSec),
    'svix-signature': `v1,${btoa(bin)}`,
  };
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

async function loadFixture(name: string): Promise<Uint8Array> {
  const url = new URL(`./fixtures/${name}`, import.meta.url);
  return await Deno.readFile(url);
}

Deno.test('Svix check: good, bad, and old timestamp', async () => {
  const nowMs = 1_766_000_000_000;
  const body = JSON.stringify({ type: 'email.received', data: { email_id: 'e1' } });
  const goodHeaders = new Headers(await signSvix(body, 'msg_1', Math.floor(nowMs / 1000)));
  assert((await verifySvixSignature(body, goodHeaders, TEST_SECRET, nowMs)).ok);

  const badHeaders = new Headers({ ...Object.fromEntries(goodHeaders), 'svix-signature': 'v1,bad' });
  assert(!(await verifySvixSignature(body, badHeaders, TEST_SECRET, nowMs)).ok);

  const oldTs = Math.floor(nowMs / 1000) - 400;
  const oldHeaders = new Headers(await signSvix(body, 'msg_2', oldTs));
  assert(!(await verifySvixSignature(body, oldHeaders, TEST_SECRET, nowMs)).ok);
});

Deno.test('MIME fixtures: Outlook, Gmail, header-only, update, cancel, auto-reply, dmarc=fail, unknown sender', async () => {
  const fixtures: Record<string, Uint8Array> = {
    'outlook-1': await loadFixture('outlook-forward.eml'),
    'gmail-1': await loadFixture('gmail-forward.eml'),
    'header-1': await loadFixture('header-only-forward.eml'),
    'update-1': await loadFixture('update-invite.eml'),
    'cancel-1': await loadFixture('cancel-invite.eml'),
    'auto-1': await loadFixture('auto-reply.eml'),
    'dmarc-1': await loadFixture('dmarc-fail.eml'),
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

  // 1. Outlook forward
  const r1 = await postWebhook('outlook-1');
  assertEquals(r1.status, 200);
  assertEquals(state.meetings.length, 1);
  assertEquals(state.meetings[0].title, 'Weekly ops sync');
  assertEquals(state.meetings[0].people.length, 3); // room & meetings@ dropped
  assertEquals(state.sentEmails.length, 1);

  // 2. Mark used, then receive update with same UID -> preserves 'used' status!
  state.meetings[0].status = 'used';
  const rUpd = await postWebhook('update-1');
  assertEquals(rUpd.status, 200);
  assertEquals(state.meetings.length, 1);
  assertEquals(state.meetings[0].title, 'Weekly ops sync (moved to 11:00)');
  assertEquals(state.meetings[0].status, 'used');

  // 3. Cancel
  const rCan = await postWebhook('cancel-1');
  assertEquals(rCan.status, 200);
  assertEquals(state.meetings[0].status, 'cancelled');

  // 4. Header-only forward
  const rHdr = await postWebhook('header-1');
  assertEquals(rHdr.status, 200);
  assertEquals(state.meetings.length, 2);
  assertEquals(state.meetings[1].title, 'Mandalay branch kickoff');
  assertEquals(state.meetings[1].people.length, 4);

  // 5. Auto-reply ignored
  const rAuto = await postWebhook('auto-1');
  assertEquals((await rAuto.json()).ignored, 'auto_submitted');

  // 6. dmarc=fail ignored
  const rDmarc = await postWebhook('dmarc-1');
  assertEquals((await rDmarc.json()).ignored, 'spoof_guard');

  // 7. Unknown sender (thuzar@gmail.com) -> pending + reply + link flow
  const rUnknown = await postWebhook('gmail-1');
  assertEquals((await rUnknown.json()).pending, true);
  assertEquals(state.pending.length, 1);
  const replyText = state.sentEmails[state.sentEmails.length - 1].text;
  const match = /\?link-inbox=([A-Za-z0-9_-]+)/.exec(replyText);
  assert(match, 'Expected ?link-inbox token in reply');

  const linkReq = new Request('http://localhost/invite-inbox', {
    method: 'POST',
    headers: { Authorization: 'Bearer token-thuzar', 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'link', token: match[1] }),
  });
  const linkRes = await handleInviteInbox(linkReq, state.deps);
  const linkJson = await linkRes.json();
  assertEquals(linkJson.ok, true);
  assertEquals(linkJson.movedCount, 1);
  assertEquals(state.addresses.length, 1);
});
