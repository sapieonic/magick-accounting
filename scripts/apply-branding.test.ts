import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyBranding } from "./apply-branding.mjs";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (label: string) => Buffer.concat([SIGNATURE, Buffer.from(label)]);
const LOGOS = ["public/logo.png", "public/invoice/logo.png"];
const ICONS = ["src/app/icon.png", "src/app/apple-icon.png"];

describe("applyBranding", () => {
  let root: string;
  const contents = (file: string) => readFile(path.join(root, file), "utf8");

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "branding-"));
    for (const file of [...LOGOS, ...ICONS]) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), "default");
    }
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("leaves the committed logo alone when no logo is configured", async () => {
    const download = vi.fn();

    expect(await applyBranding({ env: {}, root, download })).toEqual([]);

    expect(download).not.toHaveBeenCalled();
    for (const file of [...LOGOS, ...ICONS]) expect(await contents(file)).toBe("default");
  });

  it("replaces every logo and icon with the configured logo", async () => {
    const replaced = await applyBranding({
      env: { BRAND_LOGO_KEY: "branding/logo.png" },
      root,
      download: async () => png("acme"),
    });

    expect(replaced).toEqual([...LOGOS, ...ICONS]);
    for (const file of replaced) expect(await contents(file)).toContain("acme");
  });

  it("uses a separate icon for the browser tab when there is one", async () => {
    await applyBranding({
      env: { BRAND_LOGO_KEY: "logo", BRAND_ICON_KEY: "icon" },
      root,
      download: async (key: string) => png(key),
    });

    for (const file of LOGOS) expect(await contents(file)).toContain("logo");
    for (const file of ICONS) expect(await contents(file)).toContain("icon");
  });

  it.each([
    ["the logo can't be fetched", async () => { throw new Error("Access Denied"); }, /Could not fetch "logo": Access Denied/],
    ["the file isn't a PNG", async () => Buffer.from("<svg/>"), /not a PNG/],
    ["only the icon is bad", async (key: string) => (key === "logo" ? png("acme") : Buffer.from("GIF89a")), /"icon" is not a PNG/],
  ])("fails and changes nothing when %s", async (_case, download, message) => {
    await expect(
      applyBranding({ env: { BRAND_LOGO_KEY: "logo", BRAND_ICON_KEY: "icon" }, root, download })
    ).rejects.toThrow(message);

    for (const file of [...LOGOS, ...ICONS]) expect(await contents(file)).toBe("default");
  });

  it("asks for the bucket settings it needs", async () => {
    await expect(applyBranding({ env: { BRAND_LOGO_KEY: "logo" }, root })).rejects.toThrow(/S3_BUCKET_NAME must be set/);
  });
});
