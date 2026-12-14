export interface DocumentPageBlock {
  type: 'heading' | 'item' | 'text';
  number: string;
  burmese: string;
  english: string;
}

export interface RawTranslatedPage {
  uploadIndex: number;
  printed_page_number: number | null;
  blocks: DocumentPageBlock[];
  error?: string;
}

export interface OrderedTranslatedPage {
  uploadIndex: number;
  pageNumber: number;
  printed_page_number: number | null;
  wasAssignedMissingNumber: boolean;
  blocks: DocumentPageBlock[];
  error?: string;
}

export interface DocumentSummary {
  title: string;
  from: string;
  what_it_is: string;
  main_points: string[];
  what_it_means: string;
  actions_deadlines: string;
  check_with_official: string;
}

export interface PreparedPageImage {
  uploadIndex: number;
  label: string;
  mime: 'image/jpeg';
  base64: string;
}
