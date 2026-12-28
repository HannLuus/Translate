export type CaptureMode =
  | 'desktop'
  | 'record_meeting'
  | 'face_to_face'
  | 'upload_recording'
  | 'translate_document';

export type SttPath =
  | 'elevenlabs_scribe'
  | 'speech_api'
  | 'speech_api_refined'
  | 'gemini_audio_fallback';

export interface InterpretDiagnostics {
  latencyMs: number;
  sttConfidence: number | null;
  sttPath: SttPath;
  fallbackReason: string | null;
  emptyOutput: boolean;
  secondPassUsed: boolean;
}

/** Session-level glossary term lock (source term -> English rendering). */
export type TermLockMap = Record<string, string>;

/** Rolling bilingual context pair sent to the backend for MT continuity. */
export interface RecentContextPair {
  burmese: string;
  english: string;
}

export interface InterpretResult {
  burmeseText: string;
  englishText: string;
  audioBase64: string | null;
  diagnostics?: InterpretDiagnostics;
  termLock?: TermLockMap;
}

export interface ResponseResult {
  burmeseText: string;
  audioBase64: string | null;
}

export interface ActionItem {
  task: string;
  owner?: string;
  due?: string;
}

/** Structured meeting minutes (also keeps legacy CleanSummarize field names). */
export interface MeetingMinutesResult {
  executiveSummary: string;
  chronologicalRecord: string;
  decisions: string[];
  actionItems: string[];
  actionItemsDetailed?: ActionItem[];
  openQuestions: string[];
  /** @deprecated alias of chronologicalRecord */
  cleanedTranscript: string;
  /** @deprecated alias of executiveSummary */
  summary: string;
  keyPoints?: string[];
  /** First minutes block for a bot meeting: who was present, late, or left early. */
  attendanceBlock?: string;
  /** Edited full transcript, made on first download and kept with the minutes. */
  readableTranscript?: ReadableTranscript;
}

export interface TranscriptSection {
  heading: string;
  gist?: string;
  turns: { speaker: string; text: string }[];
}

export interface ReadableTranscript {
  sections: TranscriptSection[];
  /** Number of lines it was made from; a meeting that continued later needs a new one. */
  sourceLines: number;
}

/** @deprecated Use MeetingMinutesResult */
export type CleanSummarizeResult = MeetingMinutesResult;

export interface PermissionState {
  tabAudio: 'unknown' | 'granted' | 'blocked' | 'unsupported';
  microphone: 'unknown' | 'granted' | 'blocked';
}

export type GlossaryEntry = { id: number; term: string; meaning: string };

export type DirectoryCategory = 'person' | 'place' | 'branch';

export type DirectoryEntry = {
  id: number;
  name: string;
  category: DirectoryCategory;
  notes?: string;
  email?: string;
  burmeseName?: string;
  active: boolean;
};

/** Account-level person, reused across meetings. */
export type PersonRecord = {
  id: string;
  name: string;
  position: string;
  department: string;
  departmentManual?: boolean;
  group?: string;
  burmeseName?: string;
  email?: string;
  company?: string;
  active?: boolean;
  lastUsedAt: number;
  createdAt: number;
};

export type SelectedPersonSnapshot = {
  id: string;
  name: string;
  position: string;
  department: string;
  joinedAt?: string | null;
  leftAt?: string | null;
  teamsName?: string;
};

export interface ScenarioProfile {
  id: string;
  name: string;
  briefing: string;
  glossary: GlossaryEntry[];
  directory?: DirectoryEntry[];
  joinUrl?: string;
  /** Set once a meeting has started with these details: the next meeting must start empty. Synced, so it survives reloads and other devices. */
  usedInMeeting?: boolean;
  createdAt: number;
  /** People chosen for this meeting (account directory ids). */
  selectedPersonIds?: string[];
  /** Name/position/department snapshot so old meetings still open if a person later changes. */
  selectedPeople?: SelectedPersonSnapshot[];
}

export type SpeakerRole = 'them' | 'you';

/** One translation segment shown in the conversation view. */
export interface TranslationSegment {
  id: number;
  text: string;
  shownAt: number;
  /** Filled for interpretation segments (Burmese heard); absent for response segments. */
  burmeseText?: string;
  /** Rolling segment index from capture (1-based), when applicable. */
  segmentIndex?: number;
  /** Which side spoke ('them' = meeting/Burmese, 'you' = user's English mic). */
  speaker?: SpeakerRole | string;
  /** Real participant name from the meeting bot, when known. */
  speakerName?: string;
  /** Directory position for a matched bot speaker, shown as a second line. */
  speakerPosition?: string;
}

export type SegmentJobStatus = 'queued' | 'processing' | 'done' | 'failed' | 'empty';

export interface SegmentJob {
  localId: number;
  segmentIndex: number;
  pcm: ArrayBuffer;
  durationMs: number;
  status: SegmentJobStatus;
  attempts: number;
  error?: string;
  enqueuedAt: number;
  /** Bumped on each persist so stale IndexedDB puts are ignored. */
  revision: number;
  /** Session generation that owns this job — workers ignore if session moved on. */
  sessionGen: number;
  /** Network retries that must not count toward MAX_SEGMENT_ATTEMPTS. */
  offlineRetries?: number;
}
