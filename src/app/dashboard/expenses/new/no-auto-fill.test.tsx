import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LoginPage from "@/app/page";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import NewExpensePage from "./page";

// A deployment without AI auto-fill (the switch is fixed at build time).
vi.mock("@/lib/features", () => ({ RECEIPT_AUTO_FILL: false }));

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/lib/api", () => ({ api: { get: vi.fn(), post: vi.fn(), postFormData: vi.fn() } }));

describe("without receipt auto-fill", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear(); // the upload dialog would open on arrival
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(useAuth).mockReturnValue({ user: null, isAdmin: false, loading: false } as any);
    vi.mocked(api.get).mockResolvedValue({ departments: [], categories: [], currencies: [] });
  });

  it("attaches a receipt quietly, without trying to read it", async () => {
    render(<NewExpensePage />);
    const zone = await screen.findByTestId("receipt-dropzone");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(zone).toHaveTextContent("Click, drag & drop, or paste a receipt");

    await userEvent.upload(
      zone.querySelector("input[type=file]") as HTMLInputElement,
      new File(["receipt"], "dinner.png", { type: "image/png" })
    );

    expect(await screen.findByText("dinner.png")).toBeInTheDocument();
    expect(api.postFormData).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(screen.queryByText(/read this receipt/i)).not.toBeInTheDocument();
  });

  it("doesn't promise it on the sign-in page", () => {
    render(<LoginPage />);
    expect(screen.queryByText(/auto-fill|read for you|read from the bill/i)).not.toBeInTheDocument();
  });
});
