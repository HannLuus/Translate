import { corsHeaders } from './cors.ts';
import {
  getBalanceSeconds,
  isOwner,
  loginRequiredResponse,
  noBalanceResponse,
  type BillingContext,
} from './billing.ts';
import { BOT_RELAY_SECRET_HEADER, isBotRelayAuthorized } from './botMeetings.ts';
import { setCurrentUsageUserId } from './usage.ts';

const JSON_HEADERS = { ...corsHeaders, 'Content-Type': 'application/json' };

export type BotRelayGate =
  | { kind: 'user' }
  | { kind: 'bot'; billing: BillingContext; skipCharge: true }
  | { kind: 'deny'; response: Response };

/**
 * If the relay secret header is present it must match and the body must name the owner.
 * A missing secret keeps today's login check (401).
 */
export async function gateInterpretBotRelay(
  req: Request,
  body: { botUserId?: unknown } | null,
): Promise<BotRelayGate> {
  const header = req.headers.get(BOT_RELAY_SECRET_HEADER) ?? req.headers.get('x-bot-relay-secret');
  if (!header) return { kind: 'user' };

  const secret = Deno.env.get('BOT_RELAY_SECRET');
  if (!isBotRelayAuthorized(header, secret)) {
    return { kind: 'deny', response: loginRequiredResponse() };
  }

  const botUserId = typeof body?.botUserId === 'string' ? body.botUserId.trim() : '';
  if (!botUserId) {
    return {
      kind: 'deny',
      response: new Response(JSON.stringify({ error: 'login_required' }), {
        status: 401,
        headers: JSON_HEADERS,
      }),
    };
  }

  setCurrentUsageUserId(botUserId);
  const owner = await isOwner(botUserId);
  if (owner) {
    return {
      kind: 'bot',
      skipCharge: true,
      billing: { user: { id: botUserId }, owner: true, secondsRemaining: null },
    };
  }

  const bal = await getBalanceSeconds(botUserId);
  if (bal <= 0) {
    return { kind: 'deny', response: noBalanceResponse() };
  }
  return {
    kind: 'bot',
    skipCharge: true,
    billing: { user: { id: botUserId }, owner: false, secondsRemaining: bal },
  };
}
