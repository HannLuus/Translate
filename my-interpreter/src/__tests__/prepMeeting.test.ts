import { describe, expect, it } from 'vitest';
import {
  buildEmptyProfile,
  buildExampleProfile,
  CONTEXT_DEMO_AUDIO_SRC,
  CONTEXT_DEMO_RESULTS,
  EXAMPLE_MEETING_SUBJECT,
  EXAMPLE_PROFILE_ID,
  EXAMPLE_PROFILE_NAME,
  getPrepCounts,
  isProfilePreparationEmpty,
  PREP_TUTORIAL_STEPS,
  shouldShowPrepCoach,
} from '../lib/exampleProfile';
import { en } from '../i18n/en';
import { my } from '../i18n/my';

describe('PrepCoach logic', () => {
  it('shows coach only when people/places, glossary, and subject are all empty', () => {
    const empty = buildEmptyProfile('Default');
    expect(isProfilePreparationEmpty(empty, '')).toBe(true);
    expect(shouldShowPrepCoach(empty, '', [])).toBe(true);

    // Subject alone suppresses coach
    expect(isProfilePreparationEmpty(empty, 'Weekly ops')).toBe(false);
    expect(shouldShowPrepCoach(empty, 'Weekly ops', [])).toBe(false);

    // Directory entry alone suppresses coach
    const withPerson = {
      ...empty,
      directory: [{ id: 1, name: 'U Kyaw Zin Tun', category: 'person' as const, active: true }],
    };
    expect(isProfilePreparationEmpty(withPerson, '')).toBe(false);
    expect(shouldShowPrepCoach(withPerson, '', [])).toBe(false);

    // Glossary entry alone suppresses coach
    const withGlossary = {
      ...empty,
      glossary: [{ id: 2, term: 'AMC', meaning: 'Annual Maintenance Contract' }],
    };
    expect(isProfilePreparationEmpty(withGlossary, '')).toBe(false);
    expect(shouldShowPrepCoach(withGlossary, '', [])).toBe(false);
  });

  it('remembers "Start anyway" per profile id', () => {
    const profileA = { ...buildEmptyProfile('A'), id: 'profile-a' };
    const profileB = { ...buildEmptyProfile('B'), id: 'profile-b' };

    expect(shouldShowPrepCoach(profileA, '', ['profile-a'])).toBe(false);
    expect(shouldShowPrepCoach(profileB, '', ['profile-a'])).toBe(true);
  });

  it('computes active people, glossary count, and subject flag', () => {
    const example = buildExampleProfile();
    const counts = getPrepCounts(example, EXAMPLE_MEETING_SUBJECT);
    expect(counts).toEqual({
      peopleCount: 3,
      glossaryCount: 1,
      hasSubject: true,
    });
  });
});

describe('PrepTutorial steps and example profile', () => {
  it('defines the 7 tutorial steps in the exact order', () => {
    expect(PREP_TUTORIAL_STEPS.map((s) => s.id)).toEqual([
      'profile_name',
      'people',
      'places',
      'glossary',
      'subject_briefing',
      'keep_context_on',
      'press_start',
    ]);
    expect(PREP_TUTORIAL_STEPS.map((s) => s.stepNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(PREP_TUTORIAL_STEPS.slice(0, 5).every((s) => s.requiresModalOpen)).toBe(true);
    expect(PREP_TUTORIAL_STEPS.slice(5).every((s) => !s.requiresModalOpen)).toBe(true);
  });

  it('builds the Pathein branch example profile and demo proof', () => {
    const example = buildExampleProfile();
    expect(example.id).toBe(EXAMPLE_PROFILE_ID);
    expect(example.name).toBe(EXAMPLE_PROFILE_NAME);
    expect(example.directory?.some((d) => d.name === 'U Kyaw Zin Tun')).toBe(true);
    expect(example.directory?.some((d) => d.name === 'Daw Khin Thida')).toBe(true);
    expect(example.directory?.some((d) => d.name === 'Pathein branch')).toBe(true);
    expect(example.glossary).toEqual([
      { id: 8001, term: 'AMC', meaning: 'Annual Maintenance Contract' },
    ]);
    expect(CONTEXT_DEMO_AUDIO_SRC).toBe('/demo/context-demo.mp3');
    expect(CONTEXT_DEMO_RESULTS.withoutPrepEn).toContain('Ukraine');
    expect(CONTEXT_DEMO_RESULTS.withPrepEn).toContain('U Kyaw Zin Tun');
    expect(CONTEXT_DEMO_RESULTS.honestNote).toContain('computer voice');
  });

  it('keeps 100% i18n key parity for all task 08 keys', () => {
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
  });
});
