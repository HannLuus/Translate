import { describe, expect, it } from 'vitest';
import {
  buildMinutesPdfModel,
  cleanMinutesFileTitle,
  minutesPdfFileName,
  stripMarkdownSymbols,
} from '../lib/minutesPdfModel';
import { buildMinutesPdfBlocks, minutesPdfContainsMarkdown, wrapMinutesPdfPage } from '../lib/minutesPdfHtml';
import { buildPdfFromJpegs, pdfBytesStartWithHeader } from '../lib/pdfFromJpegs';
import type { MeetingMinutesResult } from '../types';

const BASE: MeetingMinutesResult = {
  executiveSummary: 'The team confirmed Friday delivery.\n\nFuel stock is enough for the week.',
  chronologicalRecord: '## Record\nAye Chan opened the meeting.\n\n- Ko Ko asked for the numbers.',
  decisions: ['Keep supplier B', '## Hidden heading'],
  actionItems: ['Send the roster'],
  openQuestions: ['Is the gate open on Sunday?'],
  keyPoints: ['Friday delivery'],
  cleanedTranscript: '',
  summary: '',
};

describe('minutes PDF model', () => {
  it('builds a structured model from minutes and attendees', () => {
    const model = buildMinutesPdfModel({
      minutes: {
        ...BASE,
        actionItemsDetailed: [
          { task: 'Confirm diesel quote', owner: 'Ko Aung Min', due: 'Friday' },
          { task: 'Send updated roster' },
        ],
      },
      title: 'Pathein Weekly Ops',
      startedAt: '2026-12-24T10:15:00',
      durationSeconds: 3720,
      people: [
        { name: 'Aye Chan', position: 'Branch Manager', joinedAt: '2026-12-24T10:15:00', leftAt: '2026-12-24T11:10:00' },
        { name: 'မောင်မောင်', position: '', joinedAt: '2026-12-24T10:18:00', leftAt: null },
      ],
    });

    expect(model.heading).toBe('Meeting minutes');
    expect(model.title).toBe('Pathein Weekly Ops');
    expect(model.dateTimeLabel).toContain('2026');
    expect(model.durationLabel).toBe('1 hour 2 min');
    expect(model.attendees).toHaveLength(2);
    expect(model.attendees[0]).toMatchObject({ name: 'Aye Chan', position: 'Branch Manager' });
    expect(model.attendees[1].name).toBe('မောင်မောင်');
    expect(model.summaryParagraphs).toEqual([
      'The team confirmed Friday delivery.',
      'Fuel stock is enough for the week.',
    ]);
    expect(model.decisions).toEqual(['Keep supplier B', 'Hidden heading']);
    expect(model.actionItems).toEqual([
      { no: 1, action: 'Confirm diesel quote', owner: 'Ko Aung Min', due: 'Friday' },
      { no: 2, action: 'Send updated roster', owner: '', due: '' },
    ]);
    expect(model.fileName).toBe('Meeting-minutes-Pathein-Weekly-Ops-2026-12-24.pdf');
  });

  it('uses plain action strings with blank owner and due', () => {
    const model = buildMinutesPdfModel({
      minutes: BASE,
      title: '',
      startedAt: '2026-12-24T09:00:00',
    });
    expect(model.title).toBe('Meeting');
    expect(model.actionItems).toEqual([{ no: 1, action: 'Send the roster', owner: '', due: '' }]);
  });

  it('skips empty sections', () => {
    const model = buildMinutesPdfModel({
      minutes: {
        executiveSummary: 'Only a summary.',
        chronologicalRecord: '',
        decisions: [],
        actionItems: [],
        openQuestions: [],
        keyPoints: [],
        cleanedTranscript: '',
        summary: 'Only a summary.',
      },
      title: 'Quiet meeting',
      startedAt: '2026-12-24T09:00:00',
    });
    const html = buildMinutesPdfBlocks(model).map((b) => b.html).join('');
    expect(html).toContain('Summary');
    expect(html).not.toContain('Present');
    expect(html).not.toContain('Decisions');
    expect(html).not.toContain('Action items');
    expect(html).not.toContain('Open questions');
    expect(html).not.toContain('Key points');
    expect(html).not.toContain('Record of the meeting');
  });

  it('cleans file names and strips markdown symbols', () => {
    expect(cleanMinutesFileTitle('Fuel / stock: Friday?')).toBe('Fuel-stock-Friday');
    expect(minutesPdfFileName('  ', '2026-12-01T00:00:00')).toBe('Meeting-minutes-Meeting-2026-12-01.pdf');
    expect(minutesPdfFileName('မောင်မောင်', '2026-12-01T00:00:00')).toBe('Meeting-minutes-Meeting-2026-12-01.pdf');
    expect(stripMarkdownSymbols('## Title\n- item one')).toBe('Title\nitem one');
    expect(minutesPdfFileName('Ops Meeting', '2026-12-24T10:00:00')).not.toMatch(/[\s/:]/);
  });

  it('renders HTML without markdown symbols or Vetro Junction', () => {
    const model = buildMinutesPdfModel({
      minutes: BASE,
      title: 'Ops',
      startedAt: '2026-12-24T10:00:00',
      attendanceBlock: 'Present: Aye Chan (Branch Manager), မောင်မောင်',
    });
    const html = wrapMinutesPdfPage(buildMinutesPdfBlocks(model).map((b) => b.html).join(''), 1, 3);
    expect(html).toContain('Meeting minutes');
    expect(html).toContain('Present');
    expect(html).toContain('မောင်မောင်');
    expect(html).toContain('Prepared by Myanmar Meeting Assistant');
    expect(html).toContain('Page 1 of 3');
    expect(html).not.toContain('Vetro Junction');
    expect(html).not.toContain('##');
    expect(minutesPdfContainsMarkdown(html)).toBe(false);
  });

  it('keeps topics, bullets and names of the record, and shows the attendance only once', () => {
    const model = buildMinutesPdfModel({
      minutes: {
        ...BASE,
        attendanceBlock: 'Present: Aye Chan (Branch Manager)',
        chronologicalRecord:
          'Present: Aye Chan (Branch Manager)\n\n## 1. Commission split\n- Ko Ko: Asked for 80/20.\n- Outcome: Review in April.\n\nOld Style Topic\nThe team met at 10:30: all agreed.',
      },
      title: 'Ops',
    });
    expect(model.record).toEqual([
      { kind: 'heading', text: '1. Commission split' },
      { kind: 'bullet', speaker: 'Ko Ko', text: 'Asked for 80/20.' },
      { kind: 'bullet', speaker: 'Outcome', text: 'Review in April.' },
      { kind: 'heading', text: 'Old Style Topic' },
      { kind: 'text', text: 'The team met at 10:30: all agreed.' },
    ]);
    const html = buildMinutesPdfBlocks(model).map((b) => b.html).join('');
    expect(html).toContain('<li><strong>Ko Ko:</strong> Asked for 80/20.</li>');
    expect(minutesPdfContainsMarkdown(html)).toBe(false);
  });

  it('writes a PDF that starts with %PDF', () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildPdfFromJpegs([{ jpeg, width: 10, height: 10 }]);
    expect(pdfBytesStartWithHeader(pdf)).toBe(true);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text).toContain('/Count 1');
    expect(pdf.length).toBeGreaterThan(80);
  });
});
