import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { EXAMPLE_BUSINESS_TEXT, countWords, isStep0Complete, isStep1Complete, isStep2Complete, isStep3PeopleComplete, BUSINESS_MAX_WORDS, BUSINESS_MIN_WORDS } from '../lib/meetingSetup';
import {
  PLACEHOLDER_POSITION,
  applySelectedPeopleToProfile,
  makePerson,
  selectedPeopleFromProfile,
  upsertPersonInDirectory,
} from '../lib/peopleDirectory';
import type { DirectoryEntry, GlossaryEntry, PersonRecord, ScenarioProfile } from '../types';
import { CalendarImport, type CalendarImportResult } from './CalendarImport';
import { InviteHelpContent } from './InviteHelpModal';
import { PeopleCombo } from './PeopleCombo';
import { WhyPrepareCard } from './PrepTutorial';
import { WizardShell } from './WizardShell';
import { ListenChoice } from './ListenChoice';
import { dedupeAndMergeDirectory } from '../lib/burmeseNames';
import { isAllowedMeetingUrl, type ListenMode } from '../lib/botMeeting';

export type WizardKind = 'business' | 'meeting';

export interface MeetingSetupWizardProps {
  open: boolean;
  kind: WizardKind;
  startAtMeetingStep?: 1 | 2 | 3;
  includeBusinessStep: boolean;
  userId?: string;
  userEmail?: string;
  disabled?: boolean;
  profile: ScenarioProfile;
  meetingTitle: string;
  businessText: string;
  recentSubjects: string[];
  nothingSpecial: boolean;
  justMe: boolean;
  skipWarned: boolean;
  peopleDirectory: PersonRecord[];
  permanentGlossary: GlossaryEntry[];
  onBusinessTextChange: (value: string) => void;
  onMeetingTitleChange: (value: string) => void;
  onBriefingChange: (value: string) => void;
  onGlossaryChange: (glossary: GlossaryEntry[]) => void;
  onPeopleDirectoryChange: (people: PersonRecord[]) => void;
  onSelectedPeopleChange: (people: PersonRecord[]) => void;
  onNothingSpecialChange: (value: boolean) => void;
  onJustMeChange: (value: boolean) => void;
  onSkipBusiness: () => void;
  onBusinessDone: () => void;
  onMeetingDone: () => void;
  onClose: () => void;
  onCalendarApply: (result: CalendarImportResult) => void;
  listenMode?: ListenMode;
  isOwner?: boolean;
  meetingLink?: string;
  onListenModeChange?: (mode: ListenMode) => void;
  onMeetingLinkChange?: (link: string) => void;
}

export function MeetingSetupWizard({
  open,
  kind,
  startAtMeetingStep = 1,
  includeBusinessStep,
  userId,
  userEmail,
  disabled = false,
  profile,
  meetingTitle,
  businessText,
  recentSubjects,
  nothingSpecial,
  justMe,
  skipWarned,
  peopleDirectory,
  permanentGlossary,
  onBusinessTextChange,
  onMeetingTitleChange,
  onBriefingChange,
  onGlossaryChange,
  onPeopleDirectoryChange,
  onSelectedPeopleChange,
  onNothingSpecialChange,
  onJustMeChange,
  onSkipBusiness,
  onBusinessDone,
  onMeetingDone,
  onClose,
  onCalendarApply,
  listenMode = 'bot',
  isOwner = false,
  meetingLink = '',
  onListenModeChange,
  onMeetingLinkChange,
}: MeetingSetupWizardProps) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<'business' | 1 | 2 | 3>(
    kind === 'business' || includeBusinessStep ? 'business' : startAtMeetingStep,
  );

  useEffect(() => {
    if (!open) return;
    setPhase(kind === 'business' || includeBusinessStep ? 'business' : startAtMeetingStep);
    setShowDemo(false);
    setShowInvite(false);
    setShowCalendar(false);
    setShowSkipWarn(false);
  }, [open, kind, includeBusinessStep, startAtMeetingStep]);
  const [showDemo, setShowDemo] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showSkipWarn, setShowSkipWarn] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [editingGlossaryId, setEditingGlossaryId] = useState<number | null>(null);

  const glossary = permanentGlossary ?? [];
  const selected = selectedPeopleFromProfile(profile, peopleDirectory);
  const wordCount = countWords(businessText);
  const briefingWords = countWords(profile.briefing);

  const stepLabel = useMemo(() => {
    if (phase === 'business') return t('wizardStep0Label');
    return t('wizardStepOf', { step: phase, total: 3 });
  }, [phase, t]);

  if (!open) return null;

  const addGlossary = () => {
    const term = newTerm.trim();
    const meaning = newMeaning.trim();
    if (!term && !meaning) return;
    onGlossaryChange([...glossary, { id: Date.now(), term, meaning }]);
    setNewTerm('');
    setNewMeaning('');
  };

  const goNext = () => {
    if (phase === 'business') {
      if (!isStep0Complete(businessText, false) && !showSkipWarn) {
        return;
      }
      onBusinessDone();
      if (kind === 'business') {
        onClose();
        return;
      }
      setPhase(1);
      return;
    }
    if (phase === 1) {
      setPhase(2);
      return;
    }
    if (phase === 2) {
      setPhase(3);
      return;
    }
    onMeetingDone();
    onClose();
  };

  const goBack = () => {
    if (phase === 1 && includeBusinessStep) {
      setPhase('business');
      return;
    }
    if (phase === 2) setPhase(1);
    if (phase === 3) setPhase(2);
  };

  const nextDisabled =
    disabled ||
    (phase === 'business' && !isStep0Complete(businessText, false)) ||
    (phase === 1 && !isStep1Complete(meetingTitle)) ||
    (phase === 1 && listenMode === 'bot' && !isAllowedMeetingUrl(meetingLink)) ||
    (phase === 2 && !isStep2Complete(profile.briefing, nothingSpecial)) ||
    (phase === 3 && !isStep3PeopleComplete(selected, justMe));

  const nextLabel = phase === 3 || (phase === 'business' && kind === 'business') ? t('wizardDone') : t('wizardNext');
  const backDisabled = phase === 'business' || (phase === 1 && !includeBusinessStep);

  const title =
    phase === 'business'
      ? t('wizardStep0Title')
      : phase === 1
        ? t('wizardStep1Title')
        : phase === 2
          ? t('wizardStep2Title')
          : t('wizardStep3Title');

  const why =
    phase === 'business'
      ? t('wizardStep0Why')
      : phase === 1
        ? t('wizardStep1Why')
        : phase === 2
          ? t('wizardStep2Why')
          : t('wizardStep3Why');

  return (
    <WizardShell
      stepLabel={stepLabel}
      title={title}
      why={why}
      onBack={goBack}
      onNext={goNext}
      nextDisabled={nextDisabled}
      nextLabel={nextLabel}
      onClose={onClose}
      backDisabled={backDisabled}
      extraWhy={
        <button
          type="button"
          className="wizard-shell__demo-toggle"
          onClick={() => setShowDemo((v) => !v)}
        >
          {showDemo ? t('wizardHideDemo') : t('wizardShowDemo')}
        </button>
      }
    >
      {showDemo && <WhyPrepareCard variant="modal" showHeader={false} />}

      {phase === 'business' && (
        <div className="wizard-step" data-testid="wizard-step-0">
          <label className="wizard-step__label" htmlFor="wizard-business-text">
            {t('wizardStep0Field')}
          </label>
          <textarea
            id="wizard-business-text"
            className="wizard-step__textarea"
            data-testid="wizard-business-text"
            value={businessText}
            disabled={disabled}
            onChange={(e) => onBusinessTextChange(e.target.value)}
            rows={6}
          />
          <p className="wizard-step__counter" data-testid="wizard-word-counter">
            {t('wizardWordCount', { count: wordCount, max: BUSINESS_MAX_WORDS })}
            {wordCount < BUSINESS_MIN_WORDS ? ` · ${t('wizardWordMin', { min: BUSINESS_MIN_WORDS })}` : ''}
          </p>
          <button
            type="button"
            className="wizard-step__example"
            data-testid="wizard-copy-example"
            onClick={() => onBusinessTextChange(EXAMPLE_BUSINESS_TEXT)}
          >
            {t('wizardCopyExample')}
          </button>
          <p className="wizard-step__example-text">{EXAMPLE_BUSINESS_TEXT}</p>
          <button
            type="button"
            className="wizard-step__skip"
            data-testid="wizard-skip-business"
            onClick={() => {
              if (!skipWarned) {
                setShowSkipWarn(true);
                return;
              }
              onSkipBusiness();
              if (kind === 'business') onClose();
              else setPhase(1);
            }}
          >
            {t('wizardSkipForNow')}
          </button>
          {showSkipWarn && (
            <p className="wizard-step__warn" role="status">
              {t('wizardSkipWarn')}
              <button
                type="button"
                className="app__btn app__btn--secondary"
                onClick={() => {
                  onSkipBusiness();
                  if (kind === 'business') onClose();
                  else setPhase(1);
                }}
              >
                {t('wizardSkipAnyway')}
              </button>
            </p>
          )}

          <h3 className="wizard-step__subhead">{t('wizardPermanentGlossary')}</h3>
          <p className="wizard-step__hint">{t('wizardPermanentGlossaryHint')}</p>
          <div className="wizard-step__row">
            <input
              className="app__glossary-input"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              placeholder={t('wizardGlossaryTerm')}
              disabled={disabled}
            />
            <input
              className="app__glossary-input"
              value={newMeaning}
              onChange={(e) => setNewMeaning(e.target.value)}
              placeholder={t('wizardGlossaryMeaning')}
              disabled={disabled}
            />
            <button type="button" className="app__glossary-btn app__glossary-btn--add" onClick={addGlossary} disabled={disabled}>
              {t('wizardAdd')}
            </button>
          </div>
          <ul className="wizard-step__list">
            {glossary.map((entry) => (
              <li key={entry.id}>
                {editingGlossaryId === entry.id ? (
                  <>
                    <input
                      className="app__glossary-input"
                      value={entry.term}
                      onChange={(e) =>
                        onGlossaryChange(glossary.map((g) => (g.id === entry.id ? { ...g, term: e.target.value } : g)))
                      }
                    />
                    <input
                      className="app__glossary-input"
                      value={entry.meaning}
                      onChange={(e) =>
                        onGlossaryChange(glossary.map((g) => (g.id === entry.id ? { ...g, meaning: e.target.value } : g)))
                      }
                    />
                    <button type="button" onClick={() => setEditingGlossaryId(null)}>
                      {t('wizardDone')}
                    </button>
                  </>
                ) : (
                  <>
                    <span>
                      {entry.term} = {entry.meaning}
                    </span>
                    <button type="button" onClick={() => setEditingGlossaryId(entry.id)}>
                      {t('wizardEdit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onGlossaryChange(glossary.filter((g) => g.id !== entry.id))}
                    >
                      {t('delete')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {phase === 1 && (
        <div className="wizard-step" data-testid="wizard-step-1">
          <label className="wizard-step__label" htmlFor="wizard-subject">
            {t('wizardStep1Field')}
          </label>
          <input
            id="wizard-subject"
            className="wizard-step__input"
            data-testid="wizard-subject"
            value={meetingTitle}
            disabled={disabled}
            onChange={(e) => onMeetingTitleChange(e.target.value)}
          />
          {recentSubjects.length > 0 && (
            <div className="wizard-step__chips">
              <span>{t('wizardRecentSubjects')}</span>
              {recentSubjects.map((subject) => (
                <button
                  key={subject}
                  type="button"
                  className="wizard-step__chip"
                  onClick={() => onMeetingTitleChange(subject)}
                >
                  {subject}
                </button>
              ))}
            </div>
          )}
          {onListenModeChange && onMeetingLinkChange && (
            <ListenChoice
              allowShare={isOwner}
              mode={listenMode}
              link={meetingLink}
              disabled={disabled}
              onModeChange={onListenModeChange}
              onLinkChange={onMeetingLinkChange}
            />
          )}
        </div>
      )}

      {phase === 2 && (
        <div className="wizard-step" data-testid="wizard-step-2">
          <label className="wizard-step__label" htmlFor="wizard-briefing">
            {t('wizardStep2Field')}
          </label>
          <textarea
            id="wizard-briefing"
            className="wizard-step__textarea"
            data-testid="wizard-briefing"
            value={profile.briefing}
            disabled={disabled}
            onChange={(e) => onBriefingChange(e.target.value)}
            rows={6}
            placeholder={t('wizardStep2Hint')}
          />
          <p className="wizard-step__counter">{t('wizardWordCount', { count: briefingWords, max: 1000 })}</p>
          <label className="wizard-step__tick">
            <input
              type="checkbox"
              data-testid="wizard-nothing-special"
              checked={nothingSpecial}
              onChange={(e) => onNothingSpecialChange(e.target.checked)}
            />
            <span>{t('wizardNothingSpecial')}</span>
          </label>
        </div>
      )}

      {phase === 3 && (
        <div className="wizard-step" data-testid="wizard-step-3">
          <div className="wizard-step__ways">
            <button type="button" className="app__btn app__btn--secondary" onClick={() => setShowInvite((v) => !v)}>
              {t('wizardWayInvite')}
            </button>
            <button type="button" className="app__btn app__btn--secondary" onClick={() => setShowCalendar((v) => !v)}>
              {t('wizardWayCalendar')}
            </button>
          </div>
          {showInvite && <InviteHelpContent />}
          {showCalendar && (
            <CalendarImport
              disabled={disabled}
              isSignedIn={Boolean(userId)}
              userEmail={userEmail}
              activeProfileName={profile.name}
              onApply={(res) => {
                onCalendarApply(res);
                setShowCalendar(false);
              }}
            />
          )}
          <PeopleCombo
            directory={peopleDirectory}
            selected={selected}
            disabled={disabled}
            onDirectoryChange={onPeopleDirectoryChange}
            onSelectedChange={(people) => {
              onSelectedPeopleChange(people);
              onJustMeChange(false);
            }}
          />
          <label className="wizard-step__tick">
            <input
              type="checkbox"
              data-testid="wizard-just-me"
              checked={justMe}
              onChange={(e) => onJustMeChange(e.target.checked)}
            />
            <span>{t('wizardJustMe')}</span>
          </label>
        </div>
      )}
    </WizardShell>
  );
}

export function applyCalendarToProfile(
  profile: ScenarioProfile,
  res: CalendarImportResult,
): { profile: ScenarioProfile; title: string } {
  const incoming: DirectoryEntry[] = [
    ...res.people,
    ...(res.companiesLine
      ? [{ id: 0, name: res.companiesLine, category: 'place' as const, active: true }]
      : []),
  ];
  return {
    title: res.title,
    profile: {
      ...profile,
      directory: dedupeAndMergeDirectory(profile.directory ?? [], incoming),
      briefing: res.agenda || profile.briefing,
      ...(res.joinUrl ? { joinUrl: res.joinUrl } : {}),
    },
  };
}

export function saveImportedPeopleToDirectory(
  directory: PersonRecord[],
  incoming: DirectoryEntry[],
): { directory: PersonRecord[]; selected: PersonRecord[] } {
  let next = [...directory];
  const selected: PersonRecord[] = [];
  for (const entry of incoming) {
    if (entry.category !== 'person' || !entry.name.trim()) continue;
    const existing = next.find(
      (p) =>
        (entry.email && p.email && p.email.toLowerCase() === entry.email.toLowerCase()) ||
        p.name.trim().toLowerCase() === entry.name.trim().toLowerCase(),
    );
    const person = existing
      ? makePerson({
          ...existing,
          burmeseName: existing.burmeseName || entry.burmeseName,
          email: existing.email || entry.email,
          position: existing.position,
        })
      : makePerson({
          name: entry.name,
          position: (entry.notes ?? '').trim() || PLACEHOLDER_POSITION,
          burmeseName: entry.burmeseName,
          email: entry.email,
        });
    next = upsertPersonInDirectory(next, person);
    selected.push(person);
  }
  return { directory: next, selected };
}

export { applySelectedPeopleToProfile };
