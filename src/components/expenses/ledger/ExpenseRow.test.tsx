import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import ExpenseRow from "./ExpenseRow";
import { api } from "@/lib/api";
import type { ExpenseListItem } from "@/types/expense";
import { byAmount } from "@/test/amount";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/ui/Toast", () => ({
  useToast: vi.fn(() => ({ toast: vi.fn() })),
}));

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn() },
}));

const USD = { _id: "usd", code: "USD", name: "US Dollar", symbol: "$", isBase: false };

function makeExpense(overrides: Partial<ExpenseListItem> = {}): ExpenseListItem {
  return {
    _id: "exp-1",
    title: "Team dinner",
    amount: 100,
    amountInBaseCurrency: 8350,
    currency: USD,
    date: "2026-10-13T00:00:00.000Z",
    description: "",
    paymentSource: "company",
    category: { _id: "cat", name: "Meals & Entertainment" },
    department: { _id: "dep", name: "Sales" },
    createdBy: { _id: "u1", name: "Asha Rao", email: "asha@example.com" },
    trip: { _id: "trip-1", name: "Pune visit" },
    travelType: "food",
    ...overrides,
  };
}

function renderRow(props: Partial<React.ComponentProps<typeof ExpenseRow>> = {}) {
  const onSelect = vi.fn();
  const utils = render(
    <ExpenseRow expense={makeExpense()} selected={false} onSelect={onSelect} editHref="/edit" {...props} />
  );
  return { onSelect, ...utils };
}

/** The register's Status column (from a 900px list). */
function statusCell(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>("[data-row-status]")!;
}

/** The status badge in the title's sub-line (below 900px), outside the Status column. */
function subLineBadge(container: HTMLElement, label: string): HTMLElement | undefined {
  return within(container)
    .getAllByText(label)
    .find((el) => !el.closest("[data-row-status]"));
}

describe("ExpenseRow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockResolvedValue({ downloadUrl: "https://example.com/r.pdf" });
  });

  it("shows the bill amount with its INR equivalent and opens on click", () => {
    const { onSelect } = renderRow();
    expect(screen.getByText(byAmount("$100.00"))).toBeInTheDocument();
    expect(screen.getByText(byAmount("₹8,350.00"))).toBeInTheDocument();

    const title = screen.getByRole("button", { name: "Team dinner" });
    expect(title).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(title);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("marks receipts and linked assets, and links the trip in flat lists", () => {
    renderRow({
      expense: makeExpense({ receiptKey: "r/1.pdf", receiptFilename: "1.pdf", linkedAssetCount: 2 }),
      showTripLink: true,
    });
    expect(screen.getByRole("img", { name: "Receipt attached" })).toBeInTheDocument();
    expect(screen.getByTitle("2 linked assets")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pune visit/ })).toHaveAttribute("href", "/dashboard/trips/trip-1");
  });

  it("only offers the quick actions its caller handles", () => {
    const onDelete = vi.fn();
    renderRow({ onDelete });
    expect(screen.getByRole("link", { name: "Edit Team dinner" })).toHaveAttribute("href", "/edit");
    expect(screen.queryByRole("button", { name: /Remove Team dinner/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete Team dinner" }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ _id: "exp-1" }));
  });

  it("offers the Delete quick action only where the viewer may delete the expense", () => {
    const submitter = { viewerId: "u1", viewerRole: "user" as const };
    const { rerender } = render(
      <ExpenseRow
        expense={makeExpense({ approvalStatus: "pending" })}
        selected={false}
        onSelect={vi.fn()}
        editHref="/edit"
        onDelete={vi.fn()}
        review={submitter}
      />
    );
    expect(screen.getByRole("button", { name: "Delete Team dinner" })).toBeInTheDocument();

    // Approved: only the master admin deletes it; opening the row says why.
    rerender(
      <ExpenseRow
        expense={makeExpense({ approvalStatus: "approved" })}
        selected
        onSelect={vi.fn()}
        editHref="/edit"
        onDelete={vi.fn()}
        review={submitter}
      />
    );
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
    expect(
      screen.getByText("Approved expenses are part of the books, so only the master admin can delete them.")
    ).toBeInTheDocument();
  });

  it("opens the detail under the row with every payer of a shared bill", () => {
    renderRow({
      selected: true,
      expense: makeExpense({
        paymentSource: "multiple",
        payments: [
          { paidBy: { name: "Asha Rao" }, amount: 60, source: "pocket" },
          { paidBy: { name: "Ravi Iyer" }, amount: 40, source: "company" },
        ],
        linkedAssetCount: 1,
        gstAmount: 5,
      }),
    });

    const detail = document.getElementById("expense-detail-exp-1")!;
    expect(screen.getByRole("button", { name: "Team dinner" })).toHaveAttribute("aria-controls", "expense-detail-exp-1");
    expect(within(detail).getByText("Ravi Iyer")).toBeInTheDocument();
    expect(within(detail).getByText(byAmount("$60.00"))).toBeInTheDocument();
    expect(within(detail).getByText("= ₹8,350.00 at ₹83.50 per USD, fixed on entry")).toBeInTheDocument();
    expect(within(detail).getByText(byAmount("$5.00"))).toBeInTheDocument();
    expect(within(detail).getByRole("link", { name: "1 linked asset" })).toHaveAttribute("href", "/dashboard/assets");
    expect(within(detail).getByRole("link", { name: /Pune visit/ })).toHaveAttribute("href", "/dashboard/trips/trip-1");
    expect(within(detail).getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/edit");
  });

  it("names the category in the narrow sub-line, where the glyph stands in for the column", () => {
    renderRow();
    // The narrow layout's sub-line (the wide one shows the payer; the source is the icon).
    expect(screen.getByText("Meals & Entertainment · 13 Oct · Asha Rao")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Company account" })).toBeInTheDocument();
    expect(screen.queryByText("Company account")).not.toBeInTheDocument();
  });

  it("marks pocket, company and split bills with an icon instead of the source words", () => {
    const { rerender } = renderRow({ expense: makeExpense({ paymentSource: "pocket" }) });
    expect(screen.getByRole("img", { name: "Pocket" })).toHaveClass("ring-pocket");

    rerender(
      <ExpenseRow
        expense={makeExpense({ paymentSource: "split", pocketAmount: 40, pocketAmountInBaseCurrency: 40 })}
        selected={false}
        onSelect={vi.fn()}
        editHref="/edit"
      />
    );
    expect(screen.getByRole("img", { name: "Split" })).toBeInTheDocument();

    rerender(
      <ExpenseRow
        expense={makeExpense({
          paymentSource: "multiple",
          payments: [
            { paidBy: { name: "Asha Rao" }, amount: 60, source: "pocket" },
            { paidBy: { name: "Ravi Iyer" }, amount: 40, source: "company" },
          ],
        })}
        selected={false}
        onSelect={vi.fn()}
        editHref="/edit"
      />
    );
    expect(screen.getByRole("img", { name: "Company and pocket" })).toBeInTheDocument();
  });

  it("reads a several-people bill as pocket or company when every payer used the same source", () => {
    const { rerender } = renderRow({
      expense: makeExpense({
        paymentSource: "multiple",
        payments: [
          { paidBy: { name: "Asha Rao" }, amount: 60, source: "pocket" },
          { paidBy: { name: "Ravi Iyer" }, amount: 40, source: "pocket" },
        ],
      }),
    });
    expect(screen.getByRole("img", { name: "Pocket" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Company and pocket" })).not.toBeInTheDocument();

    rerender(
      <ExpenseRow
        expense={makeExpense({
          paymentSource: "multiple",
          payments: [
            { paidBy: { name: "Asha Rao" }, amount: 60, source: "company" },
            { paidBy: { name: "Ravi Iyer" }, amount: 40, source: "company" },
          ],
        })}
        selected={false}
        onSelect={vi.fn()}
        editHref="/edit"
      />
    );
    expect(screen.getByRole("img", { name: "Company account" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Company and pocket" })).not.toBeInTheDocument();
  });

  it("keeps the payment chip above the row click target, and a click on it still opens the row", () => {
    const { onSelect } = renderRow();
    const chip = screen.getByRole("img", { name: "Company account" });
    // A neutral chip with a hairline ring, so it still reads as a chip on the selected row's accent fill.
    expect(chip).toHaveAttribute("title", "Company account");
    expect(chip).toHaveClass("ring-inset", "ring-rule");
    expect(chip.parentElement).toHaveClass("relative", "z-10");
    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("marks where the expense was added: Telegram or the portal", () => {
    const { onSelect, rerender } = renderRow({ expense: makeExpense({ source: "telegram" }) });
    const telegram = screen.getByRole("img", { name: "Added via Telegram" });
    expect(telegram).toHaveAttribute("title", "Added via Telegram");
    expect(telegram.querySelector("svg")).not.toBeNull();
    // Above the row's click layer so its name shows on hover; a click still opens the row.
    expect(telegram.parentElement).toHaveClass("relative", "z-10");
    fireEvent.click(telegram);
    expect(onSelect).toHaveBeenCalledTimes(1);

    rerender(<ExpenseRow expense={makeExpense({ source: "portal" })} selected={false} onSelect={onSelect} editHref="/edit" />);
    expect(screen.getByRole("img", { name: "Added in the portal" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Added via Telegram" })).not.toBeInTheDocument();
  });

  it("shows no source mark, and leaves no empty slot, when the source is missing or unknown", () => {
    const { container, rerender, onSelect } = renderRow({ expense: makeExpense({ source: undefined }) });
    expect(screen.queryByRole("img", { name: /^Added / })).not.toBeInTheDocument();
    const wrappers = () => container.querySelectorAll("span.relative.z-10.cursor-pointer").length;
    // Only the payment chip's wrapper.
    expect(wrappers()).toBe(1);

    // A source a newer server knows and this build doesn't.
    const unknown = makeExpense({ source: "email" as never });
    rerender(<ExpenseRow expense={unknown} selected={false} onSelect={onSelect} editHref="/edit" />);
    expect(screen.queryByRole("img", { name: /^Added / })).not.toBeInTheDocument();
    expect(wrappers()).toBe(1);
  });

  it("names the source in the open detail, with the mark there only decorative", () => {
    const { rerender, onSelect } = renderRow({ expense: makeExpense({ source: "telegram" }), selected: true });
    let detail = document.getElementById("expense-detail-exp-1")!;
    expect(within(detail).getByText("Added via")).toBeInTheDocument();
    expect(within(detail).getByText("Telegram")).toBeInTheDocument();
    const mark = detail.querySelector('[data-source="telegram"]')!;
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark).not.toHaveAttribute("role");

    rerender(<ExpenseRow expense={makeExpense({ source: "portal" })} selected onSelect={onSelect} editHref="/edit" />);
    detail = document.getElementById("expense-detail-exp-1")!;
    expect(within(detail).getByText("Portal")).toBeInTheDocument();
    expect(detail.querySelector('[data-source="portal"]')).toHaveAttribute("aria-hidden", "true");
  });

  it("leaves the Added via line out of the detail when the source isn't recorded", () => {
    renderRow({ expense: makeExpense({ source: undefined }), selected: true });
    const detail = document.getElementById("expense-detail-exp-1")!;
    expect(within(detail).queryByText("Added via")).not.toBeInTheDocument();
  });

  it("keeps the hover toolbar out of reach until it shows, and off hover-less screens", () => {
    renderRow({ onDelete: vi.fn() });
    const toolbar = screen.getByTestId("row-actions");
    // Invisible (opacity-0) controls mustn't take taps on touch screens.
    expect(toolbar).toHaveClass("pointer-events-none", "group-hover:pointer-events-auto", "focus-within:pointer-events-auto");
    expect(toolbar).toHaveClass("hidden", "sm:[@media(hover:hover)]:flex");
    expect(toolbar).not.toHaveClass("sm:flex");
  });

  it("stacks the hover toolbar over the amount, which hides meanwhile, in a cell sized to the wider", () => {
    renderRow({ onDelete: vi.fn(), onRemoveFromTrip: vi.fn() });
    const toolbar = screen.getByTestId("row-actions");
    const amount = screen.getByText(byAmount("$100.00")).parentElement!;
    // One grid area of one cell: the cell grows to fit the toolbar, so it never
    // reaches over the category or title columns.
    expect(toolbar.parentElement).toBe(amount.parentElement);
    expect(toolbar.parentElement).toHaveClass("grid", "justify-items-end");
    expect(toolbar).toHaveClass("[grid-area:1/1]");
    expect(amount).toHaveClass("[grid-area:1/1]");
    expect(toolbar).not.toHaveClass("absolute");
    expect(amount).toHaveClass("sm:[@media(hover:hover)]:group-hover:invisible");
  });

  it("names an untagged trip expense by its category, not 'Untagged'", () => {
    renderRow({ variant: "trip", expense: makeExpense({ travelType: null }) });
    expect(screen.getByText("Meals & Entertainment · 13 Oct · Asha Rao")).toBeInTheDocument();
    expect(screen.queryByText(/Untagged/)).not.toBeInTheDocument();
  });

  it("labels a tagged trip expense by its travel type", () => {
    renderRow({ variant: "trip" });
    expect(screen.getByText("Food & drinks · 13 Oct · Asha Rao")).toBeInTheDocument();
  });

  it("gives the trip link under the title a 24px target", () => {
    renderRow({ showTripLink: true });
    expect(screen.getByRole("link", { name: /Pune visit/ })).toHaveClass("inline-flex", "min-h-6", "items-center");
  });

  it("offers every action, on the row and in its inline detail, when canModify allows the expense", () => {
    const canModify = vi.fn(() => true);
    const onDelete = vi.fn();
    const onRemoveFromTrip = vi.fn();
    renderRow({ variant: "trip", selected: true, canModify, onDelete, onRemoveFromTrip });

    expect(canModify).toHaveBeenCalledWith(expect.objectContaining({ _id: "exp-1" }));
    const toolbar = screen.getByTestId("row-actions");
    expect(within(toolbar).getByRole("link", { name: "Edit Team dinner" })).toHaveAttribute("href", "/edit");
    fireEvent.click(within(toolbar).getByRole("button", { name: "Remove Team dinner from trip" }));
    expect(onRemoveFromTrip).toHaveBeenCalledWith(expect.objectContaining({ _id: "exp-1" }));
    fireEvent.click(within(toolbar).getByRole("button", { name: "Delete Team dinner" }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ _id: "exp-1" }));

    const detail = document.getElementById("expense-detail-exp-1")!;
    expect(within(detail).getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/edit");
    expect(within(detail).getByRole("button", { name: "Remove from trip" })).toBeInTheDocument();
    expect(within(detail).getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("hides every action, on the row and in its inline detail, when canModify rejects the expense", () => {
    const canModify = vi.fn(() => false);
    const onDelete = vi.fn();
    const onRemoveFromTrip = vi.fn();
    renderRow({ variant: "trip", selected: true, canModify, onDelete, onRemoveFromTrip });

    expect(canModify).toHaveBeenCalledWith(expect.objectContaining({ _id: "exp-1" }));
    expect(screen.queryByTestId("row-actions")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();

    // The detail still opens, read-only.
    const detail = document.getElementById("expense-detail-exp-1")!;
    expect(detail).toBeInTheDocument();
    expect(within(detail).getByText("Asha Rao")).toBeInTheDocument();
    expect(within(detail).queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("button", { name: "Remove from trip" })).not.toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onRemoveFromTrip).not.toHaveBeenCalled();
  });

  it("keeps the row actions when canModify is omitted", () => {
    renderRow({ onDelete: vi.fn(), onRemoveFromTrip: vi.fn() });
    const toolbar = screen.getByTestId("row-actions");
    expect(within(toolbar).getByRole("link", { name: "Edit Team dinner" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "Remove Team dinner from trip" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "Delete Team dinner" })).toBeInTheDocument();
  });

  it("leaves the detail to the caller when not inline", () => {
    renderRow({ selected: true, inlineDetail: false, detailId: "side-panel" });
    expect(screen.getByRole("button", { name: "Team dinner" })).toHaveAttribute("aria-controls", "side-panel");
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
  });

  describe("register columns (from a 900px list)", () => {
    it("adds Submitted by, a category tile, Paid and Status to ledger rows", () => {
      const { container } = renderRow({
        expense: makeExpense({
          paymentSource: "multiple",
          payments: [
            { paidBy: { _id: "u1", name: "Asha Rao" }, amount: 60, source: "pocket" },
            { paidBy: { _id: "u2", name: "Ravi Iyer" }, amount: 40, source: "company" },
          ],
        }),
      });
      // Submitted by: the initials (decorative) and the name.
      expect(screen.getByText("AR")).toHaveAttribute("aria-hidden", "true");
      expect(screen.getByText("Asha Rao")).toBeInTheDocument();
      // The category as a card-stock tile in its hue, the department under it.
      const tile = screen.getByText("Meals & Entertainment").parentElement!;
      expect(tile.className).toMatch(/bg-cat-(blue|coral|mint|pear|sand)/);
      expect(screen.getByText("Sales")).toBeInTheDocument();
      // Paid: words beside a decorative mark (the sub-line's mark stays the named one).
      expect(screen.getByText("2 payers")).toBeInTheDocument();
      expect(screen.getAllByRole("img", { name: "Company and pocket" })).toHaveLength(1);
      expect(screen.getByText("Paid by Asha Rao & Ravi Iyer")).toBeInTheDocument();
      expect(within(statusCell(container)).getByText("Approved")).toBeInTheDocument();
    });

    it("names a one-payer bill's source in a word", () => {
      const { rerender } = renderRow({ expense: makeExpense({ paymentSource: "pocket" }) });
      expect(screen.getByText("Pocket")).toBeInTheDocument();
      rerender(<ExpenseRow expense={makeExpense()} selected={false} onSelect={vi.fn()} editHref="/edit" />);
      expect(screen.getByText("Company")).toBeInTheDocument();
    });

    it("leaves trip and review rows as they were", () => {
      const { container, rerender } = renderRow({ variant: "trip" });
      expect(statusCell(container)).toBeNull();
      expect(screen.queryByText("AR")).not.toBeInTheDocument();
      rerender(
        <ExpenseRow variant="review" expense={makeExpense({ approvalStatus: "pending" })} selected={false} onSelect={vi.fn()} editHref="/edit" />
      );
      expect(statusCell(container)).toBeNull();
      expect(screen.queryByText("AR")).not.toBeInTheDocument();
      expect(screen.queryByText("Company")).not.toBeInTheDocument();
    });
  });

  describe("approval", () => {
    it("badges a pending row and keeps its amount out of the totals for screen readers too", () => {
      const { container } = renderRow({ expense: makeExpense({ approvalStatus: "pending" }) });
      // In the sub-line below 900px, and in the register's Status column from 900px.
      expect(subLineBadge(container, "Awaiting approval")).toBeInTheDocument();
      expect(within(statusCell(container)).getByText("Awaiting approval")).toBeInTheDocument();
      const amount = screen.getByText(byAmount("$100.00"));
      expect(amount).toHaveClass("text-ink-3");
      expect(amount).not.toHaveClass("line-through");
      expect(amount).toHaveTextContent("$100.00 (awaiting approval, not in totals)");
    });

    it("strikes through a rejected amount and says why", () => {
      const { container } = renderRow({ expense: makeExpense({ approvalStatus: "rejected" }) });
      expect(subLineBadge(container, "Rejected")).toBeInTheDocument();
      expect(within(statusCell(container)).getByText("Rejected")).toBeInTheDocument();
      const amount = screen.getByText(byAmount("$100.00"));
      expect(amount).toHaveClass("text-ink-3", "line-through");
      expect(amount).toHaveTextContent("(rejected, not in totals)");
    });

    it("leaves approved and legacy rows unbadged in the sub-line; the register's Status column says Approved", () => {
      const { container, rerender } = renderRow({ expense: makeExpense({ approvalStatus: "approved" }) });
      // The only "Approved" is the Status column's, shown from a 900px list.
      expect(screen.getAllByText("Approved")).toHaveLength(1);
      expect(within(statusCell(container)).getByText("Approved")).toBeInTheDocument();
      // Legacy (no status) counts as approved.
      rerender(<ExpenseRow expense={makeExpense({ approvalStatus: undefined })} selected={false} onSelect={vi.fn()} editHref="/edit" />);
      expect(screen.getAllByText("Approved")).toHaveLength(1);
      expect(within(statusCell(container)).getByText("Approved")).toBeInTheDocument();
      expect(screen.getByText(byAmount("$100.00"))).toHaveClass("text-ink");
    });

    it("review rows: a labelled checkbox that toggles without opening the row", () => {
      const onToggle = vi.fn();
      const { onSelect } = renderRow({
        variant: "review",
        expense: makeExpense({ approvalStatus: "pending", createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString() }),
        selection: { checked: false, onToggle, label: "Select Team dinner, $100.00", keyShortcut: "X" },
      });
      const box = screen.getByRole("checkbox", { name: "Select Team dinner, $100.00" });
      expect(box).toHaveAttribute("aria-keyshortcuts", "X");
      // Above the row's click target.
      expect(box.closest("label")).toHaveClass("relative", "z-10", "min-h-11", "min-w-11");
      fireEvent.click(box);
      expect(onToggle).toHaveBeenCalledTimes(1);
      expect(onSelect).not.toHaveBeenCalled();
      // The queue is all pending: no badge on each row, but when it was sent.
      expect(screen.queryByText("Awaiting approval")).not.toBeInTheDocument();
      expect(screen.getByText("Asha Rao · submitted 2 days ago")).toBeInTheDocument();
    });

    it("review rows without a selection have no checkbox column", () => {
      renderRow({ variant: "review", expense: makeExpense({ approvalStatus: "pending" }) });
      expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    });
  });
});

describe("LedgerHead", () => {
  it("keeps the column heads decorative, and offers a labelled select-all when given one", async () => {
    const { LedgerHead, SelectAllCheckbox } = await import("./ExpenseRow");
    const onToggle = vi.fn();
    const { container, rerender } = render(<LedgerHead />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");

    rerender(<LedgerHead select={<SelectAllCheckbox selected={1} total={3} onToggle={onToggle} />} />);
    const all = screen.getByRole("checkbox", { name: "Select all 3" });
    expect((all as HTMLInputElement).indeterminate).toBe(true);
    fireEvent.click(all);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<LedgerHead select={<SelectAllCheckbox selected={3} total={3} onToggle={onToggle} />} />);
    expect(screen.getByRole("checkbox", { name: "Deselect all" })).toBeChecked();
  });
});
