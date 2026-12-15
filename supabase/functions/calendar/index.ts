import { requireUser } from '../_shared/billing.ts';
import { rest } from '../_shared/supabaseAuth.ts';
import {
  defaultTransliterateNames,
  handleCalendar,
  type CalendarDeps,
  type CalendarProviderName,
  type StoredCalendarLink,
} from './lib.ts';

const defaultDeps: CalendarDeps = {
  requireUser,
  async listLinks(userId: string) {
    const res = await rest(
      `calendar_links?user_id=eq.${encodeURIComponent(userId)}&select=id,user_id,provider,account_email,enc_tokens,created_at,updated_at&order=created_at.asc`,
    );
    if (!res.ok) throw new Error(`Failed to load calendar links (${res.status})`);
    return (await res.json()) as StoredCalendarLink[];
  },
  async upsertLink(row) {
    const res = await rest('calendar_links?on_conflict=user_id,provider', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: JSON.stringify({
        user_id: row.user_id,
        provider: row.provider,
        account_email: row.account_email,
        enc_tokens: row.enc_tokens,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!res.ok) {
      throw new Error(`Failed to save calendar link (${res.status})`);
    }
  },
  async updateLinkTokens(linkId: string, userId: string, encTokens: string) {
    const res = await rest(
      `calendar_links?id=eq.${encodeURIComponent(linkId)}&user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          enc_tokens: encTokens,
          updated_at: new Date().toISOString(),
        }),
      },
    );
    if (!res.ok) {
      throw new Error(`Failed to refresh calendar tokens (${res.status})`);
    }
  },
  async deleteLink(userId: string, provider: CalendarProviderName) {
    const res = await rest(
      `calendar_links?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(provider)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      throw new Error(`Failed to disconnect calendar (${res.status})`);
    }
  },
  transliterateNames: defaultTransliterateNames,
};

Deno.serve((req) => handleCalendar(req, defaultDeps));
