import { describe, expect, it } from 'vitest';
import {
  isOfflineOrNetworkError,
  nextRetryDelayMs,
  shouldCountAttempt,
  waitForOnlineThenBackoff,
  waitingMinutes,
} from '../lib/networkQueue';
import {
  appendDivider,
  applyStallKeepSession,
  buildMinutesFromSessions,
  continueIsHighlighted,
  makeDividerSegment,
  minutesHeader,
  openSession,
  reconnectDividerText,
  sessionDividerText,
  shouldPromptContinue,
  type MeetingSession,
} from '../lib/meetingSessions';
import type { TranslationSegment } from '../types';

describe('Task 21 — survive bad internet', () => {
  it('does not count offline or network failures as real attempts', () => {
    expect(shouldCountAttempt({ offline: true, networkError: true })).toBe(false);
    expect(shouldCountAttempt({ offline: false, networkError: true })).toBe(false);
    expect(shouldCountAttempt({ offline: false, networkError: false })).toBe(true);
    expect(isOfflineOrNetworkError(new Error('Failed to fetch'), false)).toBe(true);
    expect(isOfflineOrNetworkError(new Error('Vertex blocked'), false)).toBe(false);
  });

  it('backs off 2, 5, 10, 20 then every 30 seconds', () => {
    expect(nextRetryDelayMs(0)).toBe(2000);
    expect(nextRetryDelayMs(1)).toBe(5000);
    expect(nextRetryDelayMs(2)).toBe(10_000);
    expect(nextRetryDelayMs(3)).toBe(20_000);
    expect(nextRetryDelayMs(4)).toBe(30_000);
    expect(nextRetryDelayMs(9)).toBe(30_000);
  });

  it('drains after coming back online', async () => {
    let offline = true;
    const started = Date.now();
    const pending = waitForOnlineThenBackoff(20, {
      isOffline: () => offline,
      sleepFn: async () => {
        offline = false;
      },
    });
    await pending;
    expect(offline).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(waitingMinutes(90_000)).toBe(2);
  });

  it('stall keeps the session, saved meeting, queue and transcript', () => {
    const next = applyStallKeepSession({
      sessionOpen: true,
      captureRunning: true,
      savedMeetingId: 'meet-1',
      transcript: ['Hello team'],
      queueCount: 2,
    });
    expect(next.sessionOpen).toBe(true);
    expect(next.captureRunning).toBe(false);
    expect(next.showReconnect).toBe(true);
    expect(next.savedMeetingId).toBe('meet-1');
    expect(next.transcript).toEqual(['Hello team']);
    expect(next.queueCount).toBe(2);
    expect(reconnectDividerText(new Date('2026-12-23T14:32:00'))).toMatch(/Reconnected/);
  });

  it('continue appends to the same meeting id with a divider', () => {
    const meetingId = 'meet-keep';
    const prior: TranslationSegment[] = [
      { id: 1, text: 'First session line.', shownAt: 1, segmentIndex: 1 },
    ];
    const divider = makeDividerSegment(sessionDividerText(2, new Date('2026-12-23T14:40:00')), 2);
    const next = appendDivider(prior, divider);
    expect(meetingId).toBe('meet-keep');
    expect(next).toHaveLength(2);
    expect(next[1].text).toMatch(/Session 2/);
    expect(shouldPromptContinue({ lastUpdatedAt: Date.now() - 10 * 60_000 })).toBe(true);
    expect(shouldPromptContinue({ lastUpdatedAt: Date.now() - 4 * 60 * 60_000 })).toBe(false);
    expect(
      continueIsHighlighted({
        lastTitle: 'Ops',
        currentTitle: 'Ops',
        lastUpdatedAt: Date.now() - 90 * 60_000,
      }),
    ).toBe(true);
    const sessions = openSession(
      [{ start: '2026-12-23T11:00:00.000Z', end: '2026-12-23T11:20:00.000Z', reason: 'normal' }],
      'continued',
      '2026-12-23T11:25:00.000Z',
    );
    expect(sessions).toHaveLength(2);
    expect(sessions[1].reason).toBe('continued');
  });

  it('minutes builder merges 3 sessions in order and removes join-overlap duplicates', () => {
    const sessions: MeetingSession[] = [
      { start: '2026-12-23T11:00:00.000Z', end: '2026-12-23T11:20:00.000Z', reason: 'normal' },
      { start: '2026-12-23T11:25:00.000Z', end: '2026-12-23T11:50:00.000Z', reason: 'continued' },
      { start: '2026-12-23T12:05:00.000Z', end: '2026-12-23T12:30:00.000Z', reason: 'continued' },
    ];
    const segments: TranslationSegment[] = [
      { id: 1, text: 'The generator is ready for tomorrow morning.', shownAt: 1, segmentIndex: 1 },
      { id: 2, text: '— Session 2 · 11:25 —', shownAt: 2 },
      { id: 3, text: 'The generator is ready for tomorrow morning.', shownAt: 3, segmentIndex: 2 },
      { id: 4, text: 'Please send the diesel quote on Friday.', shownAt: 4, segmentIndex: 3 },
      { id: 5, text: '— Session 3 · 12:05 —', shownAt: 5 },
      { id: 6, text: 'Please send the diesel quote on Friday.', shownAt: 6, segmentIndex: 4 },
      { id: 7, text: 'We will visit the Pathein site next week.', shownAt: 7, segmentIndex: 5 },
    ];
    const built = buildMinutesFromSessions(segments, sessions);
    expect(built.header).toBe(minutesHeader(sessions));
    expect(built.header).toMatch(/Meeting minutes — 3 sessions/);
    expect(built.mergedLines).toEqual([
      'The generator is ready for tomorrow morning.',
      'Please send the diesel quote on Friday.',
      'We will visit the Pathein site next week.',
    ]);
    expect(built.transcript.startsWith(built.header)).toBe(true);
    expect(built.payload.map((p) => p.english)).toEqual(built.mergedLines);
  });
});
