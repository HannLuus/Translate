import { encodePcm16ToImaAdpcm, IMA_ADPCM_CODEC } from './imaAdpcm';
import { getValidAccessToken } from './lib/supabase';
import type {
  ActionItem,
  CleanSummarizeResult,
  InterpretDiagnostics,
  InterpretResult,
  MeetingMinutesResult,
  TranscriptSection,
  RecentContextPair,
  ResponseResult,
  TermLockMap,
} from './types';

/**
 * Supabase Edge Functions base URL.
 * In dev we use a relative path so Vite proxies to Supabase (avoids CORS). In production use full URL.
 */
const SUPABASE_PROJECT_URL = import.meta.env?.VITE_SUPABASE_URL?.replace(/\/+$/, '') || 'https://translate.lucas-dev-server.tech';
const API_BASE = import.meta.env.DEV ? '/functions/v1' : `${SUPABASE_PROJECT_URL}/functions/v1`;

/**
 * Supabase anon key — required by Edge Functions as the `apikey` header.
 * The anon key is safe to be public (it's read-only by design in Supabase).
 * Override with VITE_SUPABASE_ANON_KEY in Vercel env vars if needed.
 */
const SUPABASE_ANON_KEY =
  import.meta.env?.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function isAuthError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

export function isNoBalanceError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 402;
}

type BalanceListener = (secondsRemaining: number | null) => void;
const balanceListeners = new Set<BalanceListener>();

export function onServerBalanceUpdate(fn: BalanceListener): () => void {
  balanceListeners.add(fn);
  return () => {
    balanceListeners.delete(fn);
  };
}

function notifyBalance(data: { seconds_remaining?: unknown } | null | undefined): void {
  if (data && 'seconds_remaining' in data && data.seconds_remaining !== undefined) {
    const val = data.seconds_remaining == null ? null : Number(data.seconds_remaining);
    for (const fn of balanceListeners) fn(val);
  }
}

function publicHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    ...extra,
  };
}

async function authHeaders(
  extra?: Record<string, string>,
  fallbackToken?: string,
): Promise<Record<string, string>> {
  const token = (await getValidAccessToken()) ?? fallbackToken ?? null;
  if (!token) {
    throw new ApiError(401, 'Please sign in again.', 'login_required');
  }
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

const FETCH_TIMEOUT_MS = {
  default: 60_000,
  interpret: 90_000,
  /** Segment STT + Pro MT — must match Kong/VPS proxy timeout (300s) */
  interpretSegment: 300_000,
  /** Long meetings are read in full; the server itself stops at 300s. */
  meetingMinutes: 295_000,
} as const;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds`);
    }
    throw e;
  } finally {
    clearTimeout(timeoutId);
  }
}

function formatApiErrorMessage(status: number, raw: string, fallback: string): string {
  let msg = fallback;
  try {
    const err = JSON.parse(raw) as { error?: string };
    if (err?.error) msg = err.error;
  } catch {
    if (raw.trim()) msg = raw.trim();
  }
  if (status === 503 || /VERTEX_AI|GOOGLE_APPLICATION|quota|billing/i.test(msg)) {
    return `AI backend unavailable (${status}): ${msg}`;
  }
  if (status >= 500) {
    return `Server error (${status}): ${msg}`;
  }
  return msg;
}

async function throwApiError(res: Response, fallback: string): Promise<never> {
  if (res.status === 401) {
    throw new ApiError(401, 'Please sign in again.', 'login_required');
  }
  if (res.status === 402) {
    throw new ApiError(402, 'Your minutes are used up. Buy more to continue.', 'no_balance');
  }
  const raw = await res.text();
  throw new ApiError(res.status, formatApiErrorMessage(res.status, raw, fallback));
}

export function getApiBase(): string {
  return API_BASE;
}

/** GET /functions/v1/health – verify backend is reachable */
export async function healthCheck(): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/health`,
      { headers: publicHeaders() },
      15_000,
    );
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { ok?: boolean };
    return data?.ok ? { ok: true } : { ok: false, error: 'Invalid health response' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

function isNetworkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /failed to fetch|network|connection closed|ERR_CONNECTION/i.test(msg);
}

/** Transient failures worth retrying on long meetings. */
function isRetryableInterpretError(e: unknown): boolean {
  if (e instanceof ApiError && (e.status === 401 || e.status === 402)) {
    return false;
  }
  const msg = e instanceof Error ? e.message : String(e);
  return /503|502|504|429|quota|Quota exceeded|rate limit|free_tier|billing|timed out|timeout|Gateway/i.test(msg);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

const INTERPRET_RETRY_DELAYS_MS = [3000, 6000, 12000];

export interface InterpretMetricsSample extends InterpretDiagnostics {
  capturedAt: string;
}

const METRICS_STORAGE_KEY = 'interpreter-segment-metrics';

export function appendInterpretMetrics(diagnostics: InterpretDiagnostics): void {
  try {
    const raw = sessionStorage.getItem(METRICS_STORAGE_KEY);
    const existing = raw ? (JSON.parse(raw) as InterpretMetricsSample[]) : [];
    existing.push({ ...diagnostics, capturedAt: new Date().toISOString() });
    sessionStorage.setItem(METRICS_STORAGE_KEY, JSON.stringify(existing.slice(-200)));
  } catch {
    // ignore storage failures
  }
}

export function getInterpretMetrics(): InterpretMetricsSample[] {
  try {
    const raw = sessionStorage.getItem(METRICS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as InterpretMetricsSample[]) : [];
  } catch {
    return [];
  }
}

export function clearInterpretMetrics(): void {
  sessionStorage.removeItem(METRICS_STORAGE_KEY);
}

/** Cap glossary/briefing size so request bodies stay reasonable. */
function capMeetingContext(meetingContext?: string | null, maxChars = 12_000): string | null {
  const base = meetingContext?.trim() ?? '';
  if (!base) return null;
  if (base.length <= maxChars) return base;
  return base.slice(0, maxChars) + '\n\n[Meeting context truncated for size.]';
}

function capTermLock(termLock?: TermLockMap, maxEntries = 80): TermLockMap | undefined {
  if (!termLock) return undefined;
  const entries = Object.entries(termLock);
  if (entries.length === 0) return undefined;
  if (entries.length <= maxEntries) return termLock;
  return Object.fromEntries(entries.slice(-maxEntries));
}

/**
 * Batch interpret: ~1-minute segment with context in JSON body (avoids header bloat / Kong CORS).
 * PCM is IMA-ADPCM packed first so the upload is about a quarter of raw PCM.
 * TTS is only synthesized when wantTts is true (matches "Play translation aloud").
 */
export async function interpretSegment(
  audioPcm16khz: ArrayBuffer,
  meetingContext?: string | null,
  termLock?: TermLockMap,
  recentContext?: RecentContextPair[],
  wantTts = false,
  englishTranscribeOnly = false,
): Promise<InterpretResult> {
  const packed = encodePcm16ToImaAdpcm(audioPcm16khz);
  const packedBuffer = packed.bytes.buffer.slice(
    packed.bytes.byteOffset,
    packed.bytes.byteOffset + packed.bytes.byteLength,
  ) as ArrayBuffer;
  const body = JSON.stringify({
    audioBase64: arrayBufferToBase64(packedBuffer),
    audioCodec: IMA_ADPCM_CODEC,
    sampleCount: packed.sampleCount,
    sampleRate: 16000,
    meetingContext: capMeetingContext(meetingContext),
    termLock: capTermLock(termLock) ?? {},
    recentContext: (recentContext ?? []).slice(-4),
    mode: englishTranscribeOnly ? 'english_transcribe' : 'segment',
    wantTts,
  });

  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const maxAttempts = 1 + INTERPRET_RETRY_DELAYS_MS.length;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      if (attempt > 0) {
        await delay(INTERPRET_RETRY_DELAYS_MS[attempt - 1]);
      }
      const res = await fetchWithTimeout(
        `${API_BASE}/interpret`,
        { method: 'POST', headers, body },
        FETCH_TIMEOUT_MS.interpretSegment,
      );
      if (!res.ok) {
        await throwApiError(res, `Interpret failed (${res.status})`);
      }
      const data = (await res.json()) as InterpretResult & { seconds_remaining?: number | null };
      notifyBalance(data);
      return data;
    } catch (e) {
      lastError = e;
      if (isNetworkError(e) && attempt < maxAttempts - 1) {
        continue;
      }
      if (attempt === maxAttempts - 1 || !isRetryableInterpretError(e)) {
        throw e;
      }
    }
  }

  throw lastError;
}

export async function interpretSelfSegment(
  audioPcm16khz: ArrayBuffer,
  meetingContext?: string | null,
  translateToBurmese = false,
): Promise<InterpretResult> {
  const packed = encodePcm16ToImaAdpcm(audioPcm16khz);
  const packedBuffer = packed.bytes.buffer.slice(
    packed.bytes.byteOffset,
    packed.bytes.byteOffset + packed.bytes.byteLength,
  ) as ArrayBuffer;
  const body = JSON.stringify({
    audioBase64: arrayBufferToBase64(packedBuffer),
    audioCodec: IMA_ADPCM_CODEC,
    sampleCount: packed.sampleCount,
    sampleRate: 16000,
    meetingContext: capMeetingContext(meetingContext),
    mode: 'english_transcribe',
    channel: 'self',
    translateToBurmese,
    wantTts: false,
  });

  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const maxAttempts = 1 + INTERPRET_RETRY_DELAYS_MS.length;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      if (attempt > 0) {
        await delay(INTERPRET_RETRY_DELAYS_MS[attempt - 1]);
      }
      const res = await fetchWithTimeout(
        `${API_BASE}/interpret`,
        { method: 'POST', headers, body },
        FETCH_TIMEOUT_MS.interpretSegment,
      );
      if (!res.ok) {
        await throwApiError(res, `Self-channel interpret failed (${res.status})`);
      }
      const data = (await res.json()) as InterpretResult & { seconds_remaining?: number | null };
      notifyBalance(data);
      return data;
    } catch (e) {
      lastError = e;
      if (isNetworkError(e) && attempt < maxAttempts - 1) {
        continue;
      }
      if (attempt === maxAttempts - 1 || !isRetryableInterpretError(e)) {
        throw e;
      }
    }
  }

  throw lastError;
}

/** @deprecated Prefer interpretSegment for meetings. */
export async function interpretAudio(
  audioPcm16khz: ArrayBuffer,
  meetingContext?: string | null,
  termLock?: TermLockMap,
  recentContext?: RecentContextPair[],
): Promise<InterpretResult> {
  return interpretSegment(audioPcm16khz, meetingContext, termLock, recentContext);
}

export async function responseTranslate(englishText: string): Promise<ResponseResult> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout(
    `${API_BASE}/response`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: englishText }),
    },
    FETCH_TIMEOUT_MS.default,
  );
  if (!res.ok) {
    await throwApiError(res, 'Response failed');
  }
  const data = (await res.json()) as ResponseResult & { seconds_remaining?: number | null };
  notifyBalance(data);
  return data;
}

export interface TranscriptSegmentInput {
  burmese?: string;
  english: string;
  segmentIndex?: number;
  speaker?: 'them' | 'you' | string;
}

/** POST /functions/v1/clean-and-summarize – structured meeting minutes from bilingual transcript. */
export async function generateMeetingMinutes(
  transcript: string,
  meetingContext?: string | null,
  segments?: TranscriptSegmentInput[],
  attendanceBlock?: string,
): Promise<MeetingMinutesResult> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout(
    `${API_BASE}/clean-and-summarize`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        transcript,
        meetingContext: meetingContext ?? null,
        segments: segments ?? null,
        attendanceBlock: attendanceBlock ?? null,
      }),
    },
    FETCH_TIMEOUT_MS.meetingMinutes,
  );
  if (!res.ok) {
    await throwApiError(res, 'Meeting minutes failed');
  }
  const data = (await res.json()) as MeetingMinutesResult & { seconds_remaining?: number | null };
  notifyBalance(data);
  return normalizeMinutes(data);
}

/** Same function, transcript mode: the whole meeting edited into readable text by topic and speaker. */
export async function generateReadableTranscript(
  segments: TranscriptSegmentInput[],
  meetingContext?: string | null,
): Promise<TranscriptSection[]> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout(
    `${API_BASE}/clean-and-summarize`,
    { method: 'POST', headers, body: JSON.stringify({ mode: 'transcript', segments, meetingContext: meetingContext ?? null }) },
    FETCH_TIMEOUT_MS.meetingMinutes,
  );
  if (!res.ok) await throwApiError(res, 'Transcript failed');
  const data = (await res.json()) as { sections?: TranscriptSection[]; seconds_remaining?: number | null };
  notifyBalance(data);
  if (!Array.isArray(data.sections) || data.sections.length === 0) throw new Error('Transcript failed');
  return data.sections;
}

/** @deprecated Use generateMeetingMinutes */
export async function cleanAndSummarize(
  transcript: string,
  meetingContext?: string | null,
): Promise<CleanSummarizeResult> {
  return generateMeetingMinutes(transcript, meetingContext);
}

function formatActionItemLabel(item: ActionItem): string {
  const base = item.owner ? `${item.owner} — ${item.task}` : item.task;
  return item.due ? `${base} (${item.due})` : base;
}

export function normalizeMinutes(data: Partial<MeetingMinutesResult>): MeetingMinutesResult {
  const chronologicalRecord =
    (data.chronologicalRecord ?? data.cleanedTranscript ?? '').trim();
  const executiveSummary = (data.executiveSummary ?? data.summary ?? '').trim();
  const decisions = Array.isArray(data.decisions) ? data.decisions.map(String) : [];

  const rawActions =
    Array.isArray(data.actionItemsDetailed) && data.actionItemsDetailed.length > 0
      ? data.actionItemsDetailed
      : Array.isArray(data.actionItems)
        ? data.actionItems
        : [];
  const actionItemsDetailed: ActionItem[] = [];
  for (const raw of rawActions) {
    if (typeof raw === 'string') {
      const task = raw.trim();
      if (task) actionItemsDetailed.push({ task });
    } else if (raw && typeof raw === 'object') {
      const obj = raw as Partial<ActionItem>;
      const task = typeof obj.task === 'string' ? obj.task.trim() : '';
      if (!task) continue;
      actionItemsDetailed.push({
        task,
        ...(typeof obj.owner === 'string' && obj.owner.trim() ? { owner: obj.owner.trim() } : {}),
        ...(typeof obj.due === 'string' && obj.due.trim() ? { due: obj.due.trim() } : {}),
      });
    }
  }
  const actionItems =
    Array.isArray(data.actionItems) && data.actionItems.every((x) => typeof x === 'string')
      ? (data.actionItems as string[])
      : actionItemsDetailed.map(formatActionItemLabel);

  const openQuestions = Array.isArray(data.openQuestions) ? data.openQuestions.map(String) : [];
  const keyPoints = Array.isArray(data.keyPoints)
    ? data.keyPoints.map(String)
    : [...decisions, ...actionItems].slice(0, 8);

  return {
    executiveSummary,
    chronologicalRecord,
    decisions,
    actionItems,
    actionItemsDetailed,
    openQuestions,
    cleanedTranscript: chronologicalRecord,
    summary: executiveSummary,
    keyPoints,
    attendanceBlock: typeof data.attendanceBlock === 'string' ? data.attendanceBlock.trim() : undefined,
    ...(data.readableTranscript?.sections?.length ? { readableTranscript: data.readableTranscript } : {}),
  };
}

/** POST /functions/v1/email-minutes – email saved meeting minutes via Resend (free, rate-limited). */
export async function emailMeetingMinutes(opts: {
  meetingId: string;
  recipients: string[];
  note?: string;
  language: 'en' | 'en_my';
}): Promise<{ ok: boolean; sentCount: number; dryRun?: boolean }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout(
    `${API_BASE}/email-minutes`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(opts),
    },
    FETCH_TIMEOUT_MS.default,
  );
  if (!res.ok) {
    await throwApiError(res, 'Could not send minutes email');
  }
  return (await res.json()) as { ok: boolean; sentCount: number; dryRun?: boolean };
}

/**
 * POST /functions/v1/speak – synthesize speech for read-aloud (meeting minutes, scripts).
 * Callers chunk long text client-side; the server caps each request at ~4500 bytes.
 */
export async function speakText(text: string, language: 'en-US' | 'my-MM' = 'en-US'): Promise<string | null> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout(
    `${API_BASE}/speak`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ text, language }),
    },
    FETCH_TIMEOUT_MS.default,
  );
  if (!res.ok) {
    await throwApiError(res, 'Read aloud failed');
  }
  const data = (await res.json()) as { audioBase64?: string | null; seconds_remaining?: number | null };
  notifyBalance(data);
  return data.audioBase64 ?? null;
}

export interface ResponseAudioResult {
  englishText: string;
  burmeseText: string;
  audioBase64: string | null;
}

export async function responseAudio(pcm16khz: ArrayBuffer): Promise<ResponseAudioResult> {
  const headers = await authHeaders({ 'Content-Type': 'application/octet-stream' });
  const res = await fetchWithTimeout(
    `${API_BASE}/response-audio`,
    {
      method: 'POST',
      headers,
      body: pcm16khz.slice(0),
    },
    FETCH_TIMEOUT_MS.default,
  );
  if (!res.ok) {
    await throwApiError(res, 'Response audio failed');
  }
  const data = (await res.json()) as ResponseAudioResult & { seconds_remaining?: number | null };
  notifyBalance(data);
  return data;
}

export async function translateDocumentPage(
  imageBase64: string,
  mime: string,
  accessToken: string,
): Promise<{
  printed_page_number: number | null;
  blocks: Array<{ type: 'heading' | 'item' | 'text'; number: string; burmese: string; english: string }>;
  seconds_remaining?: number | null;
}> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' }, accessToken);
  const res = await fetchWithTimeout(
    `${API_BASE}/translate-document-page`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ image_base64: imageBase64, mime }),
    },
    FETCH_TIMEOUT_MS.interpretSegment,
  );
  if (!res.ok) {
    await throwApiError(res, 'Page translation failed');
  }
  const data = (await res.json()) as {
    printed_page_number: number | null;
    blocks: Array<{ type: 'heading' | 'item' | 'text'; number: string; burmese: string; english: string }>;
    seconds_remaining?: number | null;
  };
  notifyBalance(data);
  return data;
}

export async function translateDocumentSummary(
  englishText: string,
  accessToken: string,
): Promise<{
  title: string;
  from: string;
  what_it_is: string;
  main_points: string[];
  what_it_means: string;
  actions_deadlines: string;
  check_with_official: string;
}> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' }, accessToken);
  const res = await fetchWithTimeout(
    `${API_BASE}/translate-document-summary`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ english_text: englishText }),
    },
    FETCH_TIMEOUT_MS.meetingMinutes,
  );
  if (!res.ok) {
    await throwApiError(res, 'Document summary failed');
  }
  return res.json();
}
