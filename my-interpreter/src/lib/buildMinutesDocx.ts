import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  TabStopType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  convertMillimetersToTwip,
} from 'docx';
import { buildMinutesPdfModel, type MinutesPdfInput, type MinutesPdfModel } from './minutesPdfModel';

const NAVY = '1E3A8A';
const SLATE = '475569';
/** "Myanmar Text" comes with Windows/Office, so Burmese names show correctly on other people's computers. */
const FONT = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Calibri', cs: 'Myanmar Text' };
const MARGIN = convertMillimetersToTwip(20);
const TEXT_WIDTH = convertMillimetersToTwip(170);
const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
const BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE };

const text = (value: string) => new Paragraph({ spacing: { after: 120 }, children: [new TextRun(value)] });
const heading = (value: string) =>
  new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, children: [new TextRun(value)] });
const bullet = (value: string) =>
  new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: [new TextRun(value)] });

function table(head: string[], rows: string[][], shares: number[]): Table {
  const widths = shares.map((share) => Math.round(TEXT_WIDTH * share));
  const row = (cells: string[], header: boolean) =>
    new TableRow({
      tableHeader: header,
      cantSplit: true,
      children: cells.map(
        (value, i) =>
          new TableCell({
            width: { size: widths[i], type: WidthType.DXA },
            borders: BORDERS,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            shading: header ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E8EDF7' } : undefined,
            children: [new Paragraph({ children: [new TextRun({ text: value, bold: header })] })],
          }),
      ),
    });
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    rows: [row(head, true), ...rows.map((cells) => row(cells, false))],
  });
}

/** Same sections and order as the PDF, but as normal editable Word text and tables. */
export function createMinutesDocument(model: MinutesPdfModel): Document {
  const children: Array<Paragraph | Table> = [
    new Paragraph({ children: [new TextRun({ text: model.heading, color: SLATE })] }),
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(model.title)] }),
  ];
  const meta = [model.dateTimeLabel, model.durationLabel ? `Duration ${model.durationLabel}` : '']
    .filter(Boolean)
    .join(' · ');
  if (meta) children.push(new Paragraph({ children: [new TextRun({ text: meta, color: SLATE })] }));

  if (model.attendees.length > 0) {
    children.push(
      heading('Present'),
      table(
        ['Name', 'Position', 'Joined', 'Left'],
        model.attendees.map((a) => [a.name, a.position, a.joined, a.left]),
        [0.35, 0.35, 0.15, 0.15],
      ),
    );
  }
  if (model.summaryParagraphs.length > 0) children.push(heading('Summary'), ...model.summaryParagraphs.map(text));
  if (model.decisions.length > 0) children.push(heading('Decisions'), ...model.decisions.map(bullet));
  if (model.actionItems.length > 0) {
    children.push(
      heading('Action items'),
      table(
        ['No.', 'Action', 'Owner', 'Due'],
        model.actionItems.map((a) => [String(a.no), a.action, a.owner, a.due]),
        [0.08, 0.52, 0.22, 0.18],
      ),
    );
  }
  if (model.openQuestions.length > 0) children.push(heading('Open questions'), ...model.openQuestions.map(bullet));
  if (model.keyPoints.length > 0) children.push(heading('Key points'), ...model.keyPoints.map(bullet));
  if (model.recordParagraphs.length > 0) {
    children.push(heading('Record of the meeting'), ...model.recordParagraphs.map(text));
  }

  return new Document({
    title: model.title,
    creator: 'Myanmar Meeting Assistant',
    styles: {
      default: {
        document: { run: { font: FONT, size: 22, sizeComplexScript: 20 } },
        heading1: { run: { font: FONT, size: 40, bold: true, color: NAVY }, paragraph: { spacing: { before: 40, after: 60 } } },
        heading2: { run: { font: FONT, size: 27, bold: true, color: NAVY }, paragraph: { spacing: { before: 280, after: 100 } } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: convertMillimetersToTwip(210), height: convertMillimetersToTwip(297) },
            margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                tabStops: [{ type: TabStopType.RIGHT, position: TEXT_WIDTH }],
                children: [
                  new TextRun({
                    size: 17,
                    color: SLATE,
                    children: ['Prepared by Myanmar Meeting Assistant\tPage ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES],
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
}

export async function downloadMinutesDocx(input: MinutesPdfInput): Promise<{ fileName: string }> {
  const model = buildMinutesPdfModel(input);
  const fileName = model.fileName.replace(/\.pdf$/i, '.docx');
  const url = URL.createObjectURL(await Packer.toBlob(createMinutesDocument(model)));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { fileName };
}
