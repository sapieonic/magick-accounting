// What this deployment offers, fixed at build time. Client-safe.

/**
 * Whether new receipts are read by AI to fill in the expense form. On unless
 * NEXT_PUBLIC_RECEIPT_AUTOFILL is "off", which a deployment without
 * DATABRICKS_TOKEN should set so nobody is offered something that can't work.
 */
export const RECEIPT_AUTO_FILL = process.env.NEXT_PUBLIC_RECEIPT_AUTOFILL !== "off";
