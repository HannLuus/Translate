import { parseIcs } from '../../../supabase/functions/_shared/calendar/ics.ts';
import { toCleanedCalendarEvent } from '../../../supabase/functions/_shared/calendar/invite.ts';
import type { CalendarEventItem } from '../services/calendarApi';

export { parseIcs, toCleanedCalendarEvent };

export function parseIcsInviteText(
  icsText: string,
  userEmail?: string,
): CalendarEventItem[] {
  const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const rawEvents = parseIcs(icsText, undefined, undefined, userTz);
  const selfEmails = userEmail ? [userEmail] : [];
  return rawEvents
    .filter((ev) => !ev.skip)
    .map((ev) => ({
      ...toCleanedCalendarEvent(ev, selfEmails),
      provider: 'ics' as const,
    }))
    .sort((a, b) => a.start.localeCompare(b.start));
}
