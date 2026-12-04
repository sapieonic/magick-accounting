import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PayslipsPage from "./page";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { useRouter } from "next/navigation";
import { byAmount } from "@/test/amount";

const toast = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: vi.fn(() => ({ replace: vi.fn() })) }));
vi.mock("@/lib/api", () => ({ api: { get: vi.fn(), postBlob: vi.fn() } }));
vi.mock("@/lib/download", () => ({ downloadBlob: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/hooks/useTitle", () => ({ useTitle: vi.fn() }));
vi.mock("@/components/ui/Toast", () => ({ useToast: vi.fn(() => ({ toast })) }));

import { downloadBlob } from "@/lib/download";

async function renderPage({ admin = true } = {}) {
  const replace = vi.fn();
  vi.mocked(useRouter).mockReturnValue({ replace } as never);
  vi.mocked(useAuth).mockReturnValue({ isAdmin: admin, user: { email: "admin@example.com" } } as never);
  vi.mocked(api.get).mockResolvedValue({
    settings: { sellerName: "MagickVoice LLP", sellerAddress: "Hyderabad\nTelangana" },
  });
  render(<PayslipsPage />);
  if (admin) await screen.findByRole("heading", { name: "Generate payslip" });
  return { replace };
}

describe("PayslipsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends non-admins back to the dashboard", async () => {
    const { replace } = await renderPage({ admin: false });
    expect(replace).toHaveBeenCalledWith("/dashboard");
    expect(screen.queryByRole("heading", { name: "Generate payslip" })).not.toBeInTheDocument();
  });

  it("fills the company from the invoice defaults", async () => {
    await renderPage();
    expect(api.get).toHaveBeenCalledWith("/api/invoice-settings");
    expect(screen.getByDisplayValue("MagickVoice LLP")).toBeInTheDocument();
  });

  it("starts an employee slip with salary rows and statutory fields", async () => {
    await renderPage();
    expect(screen.getByRole("button", { name: "Employee" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByDisplayValue("Basic")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Provident fund")).toBeInTheDocument();
    expect(screen.getByLabelText("UAN")).toBeInTheDocument();
    expect(screen.getByLabelText("Employee ID")).toBeInTheDocument();
    expect(screen.queryByLabelText("Institution")).not.toBeInTheDocument();
  });

  it("switches to an intern's fields and stipend rows", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("button", { name: "Intern" }));

    expect(screen.getByLabelText("Intern ID")).toBeInTheDocument();
    expect(screen.getByLabelText("Institution")).toBeInTheDocument();
    expect(screen.getByLabelText("End date")).toBeInTheDocument();
    expect(screen.queryByLabelText("UAN")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("Stipend")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Basic")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Deduction 1 name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate stipend slip" })).toBeInTheDocument();
  });

  it("keeps rows whose names were edited when the type changes", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("button", { name: "Add earning" }));
    await user.type(screen.getByLabelText("Earning 4 name"), "Bonus");
    await user.click(screen.getByRole("button", { name: "Intern" }));
    expect(screen.getByDisplayValue("Basic")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Bonus")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Stipend")).not.toBeInTheDocument();
  });

  it("names the payee and company fields apart", async () => {
    const user = userEvent.setup();
    await renderPage();
    expect(screen.getByRole("textbox", { name: "Employee name" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Company name" })).toHaveValue("MagickVoice LLP");
    await user.click(screen.getByRole("button", { name: "Intern" }));
    expect(screen.getByRole("textbox", { name: "Intern name" })).toBeInTheDocument();
  });

  it("picks the pay period with month and year selects", async () => {
    const user = userEvent.setup();
    vi.mocked(api.postBlob).mockResolvedValue(new Blob(["pdf"]));
    await renderPage();
    await user.selectOptions(screen.getByRole("combobox", { name: "Month" }), "March");
    await user.selectOptions(screen.getByRole("combobox", { name: "Year" }), String(new Date().getFullYear() - 1));
    expect(screen.getByText(`March ${new Date().getFullYear() - 1}`)).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("e.g. Priya Sharma"), "Priya");
    await user.type(screen.getByLabelText("Earning 1 amount in rupees"), "1000");
    await user.click(screen.getByRole("button", { name: "Generate payslip" }));
    await waitFor(() => expect(api.postBlob).toHaveBeenCalled());
    expect(vi.mocked(api.postBlob).mock.calls[0][1]).toMatchObject({ payPeriod: `${new Date().getFullYear() - 1}-03` });
  });

  it("shows no deductions as ₹0.00, not a negative zero", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("button", { name: "Intern" }));
    expect(screen.queryByText(byAmount("-₹0.00"))).not.toBeInTheDocument();
  });

  it("keeps entered amounts when the type changes", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.type(screen.getByLabelText("Earning 1 amount in rupees"), "45000");
    await user.click(screen.getByRole("button", { name: "Intern" }));
    expect(screen.getByDisplayValue("Basic")).toBeInTheDocument();
    expect(screen.getByDisplayValue("45000")).toBeInTheDocument();
  });

  it("previews gross, deductions and net pay", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.type(screen.getByLabelText("Earning 1 amount in rupees"), "45000");
    await user.type(screen.getByLabelText("Earning 2 amount in rupees"), "18000");
    await user.type(screen.getByLabelText("Deduction 2 amount in rupees"), "200");

    expect(screen.getAllByText(byAmount("₹63,000.00")).length).toBeGreaterThan(0);
    expect(screen.getByText(byAmount("-₹200.00"))).toBeInTheDocument();
    expect(screen.getByText(byAmount("₹62,800.00"))).toBeInTheDocument();
    expect(screen.getByText("Indian Rupee Sixty-Two Thousand Eight Hundred Only")).toBeInTheDocument();
  });

  it("adds and removes rows; deductions can be emptied but one earning stays", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("button", { name: "Intern" }));
    expect(screen.getByRole("button", { name: "Remove earning 1" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Add deduction" }));
    expect(screen.getByLabelText("Deduction 1 name")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove deduction 1" }));
    expect(screen.queryByLabelText("Deduction 1 name")).not.toBeInTheDocument();
  });

  it("blocks a slip whose deductions exceed its earnings, without calling the server", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.type(screen.getByPlaceholderText("e.g. Priya Sharma"), "Priya");
    await user.type(screen.getByLabelText("Earning 1 amount in rupees"), "1000");
    await user.type(screen.getByLabelText("Deduction 1 amount in rupees"), "2000");
    expect(screen.getByText("Deductions are more than the gross earnings.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Generate payslip" }));
    expect(toast).toHaveBeenCalledWith("Deductions can't be more than the gross earnings", "error");
    expect(api.postBlob).not.toHaveBeenCalled();
  });

  it("posts the parsed slip and downloads it", async () => {
    const user = userEvent.setup();
    const blob = new Blob(["pdf"]);
    vi.mocked(api.postBlob).mockResolvedValue(blob);
    await renderPage();
    await user.click(screen.getByRole("button", { name: "Intern" }));
    await user.type(screen.getByPlaceholderText("e.g. Rahul Verma"), "Rahul Verma");
    await user.type(screen.getByLabelText("Institution"), "IIT Hyderabad");
    await user.type(screen.getByLabelText("Earning 1 amount in rupees"), "20000");
    await user.selectOptions(screen.getByLabelText("Payment mode"), "UPI");
    await user.click(screen.getByRole("button", { name: "Generate stipend slip" }));

    await waitFor(() => expect(api.postBlob).toHaveBeenCalled());
    const [url, payload] = vi.mocked(api.postBlob).mock.calls[0];
    expect(url).toBe("/api/payslips/generate");
    expect(payload).toMatchObject({
      payeeType: "intern",
      company: { name: "MagickVoice LLP", address: "Hyderabad\nTelangana" },
      payee: { name: "Rahul Verma", institution: "IIT Hyderabad" },
      earnings: [{ label: "Stipend", amount: 20000 }],
      deductions: [],
      paymentMode: "UPI",
    });
    expect(payload).not.toHaveProperty("bank");
    expect(payload).not.toHaveProperty("attendance");
    await waitFor(() =>
      expect(downloadBlob).toHaveBeenCalledWith(blob, expect.stringMatching(/^stipend-slip-Rahul-Verma-\d{4}-\d{2}\.pdf$/))
    );
  });

  it("asks for bank details only for a bank transfer", async () => {
    const user = userEvent.setup();
    await renderPage();
    expect(screen.getByLabelText("IFSC")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Payment mode"), "Cash");
    expect(screen.queryByLabelText("IFSC")).not.toBeInTheDocument();
  });
});
