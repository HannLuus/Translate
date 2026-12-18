import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('framer-motion', () => ({
  motion: {
    div: 'div',
    button: 'button',
  },
}));

vi.mock('../services/productApi', () => ({
  capturePaypalOrder: vi.fn(),
  createMyanmarBooking: vi.fn(),
  fetchLatestMyanmarGrantStatus: vi.fn().mockResolvedValue(null),
  startPayfastCheckout: vi.fn(),
  startPaypalCheckout: vi.fn(),
  submitMyanmarPaymentProof: vi.fn(),
  uploadPaymentProof: vi.fn(),
}));

import { BookingPanel } from '../components/BookingPanel';
import { I18nProvider } from '../i18n';
import { en } from '../i18n/en';
import { my } from '../i18n/my';
import {
  deriveMyanmarGrantBanner,
  formatRelativeAgo,
  getConfiguredMyanmarTabs,
  MAX_PROOF_BYTES,
  validateProofFile,
} from '../lib/myanmarPayment';
import type { UserProfile } from '../lib/supabase';

const myanmarProfile: UserProfile = {
  id: '11111111-1111-1111-1111-111111111111',
  payer_region: 'myanmar',
  preferred_lang: 'en',
  is_owner: false,
  agreement_accepted_at: '2026-12-01T00:00:00Z',
  created_at: '2026-12-01T00:00:00Z',
};

describe('Task 15 — Myanmar proof-of-payment rules', () => {
  it('validates proof files (jpg/png/heic/pdf up to 10 MB)', () => {
    expect(validateProofFile({ name: 'receipt.jpg', size: 500_000, type: 'image/jpeg' })).toEqual({
      ok: true,
    });
    expect(validateProofFile({ name: 'receipt.png', size: 2_000_000, type: 'image/png' })).toEqual({
      ok: true,
    });
    expect(validateProofFile({ name: 'IMG_1234.HEIC', size: 3_000_000, type: '' })).toEqual({
      ok: true,
    });
    expect(
      validateProofFile({ name: 'slip.pdf', size: 1_500_000, type: 'application/pdf' }),
    ).toEqual({ ok: true });
    expect(
      validateProofFile({ name: 'huge.png', size: MAX_PROOF_BYTES + 1, type: 'image/png' }),
    ).toEqual({ ok: false, reason: 'too_large' });
    expect(
      validateProofFile({ name: 'virus.exe', size: 1000, type: 'application/octet-stream' }),
    ).toEqual({ ok: false, reason: 'unsupported_type' });
  });

  it('hides tabs whose payment details are not configured', () => {
    expect(getConfiguredMyanmarTabs({})).toEqual([]);
    expect(
      getConfiguredMyanmarTabs({
        kbzQr: 'https://example.com/kbz.png',
        kbzText: 'Tin Thuzar Kyaw\n09123456789',
      }).map((t) => t.id),
    ).toEqual(['kbzpay']);
    expect(
      getConfiguredMyanmarTabs({
        waveText: 'Tin Thuzar Kyaw\n09987654321',
        bankText: 'KBZ Bank\nTin Thuzar Kyaw\n1234567890',
      }).map((t) => t.id),
    ).toEqual(['wavepay', 'bank']);
    expect(
      getConfiguredMyanmarTabs({
        kbzQr: 'https://example.com/kbz.png',
        waveQr: 'https://example.com/wave.png',
        bankText: 'KBZ Bank\nTin Thuzar Kyaw\n1234567890',
      }).map((t) => t.id),
    ).toEqual(['kbzpay', 'wavepay', 'bank']);
  });

  it('derives "being checked" and "rejected" status from grant rows after reload', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    const threeHoursAgo = '2026-12-18T09:00:00Z';

    const pendingWithProof = deriveMyanmarGrantBanner({
      id: 'g1',
      status: 'pending',
      proof_path: 'u1/g1.jpg',
      proof_submitted_at: threeHoursAgo,
      created_at: threeHoursAgo,
    });
    expect(pendingWithProof).toEqual({ state: 'checking', sentAt: threeHoursAgo });
    expect(formatRelativeAgo(threeHoursAgo, 'en', now)).toBe('3 h ago');

    const pendingWithoutProof = deriveMyanmarGrantBanner({
      id: 'g2',
      status: 'pending',
      proof_path: null,
      created_at: threeHoursAgo,
    });
    expect(pendingWithoutProof).toBeNull();

    const rejected = deriveMyanmarGrantBanner({
      id: 'g3',
      status: 'rejected',
      reference_code: 'MM-4K2P9Q',
      created_at: threeHoursAgo,
    });
    expect(rejected).toEqual({ state: 'rejected', referenceCode: 'MM-4K2P9Q' });

    const approved = deriveMyanmarGrantBanner({
      id: 'g4',
      status: 'active',
      proof_path: 'u1/g4.jpg',
      created_at: threeHoursAgo,
    });
    expect(approved).toBeNull();
  });

  it('renders 24h notice, coming-soon fallback, and status banners in BookingPanel', () => {
    const noConfigHtml = renderToStaticMarkup(
      createElement(BookingPanel, {
        profile: myanmarProfile,
        onBooked: () => {},
        onClose: () => {},
        paymentEnvConfig: {},
        initialMyanmarBanner: null,
      }),
    );
    expect(noConfigHtml).toContain('We check every payment by hand');
    expect(noConfigHtml).toContain('Please pay at least one day before your meeting');
    expect(noConfigHtml).toContain('Payment details coming soon, please contact us');
    expect(noConfigHtml).not.toContain('matches your transfer automatically');

    const checkingHtml = renderToStaticMarkup(
      createElement(BookingPanel, {
        profile: myanmarProfile,
        onBooked: () => {},
        onClose: () => {},
        paymentEnvConfig: { bankText: 'KBZ Bank\nTin Thuzar Kyaw\n123456' },
        initialMyanmarBanner: {
          state: 'checking',
          sentAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        },
      }),
    );
    expect(checkingHtml).toContain('Payment received, being checked (sent 3 h ago)');

    const rejectedHtml = renderToStaticMarkup(
      createElement(BookingPanel, {
        profile: myanmarProfile,
        onBooked: () => {},
        onClose: () => {},
        paymentEnvConfig: { bankText: 'KBZ Bank\nTin Thuzar Kyaw\n123456' },
        initialMyanmarBanner: { state: 'rejected', referenceCode: 'MM-4K2P9Q' },
      }),
    );
    expect(rejectedHtml).toContain('Payment not found, please contact us');
  });

  it('keeps Submit disabled without proof in BookingPanel and includes en/my FAQ 11', () => {
    const src = readFileSync(
      new URL('../components/BookingPanel.tsx', import.meta.url),
      'utf8',
    );
    expect(src).toContain('disabled={busy || !proofFile}');
    expect(src).toContain('accept="image/*,.heic,.heif,.pdf,application/pdf"');

    expect(en.faq11Q).toBe('How do I pay in Myanmar?');
    expect(en.faq11A).toContain('KBZPay');
    expect(en.faq11A).toContain('24 hours');
    expect(my.faq11Q).toBeTruthy();
    expect(my.faq11A).toContain('KBZPay');
  });
});
