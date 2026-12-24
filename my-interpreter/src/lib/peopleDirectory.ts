import { dedupeAndMergeDirectory } from './burmeseNames';
import { deriveDepartment, deriveGroup } from './department';
import type { DirectoryEntry, GlossaryEntry, PersonRecord, ScenarioProfile } from '../types';

export const PLACEHOLDER_POSITION = 'Please add';
export const PEOPLE_MIGRATED_PREF = 'mma-people-glossary-migrated';
export const OUT_OF_DATE_MS = 183 * 24 * 60 * 60 * 1000; // ~6 months

export type PersonValidation = {
  ok: boolean;
  nameError: string | null;
  positionError: string | null;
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

export function newPersonId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `person-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isPlaceholderPosition(position: string | undefined): boolean {
  const value = (position ?? '').trim();
  return !value || value.toLowerCase() === PLACEHOLDER_POSITION.toLowerCase();
}

export function validatePersonFields(name: string, position: string): PersonValidation {
  const nameError = name.trim() ? null : 'Name is required';
  const positionError =
    position.trim() && !isPlaceholderPosition(position) ? null : 'Position is required';
  return {
    ok: !nameError && !positionError,
    nameError,
    positionError,
  };
}

export function needsPosition(person: PersonRecord): boolean {
  return isPlaceholderPosition(person.position);
}

export function withDerivedDepartment(
  person: PersonRecord,
  opts?: { keepManual?: boolean },
): PersonRecord {
  const keepManual = opts?.keepManual !== false && person.departmentManual;
  const department = keepManual && person.department.trim()
    ? person.department.trim()
    : deriveDepartment(person.position);
  return {
    ...person,
    name: person.name.trim(),
    position: person.position.trim(),
    department,
    group: deriveGroup(person.position),
  };
}

export function makePerson(input: {
  name: string;
  position: string;
  department?: string;
  departmentManual?: boolean;
  burmeseName?: string;
  email?: string;
  company?: string;
  lastUsedAt?: number;
  createdAt?: number;
  id?: string;
}): PersonRecord {
  const now = Date.now();
  const base: PersonRecord = {
    id: input.id ?? newPersonId(),
    name: input.name.trim(),
    position: input.position.trim(),
    department: (input.department ?? '').trim(),
    departmentManual: Boolean(input.departmentManual),
    burmeseName: input.burmeseName?.trim() || undefined,
    email: input.email?.trim() || undefined,
    company: input.company?.trim() || undefined,
    active: true,
    lastUsedAt: input.lastUsedAt ?? now,
    createdAt: input.createdAt ?? now,
  };
  return withDerivedDepartment(base);
}

export function personToDirectoryEntry(person: PersonRecord, numericId: number): DirectoryEntry {
  return {
    id: numericId,
    name: person.name,
    category: 'person',
    notes: person.position || undefined,
    email: person.email,
    burmeseName: person.burmeseName,
    active: true,
  };
}

export function directoryEntryToPerson(entry: DirectoryEntry, now = Date.now()): PersonRecord | null {
  if (entry.category !== 'person') return null;
  const name = entry.name.trim();
  if (!name) return null;
  const position = (entry.notes ?? '').trim() || PLACEHOLDER_POSITION;
  return makePerson({
    id: `legacy-${entry.id}-${name.toLowerCase()}`,
    name,
    position,
    burmeseName: entry.burmeseName,
    email: entry.email,
    lastUsedAt: now,
    createdAt: now,
  });
}

export function filterPeople(people: PersonRecord[], query: string): PersonRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return people;
  return people.filter((p) => {
    const hay = [p.name, p.burmeseName ?? '', p.position, p.department, p.email ?? '', p.company ?? '']
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

export function peopleInGroup(people: PersonRecord[], group: string): PersonRecord[] {
  return people.filter((p) => (p.group || deriveGroup(p.position)) === group);
}

export function listGroups(people: PersonRecord[]): { group: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const person of people) {
    const group = person.group || deriveGroup(person.position);
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([group, count]) => ({ group, count }))
    .sort((a, b) => a.group.localeCompare(b.group));
}

export function addPeopleToMeeting(
  selected: PersonRecord[],
  incoming: PersonRecord[],
): PersonRecord[] {
  const byId = new Map(selected.map((p) => [p.id, p]));
  const byName = new Map(selected.map((p) => [p.name.trim().toLowerCase(), p]));
  const next = [...selected];
  for (const person of incoming) {
    if (byId.has(person.id)) continue;
    const named = byName.get(person.name.trim().toLowerCase());
    if (named) continue;
    next.push(person);
    byId.set(person.id, person);
    byName.set(person.name.trim().toLowerCase(), person);
  }
  return next;
}

export function snapshotPeople(people: PersonRecord[]): SelectedPersonSnapshot[] {
  return people.map((p) => ({
    id: p.id,
    name: p.name,
    position: p.position,
    department: p.department,
  }));
}

export function mergeGlossaryByTerm(
  existing: GlossaryEntry[],
  incoming: GlossaryEntry[],
): GlossaryEntry[] {
  const result = existing.map((e) => ({ ...e }));
  const seen = new Set(result.map((e) => e.term.trim().toLowerCase()).filter(Boolean));
  let nextId = result.reduce((m, e) => Math.max(m, e.id), 0) + 1;
  for (const entry of incoming) {
    const term = entry.term.trim();
    if (!term) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      id: entry.id || nextId++,
      term,
      meaning: (entry.meaning ?? '').trim(),
    });
  }
  return result;
}

function peopleToDirectory(people: PersonRecord[]): DirectoryEntry[] {
  return people.map((p, idx) => ({
    id: idx + 1,
    name: p.name,
    category: 'person' as const,
    notes: p.position,
    email: p.email,
    burmeseName: p.burmeseName,
    active: p.active !== false,
  }));
}

function directoryToPeople(entries: DirectoryEntry[], previous: PersonRecord[]): PersonRecord[] {
  const prevByName = new Map(previous.map((p) => [p.name.trim().toLowerCase(), p]));
  const now = Date.now();
  const people: PersonRecord[] = [];
  for (const entry of entries) {
    if (entry.category !== 'person') continue;
    const name = entry.name.trim();
    if (!name) continue;
    const prev = prevByName.get(name.toLowerCase());
    const notes = (entry.notes ?? '').trim();
    const position = prev?.position?.trim()
      ? prev.position
      : notes || PLACEHOLDER_POSITION;
    people.push(
      makePerson({
        id: prev?.id ?? newPersonId(),
        name: prev?.name?.trim() ? prev.name : name,
        position,
        department: prev?.department,
        departmentManual: prev?.departmentManual,
        burmeseName: prev?.burmeseName || entry.burmeseName,
        email: prev?.email || entry.email,
        company: prev?.company,
        lastUsedAt: prev?.lastUsedAt ?? now,
        createdAt: prev?.createdAt ?? now,
      }),
    );
  }
  return people;
}

export function migrateAccountPeopleAndGlossary(opts: {
  profiles: ScenarioProfile[];
  peopleDirectory: PersonRecord[];
  permanentGlossary: GlossaryEntry[];
  alreadyMigrated: boolean;
}): {
  peopleDirectory: PersonRecord[];
  permanentGlossary: GlossaryEntry[];
  changed: boolean;
} {
  if (opts.alreadyMigrated) {
    return {
      peopleDirectory: opts.peopleDirectory.map((p) => withDerivedDepartment(p)),
      permanentGlossary: opts.permanentGlossary,
      changed: false,
    };
  }

  const fromProfiles: DirectoryEntry[] = [];
  const glossaryIn: GlossaryEntry[] = [];
  for (const profile of opts.profiles) {
    for (const entry of profile.directory ?? []) {
      if (entry.category === 'person' && entry.name.trim()) fromProfiles.push(entry);
    }
    for (const g of profile.glossary ?? []) glossaryIn.push(g);
  }

  const existingAsDir = peopleToDirectory(opts.peopleDirectory);
  const mergedDir = dedupeAndMergeDirectory(existingAsDir, fromProfiles);
  // Also collapse same lower-case names that have no email.
  const byName: DirectoryEntry[] = [];
  const seenNames = new Set<string>();
  for (const entry of mergedDir) {
    if (entry.category !== 'person') continue;
    const key = entry.name.trim().toLowerCase();
    if (!key || seenNames.has(key)) {
      if (key && seenNames.has(key)) {
        const idx = byName.findIndex((e) => e.name.trim().toLowerCase() === key);
        if (idx >= 0) {
          const prev = byName[idx];
          byName[idx] = {
            ...prev,
            notes: prev.notes?.trim() ? prev.notes : entry.notes,
            burmeseName: prev.burmeseName?.trim() ? prev.burmeseName : entry.burmeseName,
            email: prev.email || entry.email,
          };
        }
      }
      continue;
    }
    seenNames.add(key);
    byName.push(entry);
  }

  const peopleDirectory = directoryToPeople(byName, opts.peopleDirectory);
  const permanentGlossary = mergeGlossaryByTerm(opts.permanentGlossary, glossaryIn);
  const changed =
    peopleDirectory.length !== opts.peopleDirectory.length ||
    permanentGlossary.length !== opts.permanentGlossary.length ||
    JSON.stringify(peopleDirectory.map(personFingerprint)) !==
      JSON.stringify(opts.peopleDirectory.map(personFingerprint)) ||
    JSON.stringify(permanentGlossary) !== JSON.stringify(opts.permanentGlossary);

  return { peopleDirectory, permanentGlossary, changed };
}

function personFingerprint(p: PersonRecord): string {
  return `${p.name.trim().toLowerCase()}|${p.position.trim().toLowerCase()}|${(p.email ?? '').toLowerCase()}`;
}

export function upsertPersonInDirectory(
  directory: PersonRecord[],
  person: PersonRecord,
): PersonRecord[] {
  const next = withDerivedDepartment(person);
  const idx = directory.findIndex(
    (p) => p.id === next.id || p.name.trim().toLowerCase() === next.name.trim().toLowerCase(),
  );
  if (idx < 0) return [...directory, next];
  const copy = [...directory];
  copy[idx] = { ...copy[idx], ...next, id: copy[idx].id, createdAt: copy[idx].createdAt };
  return copy;
}

export function mergeDuplicatePeople(
  directory: PersonRecord[],
  keepId: string,
  dropId: string,
): PersonRecord[] {
  const keep = directory.find((p) => p.id === keepId);
  const drop = directory.find((p) => p.id === dropId);
  if (!keep || !drop || keepId === dropId) return directory;
  const merged = withDerivedDepartment({
    ...keep,
    name: keep.name.trim() || drop.name,
    position: keep.position.trim() && !isPlaceholderPosition(keep.position) ? keep.position : drop.position,
    department: keep.departmentManual ? keep.department : keep.department || drop.department,
    departmentManual: keep.departmentManual || drop.departmentManual,
    burmeseName: keep.burmeseName || drop.burmeseName,
    email: keep.email || drop.email,
    company: keep.company || drop.company,
    lastUsedAt: Math.max(keep.lastUsedAt, drop.lastUsedAt),
    createdAt: Math.min(keep.createdAt, drop.createdAt),
  });
  return directory.filter((p) => p.id !== dropId).map((p) => (p.id === keepId ? merged : p));
}

export function isOutOfDate(person: PersonRecord, now = Date.now()): boolean {
  if (!person.lastUsedAt) return true;
  return now - person.lastUsedAt > OUT_OF_DATE_MS;
}

export function sortPeopleForManager(people: PersonRecord[]): PersonRecord[] {
  return [...people].sort((a, b) => {
    const aNeed = needsPosition(a) ? 0 : 1;
    const bNeed = needsPosition(b) ? 0 : 1;
    if (aNeed !== bNeed) return aNeed - bNeed;
    const dept = a.department.localeCompare(b.department);
    if (dept !== 0) return dept;
    return a.name.localeCompare(b.name);
  });
}

export function selectedPeopleFromProfile(
  profile: ScenarioProfile,
  directory: PersonRecord[],
): PersonRecord[] {
  const ids = profile.selectedPersonIds ?? [];
  if (ids.length > 0) {
    const byId = new Map(directory.map((p) => [p.id, p]));
    const found = ids.map((id) => byId.get(id)).filter((p): p is PersonRecord => Boolean(p));
    if (found.length > 0) return found;
  }
  const snapshots = profile.selectedPeople ?? [];
  if (snapshots.length > 0) {
    return snapshots.map((s) =>
      makePerson({
        id: s.id,
        name: s.name,
        position: s.position || PLACEHOLDER_POSITION,
        department: s.department,
      }),
    );
  }
  // Old meetings: active directory people.
  const fromDir: PersonRecord[] = [];
  for (const entry of profile.directory ?? []) {
    if (!entry.active || entry.category !== 'person') continue;
    const match = directory.find((p) => p.name.trim().toLowerCase() === entry.name.trim().toLowerCase());
    if (match) fromDir.push(match);
    else {
      const converted = directoryEntryToPerson(entry);
      if (converted) fromDir.push(converted);
    }
  }
  return fromDir;
}

export function applySelectedPeopleToProfile(
  profile: ScenarioProfile,
  selected: PersonRecord[],
): ScenarioProfile {
  const places = (profile.directory ?? []).filter((d) => d.category !== 'person');
  const peopleEntries = selected.map((p, idx) => personToDirectoryEntry(p, idx + 1));
  return {
    ...profile,
    directory: [...peopleEntries, ...places],
    selectedPersonIds: selected.map((p) => p.id),
    selectedPeople: snapshotPeople(selected),
  };
}

export function touchLastUsed(directory: PersonRecord[], ids: string[], now = Date.now()): PersonRecord[] {
  const set = new Set(ids);
  return directory.map((p) => (set.has(p.id) ? { ...p, lastUsedAt: now } : p));
}
