export type ListenMode = 'bot' | 'share';

export const LISTEN_MODE_PREF = 'mma-listen-mode';
export const MEETING_LINK_PREF = 'mma-meeting-link';

const ALLOWED_HOSTS = ['teams.microsoft.com', 'teams.live.com', 'zoom.us', 'meet.google.com'];

export function isAllowedMeetingUrl(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return ALLOWED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

export function defaultListenMode(link: string, stored: string | null): ListenMode {
  if (isAllowedMeetingUrl(link)) return 'bot';
  if (stored === 'share' || stored === 'bot') return stored;
  return 'bot';
}

export function botFailureNeedsShare(detail: string): boolean {
  return /does not allow bots/i.test(detail);
}

export type BotAttendeePayload = {
  participantId: number;
  name: string;
  isHost: boolean;
  joinedAt: string | null;
  leftAt: string | null;
  matchedPersonId: string | null;
  position: string | null;
  displayName?: string;
};

export type BotStatusPayload = {
  status: string;
  statusDetail: string;
  segments: Array<{ idx: number; speaker: string; burmese: string; english: string }>;
  attendees?: BotAttendeePayload[];
  secondsBilled: number;
};
