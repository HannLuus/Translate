// AES-GCM token encryption at rest + HMAC-SHA256 signed OAuth state (10-min TTL).

const te = new TextEncoder();
const td = new TextDecoder();

function b64u(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64u(s: string): Uint8Array<ArrayBuffer> {
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function resolveMasterSecret(secretOverride?: string): string {
  if (secretOverride) return secretOverride;
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  const key = denoEnv?.get('CAL_TOKEN_KEY') || denoEnv?.get('JWT_SECRET');
  if (!key) throw new Error('CAL_TOKEN_KEY is not configured');
  return key;
}

async function getAesKey(master: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest('SHA-256', te.encode(master));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function getHmacKey(master: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', te.encode(master), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function encryptText(plaintext: string, secretOverride?: string): Promise<string> {
  const key = await getAesKey(resolveMasterSecret(secretOverride));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(plaintext)));
  return `${b64u(iv)}.${b64u(cipher)}`;
}

export async function decryptText(ciphertext: string, secretOverride?: string): Promise<string> {
  const [ivPart, dataPart] = ciphertext.split('.');
  if (!ivPart || !dataPart) throw new Error('Invalid encrypted token format');
  const key = await getAesKey(resolveMasterSecret(secretOverride));
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64u(ivPart) },
    key,
    unb64u(dataPart),
  );
  return td.decode(plain);
}

export type OAuthStatePayload = {
  u: string; // user_id
  p: 'google' | 'microsoft';
  exp: number;
};

export async function signState(
  payload: Omit<OAuthStatePayload, 'exp'> & { ttlMs?: number },
  secretOverride?: string,
): Promise<string> {
  const full: OAuthStatePayload = {
    u: payload.u,
    p: payload.p,
    exp: Date.now() + (payload.ttlMs ?? 10 * 60_000),
  };
  const body = b64u(te.encode(JSON.stringify(full)));
  const key = await getHmacKey(resolveMasterSecret(secretOverride));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, te.encode(body)));
  return `${body}.${b64u(sig)}`;
}

export async function verifyState(
  token: string,
  secretOverride?: string,
): Promise<OAuthStatePayload | null> {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const key = await getHmacKey(resolveMasterSecret(secretOverride));
  const ok = await crypto.subtle.verify('HMAC', key, unb64u(sig), te.encode(body));
  if (!ok) return null;
  try {
    const parsed = JSON.parse(td.decode(unb64u(body))) as OAuthStatePayload;
    if (!parsed.u || (parsed.p !== 'google' && parsed.p !== 'microsoft')) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
