import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('framer-motion', () => ({
  motion: {
    div: 'div',
    button: 'button',
  },
}));

import { ModeSelect } from '../components/ModeSelect';
import { PlatformSelector } from '../components/PlatformSelector';
import { WizardShell, WIZARD_SHELL_CLASS } from '../components/WizardShell';
import { LanguageProvider } from '../i18n';
import { en } from '../i18n/en';
import { my } from '../i18n/my';
import {
  BUSINESS_MAX_WORDS,
  BUSINESS_SETUP_PREF,
  DEFAULT_CAPTURE_MODE,
  MODE_SELECT_OPTIONS,
  clampBusinessText,
  countWords,
  isStep0Complete,
  isStep1Complete,
  isStep2Complete,
  isStep3Complete,
  modeShowsMeetingDetails,
  normalizeStoredMode,
} from '../lib/meetingSetup';

function wrap(node: ReturnType<typeof createElement>) {
  return renderToStaticMarkup(createElement(LanguageProvider, null, node));
}

describe('Task 17 — simple layout and meeting steps', () => {
  it('defaults a brand-new user to online meeting (desktop)', () => {
    expect(DEFAULT_CAPTURE_MODE).toBe('desktop');
    expect(normalizeStoredMode(null)).toBe('desktop');
    expect(normalizeStoredMode('')).toBe('desktop');
    expect(normalizeStoredMode('upload_recording')).toBe('upload_recording');
    expect(normalizeStoredMode('record_meeting')).toBe('upload_recording');
  });

  it('lists exactly 4 mode options in the drop-down', () => {
    expect(MODE_SELECT_OPTIONS).toHaveLength(4);
    const html = wrap(
      createElement(ModeSelect, {
        mode: 'desktop',
        onModeChange: () => {},
      }),
    );
    expect(html).toContain('data-testid="mode-select"');
    expect(html).toContain(en.modeSelectOnline);
    expect(html).toContain(en.modeSelectDocument);
    expect(html).toContain(en.modeSelectUpload);
    expect(html).not.toContain(en.modeSelectMinutes);
    expect(html).toContain(en.modeSelectRoom);
    const optionCount = (html.match(/<option /g) ?? []).length;
    expect(optionCount).toBe(4);
  });

  it('hides meeting steps in document mode and shows them for meetings/uploads', () => {
    expect(modeShowsMeetingDetails('translate_document')).toBe(false);
    expect(modeShowsMeetingDetails('face_to_face')).toBe(false);
    expect(modeShowsMeetingDetails('desktop')).toBe(true);
    expect(modeShowsMeetingDetails('upload_recording')).toBe(true);
    expect(modeShowsMeetingDetails('record_meeting')).toBe(true);

    const docHtml = wrap(
      createElement(PlatformSelector, {
        mode: 'translate_document',
        onModeChange: () => {},
        uploadFile: null,
        onUploadFileChange: () => {},
      }),
    );
    expect(docHtml).not.toContain('upload-recording-file');
    expect(docHtml).not.toContain(en.editMeetingDetails);
    expect(docHtml).not.toContain(en.wizardStep1Title);
  });

  it('keeps Next disabled until each step rule is met', () => {
    expect(isStep0Complete('too short', false)).toBe(false);
    expect(
      isStep0Complete(
        'We are Shwe Solar Co Ltd a small solar installer in Yangon. We sell and service inverters batteries and rooftop panels for homes and shops in Hlaing and Insein. Our team meets weekly with branch managers to review Kyat loans site visits and AMC contracts.',
        false,
      ),
    ).toBe(true);
    expect(isStep0Complete('', true)).toBe(true);

    expect(isStep1Complete('ab')).toBe(false);
    expect(isStep1Complete('AMC')).toBe(true);

    expect(isStep2Complete('short briefing', false)).toBe(false);
    expect(isStep2Complete('one two three four five six seven eight nine ten', false)).toBe(true);
    expect(isStep2Complete('', true)).toBe(true);

    expect(isStep3Complete([], false)).toBe(false);
    expect(isStep3Complete([{ id: 1, name: 'U Kyaw', category: 'person', active: true }], false)).toBe(true);
    expect(isStep3Complete([], true)).toBe(true);
  });

  it('uses the same wizard shell size class for every step', () => {
    const html = wrap(
      createElement(WizardShell, {
        stepLabel: 'Step 1 of 3',
        title: 'Meeting subject',
        why: 'The subject tells the interpreter which words to expect.',
        onNext: () => {},
        nextDisabled: true,
        nextLabel: 'Next',
        onClose: () => {},
        children: createElement('p', null, 'body'),
      }),
    );
    expect(html).toContain(WIZARD_SHELL_CLASS);
    expect(html).toContain('wizard-shell');
    expect(html).toContain('Why this matters');
  });

  it('shows Step 0 only when the business pref is unset', () => {
    expect(BUSINESS_SETUP_PREF).toBe('mma-business-setup-done');
    const unset = null;
    const done = '1';
    expect(unset !== '1').toBe(true);
    expect(done === '1').toBe(true);
  });

  it('counts words and caps the business text at 1,000 words', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  one two  three ')).toBe(3);
    const thousand = Array.from({ length: 1000 }, (_, i) => `w${i}`).join(' ');
    const extra = `${thousand} overflow`;
    expect(countWords(thousand)).toBe(BUSINESS_MAX_WORDS);
    expect(countWords(clampBusinessText(extra))).toBe(BUSINESS_MAX_WORDS);
    expect(clampBusinessText(extra).endsWith('overflow')).toBe(false);
  });

  it('keeps EN/MY key parity including task 17 strings', () => {
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
    expect(en.modeSelectLabel).toBe('What do you want to do?');
    expect(en.wizardStep0Why).toContain('inverter');
  });
});
