import { readFileSync, writeFileSync } from 'node:fs';
import { Packer } from 'docx';
import { describe, expect, it, vi } from 'vitest';
import { normalizeMinutes } from '../api';
import { createMinutesDocument, createTranscriptDocument } from '../lib/buildMinutesDocx';
import { buildTranscriptPdfBlocks } from '../lib/minutesPdfHtml';
import { buildMinutesPdfModel } from '../lib/minutesPdfModel';
import { splitLongText } from '../lib/minutesText';
import { buildTranscriptModel } from '../lib/transcriptDocument';

vi.mock('../lib/supabase', () => ({ supabase: {}, getValidAccessToken: async () => null }));

const sections = [
  { heading: 'Price list', gist: 'Prices are old.', turns: [{ speaker: 'Ko Ko', text: 'The list is from June. We need a new one.' }, { speaker: '', text: 'Agreed.' }] },
];

describe('full transcript download', () => {
  it('has topics, names and a clear file name, in Word and PDF', async () => {
    const model = buildTranscriptModel({ sections, title: 'Sales Ops', startedAt: '2026-12-28T11:00:00', durationSeconds: 3600 });
    expect(model.fileBase).toBe('Meeting-transcript-Sales-Ops-2026-12-28');
    expect(model.sections[0].heading).toBe('1. Price list');
    const html = buildTranscriptPdfBlocks(model).map((b) => b.html).join('');
    expect(html).toContain('<strong>Ko Ko:</strong> The list is from June.');
    expect(html).toContain('<strong>Speaker:</strong> Agreed.');
    expect((await Packer.toBuffer(createTranscriptDocument(model))).subarray(0, 2).toString()).toBe('PK');
  });

  it('breaks a long speech into paragraphs without losing a word', () => {
    const long = 'We sold 2.5 units at 10 a.m. today. '.repeat(60).trim() + ' No full stop here';
    const parts = splitLongText(long);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(long);
  });

  it('keeps the saved transcript when a meeting is opened again', () => {
    expect(normalizeMinutes({ readableTranscript: { sections, sourceLines: 2 } }).readableTranscript?.sourceLines).toBe(2);
  });

  it.runIf(process.env.REAL_DIR)('real meeting (manual check)', async () => {
    const dir = process.env.REAL_DIR as string;
    const read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
    const meeting = read('meeting.json');
    const common = { title: meeting.title, startedAt: '2026-12-28T10:59:00', durationSeconds: 6308, people: meeting.people.people };
    writeFileSync(`${dir}/minutes.docx`, await Packer.toBuffer(createMinutesDocument(buildMinutesPdfModel({ ...common, minutes: normalizeMinutes(read('minutes.json')) }))));
    writeFileSync(`${dir}/transcript.docx`, await Packer.toBuffer(createTranscriptDocument(buildTranscriptModel({ ...common, sections: read('transcript.json') }))));
  });
});
