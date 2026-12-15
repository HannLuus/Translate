import { describe, expect, it } from 'vitest';
import {
  generateMyanmarRefCode,
  parseMyanmarPaymentAmount,
  pickUniqueKyatAmount,
} from '../../../supabase/functions/_shared/mmPaymentParser';
import {
  formatAutoConfirmedTelegramText,
  formatPendingMyanmarTelegramText,
  signTelegramCallback,
  verifyTelegramCallback,
} from '../../../supabase/functions/_shared/notify';
import {
  buildPayfastSignature,
  isKnownPayfastIp,
} from '../../../supabase/functions/_shared/payfast';

describe('Myanmar payment amount parser & unique amount generator', () => {
  const samples: [string, number | null][] = [
    ['You have received 50,037.00 MMK from Aung Aung (09771234567).', 50037],
    ['KBZPay: Received 12,042 Ks from Su Su.', 12042],
    ['WavePay: 200,088 Kyats received from Kyaw Kyaw.', 200088],
    ['သင့်ထံသို့ ၅၀,၀၃၇ ကျပ် လက်ခံရရှိပါသည်။', 50037],
    ['ငွေကျပ် ၉၀,၀၁၅ ကို 09420012345 ထံမှ လက်ခံရရှိပါသည်', 90015],
    ['MMK 12,009.00 transferred by Min Min', 12009],
    ['09771234567 ထံမှ ၁၂,၀၇၇ ကျပ် ရရှိပါသည်', 12077],
    ['Your verification OTP is 482910. Do not share.', null],
  ];

  it.each(samples)('parses notification: %s', (text, expected) => {
    expect(parseMyanmarPaymentAmount(text)).toBe(expected);
  });

  it('picks unique Kyat amounts without colliding with open 48h orders', () => {
    let seed = 42;
    const seededRandom = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const used = new Set<number>();
    for (let i = 0; i < 99; i++) {
      const amt = pickUniqueKyatAmount(50_000, used, seededRandom);
      expect(amt).toBeGreaterThanOrEqual(50_001);
      expect(amt).toBeLessThanOrEqual(50_099);
      expect(used.has(amt)).toBe(false);
      used.add(amt);
    }
    // 100th order falls back to 100..999 without collision
    const overflow = pickUniqueKyatAmount(50_000, used, () => 0);
    expect(overflow).toBe(50_100);
  });

  it('generates MM-XXXXXX reference codes', () => {
    let seed = 1337;
    const seededRandom = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const ref = generateMyanmarRefCode(seededRandom);
    expect(ref).toMatch(/^MM-[A-Z2-9]{6}$/);
  });
});

describe('Telegram callback tokens & formatting', () => {
  it('signs and verifies callback tokens under 64 bytes and rejects tampering', async () => {
    const grantId = '11111111-2222-3333-4444-555555555555';
    const token = await signTelegramCallback('c', grantId);
    expect(token.length).toBeLessThanOrEqual(64);
    expect(await verifyTelegramCallback(token)).toEqual({
      valid: true,
      action: 'c',
      grantId,
    });

    const tampered = token.replace(/^c:/, 'r:');
    expect(await verifyTelegramCallback(tampered)).toEqual({ valid: false });
    expect(await verifyTelegramCallback('c:not-a-uuid:1234567890abcdef')).toEqual({
      valid: false,
    });
  });

  it('formats pending and auto-confirmed Telegram messages', () => {
    expect(
      formatPendingMyanmarTelegramText({
        email: 'user@example.com',
        amountKyat: 50_037,
        hours: 5,
        referenceCode: 'MM-4K2P9Q',
      }),
    ).toBe(
      '💰 Meeting Assistant: user@example.com paid 50,037 Ks for 5 h (ref MM-4K2P9Q). Confirm in the owner panel.',
    );

    expect(
      formatAutoConfirmedTelegramText({
        email: 'user@example.com',
        amountKyat: 50_037,
        hours: 5,
      }),
    ).toBe('✅ Auto-confirmed 50,037 Ks → user@example.com 5 h');
  });
});

describe('PayFast signature & IP checks', () => {
  it('detects tampered ITN amounts via signature mismatch', () => {
    const entries: [string, string][] = [
      ['m_payment_id', '11111111-2222-3333-4444-555555555555'],
      ['pf_payment_id', '123456'],
      ['payment_status', 'COMPLETE'],
      ['amount_gross', '56.00'],
    ];
    const sig = buildPayfastSignature(entries, 'secret-pass');
    const tamperedSig = buildPayfastSignature(
      [
        ['m_payment_id', '11111111-2222-3333-4444-555555555555'],
        ['pf_payment_id', '123456'],
        ['payment_status', 'COMPLETE'],
        ['amount_gross', '1.00'],
      ],
      'secret-pass',
    );
    expect(sig).toMatch(/^[a-f0-9]{32}$/);
    expect(tamperedSig).not.toBe(sig);
  });

  it('validates known PayFast IP ranges', () => {
    expect(isKnownPayfastIp('197.97.145.145')).toBe(true);
    expect(isKnownPayfastIp('41.74.179.200')).toBe(true);
    expect(isKnownPayfastIp('8.8.8.8')).toBe(false);
  });
});
