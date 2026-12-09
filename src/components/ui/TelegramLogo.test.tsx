import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import TelegramLogo from "./TelegramLogo";
import Button from "./Button";

describe("TelegramLogo", () => {
  it("renders a filled logo in the surrounding text colour at the requested size", () => {
    const { container } = render(<TelegramLogo size={18} aria-hidden="true" className="text-ink-3" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("data-icon", "telegram");
    expect(svg).toHaveAttribute("width", "18");
    expect(svg).toHaveAttribute("height", "18");
    expect(svg).toHaveAttribute("fill", "currentColor");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveClass("text-ink-3");
    // Stroke props from icon slots don't leak onto the filled mark.
    expect(svg).not.toHaveAttribute("stroke-width");
    expect(svg).not.toHaveAttribute("strokeWidth");
  });

  it("drops into a Button's icon slot like a lucide icon", () => {
    render(<Button icon={TelegramLogo}>Link Telegram</Button>);
    const button = screen.getByRole("button", { name: "Link Telegram" });
    const svg = button.querySelector('svg[data-icon="telegram"]')!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("width", "16");
  });
});
