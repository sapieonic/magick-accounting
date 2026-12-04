import { expect } from "vitest";
import * as mupdf from "mupdf";

/**
 * Geometry of one text line in PDF user space. y grows downward
 * (MuPDF structured text), matching the page as drawn.
 */
export interface PdfLine {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function asBBox(raw: unknown): Omit<PdfLine, "text"> {
  if (Array.isArray(raw) && raw.length === 4) {
    const [a, b, c, d] = raw as number[];
    return { x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) };
  }
  if (raw && typeof raw === "object" && "x" in raw && "w" in raw) {
    const box = raw as { x: number; y: number; w: number; h: number };
    return { x0: box.x, y0: box.y, x1: box.x + box.w, y1: box.y + box.h };
  }
  throw new Error(`Unrecognised text bbox: ${JSON.stringify(raw)}`);
}

/** Every non-blank text line of a rendered PDF, page by page. */
export function readPdfPages(pdf: Buffer): PdfLine[][] {
  const doc = mupdf.Document.openDocument(new Uint8Array(pdf), "application/pdf");
  const pages: PdfLine[][] = [];
  for (let i = 0; i < doc.countPages(); i += 1) {
    const structured = JSON.parse(doc.loadPage(i).toStructuredText("preserve-whitespace").asJSON()) as {
      blocks?: { lines?: { bbox: unknown; text?: string }[] }[];
    };
    const lines: PdfLine[] = [];
    for (const block of structured.blocks ?? []) {
      for (const line of block.lines ?? []) {
        const text = (line.text ?? "").replace(/\s+/g, " ").trim();
        if (text) lines.push({ text, ...asBBox(line.bbox) });
      }
    }
    pages.push(lines);
  }
  return pages;
}

/** Index of the first page with a line containing `needle`, or -1. */
export function pageOf(pages: PdfLine[][], needle: string): number {
  return pages.findIndex((lines) => lines.some((line) => line.text.includes(needle)));
}

/**
 * Every page has the fixed footer (found by `footerMark`) with a 20pt gap above
 * it: the footer rule sits 8pt above its text, and a shaded total bar extends
 * about 7pt below its glyphs, so 20pt between the text boxes clears both.
 */
export function assertFooterClearsContent(pages: PdfLine[][], footerMark = "computer-generated") {
  expect(pages.length).toBeGreaterThan(0);
  for (const lines of pages) {
    const footer = lines.find((line) => line.text.includes(footerMark));
    expect(footer).toBeTruthy();
    const content = lines.filter((line) => line !== footer);
    expect(content.length).toBeGreaterThan(0);
    const contentBottom = Math.max(...content.map((line) => line.y1));
    expect(contentBottom).toBeLessThanOrEqual(footer!.y0 - 20);
  }
}
