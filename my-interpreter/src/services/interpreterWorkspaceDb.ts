import { supabase } from '../lib/supabase';
import { migrateAccountPeopleAndGlossary, PEOPLE_MIGRATED_PREF } from '../lib/peopleDirectory';
import { readUserPref, writeUserPref } from '../lib/userLocalPrefs';
import type { GlossaryEntry, PersonRecord, ScenarioProfile } from '../types';

export type InterpreterWorkspaceRow = {
  scenario_profiles: ScenarioProfile[];
  active_scenario_id: string | null;
  use_glossary_briefing: boolean;
  people_directory: PersonRecord[];
  permanent_glossary: GlossaryEntry[];
};

const LEGACY_PROFILES_KEY = 'interpreter-scenario-profiles';
const LEGACY_ACTIVE_KEY = 'interpreter-active-profile-id';
const LEGACY_BRIEFING_KEY = 'interpreter-meeting-context';
const LEGACY_GLOSSARY_KEY = 'interpreter-permanent-glossary';
const LEGACY_USE_GLOSSARY_KEY = 'interpreter-use-glossary-briefing';
const LEGACY_IMPORTED_FOR_KEY = 'interpreter-legacy-imported-for';

const WORKSPACE_SELECT =
  'scenario_profiles,active_scenario_id,use_glossary_briefing,people_directory,permanent_glossary';
const WORKSPACE_SELECT_LEGACY = 'scenario_profiles,active_scenario_id,use_glossary_briefing';

function defaultProfiles(): ScenarioProfile[] {
  return [
    {
      id: 'profile-default',
      name: 'My scenario',
      briefing: '',
      glossary: [],
      createdAt: Date.now(),
    },
  ];
}

function asPeople(raw: unknown): PersonRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is PersonRecord => Boolean(p && typeof p === 'object' && typeof (p as PersonRecord).name === 'string'));
}

function asGlossary(raw: unknown): GlossaryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is GlossaryEntry => Boolean(e && typeof e === 'object' && typeof (e as GlossaryEntry).term === 'string'))
    .map((e) => ({
      id: typeof e.id === 'number' ? e.id : Date.now() + Math.random(),
      term: e.term.trim(),
      meaning: typeof e.meaning === 'string' ? e.meaning.trim() : '',
    }));
}

function parseLegacyGlossary(raw: string): GlossaryEntry[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((e) => e && typeof e.term === 'string' && typeof e.meaning === 'string')) {
      return parsed.map((e) => ({
        id: e.id ?? Date.now() + Math.random(),
        term: e.term.trim(),
        meaning: e.meaning.trim(),
      }));
    }
  } catch {
    /* fall through */
  }
  const entries: GlossaryEntry[] = [];
  const lines = raw.split(/[\n,;]/).map((s) => s.trim()).filter(Boolean);
  for (const line of lines) {
    const match = line.match(/^(.+?)\s*[=:]\s*(.+)$/);
    if (match) entries.push({ id: Date.now() + Math.random(), term: match[1].trim(), meaning: match[2].trim() });
  }
  return entries;
}

function emptyWorkspace(): InterpreterWorkspaceRow {
  return {
    scenario_profiles: defaultProfiles(),
    active_scenario_id: 'profile-default',
    use_glossary_briefing: true,
    people_directory: [],
    permanent_glossary: [],
  };
}

function applyMigration(userId: string, row: InterpreterWorkspaceRow): InterpreterWorkspaceRow {
  const already = readUserPref(userId, PEOPLE_MIGRATED_PREF) === '1';
  const migrated = migrateAccountPeopleAndGlossary({
    profiles: row.scenario_profiles,
    peopleDirectory: row.people_directory,
    permanentGlossary: row.permanent_glossary,
    alreadyMigrated: already,
  });
  return {
    ...row,
    people_directory: migrated.peopleDirectory,
    permanent_glossary: migrated.permanentGlossary,
  };
}

/** One-time import from old browser-global keys (pre sign-in). Only for the signed-in user. */
export function readLegacyWorkspaceFromLocalStorage(): InterpreterWorkspaceRow | null {
  const stored = localStorage.getItem(LEGACY_PROFILES_KEY);
  let profiles: ScenarioProfile[] = [];
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) profiles = parsed as ScenarioProfile[];
    } catch {
      profiles = [];
    }
  }
  if (profiles.length === 0) {
    const oldBriefing = localStorage.getItem(LEGACY_BRIEFING_KEY) ?? '';
    const oldGlossaryRaw = localStorage.getItem(LEGACY_GLOSSARY_KEY);
    const oldGlossary = oldGlossaryRaw ? parseLegacyGlossary(oldGlossaryRaw) : [];
    if (!oldBriefing.trim() && oldGlossary.length === 0) return null;
    profiles = [
      {
        id: 'profile-default',
        name: 'My Default',
        briefing: oldBriefing,
        glossary: oldGlossary,
        createdAt: Date.now(),
      },
    ];
  }
  const active = localStorage.getItem(LEGACY_ACTIVE_KEY);
  const activeId =
    active && profiles.some((p) => p.id === active) ? active : profiles[0]?.id ?? 'profile-default';
  const useStored = localStorage.getItem(LEGACY_USE_GLOSSARY_KEY);
  return {
    scenario_profiles: profiles,
    active_scenario_id: activeId,
    use_glossary_briefing: useStored !== '0',
    people_directory: [],
    permanent_glossary: [],
  };
}

export function clearLegacyWorkspaceLocalStorage(): void {
  localStorage.removeItem(LEGACY_PROFILES_KEY);
  localStorage.removeItem(LEGACY_ACTIVE_KEY);
  localStorage.removeItem(LEGACY_GLOSSARY_KEY);
  localStorage.removeItem(LEGACY_BRIEFING_KEY);
  localStorage.removeItem(LEGACY_USE_GLOSSARY_KEY);
}

function rowFromData(data: Record<string, unknown>): InterpreterWorkspaceRow {
  const profiles = (data.scenario_profiles ?? []) as ScenarioProfile[];
  return {
    scenario_profiles: profiles.length > 0 ? profiles : defaultProfiles(),
    active_scenario_id: (data.active_scenario_id as string | null) ?? profiles[0]?.id ?? 'profile-default',
    use_glossary_briefing: data.use_glossary_briefing !== false,
    people_directory: asPeople(data.people_directory),
    permanent_glossary: asGlossary(data.permanent_glossary),
  };
}

export async function fetchInterpreterWorkspace(userId: string): Promise<InterpreterWorkspaceRow | null> {
  const first = await supabase
    .from('interpreter_workspace')
    .select(WORKSPACE_SELECT)
    .eq('user_id', userId)
    .maybeSingle();
  if (!first.error) {
    if (!first.data) return null;
    return rowFromData(first.data as Record<string, unknown>);
  }

  const fallback = await supabase
    .from('interpreter_workspace')
    .select(WORKSPACE_SELECT_LEGACY)
    .eq('user_id', userId)
    .maybeSingle();
  if (fallback.error) throw fallback.error;
  if (!fallback.data) return null;
  return rowFromData(fallback.data as Record<string, unknown>);
}

export async function upsertInterpreterWorkspace(
  userId: string,
  workspace: InterpreterWorkspaceRow,
): Promise<void> {
  const payload = {
    user_id: userId,
    scenario_profiles: workspace.scenario_profiles,
    active_scenario_id: workspace.active_scenario_id,
    use_glossary_briefing: workspace.use_glossary_briefing,
    people_directory: workspace.people_directory ?? [],
    permanent_glossary: workspace.permanent_glossary ?? [],
  };
  const { error } = await supabase.from('interpreter_workspace').upsert(payload, { onConflict: 'user_id' });
  if (!error) return;

  const { error: legacyError } = await supabase.from('interpreter_workspace').upsert(
    {
      user_id: userId,
      scenario_profiles: workspace.scenario_profiles,
      active_scenario_id: workspace.active_scenario_id,
      use_glossary_briefing: workspace.use_glossary_briefing,
    },
    { onConflict: 'user_id' },
  );
  if (legacyError) throw legacyError;
}

export async function loadWorkspaceForUser(userId: string): Promise<InterpreterWorkspaceRow> {
  const existing = await fetchInterpreterWorkspace(userId);
  if (existing) {
    const migrated = applyMigration(userId, existing);
    const already = readUserPref(userId, PEOPLE_MIGRATED_PREF) === '1';
    if (!already) {
      await upsertInterpreterWorkspace(userId, migrated);
      writeUserPref(userId, PEOPLE_MIGRATED_PREF, '1');
    }
    return migrated;
  }

  const importedFor = localStorage.getItem(LEGACY_IMPORTED_FOR_KEY);
  const legacyRaw = readLegacyWorkspaceFromLocalStorage();
  const mayImportLegacy =
    legacyRaw != null && (importedFor == null || importedFor === userId);
  const base: InterpreterWorkspaceRow = mayImportLegacy ? legacyRaw : emptyWorkspace();
  const workspace = applyMigration(userId, base);

  await upsertInterpreterWorkspace(userId, workspace);
  writeUserPref(userId, PEOPLE_MIGRATED_PREF, '1');
  if (mayImportLegacy) {
    clearLegacyWorkspaceLocalStorage();
    localStorage.setItem(LEGACY_IMPORTED_FOR_KEY, userId);
  }
  return workspace;
}
