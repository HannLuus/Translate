import * as pdfjsLib from 'pdfjs-dist';
import type { PreparedPageImage } from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

// PDF.js 6 loads JBIG2 / JPEG2000 / colour WASM decoders from this folder.
const PDFJS_WASM_URL = `${import.meta.env.BASE_URL}pdfjs-wasm/`;

function openPdfDocument(data: Uint8Array) {
  return pdfjsLib.getDocument({
    data,
    wasmUrl: PDFJS_WASM_URL,
  });
}

export const MAX_DOCUMENT_PAGES = 30;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const PDF_SCALE = 170 / 72;
const MAX_PHOTO_LONG_SIDE = 2000;
const JPEG_QUALITY = 0.85;

function canvasToJpegBase64(canvas: HTMLCanvasElement): string {
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const comma = dataUrl.indexOf(',');
  if (comma === -1) throw new Error('Failed to encode page image as JPEG');
  return dataUrl.slice(comma + 1);
}

function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return (
    file.type === 'image/heic' ||
    file.type === 'image/heif' ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

async function decodeImageFile(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode failed'));
      el.src = url;
    });
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    if (isHeicFile(file)) {
      throw new Error(
        `Your browser cannot decode HEIC/HEIF file "${file.name}". Please convert it to JPG or PNG first.`,
      );
    }
    throw new Error(`Could not read image "${file.name}". Please use PDF, JPG, or PNG.`);
  }
}

async function renderPhotoToJpegBase64(file: File): Promise<string> {
  const decoded = await decodeImageFile(file);
  try {
    const longSide = Math.max(decoded.width, decoded.height);
    const scale = longSide > MAX_PHOTO_LONG_SIDE ? MAX_PHOTO_LONG_SIDE / longSide : 1;
    const targetW = Math.max(1, Math.round(decoded.width * scale));
    const targetH = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    decoded.draw(ctx, targetW, targetH);
    return canvasToJpegBase64(canvas);
  } finally {
    decoded.cleanup();
  }
}

export async function countDocumentPages(files: File[]): Promise<number> {
  if (files.length === 0) return 0;
  let pages = 0;
  for (const file of files) {
    if (isPdfFile(file)) {
      const buffer = await file.arrayBuffer();
      const loadingTask = openPdfDocument(new Uint8Array(buffer));
      const pdf = await loadingTask.promise;
      pages += pdf.numPages;
      await loadingTask.destroy();
    } else {
      pages += 1;
    }
  }
  return pages;
}

export async function prepareDocumentPages(
  files: File[],
  onProgress?: (status: string) => void,
): Promise<PreparedPageImage[]> {
  if (files.length === 0) {
    throw new Error('Please choose a PDF or one or more document photos.');
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (totalBytes > MAX_DOCUMENT_BYTES) {
    const mb = (totalBytes / (1024 * 1024)).toFixed(1);
    throw new Error(`Files total ${mb} MB, which exceeds the 25 MB limit.`);
  }

  const prepared: PreparedPageImage[] = [];

  for (const file of files) {
    if (isPdfFile(file)) {
      onProgress?.(`Reading PDF "${file.name}"…`);
      const buffer = await file.arrayBuffer();
      const loadingTask = openPdfDocument(new Uint8Array(buffer));
      const pdf = await loadingTask.promise;

      if (prepared.length + pdf.numPages > MAX_DOCUMENT_PAGES) {
        await loadingTask.destroy();
        throw new Error(
          `This document has ${prepared.length + pdf.numPages} pages, which exceeds the ${MAX_DOCUMENT_PAGES}-page limit per document.`,
        );
      }

      try {
        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
          onProgress?.(`Rendering PDF page ${pageNum} of ${pdf.numPages}…`);
          const page = await pdf.getPage(pageNum);
          const viewport = page.getViewport({ scale: PDF_SCALE });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D context unavailable');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          prepared.push({
            uploadIndex: prepared.length,
            label: `${file.name} (p.${pageNum})`,
            mime: 'image/jpeg',
            base64: canvasToJpegBase64(canvas),
          });
          page.cleanup();
        }
      } finally {
        await loadingTask.destroy();
      }
    } else {
      if (prepared.length + 1 > MAX_DOCUMENT_PAGES) {
        throw new Error(
          `Too many pages (${files.length}). Maximum is ${MAX_DOCUMENT_PAGES} pages per document.`,
        );
      }
      onProgress?.(`Preparing image ${prepared.length + 1}…`);
      const base64 = await renderPhotoToJpegBase64(file);
      prepared.push({
        uploadIndex: prepared.length,
        label: file.name,
        mime: 'image/jpeg',
        base64,
      });
    }
  }

  return prepared;
}
