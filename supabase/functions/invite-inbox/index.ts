import { requireUser } from '../_shared/billing.ts';
import { sendEmail } from '../_shared/notify.ts';
import { rest } from '../_shared/supabaseAuth.ts';
import {
  handleInviteInbox,
  RESEND_USER_AGENT,
  type InboxMeetingStatus,
  type InviteInboxDeps,
  type ResendReceivedEmail,
  type StoredInboxAddress,
  type StoredInboxMeeting,
  type StoredPendingInvite,
} from './lib.ts';

function resendInboundKey(): string {
  return Deno.env.get('RESEND_INBOUND_KEY')?.trim() || '';
}

const defaultDeps: InviteInboxDeps = {
  requireUser,

  async fetchReceivedEmail(emailId: string): Promise<ResendReceivedEmail> {
    const key = resendInboundKey();
    if (!key) throw new Error('RESEND_INBOUND_KEY is not configured');
    const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        'User-Agent': RESEND_USER_AGENT,
      },
    });
    if (!res.ok) {
      throw new Error(`Resend receiving fetch failed (${res.status})`);
    }
    return (await res.json()) as ResendReceivedEmail;
  },

  async fetchRawMime(downloadUrl: string): Promise<Uint8Array> {
    const res = await fetch(downloadUrl, {
      method: 'GET',
      headers: {
        'User-Agent': RESEND_USER_AGENT,
      },
    });
    if (!res.ok) {
      throw new Error(`Resend raw download failed (${res.status})`);
    }
    return new Uint8Array(await res.arrayBuffer());
  },

  sendReplyEmail: sendEmail,

  async findUserIdByEmail(email: string): Promise<string | null> {
    const clean = email.trim().toLowerCase();
    const rpcRes = await rest('rpc/find_user_id_by_email', {
      method: 'POST',
      body: JSON.stringify({ p_email: clean }),
    });
    if (rpcRes.ok) {
      const uid = (await rpcRes.json()) as string | null;
      if (uid) return uid;
    }

    const addrRes = await rest(
      `inbox_addresses?email=eq.${encodeURIComponent(clean)}&select=user_id&limit=1`,
    );
    if (!addrRes.ok) return null;
    const rows = (await addrRes.json()) as Array<{ user_id: string }>;
    return rows[0]?.user_id ?? null;
  },

  async isEmailAlreadyProcessed(emailId: string): Promise<boolean> {
    const [mRes, pRes] = await Promise.all([
      rest(`inbox_meetings?email_id=eq.${encodeURIComponent(emailId)}&select=id&limit=1`),
      rest(`inbox_pending?email_id=eq.${encodeURIComponent(emailId)}&select=id&limit=1`),
    ]);
    if (mRes.ok) {
      const rows = (await mRes.json()) as Array<{ id: string }>;
      if (rows.length > 0) return true;
    }
    if (pRes.ok) {
      const rows = (await pRes.json()) as Array<{ id: string }>;
      if (rows.length > 0) return true;
    }
    return false;
  },

  async upsertInboxMeeting(row) {
    const nowIso = new Date().toISOString();
    if (row.ical_uid) {
      const existingRes = await rest(
        `inbox_meetings?user_id=eq.${encodeURIComponent(row.user_id)}&ical_uid=eq.${encodeURIComponent(row.ical_uid)}&select=id,status&limit=1`,
      );
      if (existingRes.ok) {
        const existing = (await existingRes.json()) as Array<{
          id: string;
          status: InboxMeetingStatus;
        }>;
        if (existing[0]) {
          await rest(`inbox_meetings?id=eq.${encodeURIComponent(existing[0].id)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              email_id: row.email_id,
              title: row.title,
              starts_at: row.starts_at,
              ends_at: row.ends_at,
              all_day: row.all_day,
              organizer: row.organizer,
              people: row.people,
              agenda: row.agenda,
              join_url: row.join_url,
              from_email: row.from_email,
              updated_at: nowIso,
            }),
          });
          return { status: existing[0].status };
        }
      }
    }

    const res = await rest('inbox_meetings?on_conflict=email_id', {
      method: 'POST',
      prefer: 'resolution=ignore-duplicates',
      body: JSON.stringify({
        ...row,
        received_at: nowIso,
        updated_at: nowIso,
      }),
    });
    if (!res.ok) {
      throw new Error(`Failed to store inbox meeting (${res.status})`);
    }
    return { status: row.status };
  },

  async cancelInboxMeetingByUid(userId: string, icalUid: string): Promise<boolean> {
    const res = await rest(
      `inbox_meetings?user_id=eq.${encodeURIComponent(userId)}&ical_uid=eq.${encodeURIComponent(icalUid)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'cancelled',
          updated_at: new Date().toISOString(),
        }),
      },
    );
    return res.ok;
  },

  async storePendingInvite(row): Promise<void> {
    const res = await rest('inbox_pending?on_conflict=email_id', {
      method: 'POST',
      prefer: 'resolution=ignore-duplicates',
      body: JSON.stringify(row),
    });
    if (!res.ok) {
      throw new Error(`Failed to store pending invite (${res.status})`);
    }
  },

  async shouldThrottleReply(fromEmail: string, nowMs: number): Promise<boolean> {
    const res = await rest(
      `inbox_reply_throttle?email=eq.${encodeURIComponent(fromEmail.toLowerCase())}&select=last_replied_at&limit=1`,
    );
    if (!res.ok) return false;
    const rows = (await res.json()) as Array<{ last_replied_at: string }>;
    if (!rows[0]?.last_replied_at) return false;
    const lastMs = Date.parse(rows[0].last_replied_at);
    return Number.isFinite(lastMs) && nowMs - lastMs < 24 * 60 * 60 * 1000;
  },

  async recordReplySent(fromEmail: string, nowMs: number): Promise<void> {
    await rest('inbox_reply_throttle?on_conflict=email', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: JSON.stringify({
        email: fromEmail.toLowerCase(),
        last_replied_at: new Date(nowMs).toISOString(),
      }),
    });
  },

  async listUserMeetings(userId: string): Promise<StoredInboxMeeting[]> {
    const res = await rest(
      `inbox_meetings?user_id=eq.${encodeURIComponent(userId)}&select=*&order=received_at.desc&limit=50`,
    );
    if (!res.ok) throw new Error(`Failed to list inbox meetings (${res.status})`);
    return (await res.json()) as StoredInboxMeeting[];
  },

  async markUserMeeting(userId: string, id: string, status: InboxMeetingStatus): Promise<boolean> {
    const res = await rest(
      `inbox_meetings?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
      },
    );
    return res.ok;
  },

  async deleteUserMeeting(userId: string, id: string): Promise<boolean> {
    const res = await rest(
      `inbox_meetings?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    );
    return res.ok;
  },

  async listUserAddresses(userId: string): Promise<StoredInboxAddress[]> {
    const res = await rest(
      `inbox_addresses?user_id=eq.${encodeURIComponent(userId)}&select=id,user_id,email,verified_at,created_at&order=created_at.asc`,
    );
    if (!res.ok) throw new Error(`Failed to list inbox addresses (${res.status})`);
    return (await res.json()) as StoredInboxAddress[];
  },

  async removeUserAddress(userId: string, id: string): Promise<boolean> {
    const res = await rest(
      `inbox_addresses?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    );
    return res.ok;
  },

  async consumePendingByTokenHash(tokenHash: string, userId: string, nowIso: string) {
    const res = await rest(
      `inbox_pending?token_hash=eq.${encodeURIComponent(tokenHash)}&select=*&limit=1`,
    );
    if (!res.ok) return { ok: false, error: 'Failed to look up link', status: 500 };
    const rows = (await res.json()) as StoredPendingInvite[];
    const row = rows[0];
    if (!row || row.expires_at < nowIso) {
      return { ok: false, error: 'This link has expired or was already used.', status: 400 };
    }
    if (row.user_id && row.user_id !== userId) {
      return { ok: false, error: 'This link belongs to a different account.', status: 403 };
    }

    const email = row.from_email.trim().toLowerCase();
    const addrRes = await rest('inbox_addresses?on_conflict=email', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: JSON.stringify({
        user_id: userId,
        email,
        verified_at: nowIso,
      }),
    });
    if (!addrRes.ok) {
      return { ok: false, error: 'Could not link email address.', status: 500 };
    }

    // Move all non-expired pending invites for this email into inbox_meetings
    const allPendingRes = await rest(
      `inbox_pending?from_email=eq.${encodeURIComponent(email)}&expires_at=gte.${encodeURIComponent(nowIso)}&select=*`,
    );
    const allPending = allPendingRes.ok
      ? ((await allPendingRes.json()) as StoredPendingInvite[])
      : [row];

    let movedCount = 0;
    for (const p of allPending) {
      if (p.parsed && !p.parsed.cancelled) {
        await defaultDeps.upsertInboxMeeting({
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
      await rest(`inbox_pending?id=eq.${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    }

    return { ok: true, email, movedCount };
  },

  async cleanupOldInvites() {
    await rest('rpc/cleanup_old_inbox_invites', { method: 'POST', body: '{}' });
  },
};

Deno.serve((req) => handleInviteInbox(req, defaultDeps));
