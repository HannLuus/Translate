import { calcDiscountPercent } from './bookingPricing.ts';

type DenoEnvGlobal = { Deno?: { env?: { get(name: string): string | undefined } } };

function getEnv(name: string): string | undefined {
  try {
    return (globalThis as DenoEnvGlobal).Deno?.env?.get(name);
  } catch {
    return undefined;
  }
}

function isDryRun(): boolean {
  return getEnv('NOTIFY_DRY_RUN') === 'true';
}

function callbackSecret(): string {
  return (
    getEnv('TELEGRAM_CALLBACK_SECRET') ||
    getEnv('TELEGRAM_BOT_TOKEN') ||
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    'dev-fallback-secret'
  );
}

async function hmacHex16(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(callbackSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function signTelegramCallback(action: 'c' | 'r', grantId: string): Promise<string> {
  const sig = await hmacHex16(`${action}:${grantId}`);
  return `${action}:${grantId}:${sig}`;
}

export async function verifyTelegramCallback(
  data: string,
): Promise<{ valid: boolean; action?: 'c' | 'r'; grantId?: string }> {
  const parts = data.split(':');
  if (parts.length !== 3) return { valid: false };
  const [action, grantId, sig] = parts;
  if (action !== 'c' && action !== 'r') return { valid: false };
  if (!/^[0-9a-f-]{36}$/i.test(grantId)) return { valid: false };
  const expected = await hmacHex16(`${action}:${grantId}`);
  if (sig !== expected) return { valid: false };
  return { valid: true, action, grantId };
}

export function formatPendingMyanmarTelegramText(opts: {
  email: string;
  amountKyat: number;
  hours: number;
  referenceCode: string;
}): string {
  const amt = Math.round(opts.amountKyat).toLocaleString('en-US');
  return (
    `💰 Meeting Assistant: ${opts.email} paid ${amt} Ks for ${opts.hours} h ` +
    `(ref ${opts.referenceCode}). Confirm in the owner panel.`
  );
}

export function formatAutoConfirmedTelegramText(opts: {
  email: string;
  amountKyat: number;
  hours: number;
}): string {
  const amt = Math.round(opts.amountKyat).toLocaleString('en-US');
  return `✅ Auto-confirmed ${amt} Ks → ${opts.email} ${opts.hours} h`;
}

export function formatElevenLabsLowCreditText(pct: number): string {
  return `Meeting Assistant: ElevenLabs at ${Math.round(pct)} % of the monthly plan — top up before the next big meeting.`;
}

export async function maybeSendElevenLabsLowCreditAlert(opts: {
  creditsUsed: number;
  planCredits: number;
  supabaseUrl: string;
  serviceRoleKey: string;
  now?: Date;
}): Promise<{ alerted: boolean; pct: number }> {
  const pct = opts.planCredits > 0 ? Math.round((opts.creditsUsed / opts.planCredits) * 100) : 0;
  if (pct < 80) return { alerted: false, pct };

  const base = opts.supabaseUrl.replace(/\/+$/, '');
  const monthKey = (opts.now ?? new Date()).toISOString().slice(0, 7);
  const alertKey = `elevenlabs_80pct_${monthKey}`;

  const insertRes = await fetch(`${base}/rest/v1/alerts_sent?on_conflict=alert_key`, {
    method: 'POST',
    headers: {
      apikey: opts.serviceRoleKey,
      Authorization: `Bearer ${opts.serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=ignore-duplicates,return=representation',
    },
    body: JSON.stringify({
      alert_key: alertKey,
      detail: { credits_used: opts.creditsUsed, plan_credits: opts.planCredits, pct },
    }),
  });
  if (!insertRes.ok) {
    console.warn('[notify] alerts_sent insert failed', insertRes.status);
    return { alerted: false, pct };
  }
  const inserted = (await insertRes.json()) as Array<{ alert_key?: string }>;
  if (!Array.isArray(inserted) || inserted.length === 0) {
    return { alerted: false, pct };
  }

  const tg = await sendTelegramMessage(formatElevenLabsLowCreditText(pct));
  if (!tg.ok) {
    await fetch(`${base}/rest/v1/alerts_sent?alert_key=eq.${encodeURIComponent(alertKey)}`, {
      method: 'DELETE',
      headers: {
        apikey: opts.serviceRoleKey,
        Authorization: `Bearer ${opts.serviceRoleKey}`,
      },
    }).catch(() => {});
    return { alerted: false, pct };
  }
  return { alerted: true, pct };
}

export type InlineButton = { text: string; callback_data?: string; url?: string };

export async function sendTelegramMessage(
  text: string,
  inlineButtons?: InlineButton[][],
): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const chatId = getEnv('OWNER_TELEGRAM_CHAT_ID') ?? '';
  const botToken = getEnv('TELEGRAM_BOT_TOKEN') ?? '';
  const payload = {
    chat_id: chatId || 'dry-run-chat',
    text,
    ...(inlineButtons ? { reply_markup: { inline_keyboard: inlineButtons } } : {}),
  };

  if (isDryRun() || !botToken || !chatId) {
    console.log(JSON.stringify({ event: 'notify_telegram', dryRun: true, payload }));
    return { ok: true, dryRun: true };
  }

  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.text();
    console.error('Telegram send failed:', res.status, err);
    return { ok: false, error: err };
  }
  return { ok: true };
}

/** Confirm/Reject buttons: URL buttons by default (any bot), callback buttons if TELEGRAM_BUTTON_MODE=callback. */
export async function confirmRejectButtons(grantId: string, confirmLabel = '✅ Confirm'): Promise<InlineButton[][]> {
  const c = await signTelegramCallback('c', grantId);
  const r = await signTelegramCallback('r', grantId);
  if ((getEnv('TELEGRAM_BUTTON_MODE') ?? 'link') === 'callback') {
    return [[{ text: confirmLabel, callback_data: c }, { text: '❌ Reject', callback_data: r }]];
  }
  const base = `${(getEnv('SUPABASE_PUBLIC_URL') ?? 'https://translate.lucas-dev-server.tech').replace(/\/+$/, '')}/functions/v1/telegram-payment-callback`;
  return [[{ text: confirmLabel, url: `${base}?t=${encodeURIComponent(c)}` }, { text: '❌ Reject', url: `${base}?t=${encodeURIComponent(r)}` }]];
}

export async function sendPendingMyanmarTelegram(opts: {
  grantId: string;
  email: string;
  amountKyat: number;
  hours: number;
  referenceCode: string;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const text = formatPendingMyanmarTelegramText(opts);
  const confirmData = await signTelegramCallback('c', opts.grantId);
  const rejectData = await signTelegramCallback('r', opts.grantId);
  // Default 'link': URL buttons open a confirm page (works with any bot, no webhook).
  // 'callback': needs a dedicated bot whose webhook points at telegram-payment-callback.
  if ((getEnv('TELEGRAM_BUTTON_MODE') ?? 'link') === 'callback') {
    return sendTelegramMessage(text, [
      [
        { text: '✅ Confirm', callback_data: confirmData },
        { text: '❌ Reject', callback_data: rejectData },
      ],
    ]);
  }
  const base = `${(getEnv('SUPABASE_PUBLIC_URL') ?? 'https://translate.lucas-dev-server.tech').replace(/\/+$/, '')}/functions/v1/telegram-payment-callback`;
  return sendTelegramMessage(text, [
    [
      { text: '✅ Confirm', url: `${base}?t=${encodeURIComponent(confirmData)}` },
      { text: '❌ Reject', url: `${base}?t=${encodeURIComponent(rejectData)}` },
    ],
  ]);
}

export async function sendEmail(opts: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  from?: string;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const apiKey = getEnv('RESEND_API_KEY');
  const from = opts.from?.trim() || getEnv('RESEND_FROM_EMAIL') || 'no-reply@lucas-dev-server.tech';

  if (isDryRun() || !apiKey) {
    console.log(
      JSON.stringify({
        event: 'notify_email',
        dryRun: true,
        from,
        to: opts.to,
        subject: opts.subject,
        text: opts.text,
      }),
    );
    return { ok: true, dryRun: true };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [opts.to],
      subject: opts.subject,
      text: opts.text,
      ...(opts.html ? { html: opts.html } : {}),
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    console.error('Resend email failed:', res.status, err);
    return { ok: false, error: err };
  }
  return { ok: true };
}

function formatMoney(currency: string, value: number): string {
  const upper = currency.toUpperCase();
  if (upper === 'MMK') return `${Math.round(value).toLocaleString('en-US')} Ks`;
  if (upper === 'ZAR') return `R${Math.round(value).toLocaleString('en-US')}`;
  return `US$${Number(value).toFixed(2)}`;
}

function methodLabel(method: string, source?: string | null): string {
  if (source === 'kbzpay' || source === 'kbzpay_api') return 'KBZPay';
  if (source === 'wavepay' || source === 'wavepay_api') return 'WavePay';
  if (source === 'mmqr_api') return 'Myanmar QR (MMQR)';
  if (method === 'myanmar_qr') return 'Myanmar QR (KBZPay / WavePay)';
  if (method === 'payfast') return 'PayFast';
  if (method === 'paypal') return 'PayPal';
  return method;
}

export async function sendReceiptEmail(opts: {
  to: string;
  packLabel: string;
  hoursAdded: number;
  amountCurrency: string;
  amountValue: number;
  listAmountValue?: number | null;
  launchOfferApplied?: boolean;
  paymentMethod: string;
  paymentSource?: string | null;
  referenceCode?: string | null;
  newBalanceSeconds: number;
  expiresAtIso: string;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const paidStr = formatMoney(opts.amountCurrency, opts.amountValue);
  let discountLine = '';
  if (
    opts.launchOfferApplied &&
    opts.listAmountValue &&
    opts.listAmountValue > opts.amountValue
  ) {
    const pct = calcDiscountPercent(opts.listAmountValue, opts.amountValue);
    if (pct > 0) {
      discountLine = ` (Launch offer −${pct}%, list ${formatMoney(opts.amountCurrency, opts.listAmountValue)})`;
    }
  }
  const method = methodLabel(opts.paymentMethod, opts.paymentSource);
  const totalMinutes = Math.max(0, Math.round(opts.newBalanceSeconds / 60));
  const balanceHours = (opts.newBalanceSeconds / 3600).toFixed(2).replace(/\.00$/, '');
  const expiryStr = new Date(opts.expiresAtIso).toISOString().slice(0, 10);

  const lines = [
    `Thank you for your purchase on Myanmar Meeting Assistant (by Vetro Junction).`,
    ``,
    `Pack: ${opts.packLabel}`,
    `Amount paid: ${paidStr}${discountLine}`,
    `Payment method: ${method}${opts.referenceCode ? ` (Ref: ${opts.referenceCode})` : ''}`,
    `Hours added: +${opts.hoursAdded} h`,
    `New balance: ${balanceHours} h (${totalMinutes} minutes)`,
    `Expires: ${expiryStr} (valid 12 months)`,
    ``,
    `Refund policy: Unused purchased hours are refundable within 14 days of purchase. Email support@vetrojunction.co.za with your payment reference.`,
  ];

  return sendEmail({
    to: opts.to,
    subject: `Receipt: ${opts.packLabel} — Myanmar Meeting Assistant`,
    text: lines.join('\n'),
  });
}

export async function sendRejectionEmail(opts: {
  to: string;
  packLabel: string;
  amountKyat: number;
  referenceCode?: string | null;
  reason: string;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const amt = `${Math.round(opts.amountKyat).toLocaleString('en-US')} Ks`;
  const lines = [
    `Your Myanmar QR payment for ${opts.packLabel} (${amt}${opts.referenceCode ? `, ref ${opts.referenceCode}` : ''}) could not be confirmed.`,
    ``,
    `Reason: ${opts.reason}`,
    ``,
    `If you believe this is an error, please reply or email support@vetrojunction.co.za with your transfer screenshot and reference code.`,
  ];

  return sendEmail({
    to: opts.to,
    subject: `Payment not confirmed${opts.referenceCode ? ` (${opts.referenceCode})` : ''} — Myanmar Meeting Assistant`,
    text: lines.join('\n'),
  });
}
