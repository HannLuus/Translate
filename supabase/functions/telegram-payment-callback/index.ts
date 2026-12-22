import { activateHourGrant } from '../_shared/activateGrant.ts';
import { getPackById } from '../_shared/bookingPricing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import {
  sendCompanyTrialApprovedEmail,
  sendCompanyTrialRejectedEmail,
  sendRejectionEmail,
  verifyTelegramCallback,
} from '../_shared/notify.ts';
import { rest } from '../_shared/supabaseAuth.ts';
import { grantTrialIfEligible } from '../_shared/trial.ts';

async function answerCallback(botToken: string, callbackQueryId: string, text: string) {
  if (!botToken) return;
  await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text, show_alert: false }),
  });
}

async function editMessageAppend(
  botToken: string,
  chatId: string | number,
  messageId: number,
  prevText: string,
  suffix: string,
  isCaption = false,
) {
  if (!botToken) return;
  const endpoint = isCaption ? 'editMessageCaption' : 'editMessageText';
  const body = isCaption
    ? { chat_id: chatId, message_id: messageId, caption: `${prevText}\n\n${suffix}` }
    : { chat_id: chatId, message_id: messageId, text: `${prevText}\n\n${suffix}` };
  await fetch(`https://api.telegram.org/bot${botToken}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}


const APP_ORIGIN = Deno.env.get('APP_PUBLIC_URL') ?? 'https://meetings.vetrojunction.com';

function htmlPage(title: string, inner: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 20px;color:#1f2937}h1{font-size:22px}button{font-size:18px;padding:14px 22px;border:0;border-radius:10px;color:#fff;cursor:pointer;margin:6px 0;width:100%}.c{background:#16a34a}.r{background:#dc2626}p{line-height:1.5}</style></head><body>${inner}</body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Link-button mode: works with ANY bot (no webhook needed). GET shows a page, POST does the action. */
async function handleLinkMode(req: Request): Promise<Response | null> {
  const url = new URL(req.url);
  let token = url.searchParams.get('t');
  const isForm = (req.headers.get('content-type') ?? '').includes('application/x-www-form-urlencoded');
  if (req.method === 'POST' && isForm) {
    const form = new URLSearchParams(await req.text());
    token = form.get('t');
  } else if (req.method !== 'GET' || !token) {
    return null;
  }
  const verified = await verifyTelegramCallback(token ?? '');
  if (!verified.valid || !verified.grantId || !verified.action) {
    return htmlPage('Invalid link', '<h1>This link is not valid.</h1>', 403);
  }
  if (verified.action === 'ta' || verified.action === 'tr') {
    const tRes = await rest(
      `company_trials?id=eq.${verified.grantId}&select=id,status,user_id,user_email,company_name,reg_no_raw,phone_raw`,
    );
    const tRow = tRes.ok ? ((await tRes.json()) as Record<string, unknown>[])[0] : undefined;
    if (!tRow) return htmlPage('Not found', '<h1>Company trial request not found.</h1>', 404);
    const summary = `<p><b>${esc(tRow.company_name)}</b><br>Reg #: ${esc(tRow.reg_no_raw)} · Phone: ${esc(tRow.phone_raw)}<br>${esc(tRow.user_email)}<br>Status now: <b>${esc(tRow.status)}</b></p>`;
    const verb = verified.action === 'ta' ? 'Approve company trial' : 'Reject company trial';
    if (req.method === 'GET') {
      if (tRow.status !== 'pending') {
        return htmlPage('Already handled', `<h1>Already handled</h1>${summary}<p><a href="${APP_ORIGIN}">Open the app</a></p>`);
      }
      const cls = verified.action === 'ta' ? 'c' : 'r';
      return htmlPage(verb, `<h1>${verb}?</h1>${summary}
<p>${verified.action === 'ta' ? 'This will grant 30 free minutes and email the user.' : 'The user will be emailed that their company could not be verified.'}</p>
<form method="post"><input type="hidden" name="t" value="${esc(token)}"><button class="${cls}" type="submit">${verified.action === 'ta' ? '✅ Yes, approve 30 free minutes' : '❌ Yes, reject'}</button></form>`);
    }
    const result = await performCompanyTrialAction(verified.grantId, verified.action);
    return htmlPage(result.ok ? 'Done' : 'Problem', `<h1>${result.ok ? (verified.action === 'ta' ? '✅ Approved' : '❌ Rejected') : 'Could not complete'}</h1><p>${esc(result.label)}</p>${summary}`, result.ok ? 200 : 409);
  }
  const gRes = await rest(
    `hour_grants?id=eq.${verified.grantId}&select=id,status,user_email,amount_value,amount_currency,hours_purchased,reference_code`,
  );
  const g = gRes.ok ? ((await gRes.json()) as Record<string, unknown>[])[0] : undefined;
  if (!g) return htmlPage('Not found', '<h1>Booking not found.</h1>', 404);
  const summary = `<p><b>${esc(g.user_email)}</b><br>${esc(Number(g.amount_value).toLocaleString('en-US'))} ${esc(g.amount_currency)} · ${esc(g.hours_purchased)} h · ref ${esc(g.reference_code)}<br>Status now: <b>${esc(g.status)}</b></p>`;
  const verb = verified.action === 'c' ? 'Confirm payment' : 'Reject payment';
  if (req.method === 'GET') {
    if (g.status !== 'pending') {
      return htmlPage('Already handled', `<h1>Already handled</h1>${summary}<p><a href="${APP_ORIGIN}">Open the app</a></p>`);
    }
    const cls = verified.action === 'c' ? 'c' : 'r';
    return htmlPage(verb, `<h1>${verb}?</h1>${summary}
<p>${verified.action === 'c' ? 'Only confirm if the money is really in Thuzar\'s account.' : 'The customer will get an email that the payment could not be verified.'}</p>
<form method="post"><input type="hidden" name="t" value="${esc(token)}"><button class="${cls}" type="submit">${verified.action === 'c' ? '✅ Yes, money received — add the hours' : '❌ Yes, reject'}</button></form>`);
  }
  const result = await performAction(verified.grantId, verified.action as 'c' | 'r');
  return htmlPage(result.ok ? 'Done' : 'Problem', `<h1>${result.ok ? (verified.action === 'c' ? '✅ Confirmed' : '❌ Rejected') : 'Could not complete'}</h1><p>${esc(result.label)}</p>${summary}`, result.ok ? 200 : 409);
}

async function performAction(grantId: string, action: 'c' | 'r'): Promise<{ ok: boolean; label: string }> {
  if (action === 'c') {
    const res = await activateHourGrant({ grantId, source: 'telegram_link' });
    if (!res.ok) return { ok: false, label: res.error ?? 'Could not confirm' };
    return { ok: true, label: res.alreadyActive ? 'Already confirmed.' : 'Hours added and receipt emailed to the customer.' };
  }
  const reason = 'Payment not received or could not be verified.';
  const patch = await rest(
    `hour_grants?id=eq.${grantId}&status=eq.pending&payment_method=eq.myanmar_qr`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: 'rejected', rejected_reason: reason, rejected_at: new Date().toISOString() }),
      prefer: 'return=representation',
    },
  );
  const rows = patch.ok ? ((await patch.json()) as { user_email?: string | null; pack_id?: string | null; hours_purchased: number; amount_value: number; reference_code?: string | null }[]) : [];
  const grant = rows[0];
  if (!grant) return { ok: false, label: 'Pending booking not found (maybe already handled).' };
  if (grant.user_email) {
    const pack = getPackById(grant.pack_id);
    await sendRejectionEmail({
      to: grant.user_email,
      packLabel: pack ? pack.label : `${Number(grant.hours_purchased)} hour(s)`,
      amountKyat: Number(grant.amount_value),
      referenceCode: grant.reference_code,
      reason,
    });
  }
  return { ok: true, label: 'Rejected and the customer was emailed.' };
}

async function performCompanyTrialAction(
  trialId: string,
  action: 'ta' | 'tr',
): Promise<{ ok: boolean; label: string; alreadyHandled?: boolean }> {
  const res = await rest(
    `company_trials?id=eq.${trialId}&select=id,status,user_id,user_email,company_name`,
  );
  const rows = res.ok
    ? ((await res.json()) as Array<{
        id: string;
        status: string;
        user_id: string;
        user_email?: string | null;
        company_name: string;
      }>)
    : [];
  const trial = rows[0];
  if (!trial) return { ok: false, label: 'Company trial request not found.' };

  if (action === 'ta') {
    if (trial.status === 'approved') {
      return { ok: true, alreadyHandled: true, label: 'Already approved.' };
    }
    if (trial.status !== 'pending') {
      return { ok: false, label: `Already ${trial.status}.` };
    }
    const granted = await grantTrialIfEligible(trial.user_id, trial.user_email ?? undefined);
    if (!granted.granted && granted.reason !== 'already_claimed') {
      return { ok: false, label: `Could not grant trial (${granted.reason ?? 'error'}).` };
    }
    await rest(`company_trials?id=eq.${trialId}&status=eq.pending`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'approved',
        decided_at: new Date().toISOString(),
        decided_reason: 'Approved by owner via Telegram',
      }),
    });
    if (trial.user_email) {
      await sendCompanyTrialApprovedEmail({
        to: trial.user_email,
        companyName: trial.company_name,
      });
    }
    return { ok: true, label: 'Approved! 30 free minutes added and user emailed.' };
  }

  if (trial.status !== 'pending') {
    return { ok: false, label: `Already ${trial.status}.` };
  }
  await rest(`company_trials?id=eq.${trialId}&status=eq.pending`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'rejected',
      decided_at: new Date().toISOString(),
      decided_reason: 'Rejected by owner via Telegram',
    }),
  });
  if (trial.user_email) {
    await sendCompanyTrialRejectedEmail({
      to: trial.user_email,
      companyName: trial.company_name,
    });
  }
  return { ok: true, label: 'Rejected and user emailed.' };
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  const link = await handleLinkMode(req);
  if (link) return link;
  if (req.method !== 'POST') {
    return new Response('POST only', { status: 405, headers: corsHeaders });
  }

  const update = (await req.json()) as {
    callback_query?: {
      id: string;
      data?: string;
      from?: { id: number };
      message?: { message_id: number; chat?: { id: number }; text?: string; caption?: string };
    };
  };

  const cq = update.callback_query;
  if (!cq?.data) {
    return new Response(JSON.stringify({ ok: true, ignored: 'no callback_query' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const ownerChatId = Deno.env.get('OWNER_TELEGRAM_CHAT_ID')?.trim();
  const incomingChatId = String(cq.message?.chat?.id ?? cq.from?.id ?? '');
  if (!ownerChatId || incomingChatId !== ownerChatId) {
    return new Response(JSON.stringify({ error: 'Unauthorized chat' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const verified = await verifyTelegramCallback(cq.data);
  if (!verified.valid || !verified.grantId || !verified.action) {
    return new Response(JSON.stringify({ error: 'Invalid callback token' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
  const dryRun = Deno.env.get('NOTIFY_DRY_RUN') === 'true';

  if (verified.action === 'ta' || verified.action === 'tr') {
    const res = await performCompanyTrialAction(verified.grantId, verified.action);
    if (!res.ok) {
      if (!dryRun) await answerCallback(botToken, cq.id, res.label);
      return new Response(JSON.stringify({ ok: false, error: res.label }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!dryRun && cq.message?.chat?.id && cq.message?.message_id) {
      await answerCallback(botToken, cq.id, res.label);
      await editMessageAppend(
        botToken,
        cq.message.chat.id,
        cq.message.message_id,
        cq.message.caption ?? cq.message.text ?? '',
        verified.action === 'ta' ? '✅ Approved via Telegram' : '❌ Rejected via Telegram',
        Boolean(cq.message.caption && !cq.message.text),
      );
    }
    return new Response(
      JSON.stringify({ ok: true, action: verified.action === 'ta' ? 'trial_approve' : 'trial_reject' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  if (verified.action === 'c') {
    const res = await activateHourGrant({
      grantId: verified.grantId,
      source: 'telegram_callback',
    });
    if (!res.ok) {
      if (!dryRun) await answerCallback(botToken, cq.id, res.error ?? 'Could not confirm');
      return new Response(JSON.stringify({ ok: false, error: res.error }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const label = res.alreadyActive ? 'Already confirmed.' : 'Confirmed! Hours added & receipt emailed.';
    if (!dryRun && cq.message?.chat?.id && cq.message?.message_id) {
      await answerCallback(botToken, cq.id, label);
      await editMessageAppend(
        botToken,
        cq.message.chat.id,
        cq.message.message_id,
        cq.message.caption ?? cq.message.text ?? '',
        '✅ Confirmed via Telegram',
        Boolean(cq.message.caption && !cq.message.text),
      );
    }
    return new Response(JSON.stringify({ ok: true, action: 'confirm', already_active: Boolean(res.alreadyActive) }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Reject action
  const reason = 'Payment not received or could not be verified.';
  const patch = await rest(
    `hour_grants?id=eq.${verified.grantId}&status=eq.pending&payment_method=eq.myanmar_qr`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'rejected',
        rejected_reason: reason,
        rejected_at: new Date().toISOString(),
      }),
      prefer: 'return=representation',
    },
  );
  const rows = patch.ok
    ? ((await patch.json()) as {
        id: string;
        user_email?: string | null;
        pack_id?: string | null;
        hours_purchased: number;
        amount_value: number;
        reference_code?: string | null;
      }[])
    : [];
  const grant = rows[0];
  if (!grant) {
    if (!dryRun) await answerCallback(botToken, cq.id, 'Pending booking not found.');
    return new Response(JSON.stringify({ ok: false, error: 'Pending booking not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (grant.user_email) {
    const pack = getPackById(grant.pack_id);
    await sendRejectionEmail({
      to: grant.user_email,
      packLabel: pack ? pack.label : `${Number(grant.hours_purchased)} hour(s)`,
      amountKyat: Number(grant.amount_value),
      referenceCode: grant.reference_code,
      reason,
    });
  }

  if (!dryRun && cq.message?.chat?.id && cq.message?.message_id) {
    await answerCallback(botToken, cq.id, 'Rejected & user emailed.');
    await editMessageAppend(
      botToken,
      cq.message.chat.id,
      cq.message.message_id,
      cq.message.caption ?? cq.message.text ?? '',
      '❌ Rejected via Telegram',
      Boolean(cq.message.caption && !cq.message.text),
    );
  }

  return new Response(JSON.stringify({ ok: true, action: 'reject' }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
