import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("brand", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_APP_NAME", "");
    vi.stubEnv("NEXT_PUBLIC_BRAND_NAME", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("keeps the default branding when nothing is set", async () => {
    expect(await import("./brand")).toMatchObject({
      APP_NAME: "Magick Accounting",
      BRAND_NAME: "MagickVoice",
      COMPANY_NAME: "",
    });
  });

  it("uses the deployment's names", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_NAME", "Acme Expenses");
    vi.stubEnv("NEXT_PUBLIC_BRAND_NAME", " Acme ");

    expect(await import("./brand")).toMatchObject({
      APP_NAME: "Acme Expenses",
      BRAND_NAME: "Acme",
      COMPANY_NAME: "Acme",
    });
  });

  it("still pre-fills the company from the app name alone, as before", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_NAME", "Magick Accounting");

    expect((await import("./brand")).COMPANY_NAME).toBe("Magick Accounting");
  });
});
