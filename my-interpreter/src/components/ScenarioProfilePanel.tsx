import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { readUserPref, writeUserPref } from '../lib/userLocalPrefs';
import {
  buildEmptyProfile,
  buildExampleProfile,
  EXAMPLE_BRIEFING,
  EXAMPLE_MEETING_SUBJECT,
  EXAMPLE_PROFILE_ID,
  EXAMPLE_PROFILE_NAME,
  PREP_TUTORIAL_STEPS,
} from '../lib/exampleProfile';
import { PrepTutorial, WhyPrepareCard } from './PrepTutorial';
import { CalendarImport, type CalendarImportResult } from './CalendarImport';
import { dedupeAndMergeDirectory } from '../lib/burmeseNames';
import { fetchBurmeseNames } from '../services/calendarApi';
import type { ScenarioProfile, GlossaryEntry, DirectoryCategory, DirectoryEntry } from '../types';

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
}

export function ScenarioProfilePanel({
  userId,
  userEmail,
  profiles,
  activeProfileId,
  disabled,
  useGlossaryAndBriefing,
  onUseGlossaryAndBriefingChange,
  onProfilesChange,
  onActiveProfileIdChange,
  meetingTitle,
  onMeetingTitleChange,
  onMeetingTitleBlur,
  modalOpen: controlledModalOpen,
  onModalOpenChange,
  tutorialRequestSeq = 0,
}: Props) {
  const { t } = useI18n();
  const [editingGlossaryId, setEditingGlossaryId] = useState<number | null>(null);
  const [internalModalOpen, setInternalModalOpen] = useState(false);
  const [newDirName, setNewDirName] = useState('');
  const [newDirCat, setNewDirCat] = useState<DirectoryCategory>('person');
  const [newDirNotes, setNewDirNotes] = useState('');
  const [newDirEmail, setNewDirEmail] = useState('');

  const [tutorialActive, setTutorialActive] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [showFieldHints, setShowFieldHints] = useState(false);
  const [addingBurmese, setAddingBurmese] = useState(false);

  const modalOpen = controlledModalOpen !== undefined ? controlledModalOpen : internalModalOpen;
  const setModalOpen = (next: boolean) => {
    if (controlledModalOpen === undefined) setInternalModalOpen(next);
    onModalOpenChange?.(next);
  };

  const preTutorialRef = useRef<{
    activeProfileId: string;
    meetingTitle: string;
  } | null>(null);
  const lastTutSeqRef = useRef(0);
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const directory = activeProfile.directory ?? [];
  const activeDirCount = directory.filter((d) => d.active).length;

  function applyExampleUpToStep(stepIdx: number) {
    const full = buildExampleProfile();
    const existing = profilesRef.current;
    const baseProfile: ScenarioProfile = {
      id: EXAMPLE_PROFILE_ID,
      name: stepIdx >= 0 ? EXAMPLE_PROFILE_NAME : 'New profile',
      directory: [
        ...(stepIdx >= 1 ? (full.directory ?? []).filter((d) => d.category === 'person') : []),
        ...(stepIdx >= 2 ? (full.directory ?? []).filter((d) => d.category !== 'person') : []),
      ],
      glossary: stepIdx >= 3 ? full.glossary : [],
      briefing: stepIdx >= 4 ? EXAMPLE_BRIEFING : '',
      createdAt: existing.find((p) => p.id === EXAMPLE_PROFILE_ID)?.createdAt ?? Date.now(),
    };

    const hasExample = existing.some((p) => p.id === EXAMPLE_PROFILE_ID);
    const nextProfiles = hasExample
      ? existing.map((p) => (p.id === EXAMPLE_PROFILE_ID ? baseProfile : p))
      : [...existing, baseProfile];

    onProfilesChange(nextProfiles);
    onActiveProfileIdChange(EXAMPLE_PROFILE_ID);
    if (stepIdx >= 4) {
      onMeetingTitleChange(EXAMPLE_MEETING_SUBJECT);
    }
    if (stepIdx >= 5) {
      onUseGlossaryAndBriefingChange(true);
    }
  }

  function startTutorial() {
    preTutorialRef.current = {
      activeProfileId,
      meetingTitle,
    };
    setShowFieldHints(false);
    writeUserPref(userId, PREP_TUTORIAL_SEEN_PREF, '1');
    setTutorialStep(0);
    setTutorialActive(true);
    setModalOpen(true);
    applyExampleUpToStep(0);
  }

  function handleTutorialStepChange(nextIdx: number) {
    const clamped = Math.max(0, Math.min(nextIdx, PREP_TUTORIAL_STEPS.length - 1));
    const stepCfg = PREP_TUTORIAL_STEPS[clamped];
    setTutorialStep(clamped);
    applyExampleUpToStep(clamped);
    setModalOpen(stepCfg.requiresModalOpen);
  }

  function handleNowDoYourOwn() {
    const cleaned = profilesRef.current.filter((p) => p.id !== EXAMPLE_PROFILE_ID);
    const empty = buildEmptyProfile('My meeting');
    onProfilesChange([...cleaned, empty]);
    onActiveProfileIdChange(empty.id);
    if (meetingTitle === EXAMPLE_MEETING_SUBJECT) {
      onMeetingTitleChange('');
    }
    setTutorialActive(false);
    setShowFieldHints(true);
    setModalOpen(true);
  }

  function handleKeepExample() {
    applyExampleUpToStep(PREP_TUTORIAL_STEPS.length - 1);
    setTutorialActive(false);
    setModalOpen(false);
  }

  function handleClearExample() {
    const remaining = profilesRef.current.filter((p) => p.id !== EXAMPLE_PROFILE_ID);
    if (remaining.length === 0) {
      const fallback = buildEmptyProfile('Default');
      onProfilesChange([fallback]);
      onActiveProfileIdChange(fallback.id);
    } else {
      onProfilesChange(remaining);
      const prevId = preTutorialRef.current?.activeProfileId;
      const restoreId =
        prevId && remaining.some((p) => p.id === prevId) ? prevId : remaining[0].id;
      onActiveProfileIdChange(restoreId);
    }
    if (meetingTitle === EXAMPLE_MEETING_SUBJECT) {
      onMeetingTitleChange(preTutorialRef.current?.meetingTitle ?? '');
    }
    setTutorialActive(false);
    setModalOpen(false);
  }

  // Trigger tutorial when requested externally (e.g. from FirstRunGuide / Help)
  useEffect(() => {
    if (tutorialRequestSeq > 0 && tutorialRequestSeq !== lastTutSeqRef.current) {
      lastTutSeqRef.current = tutorialRequestSeq;
      startTutorial();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutorialRequestSeq]);

  // Auto-open tutorial the first time the user opens the prep modal
  useEffect(() => {
    if (modalOpen && !tutorialActive && readUserPref(userId, PREP_TUTORIAL_SEEN_PREF) !== '1') {
      startTutorial();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen]);

  function openModal() {
    setModalOpen(true);
  }

  function updateActiveProfile(patch: Partial<ScenarioProfile>) {
    onProfilesChange(profiles.map((p) => (p.id === activeProfile.id ? { ...p, ...patch } : p)));
  }

  function addProfile() {
    const id = `profile-${Date.now()}`;
    const newProfile: ScenarioProfile = {
      id,
      name: 'New profile',
      briefing: '',
      glossary: [],
      createdAt: Date.now(),
    };
    onProfilesChange([...profiles, newProfile]);
    onActiveProfileIdChange(id);
    setEditingGlossaryId(null);
  }

  function duplicateProfile() {
    const id = `profile-${Date.now()}`;
    const dup: ScenarioProfile = {
      ...activeProfile,
      id,
      name: `Copy of ${activeProfile.name}`,
      createdAt: Date.now(),
    };
    onProfilesChange([...profiles, dup]);
    onActiveProfileIdChange(id);
  }

  function deleteProfile() {
    if (profiles.length <= 1) return;
    if (!window.confirm(`Delete profile "${activeProfile.name}"? This cannot be undone.`)) return;
    const remaining = profiles.filter((p) => p.id !== activeProfile.id);
    onProfilesChange(remaining);
    onActiveProfileIdChange(remaining[0].id);
    setEditingGlossaryId(null);
  }

  function updateGlossaryEntry(id: number, patch: Partial<GlossaryEntry>) {
    updateActiveProfile({
      glossary: activeProfile.glossary.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });
  }

  function addGlossaryEntry() {
    const id = Date.now();
    updateActiveProfile({ glossary: [...activeProfile.glossary, { id, term: '', meaning: '' }] });
    setEditingGlossaryId(id);
  }

  function deleteGlossaryEntry(id: number) {
    updateActiveProfile({ glossary: activeProfile.glossary.filter((e) => e.id !== id) });
    if (editingGlossaryId === id) setEditingGlossaryId(null);
  }

  function addDirectoryEntry() {
    const name = newDirName.trim();
    if (!name) return;
    const email = newDirCat === 'person' ? newDirEmail.trim() || undefined : undefined;
    const entry: DirectoryEntry = {
      id: Date.now(),
      name,
      category: newDirCat,
      notes: newDirNotes.trim() || undefined,
      ...(email ? { email } : {}),
      active: true,
    };
    updateActiveProfile({ directory: [...directory, entry] });
    setNewDirName('');
    setNewDirNotes('');
    setNewDirEmail('');
  }

  function toggleDirectoryEntry(id: number, active: boolean) {
    updateActiveProfile({
      directory: directory.map((d) => (d.id === id ? { ...d, active } : d)),
    });
  }

  function setAllDirectoryActive(active: boolean) {
    updateActiveProfile({
      directory: directory.map((d) => ({ ...d, active })),
    });
  }

  function deleteDirectoryEntry(id: number) {
    updateActiveProfile({ directory: directory.filter((d) => d.id !== id) });
  }

  async function handleAddBurmeseSpellings() {
    const people = directory.filter((d) => d.category === 'person' && d.name.trim() && !d.burmeseName?.trim());
    if (!people.length || !userId) return;
    setAddingBurmese(true);
    try {
      const res = await fetchBurmeseNames(people.slice(0, 60).map((p) => p.name));
      const map = new Map<number, string>();
      people.slice(0, 60).forEach((p, idx) => {
        const my = res.items[idx]?.burmese?.trim();
        if (my) map.set(p.id, my);
      });
      if (map.size > 0) {
        updateActiveProfile({
          directory: directory.map((d) => (map.has(d.id) ? { ...d, burmeseName: map.get(d.id) } : d)),
        });
      }
    } catch {
      /* ignore if offline or unconfigured */
    } finally {
      setAddingBurmese(false);
    }
  }

  function handleCalendarApply(res: CalendarImportResult) {
    const incoming: DirectoryEntry[] = [
      ...res.people,
      ...(res.companiesLine
        ? [{ id: 0, name: res.companiesLine, category: 'place' as const, active: true }]
        : []),
    ];

    if (res.targetMode === 'new') {
      const newProfile: ScenarioProfile = {
        id: `cal-${Date.now()}`,
        name: res.title.slice(0, 60) || 'Calendar meeting',
        briefing: res.agenda,
        glossary: [],
        directory: dedupeAndMergeDirectory([], incoming),
        ...(res.joinUrl ? { joinUrl: res.joinUrl } : {}),
        createdAt: Date.now(),
      };
      onProfilesChange([...profiles, newProfile]);
      onActiveProfileIdChange(newProfile.id);
    } else {
      const mergedDir = dedupeAndMergeDirectory(directory, incoming);
      updateActiveProfile({
        directory: mergedDir,
        briefing: res.agenda || activeProfile.briefing,
        ...(res.joinUrl ? { joinUrl: res.joinUrl } : {}),
      });
    }
    if (res.title) onMeetingTitleChange(res.title);
    onUseGlossaryAndBriefingChange(true);
  }

  return (
    <>
      <div className="app__context-card">
        <div className="app__context-card-head">
          <span className="app__context-card-title">
            {meetingTitle.trim() || activeProfile.name}
          </span>
          <span className="app__context-card-stats">
            {activeDirCount}/{directory.length} attendees · {activeProfile.glossary.length} glossary
          </span>
        </div>
        <label
          className="app__glossary-use-toggle"
          data-prep-target="context-toggle"
          title="Turn off for casual conversations so the interpreter does not use profile context."
        >
          <input
            type="checkbox"
            checked={useGlossaryAndBriefing}
            onChange={(e) => onUseGlossaryAndBriefingChange(e.target.checked)}
          />
          <span>Use meeting &amp; glossary context</span>
        </label>
        <button
          type="button"
          className="app__btn app__btn--secondary app__context-open-btn"
          onClick={openModal}
          disabled={disabled}
        >
          Prepare meeting (subject, attendees &amp; glossary)
        </button>
      </div>

      {modalOpen && (
        <div
          className="app__modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !tutorialActive) setModalOpen(false);
          }}
        >
          <div className="scenario-modal" role="dialog" aria-modal="true" aria-label="Meeting profile editor">
            <div className="booking-panel__header">
              <div>
                <h2 style={{ margin: 0 }}>Meeting profile — glossary, attendees &amp; briefing</h2>
                <p className="booking-panel__hint" style={{ margin: '0.2rem 0 0' }}>
                  Saved to your account only. Changes save automatically.
                </p>
              </div>
              <div className="scenario-modal__header-actions">
                <button
                  type="button"
                  className="app__btn app__btn--secondary app__account-btn"
                  onClick={startTutorial}
                  disabled={disabled}
                >
                  {t('prepTutReopenBtn')}
                </button>
                <button
                  type="button"
                  className="booking-panel__close"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
            </div>

            <WhyPrepareCard variant="modal" />

            <CalendarImport
              disabled={disabled}
              isSignedIn={Boolean(userId)}
              userEmail={userEmail}
              activeProfileName={activeProfile.name}
              onApply={handleCalendarApply}
            />

            {showFieldHints && (
              <div className="scenario-modal__banner scenario-modal__banner--own" role="status">
                <span>{t('prepOwnModeBanner')}</span>
              </div>
            )}

            {activeProfile.id === EXAMPLE_PROFILE_ID && !tutorialActive && (
              <div className="scenario-modal__banner scenario-modal__banner--example" role="status">
                <span>{t('prepExampleBanner')}</span>
                <div className="scenario-modal__banner-actions">
                  <button
                    type="button"
                    className="app__glossary-btn app__glossary-btn--save"
                    onClick={handleKeepExample}
                  >
                    {t('prepTutKeepExample')}
                  </button>
                  <button
                    type="button"
                    className="app__glossary-btn app__glossary-btn--delete"
                    onClick={handleClearExample}
                  >
                    {t('prepTutClearExample')}
                  </button>
                </div>
              </div>
            )}

            <div className="scenario-modal__top-bar">
              <div className="app__profile-selector">
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`app__profile-tab${p.id === activeProfile.id ? ' app__profile-tab--active' : ''}`}
                    onClick={() => {
                      onActiveProfileIdChange(p.id);
                      setEditingGlossaryId(null);
                    }}
                    disabled={disabled}
                  >
                    {p.name}
                  </button>
                ))}
                <button
                  type="button"
                  className="app__profile-tab app__profile-tab--add"
                  onClick={addProfile}
                  disabled={disabled}
                  title="Add new profile"
                >
                  + New profile
                </button>
              </div>

              <div className="app__profile-name-row" data-prep-target="profile-name">
                {showFieldHints && (
                  <span className="prep-field-hint-badge" title={t('prepOwnHint1')}>
                    1
                  </span>
                )}
                <input
                  className="app__glossary-input app__profile-name-input"
                  value={activeProfile.name}
                  onChange={(e) => updateActiveProfile({ name: e.target.value })}
                  disabled={disabled}
                  placeholder="Profile name"
                  aria-label="Profile name"
                />
                <button
                  type="button"
                  className="app__glossary-btn app__glossary-btn--edit"
                  onClick={duplicateProfile}
                  disabled={disabled}
                >
                  Duplicate
                </button>
                {profiles.length > 1 && (
                  <button
                    type="button"
                    className="app__glossary-btn app__glossary-btn--delete"
                    onClick={deleteProfile}
                    disabled={disabled}
                  >
                    Delete
                  </button>
                )}
              </div>
              <p className="prep-help-line">{t('prepHelpReuseTip')}</p>
            </div>

            <div className="scenario-modal__grid">
              <div className="scenario-modal__col">
                <div className="scenario-modal__section" data-prep-target="people">
                  <div className="scenario-modal__section-head">
                    <h3>
                      {showFieldHints && (
                        <span className="prep-field-hint-badge" title={t('prepOwnHint2')}>
                          2
                        </span>
                      )}
                      {showFieldHints && (
                        <span className="prep-field-hint-badge" title={t('prepOwnHint3')}>
                          3
                        </span>
                      )}
                      People, places &amp; branches ({activeDirCount}/{directory.length} active)
                    </h3>
                    {directory.length > 0 && (
                      <div className="app__directory-bulk">
                        {userId && directory.some((d) => d.category === 'person' && !d.burmeseName?.trim()) && (
                          <button
                            type="button"
                            className="app__glossary-btn app__glossary-btn--add"
                            onClick={() => void handleAddBurmeseSpellings()}
                            disabled={disabled || addingBurmese}
                          >
                            {addingBurmese ? t('calAddingBurmese') : t('calAddBurmeseBtn')}
                          </button>
                        )}
                        <button
                          type="button"
                          className="app__glossary-btn app__glossary-btn--edit"
                          onClick={() => setAllDirectoryActive(true)}
                          disabled={disabled}
                        >
                          Tick all
                        </button>
                        <button
                          type="button"
                          className="app__glossary-btn app__glossary-btn--cancel"
                          onClick={() => setAllDirectoryActive(false)}
                          disabled={disabled}
                        >
                          Untick all
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="app__context-hint">
                    Tick who is attending today (plus places &amp; branches) so names are spelled right.
                  </p>
                  <div className="app__directory-box" data-prep-target="places">
                    <div className="app__directory-add">
                      <input
                        className="app__glossary-input"
                        value={newDirName}
                        onChange={(e) => setNewDirName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addDirectoryEntry();
                          }
                        }}
                        placeholder="Name (person, place, or branch)"
                        disabled={disabled}
                      />
                      <select
                        className="app__directory-select"
                        value={newDirCat}
                        onChange={(e) => setNewDirCat(e.target.value as DirectoryCategory)}
                        disabled={disabled}
                        aria-label="Category"
                      >
                        <option value="person">Person</option>
                        <option value="place">Place</option>
                        <option value="branch">Branch</option>
                      </select>
                      <input
                        className="app__glossary-input"
                        value={newDirNotes}
                        onChange={(e) => setNewDirNotes(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addDirectoryEntry();
                          }
                        }}
                        placeholder="Role / relationship (optional)"
                        disabled={disabled}
                      />
                      {newDirCat === 'person' && (
                        <input
                          type="email"
                          className="app__glossary-input"
                          value={newDirEmail}
                          onChange={(e) => setNewDirEmail(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addDirectoryEntry();
                            }
                          }}
                          placeholder="Email (optional, for sending minutes)"
                          aria-label="Attendee email (optional)"
                          disabled={disabled}
                        />
                      )}
                      <button
                        type="button"
                        className="app__glossary-btn app__glossary-btn--add"
                        onClick={addDirectoryEntry}
                        disabled={disabled || !newDirName.trim()}
                      >
                        Add
                      </button>
                    </div>
                    {directory.length > 0 && (
                      <ul className="app__directory-list app__directory-list--modal">
                        {directory.map((entry) => (
                          <li key={entry.id} className="app__directory-item">
                            <label className="app__directory-check">
                              <input
                                type="checkbox"
                                checked={entry.active}
                                onChange={(e) => toggleDirectoryEntry(entry.id, e.target.checked)}
                                disabled={disabled}
                              />
                              <span className="app__directory-name">{entry.name}</span>
                              {entry.burmeseName && (
                                <span className="app__directory-notes">({entry.burmeseName})</span>
                              )}
                              <span className="app__directory-cat">{entry.category}</span>
                              {entry.notes && (
                                <span className="app__directory-notes">· {entry.notes}</span>
                              )}
                              {entry.email && (
                                <span className="app__directory-notes">· {entry.email}</span>
                              )}
                            </label>
                            <button
                              type="button"
                              className="app__glossary-btn app__glossary-btn--delete"
                              onClick={() => deleteDirectoryEntry(entry.id)}
                              disabled={disabled}
                              aria-label={`Delete ${entry.name}`}
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <p className="prep-help-line">{t('prepHelpPeopleExample')}</p>
                  <p className="prep-help-line">{t('prepHelpPeopleNameTip')}</p>
                </div>

                <div className="scenario-modal__section" data-prep-target="glossary">
                  <div className="scenario-modal__section-head">
                    <h3>
                      {showFieldHints && (
                        <span className="prep-field-hint-badge" title={t('prepOwnHint4')}>
                          4
                        </span>
                      )}
                      Glossary ({activeProfile.glossary.length})
                    </h3>
                    <button
                      type="button"
                      className="app__glossary-btn app__glossary-btn--add"
                      onClick={addGlossaryEntry}
                      disabled={disabled}
                    >
                      + Add entry
                    </button>
                  </div>
                  <p className="app__context-hint">Acronyms, technical terms, and company jargon.</p>
                  <div className="app__glossary-list app__glossary-list--modal">
                    {activeProfile.glossary.map((entry) => (
                      <div key={entry.id} className="app__glossary-row">
                        {editingGlossaryId === entry.id ? (
                          <>
                            <input
                              className="app__glossary-input"
                              value={entry.term}
                              onChange={(e) => updateGlossaryEntry(entry.id, { term: e.target.value })}
                              placeholder="Term / acronym"
                              disabled={disabled}
                            />
                            <input
                              className="app__glossary-input"
                              value={entry.meaning}
                              onChange={(e) =>
                                updateGlossaryEntry(entry.id, { meaning: e.target.value })
                              }
                              placeholder="Meaning"
                              disabled={disabled}
                            />
                            <button
                              type="button"
                              className="app__glossary-btn app__glossary-btn--save"
                              onClick={() => setEditingGlossaryId(null)}
                            >
                              Done
                            </button>
                            <button
                              type="button"
                              className="app__glossary-btn app__glossary-btn--cancel"
                              onClick={() => {
                                setEditingGlossaryId(null);
                                if (!entry.term.trim() && !entry.meaning.trim()) {
                                  deleteGlossaryEntry(entry.id);
                                }
                              }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="app__glossary-term">{entry.term || '(term)'}</span>
                            <span className="app__glossary-meaning">{entry.meaning || '(meaning)'}</span>
                            <button
                              type="button"
                              className="app__glossary-btn app__glossary-btn--edit"
                              onClick={() => setEditingGlossaryId(entry.id)}
                              aria-label="Edit entry"
                              disabled={disabled}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="app__glossary-btn app__glossary-btn--delete"
                              onClick={() => deleteGlossaryEntry(entry.id)}
                              aria-label="Delete entry"
                              disabled={disabled}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <p className="prep-help-line">{t('prepHelpGlossaryExample')}</p>
                </div>
              </div>

              <div className="scenario-modal__col" data-prep-target="subject-briefing">
                <div className="scenario-modal__section">
                  <h3>
                    {showFieldHints && (
                      <span className="prep-field-hint-badge" title={t('prepOwnHint5')}>
                        5
                      </span>
                    )}
                    This meeting — subject
                  </h3>
                  <input
                    type="text"
                    className="scenario-modal__subject-input"
                    value={meetingTitle}
                    onChange={(e) => onMeetingTitleChange(e.target.value)}
                    onBlur={onMeetingTitleBlur}
                    placeholder="e.g. Weekly ops sync (optional)"
                    disabled={disabled}
                  />
                  <p className="prep-help-line">{t('prepHelpSubjectExample')}</p>
                  {activeProfile.joinUrl && (
                    <div className="cal-import__join-link">
                      <span>{t('calJoinLink')}: </span>
                      <a href={activeProfile.joinUrl} target="_blank" rel="noopener noreferrer">
                        {activeProfile.joinUrl}
                      </a>
                    </div>
                  )}
                </div>
                <div className="scenario-modal__section scenario-modal__section--grow">
                  <h3>Meeting briefing</h3>
                  <p className="app__context-hint">
                    Company context, agenda, and topics for this meeting.
                  </p>
                  <textarea
                    className="app__context-input scenario-modal__briefing"
                    value={activeProfile.briefing}
                    onChange={(e) => updateActiveProfile({ briefing: e.target.value })}
                    placeholder="Add meeting context, agenda, key topics..."
                    disabled={disabled}
                  />
                  <p className="prep-help-line">{t('prepHelpBriefingExample')}</p>
                </div>
              </div>
            </div>

            <div className="scenario-modal__footer">
              <button
                type="button"
                className="app__btn app__btn--start app__btn--compact"
                onClick={() => setModalOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <PrepTutorial
        active={tutorialActive}
        stepIndex={tutorialStep}
        onStepChange={handleTutorialStepChange}
        onNowDoYourOwn={handleNowDoYourOwn}
        onKeepExample={handleKeepExample}
        onClearExample={handleClearExample}
        onClose={() => setTutorialActive(false)}
      />
    </>
  );
}
