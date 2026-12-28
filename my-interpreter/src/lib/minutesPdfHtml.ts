import type { MinutesPdfModel } from './minutesPdfModel';
import { TRANSCRIPT_NOTE, type TranscriptModel } from './transcriptDocument';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sectionHeading(label: string): string {
  return `<h2 class="minutes-pdf__h">${escapeHtml(label)}</h2>`;
}

function bulletList(items: string[], ordered: boolean): string {
  const tag = ordered ? 'ol' : 'ul';
  const lis = items.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  return `<${tag} class="minutes-pdf__list">${lis}</${tag}>`;
}

export const MINUTES_PDF_CSS = `
.minutes-pdf-page {
  width: 794px;
  height: 1123px;
  box-sizing: border-box;
  padding: 48px 52px 64px;
  background: #ffffff;
  color: #1e293b;
  font-family: "Noto Sans Myanmar", "Padauk", "Noto Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
  position: relative;
  overflow: hidden;
}
.minutes-pdf-page__body {
  height: 980px;
  max-height: 980px;
  overflow: hidden;
}
.minutes-pdf__kicker {
  margin: 0 0 6px;
  font-size: 12px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #64748b;
  font-weight: 700;
}
.minutes-pdf__title {
  margin: 0 0 8px;
  font-size: 26px;
  line-height: 1.25;
  color: #0f172a;
  font-weight: 700;
}
.minutes-pdf__meta {
  margin: 0 0 18px;
  font-size: 13px;
  color: #475569;
}
.minutes-pdf__h {
  margin: 18px 0 8px;
  padding: 0 0 4px;
  font-size: 15px;
  line-height: 1.3;
  color: #0f172a;
  font-weight: 700;
  border-bottom: 1px solid #cbd5e1;
}
.minutes-pdf__p {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.55;
}
.minutes-pdf__list {
  margin: 0 0 8px;
  padding-left: 1.2rem;
  font-size: 13px;
  line-height: 1.5;
}
.minutes-pdf__list li { margin: 0 0 4px; }
.minutes-pdf__table {
  width: 100%;
  border-collapse: collapse;
  margin: 0;
  font-size: 12.5px;
  table-layout: fixed;
}
.minutes-pdf__table--present th:nth-child(1),
.minutes-pdf__table--present td:nth-child(1) { width: 34%; }
.minutes-pdf__table--present th:nth-child(2),
.minutes-pdf__table--present td:nth-child(2) { width: 30%; }
.minutes-pdf__table--present th:nth-child(3),
.minutes-pdf__table--present td:nth-child(3),
.minutes-pdf__table--present th:nth-child(4),
.minutes-pdf__table--present td:nth-child(4) { width: 18%; }
.minutes-pdf__table--actions th:nth-child(1),
.minutes-pdf__table--actions td:nth-child(1) { width: 8%; }
.minutes-pdf__table--actions th:nth-child(2),
.minutes-pdf__table--actions td:nth-child(2) { width: 52%; }
.minutes-pdf__table--actions th:nth-child(3),
.minutes-pdf__table--actions td:nth-child(3) { width: 22%; }
.minutes-pdf__table--actions th:nth-child(4),
.minutes-pdf__table--actions td:nth-child(4) { width: 18%; }
.minutes-pdf__table--row { margin-top: -1px; }
.minutes-pdf__table--present:not(.minutes-pdf__table--row),
.minutes-pdf__table--actions:not(.minutes-pdf__table--row) { margin-bottom: 0; }
.minutes-pdf__table th {
  background: #f1f5f9;
  color: #334155;
  font-weight: 700;
  text-align: left;
  padding: 6px 8px;
  border: 1px solid #e2e8f0;
}
.minutes-pdf__table td {
  padding: 6px 8px;
  border: 1px solid #e2e8f0;
  vertical-align: top;
}
.minutes-pdf__record {
  margin: 0 0 6px;
  font-size: 11.5px;
  line-height: 1.5;
  color: #334155;
}
.minutes-pdf__topic { margin: 12px 0 5px; font-size: 13px; line-height: 1.35; font-weight: 700; color: #1e3a8a; }
.minutes-pdf__list--record { margin: 0; }
.minutes-pdf__gist { margin: 0 0 8px; font-size: 12.5px; line-height: 1.5; font-style: italic; color: #475569; }
.minutes-pdf__footer {
  position: absolute;
  left: 52px;
  right: 52px;
  bottom: 22px;
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #64748b;
  border-top: 1px solid #e2e8f0;
  padding-top: 8px;
}
.minutes-pdf-measure {
  width: 690px;
  background: #ffffff;
  color: #1e293b;
  font-family: "Noto Sans Myanmar", "Padauk", "Noto Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
}
`;

export type MinutesPdfBlock = {
  html: string;
  keepWithNext?: boolean;
  table?: 'present' | 'actions';
  row?: boolean;
};

const PRESENT_HEAD =
  '<table class="minutes-pdf__table minutes-pdf__table--present"><thead><tr><th>Name</th><th>Position</th><th>Joined</th><th>Left</th></tr></thead></table>';
const ACTION_HEAD =
  '<table class="minutes-pdf__table minutes-pdf__table--actions"><thead><tr><th>No.</th><th>Action</th><th>Owner</th><th>Due</th></tr></thead></table>';

export function tableHeadHtml(table: 'present' | 'actions'): string {
  return table === 'present' ? PRESENT_HEAD : ACTION_HEAD;
}

function presentRow(row: MinutesPdfModel['attendees'][number]): string {
  return `<table class="minutes-pdf__table minutes-pdf__table--present minutes-pdf__table--row"><tbody><tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.position)}</td><td>${escapeHtml(row.joined)}</td><td>${escapeHtml(row.left)}</td></tr></tbody></table>`;
}

function actionRow(row: MinutesPdfModel['actionItems'][number]): string {
  return `<table class="minutes-pdf__table minutes-pdf__table--actions minutes-pdf__table--row"><tbody><tr><td>${row.no}</td><td>${escapeHtml(row.action)}</td><td>${escapeHtml(row.owner)}</td><td>${escapeHtml(row.due)}</td></tr></tbody></table>`;
}

export function buildMinutesPdfBlocks(model: MinutesPdfModel): MinutesPdfBlock[] {
  const blocks: MinutesPdfBlock[] = [];
  const meta = [model.dateTimeLabel, model.durationLabel ? `Duration ${model.durationLabel}` : '']
    .filter(Boolean)
    .join(' · ');

  blocks.push({
    html: `<p class="minutes-pdf__kicker">${escapeHtml(model.heading)}</p>
      <h1 class="minutes-pdf__title">${escapeHtml(model.title)}</h1>
      ${meta ? `<p class="minutes-pdf__meta">${escapeHtml(meta)}</p>` : ''}`,
  });

  if (model.attendees.length > 0) {
    blocks.push({ html: sectionHeading('Present'), keepWithNext: true });
    blocks.push({ html: PRESENT_HEAD, table: 'present', keepWithNext: true });
    for (const row of model.attendees) {
      blocks.push({ html: presentRow(row), table: 'present', row: true });
    }
  }

  if (model.summaryParagraphs.length > 0) {
    blocks.push({ html: sectionHeading('Summary'), keepWithNext: true });
    for (const p of model.summaryParagraphs) {
      blocks.push({ html: `<p class="minutes-pdf__p">${escapeHtml(p)}</p>` });
    }
  }

  if (model.keyPoints.length > 0) {
    blocks.push({ html: sectionHeading('Key points'), keepWithNext: true });
    blocks.push({ html: bulletList(model.keyPoints, false) });
  }

  if (model.decisions.length > 0) {
    blocks.push({ html: sectionHeading('Decisions'), keepWithNext: true });
    blocks.push({ html: bulletList(model.decisions, true) });
  }

  if (model.actionItems.length > 0) {
    blocks.push({ html: sectionHeading('Action items'), keepWithNext: true });
    blocks.push({ html: ACTION_HEAD, table: 'actions', keepWithNext: true });
    for (const row of model.actionItems) {
      blocks.push({ html: actionRow(row), table: 'actions', row: true });
    }
  }

  if (model.openQuestions.length > 0) {
    blocks.push({ html: sectionHeading('Open questions'), keepWithNext: true });
    blocks.push({ html: bulletList(model.openQuestions, false) });
  }

  if (model.record.length > 0) {
    blocks.push({ html: sectionHeading('Record of the meeting'), keepWithNext: true });
    for (const b of model.record) {
      if (b.kind === 'heading') {
        blocks.push({ html: `<h3 class="minutes-pdf__topic">${escapeHtml(b.text)}</h3>`, keepWithNext: true });
        continue;
      }
      const inner = `${b.speaker ? `<strong>${escapeHtml(b.speaker)}:</strong> ` : ''}${escapeHtml(b.text)}`;
      blocks.push({
        html: b.kind === 'bullet'
          ? `<ul class="minutes-pdf__list minutes-pdf__list--record"><li>${inner}</li></ul>`
          : `<p class="minutes-pdf__record">${inner}</p>`,
      });
    }
  }

  return blocks;
}

export function buildTranscriptPdfBlocks(model: TranscriptModel): MinutesPdfBlock[] {
  const blocks: MinutesPdfBlock[] = [
    {
      html: `<p class="minutes-pdf__kicker">Meeting transcript</p><h1 class="minutes-pdf__title">${escapeHtml(model.title)}</h1>
      ${model.meta ? `<p class="minutes-pdf__meta">${escapeHtml(model.meta)}</p>` : ''}<p class="minutes-pdf__gist">${escapeHtml(TRANSCRIPT_NOTE)}</p>`,
    },
  ];
  if (model.attendees.length > 0) {
    blocks.push({ html: sectionHeading('Present'), keepWithNext: true });
    blocks.push({ html: `<p class="minutes-pdf__p">${escapeHtml(model.attendees.map((a) => (a.position ? `${a.name} (${a.position})` : a.name)).join(', '))}</p>` });
  }
  for (const s of model.sections) {
    blocks.push({ html: `${sectionHeading(s.heading)}${s.gist ? `<p class="minutes-pdf__gist">${escapeHtml(s.gist)}</p>` : ''}`, keepWithNext: true });
    for (const t of s.turns) {
      t.paragraphs.forEach((p, i) => {
        blocks.push({ html: `<p class="minutes-pdf__p">${i === 0 ? `<strong>${escapeHtml(t.speaker)}:</strong> ` : ''}${escapeHtml(p)}</p>` });
      });
    }
  }
  return blocks;
}

export function wrapMinutesPdfPage(bodyHtml: string, page: number, total: number): string {
  return `<div class="minutes-pdf-page" style="width:794px;height:1123px;box-sizing:border-box;padding:48px 52px 64px;overflow:hidden;position:relative;background:#fff;">
    <div class="minutes-pdf-page__body" style="height:980px;max-height:980px;overflow:hidden;">${bodyHtml}</div>
    <div class="minutes-pdf__footer">
      <span>Prepared by Myanmar Meeting Assistant</span>
      <span>Page ${page} of ${total}</span>
    </div>
  </div>`;
}

export function minutesPdfContainsMarkdown(html: string): boolean {
  return /##/.test(html) || /(^|>)\s*-\s+\S/.test(html);
}
