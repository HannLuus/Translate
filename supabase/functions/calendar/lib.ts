import { corsHeaders, handleCors } from '../_shared/cors.ts';
import type { AuthUser } from '../_shared/supabaseAuth.ts';
import { decryptText, encryptText, signState, verifyState } from '../_shared/calendar/crypto.ts';
import { toCleanedCalendarEvent, type CleanedCalendarEvent } from '../_shared/calendar/invite.ts';
import { google, microsoft, type Provider, type Tok } from '../_shared/calendar/providers.ts';

export type CalendarProviderName = 'google' | 'microsoft';

export type StoredCalendarLink = {
  id: string;
  user_id: string;
  provider: CalendarProviderName;
  account_email: string;
  enc_tokens: string;
  created_at: string;
  updated_at?: string;
};

export type StoredTokenPayload = {
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
};

export type PublicCalendarLink = {
  id: string;
  provider: CalendarProviderName;
  account_email: string;
  created_at: string;
};

export type BurmeseNameItem = {
  name: string;
  burmese: string;
};

export type CalendarDeps = {
  requireUser: (req: Request) => Promise<{ user: AuthUser } | { response: Response }>;
  providers?: Partial<Record<CalendarProviderName, Provider>>;
  appPublicUrl?: string;
  supabasePublicUrl?: string;
  tokenSecret?: string;
  now?: () => number;
  listLinks: (userId: string) => Promise<StoredCalendarLink[]>;
  upsertLink: (row: {
    user_id: string;
    provider: CalendarProviderName;
    account_email: string;
    enc_tokens: string;
  }) => Promise<void>;
  updateLinkTokens: (linkId: string, userId: string, enc_tokens: string) => Promise<void>;
  deleteLink: (userId: string, provider: CalendarProviderName) => Promise<void>;
  transliterateNames: (names: string[]) => Promise<BurmeseNameItem[]>;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function redirect302(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: location },
  });
}

function getEnv(key: string, fallback = ''): string {
  try {
    return (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env?.get(key) || fallback;
  } catch {
    return fallback;
  }
}

export async function defaultTransliterateNames(names: string[]): Promise<BurmeseNameItem[]> {
  const apiKey = getEnv('VERTEX_AI_API_KEY');
  if (!apiKey) {
    throw new Error('VERTEX_AI_API_KEY is not configured');
  }
  const model = getEnv('CAL_NAMES_MODEL', 'gemini-2.5-flash');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt =
    'Convert each person name below into its standard Burmese script spelling (e.g. "Kyaw Zin Tun" -> "ကျော်ဇင်ထွန်း", "U Aung Min" -> "ဦးအောင်မင်း", "Daw Khin Thida" -> "ဒေါ်ခင်သီတာ"). ' +
    'For non-Burmese names, write the natural Burmese phonetic transliteration. ' +
    'Return ONLY a JSON array of objects with keys "name" and "burmese", in the same order.\n\n' +
    JSON.stringify(names);

  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Name transliteration failed (${res.status}): ${errText.slice(0, 150)}`);
  }

  // deno-lint-ignore no-explicit-any
  const data = (await res.json()) as any;
  const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '[]').trim();
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = JSON.parse(cleaned) as Array<{ name?: string; burmese?: string }>;
  if (!Array.isArray(parsed)) return names.map((name) => ({ name, burmese: '' }));

  return names.map((name, idx) => ({
    name,
    burmese: String(parsed[idx]?.burmese ?? '').trim(),
  }));
}

async function getValidAccessToken(
  link: StoredCalendarLink,
  provider: Provider,
  redirectUri: string,
  deps: CalendarDeps,
): Promise<string> {
  const now = deps.now ? deps.now() : Date.now();
  const raw = await decryptText(link.enc_tokens, deps.tokenSecret);
  const tok = JSON.parse(raw) as StoredTokenPayload;
  if (tok.access_token && (!tok.expires_at || tok.expires_at > now + 60_000)) {
    return tok.access_token;
  }
  if (!tok.refresh_token) {
    throw new Error('Calendar connection expired — please reconnect.');
  }
  const refreshed: Tok = await provider.token(
    { grant_type: 'refresh_token', refresh_token: tok.refresh_token },
    redirectUri,
  );
  const nextPayload: StoredTokenPayload = {
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || tok.refresh_token,
    expires_at: now + (refreshed.expires_in ?? 3000) * 1000,
  };
  const nextEnc = await encryptText(JSON.stringify(nextPayload), deps.tokenSecret);
  await deps.updateLinkTokens(link.id, link.user_id, nextEnc);
  return refreshed.access_token;
}

export async function handleCalendar(req: Request, deps: CalendarDeps): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;

  const url = new URL(req.url);
  const appUrl = (deps.appPublicUrl ?? getEnv('APP_PUBLIC_URL', 'https://translate.lucas-dev-server.tech')).replace(/\/$/, '');
  const sbUrl = (deps.supabasePublicUrl ?? getEnv('SUPABASE_PUBLIC_URL', getEnv('SUPABASE_URL', ''))).replace(/\/$/, '');
  const redirectUri = `${sbUrl}/functions/v1/calendar/callback`;

  const providers: Record<CalendarProviderName, Provider> = {
    google: deps.providers?.google ?? google(),
    microsoft: deps.providers?.microsoft ?? microsoft(),
  };

  // ---- OAuth GET callback ----
  if (req.method === 'GET' && url.pathname.endsWith('/callback')) {
    const stateRaw = url.searchParams.get('state') ?? '';
    const st = await verifyState(stateRaw, deps.tokenSecret);
    if (!st) return redirect302(`${appUrl}/?cal=expired`);

    const p = providers[st.p];
    if (!p?.configured) return redirect302(`${appUrl}/?cal=off`);

    const code = url.searchParams.get('code');
    if (!code) return redirect302(`${appUrl}/?cal=cancelled`);

    try {
      const tok = await p.token({ grant_type: 'authorization_code', code }, redirectUri);
      const accountEmail = (await p.account(tok)) || '';
      const now = deps.now ? deps.now() : Date.now();
      const payload: StoredTokenPayload = {
        access_token: tok.access_token,
        refresh_token: tok.refresh_token,
        expires_at: now + (tok.expires_in ?? 3000) * 1000,
      };
      const encTokens = await encryptText(JSON.stringify(payload), deps.tokenSecret);
      await deps.upsertLink({
        user_id: st.u,
        provider: st.p,
        account_email: accountEmail,
        enc_tokens: encTokens,
      });
      return redirect302(`${appUrl}/?cal=ok`);
    } catch (err) {
      console.error('[calendar/callback] OAuth exchange failed:', err);
      return redirect302(`${appUrl}/?cal=error`);
    }
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const auth = await deps.requireUser(req);
  if ('response' in auth) return auth.response;
  const { user } = auth;

  let body: { op?: string; provider?: string; names?: unknown };
  try {
    body = (await req.json()) as { op?: string; provider?: string; names?: unknown };
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const op = String(body.op ?? '').trim();

  if (op === 'status') {
    const links = await deps.listLinks(user.id);
    const publicLinks: PublicCalendarLink[] = links.map((l) => ({
      id: l.id,
      provider: l.provider,
      account_email: l.account_email,
      created_at: l.created_at,
    }));
    return json({
      google: providers.google.configured,
      microsoft: providers.microsoft.configured,
      linked: publicLinks,
    });
  }

  if (op === 'start') {
    const prov = body.provider;
    if (prov !== 'google' && prov !== 'microsoft') {
      return json({ error: 'Invalid calendar provider' }, 400);
    }
    const p = providers[prov];
    if (!p.configured) {
      return json({ error: `${prov} calendar is not configured on this server` }, 400);
    }
    const state = await signState({ u: user.id, p: prov }, deps.tokenSecret);
    return json({ url: p.authUrl(state, redirectUri) });
  }

  if (op === 'events') {
    const links = await deps.listLinks(user.id);
    const filterProv = body.provider === 'google' || body.provider === 'microsoft' ? body.provider : null;
    const selected = filterProv ? links.filter((l) => l.provider === filterProv) : links;
    if (!selected.length) {
      return json({ events: [] });
    }

    const nowMs = deps.now ? deps.now() : Date.now();
    // Start of today UTC (minus 12h buffer for local timezones) through +14 days
    const from = new Date(nowMs - 12 * 3600_000);
    const to = new Date(nowMs + 14 * 86400_000);

    const allEvents: Array<CleanedCalendarEvent & { provider: CalendarProviderName }> = [];
    for (const link of selected) {
      const p = providers[link.provider];
      if (!p?.configured) continue;
      const accessToken = await getValidAccessToken(link, p, redirectUri, deps);
      const rawEvents = await p.list(accessToken, from, to);
      const selfEmails = [user.email ?? '', link.account_email ?? ''].filter(Boolean);
      for (const ev of rawEvents) {
        if (ev.skip) continue;
        allEvents.push({
          ...toCleanedCalendarEvent(ev, selfEmails),
          provider: link.provider,
        });
      }
    }

    allEvents.sort((a, b) => a.start.localeCompare(b.start));
    return json({ events: allEvents });
  }

  if (op === 'disconnect') {
    const prov = body.provider;
    if (prov !== 'google' && prov !== 'microsoft') {
      return json({ error: 'Invalid calendar provider' }, 400);
    }
    const links = await deps.listLinks(user.id);
    const link = links.find((l) => l.provider === prov);
    if (link && prov === 'google' && providers.google.revoke) {
      try {
        const raw = await decryptText(link.enc_tokens, deps.tokenSecret);
        const tok = JSON.parse(raw) as StoredTokenPayload;
        const revokeTarget = tok.refresh_token || tok.access_token;
        if (revokeTarget) await providers.google.revoke(revokeTarget);
      } catch {
        /* best-effort revoke */
      }
    }
    await deps.deleteLink(user.id, prov);
    return json({ ok: true });
  }

  if (op === 'names') {
    if (!Array.isArray(body.names)) {
      return json({ error: 'names must be an array of strings' }, 400);
    }
    const cleanedNames = body.names
      .map((n) => (typeof n === 'string' ? n.trim() : ''))
      .filter(Boolean);
    if (cleanedNames.length > 60) {
      return json({ error: 'Maximum 60 names per request' }, 400);
    }
    if (cleanedNames.length === 0) {
      return json({ items: [] });
    }
    const items = await deps.transliterateNames(cleanedNames);
    return json({ items });
  }

  return json({ error: 'Unknown calendar operation' }, 400);
}
