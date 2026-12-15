import { activateHourGrant } from '../_shared/activateGrant.ts';
import { getPackById } from '../_shared/bookingPricing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { sendRejectionEmail, verifyTelegramCallback } from '../_shared/notify.ts';
import { rest } from '../_shared/supabaseAuth.ts';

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
) {
  if (!botToken) return;
  await fetch(`https://api.telegram.org/bot${botToken}/editMessageText`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      text: `${prevText}\n\n${suffix}`,
    }),
  });
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') {
    return new Response('POST only', { status: 405, headers: corsHeaders });
  }

  const update = (await req.json()) as {
    callback_query?: {
      id: string;
      data?: string;
      from?: { id: number };
      message?: { message_id: number; chat?: { id: number }; text?: string };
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
        cq.message.text ?? '',
        '✅ Confirmed via Telegram',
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
      cq.message.text ?? '',
      '❌ Rejected via Telegram',
    );
  }

  return new Response(JSON.stringify({ ok: true, action: 'reject' }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
