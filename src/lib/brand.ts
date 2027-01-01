// Who this deployment belongs to. Each deployment serves one organization, so
// its branding is fixed at build time through NEXT_PUBLIC_* variables (inlined
// into the client bundle); the logo files are swapped by
// scripts/apply-branding.mjs. Client-safe.

const DEFAULT_APP_NAME = "Magick Accounting";
const DEFAULT_BRAND_NAME = "MagickVoice";

// Next only inlines a literal `process.env.NEXT_PUBLIC_X`, so no dynamic lookup.
const appName = process.env.NEXT_PUBLIC_APP_NAME?.trim();
const brandName = process.env.NEXT_PUBLIC_BRAND_NAME?.trim();

/** The product's name: page titles and Telegram messages. */
export const APP_NAME = appName || DEFAULT_APP_NAME;

/** The organization's name: the wordmark next to the logo. */
export const BRAND_NAME = brandName || DEFAULT_BRAND_NAME;

/** Pre-fills the company on invoices and payslips until the invoice settings name one. */
export const COMPANY_NAME = brandName || appName || "";
