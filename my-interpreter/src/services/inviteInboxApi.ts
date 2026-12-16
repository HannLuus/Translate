import { getApiBase } from '../api';
import { getAccessToken, supabase } from '../lib/supabase';
import type { CalendarEventItem } from './calendarApi';

export const INVITE_INBOX_ADDRESS = 'meetings@vetrojunction.com';

export type InboxMeetingStatus = 'new' | 'used' | 'cancelled';

export type InboxPersonItem = {
  name: string;
  email: string;
  guessed?: boolean;
};

export type InboxMeetingItem = {
  id: string;
  email_id: string;
  ical_uid: string | null;
  received_at: string;
  title: string;
  starts_at: string | null;
  ends_at: string | null;
  all_day: boolean;
  people: InboxPersonItem[];
  agenda: string;
  join_url: string | null;
  status: InboxMeetingStatus;
  from_email: string;
};

export type InboxAddressItem = {
  id: string;
  email: string;
  verified_at: string;
  created_at: string;
};

export type InboxListResponse = {
  inboxAddress: string;
  primaryEmail: string;
  meetings: InboxMeetingItem[];
  addresses: InboxAddressItem[];
};

export type InboxLinkResponse = {
  ok: boolean;
  email: string;
  movedCount: number;
};

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = getAccessToken(data.session);
  const anon =
    import.meta.env?.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';
  if (!token) throw new Error('Not signed in');
  return {
    apikey: anon,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function callInviteInbox<T>(body: Record<string, unknown>): Promise<T> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/invite-inbox`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Invite inbox request failed (${res.status})`);
  }
  return data;
}

export function listInboxInvitations(): Promise<InboxListResponse> {
  return callInviteInbox<InboxListResponse>({ op: 'list' });
}

export function markInboxInvitation(
  id: string,
  status: InboxMeetingStatus,
): Promise<{ ok: boolean }> {
  return callInviteInbox<{ ok: boolean }>({ op: 'mark', id, status });
}

export function deleteInboxInvitation(id: string): Promise<{ ok: boolean }> {
  return callInviteInbox<{ ok: boolean }>({ op: 'delete', id });
}

export function linkInboxToken(token: string): Promise<InboxLinkResponse> {
  return callInviteInbox<InboxLinkResponse>({ op: 'link', token });
}

export function listInboxAddresses(): Promise<{
  primaryEmail: string;
  addresses: InboxAddressItem[];
}> {
  return callInviteInbox<{ primaryEmail: string; addresses: InboxAddressItem[] }>({
    op: 'addresses',
  });
}

export function addInboxAddress(email: string): Promise<{ ok: boolean; email: string }> {
  return callInviteInbox<{ ok: boolean; email: string }>({ op: 'add-address', email });
}

export function removeInboxAddress(id: string): Promise<{ ok: boolean }> {
  return callInviteInbox<{ ok: boolean }>({ op: 'remove-address', id });
}

export function inboxMeetingToCalendarEvent(m: InboxMeetingItem): CalendarEventItem {
  return {
    id: `inbox:${m.id}`,
    title: m.title || '(no title)',
    allDay: Boolean(m.all_day),
    start: m.starts_at || m.received_at,
    end: m.ends_at || m.starts_at || m.received_at,
    agenda: m.agenda || '',
    joinUrl: m.join_url || undefined,
    people: (m.people || []).map((p) => ({
      email: p.email,
      name: p.name || '',
    })),
    provider: 'ics',
  };
}

export function sortInboxMeetings(meetings: InboxMeetingItem[]): InboxMeetingItem[] {
  const now = Date.now();
  return [...meetings].sort((a, b) => {
    const aCancelled = a.status === 'cancelled' ? 1 : 0;
    const bCancelled = b.status === 'cancelled' ? 1 : 0;
    if (aCancelled !== bCancelled) return aCancelled - bCancelled;

    const aStart = a.starts_at ? Date.parse(a.starts_at) : NaN;
    const bStart = b.starts_at ? Date.parse(b.starts_at) : NaN;
    const aUpcoming = Number.isFinite(aStart) && aStart >= now - 60 * 60 * 1000;
    const bUpcoming = Number.isFinite(bStart) && bStart >= now - 60 * 60 * 1000;
    if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;

    // Newest received first
    return Date.parse(b.received_at) - Date.parse(a.received_at);
  });
}
