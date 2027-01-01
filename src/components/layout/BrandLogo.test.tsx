import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import BrandLogo from "./BrandLogo";

describe("BrandLogo", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("renders the MagickVoice Accounting portal lockup", () => {
    render(<BrandLogo />);

    expect(screen.getByText("MagickVoice")).toBeInTheDocument();
    expect(screen.getByText("Accounting portal")).toBeInTheDocument();
    expect(screen.getByText("MagickVoice").className).not.toMatch(/truncate/);
    expect(screen.getByText("Accounting portal").className).not.toMatch(/truncate/);
  });

  it("does not paint an opaque background behind the transparent mark in light mode", () => {
    const { container } = render(<BrandLogo />);
    const mark = container.querySelector('img[src="/logo.png"]')?.parentElement;

    expect(mark).toBeTruthy();
    expect(mark?.className).not.toMatch(/(^|\s)bg-/);
  });

  it.each([{ compact: false }, { compact: true }])(
    "shows the mark as supplied, with no tile in either theme (%o)",
    ({ compact }) => {
      const { container } = render(<BrandLogo compact={compact} size="sm" />);
      const mark = container.querySelector('img[src="/logo.png"]')?.parentElement;

      expect(mark?.className).not.toMatch(/(^|\s)(dark:)?bg-/);
      expect(mark?.className).not.toMatch(/(^|\s)(dark:)?p-/);
    }
  );

  it("hides the wordmark in compact mode", () => {
    render(<BrandLogo compact />);

    expect(screen.queryByText("MagickVoice")).not.toBeInTheDocument();
    expect(screen.queryByText("Accounting portal")).not.toBeInTheDocument();
    expect(screen.getByAltText("MagickVoice Accounting portal")).toBeInTheDocument();
  });

  it("shows the deployment's own name", async () => {
    vi.stubEnv("NEXT_PUBLIC_BRAND_NAME", "Acme Traders");
    vi.resetModules();
    const { default: Branded } = await import("./BrandLogo");

    const { unmount } = render(<Branded />);
    expect(screen.getByText("Acme Traders")).toBeInTheDocument();
    unmount();

    render(<Branded compact />);
    expect(screen.getByAltText("Acme Traders Accounting portal")).toBeInTheDocument();
  });
});
