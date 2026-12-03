import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAYSLIP_LINES,
  PAYEE_FIELDS,
  computePayslipTotals,
  daysInPayPeriod,
  formatDays,
  formatPayPeriod,
  isCalendarDate,
  lossOfPayDays,
  parsePayslip,
  payeeFieldLabel,
  payslipFilename,
  payslipTitle,
} from "@/lib/payslip";
import type { PayslipData } from "@/types/payslip";

function body(overrides: Record<string, unknown> = {}) {
  return {
    payeeType: "employee",
    payPeriod: "2026-11",
    payDate: "2026-11-30",
    company: { name: " MagickVoice LLP ", address: "Hyderabad,\nTelangana" },
    payee: { name: " Priya Sharma " },
    earnings: [
      { label: "Basic", amount: 45000 },
      { label: "House rent allowance", amount: "18000" },
    ],
    deductions: [{ label: "Professional tax", amount: 200 }],
    ...overrides,
  };
}

function parsed(overrides: Record<string, unknown> = {}): PayslipData {
  const result = parsePayslip(body(overrides));
  if (typeof result === "string") throw new Error(result);
  return result;
}

describe("computePayslipTotals", () => {
  it("nets deductions off the gross earnings, to the paisa", () => {
    expect(
      computePayslipTotals({
        earnings: [
          { label: "Basic", amount: 10000.1 },
          { label: "HRA", amount: 0.2 },
        ],
        deductions: [{ label: "PT", amount: 200.05 }],
      })
    ).toEqual({ grossEarnings: 10000.3, totalDeductions: 200.05, netPay: 9800.25 });
  });

  it("treats an empty deductions list as zero", () => {
    expect(computePayslipTotals({ earnings: [{ label: "Stipend", amount: 15000 }], deductions: [] }).netPay).toBe(15000);
  });
});

describe("parsePayslip", () => {
  it("normalizes a valid employee slip", () => {
    const data = parsed();
    expect(data.company.name).toBe("MagickVoice LLP");
    expect(data.payee).toEqual({ name: "Priya Sharma" });
    expect(data.earnings).toEqual([
      { label: "Basic", amount: 45000 },
      { label: "House rent allowance", amount: 18000 },
    ]);
    expect(data.attendance).toBeUndefined();
    expect(data.bank).toBeUndefined();
    expect(data.notes).toBeUndefined();
  });

  it("keeps only the payee fields that apply to the type", () => {
    const payee = {
      name: "Rahul",
      payeeId: "X-1",
      institution: "IIT Hyderabad",
      endDate: "2027-02-28",
      uan: "100123456789",
      pfNumber: "PF1",
      pan: "abcde1234f",
    };
    const employee = parsed({ payee });
    expect(employee.payee).toEqual({ name: "Rahul", payeeId: "X-1", uan: "100123456789", pfNumber: "PF1", pan: "ABCDE1234F" });

    const intern = parsed({ payeeType: "intern", payee });
    expect(intern.payee).toEqual({
      name: "Rahul",
      payeeId: "X-1",
      institution: "IIT Hyderabad",
      endDate: "2027-02-28",
      pan: "ABCDE1234F",
    });
  });

  it("drops rows without an amount but rejects an amount without a label", () => {
    const data = parsed({
      earnings: [
        { label: "Basic", amount: 1000 },
        { label: "Bonus", amount: "" },
        { label: "Arrears", amount: 0 },
        { label: "", amount: "" },
      ],
    });
    expect(data.earnings).toEqual([{ label: "Basic", amount: 1000 }]);
    expect(parsePayslip(body({ deductions: [{ label: " ", amount: 50 }] }))).toBe(
      "Every deduction with an amount needs a label"
    );
  });

  it("rejects negative or non-numeric amounts", () => {
    expect(parsePayslip(body({ earnings: [{ label: "Basic", amount: -1 }] }))).toBe("Earning amounts can't be negative");
    expect(parsePayslip(body({ deductions: [{ label: "TDS", amount: "abc" }] }))).toBe(
      "Every deduction amount must be a number"
    );
  });

  it("needs an earning, and deductions no larger than the earnings", () => {
    expect(parsePayslip(body({ earnings: [{ label: "Basic", amount: "" }] }))).toBe(
      "Add at least one earning with an amount"
    );
    expect(parsePayslip(body({ deductions: [{ label: "Advance", amount: 70000 }] }))).toBe(
      "Deductions can't be more than the gross earnings"
    );
    expect(parsed({ deductions: [{ label: "Advance", amount: 63000 }] }).deductions).toHaveLength(1);
  });

  it("caps the number of rows", () => {
    const many = Array.from({ length: 31 }, (_, i) => ({ label: `Line ${i}`, amount: 1 }));
    expect(parsePayslip(body({ earnings: many }))).toBe("A payslip can have at most 30 earnings");
  });

  it("requires the type, period, pay date, company and payee name", () => {
    expect(parsePayslip(null)).toBe("Invalid request body");
    expect(parsePayslip(body({ payeeType: "contractor" }))).toBe("Choose whether this is for an employee or an intern");
    expect(parsePayslip(body({ payPeriod: "2026-13" }))).toBe("A valid pay period (month) is required");
    expect(parsePayslip(body({ payDate: "30/11/2026" }))).toBe("A valid pay date is required");
    expect(parsePayslip(body({ company: { name: "" } }))).toBe("Company name is required");
    expect(parsePayslip(body({ payeeType: "intern", payee: { name: "" } }))).toBe("Intern name is required");
  });

  it("validates payee dates", () => {
    expect(parsePayslip(body({ payee: { name: "A", joiningDate: "April 2024" } }))).toBe(
      "Date of joining is not a valid date"
    );
    expect(
      parsePayslip(body({ payeeType: "intern", payee: { name: "A", joiningDate: "2026-09-01", endDate: "2026-08-01" } }))
    ).toBe("End date can't be before the start date");
  });

  it("parses attendance, defaulting paid days to the working days", () => {
    expect(parsed({ attendance: { workingDays: "", paidDays: "" } }).attendance).toBeUndefined();
    expect(parsed({ attendance: { workingDays: "22", paidDays: "" } }).attendance).toEqual({ workingDays: 22, paidDays: 22 });
    expect(parsed({ attendance: { workingDays: 22, paidDays: 20.5 } }).attendance).toEqual({
      workingDays: 22,
      paidDays: 20.5,
    });
    expect(parsePayslip(body({ attendance: { paidDays: 20 } }))).toBe(
      "Enter the working days for the paid days to count against"
    );
    expect(parsePayslip(body({ attendance: { workingDays: 31, paidDays: 20 } }))).toBe(
      "Working days must be between 1 and 30"
    );
    expect(parsePayslip(body({ attendance: { workingDays: 22, paidDays: 23 } }))).toBe(
      "Paid days must be between 0 and the working days"
    );
  });

  it("rounds before dropping zero rows, so a fraction of a paisa isn't printed", () => {
    const data = parsed({ earnings: [{ label: "Basic", amount: 1000 }, { label: "Dust", amount: 0.001 }] });
    expect(data.earnings).toEqual([{ label: "Basic", amount: 1000 }]);
    expect(parsePayslip(body({ earnings: [{ label: "Dust", amount: 0.004 }] }))).toBe("Add at least one earning with an amount");
  });

  it("only takes numbers or numeric strings as amounts and days", () => {
    expect(parsePayslip(body({ earnings: [{ label: "Basic", amount: true }] }))).toBe("Every earning amount must be a number");
    expect(parsePayslip(body({ earnings: [{ label: "Basic", amount: { n: 1 } }] }))).toBe(
      "Every earning amount must be a number"
    );
    expect(parsePayslip(body({ attendance: { workingDays: true } }))).toBe("Working days must be between 1 and 30");
    expect(parsePayslip(body({ attendance: { workingDays: 0.5 } }))).toBe("Working days must be between 1 and 30");
    expect(parsePayslip(body({ attendance: { workingDays: 22, paidDays: 21.25 } }))).toBe("Days must be whole or half days");
  });

  it("caps amounts just under ₹10 crore", () => {
    expect(parsed({ earnings: [{ label: "Basic", amount: 99999999.99 }] }).earnings[0].amount).toBe(99999999.99);
    expect(parsePayslip(body({ earnings: [{ label: "Basic", amount: 1e21 }] }))).toBe(
      "Earning amounts must be under ₹10 crore"
    );
  });

  it("treats non-text values as blank instead of printing [object Object]", () => {
    expect(parsePayslip(body({ payee: { name: { first: "A" } } }))).toBe("Employee name is required");
    expect(parsed({ notes: { text: "hi" }, company: { name: "Co", address: ["x"] } })).toMatchObject({
      company: { name: "Co", address: "" },
    });
    expect(parsed({ notes: { text: "hi" } }).notes).toBeUndefined();
  });

  it("limits text lengths and line counts", () => {
    const long = "x".repeat(121);
    expect(parsePayslip(body({ payee: { name: long } }))).toBe("Employee name can be at most 120 characters");
    expect(parsePayslip(body({ payee: { name: "A", designation: long } }))).toBe(
      "Designation can be at most 120 characters"
    );
    expect(parsePayslip(body({ company: { name: long } }))).toBe("Company name can be at most 120 characters");
    expect(parsePayslip(body({ company: { name: "Co", address: "a\nb\nc\nd\ne\nf\ng" } }))).toBe(
      "Company address can have at most 6 lines"
    );
    expect(parsePayslip(body({ earnings: [{ label: "x".repeat(81), amount: 1 }] }))).toBe(
      "Earning names can be at most 80 characters"
    );
    expect(parsePayslip(body({ notes: "x".repeat(501) }))).toBe("Notes can be at most 500 characters");
    expect(parsePayslip(body({ notes: Array.from({ length: 21 }, () => "n").join("\n") }))).toBe(
      "Notes can have at most 20 lines"
    );
    expect(parsePayslip(body({ paymentMode: "Bank transfer", bank: { bankName: long } }))).toBe(
      "Bank can be at most 120 characters"
    );
  });

  it("checks dates are real calendar days", () => {
    expect(isCalendarDate("2026-02-28")).toBe(true);
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2026-02-31")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
    expect(parsePayslip(body({ payDate: "2026-02-31" }))).toBe("A valid pay date is required");
    expect(parsePayslip(body({ payee: { name: "A", joiningDate: "2024-04-31" } }))).toBe(
      "Date of joining is not a valid date"
    );
  });

  it("accepts only the known payment modes and keeps bank details only for a bank transfer", () => {
    const bank = { bankName: "HDFC Bank", accountNumber: "5010", ifsc: "HDFC0001234" };
    expect(parsePayslip(body({ paymentMode: "Crypto" }))).toBe(
      "Payment mode must be one of: Bank transfer, UPI, Cheque, Cash"
    );
    expect(parsed({ paymentMode: "UPI", bank }).bank).toBeUndefined();
    expect(parsed({ bank }).bank).toBeUndefined();
    expect(parsed({ paymentMode: "Bank transfer", bank }).bank).toEqual(bank);
  });

  it("keeps payment details and notes only when given", () => {
    const data = parsed({
      paymentMode: "Bank transfer",
      bank: { bankName: "HDFC Bank", accountNumber: "5010", ifsc: "hdfc0001234" },
      notes: "  Arrears for October.  ",
    });
    expect(data.paymentMode).toBe("Bank transfer");
    expect(data.bank).toEqual({ bankName: "HDFC Bank", accountNumber: "5010", ifsc: "HDFC0001234" });
    expect(data.notes).toBe("Arrears for October.");
    expect(parsed({ paymentMode: "Bank transfer", bank: { bankName: "", accountNumber: "", ifsc: "" } }).bank).toBeUndefined();
  });
});

describe("labels and formatting", () => {
  it("names fields and the slip by payee type", () => {
    expect(payeeFieldLabel("payeeId", "employee")).toBe("Employee ID");
    expect(payeeFieldLabel("payeeId", "intern")).toBe("Intern ID");
    expect(payeeFieldLabel("joiningDate", "intern")).toBe("Start date");
    expect(payeeFieldLabel("pan", "intern")).toBe("PAN");
    expect(payslipTitle("employee")).toBe("Payslip");
    expect(payslipTitle("intern")).toBe("Stipend slip");
  });

  it("only offers statutory IDs to employees and internship fields to interns", () => {
    expect(PAYEE_FIELDS.employee).toContain("uan");
    expect(PAYEE_FIELDS.intern).not.toContain("uan");
    expect(PAYEE_FIELDS.intern).toContain("institution");
    expect(PAYEE_FIELDS.employee).not.toContain("endDate");
    expect(DEFAULT_PAYSLIP_LINES.intern).toEqual({ earnings: ["Stipend"], deductions: [] });
  });

  it("formats periods and days", () => {
    expect(formatPayPeriod("2026-11")).toBe("November 2026");
    expect(formatPayPeriod("bad")).toBe("bad");
    expect(daysInPayPeriod("2028-02")).toBe(29);
    expect(formatDays(21.5)).toBe("21.5");
    expect(lossOfPayDays({ workingDays: 22, paidDays: 22 })).toBe(0);
    expect(formatDays(22)).toBe("22");
    expect(lossOfPayDays({ workingDays: 22, paidDays: 20.5 })).toBe(1.5);
  });

  it("builds a safe filename", () => {
    expect(payslipFilename({ payeeType: "employee", payPeriod: "2026-11", payee: { name: "Priya Sharma / HR" } })).toBe(
      "payslip-Priya-Sharma-HR-2026-11.pdf"
    );
    expect(payslipFilename({ payeeType: "intern", payPeriod: "2026-11", payee: { name: "Rahul" } })).toBe(
      "stipend-slip-Rahul-2026-11.pdf"
    );
  });
});
