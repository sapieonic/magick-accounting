import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import TotalsSheet, { TotalsFigure } from "./TotalsSheet";

describe("TotalsSheet", () => {
  it("is a named region on a torn pear sheet, with each figure's paisa set apart", () => {
    render(
      <TotalsSheet>
        <TotalsFigure lead label="Approved spend" value="₹79,294.73" note="7 approved expenses" />
        <TotalsFigure label="Rejected" value="1" action={<button type="button">See why</button>} />
      </TotalsSheet>
    );
    const sheet = screen.getByRole("region", { name: "Totals" });
    expect(sheet).toHaveClass("torn-sheet");
    expect(sheet.firstElementChild).toHaveClass("torn-sheet-body", "grain", "bg-accent");

    const lead = within(sheet).getByText("Approved spend").parentElement!;
    const figure = lead.querySelector(".figure")!;
    expect(figure).toHaveTextContent("₹79,294.73");
    expect(figure.querySelector(".paise")).toHaveTextContent(".73");
    expect(within(lead).getByText("7 approved expenses")).toHaveAttribute("data-figure-note");

    const rejected = within(sheet).getByText("Rejected").parentElement!;
    expect(rejected.querySelector(".figure")).toHaveTextContent(/^1$/);
    expect(rejected.querySelector(".paise")).toBeNull();
    expect(within(rejected).getByRole("button", { name: "See why" })).toBeInTheDocument();
    expect(rejected.querySelector("[data-figure-note]")).toBeNull();
  });

  it("rings focus in ink on the pear sheet, and tracks figures only from 24px up", () => {
    render(
      <TotalsSheet>
        <TotalsFigure lead label="Approved spend" value="₹10.00" />
        <TotalsFigure label="Paid from pocket" value="₹2.00" />
      </TotalsSheet>
    );
    const sheet = screen.getByRole("region", { name: "Totals" });
    // Blue focus on pear fails contrast in dark mode; every ring inside is ink.
    expect(sheet.firstElementChild).toHaveClass("[&_:focus-visible]:!outline-accent-ink");

    const lead = within(sheet).getByText("Approved spend").parentElement!.querySelector(".figure")!;
    expect(lead).toHaveClass("tracking-[-0.02em]");
    // The smaller figure starts at 22px: no negative tracking until it reaches 24px.
    const other = within(sheet).getByText("Paid from pocket").parentElement!.querySelector(".figure")!;
    expect(other.className).toContain("tracking-[clamp(-0.02em,calc((24px_-_1em)*100),0em)]");
    expect(other.className).not.toContain("-0.03em");
  });

  it("takes its own region name", () => {
    render(
      <TotalsSheet aria-label="December totals">
        <TotalsFigure label="Approved spend" value="₹0.00" />
      </TotalsSheet>
    );
    expect(screen.getByRole("region", { name: "December totals" })).toBeInTheDocument();
  });
});
