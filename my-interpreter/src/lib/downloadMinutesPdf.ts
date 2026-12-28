import type { MinutesPdfInput } from './minutesPdfModel';
import { buildMinutesPdfModel } from './minutesPdfModel';
import {
  MINUTES_PDF_CSS,
  buildMinutesPdfBlocks,
  buildTranscriptPdfBlocks,
  tableHeadHtml,
  wrapMinutesPdfPage,
  type MinutesPdfBlock,
} from './minutesPdfHtml';
import { buildTranscriptModel, type TranscriptInput } from './transcriptDocument';
import { buildPdfFromJpegs } from './pdfFromJpegs';

/** Rasterise a page with the browser's own text engine so Myanmar script is shaped. */
async function rasterizePage(pageEl: HTMLElement, scale = 2): Promise<HTMLCanvasElement> {
  const width = pageEl.offsetWidth;
  const height = pageEl.offsetHeight;
  const wrapper = document.createElement('div');
  wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  const style = document.createElement('style');
  style.textContent = MINUTES_PDF_CSS;
  wrapper.appendChild(style);
  const clone = pageEl.cloneNode(true) as HTMLElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  clone.style.overflow = 'hidden';
  const body = clone.querySelector('.minutes-pdf-page__body') as HTMLElement | null;
  if (body) body.style.overflow = 'hidden';
  wrapper.appendChild(clone);

  const xml = new XMLSerializer().serializeToString(wrapper);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">${xml}</foreignObject></svg>`;

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not render the minutes page'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function triggerDownload(bytes: Uint8Array, fileName: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function waitForFonts() {
  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    // FontFaceSet can fail in older browsers; continue with fallback fonts.
  }
}

function packPages(measureRoot: HTMLElement, blocks: MinutesPdfBlock[]): string[] {
  const page = document.createElement('div');
  page.className = 'minutes-pdf-page';
  page.style.cssText = 'width:794px;height:1123px;box-sizing:border-box;padding:48px 52px 64px;overflow:hidden;position:relative;background:#fff;';
  const body = document.createElement('div');
  body.className = 'minutes-pdf-page__body';
  body.style.cssText = 'height:980px;max-height:980px;overflow:hidden;';
  page.appendChild(body);
  measureRoot.appendChild(page);

  const fits = (html: string) => {
    body.innerHTML = html;
    const bodyBox = body.getBoundingClientRect();
    const last = body.lastElementChild as HTMLElement | null;
    const lastBottom = last ? last.getBoundingClientRect().bottom : bodyBox.top;
    // Leave a gap: SVG raster layout can be a little taller than the live page.
    return body.scrollHeight <= body.clientHeight + 1 && lastBottom <= bodyBox.bottom - 120;
  };

  const pages: string[] = [];
  let current: MinutesPdfBlock[] = [];

  const htmlOf = (items: MinutesPdfBlock[]) => {
    const parts = items.map((item) => item.html);
    if (items[0]?.row && items[0].table) parts.unshift(tableHeadHtml(items[0].table));
    return parts.join('');
  };

  const flush = () => {
    if (current.length === 0) return;
    pages.push(htmlOf(current));
    current = [];
  };

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const trial = [...current, block];
    if (block.keepWithNext && blocks[i + 1]) trial.push(blocks[i + 1]);
    if (current.length > 0 && !fits(htmlOf(trial))) {
      flush();
    }
    current.push(block);
    if (block.keepWithNext && blocks[i + 1]) {
      current.push(blocks[i + 1]);
      i += 1;
    }
  }
  flush();
  page.remove();
  return pages.length > 0 ? pages : [''];
}

export async function downloadMinutesPdf(input: MinutesPdfInput) {
  const model = buildMinutesPdfModel(input);
  return downloadBlocksAsPdf(buildMinutesPdfBlocks(model), model.fileName);
}

export async function downloadTranscriptPdf(input: TranscriptInput) {
  const model = buildTranscriptModel(input);
  return downloadBlocksAsPdf(buildTranscriptPdfBlocks(model), `${model.fileBase}.pdf`);
}

async function downloadBlocksAsPdf(
  blocks: MinutesPdfBlock[],
  fileName: string,
): Promise<{ fileName: string; pageCount: number }> {
  await waitForFonts();
  try {
    await document.fonts.load('16px "Noto Sans Myanmar"');
  } catch {
    // System Myanmar fonts still shape correctly if the web font is missing.
  }

  const host = document.createElement('div');
  host.setAttribute('data-minutes-pdf-host', '1');
  host.style.cssText =
    'position:fixed;left:-14000px;top:0;width:794px;background:#fff;z-index:-1;pointer-events:none;';
  const style = document.createElement('style');
  style.textContent = MINUTES_PDF_CSS;
  host.appendChild(style);
  document.body.appendChild(host);

  try {
    const pageBodies = packPages(host, blocks);
    const total = pageBodies.length;
    const jpegPages = [];

    for (let i = 0; i < pageBodies.length; i += 1) {
      const pageWrap = document.createElement('div');
      pageWrap.innerHTML = wrapMinutesPdfPage(pageBodies[i], i + 1, total);
      const pageEl = pageWrap.firstElementChild as HTMLElement;
      host.appendChild(pageEl);
      const canvas = await rasterizePage(pageEl, 2);
      jpegPages.push({
        jpeg: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92)),
        width: canvas.width,
        height: canvas.height,
      });
      pageEl.remove();
    }

    const pdf = buildPdfFromJpegs(jpegPages);
    triggerDownload(pdf, fileName);
    return { fileName, pageCount: total };
  } finally {
    host.remove();
  }
}
