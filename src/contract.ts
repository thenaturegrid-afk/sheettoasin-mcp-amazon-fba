import * as z from "zod/v4";

export const moneyInput = z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/, "Use a non-negative USD decimal string with at most two decimal places.")
  .transform(value => { const [whole, fraction = ""] = value.split("."); return `${Number(whole)}.${fraction.padEnd(2, "0")}`; });
export const quoteInputSchema = z.object({
  identifier: z.string().trim().toUpperCase().regex(/^(?:[A-Z0-9]{10}|\d{8}|\d{12,14})$/, "Supply an ASIN or checksum-valid UPC/EAN/GTIN.").refine(identifier => {
    if (identifier.length === 10) return true;
    let sum = 0;
    for (let i = identifier.length - 2, weight = 3; i >= 0; i--, weight = weight === 3 ? 1 : 3) sum += Number(identifier[i]) * weight;
    return (10 - sum % 10) % 10 === Number(identifier.at(-1));
  }, "The barcode check digit is invalid."),
  supplierCost: moneyInput.describe("USD cost of one priced supplier unit, not an Amazon listing."),
  supplierPackCount: z.number().int().min(1).max(10000).default(1),
  inboundPrep: moneyInput.default("0.00").describe("Combined inbound/prep USD cost per priced supplier unit, scaled with supplierCost before rounding."),
}).strict();
export type QuoteInput = z.infer<typeof quoteInputSchema>;
export const requestIdSchema = z.string().min(16).max(128).regex(/^[A-Za-z0-9._:-]+$/);
export const verifyToolInputSchema = quoteInputSchema.extend({ requestId: requestIdSchema.describe("Unique operation ID; reuse unchanged with identical inputs for network retries during the 24-hour idempotency window.") });
export const batchToolInputSchema = z.object({
  requestId: requestIdSchema,
  quotes: z.array(quoteInputSchema).min(1).max(20),
}).strict();
export const usageSchema = z.object({
  limit: z.number().int().positive(), used: z.number().int().nonnegative(), reserved: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(), resetsAt: z.iso.datetime(), month: z.string().regex(/^\d{4}-\d{2}-01$/), charged: z.union([z.literal(0), z.literal(1)]),
  chargedMonth: z.string().optional(),
}).strict();
const usd = z.string().regex(/^-?\d+\.\d{2}$/);
// Optional for backward compatibility with stored replies and older servers.
// Mirrors the public shared/product-risks contract without importing files
// outside this standalone npm package's src root.
export const productRiskSchema = z.object({
  version: z.literal(1), evaluatedAt: z.iso.datetime(),
  dataSource: z.enum(["keepa", "sandbox", "unknown"]),
  fetchedAt: z.iso.datetime().nullable(), observedAt: z.iso.datetime().nullable(),
  season: z.object({ active: z.boolean(), timeZone: z.literal("America/New_York") }).strict(),
  checks: z.array(z.object({
    code: z.enum(["amazon_retail", "meltable", "hazmat"]), label: z.string(),
    status: z.enum(["warning", "not_flagged", "unknown", "out_of_season"]),
    basis: z.enum(["provider", "heuristic", "unavailable"]), explanation: z.string(), observedAt: z.iso.datetime().nullable(),
  }).strict()).length(3),
}).strict();
export const quoteSuccessSchema = z.object({
  ok: z.literal(true), currency: z.literal("USD"), asin: z.string(), title: z.string(),
  buyBoxPrice: usd, amazonPackCount: z.number().int().positive(), mismatch: z.boolean(),
  fees: z.object({ referral: usd, fba: usd, closing: usd }).strict(),
  landedCost: usd, netProfit: usd, roiPercent: z.number().nullable(), breakEvenSupplierCost: usd.nullable(),
  source: z.object({
    provider: z.literal("keepa"), observedAt: z.iso.datetime(), expiresAt: z.iso.datetime(), feesUpdatedAt: z.iso.datetime(),
    packCountSource: z.enum(["title", "keepa"]), stale: z.literal(false),
    caveat: z.string(),
  }).strict(),
  usage: usageSchema, idempotentReplay: z.boolean().optional(),
  accountHealthRisks: productRiskSchema.optional(),
}).strict();
export const quoteErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({ code: z.string(), message: z.string(), retryable: z.boolean(), missingFacts: z.array(z.string()).optional(), retryAfter: z.number().int().optional() }).strict(),
  usage: usageSchema.optional(),
}).strict();
export const quoteResponseSchema = z.discriminatedUnion("ok", [quoteSuccessSchema, quoteErrorSchema]);
export type QuoteResponse = z.infer<typeof quoteResponseSchema>;
export type QuoteSuccess = z.infer<typeof quoteSuccessSchema>;
export type ApiUsage = z.infer<typeof usageSchema>;

/** Public documentation shares the exact validators, including defaults. */
export function quoteJsonSchemas() {
  const schema = (value: z.ZodType, io: "input" | "output" = "output") => {
    const { $schema: _dialect, ...result } = z.toJSONSchema(value, { io });
    return result;
  };
  return {
    input: schema(quoteInputSchema, "input"),
    success: schema(quoteSuccessSchema),
    error: schema(quoteErrorSchema),
    requestId: schema(requestIdSchema),
  };
}
