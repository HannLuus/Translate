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

export type TelegramCallbackAction = 'c' | 'r' | 'ta' | 'tr';

export async function signTelegramCallback(action: TelegramCallbackAction, grantId: string): Promise<string> {
  const sig = await hmacHex16(`${action}:${grantId}`);
  return `${action}:${grantId}:${sig}`;
}

export async function verifyTelegramCallback(
  data: string,
): Promise<{ valid: boolean; action?: TelegramCallbackAction; grantId?: string }> {
  const parts = data.split(':');
  if (parts.length !== 3) return { valid: false };
  const [action, grantId, sig] = parts;
  if (action !== 'c' && action !== 'r' && action !== 'ta' && action !== 'tr') return { valid: false };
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
export async function confirmRejectButtons(
  grantId: string,
  confirmLabel = '✅ Confirm',
  actions: [TelegramCallbackAction, TelegramCallbackAction] = ['c', 'r'],
): Promise<InlineButton[][]> {
  const c = await signTelegramCallback(actions[0], grantId);
  const r = await signTelegramCallback(actions[1], grantId);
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
  proofPath?: string | null;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const caption = formatPendingMyanmarTelegramText(opts);
  const buttons = await confirmRejectButtons(opts.grantId, '✅ Approve');
  const chatId = getEnv('OWNER_TELEGRAM_CHAT_ID') ?? '';
  const botToken = getEnv('TELEGRAM_BOT_TOKEN') ?? '';

  if (opts.proofPath) {
    if (isDryRun() || !botToken || !chatId) {
      console.log(
        JSON.stringify({
          event: 'notify_telegram_photo',
          dryRun: true,
          chat_id: chatId || 'dry-run-chat',
          proof_path: opts.proofPath,
          caption,
          reply_markup: { inline_keyboard: buttons },
        }),
      );
      return { ok: true, dryRun: true };
    }

    const supabaseUrl = getEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
    if (supabaseUrl && serviceKey) {
      try {
        const fileRes = await fetch(
          `${supabaseUrl}/storage/v1/object/payment-proofs/${opts.proofPath}`,
          {
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
            },
          },
        );
        if (fileRes.ok) {
          const contentType = fileRes.headers.get('content-type') || '';
          const isPdf = contentType.includes('pdf') || opts.proofPath.toLowerCase().endsWith('.pdf');
          const blob = await fileRes.blob();
          const form = new FormData();
          form.append('chat_id', chatId);
          form.append('caption', caption);
          form.append('reply_markup', JSON.stringify({ inline_keyboard: buttons }));
          const filename = opts.proofPath.split('/').pop() || (isPdf ? 'proof.pdf' : 'proof.jpg');
          form.append(isPdf ? 'document' : 'photo', blob, filename);
          const method = isPdf ? 'sendDocument' : 'sendPhoto';
          const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
            method: 'POST',
            body: form,
          });
          if (tgRes.ok) {
            return { ok: true };
          }
          console.error(`Telegram ${method} failed:`, tgRes.status, await tgRes.text());
        } else {
          console.error('Failed to fetch proof from storage:', fileRes.status);
        }
      } catch (err) {
        console.error('Error sending Telegram proof photo:', err);
      }
    }
  }

  return sendTelegramMessage(caption, buttons);
}

export async function checkAndSend12hPaymentReminders(opts?: {
  now?: Date;
  supabaseUrl?: string;
  serviceRoleKey?: string;
}): Promise<{ checked: number; reminded: number }> {
  const supabaseUrl = (opts?.supabaseUrl ?? getEnv('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  const serviceKey = opts?.serviceRoleKey ?? getEnv('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceKey) return { checked: 0, reminded: 0 };

  const now = opts?.now ?? new Date();
  const cutoffIso = new Date(now.getTime() - 12 * 3600 * 1000).toISOString();

  const res = await fetch(
    `${supabaseUrl}/rest/v1/hour_grants?payment_method=eq.myanmar_qr&status=eq.pending&proof_path=not.is.null&reminder_12h_sent_at=is.null&select=id,user_id,user_email,hours_purchased,amount_value,reference_code,proof_submitted_at,created_at`,
    {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    },
  );
  if (!res.ok) return { checked: 0, reminded: 0 };

  const rows = (await res.json()) as Array<{
    id: string;
    user_id: string;
    user_email?: string | null;
    hours_purchased: number;
    amount_value: number;
    reference_code?: string | null;
    proof_submitted_at?: string | null;
    created_at: string;
  }>;

  let reminded = 0;
  for (const row of rows) {
    const submittedAt = row.proof_submitted_at ?? row.created_at;
    if (!submittedAt || submittedAt > cutoffIso) continue;

    const amt = Math.round(Number(row.amount_value)).toLocaleString('en-US');
    const ref = row.reference_code ?? row.id.slice(0, 8).toUpperCase();
    const who = row.user_email ?? row.user_id;
    const text =
      `⏰ Reminder (waiting 12h+): ${who} paid ${amt} Ks for ${Number(row.hours_purchased)} h ` +
      `(ref ${ref}). Please Approve or Reject.`;
    const buttons = await confirmRejectButtons(row.id, '✅ Approve');
    const sent = await sendTelegramMessage(text, buttons);
    if (sent.ok) {
      await fetch(`${supabaseUrl}/rest/v1/hour_grants?id=eq.${row.id}`, {
        method: 'PATCH',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reminder_12h_sent_at: now.toISOString() }),
      }).catch(() => {});
      reminded++;
    }
  }

  return { checked: rows.length, reminded };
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

  const appUrl = getEnv('APP_PUBLIC_URL') ?? 'https://meetings.vetrojunction.com';
  const hoursStr = String(opts.hoursAdded);

  const lines = [
    `Your ${hoursStr} hours are added. Valid until ${expiryStr}. Open the app: ${appUrl}`,
    `သင့်အကောင့်သို့ ${hoursStr} နာရီ ထည့်သွင်းပြီးပါပြီ။ ${expiryStr} အထိ အသုံးပြုနိုင်ပါသည်။ အက်ပ်ကိုဖွင့်ရန်: ${appUrl}`,
    ``,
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
    subject: `Your ${hoursStr} hours are added — Myanmar Meeting Assistant`,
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
  const refEn = opts.referenceCode ? ` (ref ${opts.referenceCode})` : '';
  const refMy = opts.referenceCode ? ` (Ref ${opts.referenceCode})` : '';
  const lines = [
    `We could not match your payment of ${amt}${refEn}. Please reply to this email or contact us with the transaction ID.`,
    ``,
    `သင်ပေးပို့ထားသော ${amt}${refMy} ငွေလွှဲမှုကို စစ်ဆေးတွေ့ရှိခြင်းမရှိပါ။ ကျေးဇူးပြု၍ ဤအီးမေးလ်သို့ ပြန်စာပို့ပါ သို့မဟုတ် ငွေလွှဲ Transaction ID ဖြင့် ကျွန်ုပ်တို့ထံ ဆက်သွယ်ပါ။`,
    ``,
    `Pack: ${opts.packLabel}`,
    `Reason: ${opts.reason}`,
    `Contact: support@vetrojunction.co.za`,
  ];

  return sendEmail({
    to: opts.to,
    subject: `Payment not confirmed${opts.referenceCode ? ` (${opts.referenceCode})` : ''} — Myanmar Meeting Assistant`,
    text: lines.join('\n'),
  });
}

export async function sendPendingCompanyTrialTelegram(opts: {
  trialId: string;
  email: string;
  companyName: string;
  regNoRaw: string;
  phoneRaw: string;
  userRole: string;
  reason: string;
  certPath: string;
  aiResult?: {
    is_dica_certificate?: boolean;
    company_name_en?: string;
    registration_number?: string;
    confidence?: number;
    reasons?: string[];
  } | null;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const aiLine = opts.aiResult
    ? `AI: ${opts.aiResult.is_dica_certificate ? 'DICA cert' : 'NOT DICA'} (${Math.round((opts.aiResult.confidence ?? 0) * 100)}%) · "${opts.aiResult.company_name_en || '-'}" · #${opts.aiResult.registration_number || '-'}`
    : 'AI: unavailable';
  const caption = [
    `🏢 Company trial check: ${opts.companyName}`,
    `Reg #: ${opts.regNoRaw} · Phone: ${opts.phoneRaw}`,
    `Role: ${opts.userRole} · User: ${opts.email}`,
    aiLine,
    `Reason: ${opts.reason}`,
  ].join('\n');
  const buttons = await confirmRejectButtons(opts.trialId, '✅ Approve', ['ta', 'tr']);
  const chatId = getEnv('OWNER_TELEGRAM_CHAT_ID') ?? '';
  const botToken = getEnv('TELEGRAM_BOT_TOKEN') ?? '';

  if (opts.certPath) {
    if (isDryRun() || !botToken || !chatId) {
      console.log(
        JSON.stringify({
          event: 'notify_telegram_company_trial',
          dryRun: true,
          chat_id: chatId || 'dry-run-chat',
          cert_path: opts.certPath,
          caption,
          reply_markup: { inline_keyboard: buttons },
        }),
      );
      return { ok: true, dryRun: true };
    }

    const supabaseUrl = getEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
    if (supabaseUrl && serviceKey) {
      try {
        const fileRes = await fetch(
          `${supabaseUrl}/storage/v1/object/company-certificates/${opts.certPath}`,
          {
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
            },
          },
        );
        if (fileRes.ok) {
          const contentType = fileRes.headers.get('content-type') || '';
          const isPdf = contentType.includes('pdf') || opts.certPath.toLowerCase().endsWith('.pdf');
          const blob = await fileRes.blob();
          const form = new FormData();
          form.append('chat_id', chatId);
          form.append('caption', caption.slice(0, 1024));
          form.append('reply_markup', JSON.stringify({ inline_keyboard: buttons }));
          const filename = opts.certPath.split('/').pop() || (isPdf ? 'certificate.pdf' : 'certificate.jpg');
          form.append(isPdf ? 'document' : 'photo', blob, filename);
          const method = isPdf ? 'sendDocument' : 'sendPhoto';
          const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
            method: 'POST',
            body: form,
          });
          if (tgRes.ok) return { ok: true };
          console.error(`Telegram ${method} failed:`, tgRes.status, await tgRes.text());
        }
      } catch (err) {
        console.error('Error sending Telegram company certificate:', err);
      }
    }
  }

  return sendTelegramMessage(caption, buttons);
}

export async function sendCompanyTrialApprovedEmail(opts: {
  to: string;
  companyName: string;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const appUrl = getEnv('APP_PUBLIC_URL') ?? 'https://meetings.vetrojunction.com';
  const lines = [
    `Your 30 free minutes are ready.`,
    ``,
    `Company verified: ${opts.companyName}`,
    `Open the app to start your meeting or translate documents: ${appUrl}`,
    ``,
    `သင့်ကုမ္ပဏီ (${opts.companyName}) ကို အတည်ပြုပြီးပါပြီ။ မိနစ် ၃၀ အခမဲ့ စတင်အသုံးပြုနိုင်ပါပြီ: ${appUrl}`,
  ];
  return sendEmail({
    to: opts.to,
    subject: 'Your 30 free minutes are ready — Myanmar Meeting Assistant',
    text: lines.join('\n'),
  });
}

export async function sendCompanyTrialRejectedEmail(opts: {
  to: string;
  companyName: string;
}): Promise<{ ok: boolean; dryRun?: boolean; error?: string }> {
  const appUrl = getEnv('APP_PUBLIC_URL') ?? 'https://meetings.vetrojunction.com';
  const lines = [
    `We could not verify your company (${opts.companyName}). You can still buy hours in the app: ${appUrl}`,
    ``,
    `သင့်ကုမ္ပဏီ (${opts.companyName}) ကို အတည်ပြုနိုင်ခြင်း မရှိပါ။ အက်ပ်အတွင်း နာရီများ ဝယ်ယူအသုံးပြုနိုင်ပါသေးသည်: ${appUrl}`,
    ``,
    `Need help? Email support@vetrojunction.co.za`,
  ];
  return sendEmail({
    to: opts.to,
    subject: 'Company verification update — Myanmar Meeting Assistant',
    text: lines.join('\n'),
  });
}
