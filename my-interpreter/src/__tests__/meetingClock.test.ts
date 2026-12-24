import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MeetingClock } from '../components/MeetingClock';

describe('MeetingClock', () => {
  it('shows the timer and the time left', () => {
    const html = renderToStaticMarkup(createElement(MeetingClock, { startedAtMs: Date.now() - 65_000, balanceAtStartSec: 3 * 3600 }));
    expect(html).toContain('01:0');
    expect(html).toContain('Time left on your plan: 2 h 58 min');
  });
  it('shows only the timer for the owner', () => {
    const html = renderToStaticMarkup(createElement(MeetingClock, { startedAtMs: Date.now(), balanceAtStartSec: null }));
    expect(html).toContain('00:0');
    expect(html).not.toContain('Time left');
  });
});
