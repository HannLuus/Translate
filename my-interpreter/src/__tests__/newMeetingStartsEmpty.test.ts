import { describe, expect, it } from 'vitest';
import { buildMeetingContext, clearMeetingDetails, clearUsedMeetings, hasMeetingDetails } from '../lib/meetingSetup';
import { selectedPeopleFromProfile } from '../lib/peopleDirectory';
import type { ScenarioProfile } from '../types';

const old = {
  id: 'p1',
  name: 'My scenario',
  briefing: 'Old secret briefing',
  glossary: [{ id: 1, term: 'AMC', meaning: 'service contract' }],
  directory: [
    { id: 1, name: 'U Old', category: 'person', active: true },
    { id: 2, name: 'Old Company', category: 'place', active: true },
  ],
  joinUrl: 'https://zoom.us/j/111',
  selectedPersonIds: ['a'],
  selectedPeople: [{ id: 'a', name: 'U Old', position: 'Boss', department: 'X' }],
  usedInMeeting: true,
  businessBackground: 'Solar company',
  createdAt: 1,
} as ScenarioProfile & { businessBackground: string };

describe('a new meeting starts empty', () => {
  it('removes everything of the old meeting and keeps the business text and word list', () => {
    const next = clearMeetingDetails(old) as typeof old;
    expect(JSON.stringify(next)).not.toMatch(/Old|zoom|usedInMeeting/);
    expect(selectedPeopleFromProfile(next, [])).toEqual([]);
    expect(next.glossary).toHaveLength(1);
    expect(next.businessBackground).toBe('Solar company');
    expect(hasMeetingDetails(next, '', '')).toBe(false);
    const context = buildMeetingContext({
      useGlossaryAndBriefing: true, glossary: next.glossary, directory: next.directory,
      selectedPeople: selectedPeopleFromProfile(next, []), briefing: next.briefing, businessBackground: 'Solar company',
      glossaryToText: () => '', directoryToText: (d) => (d ?? []).map((x) => x.name).join(),
    });
    expect(context).not.toContain('Old');
  });

  it('on opening the app clears used details but keeps a meeting prepared and not yet held', () => {
    const prepared = { ...old, id: 'p2', usedInMeeting: false };
    const [a, b] = clearUsedMeetings([old, prepared]);
    expect(a.briefing).toBe('');
    expect(b.briefing).toBe('Old secret briefing');
    expect(clearUsedMeetings([prepared], true)[0].briefing).toBe('');
  });
});
