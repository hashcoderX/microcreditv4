/** Software credit printed at the end of every bill and report. Change it here only. */
export const SOFTWARE_CREDIT = 'Software by Softcodelk (Pvt) Ltd - 0702932000';

/** The parts of a jsPDF document the footer needs (some pages narrow the jsPDF type). */
type PdfDocument = {
  setFontSize: (size: number) => unknown;
  text: (...args: never[]) => unknown;
};

type FullPdfDocument = {
  getNumberOfPages: () => number;
  setPage: (page: number) => unknown;
  setFontSize: (size: number) => unknown;
  setTextColor: (r: number, g: number, b: number) => unknown;
  text: (text: string, x: number, y: number, options?: { align?: 'center' }) => unknown;
  internal: { scaleFactor: number; pageSize: { getWidth: () => number; getHeight: () => number } };
};

/**
 * Stamp the software credit at the bottom of every page of a report PDF.
 * Call it just before doc.save(), after all tables are drawn.
 */
export function addSoftwareCreditFooter(pdf: PdfDocument): void {
  // Every report passes a real jsPDF document; some pages only type the few methods they use.
  const doc = pdf as unknown as FullPdfDocument;
  const pageCount = doc.getNumberOfPages();
  // 12pt above the bottom edge, in the document's own unit (pt / mm).
  const offset = 12 / doc.internal.scaleFactor;
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(SOFTWARE_CREDIT, width / 2, height - offset, { align: 'center' });
  }
  doc.setTextColor(0, 0, 0);
}
