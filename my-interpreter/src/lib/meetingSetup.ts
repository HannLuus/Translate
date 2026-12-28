import type {
  CaptureMode,
  DirectoryEntry,
  GlossaryEntry,
  PersonRecord,
  ScenarioProfile,
  SelectedPersonSnapshot,
} from '../types';
import { mergeGlossaryByTerm } from './peopleDirectory';
import { peopleToContextText } from './directoryFormat';

export const DEFAULT_CAPTURE_MODE: CaptureMode = 'desktop';
export const MODE_STORAGE_KEY = 'interpreter-capture-mode';
export const BUSINESS_SETUP_PREF = 'mma-business-setup-done';
export const BUSINESS_DESC_PREF = 'mma-business-description';
export const BUSINESS_SKIP_WARNED_PREF = 'mma-business-skip-warned';
export const RECENT_SUBJECTS_PREF = 'mma-recent-subjects';
export const MEETING_SETUP_DONE_PREF = 'mma-meeting-setup-done';
export const BRIEFING_NOTHING_PREF = 'mma-briefing-nothing-special';
export const ATTENDEES_JUST_ME_PREF = 'mma-attendees-just-me';

export const BUSINESS_MIN_WORDS = 30;
export const BUSINESS_MAX_WORDS = 1000;
export const SUBJECT_MIN_CHARS = 3;
export const BRIEFING_MIN_WORDS = 10;

export const MODE_SELECT_OPTIONS: { id: CaptureMode; labelKey: 'modeSelectOnline' | 'modeSelectDocument' | 'modeSelectUpload' | 'modeSelectRoom' }[] = [
  { id: 'desktop', labelKey: 'modeSelectOnline' },
  { id: 'translate_document', labelKey: 'modeSelectDocument' },
  { id: 'upload_recording', labelKey: 'modeSelectUpload' },
  { id: 'face_to_face', labelKey: 'modeSelectRoom' },
];

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function clampBusinessText(text: string): string {
  const words = text.trim() ? text.trim().split(/\s+/) : [];
  if (words.length <= BUSINESS_MAX_WORDS) return text;
  return words.slice(0, BUSINESS_MAX_WORDS).join(' ');
}

export function normalizeStoredMode(stored: string | null): CaptureMode {
  // Old "Record a meeting" starts are gone; upload a phone recording instead.
  if (stored === 'english_meeting' || stored === 'record_meeting') return 'upload_recording';
  if (stored === 'rooted_android') return 'face_to_face';
  if (
    stored === 'desktop' ||
    stored === 'face_to_face' ||
    stored === 'upload_recording' ||
    stored === 'translate_document'
  ) {
    return stored;
  }
  return DEFAULT_CAPTURE_MODE;
}

export function modeShowsMeetingDetails(mode: CaptureMode): boolean {
  return mode === 'desktop' || mode === 'upload_recording' || mode === 'record_meeting';
}

export function isStep0Complete(businessText: string, skipped: boolean): boolean {
  return skipped || countWords(businessText) >= BUSINESS_MIN_WORDS;
}

export function isStep1Complete(subject: string): boolean {
  return subject.trim().length >= SUBJECT_MIN_CHARS;
}

export function isStep2Complete(briefing: string, nothingSpecial: boolean): boolean {
  return nothingSpecial || countWords(briefing) >= BRIEFING_MIN_WORDS;
}

export function isStep3Complete(directory: DirectoryEntry[] | undefined, justMe: boolean): boolean {
  if (justMe) return true;
  return (directory ?? []).some((d) => d.active && d.name.trim());
}

export function isStep3PeopleComplete(
  selected: Array<PersonRecord | SelectedPersonSnapshot> | undefined,
  justMe: boolean,
): boolean {
  if (justMe) return true;
  return (selected ?? []).some((p) => p.name.trim());
}

export function parseRecentSubjects(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 5);
  } catch {
    return [];
  }
}

export function pushRecentSubject(existing: string[], subject: string): string[] {
  const next = subject.trim();
  if (!next) return existing.slice(0, 5);
  return [next, ...existing.filter((s) => s.toLowerCase() !== next.toLowerCase())].slice(0, 5);
}

/** Everything that belongs to ONE meeting goes; business text, word list and address book stay. */
export function clearMeetingDetails(profile: ScenarioProfile): ScenarioProfile {
  const next: ScenarioProfile = {
    ...profile,
    briefing: '',
    directory: [],
    selectedPersonIds: [],
    selectedPeople: [],
  };
  delete next.joinUrl;
  delete next.usedInMeeting;
  return next;
}

/** On opening the app: details already used in a meeting must not come back. */
export function clearUsedMeetings(profiles: ScenarioProfile[], clearAll = false): ScenarioProfile[] {
  return profiles.map((p) => (clearAll || p.usedInMeeting ? clearMeetingDetails(p) : p));
}

export function hasMeetingDetails(profile: ScenarioProfile | undefined, title: string, link: string): boolean {
  return Boolean(
    title.trim() ||
      link.trim() ||
      profile?.briefing.trim() ||
      profile?.joinUrl ||
      (profile?.directory ?? []).length ||
      (profile?.selectedPersonIds ?? []).length ||
      (profile?.selectedPeople ?? []).length,
  );
}

export function readBusinessBackground(profile: ScenarioProfile | undefined): string {
  if (!profile) return '';
  const extra = profile as ScenarioProfile & { businessBackground?: string };
  return typeof extra.businessBackground === 'string' ? extra.businessBackground : '';
}

export function withBusinessBackground(
  profiles: ScenarioProfile[],
  businessBackground: string,
): ScenarioProfile[] {
  return profiles.map((p) => ({ ...p, businessBackground }) as ScenarioProfile);
}

export function mergeMeetingGlossaries(
  permanent: GlossaryEntry[] | undefined,
  perMeeting: GlossaryEntry[] | undefined,
): GlossaryEntry[] {
  return mergeGlossaryByTerm(permanent ?? [], perMeeting ?? []);
}

export function buildMeetingContext(opts: {
  useGlossaryAndBriefing: boolean;
  glossary: GlossaryEntry[];
  permanentGlossary?: GlossaryEntry[];
  directory?: DirectoryEntry[];
  selectedPeople?: Array<PersonRecord | SelectedPersonSnapshot>;
  briefing: string;
  businessBackground: string;
  glossaryToText: (entries: GlossaryEntry[]) => string;
  directoryToText: (entries: DirectoryEntry[] | undefined) => string;
}): string {
  if (!opts.useGlossaryAndBriefing) return '';
  const glossary = mergeMeetingGlossaries(opts.permanentGlossary, opts.glossary);
  const peopleText =
    opts.selectedPeople && opts.selectedPeople.length > 0
      ? peopleToContextText(opts.selectedPeople)
      : opts.directoryToText(opts.directory);
  return [
    opts.businessBackground.trim()
      ? `Business background:\n${opts.businessBackground.trim()}`
      : '',
    opts.glossaryToText(glossary),
    peopleText,
    opts.briefing.trim(),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const EXAMPLE_BUSINESS_TEXT =
  'We are Shwe Solar Co., Ltd, a small solar installer in Yangon. We sell and service inverters, batteries, and rooftop panels for homes and shops in Hlaing and Insein. Our team meets weekly with branch managers to review Kyat loans, site visits, and AMC contracts for generators and solar systems.';
