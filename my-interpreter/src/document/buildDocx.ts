import {
  BorderStyle,
  Document,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  convertMillimetersToTwip,
} from 'docx';
import type { DocumentSummary, OrderedTranslatedPage } from './types';

const NAVY = '1E3A8A';
const SLATE = '475569';
const ORANGE = 'B45309';
const MYANMAR_FONT = 'Noto Sans Myanmar';
const LATIN_FONT = 'Calibri';

function headingParagraph(text: string, sizePt = 13, color = NAVY): Paragraph {
  return new Paragraph({
    spacing: { before: 180, after: 80 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: sizePt * 2,
        color,
        font: { name: LATIN_FONT },
      }),
    ],
  });
}

function labeledParagraph(label: string, text: string): Paragraph {
  return new Paragraph({
    spacing: { after: 80 },
    children: [
      new TextRun({
        text: `${label}  `,
        bold: true,
        size: 21,
        font: { name: LATIN_FONT },
      }),
      new TextRun({
        text,
        size: 21,
        font: { name: LATIN_FONT },
      }),
    ],
  });
}

function myanmarRun(text: string, bold: boolean): TextRun {
  return new TextRun({
    text,
    bold,
    size: 20,
    font: {
      name: MYANMAR_FONT,
      ascii: MYANMAR_FONT,
      hAnsi: MYANMAR_FONT,
      cs: MYANMAR_FONT,
      eastAsia: MYANMAR_FONT,
    },
  });
}

function latinRun(text: string, bold: boolean): TextRun {
  return new TextRun({
    text,
    bold,
    size: 20,
    font: {
      name: LATIN_FONT,
      ascii: LATIN_FONT,
      hAnsi: LATIN_FONT,
    },
  });
}

const CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
} as const;

export function buildDocxFileName(title: string): string {
  const cleaned = Array.from(title)
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return `${cleaned || 'Translated Document'} - ENGLISH.docx`;
}

export interface BuildDocxOptions {
  summary: DocumentSummary;
  pages: OrderedTranslatedPage[];
  wasReordered: boolean;
}

export function createTranslationDocument({
  summary,
  pages,
  wasReordered,
}: BuildDocxOptions): Document {
  const totalItems = pages.reduce(
    (sum, p) => sum + p.blocks.filter((b) => b.type === 'item').length,
    0,
  );
  const failedPages = pages.filter((p) => p.error).length;

  const sizeParts = [`${pages.length} pages`, `${totalItems} items`];
  if (wasReordered) {
    sizeParts.push(
      `Pages were scanned out of order — this translation follows the printed page numbers 1–${pages.length}.`,
    );
  }
  if (failedPages > 0) {
    sizeParts.push(`${failedPages} page(s) could not be read.`);
  }

  const marginTwips = convertMillimetersToTwip(18);
  const colWidths = [
    convertMillimetersToTwip(11),
    convertMillimetersToTwip(81),
    convertMillimetersToTwip(82),
  ];

  const children: Array<Paragraph | Table> = [
    headingParagraph(`English translation — ${summary.title}`, 17, NAVY),
    new Paragraph({
      spacing: { after: 140 },
      children: [
        new TextRun({
          text: 'AI translation — for understanding only, NOT a certified translation. Confirm important details with the issuing office.',
          italics: true,
          size: 18,
          color: ORANGE,
          font: { name: LATIN_FONT },
        }),
      ],
    }),
    headingParagraph('Summary', 13, NAVY),
    labeledParagraph('What it is:', summary.what_it_is),
    labeledParagraph('Issued by:', summary.from),
    labeledParagraph('What it means:', summary.what_it_means),
    labeledParagraph('Actions / deadlines:', summary.actions_deadlines),
    labeledParagraph('Check with the office:', summary.check_with_official),
    labeledParagraph('Size:', sizeParts.join(' · ')),
  ];

  if (summary.main_points.length > 0) {
    children.push(headingParagraph('Main points', 12, NAVY));
    for (const point of summary.main_points) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: point,
              size: 20,
              font: { name: LATIN_FONT },
            }),
          ],
        }),
      );
    }
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(headingParagraph('Full translation (Burmese | English)', 13, NAVY));

  for (const page of pages) {
    if (page.error) {
      children.push(
        headingParagraph(`Page ${page.pageNumber} (could not be read)`, 11, SLATE),
      );
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [latinRun(`Page ${page.pageNumber} could not be read: ${page.error}`, false)],
        }),
      );
      continue;
    }

    children.push(headingParagraph(`Page ${page.pageNumber}`, 11, SLATE));

    const rows = page.blocks.map((block) => {
      const isBold = block.type !== 'item';
      return new TableRow({
        children: [
          new TableCell({
            width: { size: colWidths[0], type: WidthType.DXA },
            borders: CELL_BORDERS,
            children: [
              new Paragraph({
                children: [latinRun(block.number || '', isBold)],
              }),
            ],
          }),
          new TableCell({
            width: { size: colWidths[1], type: WidthType.DXA },
            borders: CELL_BORDERS,
            children: [
              new Paragraph({
                children: [myanmarRun(block.burmese || '', isBold)],
              }),
            ],
          }),
          new TableCell({
            width: { size: colWidths[2], type: WidthType.DXA },
            borders: CELL_BORDERS,
            children: [
              new Paragraph({
                children: [latinRun(block.english || '', isBold)],
              }),
            ],
          }),
        ],
      });
    });

    if (rows.length === 0) {
      rows.push(
        new TableRow({
          children: [
            new TableCell({
              width: { size: colWidths[0], type: WidthType.DXA },
              borders: CELL_BORDERS,
              children: [new Paragraph({ children: [latinRun('', false)] })],
            }),
            new TableCell({
              width: { size: colWidths[1], type: WidthType.DXA },
              borders: CELL_BORDERS,
              children: [new Paragraph({ children: [myanmarRun('', false)] })],
            }),
            new TableCell({
              width: { size: colWidths[2], type: WidthType.DXA },
              borders: CELL_BORDERS,
              children: [new Paragraph({ children: [latinRun('[No text detected on page]', false)] })],
            }),
          ],
        }),
      );
    }

    children.push(
      new Table({
        width: { size: colWidths[0] + colWidths[1] + colWidths[2], type: WidthType.DXA },
        columnWidths: colWidths,
        rows,
      }),
    );
  }

  return new Document({
    styles: {
      default: {
        document: {
          run: {
            font: {
              name: LATIN_FONT,
              cs: MYANMAR_FONT,
              eastAsia: MYANMAR_FONT,
            },
            size: 21,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: marginTwips,
              bottom: marginTwips,
              left: marginTwips,
              right: marginTwips,
            },
          },
        },
        children,
      },
    ],
  });
}

export async function buildDocxBlob(options: BuildDocxOptions): Promise<Blob> {
  const doc = createTranslationDocument(options);
  return await Packer.toBlob(doc);
}

export async function buildDocxBuffer(options: BuildDocxOptions): Promise<Uint8Array> {
  const doc = createTranslationDocument(options);
  return await Packer.toBuffer(doc);
}
