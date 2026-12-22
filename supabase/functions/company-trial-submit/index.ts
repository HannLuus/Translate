import { requireUser } from '../_shared/billing.ts';
import {
  ALREADY_USED_MESSAGE,
  CERTIFICATE_PROMPT,
  type CertificateAiResult,
  evaluateCertificateDecision,
  normalizePhone,
  normalizeRegNo,
  sha256HexBytes,
} from '../_shared/companyTrial.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { callGeminiJson } from '../_shared/documentGemini.ts';
import {
  sendCompanyTrialApprovedEmail,
  sendPendingCompanyTrialTelegram,
} from '../_shared/notify.ts';
import { rest, serviceClient } from '../_shared/supabaseAuth.ts';
import { grantTrialIfEligible, isEmailConfirmed, normalizeEmailForTrial } from '../_shared/trial.ts';

const JSON_HEADERS = { ...corsHeaders, 'Content-Type': 'application/json' };
const MAX_CERT_BYTES = 10 * 1024 * 1024;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export type CompanyTrialSubmitDeps = {
  requireUser: typeof requireUser;
  isEmailConfirmed: typeof isEmailConfirmed;
  rest: typeof rest;
  fetchCertificateBytes: (certPath: string) => Promise<{ bytes: Uint8Array; mime: string } | null>;
  callGeminiCert: (base64: string, mime: string) => Promise<Partial<CertificateAiResult> | null>;
  grantTrial: typeof grantTrialIfEligible;
  sendApprovedEmail: typeof sendCompanyTrialApprovedEmail;
  sendPendingTelegram: typeof sendPendingCompanyTrialTelegram;
};

async function defaultFetchCertificateBytes(
  certPath: string,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const { url, key } = serviceClient();
  const res = await fetch(`${url}/storage/v1/object/company-certificates/${certPath}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  const mime =
    res.headers.get('content-type') ||
    (certPath.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
  return { bytes: buf, mime };
}

async function defaultCallGeminiCert(
  base64: string,
  mime: string,
): Promise<Partial<CertificateAiResult> | null> {
  try {
    return await callGeminiJson<Partial<CertificateAiResult>>([
      { text: CERTIFICATE_PROMPT },
      { inline_data: { mime_type: mime, data: base64 } },
    ]);
  } catch (err) {
    console.warn('[company-trial-submit] Gemini check failed:', err);
    return null;
  }
}

const defaultDeps: CompanyTrialSubmitDeps = {
  requireUser,
  isEmailConfirmed,
  rest,
  fetchCertificateBytes: defaultFetchCertificateBytes,
  callGeminiCert: defaultCallGeminiCert,
  grantTrial: grantTrialIfEligible,
  sendApprovedEmail: sendCompanyTrialApprovedEmail,
  sendPendingTelegram: sendPendingCompanyTrialTelegram,
};

export async function handleCompanyTrialSubmit(
  req: Request,
  deps: CompanyTrialSubmitDeps = defaultDeps,
): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'POST only' }, 405);
  }

  const auth = await deps.requireUser(req);
  if ('response' in auth) return auth.response;
  const user = auth.user;

  if (!user.email || !(await deps.isEmailConfirmed(user.id))) {
    return jsonResponse({ error: 'Please confirm your email address first.' }, 403);
  }

  let body: {
    company_name?: unknown;
    reg_no?: unknown;
    phone?: unknown;
    user_role?: unknown;
    cert_path?: unknown;
    confirmed_genuine?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON' }, 400);
  }

  const companyName = typeof body.company_name === 'string' ? body.company_name.trim() : '';
  const regNoRaw = typeof body.reg_no === 'string' ? body.reg_no.trim() : '';
  const phoneRaw = typeof body.phone === 'string' ? body.phone.trim() : '';
  const userRole = typeof body.user_role === 'string' ? body.user_role.trim() : '';
  const certPath = typeof body.cert_path === 'string' ? body.cert_path.trim() : '';

  if (!companyName || !regNoRaw || !phoneRaw || !userRole || !certPath || body.confirmed_genuine !== true) {
    return jsonResponse({ error: 'All fields and confirmation checkbox are required.' }, 400);
  }
  if (!certPath.startsWith(`${user.id}/`)) {
    return jsonResponse({ error: 'Invalid certificate path.' }, 403);
  }

  const regNoNorm = normalizeRegNo(regNoRaw);
  const phoneNorm = normalizePhone(phoneRaw);
  if (!regNoNorm || !phoneNorm) {
    return jsonResponse({ error: 'Please enter a valid registration number and phone number.' }, 400);
  }

  // 1. Existing one-trial-per-email rule (task 03).
  const emailNorm = normalizeEmailForTrial(user.email);
  const emailClaimRes = await deps.rest(
    `trial_claims?email_normalized=eq.${encodeURIComponent(emailNorm)}&select=email_normalized&limit=1`,
  );
  if (emailClaimRes.ok) {
    const claimed = (await emailClaimRes.json()) as Array<{ email_normalized: string }>;
    if (claimed.length > 0) {
      return jsonResponse({ status: 'rejected', error: ALREADY_USED_MESSAGE }, 409);
    }
  }

  // 2. One trial per registration number, ever (all statuses).
  //    Same account may re-submit ONLY after a rejection.
  const regRes = await deps.rest(
    `company_trials?reg_no_norm=eq.${encodeURIComponent(regNoNorm)}&select=id,user_id,status&limit=1`,
  );
  let resubmitId: string | null = null;
  if (regRes.ok) {
    const rows = (await regRes.json()) as Array<{ id: string; user_id: string; status: string }>;
    if (rows.length > 0) {
      const existing = rows[0];
      if (existing.user_id === user.id && existing.status === 'rejected') {
        resubmitId = existing.id;
      } else if (existing.user_id === user.id && existing.status === 'pending') {
        return jsonResponse({ status: 'pending', error: 'Your company verification is already under review.' }, 409);
      } else {
        return jsonResponse({ status: 'rejected', error: ALREADY_USED_MESSAGE }, 409);
      }
    }
  }

  // 3. Block same phone_norm used for another company trial.
  const phoneRes = await deps.rest(
    `company_trials?phone_norm=eq.${encodeURIComponent(phoneNorm)}&select=id,user_id,reg_no_norm&limit=5`,
  );
  if (phoneRes.ok) {
    const rows = (await phoneRes.json()) as Array<{ id: string; user_id: string; reg_no_norm: string }>;
    const conflict = rows.some((r) => r.user_id !== user.id || r.reg_no_norm !== regNoNorm);
    if (conflict) {
      return jsonResponse({ status: 'rejected', error: ALREADY_USED_MESSAGE }, 409);
    }
  }

  // 4. Download certificate & check file hash.
  const certFile = await deps.fetchCertificateBytes(certPath);
  if (!certFile || certFile.bytes.length === 0) {
    return jsonResponse({ error: 'Could not read uploaded certificate.' }, 400);
  }
  if (certFile.bytes.length > MAX_CERT_BYTES) {
    return jsonResponse({ error: 'Certificate file must be 10 MB or smaller.' }, 400);
  }

  const certSha256 = await sha256HexBytes(certFile.bytes);
  const hashRes = await deps.rest(
    `company_trials?cert_sha256=eq.${encodeURIComponent(certSha256)}&select=id,user_id,reg_no_norm,status&limit=5`,
  );
  if (hashRes.ok) {
    const rows = (await hashRes.json()) as Array<{
      id: string;
      user_id: string;
      reg_no_norm: string;
      status: string;
    }>;
    const conflict = rows.some(
      (r) => !(r.user_id === user.id && r.reg_no_norm === regNoNorm && r.status === 'rejected'),
    );
    if (conflict) {
      return jsonResponse({ status: 'rejected', error: ALREADY_USED_MESSAGE }, 409);
    }
  }

  // 5. Gemini AI certificate check (not charged to user).
  const base64 = uint8ToBase64(certFile.bytes);
  const aiResult = await deps.callGeminiCert(base64, certFile.mime);

  // 6. Near-copy check: if AI read a registration number, check if THAT number is already used.
  let aiRegNoNormAlreadyUsed = false;
  const aiRegNoNorm = aiResult?.registration_number ? normalizeRegNo(aiResult.registration_number) : '';
  if (aiRegNoNorm && aiRegNoNorm !== regNoNorm) {
    const aiRegRes = await deps.rest(
      `company_trials?reg_no_norm=eq.${encodeURIComponent(aiRegNoNorm)}&select=id,user_id,status&limit=1`,
    );
    if (aiRegRes.ok) {
      const rows = (await aiRegRes.json()) as Array<{ id: string; user_id: string; status: string }>;
      if (rows.length > 0 && !(rows[0].user_id === user.id && rows[0].status === 'rejected')) {
        aiRegNoNormAlreadyUsed = true;
      }
    }
  }

  const outcome = evaluateCertificateDecision({
    typedCompanyName: companyName,
    regNoNorm,
    aiResult,
    aiRegNoNormAlreadyUsed,
  });

  const nowIso = new Date().toISOString();
  const nextStatus =
    outcome.decision === 'auto_approve'
      ? 'approved'
      : outcome.decision === 'auto_reject'
        ? 'rejected'
        : 'pending';

  const rowPayload = {
    user_id: user.id,
    user_email: user.email,
    company_name: companyName,
    reg_no_raw: regNoRaw,
    reg_no_norm: regNoNorm,
    phone_raw: phoneRaw,
    phone_norm: phoneNorm,
    user_role: userRole,
    cert_path: certPath,
    cert_sha256: certSha256,
    ai_result: aiResult ?? null,
    status: nextStatus,
    decided_reason: outcome.reason,
    decided_at: nextStatus === 'pending' ? null : nowIso,
  };

  let savedId = resubmitId;
  if (resubmitId) {
    const patchRes = await deps.rest(`company_trials?id=eq.${encodeURIComponent(resubmitId)}`, {
      method: 'PATCH',
      body: JSON.stringify(rowPayload),
      prefer: 'return=representation',
    });
    if (!patchRes.ok) {
      return jsonResponse({ error: await patchRes.text() }, 500);
    }
  } else {
    const insertRes = await deps.rest('company_trials', {
      method: 'POST',
      body: JSON.stringify(rowPayload),
      prefer: 'return=representation',
    });
    if (insertRes.status === 409) {
      return jsonResponse({ status: 'rejected', error: ALREADY_USED_MESSAGE }, 409);
    }
    if (!insertRes.ok) {
      return jsonResponse({ error: await insertRes.text() }, 500);
    }
    const inserted = (await insertRes.json()) as Array<{ id: string }>;
    savedId = inserted[0]?.id ?? null;
  }

  if (outcome.decision === 'auto_reject') {
    return jsonResponse({ status: 'rejected', error: ALREADY_USED_MESSAGE }, 409);
  }

  if (outcome.decision === 'auto_approve') {
    const trial = await deps.grantTrial(user.id, user.email);
    if (!trial.granted && trial.reason !== 'already_claimed') {
      return jsonResponse({ error: 'Could not activate trial.' }, 500);
    }
    await deps.sendApprovedEmail({ to: user.email, companyName });
    return jsonResponse({
      status: 'approved',
      trial_granted: true,
      seconds: trial.seconds ?? 1800,
    });
  }

  // Pending -> Telegram to Lucas with certificate + Approve/Reject buttons (never for auto_reject).
  if (savedId) {
    await deps.sendPendingTelegram({
      trialId: savedId,
      email: user.email,
      companyName,
      regNoRaw,
      phoneRaw,
      userRole,
      reason: outcome.reason,
      certPath,
      aiResult,
    });
  }

  return jsonResponse({ status: 'pending', trial_granted: false }, 202);
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req) => handleCompanyTrialSubmit(req));
}
