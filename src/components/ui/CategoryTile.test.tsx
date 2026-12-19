import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CategoryTile, { CATEGORY_HUES, categoryHue } from "./CategoryTile";

describe("categoryHue", () => {
  it("gives the same id the same hue every time", () => {
    const ids = ["64f1c0ffee0000000000000a", "64f1c0ffee0000000000000b", "travel", "x"];
    for (const id of ids) {
      expect(categoryHue(id)).toBe(categoryHue(id));
      expect(categoryHue(id)).toBe(categoryHue(String(id)));
    }
  });

  it("always picks one of the five hues, and spreads ids across them", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const hue = categoryHue(`64f1c0ffee${i.toString(16).padStart(14, "0")}`);
      expect(CATEGORY_HUES).toContain(hue);
      seen.add(hue);
    }
    expect(seen.size).toBe(CATEGORY_HUES.length);
  });

  it("makes an uncategorised (no id) tile sand", () => {
    expect(categoryHue(null)).toBe("sand");
    expect(categoryHue(undefined)).toBe("sand");
    expect(categoryHue("")).toBe("sand");
  });
});

describe("CategoryTile", () => {
  it("is a static label in its hue without onClick", () => {
    render(<CategoryTile name="Travel" categoryId="abc" />);
    const tile = screen.getByText("Travel").parentElement!;
    expect(tile.tagName).toBe("SPAN");
    expect(tile).toHaveClass(`bg-cat-${categoryHue("abc")}`);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is a pressable toggle with onClick", () => {
    const onClick = vi.fn();
    render(<CategoryTile name="Travel" categoryId="abc" share="42%" pressed onClick={onClick} aria-label="Travel, 42% of approved spend" />);
    const tile = screen.getByRole("button", { name: "Travel, 42% of approved spend" });
    expect(tile).toHaveAttribute("aria-pressed", "true");
    expect(tile).toHaveClass("stock", "min-h-10");
    expect(tile).toHaveTextContent("Travel42%");
    fireEvent.click(tile);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("sets the share apart by weight only, so it keeps the tile's contrast on every hue", () => {
    render(<CategoryTile name="Travel" categoryId="abc" share="42%" />);
    const share = screen.getByText("42%");
    expect(share).toHaveClass("font-medium");
    expect(share.className).not.toMatch(/opacity/);
  });
});
