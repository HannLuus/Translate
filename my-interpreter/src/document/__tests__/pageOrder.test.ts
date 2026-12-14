import { describe, expect, it } from 'vitest';
import { orderTranslatedPages } from '../pageOrder';
import type { RawTranslatedPage } from '../types';

function makePage(uploadIndex: number, printed: number | null): RawTranslatedPage {
  return {
    uploadIndex,
    printed_page_number: printed,
    blocks: [{ type: 'item', number: '1', burmese: 'မြန်မာ', english: `Page ${uploadIndex}` }],
  };
}

describe('orderTranslatedPages', () => {
  it('sorts out-of-order pages by printed_page_number and fills missing numbers', () => {
    const input = [
      makePage(0, 3),
      makePage(1, null),
      makePage(2, 2),
      makePage(3, 4),
    ];

    const result = orderTranslatedPages(input);
    expect(result.wasReordered).toBe(true);
    expect(result.missingNumbersFilled).toEqual([1]);
    expect(result.pages.map((p) => p.pageNumber)).toEqual([1, 2, 3, 4]);
    expect(result.pages.map((p) => p.uploadIndex)).toEqual([1, 2, 0, 3]);
    expect(result.pages[0].wasAssignedMissingNumber).toBe(true);
  });

  it('keeps upload order when multiple pages have missing numbers', () => {
    const input = [
      makePage(0, null),
      makePage(1, 3),
      makePage(2, null),
    ];

    const result = orderTranslatedPages(input);
    expect(result.missingNumbersFilled).toEqual([1, 2]);
    expect(result.pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
    expect(result.pages.map((p) => p.uploadIndex)).toEqual([0, 2, 1]);
  });

  it('preserves upload order for duplicate printed_page_numbers', () => {
    const input = [
      makePage(0, 2),
      makePage(1, 2),
      makePage(2, 1),
    ];

    const result = orderTranslatedPages(input);
    expect(result.wasReordered).toBe(true);
    expect(result.pages.map((p) => p.pageNumber)).toEqual([1, 2, 2]);
    expect(result.pages.map((p) => p.uploadIndex)).toEqual([2, 0, 1]);
  });

  it('marks wasReordered false when already in order', () => {
    const input = [makePage(0, 1), makePage(1, 2), makePage(2, 3)];
    const result = orderTranslatedPages(input);
    expect(result.wasReordered).toBe(false);
    expect(result.missingNumbersFilled).toEqual([]);
  });
});
