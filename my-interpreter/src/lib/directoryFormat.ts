import type { DirectoryEntry } from '../types';

export function directoryEntriesToText(entries: DirectoryEntry[] | undefined): string {
  const active = (entries ?? []).filter((e) => e.active && e.name.trim());
  if (active.length === 0) return '';

  const fmt = (e: DirectoryEntry) => {
    const name = e.name.trim();
    const my = e.burmeseName?.trim();
    const notes = e.notes?.trim();
    if (my && notes) return `${name} (${my}) — ${notes}`;
    if (my) return `${name} (${my})`;
    if (notes) return `${name} (${notes})`;
    return name;
  };

  const people = active.filter((e) => e.category === 'person').map(fmt);
  const places = active.filter((e) => e.category === 'place').map(fmt);
  const branches = active.filter((e) => e.category === 'branch').map(fmt);

  const lines: string[] = ['Confirmed attendees, people, places & branches (use exact spellings):'];
  if (people.length) lines.push(`- People: ${people.join(', ')}`);
  if (places.length) lines.push(`- Places: ${places.join(', ')}`);
  if (branches.length) lines.push(`- Branches: ${branches.join(', ')}`);
  return lines.join('\n');
}
