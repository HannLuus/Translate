import type { ActionItem, MeetingMinutesResult, SpeakerRole, TranslationSegment } from '../types';

/** Return structured action-item rows, falling back gracefully for old string-only minutes. */
export function getActionItemRows(result: MeetingMinutesResult | null | undefined): ActionItem[] {
  if (!result) return [];
  if (Array.isArray(result.actionItemsDetailed) && result.actionItemsDetailed.length > 0) {
    return result.actionItemsDetailed
      .filter((a) => a && typeof a.task === 'string' && a.task.trim())
      .map((a) => ({
        task: a.task.trim(),
        ...(a.owner?.trim() ? { owner: a.owner.trim() } : {}),
        ...(a.due?.trim() ? { due: a.due.trim() } : {}),
      }));
  }
  if (!Array.isArray(result.actionItems)) return [];
  return result.actionItems
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((task) => ({ task: task.trim() }));
}

/** Spoken-order version of the minutes: headline items first, full record last. */
export function buildMinutesSpeechText(result: MeetingMinutesResult): string {
  const numbered = (items: string[]) => items.map((p, i) => `${i + 1}. ${p}`).join(' ');
  const parts: string[] = ['Meeting minutes.'];
  if (result.attendanceBlock?.trim()) parts.push(result.attendanceBlock.trim());
  if (result.executiveSummary.trim()) parts.push(`Executive summary. ${result.executiveSummary.trim()}`);
  if (result.keyPoints?.length) parts.push(`Key points. ${numbered(result.keyPoints)}`);
  if (result.decisions.length) parts.push(`Decisions. ${numbered(result.decisions)}`);
  if (result.actionItems.length) parts.push(`Action items. ${numbered(result.actionItems)}`);
  if (result.openQuestions.length) parts.push(`Open questions. ${numbered(result.openQuestions)}`);
  if (result.chronologicalRecord.trim()) parts.push(`Full chronological record. ${result.chronologicalRecord.trim().replace(/^(?:#{1,6}|[-*])\s+/gm, '')}`);
  parts.push('End of meeting minutes.');
  return parts.join('\n');
}

export function formatMinutesDownload(result: MeetingMinutesResult): string {
  const lines = [
    'MEETING MINUTES',
    `Generated: ${new Date().toISOString()}`,
    '',
    ...(result.attendanceBlock?.trim() ? [result.attendanceBlock.trim(), ''] : []),
    '## Executive summary',
    result.executiveSummary || '(none)',
    '',
    '## Chronological record',
    result.chronologicalRecord || '(none)',
    '',
    '## Decisions',
    ...(result.decisions.length ? result.decisions.map((d) => `- ${d}`) : ['(none)']),
    '',
    '## Action items',
    ...(result.actionItems.length ? result.actionItems.map((d) => `- ${d}`) : ['(none)']),
    '',
    '## Open questions',
    ...(result.openQuestions.length ? result.openQuestions.map((d) => `- ${d}`) : ['(none)']),
    '',
    '## Key points',
    ...(result.keyPoints?.length
      ? result.keyPoints.map((d) => `- ${d}`)
      : ['(none)']),
  ];
  return lines.join('\n');
}

export function formatExecutiveSummaryDownload(result: MeetingMinutesResult): string {
  return [
    'EXECUTIVE SUMMARY',
    `Generated: ${new Date().toISOString()}`,
    '',
    result.executiveSummary || '(none)',
  ].join('\n');
}

export function formatConversationDownload(segments: TranslationSegment[]): string {
  const lines = [
    'MEETING CONVERSATION (English)',
    `Generated: ${new Date().toISOString()}`,
    '',
  ];
  for (const s of segments) {
    const eng = s.text?.trim();
    const bur = s.burmeseText?.trim();
    if (!eng && !bur) continue;
    lines.push(`--- Segment ${s.segmentIndex ?? s.id} ---`);
    if (eng) lines.push(eng);
    if (bur) lines.push(`[Burmese] ${bur}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function conversationSpeechText(segments: TranslationSegment[]): string {
  const parts = segments.map((s) => s.text?.trim()).filter(Boolean);
  if (!parts.length) return 'No conversation text saved.';
  return `Meeting conversation. ${parts.join(' ')}`;
}

export type SavedSegmentRow = {
  segmentIndex: number;
  english: string;
  burmese?: string;
  speaker?: SpeakerRole | string;
};