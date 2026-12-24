import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ListenChoice } from '../components/ListenChoice';
import { LanguageProvider } from '../i18n';
import { en } from '../i18n/en';
import { my } from '../i18n/my';
import {
  botFailureNeedsShare,
  defaultListenMode,
  isAllowedMeetingUrl,
} from '../lib/botMeeting';

function wrap(node: ReturnType<typeof createElement>) {
  return renderToStaticMarkup(createElement(LanguageProvider, null, node));
}

describe('Task 22 — meeting bot', () => {
  it('accepts Teams, Zoom and Meet https links only', () => {
    expect(isAllowedMeetingUrl('https://teams.microsoft.com/l/meetup-join/abc')).toBe(true);
    expect(isAllowedMeetingUrl('https://zoom.us/j/123')).toBe(true);
    expect(isAllowedMeetingUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isAllowedMeetingUrl('http://teams.microsoft.com/x')).toBe(false);
    expect(isAllowedMeetingUrl('https://example.com')).toBe(false);
  });

  it('defaults to the bot when a meeting link is pasted', () => {
    expect(defaultListenMode('https://teams.live.com/meet/99', 'share')).toBe('bot');
    expect(defaultListenMode('', 'share')).toBe('share');
    expect(defaultListenMode('', null)).toBe('bot');
  });

  it('customers see only the link field and the join notice (no share option)', () => {
    const html = wrap(
      createElement(ListenChoice, { mode: 'bot', link: '', onModeChange: () => {}, onLinkChange: () => {} }),
    );
    expect(html).not.toContain(en.howShouldIListen);
    expect(html).not.toContain(en.iWillShareScreen);
    expect(html).toContain(en.pasteMeetingLink);
    expect(html).toContain('Myanmar Meeting Assistant');
  });

  it('the owner also sees the screen-share choice', () => {
    const html = wrap(
      createElement(ListenChoice, { allowShare: true, mode: 'bot', link: '', onModeChange: () => {}, onLinkChange: () => {} }),
    );
    expect(html).toContain(en.sendTheBot);
    expect(html).toContain(en.iWillShareScreen);
  });

  it('asks to switch to screen share when bots are blocked', () => {
    expect(botFailureNeedsShare(en.botNotAllowed)).toBe(true);
    expect(botFailureNeedsShare(en.botMeetingEnded)).toBe(false);
  });

  it('keeps EN/MY key parity including task 22 strings', () => {
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
    expect(en.botLobby).toContain('Myanmar Meeting Assistant');
  });

  it('puts the listen choice on the first online-meeting wizard step', () => {
    const src = readFileSync(new URL('../components/MeetingSetupWizard.tsx', import.meta.url), 'utf8');
    const step1 = src.slice(src.indexOf('data-testid="wizard-step-1"'), src.indexOf('data-testid="wizard-step-2"'));
    expect(step1).toContain('<ListenChoice');
    expect(step1).toContain('onListenModeChange');
  });
});
