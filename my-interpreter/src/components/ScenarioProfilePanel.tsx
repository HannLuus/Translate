import { useI18n } from '../i18n';
import type { ScenarioProfile } from '../types';

export const PREP_TUTORIAL_SEEN_PREF = 'mma-prep-tutorial-seen';

interface Props {
  userId?: string;
  userEmail?: string;
  profiles: ScenarioProfile[];
  activeProfileId: string;
  disabled: boolean;
  useGlossaryAndBriefing: boolean;
  onUseGlossaryAndBriefingChange: (value: boolean) => void;
  onProfilesChange: (profiles: ScenarioProfile[]) => void;
  onActiveProfileIdChange: (id: string) => void;
  meetingTitle: string;
  onMeetingTitleChange: (title: string) => void;
  onMeetingTitleBlur?: () => void;
  modalOpen?: boolean;
  onModalOpenChange?: (open: boolean) => void;
  tutorialRequestSeq?: number;
  onEditMeetingDetails?: () => void;
  /** Given only when there is something to clear. */
  onNewMeeting?: () => void;
  setupComplete?: boolean;
  glossaryCount?: number;
}

export function ScenarioProfilePanel({
  profiles,
  activeProfileId,
  disabled,
  meetingTitle,
  onEditMeetingDetails,
  onNewMeeting,
  setupComplete = false,
  glossaryCount,
  userId: _userId,
  userEmail: _userEmail,
  useGlossaryAndBriefing: _useGlossaryAndBriefing,
  onUseGlossaryAndBriefingChange: _onUseGlossaryAndBriefingChange,
  onProfilesChange: _onProfilesChange,
  onActiveProfileIdChange: _onActiveProfileIdChange,
  onMeetingTitleChange: _onMeetingTitleChange,
  onMeetingTitleBlur: _onMeetingTitleBlur,
  modalOpen: _modalOpen,
  onModalOpenChange: _onModalOpenChange,
  tutorialRequestSeq: _tutorialRequestSeq,
}: Props) {
  void _userId;
  void _userEmail;
  void _useGlossaryAndBriefing;
  void _onUseGlossaryAndBriefingChange;
  void _onProfilesChange;
  void _onActiveProfileIdChange;
  void _onMeetingTitleChange;
  void _onMeetingTitleBlur;
  void _modalOpen;
  void _onModalOpenChange;
  void _tutorialRequestSeq;
  const { t } = useI18n();
  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const directory = activeProfile?.directory ?? [];
  const activeDirCount = directory.filter((d) => d.active).length;

  return (
    <div className="app__context-card" data-testid="meeting-details-card">
      <div className="app__context-card-head">
        <span className="app__context-card-title">
          {meetingTitle.trim() || t('wizardStep1Title')}
        </span>
        <span className="app__context-card-stats">
          {activeDirCount} · {glossaryCount ?? activeProfile?.glossary.length ?? 0}
        </span>
      </div>
      {!setupComplete && (
        <p className="app__context-hint" role="status">
          {t('meetingSetupNeeded')}
        </p>
      )}
      <button
        type="button"
        className="app__btn app__btn--secondary app__context-open-btn"
        data-testid="edit-meeting-details"
        onClick={onEditMeetingDetails}
        disabled={disabled}
      >
        {t('editMeetingDetails')}
      </button>
      {onNewMeeting && (
        <button
          type="button"
          className="app__btn app__btn--secondary app__context-open-btn"
          data-testid="new-meeting-clear"
          onClick={onNewMeeting}
          disabled={disabled}
        >
          {t('newMeetingClear')}
        </button>
      )}
    </div>
  );
}
