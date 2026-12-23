import type { ScenarioProfile } from '../types';

export const EXAMPLE_PROFILE_ID = 'profile-example-pathein';
export const EXAMPLE_PROFILE_NAME = 'Pathein branch – weekly';
export const EXAMPLE_MEETING_SUBJECT = 'Pathein branch AMC contract review';
export const EXAMPLE_BRIEFING =
  'Weekly ops review with Pathein branch on the generator AMC contract and field inspection report.';

export { EXAMPLE_BUSINESS_TEXT } from './meetingSetup';

export function buildExampleProfile(): ScenarioProfile {
  return {
    id: EXAMPLE_PROFILE_ID,
    name: EXAMPLE_PROFILE_NAME,
    briefing: EXAMPLE_BRIEFING,
    glossary: [
      {
        id: 8001,
        term: 'AMC',
        meaning: 'Annual Maintenance Contract',
      },
    ],
    directory: [
      {
        id: 9001,
        name: 'U Kyaw Zin Tun',
        category: 'person',
        notes: 'Operations Manager',
        active: true,
      },
      {
        id: 9002,
        name: 'Daw Khin Thida',
        category: 'person',
        notes: 'Branch manager',
        active: true,
      },
      {
        id: 9003,
        name: 'Pathein branch',
        category: 'branch',
        active: true,
      },
    ],
    createdAt: Date.now(),
  };
}

export function buildEmptyProfile(name = 'New profile'): ScenarioProfile {
  return {
    id: `profile-${Date.now()}`,
    name,
    briefing: '',
    glossary: [],
    directory: [],
    createdAt: Date.now(),
  };
}

export const CONTEXT_DEMO_AUDIO_SRC = '/demo/context-demo.mp3';

export const CONTEXT_DEMO_RESULTS = {
  withoutPrepEn:
    'Regarding Ukraine, will the presentation concerning Putin and Zelensky be shared along with the access permissions and documentation? Please also share your screen and submit the information regarding the hackers.',
  withPrepEn:
    'U Kyaw Zin Tun and Manager, regarding the Pathein branch AMC (Annual Maintenance Contract) review, the site inspection report for generator service has been prepared. Please review and approve the site inspection report for generator service as soon as possible for the meeting.',
  honestNote:
    'Real test with a computer voice, which is harder to understand than a person. Same recording, run twice.',
} as const;

export interface PrepCounts {
  peopleCount: number;
  glossaryCount: number;
  hasSubject: boolean;
}

export function getPrepCounts(
  profile: ScenarioProfile | undefined,
  meetingTitle: string,
): PrepCounts {
  const peopleCount = (profile?.directory ?? []).filter((d) => d.active).length;
  const glossaryCount = profile?.glossary.length ?? 0;
  const hasSubject = meetingTitle.trim().length > 0;
  return { peopleCount, glossaryCount, hasSubject };
}

export function isProfilePreparationEmpty(
  profile: ScenarioProfile | undefined,
  meetingTitle: string,
): boolean {
  if (!profile) return true;
  const totalDir = (profile.directory ?? []).length;
  const totalGlossary = profile.glossary.length;
  const hasSubject = meetingTitle.trim().length > 0;
  return totalDir === 0 && totalGlossary === 0 && !hasSubject;
}

export function shouldShowPrepCoach(
  profile: ScenarioProfile | undefined,
  meetingTitle: string,
  dismissedProfileIds: string[],
): boolean {
  if (!profile) return false;
  if (dismissedProfileIds.includes(profile.id)) return false;
  return isProfilePreparationEmpty(profile, meetingTitle);
}

export type PrepTutorialStepId =
  | 'profile_name'
  | 'people'
  | 'places'
  | 'glossary'
  | 'subject_briefing'
  | 'keep_context_on'
  | 'press_start';

export interface PrepTutorialStepConfig {
  id: PrepTutorialStepId;
  stepNumber: number;
  targetSelector: string;
  requiresModalOpen: boolean;
}

export const PREP_TUTORIAL_STEPS: PrepTutorialStepConfig[] = [
  {
    id: 'profile_name',
    stepNumber: 1,
    targetSelector: '[data-prep-target="profile-name"]',
    requiresModalOpen: true,
  },
  {
    id: 'people',
    stepNumber: 2,
    targetSelector: '[data-prep-target="people"]',
    requiresModalOpen: true,
  },
  {
    id: 'places',
    stepNumber: 3,
    targetSelector: '[data-prep-target="places"]',
    requiresModalOpen: true,
  },
  {
    id: 'glossary',
    stepNumber: 4,
    targetSelector: '[data-prep-target="glossary"]',
    requiresModalOpen: true,
  },
  {
    id: 'subject_briefing',
    stepNumber: 5,
    targetSelector: '[data-prep-target="subject-briefing"]',
    requiresModalOpen: true,
  },
  {
    id: 'keep_context_on',
    stepNumber: 6,
    targetSelector: '[data-prep-target="context-toggle"]',
    requiresModalOpen: false,
  },
  {
    id: 'press_start',
    stepNumber: 7,
    targetSelector: '[data-prep-target="start-button"]',
    requiresModalOpen: false,
  },
];
