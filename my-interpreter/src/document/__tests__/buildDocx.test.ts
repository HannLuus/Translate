import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildDocxBuffer, buildDocxFileName } from '../buildDocx';
import type { DocumentSummary, OrderedTranslatedPage } from '../types';

describe('buildDocxBuffer', () => {
  it('builds a valid docx containing Burmese text, Noto Sans Myanmar font, 3 columns, and orange disclaimer', async () => {
    const summary: DocumentSummary = {
      title: 'Trade Fair Goods List',
      from: 'Department of Trade',
      what_it_is: 'A list of approved exhibition goods.',
      main_points: ['Vehicles', 'Electronics'],
      what_it_means: 'Importers can display these items.',
      actions_deadlines: 'None stated in the document.',
      check_with_official: 'Confirm HS codes with the Department of Trade.',
    };

    const pages: OrderedTranslatedPage[] = [
      {
        uploadIndex: 0,
        pageNumber: 1,
        printed_page_number: 1,
        wasAssignedMissingNumber: false,
        blocks: [
          {
            type: 'heading',
            number: '',
            burmese: 'ကုန်သွယ်ရေးဦးစီးဌာန',
            english: 'Department of Trade',
          },
          {
            type: 'item',
            number: '1',
            burmese: 'လျှပ်စစ်ကား',
            english: 'Electric Vehicle',
          },
        ],
      },
    ];

    const buf = await buildDocxBuffer({ summary, pages, wasReordered: true });
    expect(buf.byteLength).toBeGreaterThan(1000);

    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')?.async('string');
    expect(docXml).toBeTruthy();
    expect(docXml).toContain('ကုန်သွယ်ရေးဦးစီးဌာန');
    expect(docXml).toContain('လျှပ်စစ်ကား');
    expect(docXml).toContain('Electric Vehicle');
    expect(docXml).toContain('Noto Sans Myanmar');
    expect(docXml).toContain('NOT a certified translation');

    const gridCols = docXml?.match(/<w:gridCol\b/g) ?? [];
    expect(gridCols.length).toBe(3);
  });

  it('sanitizes docx filename', () => {
    expect(buildDocxFileName('Trade / Fair: List?')).toBe('Trade Fair List - ENGLISH.docx');
  });
});
