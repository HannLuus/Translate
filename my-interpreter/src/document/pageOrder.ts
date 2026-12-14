import type { OrderedTranslatedPage, RawTranslatedPage } from './types';

export interface PageOrderResult {
  pages: OrderedTranslatedPage[];
  wasReordered: boolean;
  missingNumbersFilled: number[];
}

export function orderTranslatedPages(rawPages: RawTranslatedPage[]): PageOrderResult {
  const byUpload = [...rawPages].sort((a, b) => a.uploadIndex - b.uploadIndex);

  const usedNumbers = new Set<number>();
  for (const p of byUpload) {
    if (
      typeof p.printed_page_number === 'number' &&
      Number.isFinite(p.printed_page_number) &&
      p.printed_page_number >= 1
    ) {
      usedNumbers.add(Math.trunc(p.printed_page_number));
    }
  }

  let nextCandidate = 1;
  const missingNumbersFilled: number[] = [];

  const assigned: OrderedTranslatedPage[] = byUpload.map((p) => {
    const hasPrinted =
      typeof p.printed_page_number === 'number' &&
      Number.isFinite(p.printed_page_number) &&
      p.printed_page_number >= 1;

    if (hasPrinted) {
      return {
        uploadIndex: p.uploadIndex,
        pageNumber: Math.trunc(p.printed_page_number as number),
        printed_page_number: Math.trunc(p.printed_page_number as number),
        wasAssignedMissingNumber: false,
        blocks: p.blocks,
        ...(p.error ? { error: p.error } : {}),
      };
    }

    while (usedNumbers.has(nextCandidate)) {
      nextCandidate += 1;
    }
    const assignedNum = nextCandidate;
    usedNumbers.add(assignedNum);
    missingNumbersFilled.push(assignedNum);
    nextCandidate += 1;

    return {
      uploadIndex: p.uploadIndex,
      pageNumber: assignedNum,
      printed_page_number: null,
      wasAssignedMissingNumber: true,
      blocks: p.blocks,
      ...(p.error ? { error: p.error } : {}),
    };
  });

  const sorted = [...assigned].sort((a, b) => {
    if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
    return a.uploadIndex - b.uploadIndex;
  });

  const wasReordered = sorted.some((p, idx) => p.uploadIndex !== byUpload[idx].uploadIndex);

  return {
    pages: sorted,
    wasReordered,
    missingNumbersFilled,
  };
}
