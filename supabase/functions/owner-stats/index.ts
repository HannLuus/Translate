import { isOwner, requireUser } from '../_shared/billing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { maybeSendElevenLabsLowCreditAlert } from '../_shared/notify.ts';
import { rest, serviceClient } from '../_shared/supabaseAuth.ts';

const JSON_HEADERS = { ...corsHeaders, 'Content-Type': 'application/json' };

type UsersRow = {
  total_users: number;
  new_this_week: number;
  trial_users: number;
  paid_users: number;
  pending_myanmar_count: number;
};

type MoneyRow = {
  payment_method: string;
  amount_currency: string;
  hours_sold: number;
  revenue: number;
  order_count: number;
};

type DailyUsageRow = {
  day: string;
  meeting_hours: number;
  segments: number;
};

type TopUserRow = {
  user_id: string;
  email: string;
  minutes_used: number;
};

type CostRow = {
  elevenlabs_seconds: number;
  elevenlabs_credits: number;
  google_speech_seconds: number;
  gemini_in_tokens: number;
  gemini_out_tokens: number;
  gemini_thinking_tokens: number;
  meeting_seconds: number;
};

function parsePlanCredits(): number {
  const raw = Number(Deno.env.get('ELEVENLABS_PLAN_CREDITS') ?? 30000);
  return Number.isFinite(raw) && raw > 0 ? raw : 30000;
}

export async function handleOwnerStats(req: Request): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'GET only' }), {
      status: 405,
      headers: JSON_HEADERS,
    });
  }

  const auth = await requireUser(req);
  if ('response' in auth) return auth.response;

  const owner = await isOwner(auth.user.id);
  if (!owner) {
    return new Response(JSON.stringify({ error: 'Owner only' }), {
      status: 403,
      headers: JSON_HEADERS,
    });
  }

  const [usersRes, moneyRes, dailyRes, topRes, costRes, companyTrialsRes] = await Promise.all([
    rest('owner_stats_users?limit=1'),
    rest('owner_stats_money_monthly'),
    rest('owner_stats_daily_usage'),
    rest('owner_stats_top_users'),
    rest('owner_stats_cost_monthly?limit=1'),
    rest('owner_stats_company_trials'),
  ]);

  for (const r of [usersRes, moneyRes, dailyRes, topRes, costRes]) {
    if (!r.ok) {
      return new Response(JSON.stringify({ error: await r.text() }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }
  }

  const usersArr = (await usersRes.json()) as UsersRow[];
  const moneyRows = (await moneyRes.json()) as MoneyRow[];
  const dailyRows = (await dailyRes.json()) as DailyUsageRow[];
  const topRows = (await topRes.json()) as TopUserRow[];
  const costArr = (await costRes.json()) as CostRow[];
  const companyTrials = companyTrialsRes.ok
    ? ((await companyTrialsRes.json()) as Array<{
        id: string;
        company_name: string;
        reg_no_raw: string;
        reg_no_norm: string;
        status: 'pending' | 'approved' | 'rejected';
        created_at: string;
        decided_at?: string | null;
        minutes_used: number;
      }>)
    : [];

  const users = usersArr[0] ?? {
    total_users: 0,
    new_this_week: 0,
    trial_users: 0,
    paid_users: 0,
    pending_myanmar_count: 0,
  };

  const costRaw = costArr[0] ?? {
    elevenlabs_seconds: 0,
    elevenlabs_credits: 0,
    google_speech_seconds: 0,
    gemini_in_tokens: 0,
    gemini_out_tokens: 0,
    gemini_thinking_tokens: 0,
    meeting_seconds: 0,
  };

  const planCredits = parsePlanCredits();
  const elevenlabsCredits = Number(costRaw.elevenlabs_credits ?? 0);
  const elevenlabsPct = Math.round((elevenlabsCredits / planCredits) * 1000) / 10;
  const elevenlabsWarning = elevenlabsPct >= 80;

  if (elevenlabsWarning) {
    try {
      const { url, key } = serviceClient();
      await maybeSendElevenLabsLowCreditAlert({
        creditsUsed: elevenlabsCredits,
        planCredits,
        supabaseUrl: url,
        serviceRoleKey: key,
      });
    } catch (e) {
      console.warn('[owner-stats] low-credit alert failed:', e);
    }
  }

  const elHours = Number(costRaw.elevenlabs_seconds ?? 0) / 3600;
  const googleHours = Number(costRaw.google_speech_seconds ?? 0) / 3600;
  const meetingHours = Number(costRaw.meeting_seconds ?? 0) / 3600;
  const inTokens = Number(costRaw.gemini_in_tokens ?? 0);
  const outTokens = Number(costRaw.gemini_out_tokens ?? 0);
  const thinkingTokens = Number(costRaw.gemini_thinking_tokens ?? 0);

  const elCostUsd = elHours * 0.65;
  const googleCostUsd = googleHours * 0.96;
  const geminiCostUsd =
    (inTokens / 1_000_000) * 1.25 + ((outTokens + thinkingTokens) / 1_000_000) * 10.0;
  const totalEstimatedCostUsd = Math.round((elCostUsd + googleCostUsd + geminiCostUsd) * 100) / 100;
  const estimatedCostPerHourUsd =
    meetingHours > 0 ? Math.round((totalEstimatedCostUsd / meetingHours) * 100) / 100 : 0;

  return new Response(
    JSON.stringify({
      users,
      money_monthly: moneyRows.map((m) => ({
        payment_method: m.payment_method,
        amount_currency: m.amount_currency,
        hours_sold: Number(m.hours_sold ?? 0),
        revenue: Number(m.revenue ?? 0),
        order_count: Number(m.order_count ?? 0),
      })),
      daily_usage: dailyRows.map((d) => ({
        day: d.day,
        meeting_hours: Number(d.meeting_hours ?? 0),
        segments: Number(d.segments ?? 0),
      })),
      top_users: topRows.map((u) => ({
        user_id: u.user_id,
        email: u.email,
        minutes_used: Number(u.minutes_used ?? 0),
      })),
      cost: {
        elevenlabs_credits_used: elevenlabsCredits,
        elevenlabs_plan_credits: planCredits,
        elevenlabs_pct: elevenlabsPct,
        elevenlabs_warning: elevenlabsWarning,
        meeting_hours_month: Math.round(meetingHours * 100) / 100,
        estimated_cost_usd_month: totalEstimatedCostUsd,
        estimated_cost_per_hour_usd: estimatedCostPerHourUsd,
      },
      company_trials: companyTrials.map((ct) => ({
        id: ct.id,
        company_name: ct.company_name,
        reg_no_raw: ct.reg_no_raw,
        reg_no_norm: ct.reg_no_norm,
        status: ct.status,
        created_at: ct.created_at,
        decided_at: ct.decided_at ?? null,
        minutes_used: Number(ct.minutes_used ?? 0),
      })),
    }),
    { headers: JSON_HEADERS },
  );
}

if (import.meta.main) {
  Deno.serve(handleOwnerStats);
}
