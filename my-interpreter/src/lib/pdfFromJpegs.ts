/** Minimal A4 PDF writer: one JPEG image per page. No extra PDF library. */

const PAGE_W = 595.28;
const PAGE_H = 841.89;

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function latin1(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

export type JpegPdfPage = {
  jpeg: Uint8Array;
  width: number;
  height: number;
};

export function buildPdfFromJpegs(pages: JpegPdfPage[]): Uint8Array {
  if (pages.length === 0) throw new Error('PDF needs at least one page');

  const objects: Uint8Array[] = [];
  const addObj = (body: Uint8Array) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = 1;
  const pagesId = 2;
  objects.push(new Uint8Array()); // placeholder 1
  objects.push(new Uint8Array()); // placeholder 2

  const pageIds: number[] = [];
  for (const page of pages) {
    const imageId = addObj(
      concat([
        latin1(
          `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
        ),
        page.jpeg,
        latin1('\nendstream'),
      ]),
    );
    const content = `q ${PAGE_W} 0 0 ${PAGE_H} 0 0 cm /Im0 Do Q\n`;
    const contentId = addObj(
      latin1(`<< /Length ${content.length} >>\nstream\n${content}endstream`),
    );
    const pageId = addObj(
      latin1(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = latin1(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  objects[pagesId - 1] = latin1(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
  );

  const chunks: Uint8Array[] = [latin1('%PDF-1.4\n')];
  const offsets = [0];
  let offset = chunks[0].length;

  objects.forEach((body, index) => {
    offsets.push(offset);
    const header = latin1(`${index + 1} 0 obj\n`);
    const footer = latin1('\nendobj\n');
    chunks.push(header, body, footer);
    offset += header.length + body.length + footer.length;
  });

  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(latin1(xref));
  return concat(chunks);
}

export function pdfBytesStartWithHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}
