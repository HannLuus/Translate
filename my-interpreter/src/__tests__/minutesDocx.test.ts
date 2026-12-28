import { writeFileSync } from 'node:fs';
import { Packer } from 'docx';
import { describe, expect, it } from 'vitest';
import { createMinutesDocument } from '../lib/buildMinutesDocx';
import { buildMinutesPdfModel } from '../lib/minutesPdfModel';

describe('minutes as an editable Word file', () => {
  it('makes a real .docx from the same minutes as the PDF', async () => {
    const model = buildMinutesPdfModel({
      minutes: {
        executiveSummary: 'The team confirmed Friday delivery to Pathein.\n\nFuel stock is enough for the week.',
        chronologicalRecord: 'Aye Chan opened the meeting.\n\nKo Ko asked for the numbers from မန္တလေး branch.',
        decisions: ['Keep supplier B'], actionItems: [],
        actionItemsDetailed: [{ task: 'Confirm diesel quote', owner: 'Ko Aung Min', due: 'Friday' }, { task: 'Send updated roster' }],
        openQuestions: ['Is the gate open on Sunday?'], keyPoints: ['Friday delivery'], cleanedTranscript: '', summary: '',
      },
      title: 'Pathein Weekly Ops', startedAt: '2026-12-24T10:15:00', durationSeconds: 3720,
      people: [
        { name: 'Aye Chan', position: 'Branch Manager', joinedAt: '2026-12-24T10:15:00', leftAt: '2026-12-24T11:10:00' },
        { name: 'မောင်မောင်', position: 'Technician', joinedAt: '2026-12-24T10:18:00', leftAt: null },
      ],
    });
    const bytes = await Packer.toBuffer(createMinutesDocument(model));
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
    expect(bytes.length).toBeGreaterThan(5000);
    if (process.env.DOCX_OUT) writeFileSync(process.env.DOCX_OUT, bytes);
  });
});
