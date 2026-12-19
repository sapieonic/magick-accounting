import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import PillGroup, { type PillOption } from "@/components/ui/PillGroup";

type Status = "" | "approved" | "pending" | "rejected";

const OPTIONS: PillOption<Status>[] = [
  { value: "", label: "All", count: 3 },
  { value: "approved", label: "Approved", count: 1 },
  { value: "pending", label: "Awaiting approval" },
  { value: "rejected", label: "Rejected", count: 0 },
];

/** A PillGroup that keeps its own value, like the page does. */
function Controlled({ initial = "" as Status, onChange }: { initial?: Status; onChange?: (value: Status) => void }) {
  const [value, setValue] = useState<Status>(initial);
  return (
    <PillGroup
      aria-label="Status"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

const radio = (name: string | RegExp) => screen.getByRole("radio", { name });

describe("PillGroup", () => {
  it("is a named radiogroup of radios, the picked one checked", () => {
    render(<Controlled initial="approved" />);

    const group = screen.getByRole("radiogroup", { name: "Status" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(4);
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false", "false"]);
    // Not toggle buttons.
    radios.forEach((r) => expect(r).not.toHaveAttribute("aria-pressed"));
  });

  it("puts counts in the accessible name, and leaves them out where none is known", () => {
    render(<Controlled />);

    expect(radio("All, 3")).toBeInTheDocument();
    expect(radio("Approved, 1")).toBeInTheDocument();
    expect(radio("Rejected, 0")).toBeInTheDocument();
    expect(radio("Awaiting approval")).not.toHaveAttribute("aria-label");
    expect(radio("Awaiting approval")).toHaveTextContent(/^Awaiting approval$/);
  });

  it("picks a pill on click", () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);

    fireEvent.click(radio("Rejected, 0"));
    expect(onChange).toHaveBeenLastCalledWith("rejected");
    expect(radio("Rejected, 0")).toHaveAttribute("aria-checked", "true");
    expect(radio("All, 3")).toHaveAttribute("aria-checked", "false");
  });

  it("lets Tab reach only the picked pill (roving tabindex)", () => {
    render(<Controlled initial="pending" />);

    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, -1, 0, -1]);
    fireEvent.click(radio("Approved, 1"));
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1]);
  });

  it("makes the first pill tabbable when the value matches none", () => {
    render(<PillGroup aria-label="Status" options={OPTIONS} value={"other" as Status} onChange={() => {}} />);
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it("moves and picks with the arrow keys, wrapping, and with Home and End", () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);

    radio("All, 3").focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("approved");
    expect(document.activeElement).toBe(radio("Approved, 1"));
    expect(radio("Approved, 1")).toHaveAttribute("aria-checked", "true");

    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(radio("Awaiting approval"));

    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("rejected");
    expect(document.activeElement).toBe(radio("Rejected, 0"));

    // Past the last pill it wraps to the first, and back.
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(radio("All, 3"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(radio("Rejected, 0"));

    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(document.activeElement).toBe(radio("All, 3"));

    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(radio("Rejected, 0"));
    expect(radio("Rejected, 0")).toHaveAttribute("aria-checked", "true");
  });

  it("ignores other keys", () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    fireEvent.keyDown(radio("All, 3"), { key: "a" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("draws unpicked pills with the >= 3:1 control-line border and the picked one in ink", () => {
    render(<Controlled initial="approved" />);
    expect(radio("All, 3")).toHaveClass("border-control-line");
    expect(radio("All, 3")).not.toHaveClass("border-rule");
    expect(radio("Approved, 1")).toHaveClass("border-ink", "bg-ink", "text-background");
  });
});
