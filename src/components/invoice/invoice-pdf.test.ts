import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { InvoiceDocument } from "./InvoiceDocument";
import { ReceiptDocument } from "./ReceiptDocument";
import { amountInWords } from "@/lib/invoice";
import type { InvoiceData, ReceiptData } from "@/types/invoice";
import { assertFooterClearsContent, pageOf, readPdfPages, type PdfLine as Line } from "@/test/pdf";

function seller(): InvoiceData["seller"] {
  return {
    name: "MagickVoice LLP",
    address: "Hyderabad,\nTelangana, India",
    email: "praveen.b@magickvoice.com",
    gstin: "36ACHFM1035C1ZP",
  };
}

/** The 12-line invoice that put the footer through Balance Due. */
function reportedInvoice(): InvoiceData {
  return {
    invoiceNumber: "1793441885898",
    invoiceDate: "2026-11-01",
    dueDate: "2026-11-19",
    terms: "Custom",
    hsnSac: "998314",
    placeOfSupply: "Telangana",
    cgstRate: 9,
    sgstRate: 9,
    seller: seller(),
    customer: {
      name: "Samarthya Financial Services Pvt Ltd",
      gstin: "36ABJCS1117R1ZV",
    },
    lineItems: [
      { description: "[Samarthya Connect] AI Call pulses", quantity: 95948, rate: 4 },
      { description: "[Samarthya Connect] AI Unconnected", quantity: 115603, rate: 0.2 },
      { description: "[Samarthya Connect] IVR unconnected", quantity: 110489, rate: 0.2 },
      { description: "[Samarthya Connect] IVR Connected", quantity: 35527, rate: 2 },
      { description: "[Samarthya Connect] Concurrency", quantity: 50, rate: 1000 },
      { description: "[Samarthya Connect] DID", quantity: 56, rate: 800 },
      { description: "[Magickvoice] AI call pulses", quantity: 5839, rate: 4 },
      { description: "[Magickvoice] AI Unconnected", quantity: 26049, rate: 0.2 },
      { description: "[Magickvoice] IVR Unconnected", quantity: 32284, rate: 0.2 },
      { description: "[Magickvoice] IVR connected", quantity: 6373, rate: 2 },
      { description: "[Magickvoice] Concurrency", quantity: 20, rate: 1000 },
      { description: "[Magickvoice] DID", quantity: 13, rate: 599 },
    ],
    discount: { type: "fixed", value: 300000, description: "Advance credits" },
    bank: {
      accountName: "MAGICKVOICE LLP",
      accountNumber: "0054815490",
      accountType: "Current",
      ifsc: "KKBK0007502",
    },
  };
}

function shortInvoice(lines: number): InvoiceData {
  return {
    ...reportedInvoice(),
    invoiceNumber: `short-${lines}`,
    lineItems: Array.from({ length: lines }, (_, i) => ({
      description: `Consulting day ${i + 1}`,
      quantity: 1,
      rate: 1000,
    })),
    discount: undefined,
  };
}

function reportedReceipt(): ReceiptData {
  const invoice = reportedInvoice();
  return {
    ...invoice,
    receiptNumber: "R-1793441885898",
    payment: {
      method: "Bank Transfer",
      reference: "UTR9988776655",
      paidOn: "2026-11-02",
      amountReceived: 437095.6,
    },
  };
}

async function renderInvoice(data: InvoiceData): Promise<Buffer> {
  return renderToBuffer(createElement(InvoiceDocument, { data }));
}

async function renderReceipt(data: ReceiptData): Promise<Buffer> {
  return renderToBuffer(createElement(ReceiptDocument, { data }));
}

function assertSummaryStaysTogether(pages: Line[][], wordsLabel: string, detailsLabel: string) {
  const totalsPage = pageOf(pages, "Sub Total");
  expect(totalsPage).toBeGreaterThanOrEqual(0);
  expect(pageOf(pages, wordsLabel)).toBe(totalsPage);
  expect(pageOf(pages, detailsLabel)).toBe(totalsPage);
  expect(pageOf(pages, "Balance Due")).toBeGreaterThanOrEqual(0);
  const balancePages = pages
    .map((lines, index) => (lines.some((line) => line.text.includes("Balance Due")) ? index : -1))
    .filter((index) => index >= 0);
  expect(balancePages).toContain(totalsPage);
}

describe("invoice PDF layout", () => {
  it("keeps the reported 12-line invoice footer clear of Balance Due", async () => {
    const pages = readPdfPages(await renderInvoice(reportedInvoice()));

    assertFooterClearsContent(pages);
    assertSummaryStaysTogether(pages, "Total In Words", "Please Pay at");

    const phrase = "Indian Rupee Four Lakh Thirty-Seven Thousand Ninety-Five And Sixty Paise Only";
    const wordsPage = pages[pageOf(pages, "Total In Words")];
    const phraseLines = wordsPage.filter(
      (line) => line.text.includes("Indian Rupee") || line.text.includes("Paise Only")
    );
    expect(phraseLines).toHaveLength(1);
    expect(phraseLines[0].text).toContain(phrase);
    expect(phraseLines[0].x1 - phraseLines[0].x0).toBeGreaterThan(300);
  });

  it("still fits a one-line and a two-line invoice on a single page", async () => {
    for (const count of [1, 2]) {
      const pages = readPdfPages(await renderInvoice(shortInvoice(count)));
      expect(pages).toHaveLength(1);
      assertFooterClearsContent(pages);
      assertSummaryStaysTogether(pages, "Total In Words", "Please Pay at");
    }
  });

  it("wraps a crore-scale amount on word boundaries inside a wide box", async () => {
    const data = shortInvoice(1);
    data.cgstRate = 0;
    data.sgstRate = 0;
    data.lineItems = [{ description: "Annual retainer", quantity: 1, rate: 99999999.99 }];
    const phrase = amountInWords(99999999.99);
    const pages = readPdfPages(await renderInvoice(data));
    assertFooterClearsContent(pages);

    const related = pages
      .flat()
      .filter((line) => line.text.includes("Indian Rupee") || line.text.includes("Paise Only") || line.text.includes("Total In Words"));
    const joined = related
      .map((line) => line.text.replace("Total In Words:", "").trim())
      .join(" ")
      .replace(/\s+/g, " ");
    expect(joined).toBe(phrase);
    const widest = Math.max(...related.map((line) => line.x1 - line.x0));
    expect(widest).toBeGreaterThan(300);
    for (const line of related) {
      expect(line.x1).toBeLessThanOrEqual(575);
    }
  });

  it("does not let a long table run into the footer", async () => {
    const data = shortInvoice(36);
    data.discount = undefined;
    const pages = readPdfPages(await renderInvoice(data));
    expect(pages.length).toBeGreaterThan(1);
    assertFooterClearsContent(pages);
    assertSummaryStaysTogether(pages, "Total In Words", "Please Pay at");
  });

  it("keeps a full receipt footer clear of the totals", async () => {
    const pages = readPdfPages(await renderReceipt(reportedReceipt()));
    assertFooterClearsContent(pages);
    assertSummaryStaysTogether(pages, "Received In Words", "Payment Details");

    const short = reportedReceipt();
    short.lineItems = short.lineItems.slice(0, 2);
    short.payment.amountReceived = 2000;
    const shortPages = readPdfPages(await renderReceipt(short));
    expect(shortPages).toHaveLength(1);
    assertFooterClearsContent(shortPages);
    assertSummaryStaysTogether(shortPages, "Received In Words", "Payment Details");
  });
});
