import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import * as mupdf from "mupdf";
import { PayslipDocument } from "./PayslipDocument";
import { parsePayslip } from "@/lib/payslip";
import type { PayslipData } from "@/types/payslip";

interface Line {
  text: string;
  y0: number;
  y1: number;
}

function slip(overrides: Record<string, unknown> = {}): PayslipData {
  const data = parsePayslip({
    payeeType: "employee",
    payPeriod: "2026-11",
    payDate: "2026-11-30",
    company: { name: "MagickVoice LLP", address: "Hyderabad,\nTelangana, India" },
    payee: {
      name: "Priya Sharma",
      payeeId: "MV-014",
      designation: "Senior software engineer",
      joiningDate: "2024-04-01",
      pan: "ABCDE1234F",
      uan: "100123456789",
    },
    attendance: { workingDays: 22, paidDays: 21 },
    earnings: [
      { label: "Basic", amount: 45000 },
      { label: "House rent allowance", amount: 18000 },
      { label: "Special allowance", amount: 12000 },
    ],
    deductions: [
      { label: "Provident fund", amount: 1800 },
      { label: "Professional tax", amount: 200 },
    ],
    paymentMode: "Bank transfer",
    bank: { bankName: "HDFC Bank", accountNumber: "50100123456789", ifsc: "HDFC0001234" },
    notes: "Includes one day of loss of pay.",
    ...overrides,
  });
  if (typeof data === "string") throw new Error(data);
  return data;
}

async function readPages(data: PayslipData): Promise<Line[][]> {
  const pdf = await renderToBuffer(createElement(PayslipDocument, { data }) as Parameters<typeof renderToBuffer>[0]);
  const doc = mupdf.Document.openDocument(new Uint8Array(pdf), "application/pdf");
  const pages: Line[][] = [];
  for (let i = 0; i < doc.countPages(); i += 1) {
    const structured = JSON.parse(doc.loadPage(i).toStructuredText("preserve-whitespace").asJSON()) as {
      blocks?: { lines?: { bbox: { y: number; h: number }; text?: string }[] }[];
    };
    const lines: Line[] = [];
    for (const block of structured.blocks ?? []) {
      for (const line of block.lines ?? []) {
        const text = (line.text ?? "").replace(/\s+/g, " ").trim();
        if (text) lines.push({ text, y0: line.bbox.y, y1: line.bbox.y + line.bbox.h });
      }
    }
    pages.push(lines);
  }
  return pages;
}

const allText = (pages: Line[][]) => pages.flat().map((l) => l.text).join("\n");
const pageOf = (pages: Line[][], needle: string) => pages.findIndex((lines) => lines.some((l) => l.text.includes(needle)));

function assertFooterClearsContent(pages: Line[][]) {
  for (const lines of pages) {
    const footer = lines.find((l) => l.text.includes("computer-generated"));
    expect(footer).toBeTruthy();
    const contentBottom = Math.max(...lines.filter((l) => l !== footer).map((l) => l.y1));
    expect(contentBottom).toBeLessThanOrEqual(footer!.y0 - 20);
  }
}

describe("payslip PDF", () => {
  it("prints an employee payslip on one page with its totals and details", async () => {
    const pages = await readPages(slip());
    expect(pages).toHaveLength(1);
    assertFooterClearsContent(pages);
    const text = allText(pages);
    expect(text).toContain("PAYSLIP");
    expect(text).toContain("For November 2026");
    expect(text).toContain("Employee ID");
    expect(text).toContain("UAN");
    expect(text).toContain("75,000.00"); // gross
    expect(text).toContain("2,000.00"); // deductions
    expect(text).toContain("₹73,000.00"); // net
    expect(text).toContain("Indian Rupee Seventy-Three Thousand Only");
    expect(text).toContain("Loss of pay days");
    expect(text).toContain("Account number: 50100123456789");
    expect(text).toContain("Includes one day of loss of pay.");
  });

  it("prints a stipend slip for an intern without employee-only fields", async () => {
    const pages = await readPages(
      slip({
        payeeType: "intern",
        payee: { name: "Rahul Verma", institution: "IIT Hyderabad", uan: "100123456789", endDate: "2027-02-28" },
        attendance: undefined,
        earnings: [{ label: "Stipend", amount: 20000 }],
        deductions: [],
        paymentMode: "UPI",
        bank: undefined,
        notes: "",
      })
    );
    expect(pages).toHaveLength(1);
    assertFooterClearsContent(pages);
    const text = allText(pages);
    expect(text).toContain("STIPEND SLIP");
    expect(text).toContain("INTERN");
    expect(text).toContain("Institution");
    expect(text).toContain("End date");
    expect(text).toContain("No deductions");
    expect(text).toContain("computer-generated stipend slip");
    expect(text).not.toContain("UAN");
    expect(text).not.toContain("Working days");
    expect(text).not.toContain("Notes");
  });

  it("keeps totals, net pay and payment details together when rows spill onto a second page", async () => {
    const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ label: `${prefix} ${i + 1}`, amount: 100 }));
    const pages = await readPages(slip({ earnings: many("Allowance", 30), deductions: many("Recovery", 30) }));
    expect(pages.length).toBeGreaterThan(1);
    assertFooterClearsContent(pages);
    const totalsPage = pageOf(pages, "Gross earnings");
    expect(pageOf(pages, "Net pay in words")).toBe(totalsPage);
    expect(pageOf(pages, "Payment details")).toBe(totalsPage);
  });

  it("lets the longest allowed notes run onto the next page without squashing the slip", async () => {
    // Before notes left the no-wrap block, ~45 short lines collapsed the whole page.
    const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ label: `${prefix} ${i + 1}`, amount: 100 }));
    const notes = Array.from({ length: 20 }, (_, i) => `Note line ${i + 1}: ${"x".repeat(8)}`).join("\n");
    expect(notes.length).toBeLessThanOrEqual(500);
    const pages = await readPages(slip({ earnings: many("Allowance", 30), deductions: many("Recovery", 30), notes }));
    assertFooterClearsContent(pages);
    const first = pages[0];
    // The header still stands apart: title above the period, logo-side company name below both.
    const y = (needle: string) => first.find((l) => l.text.includes(needle))!.y0;
    expect(y("For November 2026")).toBeGreaterThan(y("PAYSLIP") + 10);
    expect(y("MagickVoice LLP")).toBeGreaterThan(y("For November 2026") + 20);
    expect(allText(pages)).toContain("Note line 20");
    expect(pageOf(pages, "Net pay in words")).toBe(pageOf(pages, "Gross earnings"));
  });

  it("wraps the longest allowed names inside their columns", async () => {
    const label = "Special allowance for night shifts and weekend on-call support rotations, Q3";
    expect(label.length).toBeLessThanOrEqual(80);
    const pages = await readPages(
      slip({
        payee: { name: "A".repeat(60) + " " + "B".repeat(59), designation: "Principal ".repeat(12).trim() },
        earnings: [{ label, amount: 99999999.99 }],
        deductions: [{ label, amount: 1 }],
      })
    );
    expect(pages).toHaveLength(1);
    assertFooterClearsContent(pages);
    expect(allText(pages)).toContain("9,99,99,999.99");
  });
});
