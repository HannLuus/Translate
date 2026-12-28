import { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { ListenChoice } from './components/ListenChoice';
import { MeetingClock } from './components/MeetingClock';
import { BotAttendeeStrip } from './components/BotAttendeeStrip';
import { PlatformSelector } from './components/PlatformSelector';
import { DocumentTranslator } from './components/DocumentTranslator';
import { CostBeforeStart, costMinutesFor } from './components/CostBeforeStart';
import { hasEnoughPlanSeconds } from './lib/priceExamples';
import { PermissionChecker, checkPermissions } from './components/PermissionChecker';
import { ConversationView } from './components/ConversationView';
import { WavizVisualizer } from './components/WavizVisualizer';
import { ResponseButton } from './components/ResponseButton';
import { ScenarioProfilePanel } from './components/ScenarioProfilePanel';
import { directoryEntriesToText } from './lib/directoryFormat';
import { getCaptureStream, getRecordMeetingCapture, getSelfMicStream, captureAudioSegments, captureSpeechUtterances, SEGMENT_MS } from './audioCapture';
import { captureRoomUtterances } from './roomCapture';
import { createLowLevelWatch } from './lib/roomMode';
import { startTabReferenceCapture, type TabReferenceCapture } from './tabReferenceCapture';
import {
  isNearDuplicateMicLine,
  isSpeakerBleedPcm,
  type RecentMeetingLine,
} from './lib/speakerBleed';
import { startMeetingRecording } from './meetingRecorder';
import { decodeAudioFileToSegments, LONG_UPLOAD_WARN_MS, probeAudioFileDuration } from './audioFileSegments';
import {
  interpretSegment,
  interpretSelfSegment,
  healthCheck,
  getApiBase,
  generateMeetingMinutes,
  appendInterpretMetrics,
  getInterpretMetrics,
  clearInterpretMetrics,
  isAuthError,
  isNoBalanceError,
  onServerBalanceUpdate,
  type TranscriptSegmentInput,
} from './api';
import { botSaveMeetingId, botStart, botStatus, botStop } from './services/botApi';
import {
  LISTEN_MODE_PREF,
  MEETING_LINK_PREF,
  botFailureNeedsShare,
  defaultListenMode,
  isAllowedMeetingUrl,
  type ListenMode,
  type BotStatusPayload,
} from './lib/botMeeting';
import { askLinesAfter, mergeBotLines } from './lib/botLines';
import {
  buildAttendanceBlock,
  rematchAttendees,
  snapshotFromAttendees,
  speakerLabelFor,
  type BotAttendee,
} from './lib/botAttendeeMatch';
import { requestWakeLock, releaseWakeLock } from './wakeLock';
import { extractNewSuffix, isDuplicateSegment } from './textMerge';
import { SPEECH_SPEEDS, useSpeechPlayer } from './useSpeechPlayer';
import { APP_UPDATE_EVENT, getAppBuildTime, getAppVersionLabel } from './appVersion';
import { AuthScreen } from './components/AuthScreen';
import { LandingPage } from './landing/LandingPage';
import { PricingPage } from './landing/PricingPage';
import { PrivacyPage, RefundPage, TermsPage } from './legal/LegalPages';
import { BRAND_COMPANY, BRAND_NAME, BRAND_URL, SUPPORT_EMAIL } from './brand';
import { useI18n } from './i18n';
import { AppMenu } from './components/AppMenu';
import { formatUserError } from './lib/errorMessages';
import { detectDevice, isTabAudioMode } from './lib/deviceDetect';
import { FirstRunGuide } from './components/FirstRunGuide';
import { InviteAddressesModal } from './components/InviteAddressesModal';
import { InviteHelpModal } from './components/InviteHelpModal';
import { MeetingSetupWizard, applyCalendarToProfile, saveImportedPeopleToDirectory, type WizardKind } from './components/MeetingSetupWizard';
import { PeopleManager } from './components/PeopleManager';
import {
  addPeopleToMeeting,
  applySelectedPeopleToProfile,
  makePerson,
  selectedPeopleFromProfile,
  snapshotPeople,
  touchLastUsed,
} from './lib/peopleDirectory';
import {
  ATTENDEES_JUST_ME_PREF,
  BRIEFING_NOTHING_PREF,
  BUSINESS_DESC_PREF,
  BUSINESS_SETUP_PREF,
  BUSINESS_SKIP_WARNED_PREF,
  clearMeetingDetails,
  clearUsedMeetings,
  hasMeetingDetails,
  DEFAULT_CAPTURE_MODE,
  MEETING_SETUP_DONE_PREF,
  MODE_STORAGE_KEY as MEETING_MODE_STORAGE_KEY,
  RECENT_SUBJECTS_PREF,
  buildMeetingContext,
  clampBusinessText,
  modeShowsMeetingDetails,
  normalizeStoredMode,
  parseRecentSubjects,
  pushRecentSubject,
  readBusinessBackground,
  withBusinessBackground,
} from './lib/meetingSetup';
import type { CalendarImportResult } from './components/CalendarImport';
import { DeviceCheckModal } from './components/DeviceCheckModal';
import { SetNewPasswordScreen } from './components/SetNewPasswordScreen';
import { BookingPanel, completePaypalReturnIfNeeded } from './components/BookingPanel';
import { CompanyTrialModal } from './components/CompanyTrialModal';
import {
  deriveMyanmarGrantBanner,
  formatRelativeAgo,
  type MyanmarGrantBanner,
} from './lib/myanmarPayment';
import {
  fetchLatestCompanyTrialStatus,
  fetchLatestMyanmarGrantStatus,
  type CompanyTrialStatusRow,
} from './services/productApi';
import { CompleteProfile } from './components/CompleteProfile';
import { OwnerConfirmPanel } from './components/OwnerConfirmPanel';
import { OwnerDashboard } from './components/OwnerDashboard';
import { PurchasesPanel } from './components/PurchasesPanel';
import { SavedMeetingsPanel } from './components/SavedMeetingsPanel';
import { ContinueMeetingPrompt } from './components/ContinueMeetingPrompt';
import { ActionItemsTable } from './components/ActionItemsTable';
import { MeetingRecord } from './components/MeetingRecord';
import { MinutesDownloadButtons } from './components/MinutesDownloadButtons';
import { AuthProvider, useAuth } from './context/AuthContext';
import { buildMinutesSpeechText, getActionItemRows } from './lib/meetingFormat';
import { getRecordingBalanceSeconds, hasActiveTrialGrant } from './lib/supabase';
import { createSavedMeeting, getLatestSavedMeeting, getSavedMeeting, updateSavedMeeting, type SavedMeetingRow } from './services/meetingsDb';
import {
  isBrowserOffline,
  isOfflineOrNetworkError,
  nextRetryDelayMs,
  shouldCountAttempt,
  waitForOnlineThenBackoff,
  waitingMinutes,
  type NetworkBannerKind,
} from './lib/networkQueue';
import {
  appendDivider,
  applyMinutesHeader,
  buildMinutesFromSessions,
  closeOpenSession,
  continueIsHighlighted,
  makeDividerSegment,
  maxSegmentIndex,
  openSession,
  reconnectDividerText,
  savedRowsToSegments,
  sessionDividerText,
  shouldPromptContinue,
  type MeetingSession,
} from './lib/meetingSessions';
import { linkInboxToken } from './services/inviteInboxApi';
import { readUserPref, removeUserPref, writeUserPref } from './lib/userLocalPrefs';
import { loadWorkspaceForUser, upsertInterpreterWorkspace } from './services/interpreterWorkspaceDb';
import {
  PARALLEL_WORKERS,
  MAX_SEGMENT_ATTEMPTS,
  WARN_BUFFERED_MS,
  bufferedUnfinishedMs,
  clearAllSegments,
  getSegmentPcm,
  jobToStored,
  putSegment,
  updateSegment,
} from './segmentStore';
import type {
  CaptureMode,
  PermissionState,
  RecentContextPair,
  TermLockMap,
  TranslationSegment,
  MeetingMinutesResult,
  GlossaryEntry,
  PersonRecord,
  ScenarioProfile,
  SegmentJob,
} from './types';
import './App.css';

function mergeSegmentText(candidate: string, lastLine: string): string | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  if (!lastLine.trim()) return trimmed;
  if (isDuplicateSegment(trimmed, lastLine)) return null;
  return extractNewSuffix(trimmed, lastLine);
}

const MODE_STORAGE_KEY = MEETING_MODE_STORAGE_KEY;
const TESTING_MODE_STORAGE_KEY = 'interpreter-testing-mode';
const SHOW_BURMESE_PREF = 'mma-show-burmese';
const UPLOAD_MINUTES_ONLY_KEY = 'interpreter-upload-minutes-only';

const EMPTY_PROFILES: ScenarioProfile[] = [
  { id: 'profile-default', name: 'My scenario', briefing: '', glossary: [], createdAt: 0 },
];

function isMinutesOnlyMode(mode: CaptureMode, uploadMinutesOnly: boolean): boolean {
  return mode === 'record_meeting' || (mode === 'upload_recording' && uploadMinutesOnly);
}


type ErrorLogEntry = { timestamp: string; type: string; message: string };

function glossaryEntriesToText(entries: GlossaryEntry[]): string {
  return entries
    .filter((e) => e.term.trim() || e.meaning.trim())
    .map((e) => `${e.term.trim() || '(term)'} = ${e.meaning.trim() || '(meaning)'}`)
    .join('\n');
}

function InterpreterApp({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { lang, t } = useI18n();
  useEffect(() => {
    document.body.classList.add('app-locked');
    return () => {
      document.body.classList.remove('app-locked');
    };
  }, []);
  const {
    session,
    user,
    profile,
    balanceSeconds,
    refreshBalance,
    signOut,
  } = useAuth();
  const [showBooking, setShowBooking] = useState(false);
  const [showCompanyTrial, setShowCompanyTrial] = useState(false);
  const [companyTrialStatus, setCompanyTrialStatus] = useState<CompanyTrialStatusRow | null>(null);
  const [myanmarBanner, setMyanmarBanner] = useState<MyanmarGrantBanner | null>(null);
  const [showPurchases, setShowPurchases] = useState(false);
  const [showOwnerDashboard, setShowOwnerDashboard] = useState(false);
  const [showSavedMeetings, setShowSavedMeetings] = useState(false);
  const [openSavedMeetingId, setOpenSavedMeetingId] = useState<string | null>(null);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showFirstRunGuide, setShowFirstRunGuide] = useState(false);
  const [showDeviceCheck, setShowDeviceCheck] = useState(false);
  const [showInviteAddresses, setShowInviteAddresses] = useState(false);
  const [showInviteHelp, setShowInviteHelp] = useState(false);
  const [inviteLinkBanner, setInviteLinkBanner] = useState<string | null>(null);
  const [inviteLinkError, setInviteLinkError] = useState<string | null>(null);
  const [prepModalOpen, setPrepModalOpen] = useState(false);
  const [wizardKind, setWizardKind] = useState<WizardKind>('meeting');
  const [wizardStartStep, setWizardStartStep] = useState<1 | 2 | 3>(1);
  const [includeBusinessStep, setIncludeBusinessStep] = useState(false);
  const [businessText, setBusinessText] = useState('');
  const [businessSkipped, setBusinessSkipped] = useState(false);
  const [skipWarned, setSkipWarned] = useState(false);
  const [recentSubjects, setRecentSubjects] = useState<string[]>([]);
  const [nothingSpecial, setNothingSpecial] = useState(false);
  const [justMe, setJustMe] = useState(false);
  const [meetingSetupComplete, setMeetingSetupComplete] = useState(false);
  const freshMeetingNeededRef = useRef(false);
  const prevActiveForResetRef = useRef(false);
  const startFailedRef = useRef(false);
  /** Details were cleared for the next meeting: late saves (minutes) must not blank the old meeting's people. */
  const snapshotDetachedRef = useRef(false);
  /** The finished meeting's own details, for its minutes while the next meeting is already being set up. */
  const finishedMeetingRef = useRef<{
    title: string;
    profile: ScenarioProfile;
    snapshot: typeof peopleSnapshotRef.current;
  } | null>(null);
  const [peopleDirectory, setPeopleDirectory] = useState<PersonRecord[]>([]);
  const [permanentGlossary, setPermanentGlossary] = useState<GlossaryEntry[]>([]);
  const [showPeopleManager, setShowPeopleManager] = useState(false);
  const [networkBanner, setNetworkBanner] = useState<NetworkBannerKind>(null);
  const [offlineWaitingMin, setOfflineWaitingMin] = useState(0);
  const offlineSinceRef = useRef<number | null>(null);
  const [showReconnect, setShowReconnect] = useState(false);
  const [continuePrompt, setContinuePrompt] = useState<{
    meeting: SavedMeetingRow;
    highlightContinue: boolean;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('cal')) {
      setWizardKind('meeting');
      setWizardStartStep(3);
      setIncludeBusinessStep(readUserPref(user?.id, BUSINESS_SETUP_PREF) !== '1');
      setPrepModalOpen(true);
      params.delete('cal');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('link-inbox')?.trim();
    const storedToken = sessionStorage.getItem('mma-link-inbox-token')?.trim();
    const token = urlToken || storedToken;
    if (!token) return;

    if (urlToken) {
      params.delete('link-inbox');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
    sessionStorage.removeItem('mma-link-inbox-token');

    void linkInboxToken(token)
      .then((res) => {
        const msg =
          res.movedCount === 1
            ? t('inviteLinkDoneOne').replace('{email}', res.email)
            : res.movedCount > 1
              ? t('inviteLinkDoneMany')
                  .replace('{email}', res.email)
                  .replace('{count}', String(res.movedCount))
              : t('inviteLinkDoneZero').replace('{email}', res.email);
        setInviteLinkBanner(msg);
      })
      .catch((err) => {
        setInviteLinkError(err instanceof Error ? err.message : String(err));
      });
  }, [user?.id, t]);
  const [outOfMinutes, setOutOfMinutes] = useState(false);
  const [isTrialActive, setIsTrialActive] = useState(false);
  const [trialWelcomeDismissed, setTrialWelcomeDismissed] = useState(true);
  const [serverBalanceOverride, setServerBalanceOverride] = useState<number | null | undefined>(undefined);
  const refreshMyanmarBanner = useCallback(() => {
    if (!profile || profile.is_owner || profile.payer_region !== 'myanmar') {
      setMyanmarBanner(null);
      return;
    }
    fetchLatestMyanmarGrantStatus()
      .then((row) => setMyanmarBanner(deriveMyanmarGrantBanner(row)))
      .catch(() => {});
  }, [profile]);

  useEffect(() => {
    refreshMyanmarBanner();
  }, [refreshMyanmarBanner]);

  const refreshCompanyTrialStatus = useCallback(() => {
    if (!user?.id || profile?.is_owner) {
      setCompanyTrialStatus(null);
      return;
    }
    fetchLatestCompanyTrialStatus()
      .then((row) => setCompanyTrialStatus(row))
      .catch(() => {});
  }, [user?.id, profile?.is_owner]);

  useEffect(() => {
    refreshCompanyTrialStatus();
  }, [refreshCompanyTrialStatus]);

  const effectiveBalanceSeconds =
    serverBalanceOverride !== undefined ? serverBalanceOverride : balanceSeconds;
  const translationSegmentsRef = useRef<TranslationSegment[]>([]);

  useEffect(() => {
    if (!user?.id || profile?.is_owner || !effectiveBalanceSeconds || effectiveBalanceSeconds <= 0) {
      setIsTrialActive(false);
      return;
    }
    let cancelled = false;
    void hasActiveTrialGrant(user.id).then((active) => {
      if (!cancelled) setIsTrialActive(active);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, profile?.is_owner, effectiveBalanceSeconds]);

  useEffect(() => {
    if (!user?.id || !isTrialActive || !effectiveBalanceSeconds || effectiveBalanceSeconds <= 0) {
      setTrialWelcomeDismissed(true);
      return;
    }
    try {
      const dismissed = window.localStorage.getItem(`trial-welcome-dismissed:${user.id}`) === '1';
      setTrialWelcomeDismissed(dismissed);
    } catch {
      setTrialWelcomeDismissed(false);
    }
  }, [user?.id, isTrialActive, effectiveBalanceSeconds]);

  const dismissTrialWelcome = useCallback(() => {
    setTrialWelcomeDismissed(true);
    if (user?.id) {
      try {
        window.localStorage.setItem(`trial-welcome-dismissed:${user.id}`, '1');
      } catch { /* storage blocked */ }
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    if (readUserPref(user.id, 'mma-onboarding-seen') !== '1') {
      setShowFirstRunGuide(true);
    }
  }, [user?.id]);

  const closeFirstRunGuide = useCallback(() => {
    setShowFirstRunGuide(false);
    writeUserPref(user?.id, 'mma-onboarding-seen', '1');
  }, [user?.id]);

  const saveTranscriptAndSignOut = useCallback(() => {
    try {
      if (translationSegmentsRef.current.length > 0) {
        localStorage.setItem(
          'interpreter-unsaved-transcript',
          JSON.stringify({
            savedAt: new Date().toISOString(),
            title: meetingTitleRef.current,
            segments: translationSegmentsRef.current,
          }),
        );
      }
    } catch {
      // ignore storage failure
    }
    setError('Please sign in again.');
    void signOut();
  }, [signOut]);

  useEffect(() => {
    setServerBalanceOverride(undefined);
    if (balanceSeconds != null && balanceSeconds > 0) {
      setOutOfMinutes(false);
    }
  }, [balanceSeconds]);

  useEffect(() => {
    return onServerBalanceUpdate((secs) => {
      setServerBalanceOverride(secs);
      if (secs != null && secs > 0) {
        setOutOfMinutes(false);
      }
    });
  }, []);
  const [meetingTitle, setMeetingTitle] = useState('');
  const meetingTitleRef = useRef('');
  meetingTitleRef.current = meetingTitle;
  const sessionModeRef = useRef<CaptureMode>('desktop');
  const sessionStartedAtRef = useRef<Date | null>(null);
  const savedMeetingIdRef = useRef<string | null>(null);
  const creatingMeetingPromiseRef = useRef<Promise<string | null> | null>(null);
  const recordingSecondsUsedRef = useRef(0);
  const errorLogRef = useRef<ErrorLogEntry[]>([]);
  const sessionsRef = useRef<MeetingSession[]>([]);
  const continueMeetingIdRef = useRef<string | null>(null);
  const continueChoiceRef = useRef<'continue' | 'new' | null>(null);
  const segmentIndexOffsetRef = useRef(0);
  const captureStreamRef = useRef<MediaStream | null>(null);
  const pauseCaptureOnlyRef = useRef<(() => void) | null>(null);
  const restartLiveCaptureRef = useRef<((stream: MediaStream) => Promise<void>) | null>(null);
  const networkBannerRef = useRef<NetworkBannerKind>(null);
  networkBannerRef.current = networkBanner;

  const pushErrorLog = useCallback((type: string, message: string) => {
    errorLogRef.current.push({
      timestamp: new Date().toISOString(),
      type,
      message,
    });
  }, []);

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const ensureSavedMeetingId = useCallback(async (): Promise<string | null> => {
    if (savedMeetingIdRef.current) return savedMeetingIdRef.current;
    if (creatingMeetingPromiseRef.current) return creatingMeetingPromiseRef.current;
    const started = sessionStartedAtRef.current ?? new Date();
    const fallbackTitle = `Meeting · ${started.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    const title = meetingTitleRef.current.trim() || fallbackTitle;
    const p = createSavedMeeting(title, sessionModeRef.current, peopleSnapshotRef.current ?? undefined, sessionsRef.current)
      .then((id) => {
        savedMeetingIdRef.current = id;
        return id;
      })
      .catch((e) => {
        pushErrorLog(
          'warn',
          `Could not create saved meeting row: ${e instanceof Error ? e.message : String(e)}`,
        );
        return null;
      })
      .finally(() => {
        creatingMeetingPromiseRef.current = null;
      });
    creatingMeetingPromiseRef.current = p;
    return p;
  }, [pushErrorLog]);

  const peopleSnapshotRef = useRef<{
    ids: string[];
    people: Array<ReturnType<typeof snapshotPeople>[number] & {
      joinedAt?: string | null;
      leftAt?: string | null;
      teamsName?: string;
    }>;
    attendanceBlock?: string;
  } | null>(null);
  const botAttendeesRef = useRef<BotAttendee[]>([]);

  /** What the minutes on screen were made from; the transcript download uses the same lines. */
  const minutesInputRef = useRef<{ lines: TranscriptSegmentInput[]; context: string } | null>(null);
  const persistSavedMeeting = useCallback(
    async (patch: Parameters<typeof updateSavedMeeting>[1]) => {
      const id = await ensureSavedMeetingId();
      if (!id) return;
      try {
        await updateSavedMeeting(id, {
          recording_seconds_used: recordingSecondsUsedRef.current,
          ...(snapshotDetachedRef.current ? {} : { people_snapshot: peopleSnapshotRef.current }),
          sessions: sessionsRef.current,
          ...patch,
        });
      } catch (e) {
        pushErrorLog('warn', `Save meeting: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [ensureSavedMeetingId, pushErrorLog],
  );

  const {
    status: speechStatus,
    activeSource: speechSource,
    toggle: toggleSpeech,
    stop: stopSpeech,
    playbackRate,
    setPlaybackRate,
  } = useSpeechPlayer(
    useCallback(
      (msg: string) => {
        if (/Your minutes are used up/i.test(msg)) {
          setOutOfMinutes(true);
          setServerBalanceOverride(0);
        } else if (/Please sign in again/i.test(msg)) {
          saveTranscriptAndSignOut();
          pushErrorLog('error', `Read aloud: ${msg}`);
          return;
        }
        setError(msg);
        pushErrorLog('error', `Read aloud: ${msg}`);
      },
      [pushErrorLog, saveTranscriptAndSignOut],
    ),
  );

  const [profiles, setProfiles] = useState<ScenarioProfile[]>(EMPTY_PROFILES);
  const [activeProfileId, setActiveProfileId] = useState<string>('profile-default');
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  useEffect(() => {
    const selected = selectedPeopleFromProfile(activeProfile, peopleDirectory);
    const botPeople = botAttendeesRef.current.length
      ? snapshotFromAttendees(botAttendeesRef.current, peopleDirectory)
      : snapshotPeople(selected);
    peopleSnapshotRef.current = {
      ids: botPeople.map((p) => p.id),
      people: botPeople,
      attendanceBlock: botAttendeesRef.current.length
        ? buildAttendanceBlock(botAttendeesRef.current)
        : undefined,
    };
  }, [activeProfile, peopleDirectory]);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [clockStartMs, setClockStartMs] = useState<number | null>(null);
  const clockBalanceRef = useRef<number | null>(null);
  const appVersionLabel = getAppVersionLabel();
  const appBuildTime = getAppBuildTime();

  useEffect(() => {
    const onUpdate = () => setUpdateAvailable(true);
    window.addEventListener(APP_UPDATE_EVENT, onUpdate);
    return () => window.removeEventListener(APP_UPDATE_EVENT, onUpdate);
  }, []);

  const [useGlossaryAndBriefing, setUseGlossaryAndBriefing] = useState(true);

  const [mode, setMode] = useState<CaptureMode>(DEFAULT_CAPTURE_MODE);
  const [uploadMinutesOnly, setUploadMinutesOnly] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadDurationSeconds, setUploadDurationSeconds] = useState<number | null>(null);
  const [uploadDurationCounting, setUploadDurationCounting] = useState(false);
  const [testingMode, setTestingMode] = useState(true);
  /** Live meetings: show the Burmese source line next to the English (off by default). */
  const [showBurmese, setShowBurmese] = useState(false);
  const prevUserIdRef = useRef<string | null>(null);
  const [permissionState, setPermissionState] = useState<PermissionState>({
    tabAudio: 'unknown',
    microphone: 'unknown',
  });
  const [translationSegments, setTranslationSegments] = useState<TranslationSegment[]>([]);
  translationSegmentsRef.current = translationSegments;
  const segmentIdRef = useRef(0);
  const [isPlayingTts, setIsPlayingTts] = useState(false);
  const [playTtsEnabled, setPlayTtsEnabled] = useState(false);
  const [playResponseTtsEnabled, setPlayResponseTtsEnabled] = useState(false);
  const [includeMyVoice, setIncludeMyVoice] = useState(true);
  const [listenMode, setListenMode] = useState<ListenMode>('bot');
  const [meetingLink, setMeetingLink] = useState('');
  const [botMeetingId, setBotMeetingId] = useState<string | null>(null);
  const botMeetingIdRef = useRef<string | null>(null);
  botMeetingIdRef.current = botMeetingId;
  const botAfterIdxRef = useRef(0);
  /** Lines already taken in for this bot meeting, also the ones the user removed. */
  const botSeenRef = useRef(new Set<number>());
  const botPollRef = useRef<number | null>(null);
  const botActiveRef = useRef(false);
  const listenModeRef = useRef<ListenMode>('bot');
  listenModeRef.current = listenMode;
  const [botFailedShare, setBotFailedShare] = useState(false);
  const [botStatusLine, setBotStatusLine] = useState('');
  const [botAttendees, setBotAttendees] = useState<BotAttendee[]>([]);
  botAttendeesRef.current = botAttendees;
  const [botDismissedIds, setBotDismissedIds] = useState<number[]>([]);
  const botStartedAtRef = useRef<string | null>(null);
  const [alsoShowMyWordsInBurmese, setAlsoShowMyWordsInBurmese] = useState(false);
  const [myVoiceOn, setMyVoiceOn] = useState(true);
  const myVoiceOnRef = useRef(myVoiceOn);
  myVoiceOnRef.current = myVoiceOn;
  const [selfMicActive, setSelfMicActive] = useState(false);
  const [selfMicNotice, setSelfMicNotice] = useState<string | null>(null);
  const [selfMicLevel, setSelfMicLevel] = useState(0);
  const [selfSpeaking, setSelfSpeaking] = useState(false);
  const [selfHeard, setSelfHeard] = useState(0);
  const [selfSent, setSelfSent] = useState(0);
  const [selfDropped, setSelfDropped] = useState(0);
  const [selfDropReasons, setSelfDropReasons] = useState<Record<string, number>>({});
  const [echoHeadsetTip, setEchoHeadsetTip] = useState(false);
  const echoDropCountRef = useRef(0);
  const echoTipShownRef = useRef(false);
  const lastLevelUiAtRef = useRef(0);
  const selfMicStreamRef = useRef<MediaStream | null>(null);
  const selfQueueBusyRef = useRef(false);
  const selfPendingQueueRef = useRef<Array<{ pcm: ArrayBuffer; capturedAt: number; owningGen: number; context: string; translateToBurmese: boolean }>>([]);
  const themEnglishHistoryRef = useRef<RecentMeetingLine[]>([]);
  const tabReferenceRef = useRef<TabReferenceCapture | null>(null);
  const [active, setActive] = useState(false);
  const activeBalanceRef = useRef<number | null>(null);

  // The moment a meeting starts its details count as used (saved with the workspace), so even a closed
  // tab or another device starts the next meeting empty. When it ends: empty the link box right away and
  // ask for fresh steps. Subject and briefing stay until the next meeting, because the minutes need them.
  useEffect(() => {
    const wasActive = prevActiveForResetRef.current;
    prevActiveForResetRef.current = active;
    if (active) snapshotDetachedRef.current = false;
    if (wasActive === active || (mode !== 'desktop' && mode !== 'upload_recording')) return;
    const markUsed = (used: boolean) =>
      setProfiles((prev) => prev.map((p) => (p.id === activeProfileId ? { ...p, usedInMeeting: used } : p)));
    if (active) {
      startFailedRef.current = false;
      markUsed(true);
      return;
    }
    if (startFailedRef.current) {
      // The bot never left: same meeting, let the user press Start again.
      startFailedRef.current = false;
      markUsed(false);
      return;
    }
    freshMeetingNeededRef.current = true;
    setMeetingLink('');
    setMeetingSetupComplete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  activeBalanceRef.current = effectiveBalanceSeconds ?? null;
  useEffect(() => {
    if (active) {
      clockBalanceRef.current = profile?.is_owner ? null : activeBalanceRef.current;
      setClockStartMs(Date.now());
    } else {
      setClockStartMs(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);


  const bumpDrop = useCallback((reason: string) => {
    setSelfDropped((n) => n + 1);
    setSelfDropReasons((prev) => ({ ...prev, [reason]: (prev[reason] ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    const inc = readUserPref(user?.id, 'mma-include-my-voice');
    setIncludeMyVoice(inc !== '0');
    const bur = readUserPref(user?.id, 'mma-my-voice-burmese');
    setAlsoShowMyWordsInBurmese(bur === '1');
    // Never remember a meeting link: an old one would send the bot to the wrong meeting.
    removeUserPref(user?.id, MEETING_LINK_PREF);
    setMeetingLink('');
    setListenMode(profile?.is_owner ? defaultListenMode('', readUserPref(user?.id, LISTEN_MODE_PREF)) : 'bot');
  }, [user?.id]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void completePaypalReturnIfNeeded().then((msg) => {
      if (msg) {
        setError(msg);
        void refreshBalance();
      }
    });
  }, [refreshBalance]);

  useEffect(() => {
    if (!sessionStartedAtRef.current || translationSegments.length === 0) return;
    const t = window.setTimeout(() => {
      void persistSavedMeeting({ segments: translationSegments });
    }, 1000);
    return () => clearTimeout(t);
  }, [translationSegments, persistSavedMeeting]);

  const [backendStatus, setBackendStatus] = useState<'unknown' | 'ok' | 'unreachable'>('unknown');
  const [backendError, setBackendError] = useState<string | null>(null);
  const [captureStream, setCaptureStream] = useState<MediaStream | null>(null);
  const [roomMicLevel, setRoomMicLevel] = useState(0);
  const [roomLowWarning, setRoomLowWarning] = useState(false);
  const roomLowWatchRef = useRef(createLowLevelWatch());
  const [interpretStatus, setInterpretStatus] = useState<'idle' | 'listening' | 'processing'>('idle');
  const [sessionStatusLine, setSessionStatusLine] = useState('');
  const [minutesStatus, setMinutesStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [minutesResult, setMinutesResult] = useState<MeetingMinutesResult | null>(null);
  const [minutesError, setMinutesError] = useState<string | null>(null);
  const [failedSegmentLocalId, setFailedSegmentLocalId] = useState<number | null>(null);
  const stopCaptureRef = useRef<(() => void) | null>(null);
  const sessionActiveRef = useRef(false);
  /** True while an upload-recording session owns the queue (until drain finishes or Stop). */
  const isUploadSessionRef = useRef(false);
  /** Session generation for an in-flight upload job (used to disable TTS). */
  const uploadSessionGenRef = useRef<number | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadSegmentTotalRef = useRef(0);
  const [uploadFileInputKey, setUploadFileInputKey] = useState(0);
  type UploadOutcome = {
    kind: 'success' | 'empty' | 'failed';
    decoded: number;
    translated: number;
    empty: number;
    failed: number;
  };
  const [uploadOutcome, setUploadOutcome] = useState<UploadOutcome | null>(null);
  const sessionIdRef = useRef('');
  const sessionGenRef = useRef(0);
  const segmentQueueRef = useRef<SegmentJob[]>([]);
  const activeWorkersRef = useRef(0);
  const drainRunningRef = useRef(false);
  const drainSegmentQueueRef = useRef<(() => Promise<void>) | null>(null);
  /** Next segmentIndex to append to the UI (ordered merge for parallel workers). */
  const nextDisplayIndexRef = useRef(1);
  const pendingDisplayRef = useRef<Map<number, { english: string; burmese: string; empty: boolean }>>(new Map());
  /** segmentIndexes already flushed (including empty failures) — late retries upsert. */
  const flushedIndexesRef = useRef<Set<number>>(new Set());
  const playTtsEnabledRef = useRef(playTtsEnabled);
  playTtsEnabledRef.current = playTtsEnabled;
  const englishTranscribeRef = useRef(false);
  const minutesOnlyRef = useRef(false);
  const minutesScriptRef = useRef<{ english: string; segmentIndex: number }[]>([]);
  const currentTtsRef = useRef<HTMLAudioElement | null>(null);
  const recentContextRef = useRef<RecentContextPair[]>([]);
  const termLockRef = useRef<TermLockMap>({});
  const jobIdRef = useRef(0);
  const queueDepthRef = useRef(0);
  const [, setQueueTick] = useState(0);

  const bumpQueueUi = useCallback(() => {
    queueDepthRef.current = segmentQueueRef.current.filter((j) => j.status === 'queued' || j.status === 'processing' || j.status === 'failed').length;
    setQueueTick((n) => n + 1);
  }, []);

  useEffect(() => {
    checkPermissions().then(setPermissionState);
  }, []);

  useEffect(() => {
    const apiBase = getApiBase();
    console.log('[Translate] Backend:', apiBase);
    setBackendError(null);
    healthCheck().then(({ ok, error: err }: { ok: boolean; error?: string }) => {
      if (ok) {
        setBackendStatus('ok');
        console.log('[Translate] Backend OK');
      } else {
        setBackendStatus('unreachable');
        const msg = err ?? 'Unknown';
        setBackendError(msg);
        pushErrorLog('warn', `Backend unreachable: ${msg}`);
        console.warn('[Translate] Backend unreachable:', err);
      }
    });
  }, [pushErrorLog]);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      void healthCheck().then(({ ok, error: err }) => {
        if (!ok) {
          setBackendStatus('unreachable');
          setBackendError(err ?? 'Unknown');
        } else if (backendStatus !== 'ok') {
          setBackendStatus('ok');
          setBackendError(null);
        }
      });
    }, 60_000);
    return () => clearInterval(id);
  }, [active, backendStatus]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && active) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [active]);

  useEffect(() => {
    const refreshWaiting = () => {
      const buffered = waitingMinutes(bufferedUnfinishedMs(segmentQueueRef.current));
      const elapsed = offlineSinceRef.current
        ? waitingMinutes(Date.now() - offlineSinceRef.current)
        : 0;
      setOfflineWaitingMin(Math.max(buffered, elapsed));
    };
    const onOffline = () => {
      if (!sessionActiveRef.current && segmentQueueRef.current.every((j) => j.status !== 'queued' && j.status !== 'processing')) {
        return;
      }
      if (offlineSinceRef.current == null) offlineSinceRef.current = Date.now();
      refreshWaiting();
      setNetworkBanner('offline');
    };
    const onOnline = () => {
      offlineSinceRef.current = null;
      if (networkBannerRef.current === 'offline' || sessionActiveRef.current) {
        setNetworkBanner('catching-up');
      }
      void drainSegmentQueueRef.current?.();
      if (botActiveRef.current && botMeetingIdRef.current) {
        botAfterIdxRef.current = 0;
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    const tick = window.setInterval(() => {
      if (networkBannerRef.current === 'offline') refreshWaiting();
    }, 5000);
    if (isBrowserOffline()) onOffline();
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    writeUserPref(uid, MODE_STORAGE_KEY, mode);
  }, [user?.id, mode]);
  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    writeUserPref(uid, TESTING_MODE_STORAGE_KEY, testingMode ? '1' : '0');
  }, [user?.id, testingMode]);
  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    setShowBurmese(readUserPref(uid, SHOW_BURMESE_PREF) === '1');
  }, [user?.id]);
  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    writeUserPref(uid, UPLOAD_MINUTES_ONLY_KEY, uploadMinutesOnly ? '1' : '0');
  }, [user?.id, uploadMinutesOnly]);

  useEffect(() => {
    let cancelled = false;
    if (!uploadFile) {
      setUploadDurationSeconds(null);
      setUploadDurationCounting(false);
      return;
    }
    setUploadDurationCounting(true);
    void probeAudioFileDuration(uploadFile)
      .then((durationMs) => {
        if (!cancelled) setUploadDurationSeconds(durationMs / 1000);
      })
      .catch(() => {
        if (!cancelled) setUploadDurationSeconds(null);
      })
      .finally(() => {
        if (!cancelled) setUploadDurationCounting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uploadFile]);

  useEffect(() => {
    const uid = user?.id ?? null;
    const prev = prevUserIdRef.current;
    if (prev && prev !== uid) {
      void clearAllSegments();
    }
    prevUserIdRef.current = uid;

    if (!uid) return;
    setMode(normalizeStoredMode(readUserPref(uid, MODE_STORAGE_KEY)));
    const uploadPref = readUserPref(uid, UPLOAD_MINUTES_ONLY_KEY);
    if (uploadPref != null) {
      setUploadMinutesOnly(uploadPref === '1');
    } else {
      setUploadMinutesOnly(localStorage.getItem('interpreter-upload-english-only') === '1');
    }
    const testingPref = readUserPref(uid, TESTING_MODE_STORAGE_KEY);
    setTestingMode(testingPref !== '0');
    setBusinessSkipped(readUserPref(uid, BUSINESS_SETUP_PREF) === '1');
    setSkipWarned(readUserPref(uid, BUSINESS_SKIP_WARNED_PREF) === '1');
    setRecentSubjects(parseRecentSubjects(readUserPref(uid, RECENT_SUBJECTS_PREF)));
    setNothingSpecial(readUserPref(uid, BRIEFING_NOTHING_PREF) === '1');
    setJustMe(readUserPref(uid, ATTENDEES_JUST_ME_PREF) === '1');
    // The subject is not kept over a reload, so the steps are never "already done" on opening.
    setMeetingTitle('');
    setMeetingSetupComplete(false);
    const storedBusiness = readUserPref(uid, BUSINESS_DESC_PREF);
    if (storedBusiness) setBusinessText(storedBusiness);
  }, [user?.id]);

  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    let cancelled = false;
    setWorkspaceReady(false);
    void loadWorkspaceForUser(uid)
      .then((ws) => {
        if (cancelled) return;
        // Older versions left this key behind together with old meeting details: clear those once.
        const leftover = readUserPref(uid, MEETING_SETUP_DONE_PREF) !== null;
        removeUserPref(uid, MEETING_SETUP_DONE_PREF);
        const freshProfiles = clearUsedMeetings(ws.scenario_profiles, leftover);
        setProfiles(freshProfiles);
        const current = freshProfiles.find((p) => p.id === ws.active_scenario_id) ?? freshProfiles[0];
        if (!hasMeetingDetails(current, '', '')) {
          setNothingSpecial(false);
          setJustMe(false);
          removeUserPref(uid, BRIEFING_NOTHING_PREF);
          removeUserPref(uid, ATTENDEES_JUST_ME_PREF);
        }
        setActiveProfileId(ws.active_scenario_id ?? ws.scenario_profiles[0]?.id ?? 'profile-default');
        setUseGlossaryAndBriefing(ws.use_glossary_briefing);
        setPeopleDirectory(ws.people_directory ?? []);
        setPermanentGlossary(ws.permanent_glossary ?? []);
        const fromProfile = readBusinessBackground(ws.scenario_profiles[0]);
        const fromPref = readUserPref(uid, BUSINESS_DESC_PREF) ?? '';
        setBusinessText(fromProfile || fromPref);
        setWorkspaceReady(true);
      })
      .catch((e) => {
        if (cancelled) return;
        pushErrorLog('error', `Could not load your scenario profiles: ${e instanceof Error ? e.message : String(e)}`);
        setWorkspaceReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, pushErrorLog]);

  useEffect(() => {
    const uid = user?.id;
    if (!uid || !workspaceReady) return;
    const t = window.setTimeout(() => {
      void upsertInterpreterWorkspace(uid, {
        scenario_profiles: withBusinessBackground(profiles, businessText),
        active_scenario_id: activeProfileId,
        use_glossary_briefing: useGlossaryAndBriefing,
        people_directory: peopleDirectory,
        permanent_glossary: permanentGlossary,
      }).catch((e) => {
        pushErrorLog('warn', `Could not save scenario profiles: ${e instanceof Error ? e.message : String(e)}`);
      });
    }, 800);
    return () => clearTimeout(t);
  }, [user?.id, workspaceReady, profiles, activeProfileId, useGlossaryAndBriefing, businessText, peopleDirectory, permanentGlossary, pushErrorLog]);

  const minutesOnlySession = isMinutesOnlyMode(mode, uploadMinutesOnly);

  const playTts = useCallback((base64: string) => {
    if (currentTtsRef.current) {
      currentTtsRef.current.pause();
      currentTtsRef.current = null;
    }
    const audio = new Audio('data:audio/mp3;base64,' + base64);
    currentTtsRef.current = audio;
    setIsPlayingTts(true);
    void audio.play().catch(() => {
      currentTtsRef.current = null;
      setIsPlayingTts(false);
    });
    audio.onended = () => {
      currentTtsRef.current = null;
      setIsPlayingTts(false);
    };
  }, []);

  const appendSelfSegment = useCallback((english: string, burmese: string, capturedAt: number) => {
    const eng = english.trim();
    const my = burmese.trim();
    if (!eng) return;

    setTranslationSegments((prev) => {
      const next: TranslationSegment[] = [
        ...prev,
        {
          id: ++segmentIdRef.current,
          text: eng,
          shownAt: capturedAt,
          burmeseText: my || undefined,
          speaker: 'you',
        },
      ];
      next.sort((a, b) => a.shownAt - b.shownAt || a.id - b.id);
      return next;
    });
  }, []);

  const drainSelfQueue = useCallback(async () => {
    if (selfQueueBusyRef.current) return;
    selfQueueBusyRef.current = true;
    try {
      while (selfPendingQueueRef.current.length > 0) {
        const item = selfPendingQueueRef.current.shift()!;
        if (sessionGenRef.current !== item.owningGen) continue;
        try {
          const res = await interpretSelfSegment(
            item.pcm,
            item.context || undefined,
            item.translateToBurmese,
          );
          if (sessionGenRef.current !== item.owningGen) continue;
          const eng = res.englishText?.trim() ?? '';
          const bur = res.burmeseText?.trim() ?? '';
          if (eng) {
            if (isNearDuplicateMicLine(eng, themEnglishHistoryRef.current, Date.now())) {
              bumpDrop('duplicate_text');
            } else {
              appendSelfSegment(eng, bur, item.capturedAt);
            }
          } else {
            bumpDrop(res.diagnostics?.fallbackReason || 'empty');
          }
        } catch (err) {
          if (sessionGenRef.current !== item.owningGen) continue;
          if (isAuthError(err)) {
            saveTranscriptAndSignOut();
            return;
          }
          pushErrorLog('warn', `Self channel: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } finally {
      selfQueueBusyRef.current = false;
    }
  }, [appendSelfSegment, bumpDrop, pushErrorLog, saveTranscriptAndSignOut]);

  const removeSegment = useCallback((segmentId: number) => {
    setTranslationSegments((prev) => {
      const next = prev.filter((s) => s.id !== segmentId);
      if (sessionStartedAtRef.current) {
        void persistSavedMeeting({ segments: next });
      }
      return next;
    });
  }, [persistSavedMeeting]);

  const toggleMyVoice = useCallback(() => {
    setMyVoiceOn((prev) => {
      const next = !prev;
      myVoiceOnRef.current = next;
      return next;
    });
  }, []);

  const appendTranslation = useCallback((english: string, burmese: string, segmentIndex: number) => {
    const eng = english.trim();
    const my = burmese.trim();
    if (!eng && !my) return;

    setTranslationSegments((prev) => {
      const lastText = prev[prev.length - 1]?.text ?? '';
      const displayEnglish = eng ? mergeSegmentText(eng, lastText) : null;

      // mergeSegmentText returns null for empty or duplicate English — never fall back to raw `eng`.
      if (eng && displayEnglish === null) return prev;
      if (!displayEnglish && !my) return prev;

      if (displayEnglish) {
        recentContextRef.current = [
          ...recentContextRef.current,
          { burmese: my, english: displayEnglish },
        ].slice(-4);
        themEnglishHistoryRef.current = [
          ...themEnglishHistoryRef.current,
          { english: displayEnglish, shownAt: Date.now() },
        ].filter((line) => Date.now() - line.shownAt <= 90_000);
      }

      const next: TranslationSegment[] = [
        ...prev,
        {
          id: ++segmentIdRef.current,
          text: displayEnglish || '(Burmese heard; English empty)',
          shownAt: Date.now(),
          burmeseText: my || undefined,
          segmentIndex,
          speaker: 'them',
        },
      ];
      next.sort((a, b) => a.shownAt - b.shownAt || a.id - b.id);
      return next;
    });
  }, []);

  /** Replace or append a segment that was previously flushed as empty (manual retry). */
  const upsertTranslation = useCallback((english: string, burmese: string, segmentIndex: number) => {
    const eng = english.trim();
    const my = burmese.trim();
    if (!eng && !my) return;

    setTranslationSegments((prev) => {
      const existingIdx = prev.findIndex((s) => s.segmentIndex === segmentIndex);
      const placeholder = '(Burmese heard; English empty)';
      const text = eng || placeholder;

      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          text,
          burmeseText: my || undefined,
          shownAt: Date.now(),
        };
        return next;
      }

      const lastText = prev[prev.length - 1]?.text ?? '';
      const displayEnglish = eng ? mergeSegmentText(eng, lastText) : null;
      if (eng && displayEnglish === null) {
        // Still show retry result even if similar to neighbor
        return [
          ...prev,
          {
            id: ++segmentIdRef.current,
            text: eng,
            shownAt: Date.now(),
            burmeseText: my || undefined,
            segmentIndex,
          },
        ];
      }

      return [
        ...prev,
        {
          id: ++segmentIdRef.current,
          text: displayEnglish || placeholder,
          shownAt: Date.now(),
          burmeseText: my || undefined,
          segmentIndex,
        },
      ];
    });

    if (eng) {
      recentContextRef.current = [
        ...recentContextRef.current,
        { burmese: my, english: eng },
      ].slice(-4);
    }
  }, []);

  const flushOrderedDisplay = useCallback(() => {
    while (pendingDisplayRef.current.has(nextDisplayIndexRef.current)) {
      const idx = nextDisplayIndexRef.current;
      const item = pendingDisplayRef.current.get(idx)!;
      pendingDisplayRef.current.delete(idx);
      nextDisplayIndexRef.current = idx + 1;
      flushedIndexesRef.current.add(idx);
      if (!item.empty) {
        appendTranslation(item.english, item.burmese, idx);
      }
    }
  }, [appendTranslation]);

  const persistJob = useCallback(async (job: SegmentJob) => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    job.revision += 1;
    const revision = job.revision;
    try {
      await putSegment(jobToStored(job, sid, revision));
    } catch (e) {
      pushErrorLog('warn', `IndexedDB put failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [pushErrorLog]);

  const processOneJob = useCallback(async (
    job: SegmentJob,
    combinedContext: string,
  ) => {
    // Caller claimed the job (status === 'processing'). Retry in-place — never re-queue
    // while this worker still owns the job (avoids double-claim by the other worker).
    const owningGen = job.sessionGen;

    while (job.attempts < MAX_SEGMENT_ATTEMPTS) {
      if (sessionGenRef.current !== owningGen) return;

      if (isBrowserOffline()) {
        job.status = 'queued';
        await persistJob(job);
        bumpQueueUi();
        setNetworkBanner('offline');
        setOfflineWaitingMin(waitingMinutes(bufferedUnfinishedMs(segmentQueueRef.current)));
        return;
      }

      job.attempts += 1;
      await persistJob(job);
      bumpQueueUi();

      const termLockSnap = { ...termLockRef.current };
      const recentSnap = recentContextRef.current.slice(-4);
      const waiting = segmentQueueRef.current.filter((j) => j.status === 'queued').length;
      const oldestQueued = segmentQueueRef.current.find((j) => j.status === 'queued' || j.status === 'processing');
      const lagMin = oldestQueued
        ? Math.max(0, Math.round((Date.now() - oldestQueued.enqueuedAt) / 60000))
        : 0;
      setInterpretStatus('processing');
      const uploadTotal = uploadSegmentTotalRef.current;
      const uploadProgress =
        uploadSessionGenRef.current === owningGen && uploadTotal > 0
          ? ` (${job.segmentIndex} of ${uploadTotal})`
          : '';
      setSessionStatusLine(
        `${minutesOnlyRef.current ? 'Processing recording' : englishTranscribeRef.current ? 'Transcribing' : 'Translating'} segment ${job.segmentIndex}${uploadProgress}` +
          (lagMin > 0 ? ` · catching up · ~${lagMin} min behind` : '') +
          (waiting > 0 ? ` · ${waiting} waiting` : ''),
      );

      try {
        const wantTts =
          playTtsEnabledRef.current && listenModeRef.current !== 'bot' && job.sessionGen !== uploadSessionGenRef.current;
        const result = await interpretSegment(
          job.pcm,
          combinedContext || undefined,
          termLockSnap,
          recentSnap,
          wantTts,
          englishTranscribeRef.current,
        );

        if (sessionGenRef.current !== owningGen) return;

        if (result.termLock) {
          termLockRef.current = { ...termLockRef.current, ...result.termLock };
        }
        if (result.diagnostics) appendInterpretMetrics(result.diagnostics);

        const burmese = result.burmeseText?.trim() ?? '';
        const english = result.englishText?.trim() ?? '';
        const englishOnly = englishTranscribeRef.current;
        const hasOutput = englishOnly ? !!english : !!(burmese || english);
        if (!hasOutput) {
          job.status = 'empty';
          if (flushedIndexesRef.current.has(job.segmentIndex)) {
            // already advanced past this index
          } else {
            pendingDisplayRef.current.set(job.segmentIndex, { english: '', burmese: '', empty: true });
          }
          pushErrorLog('warn', `Segment ${job.segmentIndex}: empty STT${englishOnly ? '' : '/MT'}`);
        } else if (flushedIndexesRef.current.has(job.segmentIndex)) {
          job.status = 'done';
          if (minutesOnlyRef.current) {
            if (english) minutesScriptRef.current.push({ english, segmentIndex: job.segmentIndex });
          } else {
            upsertTranslation(english, burmese, job.segmentIndex);
            if (wantTts && result.audioBase64) playTts(result.audioBase64);
          }
        } else {
          job.status = 'done';
          if (minutesOnlyRef.current) {
            if (english) minutesScriptRef.current.push({ english, segmentIndex: job.segmentIndex });
          } else {
            pendingDisplayRef.current.set(job.segmentIndex, { english, burmese, empty: false });
            if (wantTts && result.audioBase64) playTts(result.audioBase64);
          }
        }

        job.pcm = new ArrayBuffer(0);
        job.revision += 1;
        await updateSegment(job.localId, {
          status: job.status,
          attempts: job.attempts,
          revision: job.revision,
        });
        if (job.durationMs > 0) {
          recordingSecondsUsedRef.current += job.durationMs / 1000;
        }
        if (!minutesOnlyRef.current) flushOrderedDisplay();
        bumpQueueUi();
        return;
      } catch (e) {
        if (sessionGenRef.current !== owningGen) return;
        const msg = e instanceof Error ? e.message : 'Interpret failed';
        if (isNoBalanceError(e)) {
          job.status = 'failed';
          job.error = msg;
          await persistJob(job);
          bumpQueueUi();
          stopCaptureRef.current?.();
          stopCaptureRef.current = null;
          setActive(false);
          setInterpretStatus('idle');
          setSessionStatusLine('');
          setServerBalanceOverride(0);
          setOutOfMinutes(true);
          setError('Your minutes are used up. Buy more to continue.');
          pushErrorLog('error', `Segment ${job.segmentIndex}: ${msg}`);
          return;
        }
        if (isAuthError(e)) {
          job.status = 'failed';
          job.error = msg;
          await persistJob(job);
          bumpQueueUi();
          stopCaptureRef.current?.();
          stopCaptureRef.current = null;
          setActive(false);
          setInterpretStatus('idle');
          setSessionStatusLine('');
          pushErrorLog('error', `Segment ${job.segmentIndex}: ${msg}`);
          saveTranscriptAndSignOut();
          return;
        }
        const offlineFail = isOfflineOrNetworkError(e);
        if (!shouldCountAttempt({ offline: isBrowserOffline(), networkError: offlineFail })) {
          job.attempts = Math.max(0, job.attempts - 1);
          job.offlineRetries = (job.offlineRetries ?? 0) + 1;
          job.status = 'processing';
          pushErrorLog('warn', `Segment ${job.segmentIndex}: network drop, keeping audio (${msg})`);
          if (isBrowserOffline()) {
            setNetworkBanner('offline');
            setOfflineWaitingMin(waitingMinutes(bufferedUnfinishedMs(segmentQueueRef.current)));
          }
          await persistJob(job);
          await waitForOnlineThenBackoff(nextRetryDelayMs((job.offlineRetries ?? 1) - 1), {
            shouldStop: () => sessionGenRef.current !== owningGen,
          });
          if (sessionGenRef.current !== owningGen) return;
          continue;
        }
        if (job.attempts < MAX_SEGMENT_ATTEMPTS) {
          setError(formatUserError(e, 'recording_segment', lang));
          pushErrorLog('error', `Segment ${job.segmentIndex}: ${msg}`);
          await persistJob(job);
          await new Promise((r) => setTimeout(r, 2000 * job.attempts));
          continue;
        }
        job.status = 'failed';
        job.error = msg;
        if (!flushedIndexesRef.current.has(job.segmentIndex)) {
          pendingDisplayRef.current.set(job.segmentIndex, { english: '', burmese: '', empty: true });
          flushOrderedDisplay();
        }
        setFailedSegmentLocalId(job.localId);
        const keptBurmese = Boolean(job.error && /burmese/i.test(job.error));
        setError(formatUserError(e, keptBurmese ? 'recording_segment_kept' : 'recording_segment', lang));
        pushErrorLog('error', `Segment ${job.segmentIndex} final: ${msg}`);
        setSessionStatusLine(t('errServerSegmentNext'));
        await persistJob(job);
        bumpQueueUi();
        return;
      }
    }

    // Safety: exhausted attempts without an explicit return
    if (sessionGenRef.current === owningGen && job.status === 'processing') {
      job.status = 'failed';
      job.error = 'Exhausted retries';
      if (!flushedIndexesRef.current.has(job.segmentIndex)) {
        pendingDisplayRef.current.set(job.segmentIndex, { english: '', burmese: '', empty: true });
        flushOrderedDisplay();
      }
      setFailedSegmentLocalId(job.localId);
      await persistJob(job);
      bumpQueueUi();
    }
  }, [persistJob, bumpQueueUi, playTts, flushOrderedDisplay, pushErrorLog, upsertTranslation, refreshBalance]);

  const finishUploadSession = useCallback(() => {
    isUploadSessionRef.current = false;
    uploadSessionGenRef.current = null;
    uploadAbortRef.current = null;
    stopCaptureRef.current = null;
    setUploadFile(null);
    setUploadFileInputKey((k) => k + 1);
    setActive(false);
    setInterpretStatus('idle');
    minutesScriptRef.current = [];
  }, []);

  const generateMinutesFromRecording = useCallback(async (combinedContext: string) => {
    const parts = [...minutesScriptRef.current].sort((a, b) => a.segmentIndex - b.segmentIndex);
    const fullScript = parts.map((s) => s.english).join('\n').trim();
    if (!fullScript) {
      const msg = 'No speech detected in the recording. Check that tab audio was shared.';
      setError(msg);
      setMinutesStatus('error');
      setMinutesError(msg);
      return false;
    }
    setSessionStatusLine('Writing meeting minutes…');
    setMinutesStatus('loading');
    setMinutesError(null);
    try {
      const result = await generateMeetingMinutes(
        fullScript,
        combinedContext || undefined,
        parts.map((s) => ({ english: s.english, segmentIndex: s.segmentIndex })),
      );
      setMinutesResult(result);
      setMinutesStatus('success');
      setSessionStatusLine('Meeting minutes ready');
      void persistSavedMeeting({ minutes: result });
      return true;
    } catch (e) {
      if (isNoBalanceError(e)) {
        setServerBalanceOverride(0);
        setOutOfMinutes(true);
      } else if (isAuthError(e)) {
        saveTranscriptAndSignOut();
      }
      const msg = formatUserError(e, 'general', lang);
      setMinutesError(msg);
      setMinutesStatus('error');
      setError(msg);
      pushErrorLog('error', `Meeting minutes: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }, [pushErrorLog, persistSavedMeeting]);

  const drainSegmentQueue = useCallback(async () => {
    if (drainRunningRef.current) return;
    drainRunningRef.current = true;

    const combinedContext = buildMeetingContext({
      useGlossaryAndBriefing,
      glossary: activeProfile.glossary,
      permanentGlossary,
      directory: activeProfile.directory,
      selectedPeople: selectedPeopleFromProfile(activeProfile, peopleDirectory),
      briefing: activeProfile.briefing,
      businessBackground: businessText,
      glossaryToText: glossaryEntriesToText,
      directoryToText: directoryEntriesToText,
    });
    const drainGen = sessionGenRef.current;

    drainSegmentQueueRef.current = drainSegmentQueue;

    const workerLoop = async () => {
      for (;;) {
        if (sessionGenRef.current !== drainGen) return;
        if (isBrowserOffline()) return;
        const job = segmentQueueRef.current.find((j) => j.status === 'queued');
        if (!job) return;
        // Claim synchronously so parallel workers never pick the same job.
        job.status = 'processing';
        activeWorkersRef.current += 1;
        try {
          await processOneJob(job, combinedContext);
        } finally {
          activeWorkersRef.current -= 1;
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: PARALLEL_WORKERS }, () => workerLoop()));
    } finally {
      drainRunningRef.current = false;
      if (
        sessionGenRef.current === drainGen &&
        segmentQueueRef.current.some((j) => j.status === 'queued')
      ) {
        if (!isBrowserOffline()) void drainSegmentQueue();
        return;
      }
    }

    if (sessionGenRef.current !== drainGen) return;

    const stillUnfinished = segmentQueueRef.current.some(
      (j) => j.status === 'queued' || j.status === 'processing',
    );
    if (stillUnfinished) {
      if (!isBrowserOffline()) void drainSegmentQueue();
      return;
    }

    if (networkBannerRef.current === 'catching-up') {
      const stillWaiting = segmentQueueRef.current.some((j) => j.status === 'queued' || j.status === 'processing');
      if (!stillWaiting) setNetworkBanner(null);
    }

    if (sessionActiveRef.current) {
      setInterpretStatus(isUploadSessionRef.current ? 'processing' : 'listening');
      setSessionStatusLine(
        isUploadSessionRef.current
          ? 'Queueing remaining audio…'
          : sessionModeRef.current === 'face_to_face'
            ? ''
            : `Recording next ~${Math.round(SEGMENT_MS / 60000)}-minute segment…`,
      );
    } else {
      setInterpretStatus('idle');
      if (isUploadSessionRef.current) {
        const jobs = segmentQueueRef.current;
        const translated = jobs.filter((j) => j.status === 'done').length;
        const emptyJobs = jobs.filter((j) => j.status === 'empty').length;
        const failedJobs = jobs.filter((j) => j.status === 'failed').length;

        if (minutesOnlyRef.current) {
          if (translated > 0) {
            await generateMinutesFromRecording(combinedContext);
          } else if (failedJobs > 0) {
            setSessionStatusLine('Could not process the recording');
            setError('Processing failed. Check Backend connected at the top, then try again.');
          } else if (jobs.length > 0) {
            setSessionStatusLine('No speech detected in recording');
            setError('No speech detected in the recording. Check that tab audio was shared.');
          } else {
            setError('Recording was empty. Share tab audio when selecting the meeting tab.');
          }
          finishUploadSession();
          return;
        }

        if (translated > 0) {
          setSessionStatusLine(`Done · ${translated} segments translated`);
          setUploadOutcome({
            kind: 'success',
            decoded: jobs.length,
            translated,
            empty: emptyJobs,
            failed: failedJobs,
          });
        } else if (failedJobs > 0) {
          setSessionStatusLine(`Finished with errors · ${failedJobs} segments failed`);
          setUploadOutcome({
            kind: 'failed',
            decoded: jobs.length,
            translated: 0,
            empty: emptyJobs,
            failed: failedJobs,
          });
          setError('Transcription failed for all segments. Check Backend connected at the top, then try again.');
        } else if (jobs.length > 0) {
          setSessionStatusLine('Done · no speech detected in recording');
          setUploadOutcome({
            kind: 'empty',
            decoded: jobs.length,
            translated: 0,
            empty: emptyJobs,
            failed: failedJobs,
          });
          setError(
            englishTranscribeRef.current
              ? 'Decoding finished but no English speech was detected. Check the file plays correctly, then try again.'
              : 'Decoding finished but no Burmese speech was detected. Check the file plays correctly in VLC, then try again.',
          );
        } else {
          setSessionStatusLine('Done · no segments were queued');
          setUploadOutcome({
            kind: 'empty',
            decoded: 0,
            translated: 0,
            empty: 0,
            failed: 0,
          });
          setError('Audio decoded but no segments were sent for translation. Please try again.');
        }
        finishUploadSession();
      } else {
        setSessionStatusLine('All segments finished');
      }
    }
  }, [activeProfile, useGlossaryAndBriefing, processOneJob, finishUploadSession, generateMinutesFromRecording]);

  const enqueueSegment = useCallback((pcm: ArrayBuffer, segmentIndex: number, durationMs: number) => {
    const indexed = segmentIndex + segmentIndexOffsetRef.current;
    const job: SegmentJob = {
      localId: ++jobIdRef.current,
      segmentIndex: indexed,
      pcm,
      durationMs,
      status: 'queued',
      attempts: 0,
      enqueuedAt: Date.now(),
      revision: 0,
      sessionGen: sessionGenRef.current,
    };
    segmentQueueRef.current.push(job);
    void persistJob(job);

    const bufferedMs = bufferedUnfinishedMs(segmentQueueRef.current);
    const waiting = segmentQueueRef.current.filter((j) => j.status === 'queued' || j.status === 'processing').length;
    const skipStatusOverwrite = isUploadSessionRef.current && sessionActiveRef.current;
    if (!skipStatusOverwrite) {
      if (bufferedMs >= WARN_BUFFERED_MS) {
        const mins = Math.round(bufferedMs / 60000);
        setSessionStatusLine(`Catching up · ~${mins} min buffered · ${waiting} segments in queue (nothing dropped)`);
        pushErrorLog('warn', `Large backlog: ${mins} min buffered, ${waiting} unfinished segments`);
      } else if (waiting > PARALLEL_WORKERS) {
        const oldest = segmentQueueRef.current.find((j) => j.status === 'queued' || j.status === 'processing');
        const lagMin = oldest ? Math.max(0, Math.round((Date.now() - oldest.enqueuedAt) / 60000)) : 0;
        setSessionStatusLine(
          `Catching up` +
            (lagMin > 0 ? ` · ~${lagMin} min behind` : '') +
            ` · ${waiting - PARALLEL_WORKERS} waiting`,
        );
      }
    }

    bumpQueueUi();
    void drainSegmentQueue();
  }, [persistJob, bumpQueueUi, drainSegmentQueue, pushErrorLog]);

  const retryFailedSegment = useCallback(async () => {
    const job = segmentQueueRef.current.find((j) => j.localId === failedSegmentLocalId && j.status === 'failed');
    if (!job) {
      setError('Nothing left to retry for that segment.');
      return;
    }
    if (job.pcm.byteLength === 0) {
      try {
        const fromDb = await getSegmentPcm(job.localId);
        if (fromDb && fromDb.byteLength > 0) {
          job.pcm = fromDb;
        }
      } catch {
        /* ignore */
      }
    }
    if (job.pcm.byteLength === 0) {
      setError('Nothing left to retry for that segment (audio was cleared).');
      return;
    }
    job.status = 'queued';
    job.attempts = 0;
    job.error = undefined;
    job.sessionGen = sessionGenRef.current;
    setFailedSegmentLocalId(null);
    setError(null);
    void persistJob(job);
    bumpQueueUi();
    void drainSegmentQueue();
  }, [failedSegmentLocalId, bumpQueueUi, drainSegmentQueue, persistJob]);

  const clearForNewMeeting = useCallback(() => {
    freshMeetingNeededRef.current = false;
    continueMeetingIdRef.current = null;
    continueChoiceRef.current = null;
    if (!snapshotDetachedRef.current) {
      finishedMeetingRef.current = { title: meetingTitle, profile: activeProfile, snapshot: peopleSnapshotRef.current };
    }
    snapshotDetachedRef.current = true;
    setMeetingTitle('');
    meetingTitleRef.current = '';
    setMeetingLink('');
    setMeetingSetupComplete(false);
    setProfiles((prev) => prev.map((p) => (p.id === activeProfileId ? clearMeetingDetails(p) : p)));
    setNothingSpecial(false);
    setJustMe(false);
    removeUserPref(user?.id, BRIEFING_NOTHING_PREF);
    removeUserPref(user?.id, ATTENDEES_JUST_ME_PREF);
  }, [user?.id, activeProfileId, activeProfile, meetingTitle]);

  const openMeetingWizard = useCallback((opts?: { businessOnly?: boolean; step?: 1 | 2 | 3 }) => {
    const businessDone = readUserPref(user?.id, BUSINESS_SETUP_PREF) === '1' || businessSkipped;
    if (opts?.businessOnly) {
      setWizardKind('business');
      setIncludeBusinessStep(true);
      setWizardStartStep(1);
    } else {
      setWizardKind('meeting');
      setIncludeBusinessStep(!businessDone);
      setWizardStartStep(opts?.step ?? 1);
      // The last meeting is over: a new meeting starts empty.
      if (freshMeetingNeededRef.current) clearForNewMeeting();
    }
    setPrepModalOpen(true);
  }, [user?.id, businessSkipped, clearForNewMeeting]);

  const startInterpretation = useCallback(async () => {
    setError(null);
    setMinutesResult(null);
    setMinutesStatus('idle');
    setMinutesError(null);
    stopSpeech();
    if (mode === 'upload_recording' && !uploadFile) {
      const msg = 'Choose a meeting recording file before starting.';
      setError(msg);
      pushErrorLog('error', msg);
      return;
    }
    if (mode === 'upload_recording' && uploadFile) {
      const recMinutes = costMinutesFor({ kind: 'recording', durationSeconds: uploadDurationSeconds });
      if (
        recMinutes > 0 &&
        !hasEnoughPlanSeconds(recMinutes, effectiveBalanceSeconds, Boolean(profileRef.current?.is_owner))
      ) {
        setShowBooking(true);
        return;
      }
    }
    if (drainRunningRef.current || activeWorkersRef.current > 0) {
      setError('Still finishing the previous session’s translations. Wait a moment, then Start again.');
      return;
    }
    if (mode === 'desktop' && !meetingSetupComplete) {
      openMeetingWizard();
      return;
    }
    const botListen = mode === 'desktop' && listenMode === 'bot';
    if (botListen && !isAllowedMeetingUrl(meetingLink)) {
      setError(t('botNeedLink'));
      return;
    }
    if (mode !== 'upload_recording' && mode !== 'translate_document' && !botListen) {
      const dev = detectDevice();
      const tabBlocked = isTabAudioMode(mode) && !dev.supportsTabAudio;
      const checkDone = readUserPref(user?.id, 'mma-device-check-done') === '1';
      if (tabBlocked || !checkDone) {
        setShowDeviceCheck(true);
        return;
      }
    }
    if (profileRef.current && !profileRef.current.is_owner) {
      try {
        const bal = await getRecordingBalanceSeconds();
        setServerBalanceOverride(bal);
        if (bal <= 0) {
          setOutOfMinutes(true);
          setError('Your minutes are used up. Buy more to continue.');
          return;
        }
      } catch {
        setError('Could not check your recording balance. Try again.');
        return;
      }
    }
    if (
      mode !== 'upload_recording' &&
      !continueChoiceRef.current &&
      !continueMeetingIdRef.current
    ) {
      try {
        const latest = await getLatestSavedMeeting();
        if (latest && shouldPromptContinue({ lastUpdatedAt: latest.updated_at })) {
          setContinuePrompt({
            meeting: latest,
            highlightContinue: continueIsHighlighted({
              lastTitle: latest.title,
              currentTitle: meetingTitle,
              lastUpdatedAt: latest.updated_at,
            }),
          });
          return;
        }
      } catch {
        /* no saved meeting to continue */
      }
    }
    try {
      // Invalidate any leftover async work from a prior session.
      sessionGenRef.current += 1;
      const sessionGen = sessionGenRef.current;
      minutesOnlyRef.current = isMinutesOnlyMode(mode, uploadMinutesOnly);
      englishTranscribeRef.current = minutesOnlyRef.current;
      minutesScriptRef.current = [];

      const continuingId = continueMeetingIdRef.current;
      const continuing = Boolean(continuingId) && continueChoiceRef.current !== 'new';
      let priorSegments: TranslationSegment[] = [];
      if (continuing && continuingId) {
        try {
          const existing = await getSavedMeeting(continuingId);
          priorSegments = savedRowsToSegments(existing?.segments ?? []);
          savedMeetingIdRef.current = continuingId;
          recordingSecondsUsedRef.current = existing?.recording_seconds_used ?? 0;
          sessionsRef.current = openSession(existing?.sessions ?? [], 'continued');
          if (existing?.title) setMeetingTitle(existing.title);
        } catch {
          savedMeetingIdRef.current = continuingId;
          sessionsRef.current = openSession([], 'continued');
        }
      } else {
        setTranslationSegments([]);
        recordingSecondsUsedRef.current = 0;
        savedMeetingIdRef.current = null;
        sessionsRef.current = openSession([], 'normal');
        segmentIndexOffsetRef.current = 0;
      }

      recentContextRef.current = [];
      termLockRef.current = {};
      segmentQueueRef.current = [];
      jobIdRef.current = 0;
      pendingDisplayRef.current.clear();
      flushedIndexesRef.current.clear();
      clearInterpretMetrics();
      setFailedSegmentLocalId(null);
      uploadSegmentTotalRef.current = 0;
      uploadSessionGenRef.current = null;
      setUploadOutcome(null);
      setShowReconnect(false);

      creatingMeetingPromiseRef.current = null;
      sessionModeRef.current = mode;
      sessionStartedAtRef.current = new Date();

      if (continuing) {
        const sessionNum = Math.max(2, sessionsRef.current.length);
        const divider = makeDividerSegment(sessionDividerText(sessionNum), ++segmentIdRef.current);
        const withDivider = appendDivider(priorSegments, divider);
        setTranslationSegments(withDivider);
        segmentIndexOffsetRef.current = maxSegmentIndex(priorSegments);
        nextDisplayIndexRef.current = segmentIndexOffsetRef.current + 1;
        segmentIdRef.current = Math.max(segmentIdRef.current, ...withDivider.map((s) => s.id), 0);
        for (const s of priorSegments) {
          if (typeof s.segmentIndex === 'number') flushedIndexesRef.current.add(s.segmentIndex);
        }
      } else {
        nextDisplayIndexRef.current = 1;
      }
      continueChoiceRef.current = null;
      continueMeetingIdRef.current = continuing ? continuingId : null;

      const sessionId = `session-${Date.now()}`;
      sessionIdRef.current = sessionId;
      try {
        await clearAllSegments();
      } catch {
        /* ignore IDB wipe failures */
      }

      if (sessionGenRef.current !== sessionGen) return;

      if (mode === 'desktop' && listenModeRef.current === 'bot') {
        setBotFailedShare(false);
        setActive(true);
        sessionActiveRef.current = true;
        botActiveRef.current = true;
        setInterpretStatus('listening');
        setBotStatusLine(t('botSending'));
        setSessionStatusLine(t('botSending'));
        setBotAttendees([]);
        botAttendeesRef.current = [];
        setBotDismissedIds([]);
        botStartedAtRef.current = new Date().toISOString();
        try {
          const startedBot = await botStart({
            meetingUrl: meetingLink.trim(),
            subject: meetingTitle,
            meetingContext: buildMeetingContext({
              useGlossaryAndBriefing,
              glossary: activeProfile.glossary,
              permanentGlossary,
              directory: activeProfile.directory,
              selectedPeople: selectedPeopleFromProfile(activeProfile, peopleDirectory),
              briefing: activeProfile.briefing,
              businessBackground: businessText,
              glossaryToText: glossaryEntriesToText,
              directoryToText: directoryEntriesToText,
            }),
            glossary: activeProfile.glossary,
          });
          if (sessionGenRef.current !== sessionGen) return;
          setBotMeetingId(startedBot.botMeetingId);
          botMeetingIdRef.current = startedBot.botMeetingId;
          botAfterIdxRef.current = 0;
          stopCaptureRef.current = () => {
            sessionActiveRef.current = false;
            botActiveRef.current = false;
            setInterpretStatus('idle');
            setActive(false);
          };
        } catch (e) {
          startFailedRef.current = true;
          sessionActiveRef.current = false;
          botActiveRef.current = false;
          setActive(false);
          setInterpretStatus('idle');
          setError(e instanceof Error ? e.message : t('botNeedLink'));
        }
        return;
      }

      const runRecordingFilePipeline = async (file: File, abort: AbortController) => {
        isUploadSessionRef.current = true;
        uploadSessionGenRef.current = sessionGen;
        setCaptureStream(null);
        setActive(true);
        sessionActiveRef.current = true;
        setInterpretStatus('processing');
        setSessionStatusLine('Processing recording…');

        stopCaptureRef.current = () => {
          abort.abort();
          sessionActiveRef.current = false;
          uploadAbortRef.current = null;
          void drainSegmentQueue();
          setInterpretStatus('processing');
          setSessionStatusLine('Finishing processing…');
        };

        const { segmentCount } = await decodeAudioFileToSegments(
          file,
          (pcm, meta) => {
            if (abort.signal.aborted || sessionGenRef.current !== sessionGen) return;
            uploadSegmentTotalRef.current = meta.segmentIndex;
            if (minutesOnlyRef.current) {
              setSessionStatusLine(`Processing recording… part ${meta.segmentIndex}`);
            } else {
              const total = uploadSegmentTotalRef.current;
              setSessionStatusLine(
                total > 0
                  ? `Queued segment ${meta.segmentIndex} of ~${total}…`
                  : `Queued segment ${meta.segmentIndex}…`,
              );
            }
            enqueueSegment(pcm, meta.segmentIndex, meta.durationMs);
          },
          {
            signal: abort.signal,
            onDecodeProgress: ({ chunkIndex, chunkCount }) => {
              if (sessionGenRef.current !== sessionGen) return;
              setSessionStatusLine(`Processing recording… part ${chunkIndex} of ${chunkCount}`);
            },
            onDecoded: ({ durationMs, estimatedSegments }) => {
              if (sessionGenRef.current !== sessionGen) return;
              uploadSegmentTotalRef.current = estimatedSegments;
              if (durationMs >= LONG_UPLOAD_WARN_MS) {
                const hours = Math.round(durationMs / 3_600_000);
                pushErrorLog('warn', `Long recording (~${hours} h) — processing may take several minutes`);
                setSessionStatusLine(`Long recording (~${hours} h) · processing in parts…`);
              } else if (minutesOnlyRef.current) {
                setSessionStatusLine('Recording loaded · preparing meeting minutes…');
              } else {
                setSessionStatusLine(`Decoded · ~${estimatedSegments} segments · starting translation…`);
              }
            },
          },
        );

        if (abort.signal.aborted || sessionGenRef.current !== sessionGen) return;

        uploadSegmentTotalRef.current = segmentCount;
        sessionActiveRef.current = false;
        setInterpretStatus('processing');
        setSessionStatusLine(
          minutesOnlyRef.current
            ? 'Analyzing recording…'
            : `Decoded ${segmentCount} segments · translating…`,
        );

        if (segmentCount > 0 && segmentQueueRef.current.length === 0) {
          throw new Error('Audio decoded but segments were not queued. Please reload the page and try again.');
        }

        void drainSegmentQueue();
      };

      if (mode === 'upload_recording') {
        const file = uploadFile;
        if (!file) {
          const msg = 'Choose a meeting recording file before starting.';
          setError(msg);
          pushErrorLog('error', msg);
          return;
        }

        const abort = new AbortController();
        uploadAbortRef.current = abort;

        try {
          await runRecordingFilePipeline(file, abort);
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') return;
          if (sessionGenRef.current !== sessionGen) return;
          sessionActiveRef.current = false;
          finishUploadSession();
          setInterpretStatus('idle');
          setSessionStatusLine('');
          const msg = e instanceof Error ? e.message : 'Failed to process upload';
          setError(msg);
          pushErrorLog('error', `Upload: ${msg}`);
        }
        return;
      }

      if (mode === 'record_meeting') {
        const { stream, cleanup: cleanupCapture } = await getRecordMeetingCapture();
        setCaptureStream(stream);
        isUploadSessionRef.current = false;
        setActive(true);
        sessionActiveRef.current = true;
        setInterpretStatus('listening');
        setSessionStatusLine('Recording meeting (tab audio + your mic) — click Stop when done.');

        const wakeOk = await requestWakeLock();
        if (!wakeOk) {
          pushErrorLog('warn', 'Wake lock unavailable — keep the screen on during the meeting');
          setError('Could not keep the screen awake. Leave this tab visible during the meeting.');
        }

        const { stop: stopRecording } = await startMeetingRecording(stream);
        let stopping = false;

        const finishRecording = () => {
          if (stopping) return;
          stopping = true;
          stopCaptureRef.current = null;
          sessionActiveRef.current = false;
          setActive(true);
          setInterpretStatus('processing');
          setSessionStatusLine('Saving recording…');

          void (async () => {
            try {
              const file = await stopRecording();
              cleanupCapture();
              setCaptureStream(null);
              releaseWakeLock();

              const abort = new AbortController();
              uploadAbortRef.current = abort;
              await runRecordingFilePipeline(file, abort);
            } catch (e) {
              cleanupCapture();
              setCaptureStream(null);
              releaseWakeLock();
              if (sessionGenRef.current !== sessionGen) return;
              setActive(false);
              setInterpretStatus('idle');
              setSessionStatusLine('');
              const msg = e instanceof Error ? e.message : 'Failed to save recording';
              setError(msg);
              pushErrorLog('error', `Record meeting: ${msg}`);
            }
          })();
        };

        stopCaptureRef.current = finishRecording;

        stream.getTracks().forEach((t) => {
          t.addEventListener(
            'ended',
            () => {
              setError('Audio share ended. Processing what was recorded…');
              finishRecording();
            },
            { once: true },
          );
        });

        return;
      }

      const stream = await getCaptureStream(mode);
      captureStreamRef.current = stream;
      setCaptureStream(stream);
      isUploadSessionRef.current = false;
      setSelfMicNotice(null);
      setSelfMicActive(false);
      setSelfMicLevel(0);
      setSelfSpeaking(false);
      setSelfHeard(0);
      setSelfSent(0);
      setSelfDropped(0);
      setSelfDropReasons({});
      setEchoHeadsetTip(false);
      echoDropCountRef.current = 0;
      echoTipShownRef.current = false;
      selfPendingQueueRef.current = [];
      themEnglishHistoryRef.current = [];
      tabReferenceRef.current?.stop();
      tabReferenceRef.current = null;
      setMyVoiceOn(true);
      myVoiceOnRef.current = true;
      setActive(true);
      sessionActiveRef.current = true;
      setInterpretStatus('listening');
      setSessionStatusLine(
        mode === 'face_to_face'
          ? ''
          : `Recording first ~${Math.round(SEGMENT_MS / 60000)}-minute segment…`,
      );
      setRoomMicLevel(0);
      setRoomLowWarning(false);
      roomLowWatchRef.current.reset();

      const wakeOk = await requestWakeLock();
      if (!wakeOk) {
        pushErrorLog('warn', 'Wake lock unavailable — keep the screen on during the meeting');
        setError('Could not keep the screen awake. Leave this tab visible so capture does not stall.');
      }

      const onLiveSegment = (pcm: ArrayBuffer, meta: { segmentIndex: number; durationMs: number }) => {
        if (!sessionActiveRef.current) return;
        enqueueSegment(pcm, meta.segmentIndex, meta.durationMs);
      };
      const onLiveStall = (reason: 'track_ended' | 'audio_context_suspended') => {
        void (async () => {
          if (reason === 'audio_context_suspended') {
            const live = stream.getAudioTracks().some((tr) => tr.readyState === 'live');
            if (live && restartLiveCaptureRef.current) {
              try {
                pauseCaptureOnlyRef.current?.();
                await restartLiveCaptureRef.current(stream);
                return;
              } catch {
                /* fall through to the Reconnect button */
              }
            }
          }
          pauseCaptureOnlyRef.current?.();
          setShowReconnect(true);
          setInterpretStatus('idle');
          setSessionStatusLine('Capture paused');
          pushErrorLog('warn', reason === 'track_ended' ? 'Tab share ended — waiting for Reconnect' : 'Audio engine paused — waiting for Reconnect');
        })();
      };

      const stop =
        mode === 'face_to_face'
          ? await captureRoomUtterances(stream, onLiveSegment, {
              onStall: onLiveStall,
              onLevel: ({ micRms }) => {
                const now = Date.now();
                if (now - lastLevelUiAtRef.current < 80) return;
                lastLevelUiAtRef.current = now;
                setRoomMicLevel(micRms);
                setRoomLowWarning(roomLowWatchRef.current.observe(micRms, now));
              },
            })
          : await captureAudioSegments(stream, onLiveSegment, { onStall: onLiveStall });

      let stopSelf: (() => void) | null = null;
      if (mode === 'desktop' && includeMyVoice) {
        try {
          try {
            tabReferenceRef.current = await startTabReferenceCapture(stream);
          } catch {
            tabReferenceRef.current = null;
          }
          const micStream = await getSelfMicStream();
          selfMicStreamRef.current = micStream;
          setSelfMicActive(true);
          setMyVoiceOn(true);
          myVoiceOnRef.current = true;

          const selfContext = buildMeetingContext({
            useGlossaryAndBriefing,
            glossary: activeProfile.glossary,
            permanentGlossary,
            directory: activeProfile.directory,
            selectedPeople: selectedPeopleFromProfile(activeProfile, peopleDirectory),
            briefing: activeProfile.briefing,
            businessBackground: businessText,
            glossaryToText: glossaryEntriesToText,
            directoryToText: directoryEntriesToText,
          });
          const owningGen = sessionGenRef.current;

          stopSelf = await captureSpeechUtterances(
            micStream,
            (pcm, meta) => {
              if (!sessionActiveRef.current) return;
              setSelfHeard((n) => n + 1);
              const debug = (window as Window & { __mmaSelfVoice?: Record<string, unknown> }).__mmaSelfVoice ?? {};
              debug.lastHeardAt = meta.capturedAt;
              debug.heard = Number(debug.heard ?? 0) + 1;
              (window as Window & { __mmaSelfVoice?: Record<string, unknown> }).__mmaSelfVoice = debug;
              if (!myVoiceOnRef.current) {
                bumpDrop('paused');
                return;
              }
              const tabSlice = tabReferenceRef.current?.sliceLastMs(meta.durationMs, 400) ?? new Int16Array(0);
              if (tabSlice.length > 0 && isSpeakerBleedPcm(pcm, tabSlice)) {
                bumpDrop('speaker_bleed');
                echoDropCountRef.current += 1;
                if (echoDropCountRef.current >= 3 && !echoTipShownRef.current) {
                  echoTipShownRef.current = true;
                  setEchoHeadsetTip(true);
                }
                return;
              }
              if (meta.droppedAsEcho) {
                bumpDrop('echo');
                echoDropCountRef.current += 1;
                if (echoDropCountRef.current >= 3 && !echoTipShownRef.current) {
                  echoTipShownRef.current = true;
                  setEchoHeadsetTip(true);
                }
                return;
              }
              setSelfSent((n) => n + 1);
              debug.sent = Number(debug.sent ?? 0) + 1;
              selfPendingQueueRef.current.push({
                pcm,
                capturedAt: meta.capturedAt,
                owningGen,
                context: selfContext,
                translateToBurmese: alsoShowMyWordsInBurmese,
              });
              void drainSelfQueue();
            },
            {
              themStream: stream,
              onLevel: ({ micRms, speaking }) => {
                const now = Date.now();
                if (now - lastLevelUiAtRef.current < 80) return;
                lastLevelUiAtRef.current = now;
                setSelfMicLevel(micRms);
                setSelfSpeaking(speaking);
              },
              onShortDrop: () => {
                bumpDrop('too_short');
              },
              onStall: () => {
                pushErrorLog('warn', 'Microphone capture for your voice stopped.');
                if (!sessionActiveRef.current || !includeMyVoice) return;
                void (async () => {
                  try {
                    stopSelf?.();
                    if (selfMicStreamRef.current) {
                      selfMicStreamRef.current.getTracks().forEach((tr) => tr.stop());
                    }
                    const micStream = await getSelfMicStream();
                    selfMicStreamRef.current = micStream;
                    setSelfMicActive(true);
                    stopSelf = await captureSpeechUtterances(
                      micStream,
                      (pcm, meta) => {
                        if (!sessionActiveRef.current) return;
                        setSelfHeard((n) => n + 1);
                        if (!myVoiceOnRef.current) {
                          bumpDrop('paused');
                          return;
                        }
                        const tabSlice = tabReferenceRef.current?.sliceLastMs(meta.durationMs, 400) ?? new Int16Array(0);
                        if (tabSlice.length > 0 && isSpeakerBleedPcm(pcm, tabSlice)) {
                          bumpDrop('speaker_bleed');
                          return;
                        }
                        if (meta.droppedAsEcho) {
                          bumpDrop('echo');
                          return;
                        }
                        setSelfSent((n) => n + 1);
                        selfPendingQueueRef.current.push({
                          pcm,
                          capturedAt: meta.capturedAt,
                          owningGen: sessionGenRef.current,
                          context: selfContext,
                          translateToBurmese: alsoShowMyWordsInBurmese,
                        });
                        void drainSelfQueue();
                      },
                      { themStream: stream },
                    );
                  } catch {
                    setSelfMicNotice(t('selfMicDenied'));
                  }
                })();
              },
            },
          );
        } catch {
          setSelfMicNotice(t('selfMicDenied'));
        }
      }

      const haltCaptureHardware = (stopTracks: boolean) => {
        stop();
        stopSelf?.();
        tabReferenceRef.current?.stop();
        tabReferenceRef.current = null;
        if (selfMicStreamRef.current) {
          selfMicStreamRef.current.getTracks().forEach((tr) => tr.stop());
          selfMicStreamRef.current = null;
        }
        setSelfMicActive(false);
        setSelfSpeaking(false);
        setSelfMicLevel(0);
        if (stopTracks) {
          stream.getTracks().forEach((tr) => tr.stop());
          captureStreamRef.current = null;
          setCaptureStream(null);
        }
      };

      pauseCaptureOnlyRef.current = () => {
        haltCaptureHardware(false);
        sessionActiveRef.current = true;
        setActive(true);
      };

      restartLiveCaptureRef.current = async (nextStream: MediaStream) => {
        captureStreamRef.current = nextStream;
        setCaptureStream(nextStream);
        setShowReconnect(false);
        sessionActiveRef.current = true;
        setActive(true);
        setInterpretStatus('listening');
        segmentIndexOffsetRef.current = Math.max(
          segmentIndexOffsetRef.current,
          maxSegmentIndex(translationSegmentsRef.current),
        );
        const onRestartSegment = (pcm: ArrayBuffer, meta: { segmentIndex: number; durationMs: number }) => {
          if (!sessionActiveRef.current) return;
          enqueueSegment(pcm, meta.segmentIndex, meta.durationMs);
        };
        const onRestartStall = (reason: 'track_ended' | 'audio_context_suspended') => {
          pauseCaptureOnlyRef.current?.();
          setShowReconnect(true);
          setInterpretStatus('idle');
          setSessionStatusLine('Capture paused');
          pushErrorLog('warn', `Capture paused (${reason})`);
        };
        const stopNext =
          sessionModeRef.current === 'face_to_face'
            ? await captureRoomUtterances(nextStream, onRestartSegment, {
                onStall: onRestartStall,
                onLevel: ({ micRms }) => {
                  const now = Date.now();
                  if (now - lastLevelUiAtRef.current < 80) return;
                  lastLevelUiAtRef.current = now;
                  setRoomMicLevel(micRms);
                  setRoomLowWarning(roomLowWatchRef.current.observe(micRms, now));
                },
              })
            : await captureAudioSegments(nextStream, onRestartSegment, { onStall: onRestartStall });
        stopCaptureRef.current = () => {
          stopNext();
          haltCaptureHardware(true);
          sessionActiveRef.current = false;
          void drainSegmentQueue();
          setInterpretStatus('idle');
          releaseWakeLock();
          setActive(false);
          setShowReconnect(false);
          setSessionStatusLine('Finishing any segments still translating…');
        };
        pauseCaptureOnlyRef.current = () => {
          stopNext();
          haltCaptureHardware(false);
          sessionActiveRef.current = true;
          setActive(true);
        };
      };

      stopCaptureRef.current = () => {
        // Flush final partial segment while session is still marked active
        haltCaptureHardware(true);
        sessionActiveRef.current = false;
        void drainSegmentQueue();
        if (currentTtsRef.current) {
          currentTtsRef.current.pause();
          currentTtsRef.current = null;
          setIsPlayingTts(false);
        }
        setInterpretStatus('idle');
        releaseWakeLock();
        setActive(false);
        setShowReconnect(false);
        setRoomMicLevel(0);
        setRoomLowWarning(false);
        roomLowWatchRef.current.reset();
        setSessionStatusLine('Finishing any segments still translating…');
      };
    } catch (e) {
      sessionActiveRef.current = false;
      isUploadSessionRef.current = false;
      setInterpretStatus('idle');
      setActive(false);
      const rawMsg = e instanceof Error ? e.message : 'Failed to start capture';
      setError(formatUserError(e, 'general', lang));
      pushErrorLog('error', `Start capture: ${rawMsg}`);
    }
  }, [mode, uploadFile, uploadDurationSeconds, effectiveBalanceSeconds, uploadMinutesOnly, activeProfile, meetingTitle, meetingSetupComplete, openMeetingWizard, pushErrorLog, enqueueSegment, drainSegmentQueue, drainSelfQueue, finishUploadSession, stopSpeech, includeMyVoice, alsoShowMyWordsInBurmese, useGlossaryAndBriefing, lang, businessText, bumpDrop, t, listenMode, meetingLink, peopleDirectory, permanentGlossary]);

  const reconnectCapture = useCallback(async () => {
    setError(null);
    try {
      pauseCaptureOnlyRef.current?.();
      captureStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      const stream = await getCaptureStream(sessionModeRef.current);
      const divider = makeDividerSegment(reconnectDividerText(), ++segmentIdRef.current);
      setTranslationSegments((prev) => appendDivider(prev, divider));
      sessionsRef.current = openSession(sessionsRef.current, 'reconnected');
      void persistSavedMeeting({ sessions: sessionsRef.current });
      if (restartLiveCaptureRef.current) {
        await restartLiveCaptureRef.current(stream);
      }
      if (sessionModeRef.current === 'desktop' && includeMyVoice) {
        try {
          try {
            tabReferenceRef.current = await startTabReferenceCapture(stream);
          } catch {
            tabReferenceRef.current = null;
          }
          const micStream = await getSelfMicStream();
          selfMicStreamRef.current = micStream;
          setSelfMicActive(true);
          const selfContext = buildMeetingContext({
            useGlossaryAndBriefing,
            glossary: activeProfile.glossary,
            permanentGlossary,
            directory: activeProfile.directory,
            selectedPeople: selectedPeopleFromProfile(activeProfile, peopleDirectory),
            briefing: activeProfile.briefing,
            businessBackground: businessText,
            glossaryToText: glossaryEntriesToText,
            directoryToText: directoryEntriesToText,
          });
          await captureSpeechUtterances(
            micStream,
            (pcm, meta) => {
              if (!sessionActiveRef.current) return;
              setSelfHeard((n) => n + 1);
              if (!myVoiceOnRef.current) {
                bumpDrop('paused');
                return;
              }
              const tabSlice = tabReferenceRef.current?.sliceLastMs(meta.durationMs, 400) ?? new Int16Array(0);
              if (tabSlice.length > 0 && isSpeakerBleedPcm(pcm, tabSlice)) {
                bumpDrop('speaker_bleed');
                return;
              }
              if (meta.droppedAsEcho) {
                bumpDrop('echo');
                return;
              }
              setSelfSent((n) => n + 1);
              selfPendingQueueRef.current.push({
                pcm,
                capturedAt: meta.capturedAt,
                owningGen: sessionGenRef.current,
                context: selfContext,
                translateToBurmese: alsoShowMyWordsInBurmese,
              });
              void drainSelfQueue();
            },
            { themStream: stream },
          );
        } catch {
          setSelfMicNotice(t('selfMicDenied'));
        }
      }
      setShowReconnect(false);
      setInterpretStatus('listening');
      setSessionStatusLine(
        sessionModeRef.current === 'face_to_face'
          ? ''
          : `Recording next ~${Math.round(SEGMENT_MS / 60000)}-minute segment…`,
      );
    } catch (e) {
      setShowReconnect(true);
      setError(formatUserError(e, 'general', lang));
    }
  }, [includeMyVoice, persistSavedMeeting, lang, t, activeProfile, peopleDirectory, permanentGlossary, businessText, useGlossaryAndBriefing, alsoShowMyWordsInBurmese, drainSelfQueue, bumpDrop]);

  const beginContinueMeeting = useCallback((meeting: SavedMeetingRow) => {
    setShowSavedMeetings(false);
    // Keep the details only when continuing the meeting that has just ended; never mix in another one's.
    if (savedMeetingIdRef.current !== meeting.id) clearForNewMeeting();
    freshMeetingNeededRef.current = false;
    continueMeetingIdRef.current = meeting.id;
    continueChoiceRef.current = 'continue';
    setMeetingTitle(meeting.title);
    meetingTitleRef.current = meeting.title;
    const snapPeople = meeting.people_snapshot?.people ?? [];
    if (snapPeople.length > 0) {
      const selected = snapPeople.map((p) => {
        const found = peopleDirectory.find((d) => d.id === p.id);
        return found ?? makePerson({ id: p.id, name: p.name, position: p.position, department: p.department });
      });
      setProfiles((prev) =>
        prev.map((pr) => (pr.id === activeProfileId ? applySelectedPeopleToProfile(pr, selected) : pr)),
      );
    }
    setMeetingSetupComplete(false);
    openMeetingWizard({ step: 1 });
  }, [peopleDirectory, activeProfileId, openMeetingWizard, clearForNewMeeting]);

  const botLineToSegment = useCallback(
    (line: BotStatusPayload['segments'][number], people: BotAttendee[]): TranslationSegment => {
      const label = speakerLabelFor(line.speaker, people);
      return {
        id: ++segmentIdRef.current,
        segmentIndex: line.idx,
        text: line.english,
        burmeseText: line.burmese || undefined,
        shownAt: Date.now(),
        speaker: line.speaker,
        speakerName: label.name || line.speaker,
        speakerPosition: label.position || undefined,
      };
    },
    [],
  );

  const stopInterpretation = useCallback(() => {
    const botId = botMeetingIdRef.current;
    const stoppedMeetingId = savedMeetingIdRef.current;
    const stoppedPeople = botAttendeesRef.current;
    const stoppedAfter = botAfterIdxRef.current;
    stopCaptureRef.current?.();
    stopCaptureRef.current = null;
    sessionsRef.current = closeOpenSession(sessionsRef.current);
    void (async () => {
      await persistSavedMeeting({
        segments: translationSegmentsRef.current,
        sessions: sessionsRef.current,
      });
      if (botId) {
        try {
          await botStop(botId, savedMeetingIdRef.current);
        } catch {
          /* meeting can still be saved locally */
        }
        if (savedMeetingIdRef.current) {
          try {
            await botSaveMeetingId(botId, savedMeetingIdRef.current);
          } catch {
            /* ignore */
          }
        }
        // The last sentences are still being translated when Stop is pressed: collect them too.
        for (let i = 0; i < 8; i += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 4000));
          // A new meeting has its own lines; never mix them.
          if (!stoppedMeetingId || savedMeetingIdRef.current !== stoppedMeetingId || botActiveRef.current) return;
          try {
            const data = await botStatus(botId, askLinesAfter(stoppedAfter));
            if (savedMeetingIdRef.current !== stoppedMeetingId || botActiveRef.current) return;
            const before = translationSegmentsRef.current;
            // "Clear script" was pressed: leave it empty.
            if (before.length === 0) return;
            const next = mergeBotLines(before, data.segments, botSeenRef.current, (line) => botLineToSegment(line, stoppedPeople));
            if (next !== before) {
              translationSegmentsRef.current = next;
              setTranslationSegments(next);
              await persistSavedMeeting({ segments: next });
            }
            if (data.status === 'ended' || data.status === 'failed') return;
          } catch {
            /* try again */
          }
        }
      }
    })();
    botActiveRef.current = false;
    setBotMeetingId(null);
    botMeetingIdRef.current = null;
    setBotAttendees([]);
    botAttendeesRef.current = [];
    setBotDismissedIds([]);
    continueMeetingIdRef.current = null;
    setShowReconnect(false);
    setMeetingSetupComplete(false);
  }, [persistSavedMeeting, botLineToSegment]);

  useEffect(() => {
    if (!botMeetingId || !botActiveRef.current) return;
    let cancelled = false;
    let inFlight = false;
    const poll = async () => {
      if (cancelled || inFlight || !botMeetingIdRef.current) return;
      inFlight = true;
      try {
        const afterIdx = botAfterIdxRef.current;
        const data = await botStatus(botMeetingIdRef.current, askLinesAfter(afterIdx));
        if (cancelled) return;
        const detail = data.statusDetail || '';
        setBotStatusLine(detail);
        setSessionStatusLine(detail);
        const nextAttendees = rematchAttendees(
          (data.attendees ?? []).map((a) => ({
            participantId: a.participantId,
            name: a.name,
            isHost: a.isHost,
            joinedAt: a.joinedAt,
            leftAt: a.leftAt,
            matchedPersonId: a.matchedPersonId,
            position: a.position,
            displayName: a.displayName,
          })),
          peopleDirectory,
        );
        if (nextAttendees.length > 0) {
          setBotAttendees(nextAttendees);
          botAttendeesRef.current = nextAttendees;
          const snap = snapshotFromAttendees(nextAttendees, peopleDirectory);
          peopleSnapshotRef.current = {
            ids: snap.map((p) => p.id),
            people: snap,
            attendanceBlock: buildAttendanceBlock(nextAttendees, botStartedAtRef.current),
          };
        }
        let linesChanged = false;
        if (data.segments.length > 0) {
          const people = nextAttendees.length ? nextAttendees : botAttendeesRef.current;
          if (afterIdx === 0) botSeenRef.current = new Set();
          const before = translationSegmentsRef.current;
          const next = mergeBotLines(
            afterIdx === 0 ? before.filter((s) => !s.speakerName) : before,
            data.segments,
            botSeenRef.current,
            (line) => botLineToSegment(line, people),
          );
          linesChanged = next !== before;
          translationSegmentsRef.current = next;
          setTranslationSegments(next);
          const maxIdx = data.segments.reduce((n, s) => Math.max(n, s.idx), afterIdx);
          botAfterIdxRef.current = Math.max(botAfterIdxRef.current, maxIdx);
          if (linesChanged) void persistSavedMeeting({ segments: translationSegmentsRef.current });
        } else if (afterIdx === 0) {
          botAfterIdxRef.current = 0;
        }
        if (data.status === 'ended' || data.status === 'failed') {
          botActiveRef.current = false;
          sessionActiveRef.current = false;
          setActive(false);
          setInterpretStatus('idle');
          setError(detail || t('botMeetingEnded'));
          if (/hours ran out/i.test(detail)) {
            setOutOfMinutes(true);
            setServerBalanceOverride(0);
          }
          setBotFailedShare(botFailureNeedsShare(detail));
          void persistSavedMeeting({
            segments: translationSegmentsRef.current,
            sessions: sessionsRef.current,
          });
          if (savedMeetingIdRef.current && botMeetingIdRef.current) {
            void botSaveMeetingId(botMeetingIdRef.current, savedMeetingIdRef.current);
          }
        }
      } catch {
        /* keep polling; the bot keeps working if the phone drops */
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const id = window.setInterval(() => {
      void poll();
    }, 2000);
    botPollRef.current = id;
    return () => {
      cancelled = true;
      window.clearInterval(id);
      botPollRef.current = null;
    };
  }, [botMeetingId, persistSavedMeeting, t, peopleDirectory, botLineToSegment]);

  const handleResponseResult = useCallback((result: { burmeseText: string }) => {
    const text = result.burmeseText?.trim();
    const toShow = text || 'No speech detected. Try speaking again.';
    setTranslationSegments((prev) => [
      ...prev,
      { id: ++segmentIdRef.current, text: toShow, shownAt: Date.now() },
    ]);
  }, []);

  const downloadMetricsLog = useCallback(() => {
    const samples = getInterpretMetrics();
    const lines: string[] = [
      'Translate app – segment metrics',
      `Generated: ${new Date().toISOString()}`,
      `Sample count: ${samples.length}`,
      '',
      '--- Samples ---',
      ...samples.map((s) => JSON.stringify(s)),
    ];
    if (samples.length === 0) {
      lines.push('(No metrics recorded in this session.)');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `translate-metrics-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const downloadErrorLog = useCallback(() => {
    const apiBase = getApiBase();
    const lines: string[] = [
      'Translate app – error log',
      `Generated: ${new Date().toISOString()}`,
      `Backend: ${apiBase}`,
      `Backend status: ${backendStatus}${backendError ? ` – ${backendError}` : ''}`,
      '',
      '--- Entries ---',
      ...errorLogRef.current.map((e) => `[${e.timestamp}] ${e.type.toUpperCase()}: ${e.message}`),
    ];
    if (errorLogRef.current.length === 0) {
      lines.push('(No errors recorded since last download.)');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `translate-error-log-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    errorLogRef.current = [];
  }, [backendStatus, backendError]);

  const queuedCount = segmentQueueRef.current.filter((j) => j.status === 'queued' || j.status === 'processing').length;
  const showFullUploadScript =
    mode === 'upload_recording' && !minutesOnlySession && (active || uploadOutcome != null || testingMode);

  const visibleSegments = showFullUploadScript || (testingMode && !minutesOnlySession) || (active && !minutesOnlySession)
    ? translationSegments
    : translationSegments.slice(-6);

  return (
    <div className={`app${active ? ' app--session' : ''}`}>
      {profile && (
        <div className="app__balance-strip" role="status">
          {profile.is_owner ? (
            <span className="app__balance-strip-text">{t('ownerBadge')}</span>
          ) : (
            <>
              <button
                type="button"
                className="app__balance-strip-text app__balance-strip-btn"
                onClick={() => setShowPurchases(true)}
                title={t('balanceChipTitle')}
              >
                {effectiveBalanceSeconds == null
                  ? t('timeLoading')
                  : isTrialActive && effectiveBalanceSeconds > 0
                    ? t('trialLeft', { min: Math.max(0, Math.floor(effectiveBalanceSeconds / 60)) })
                    : t('timeLeft', { min: Math.max(0, Math.floor(effectiveBalanceSeconds / 60)) })}
              </button>
              <button type="button" className="app__balance-strip-buy" onClick={() => setShowBooking(true)}>
                {t('bookTime')}
              </button>
              {effectiveBalanceSeconds === 0 && companyTrialStatus?.status === 'pending' && (
                <span className="app__balance-strip-status">
                  {t('companyTrialStatusPending')}
                </span>
              )}
              {effectiveBalanceSeconds === 0 &&
                companyTrialStatus?.status !== 'pending' &&
                companyTrialStatus?.status !== 'approved' && (
                  <button
                    type="button"
                    className="app__balance-strip-btn"
                    style={{ textDecoration: 'underline', fontSize: '0.82rem' }}
                    onClick={() => setShowCompanyTrial(true)}
                  >
                    {t('companyTrialStripBtn')}
                  </button>
                )}
              {myanmarBanner?.state === 'checking' && (
                <span className="app__balance-strip-status">
                  {t('mmStatusChecking', { ago: formatRelativeAgo(myanmarBanner.sentAt, lang) })}
                </span>
              )}
              {myanmarBanner?.state === 'rejected' && (
                <span className="app__balance-strip-status app__balance-strip-status--rejected">
                  {t('mmStatusRejected')}
                </span>
              )}
            </>
          )}
        </div>
      )}
      {profile && <div className="app__balance-strip-spacer" aria-hidden="true" />}
      {updateAvailable ? (
        <div className="app__update-banner" role="status">
          <span>A new version of the app is ready.</span>
          <button
            type="button"
            className="app__update-reload"
            data-testid="update-now"
            onClick={() => {
              const apply = (window as unknown as { __applyAppUpdate?: () => void }).__applyAppUpdate;
              if (apply) apply(); else window.location.reload();
            }}
          >
            Update now
          </button>
        </div>
      ) : null}
      {networkBanner && (
        <div
          className={`app__network-banner${networkBanner === 'catching-up' ? ' app__network-banner--online' : ''}`}
          role="status"
          data-testid="network-banner"
        >
          {networkBanner === 'offline'
            ? t('offlineBanner', { min: offlineWaitingMin })
            : t('onlineCatchingUp')}
        </div>
      )}

      <header className="app__header">
        <div className="app__header-top">
          <div className="app__title-row">
            <h1 className="app__title">{t('appTitle')}</h1>
            <p
              className="app__version"
              title={appBuildTime ? `Built ${appBuildTime}` : undefined}
            >
              {appVersionLabel}
            </p>
            <p className="app__backend-status" aria-live="polite">
              {backendStatus === 'ok' && (
                <span className="app__backend-ok">{t('backendConnected')}</span>
              )}
              {backendStatus === 'unreachable' && (
                <span className="app__backend-unreachable" title={backendError ?? undefined}>
                  {t('backendUnreachable')}
                </span>
              )}
              {backendStatus === 'unknown' && (
                <span className="app__backend-unknown">{t('backendChecking')}</span>
              )}
            </p>
          </div>
          {profile && (
            <AppMenu
              userEmail={user?.email}
              isOwner={Boolean(profile.is_owner)}
              balanceLabel={
                isTrialActive && effectiveBalanceSeconds != null && effectiveBalanceSeconds > 0
                  ? t('trialLeft', { min: Math.max(0, Math.floor(effectiveBalanceSeconds / 60)) })
                  : effectiveBalanceSeconds != null
                    ? t('timeLeft', { min: Math.max(0, Math.floor(effectiveBalanceSeconds / 60)) })
                    : t('timeLoading')
              }
              balanceTitle={t('balanceChipTitle')}
              feedbackHref={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${BRAND_NAME} feedback`)}&body=${encodeURIComponent(`\n\n---\nApp: ${appVersionLabel}\nBrowser: ${typeof navigator !== 'undefined' ? navigator.userAgent : ''}`)}`}
              sessionActive={active}
              onBookTime={() => setShowBooking(true)}
              onPurchases={() => setShowPurchases(true)}
              onSavedMeetings={() => setShowSavedMeetings(true)}
              onPrepareMeeting={() => {
                if (mode === 'translate_document') setMode('desktop');
                openMeetingWizard({ businessOnly: true });
              }}
              onPeople={() => setShowPeopleManager(true)}
              onHelp={() => setShowFirstRunGuide(true)}
              onDeviceCheck={() => setShowDeviceCheck(true)}
              onChangePassword={() => setShowChangePassword(true)}
              onInviteAddresses={() => setShowInviteAddresses(true)}
              onInviteHelp={() => setShowInviteHelp(true)}
              onOwnerDashboard={() => setShowOwnerDashboard(true)}
              onSignOut={() => void signOut()}
            />
          )}
        </div>
        {profile?.is_owner && (
          <div id="owner-confirm-panel">
            <OwnerConfirmPanel onConfirmed={() => void refreshBalance()} />
          </div>
        )}
        {(inviteLinkBanner || inviteLinkError) && (
          <div
            role="status"
            data-testid="invite-link-result"
            className={inviteLinkError ? 'cal-import__error' : 'cal-import__banner'}
            style={{
              marginTop: '0.65rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
            }}
          >
            <span>{inviteLinkError || inviteLinkBanner}</span>
            <button
              type="button"
              className="app__glossary-btn app__glossary-btn--cancel"
              onClick={() => {
                setInviteLinkBanner(null);
                setInviteLinkError(null);
              }}
            >
              ×
            </button>
          </div>
        )}
        {!profile?.is_owner &&
          effectiveBalanceSeconds === 0 &&
          companyTrialStatus?.status !== 'approved' && (
            <div
              role="status"
              data-testid="company-trial-banner"
              style={{
                marginTop: '0.65rem',
                padding: '0.75rem 1rem',
                borderRadius: '10px',
                background: 'rgba(56, 189, 248, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
                fontSize: '0.92rem',
              }}
            >
              <span>
                <strong>{t('companyTrialTitle')}</strong> — {t('companyTrialWhy')}
                {companyTrialStatus?.status === 'pending' ? ` (${t('companyTrialStatusPending')})` : ''}
              </span>
              {companyTrialStatus?.status !== 'pending' && (
                <button
                  type="button"
                  className="app__btn app__account-btn"
                  onClick={() => setShowCompanyTrial(true)}
                >
                  {t('companyTrialBannerBtn')}
                </button>
              )}
            </div>
          )}
        {isTrialActive && !trialWelcomeDismissed && (
          <div
            role="status"
            style={{
              marginTop: '0.65rem',
              padding: '0.75rem 1rem',
              borderRadius: '10px',
              background: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(52, 211, 153, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              flexWrap: 'wrap',
              fontSize: '0.92rem',
            }}
          >
            <span>
              <strong>{t('trialWelcomeStrong')}</strong> {t('trialWelcomeText')}
            </span>
            <button
              type="button"
              className="app__btn app__btn--secondary app__account-btn"
              onClick={dismissTrialWelcome}
            >
              {t('gotIt')}
            </button>
          </div>
        )}
        {(mode === 'desktop' || mode === 'record_meeting') && listenMode !== 'bot' && (
          <PermissionChecker
            permissionState={permissionState}
            onDismiss={() => {}}
            onSwitchToMobileMic={() => setMode('face_to_face')}
          />
        )}
      </header>

      <main className="app__main">
        <aside className="app__sidebar">
          <div className="app__sidebar-scroll">
            <PlatformSelector
              mode={mode}
              onModeChange={(next) => {
                // Room mode has no details step, so drop a finished meeting's details here.
                if (next === 'face_to_face' && freshMeetingNeededRef.current) clearForNewMeeting();
                setMode(next);
              }}
              uploadFile={uploadFile}
              onUploadFileChange={(file) => {
                if (file && freshMeetingNeededRef.current) clearForNewMeeting();
                setUploadFile(file);
                if (file) setError(null);
              }}
              uploadFileInputKey={uploadFileInputKey}
              disabled={active}
              uploadMinutesOnly={uploadMinutesOnly}
              onUploadMinutesOnlyChange={setUploadMinutesOnly}
            />

            {!active && modeShowsMeetingDetails(mode) && (
              <ScenarioProfilePanel
                userId={user?.id}
                userEmail={user?.email}
                profiles={profiles}
                activeProfileId={activeProfileId}
                disabled={active}
                useGlossaryAndBriefing={useGlossaryAndBriefing}
                onUseGlossaryAndBriefingChange={setUseGlossaryAndBriefing}
                onProfilesChange={setProfiles}
                onActiveProfileIdChange={setActiveProfileId}
                meetingTitle={meetingTitle}
                onMeetingTitleChange={setMeetingTitle}
                modalOpen={prepModalOpen}
                onModalOpenChange={setPrepModalOpen}
                setupComplete={mode !== 'desktop' || meetingSetupComplete}
                glossaryCount={permanentGlossary.length + (activeProfile.glossary?.length ?? 0)}
                onEditMeetingDetails={() => openMeetingWizard({ step: 1 })}
                onNewMeeting={
                  hasMeetingDetails(activeProfile, meetingTitle, meetingLink)
                    ? () => {
                        clearForNewMeeting();
                        openMeetingWizard({ step: 1 });
                      }
                    : undefined
                }
              />
            )}

            {mode === 'desktop' && !active && (
              <>
                <ListenChoice
                  allowShare={false}
                  mode={listenMode}
                  link={meetingLink}
                  disabled={active}
                  onModeChange={(next) => {
                    setListenMode(next);
                    writeUserPref(user?.id, LISTEN_MODE_PREF, next);
                  }}
                  onLinkChange={(value) => {
                    setMeetingLink(value);
                            if (isAllowedMeetingUrl(value)) {
                      setListenMode('bot');
                      writeUserPref(user?.id, LISTEN_MODE_PREF, 'bot');
                    }
                  }}
                />
                {listenMode === 'share' && (
                <>
                <p className="app__desktop-hint" role="status">
                  {t('onlineMeetingHint')}
                </p>
                <div className="app__self-voice-box">
                  <label className="app__tts-toggle app__tts-toggle--interpret">
                    <input
                      type="checkbox"
                      checked={includeMyVoice}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setIncludeMyVoice(v);
                        writeUserPref(user?.id, 'mma-include-my-voice', v ? '1' : '0');
                      }}
                    />
                    <span>{t('includeMyVoiceLabel')}</span>
                  </label>
                  {includeMyVoice && (
                    <div className="app__self-voice-opts">
                      <label className="app__tts-toggle app__self-voice-sub">
                        <input
                          type="checkbox"
                          checked={alsoShowMyWordsInBurmese}
                          onChange={(e) => {
                            const v = e.target.checked;
                            setAlsoShowMyWordsInBurmese(v);
                            writeUserPref(user?.id, 'mma-my-voice-burmese', v ? '1' : '0');
                          }}
                        />
                        <span>{t('alsoShowMyWordsInBurmese')}</span>
                      </label>
                    </div>
                  )}
                </div>
                </>
                )}
              </>
            )}

            {mode === 'record_meeting' && !active && (
              <p className="app__desktop-hint" role="status">
                {t('minutesModeHint')}
              </p>
            )}

            {mode === 'face_to_face' && !active && (
              <p className="app__desktop-hint" role="status" data-testid="room-place-tip">
                {t('roomModeTip')}
              </p>
            )}

            {mode !== 'translate_document' && (
            <div className="app__controls">
              {!active ? (
                <>
                  {mode === 'upload_recording' && uploadFile && (
                    <CostBeforeStart
                      kind="recording"
                      durationSeconds={uploadDurationSeconds}
                      remainingSeconds={effectiveBalanceSeconds}
                      isOwner={Boolean(profile?.is_owner)}
                      counting={uploadDurationCounting}
                      onBuyHours={() => setShowBooking(true)}
                    />
                  )}
                  <motion.button
                    type="button"
                    className="app__btn app__btn--start"
                    data-prep-target="start-button"
                    onClick={startInterpretation}
                    disabled={
                      (mode === 'upload_recording' && !uploadFile) ||
                      (mode === 'upload_recording' &&
                        Boolean(uploadFile) &&
                        (uploadDurationCounting ||
                          (costMinutesFor({ kind: 'recording', durationSeconds: uploadDurationSeconds }) > 0 &&
                            !hasEnoughPlanSeconds(
                              costMinutesFor({ kind: 'recording', durationSeconds: uploadDurationSeconds }),
                              effectiveBalanceSeconds,
                              Boolean(profile?.is_owner),
                            )))) ||
                      (mode === 'desktop' && !meetingSetupComplete) ||
                      (mode === 'desktop' && listenMode === 'bot' && !isAllowedMeetingUrl(meetingLink))
                    }
                    whileTap={{ scale: 0.98 }}
                    title={
                      mode === 'upload_recording' && !uploadFile
                        ? 'Choose a recording file first'
                        : mode === 'desktop' && !meetingSetupComplete
                          ? t('meetingSetupNeeded')
                          : undefined
                    }
                  >
                    {mode === 'upload_recording'
                      ? uploadMinutesOnly
                        ? 'Generate minutes'
                        : 'Start processing'
                      : mode === 'record_meeting'
                        ? 'Start recording'
                        : 'Start interpretation'}
                  </motion.button>
                  {mode === 'desktop' && !meetingSetupComplete && (
                    <p className="app__desktop-hint" role="status">
                      {t('meetingSetupNeeded')}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <motion.button
                    type="button"
                    className="app__btn app__btn--stop"
                    onClick={stopInterpretation}
                    whileTap={{ scale: 0.98 }}
                  >
                    Stop
                  </motion.button>
                  {showReconnect && listenMode !== 'bot' && (
                    <button
                      type="button"
                      className="app__btn app__btn--start app__reconnect-btn"
                      data-testid="reconnect-btn"
                      onClick={() => void reconnectCapture()}
                    >
                      {t('reconnectTeams')}
                    </button>
                  )}
                  {selfMicActive && listenMode !== 'bot' && (
                    <div
                      className={`app__my-voice-pill ${myVoiceOn ? 'app__my-voice-pill--listening' : 'app__my-voice-pill--paused'}`}
                      data-testid="my-voice-pill"
                      data-listening={myVoiceOn ? '1' : '0'}
                      data-speaking={selfSpeaking && myVoiceOn ? '1' : '0'}
                    >
                      <span
                        className={`app__my-voice-dot ${selfSpeaking && myVoiceOn ? 'app__my-voice-dot--on' : ''}`}
                        aria-hidden
                      />
                      <span className="app__my-voice-label">
                        {myVoiceOn ? t('myVoiceListening') : t('myVoicePaused')}
                      </span>
                      <span className="app__my-voice-bar" aria-hidden>
                        <span
                          className="app__my-voice-bar-fill"
                          style={{ width: `${Math.min(100, Math.round(selfMicLevel * 500))}%` }}
                        />
                      </span>
                      <button
                        type="button"
                        className="app__my-voice-pause"
                        data-testid="my-voice-pause"
                        onClick={toggleMyVoice}
                      >
                        {myVoiceOn ? t('myVoicePause') : t('myVoiceResume')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
            )}

            {echoHeadsetTip && (
              <p className="app__self-voice-hint" role="status" data-testid="my-voice-headset-tip">
                {t('myVoiceHeadsetTip')}
              </p>
            )}

            {selfMicNotice && (
              <p className="app__self-mic-notice" role="status">
                {selfMicNotice}
              </p>
            )}

            {mode === 'desktop' && listenMode !== 'bot' && (
              <label className="app__tts-toggle app__tts-toggle--interpret">
                <input
                  type="checkbox"
                  checked={playTtsEnabled}
                  onChange={(e) => setPlayTtsEnabled(e.target.checked)}
                />
                <span>Play translation aloud</span>
              </label>
            )}

            {(mode === 'desktop' || mode === 'face_to_face') && active && listenMode !== 'bot' && (
              <WavizVisualizer
                stream={captureStream}
                active={active}
              />
            )}

            {mode === 'face_to_face' && active && (
              <div className="app__room-meter" data-testid="room-level-meter">
                <span className="app__room-meter-label">{t('roomLevelLabel')}</span>
                <span className="app__room-meter-bar" aria-hidden>
                  <span
                    className="app__room-meter-fill"
                    style={{ width: `${Math.min(100, Math.round(roomMicLevel * 500))}%` }}
                  />
                </span>
              </div>
            )}
            {mode === 'face_to_face' && active && roomLowWarning && (
              <p className="app__room-low-warning" role="status" data-testid="room-low-warning">
                {t('roomLowWarning')}
              </p>
            )}

            {active && clockStartMs != null && (
              <MeetingClock startedAtMs={clockStartMs} balanceAtStartSec={clockBalanceRef.current} />
            )}
            {listenMode === 'bot' && (active || botStatusLine) && (
              <p
                className={`app__bot-status${/lobby/i.test(botStatusLine) ? ' app__bot-status--lobby' : ''}`}
                role="status"
                data-testid="bot-status-line"
              >
                {botStatusLine}
              </p>
            )}
            {listenMode === 'bot' && (active || botAttendees.length > 0) && (
              <BotAttendeeStrip
                attendees={botAttendees}
                dismissedIds={botDismissedIds}
                onDismiss={(id) => setBotDismissedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))}
                onAddPerson={(_participantId, name, position) => {
                  const person = makePerson({ name, position });
                  setPeopleDirectory((prev) => {
                    const next = [...prev, person];
                    const rematched = rematchAttendees(botAttendeesRef.current, next);
                    setBotAttendees(rematched);
                    botAttendeesRef.current = rematched;
                    const snap = snapshotFromAttendees(rematched, next);
                    peopleSnapshotRef.current = {
                      ids: snap.map((p) => p.id),
                      people: snap,
                      attendanceBlock: buildAttendanceBlock(rematched, botStartedAtRef.current),
                    };
                    return next;
                  });
                  setTranslationSegments((prev) => {
                    const rematched = rematchAttendees(botAttendeesRef.current, [...peopleDirectory, person]);
                    const next = prev.map((seg) => {
                      if (!seg.speakerName && !seg.speaker) return seg;
                      const label = speakerLabelFor(String(seg.speaker || seg.speakerName || ''), rematched);
                      return {
                        ...seg,
                        speakerName: label.name || seg.speakerName,
                        speakerPosition: label.position || undefined,
                      };
                    });
                    translationSegmentsRef.current = next;
                    return next;
                  });
                }}
              />
            )}
            {botFailedShare && (
              <button
                type="button"
                className="app__btn app__btn--start"
                data-testid="bot-switch-share"
                onClick={() => {
                  setListenMode('share');
                  setBotFailedShare(false);
                  setError(null);
                  writeUserPref(user?.id, LISTEN_MODE_PREF, 'share');
                }}
              >
                {t('botUseShareInstead')}
              </button>
            )}

            {!(mode === 'desktop' && listenMode === 'bot') && (active || (mode === 'upload_recording' && (sessionStatusLine || uploadOutcome)) || (mode === 'record_meeting' && (sessionStatusLine || active))) && (
              <div className="app__interpret-status">
                <p className="app__interpret-hint" role="status">
                  {mode === 'record_meeting' && interpretStatus === 'listening' && (
                    <>Recording tab audio + your microphone — click <strong>Stop</strong> when the call ends.</>
                  )}
                  {mode === 'upload_recording' && active && interpretStatus === 'processing' && minutesOnlySession && (
                    <>Processing recording for meeting minutes…{queuedCount > 0 ? ` (${queuedCount} in queue)` : ''}</>
                  )}
                  {mode === 'upload_recording' && active && interpretStatus === 'processing' && !minutesOnlySession && (
                    <>Processing upload…{queuedCount > 0 ? ` (${queuedCount} in queue)` : ''}</>
                  )}
                  {mode === 'record_meeting' && interpretStatus === 'processing' && (
                    <>Processing recording…{queuedCount > 0 ? ` (${queuedCount} in queue)` : ''}</>
                  )}
                  {mode === 'face_to_face' && interpretStatus === 'listening' && (
                    <>{t('roomListeningHint')}</>
                  )}
                  {mode !== 'upload_recording' && mode !== 'record_meeting' && mode !== 'face_to_face' && interpretStatus === 'listening' && listenMode !== 'bot' && (
                    <>Recording continuously · updates each ~{Math.round(SEGMENT_MS / 60000)} min. Nothing dropped if translation lags.</>
                  )}
                  {mode !== 'upload_recording' && mode !== 'record_meeting' && interpretStatus === 'processing' && (
                    <>Catching up…{queuedCount > 0 ? ` (${queuedCount} in queue)` : ''}</>
                  )}
                  {mode === 'upload_recording' && uploadOutcome && !active && !minutesOnlySession && (
                    <>Upload complete · see translation panel →</>
                  )}
                </p>
                {sessionStatusLine && (
                  <p className="app__interpret-hint app__interpret-hint--detail" role="status">
                    {sessionStatusLine}
                  </p>
                )}
              </div>
            )}

            {failedSegmentLocalId != null && (
              <div className="app__clean-error">
                <p>A segment failed. You can retry it without restarting the meeting.</p>
                <button type="button" className="app__btn app__btn--secondary" onClick={retryFailedSegment}>
                  Retry failed segment
                </button>
              </div>
            )}

            {!minutesOnlySession && mode === 'desktop' && (
              <div className="app__response">
                <p className="app__response-hint" aria-hidden="true">
                  Speak in English — translation appears in Burmese for the other person.
                </p>
                <label className="app__tts-toggle app__tts-toggle--response">
                  <input
                    type="checkbox"
                    checked={playResponseTtsEnabled}
                    onChange={(e) => setPlayResponseTtsEnabled(e.target.checked)}
                  />
                  <span>Play response aloud</span>
                </label>
                <ResponseButton
                  onResult={handleResponseResult}
                  onError={(e) => {
                    if (isNoBalanceError(e)) {
                      setServerBalanceOverride(0);
                      setOutOfMinutes(true);
                    } else if (isAuthError(e)) {
                      saveTranscriptAndSignOut();
                      pushErrorLog('error', `Response: ${e.message}`);
                      return;
                    }
                    setError(e.message);
                    pushErrorLog('error', `Response: ${e.message}`);
                  }}
                  disabled={active}
                  playTtsEnabled={playResponseTtsEnabled}
                />
              </div>
            )}

            {mode === 'desktop' && (
            <details className="app__advanced">
              <summary className="app__advanced-summary">Advanced &amp; diagnostics</summary>
              <div className="app__advanced-body">
                {profile?.is_owner && (
                  <label className="app__tts-toggle" data-testid="owner-share-switch">
                    <input
                      type="checkbox"
                      checked={listenMode === 'share'}
                      disabled={active}
                      onChange={(e) => {
                        const next = e.target.checked ? 'share' : 'bot';
                        setListenMode(next);
                        writeUserPref(user?.id, LISTEN_MODE_PREF, next);
                      }}
                    />
                    <span>Testing only: share my screen instead of sending the assistant</span>
                  </label>
                )}
                <p className="app__my-voice-diag" data-testid="my-voice-diag">
                  {t('myVoiceDiag', { heard: selfHeard, sent: selfSent, dropped: selfDropped })}
                  {Object.keys(selfDropReasons).length > 0 && (
                    <span className="app__my-voice-diag-drops">
                      {' '}
                      {Object.entries(selfDropReasons)
                        .map(([reason, count]) => t('myVoiceDiagDrop', { reason, count }))
                        .join(', ')}
                    </span>
                  )}
                </p>
                <div className="app__error-log">
                  <motion.button
                    type="button"
                    className="app__btn app__btn--error-log"
                    onClick={downloadMetricsLog}
                    whileTap={{ scale: 0.98 }}
                  >
                    Download metrics log
                  </motion.button>
                  <motion.button
                    type="button"
                    className="app__btn app__btn--error-log"
                    onClick={downloadErrorLog}
                    whileTap={{ scale: 0.98 }}
                  >
                    Download error log
                  </motion.button>
                </div>
              </div>
            </details>
            )}
          </div>
        </aside>

        <section className="app__workspace" aria-label={mode === 'translate_document' ? 'Document translation' : minutesOnlySession ? 'Meeting minutes' : 'Translation'}>
          {mode === 'translate_document' ? (
            <DocumentTranslator
              accessToken={session?.access_token}
              remainingSeconds={effectiveBalanceSeconds}
              isOwner={Boolean(profile?.is_owner)}
              onNoBalance={() => setShowBooking(true)}
              onAuthError={saveTranscriptAndSignOut}
            />
          ) : (
          <>
          {minutesOnlySession && (active || minutesStatus === 'loading') && minutesStatus !== 'success' && (
            <div className="app__upload-progress" role="status">
              <p className="app__upload-progress-title">
                {mode === 'record_meeting' && interpretStatus === 'listening'
                  ? 'Recording your meeting'
                  : 'Creating meeting minutes from your recording…'}
              </p>
              {sessionStatusLine && (
                <p className="app__upload-progress-detail">{sessionStatusLine}</p>
              )}
            </div>
          )}

          {mode === 'upload_recording' && !minutesOnlySession && (active || uploadOutcome || queuedCount > 0) && (
            <div className="app__upload-progress" role="status">
              {active && interpretStatus === 'processing' && (
                <p className="app__upload-progress-title">Working on your recording…</p>
              )}
              {!active && uploadOutcome && (
                <p className="app__upload-progress-title">
                  {uploadOutcome.kind === 'success'
                    ? `Translation ready · ${uploadOutcome.translated} segments`
                    : uploadOutcome.kind === 'failed'
                      ? `Translation failed · ${uploadOutcome.failed} segments errored`
                      : 'No speech detected in this recording'}
                </p>
              )}
              {sessionStatusLine && (
                <p className="app__upload-progress-detail">{sessionStatusLine}</p>
              )}
              {active && queuedCount > 0 && (
                <p className="app__upload-progress-detail">
                  {queuedCount} segment{queuedCount === 1 ? '' : 's'} still in queue — text will appear below as each finishes.
                </p>
              )}
            </div>
          )}

          {!minutesOnlySession && mode !== 'upload_recording' && (active || translationSegments.length > 0) && (
            <label className="app__tts-toggle" data-testid="show-burmese-toggle">
              <input
                type="checkbox"
                checked={showBurmese}
                onChange={(e) => {
                  setShowBurmese(e.target.checked);
                  writeUserPref(user?.id, SHOW_BURMESE_PREF, e.target.checked ? '1' : '0');
                }}
              />
              <span>{t('showBurmeseText')}</span>
            </label>
          )}
          {!minutesOnlySession && (active || translationSegments.length > 0 || Boolean(uploadOutcome)) && (
          <ConversationView
            showBurmese={showBurmese || mode === 'upload_recording'}
            translationText={visibleSegments.map((s) => s.text).join('\n')}
            isPlayingTts={isPlayingTts}
            testingMode={testingMode || mode === 'upload_recording'}
            segments={visibleSegments}
            onRemoveSegment={removeSegment}
          />
          )}

          {translationSegments.length > 0 && !active && !minutesOnlySession && (
            <div className="app__minutes-precheck-wrap">
            {listenMode === 'bot' && translationSegments.some((s) => s.speakerName) && (
              <button
                type="button"
                className="app__btn app__btn--secondary app__btn--compact"
                data-testid="open-room-voices"
                onClick={() => {
                  setOpenSavedMeetingId(savedMeetingIdRef.current);
                  setShowSavedMeetings(true);
                }}
              >
                {t('roomVoicesOpen')}
              </button>
            )}
            <div className="app__testing-actions">
              <motion.button
                type="button"
                className="app__btn app__btn--start"
                disabled={
                  minutesStatus === 'loading' ||
                  !translationSegments.some((s) => s.text.trim() !== '')
                }
                onClick={async () => {
                  setMinutesError(null);
                  setMinutesStatus('loading');
                  const built = buildMinutesFromSessions(translationSegments, sessionsRef.current);
                  const fullScript = built.transcript;
                  const segmentPayload = built.payload;
                  const finished = snapshotDetachedRef.current ? finishedMeetingRef.current : null;
                  const minutesProfile = finished?.profile ?? activeProfile;
                  const combinedContext = buildMeetingContext({
                    useGlossaryAndBriefing,
                    glossary: minutesProfile.glossary,
                    permanentGlossary,
                    directory: minutesProfile.directory,
                    selectedPeople: selectedPeopleFromProfile(minutesProfile, peopleDirectory),
                    briefing: minutesProfile.briefing,
                    businessBackground: businessText,
                    glossaryToText: glossaryEntriesToText,
                    directoryToText: directoryEntriesToText,
                  });
                  minutesInputRef.current = { lines: segmentPayload, context: combinedContext };
                  try {
                    const attendanceBlock = botAttendeesRef.current.length
                      ? buildAttendanceBlock(
                          botAttendeesRef.current,
                          botStartedAtRef.current,
                          new Date().toISOString(),
                        )
                      : (finished?.snapshot ?? peopleSnapshotRef.current)?.attendanceBlock || '';
                    const result = applyMinutesHeader(
                      await generateMeetingMinutes(
                        fullScript || '',
                        combinedContext || undefined,
                        segmentPayload,
                        attendanceBlock || undefined,
                      ),
                      built.header,
                    );
                    if (attendanceBlock) {
                      result.attendanceBlock = attendanceBlock;
                      if (!result.chronologicalRecord.startsWith(attendanceBlock)) {
                        result.chronologicalRecord = `${attendanceBlock}\n\n${result.chronologicalRecord}`.trim();
                      }
                    }
                    setMinutesResult(result);
                    setMinutesStatus('success');
                    void persistSavedMeeting({ minutes: result, sessions: sessionsRef.current });
                  } catch (e) {
                    if (isNoBalanceError(e)) {
                      setServerBalanceOverride(0);
                      setOutOfMinutes(true);
                      setError('Your minutes are used up. Buy more to continue.');
                    } else if (isAuthError(e)) {
                      saveTranscriptAndSignOut();
                    }
                    const msg = e instanceof Error ? e.message : 'Meeting minutes failed';
                    setMinutesError(msg);
                    setMinutesStatus('error');
                    pushErrorLog('error', `Meeting minutes: ${msg}`);
                  }
                }}
                whileTap={{ scale: 0.98 }}
              >
                {minutesStatus === 'loading' ? 'Writing minutes…' : 'Generate meeting minutes'}
              </motion.button>
              <motion.button
                type="button"
                className={`app__btn ${speechSource === 'script' && speechStatus !== 'idle' ? 'app__btn--stop' : 'app__btn--listen'}`}
                onClick={() => {
                  const scriptText = translationSegments.map((s) => s.text.trim()).filter(Boolean).join('\n');
                  toggleSpeech('script', scriptText);
                }}
                whileTap={{ scale: 0.98 }}
                title="Read the full English translation aloud so you can listen while doing other work."
              >
                {speechSource === 'script' && speechStatus === 'loading'
                  ? 'Preparing audio…'
                  : speechSource === 'script' && speechStatus === 'playing'
                    ? 'Stop reading'
                    : 'Read translation aloud'}
              </motion.button>
              <div className="speed-control speed-control--inline" role="group" aria-label="Voice playback speed">
                {SPEECH_SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    className={`speed-control__btn${playbackRate === spd ? ' active' : ''}`}
                    onClick={() => setPlaybackRate(spd)}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
              <motion.button
                type="button"
                className="app__btn app__btn--secondary"
                disabled={minutesStatus === 'loading'}
                onClick={() => {
                  stopSpeech();
                  setTranslationSegments([]);
                  setMinutesStatus('idle');
                  setMinutesResult(null);
                  setMinutesError(null);
                }}
                whileTap={{ scale: 0.98 }}
              >
                Clear script (new run)
              </motion.button>
            </div>
            </div>
          )}

          {minutesStatus === 'error' && minutesError && (
            <div className="app__clean-error">
              <p>{minutesError}</p>
              <button
                type="button"
                className="app__btn app__btn--secondary"
                onClick={() => {
                  setMinutesStatus('idle');
                  setMinutesError(null);
                }}
              >
                Dismiss
              </button>
            </div>
          )}

          {minutesStatus === 'success' && minutesResult && (
            <div className="app__clean-result">
              <h3 className="app__clean-result-title">Meeting minutes</h3>
              {minutesResult.attendanceBlock ? (
                <p className="app__clean-summary" data-testid="minutes-attendance">
                  {minutesResult.attendanceBlock}
                </p>
              ) : null}
              <p className="app__clean-result-hint">
                {minutesOnlySession
                  ? 'Generated from your meeting recording'
                  : 'Structured from your bilingual segments'}
                {useGlossaryAndBriefing ? ' using glossary and briefing.' : '.'}
              </p>

              <div className="app__clean-summary-wrap">
                <label className="app__clean-label">Executive summary</label>
                <p className="app__clean-summary">{minutesResult.executiveSummary || '(No summary)'}</p>
              </div>

              <div className="app__clean-transcript-wrap">
                <label className="app__clean-label">Chronological record</label>
                <div className="app__clean-transcript app__clean-transcript--record" role="document">
                  <MeetingRecord text={minutesResult.chronologicalRecord || '(Empty)'} />
                </div>
              </div>

              {minutesResult.decisions.length > 0 && (
                <div className="app__clean-summary-wrap">
                  <label className="app__clean-label">Decisions</label>
                  <ul className="app__clean-keypoints">
                    {minutesResult.decisions.map((point, i) => (
                      <li key={`d-${i}`}>{point}</li>
                    ))}
                  </ul>
                </div>
              )}

              {minutesResult.actionItems.length > 0 && (
                <div className="app__clean-summary-wrap">
                  <label className="app__clean-label">Action items</label>
                  <ActionItemsTable items={getActionItemRows(minutesResult)} />
                </div>
              )}

              {minutesResult.openQuestions.length > 0 && (
                <div className="app__clean-summary-wrap">
                  <label className="app__clean-label">Open questions</label>
                  <ul className="app__clean-keypoints">
                    {minutesResult.openQuestions.map((point, i) => (
                      <li key={`q-${i}`}>{point}</li>
                    ))}
                  </ul>
                </div>
              )}

              {minutesResult.keyPoints && minutesResult.keyPoints.length > 0 && (
                <div className="app__clean-summary-wrap">
                  <label className="app__clean-label">Key points</label>
                  <ul className="app__clean-keypoints">
                    {minutesResult.keyPoints.map((point, i) => (
                      <li key={`k-${i}`}>{point}</li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                className={`app__btn ${speechSource === 'minutes' && speechStatus !== 'idle' ? 'app__btn--stop' : 'app__btn--listen'}`}
                onClick={() => toggleSpeech('minutes', buildMinutesSpeechText(minutesResult))}
                title="Read the summary, decisions, action items and full record aloud so you can listen while doing other work."
              >
                {speechSource === 'minutes' && speechStatus === 'loading'
                  ? 'Preparing audio…'
                  : speechSource === 'minutes' && speechStatus === 'playing'
                    ? 'Stop reading'
                    : 'Read minutes aloud'}
              </button>
              <MinutesDownloadButtons
                minutes={minutesResult}
                title={snapshotDetachedRef.current ? finishedMeetingRef.current?.title : meetingTitle}
                startedAt={sessionStartedAtRef.current}
                durationSeconds={recordingSecondsUsedRef.current}
                people={(snapshotDetachedRef.current ? finishedMeetingRef.current?.snapshot : peopleSnapshotRef.current)?.people}
                attendanceBlock={minutesResult.attendanceBlock || (snapshotDetachedRef.current ? finishedMeetingRef.current?.snapshot : peopleSnapshotRef.current)?.attendanceBlock}
                transcriptLines={minutesInputRef.current?.lines}
                meetingContext={minutesInputRef.current?.context}
                onTranscriptReady={(next) => {
                  setMinutesResult(next);
                  void persistSavedMeeting({ minutes: next });
                }}
              />
              <button
                type="button"
                className="app__btn app__btn--secondary"
                onClick={() => {
                  stopSpeech();
                  setMinutesStatus('idle');
                  setMinutesResult(null);
                }}
              >
                Dismiss
              </button>
            </div>
          )}
          </>
          )}
        </section>
      </main>

      {showBooking && profile && !profile.is_owner && (
        <div className="app__modal-backdrop">
          <BookingPanel
            profile={profile}
            onBooked={() => {
              void refreshBalance();
              refreshMyanmarBanner();
            }}
            onClose={() => setShowBooking(false)}
          />
        </div>
      )}

      {showCompanyTrial && user && profile && !profile.is_owner && (
        <CompanyTrialModal
          userId={user.id}
          initialCompanyName=""
          onClose={() => setShowCompanyTrial(false)}
          onCompleted={(res) => {
            refreshCompanyTrialStatus();
            if (res.status === 'approved') {
              void refreshBalance();
            }
          }}
          onBuyHours={() => setShowBooking(true)}
        />
      )}

      {showChangePassword && (
        <div className="change-password-overlay">
          <SetNewPasswordScreen mode="change" onDone={() => setShowChangePassword(false)} />
        </div>
      )}
      {showInviteAddresses && (
        <InviteAddressesModal onClose={() => setShowInviteAddresses(false)} />
      )}
      {showInviteHelp && <InviteHelpModal onClose={() => setShowInviteHelp(false)} />}
      {showSavedMeetings && (
        <div className="app__modal-backdrop">
          <SavedMeetingsPanel
            onClose={() => {
              setShowSavedMeetings(false);
              setOpenSavedMeetingId(null);
            }}
            initialMeetingId={openSavedMeetingId}
            knownPeople={peopleDirectory}
            onContinue={beginContinueMeeting}
            baseContext={buildMeetingContext({
              useGlossaryAndBriefing: true,
              glossary: [],
              permanentGlossary,
              briefing: '',
              businessBackground: businessText,
              glossaryToText: glossaryEntriesToText,
              directoryToText: directoryEntriesToText,
            })}
          />
        </div>
      )}
      {continuePrompt && (
        <ContinueMeetingPrompt
          subject={continuePrompt.meeting.title}
          highlightContinue={continuePrompt.highlightContinue}
          onContinue={() => {
            continueMeetingIdRef.current = continuePrompt.meeting.id;
            continueChoiceRef.current = 'continue';
            setMeetingTitle(continuePrompt.meeting.title);
            setContinuePrompt(null);
            void startInterpretation();
          }}
          onStartNew={() => {
            continueMeetingIdRef.current = null;
            continueChoiceRef.current = 'new';
            setContinuePrompt(null);
            void startInterpretation();
          }}
        />
      )}

      {showPurchases && (
        <div className="app__modal-backdrop">
          <PurchasesPanel onClose={() => setShowPurchases(false)} />
        </div>
      )}

      {showOwnerDashboard && profile?.is_owner && (
        <div className="app__modal-backdrop">
          <OwnerDashboard
            onClose={() => setShowOwnerDashboard(false)}
            onJumpToPending={() => {
              setShowOwnerDashboard(false);
              document.getElementById('owner-confirm-panel')?.scrollIntoView({ behavior: 'smooth' });
            }}
          />
        </div>
      )}

      {showFirstRunGuide && (
        <FirstRunGuide
          onSelectMode={(nextMode) => setMode(nextMode)}
          onStartPrepTutorial={() => {
            if (mode === 'translate_document') setMode('desktop');
            openMeetingWizard();
          }}
          onClose={closeFirstRunGuide}
        />
      )}

      {showDeviceCheck && (
        <DeviceCheckModal
          mode={mode}
          onSwitchToMic={() => {
            setMode('face_to_face');
            setShowDeviceCheck(false);
          }}
          onComplete={() => {
            writeUserPref(user?.id, 'mma-device-check-done', '1');
            setShowDeviceCheck(false);
          }}
          onClose={() => setShowDeviceCheck(false)}
        />
      )}

      {error && (
        <motion.p
          className="app__error"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          role="alert"
        >
          <span>{error}</span>
          {outOfMinutes && !profile?.is_owner && (
            <button
              type="button"
              className="app__btn app__btn--start app__account-btn"
              onClick={() => setShowBooking(true)}
            >
              Buy more minutes
            </button>
          )}
          <button
            type="button"
            className="app__error-dismiss"
            onClick={() => {
              setError(null);
              setOutOfMinutes(false);
            }}
            aria-label="Dismiss error"
          >
            ×
          </button>
        </motion.p>
      )}
      {prepModalOpen && (
        <MeetingSetupWizard
          open={prepModalOpen}
          kind={wizardKind}
          startAtMeetingStep={wizardStartStep}
          includeBusinessStep={includeBusinessStep}
          userId={user?.id}
          userEmail={user?.email}
          disabled={active}
          profile={activeProfile}
          meetingTitle={meetingTitle}
          businessText={businessText}
          recentSubjects={recentSubjects}
          nothingSpecial={nothingSpecial}
          justMe={justMe}
          skipWarned={skipWarned}
          peopleDirectory={peopleDirectory}
          permanentGlossary={permanentGlossary}
          listenMode={listenMode}
          isOwner={!!profile?.is_owner}
          meetingLink={meetingLink}
          onListenModeChange={(next) => {
            setListenMode(next);
            writeUserPref(user?.id, LISTEN_MODE_PREF, next);
          }}
          onMeetingLinkChange={(value) => {
            setMeetingLink(value);
            if (isAllowedMeetingUrl(value)) {
              setListenMode('bot');
              writeUserPref(user?.id, LISTEN_MODE_PREF, 'bot');
            }
          }}
          onBusinessTextChange={(value) => {
            const next = clampBusinessText(value);
            setBusinessText(next);
            writeUserPref(user?.id, BUSINESS_DESC_PREF, next);
          }}
          onMeetingTitleChange={setMeetingTitle}
          onBriefingChange={(value) => {
            setProfiles((prev) =>
              prev.map((p) => (p.id === activeProfile.id ? { ...p, briefing: value } : p)),
            );
          }}
          onGlossaryChange={(glossary) => {
            setPermanentGlossary(glossary);
          }}
          onPeopleDirectoryChange={setPeopleDirectory}
          onSelectedPeopleChange={(people) => {
            setPeopleDirectory((prev) => touchLastUsed(prev, people.map((p) => p.id)));
            setProfiles((prev) =>
              prev.map((p) => (p.id === activeProfile.id ? applySelectedPeopleToProfile(p, people) : p)),
            );
          }}
          onNothingSpecialChange={(value) => {
            setNothingSpecial(value);
            writeUserPref(user?.id, BRIEFING_NOTHING_PREF, value ? '1' : '0');
          }}
          onJustMeChange={(value) => {
            setJustMe(value);
            writeUserPref(user?.id, ATTENDEES_JUST_ME_PREF, value ? '1' : '0');
          }}
          onSkipBusiness={() => {
            setBusinessSkipped(true);
            setSkipWarned(true);
            writeUserPref(user?.id, BUSINESS_SETUP_PREF, '1');
            writeUserPref(user?.id, BUSINESS_SKIP_WARNED_PREF, '1');
          }}
          onBusinessDone={() => {
            setBusinessSkipped(true);
            writeUserPref(user?.id, BUSINESS_SETUP_PREF, '1');
            writeUserPref(user?.id, BUSINESS_DESC_PREF, businessText);
          }}
          onMeetingDone={() => {
            const nextSubjects = pushRecentSubject(recentSubjects, meetingTitle);
            setRecentSubjects(nextSubjects);
            writeUserPref(user?.id, RECENT_SUBJECTS_PREF, JSON.stringify(nextSubjects));
            setMeetingSetupComplete(true);
            const selected = selectedPeopleFromProfile(activeProfile, peopleDirectory);
            setPeopleDirectory((prev) => touchLastUsed(prev, selected.map((p) => p.id)));
          }}
          onClose={() => setPrepModalOpen(false)}
          onCalendarApply={(res: CalendarImportResult) => {
            const applied = applyCalendarToProfile(activeProfile, res);
            const imported = saveImportedPeopleToDirectory(peopleDirectory, res.people);
            const selected = addPeopleToMeeting(
              selectedPeopleFromProfile(applied.profile, imported.directory),
              imported.selected,
            );
            setPeopleDirectory(touchLastUsed(imported.directory, selected.map((p) => p.id)));
            setProfiles((prev) =>
              prev.map((p) =>
                p.id === activeProfile.id ? applySelectedPeopleToProfile(applied.profile, selected) : p,
              ),
            );
            if (applied.title) setMeetingTitle(applied.title);
            if (applied.profile.briefing.trim()) setNothingSpecial(false);
            setJustMe(false);
          }}
        />
      )}
      {showPeopleManager && (
        <PeopleManager
          people={peopleDirectory}
          onChange={setPeopleDirectory}
          onClose={() => setShowPeopleManager(false)}
        />
      )}
      <footer className="app__brand-footer">
        <span>
          Built by{' '}
          <a href={BRAND_URL} target="_blank" rel="noopener noreferrer">
            {BRAND_COMPANY}
          </a>
        </span>
        <a
          href="/terms"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/terms');
          }}
        >
          Terms
        </a>
        <a
          href="/privacy"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/privacy');
          }}
        >
          Privacy
        </a>
        <a
          href="/refund"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/refund');
          }}
        >
          Refunds
        </a>
      </footer>
    </div>
  );
}

function normalizePath(raw: string): string {
  const clean = raw.replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

function AppGate() {
  const { session, profile, loading, recoveryPending } = useAuth();
  const [pathname, setPathname] = useState<string>(() => normalizePath(window.location.pathname));

  useEffect(() => {
    const onPopState = () => setPathname(normalizePath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((path: string) => {
    const next = normalizePath(path);
    if (next !== normalizePath(window.location.pathname)) {
      window.history.pushState({}, '', next);
    }
    setPathname(next);
    window.scrollTo(0, 0);
  }, []);

  const isIndexablePublicRoute =
    pathname === '/pricing' ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname === '/refund' ||
    (pathname === '/' && !session);

  useEffect(() => {
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!isIndexablePublicRoute) {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.name = 'robots';
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.content = 'noindex, nofollow';
    } else if (robotsMeta) {
      robotsMeta.content = 'index, follow';
    }
  }, [isIndexablePublicRoute]);

  if (pathname === '/pricing') {
    return <PricingPage onNavigate={navigate} isSignedIn={Boolean(session)} />;
  }
  if (pathname === '/terms') {
    return <TermsPage onNavigate={navigate} isSignedIn={Boolean(session)} />;
  }
  if (pathname === '/privacy') {
    return <PrivacyPage onNavigate={navigate} isSignedIn={Boolean(session)} />;
  }
  if (pathname === '/refund') {
    return <RefundPage onNavigate={navigate} isSignedIn={Boolean(session)} />;
  }

  if (loading) {
    if (!session && pathname !== '/login' && pathname !== '/signup') {
      return <LandingPage onNavigate={navigate} isSignedIn={false} />;
    }
    return (
      <div className="auth-screen">
        <p>Loading…</p>
      </div>
    );
  }
  if (!session) {
    const linkToken = new URLSearchParams(window.location.search).get('link-inbox')?.trim();
    if (linkToken) {
      sessionStorage.setItem('mma-link-inbox-token', linkToken);
      return <AuthScreen initialMode="login" onNavigate={navigate} />;
    }
    if (sessionStorage.getItem('mma-link-inbox-token')) {
      return <AuthScreen initialMode="login" onNavigate={navigate} />;
    }
    if (pathname === '/login') return <AuthScreen initialMode="login" onNavigate={navigate} />;
    if (pathname === '/signup') return <AuthScreen initialMode="signup" onNavigate={navigate} />;
    return <LandingPage onNavigate={navigate} isSignedIn={false} />;
  }
  // A reset link must never act as a plain login: lock the app until a new password is saved.
  if (recoveryPending) return <SetNewPasswordScreen />;
  if (!profile) return <CompleteProfile />;
  return <InterpreterApp onNavigate={navigate} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppGate />
    </AuthProvider>
  );
}
