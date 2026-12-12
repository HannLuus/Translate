import { useState } from 'react';
import type { ScenarioProfile, GlossaryEntry, DirectoryCategory, DirectoryEntry } from '../types';

interface Props {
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
}

export function ScenarioProfilePanel({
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
}: Props) {
  const [editingGlossaryId, setEditingGlossaryId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [newDirName, setNewDirName] = useState('');
  const [newDirCat, setNewDirCat] = useState<DirectoryCategory>('person');
  const [newDirNotes, setNewDirNotes] = useState('');

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const directory = activeProfile.directory ?? [];
  const activeDirCount = directory.filter((d) => d.active).length;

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
    const entry: DirectoryEntry = {
      id: Date.now(),
      name,
      category: newDirCat,
      notes: newDirNotes.trim() || undefined,
      active: true,
    };
    updateActiveProfile({ directory: [...directory, entry] });
    setNewDirName('');
    setNewDirNotes('');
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
          onClick={() => setModalOpen(true)}
          disabled={disabled}
        >
          Prepare meeting (subject, attendees &amp; glossary)
        </button>
      </div>

      {modalOpen && (
        <div
          className="app__modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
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
              <button
                type="button"
                className="booking-panel__close"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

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

              <div className="app__profile-name-row">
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
            </div>

            <div className="scenario-modal__grid">
              <div className="scenario-modal__col">
                <div className="scenario-modal__section">
                  <div className="scenario-modal__section-head">
                    <h3>People, places &amp; branches ({activeDirCount}/{directory.length} active)</h3>
                    {directory.length > 0 && (
                      <div className="app__directory-bulk">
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
                  <div className="app__directory-box">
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
                              <span className="app__directory-cat">{entry.category}</span>
                              {entry.notes && (
                                <span className="app__directory-notes">· {entry.notes}</span>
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
                </div>

                <div className="scenario-modal__section">
                  <div className="scenario-modal__section-head">
                    <h3>Glossary ({activeProfile.glossary.length})</h3>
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
                </div>
              </div>

              <div className="scenario-modal__col">
                <div className="scenario-modal__section">
                  <h3>This meeting — subject</h3>
                  <input
                    type="text"
                    className="scenario-modal__subject-input"
                    value={meetingTitle}
                    onChange={(e) => onMeetingTitleChange(e.target.value)}
                    onBlur={onMeetingTitleBlur}
                    placeholder="e.g. Weekly ops sync (optional)"
                    disabled={disabled}
                  />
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
    </>
  );
}
