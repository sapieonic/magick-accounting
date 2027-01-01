// Puts this deployment's own logo in place of the default one before a build.
//
// `npm run build` runs this first (npm's "prebuild"). It does nothing unless
// BRAND_LOGO_KEY is set, so local and default builds keep the committed files.
// For a customer deployment Terraform uploads the logo to the receipts bucket
// and sets the key (see infra/terraform). A logo that can't be fetched or isn't
// a PNG fails the build: shipping a customer the wrong logo would be worse.
//
//   BRAND_LOGO_KEY  S3 key of the logo PNG (app header, invoices, payslips)
//   BRAND_ICON_KEY  S3 key of a square PNG for the browser tab (default: the logo)

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const LOGO_TARGETS = ["public/logo.png", "public/invoice/logo.png"];
const ICON_TARGETS = ["src/app/icon.png", "src/app/apple-icon.png"];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function downloadFromS3(key, env) {
  const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3");
  for (const name of ["S3_BUCKET_NAME", "S3_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
    if (!env[name]) throw new Error(`${name} must be set to fetch the logo.`);
  }
  const client = new S3Client({
    region: env.S3_REGION,
    credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
  });
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: key }));
    return Buffer.from(await res.Body.transformToByteArray());
  } finally {
    client.destroy();
  }
}

async function fetchPng(key, env, download) {
  let bytes;
  try {
    bytes = await download(key, env);
  } catch (err) {
    throw new Error(`Could not fetch "${key}": ${err instanceof Error ? err.message : err}`);
  }
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error(`"${key}" is not a PNG file.`);
  }
  return bytes;
}

/** Writes the configured logo over the default files; returns the paths it replaced. */
export async function applyBranding({ env, root, download = downloadFromS3 }) {
  const logoKey = env.BRAND_LOGO_KEY?.trim();
  const iconKey = env.BRAND_ICON_KEY?.trim();
  if (!logoKey) {
    if (iconKey) throw new Error("BRAND_ICON_KEY is set without BRAND_LOGO_KEY.");
    return [];
  }

  // Fetch everything first, so a failure leaves no half-applied branding.
  const logo = await fetchPng(logoKey, env, download);
  const icon = iconKey ? await fetchPng(iconKey, env, download) : logo;
  const writes = [
    ...LOGO_TARGETS.map((target) => [target, logo]),
    ...ICON_TARGETS.map((target) => [target, icon]),
  ];
  await Promise.all(writes.map(([target, bytes]) => writeFile(path.join(root, target), bytes)));
  return writes.map(([target]) => target);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  try {
    const replaced = await applyBranding({ env: process.env, root });
    if (replaced.length > 0) console.log(`Branding applied: ${replaced.join(", ")}`);
  } catch (err) {
    console.error(`Branding failed. ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
}
