import { supabase } from '../lib/supabase';
import type { GlossaryEntry, ScenarioProfile } from '../types';

export type InterpreterWorkspaceRow = {
  scenario_profiles: ScenarioProfile[];
  active_scenario_id: string | null;
  use_glossary_briefing: boolean;
};

const LEGACY_PROFILES_KEY = 'interpreter-scenario-profiles';
const LEGACY_ACTIVE_KEY = 'interpreter-active-profile-id';
const LEGACY_BRIEFING_KEY = 'interpreter-meeting-context';
const LEGACY_GLOSSARY_KEY = 'interpreter-permanent-glossary';
const LEGACY_USE_GLOSSARY_KEY = 'interpreter-use-glossary-briefing';
const LEGACY_IMPORTED_FOR_KEY = 'interpreter-legacy-imported-for';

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
  };
}

export function clearLegacyWorkspaceLocalStorage(): void {
  localStorage.removeItem(LEGACY_PROFILES_KEY);
  localStorage.removeItem(LEGACY_ACTIVE_KEY);
  localStorage.removeItem(LEGACY_GLOSSARY_KEY);
  localStorage.removeItem(LEGACY_BRIEFING_KEY);
  localStorage.removeItem(LEGACY_USE_GLOSSARY_KEY);
}

export async function fetchInterpreterWorkspace(userId: string): Promise<InterpreterWorkspaceRow | null> {
  const { data, error } = await supabase
    .from('interpreter_workspace')
    .select('scenario_profiles,active_scenario_id,use_glossary_briefing')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const profiles = (data.scenario_profiles ?? []) as ScenarioProfile[];
  return {
    scenario_profiles: profiles.length > 0 ? profiles : defaultProfiles(),
    active_scenario_id: data.active_scenario_id ?? profiles[0]?.id ?? 'profile-default',
    use_glossary_briefing: data.use_glossary_briefing !== false,
  };
}

export async function upsertInterpreterWorkspace(
  userId: string,
  workspace: InterpreterWorkspaceRow,
): Promise<void> {
  const { error } = await supabase.from('interpreter_workspace').upsert(
    {
      user_id: userId,
      scenario_profiles: workspace.scenario_profiles,
      active_scenario_id: workspace.active_scenario_id,
      use_glossary_briefing: workspace.use_glossary_briefing,
    },
    { onConflict: 'user_id' },
  );
  if (error) throw error;
}

export async function loadWorkspaceForUser(userId: string): Promise<InterpreterWorkspaceRow> {
  const existing = await fetchInterpreterWorkspace(userId);
  if (existing) return existing;

  const importedFor = localStorage.getItem(LEGACY_IMPORTED_FOR_KEY);
  const legacyRaw = readLegacyWorkspaceFromLocalStorage();
  const mayImportLegacy =
    legacyRaw != null && (importedFor == null || importedFor === userId);
  const workspace: InterpreterWorkspaceRow = mayImportLegacy
    ? legacyRaw
    : {
        scenario_profiles: defaultProfiles(),
        active_scenario_id: 'profile-default',
        use_glossary_briefing: true,
      };

  await upsertInterpreterWorkspace(userId, workspace);
  if (mayImportLegacy) {
    clearLegacyWorkspaceLocalStorage();
    localStorage.setItem(LEGACY_IMPORTED_FOR_KEY, userId);
  }
  return workspace;
}