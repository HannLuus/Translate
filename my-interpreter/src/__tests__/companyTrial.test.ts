import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../../supabase/functions/_shared/supabaseAuth.ts', () => ({
  rest: vi.fn(),
  serviceClient: vi.fn(),
}));
vi.mock('../../../supabase/functions/_shared/billing.ts', () => ({
  requireUser: vi.fn(),
}));
vi.mock('../../../supabase/functions/_shared/documentGemini.ts', () => ({
  callGeminiJson: vi.fn(),
}));

const companyTrialUrl = new URL('../../../supabase/functions/_shared/companyTrial.ts', import.meta.url).href;
const submitUrl = new URL('../../../supabase/functions/company-trial-submit/index.ts', import.meta.url).href;

describe('Task 16 — Company-only free trial', () => {
  it('normalizes registration numbers across formats, Burmese digits, and old-format numbers', async () => {
    const { normalizeRegNo, companyNamesMatch, normalizePhone } = (await import(
      /* @vite-ignore */ companyTrialUrl
    )) as typeof import('../../../supabase/functions/_shared/companyTrial');

    expect(normalizeRegNo('123 456 789')).toBe('123456789');
    expect(normalizeRegNo('123-456-789')).toBe('123456789');
    expect(normalizeRegNo('No. 123456789')).toBe('123456789');
    expect(normalizeRegNo('Reg. No. 00123456789')).toBe('123456789');
    expect(normalizeRegNo('၁၂၃ ၄၅၆ ၇၈၉')).toBe('123456789');
    expect(normalizeRegNo('123 of 2010-2011')).toBe('123of20102011');

    expect(companyNamesMatch('Acme Myanmar Co., Ltd.', 'ACME MYANMAR COMPANY LIMITED')).toBe(true);
    expect(normalizePhone('09-123-456-789')).toBe('959123456789');
    expect(normalizePhone('+95 9 123 456 789')).toBe('959123456789');
  });

  it('enforces uniqueness across accounts, phones, certificates, and rejected numbers', async () => {
    const { handleCompanyTrialSubmit } = (await import(
      /* @vite-ignore */ submitUrl
    )) as typeof import('../../../supabase/functions/company-trial-submit/index');
    const { ALREADY_USED_MESSAGE } = (await import(
      /* @vite-ignore */ companyTrialUrl
    )) as typeof import('../../../supabase/functions/_shared/companyTrial');

    type Row = {
      id: string;
      user_id: string;
      company_name: string;
      reg_no_norm: string;
      phone_norm: string;
      cert_sha256: string;
      status: 'pending' | 'approved' | 'rejected';
    };
    const dbRows: Row[] = [];
    const claimedEmails = new Set<string>();

    function makeDeps(userId: string, email: string, certByte: number, aiRegNo = '123456789', confidence = 0.95) {
      const grantTrial = vi.fn(async () => {
        claimedEmails.add(email);
        return { granted: true, seconds: 1800 };
      });
      const sendApprovedEmail = vi.fn(async () => ({ ok: true }));
      const sendPendingTelegram = vi.fn(async () => ({ ok: true }));

      const rest = vi.fn(async (path: string, init?: RequestInit) => {
        if (path.startsWith('trial_claims?')) {
          const emailParam = decodeURIComponent(path.split('email_normalized=eq.')[1].split('&')[0]);
          return new Response(
            JSON.stringify(claimedEmails.has(emailParam) ? [{ email_normalized: emailParam }] : []),
            { status: 200 },
          );
        }
        if (path.startsWith('company_trials?reg_no_norm=eq.')) {
          const val = decodeURIComponent(path.split('reg_no_norm=eq.')[1].split('&')[0]);
          return new Response(JSON.stringify(dbRows.filter((r) => r.reg_no_norm === val)), { status: 200 });
        }
        if (path.startsWith('company_trials?phone_norm=eq.')) {
          const val = decodeURIComponent(path.split('phone_norm=eq.')[1].split('&')[0]);
          return new Response(JSON.stringify(dbRows.filter((r) => r.phone_norm === val)), { status: 200 });
        }
        if (path.startsWith('company_trials?cert_sha256=eq.')) {
          const val = decodeURIComponent(path.split('cert_sha256=eq.')[1].split('&')[0]);
          return new Response(JSON.stringify(dbRows.filter((r) => r.cert_sha256 === val)), { status: 200 });
        }
        if (path === 'company_trials' && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as Row;
          const row: Row = { ...body, id: `trial-${dbRows.length + 1}` };
          dbRows.push(row);
          return new Response(JSON.stringify([row]), { status: 201 });
        }
        if (path.startsWith('company_trials?id=eq.') && init?.method === 'PATCH') {
          const id = decodeURIComponent(path.split('id=eq.')[1]);
          const body = JSON.parse(String(init.body)) as Partial<Row>;
          const idx = dbRows.findIndex((r) => r.id === id);
          if (idx >= 0) dbRows[idx] = { ...dbRows[idx], ...body };
          return new Response(JSON.stringify([dbRows[idx]]), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      });

      const deps = {
        requireUser: async () => ({ user: { id: userId, email } }),
        isEmailConfirmed: async () => true,
        rest,
        fetchCertificateBytes: async () => ({ bytes: new Uint8Array([certByte, 2, 3]), mime: 'image/jpeg' }),
        callGeminiCert: async () => ({
          is_dica_certificate: true,
          company_name_en: 'Acme Myanmar Company Limited',
          company_name_my: '',
          registration_number: aiRegNo,
          registration_date: '2022-01-01',
          confidence,
          reasons: [],
        }),
        grantTrial,
        sendApprovedEmail,
        sendPendingTelegram,
      };
      return { deps, grantTrial, sendApprovedEmail, sendPendingTelegram };
    }

    const req = (body: Record<string, unknown>) =>
      new Request('https://example.com/company-trial-submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // 1. Account A submits & auto-approves
    const a = makeDeps('user-a', 'a@acme.com', 10, '123456789', 0.95);
    const resA = await handleCompanyTrialSubmit(
      req({
        company_name: 'Acme Myanmar Co., Ltd.',
        reg_no: 'No. 123-456-789',
        phone: '09 111 222 333',
        user_role: 'Director',
        cert_path: 'user-a/cert-1.jpg',
        confirmed_genuine: true,
      }),
      a.deps as never,
    );
    expect(resA.status).toBe(200);
    expect(a.grantTrial).toHaveBeenCalledTimes(1);
    expect(a.sendApprovedEmail).toHaveBeenCalledTimes(1);

    // 2. Account B submits same reg number (different name & phone) -> refused
    const b = makeDeps('user-b', 'b@other.com', 20, '123456789', 0.95);
    const resB = await handleCompanyTrialSubmit(
      req({
        company_name: 'Other Company Ltd',
        reg_no: '123 456 789',
        phone: '09 999 888 777',
        user_role: 'Manager',
        cert_path: 'user-b/cert-1.jpg',
        confirmed_genuine: true,
      }),
      b.deps as never,
    );
    expect(resB.status).toBe(409);
    const bodyB = (await resB.json()) as { error: string };
    expect(bodyB.error).toBe(ALREADY_USED_MESSAGE);
    expect(b.grantTrial).not.toHaveBeenCalled();

    // 3. Same certificate file with different reg number -> refused
    const c = makeDeps('user-c', 'c@new.com', 10, '987654321', 0.95);
    const resC = await handleCompanyTrialSubmit(
      req({
        company_name: 'New Co Ltd',
        reg_no: '987654321',
        phone: '09 555 444 333',
        user_role: 'Owner',
        cert_path: 'user-c/cert-1.jpg',
        confirmed_genuine: true,
      }),
      c.deps as never,
    );
    expect(resC.status).toBe(409);

    // 4. Same phone, different company -> refused
    const d = makeDeps('user-d', 'd@new2.com', 30, '555666777', 0.95);
    const resD = await handleCompanyTrialSubmit(
      req({
        company_name: 'New2 Co Ltd',
        reg_no: '555666777',
        phone: '+95 9 111 222 333',
        user_role: 'Owner',
        cert_path: 'user-d/cert-1.jpg',
        confirmed_genuine: true,
      }),
      d.deps as never,
    );
    expect(resD.status).toBe(409);

    // 5. Rejected number re-submitted by a DIFFERENT account -> refused
    dbRows.push({
      id: 'trial-rejected-1',
      user_id: 'user-r1',
      company_name: 'Rejected Co',
      reg_no_norm: '444333222',
      phone_norm: '959444333222',
      cert_sha256: 'hash-r1',
      status: 'rejected',
    });
    const e = makeDeps('user-e', 'e@other.com', 40, '444333222', 0.95);
    const resE = await handleCompanyTrialSubmit(
      req({
        company_name: 'Rejected Co',
        reg_no: '444333222',
        phone: '09 777 666 555',
        user_role: 'Director',
        cert_path: 'user-e/cert-1.jpg',
        confirmed_genuine: true,
      }),
      e.deps as never,
    );
    expect(resE.status).toBe(409);

    // 6. Mismatch -> pending + Telegram
    const f = makeDeps('user-f', 'f@pending.com', 50, '999000111', 0.55);
    const resF = await handleCompanyTrialSubmit(
      req({
        company_name: 'Pending Co Ltd',
        reg_no: '999000111',
        phone: '09 222 333 444',
        user_role: 'Admin',
        cert_path: 'user-f/cert-1.jpg',
        confirmed_genuine: true,
      }),
      f.deps as never,
    );
    expect(resF.status).toBe(202);
    expect(f.sendPendingTelegram).toHaveBeenCalledTimes(1);
    expect(f.grantTrial).not.toHaveBeenCalled();

    // 7. Used number read on certificate (different typed reg_no) -> auto-reject, NO Telegram
    const g = makeDeps('user-g', 'g@sneaky.com', 60, '123456789', 0.95);
    const resG = await handleCompanyTrialSubmit(
      req({
        company_name: 'Sneaky Co Ltd',
        reg_no: '888777666',
        phone: '09 333 222 111',
        user_role: 'Owner',
        cert_path: 'user-g/cert-1.jpg',
        confirmed_genuine: true,
      }),
      g.deps as never,
    );
    expect(resG.status).toBe(409);
    expect(g.sendPendingTelegram).not.toHaveBeenCalled();
    expect(g.grantTrial).not.toHaveBeenCalled();
  });

  it('profile-setup no longer grants trial on email confirmation alone', () => {
    const src = readFileSync(
      resolve(__dirname, '../../../supabase/functions/profile-setup/index.ts'),
      'utf8',
    );
    expect(src).not.toContain('grantTrialIfEligible');
    expect(src).toContain('trial_granted: false');
  });
});
