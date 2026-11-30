import { createHash } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { batchToolInputSchema, quoteResponseSchema, verifyToolInputSchema } from "./contract.js";
const unavailable = () => ({ ok: false, error: { code: "upstream_unavailable", message: "SheetToASIN could not complete this operation. Retry safely with the same request ID.", retryable: true, retryAfter: 5 } });
const batchOutputSchema = z.object({
    results: z.array(quoteResponseSchema).min(1).max(20), successful: z.number().int(), failed: z.number().int(),
}).strict();
/** Pure factory: no environment access and no ambient operator credential. */
export function createQuoteMcpServer(execute) {
    const server = new McpServer({ name: "sheettoasin-amazon-fba", version: "0.1.0" });
    const safeExecute = async (input, requestId) => {
        try {
            return quoteResponseSchema.parse(await execute(input, requestId));
        }
        catch {
            return unavailable();
        }
    };
    const annotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };
    server.registerTool("verify_amazon_wholesale_quote", {
        description: "Check a supplier unit against reported US Amazon Buy Box, pack and fee data. Successful results consume one workspace API call. Supply USD decimal strings and a stable requestId for retries; missing/stale facts fail explicitly without a monthly charge. This is not a guaranteed current Amazon quote.",
        inputSchema: verifyToolInputSchema, outputSchema: quoteResponseSchema, annotations,
    }, async ({ requestId, ...input }) => {
        const result = await safeExecute(input, requestId);
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: !result.ok };
    });
    server.registerTool("batch_check_multipack_traps", {
        description: "Check 1–20 wholesale quotes with at most two in flight. Each item uses its own shared account allowance and result. Reuse requestId and identical ordered quotes to recover network retries. Failed results are cached 24h; after their retry delay, make a NEW requestId with ONLY failed items to avoid charging previously successful items again.",
        inputSchema: batchToolInputSchema, outputSchema: batchOutputSchema, annotations,
    }, async ({ requestId, quotes }) => {
        const results = new Array(quotes.length);
        let cursor = 0;
        const worker = async () => {
            while (cursor < quotes.length) {
                const index = cursor++;
                const itemId = `mcp_${createHash("sha256").update(`${requestId}:${index}`).digest("hex")}`;
                results[index] = await safeExecute(quotes[index], itemId);
            }
        };
        await Promise.all([worker(), worker()]);
        const successful = results.filter(result => result.ok).length;
        const result = batchOutputSchema.parse({ results, successful, failed: results.length - successful });
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: successful !== results.length };
    });
    return server;
}
export function createRestExecutor(options) {
    const base = new URL(options.baseUrl);
    if (base.username || base.password || base.search || base.hash || base.pathname !== "/" ||
        (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)))) {
        throw new Error("Use a trusted HTTPS origin, or HTTP loopback for local development.");
    }
    if (!/^sta_live_[A-Za-z0-9_-]{43}$/.test(options.apiKey))
        throw new Error("Configure a valid personal SheetToASIN API key.");
    return async (input, requestId) => {
        try {
            const response = await (options.fetch ?? fetch)(new URL("/api/v1/verify-quote", base), {
                method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.apiKey}`, "Idempotency-Key": requestId },
                body: JSON.stringify(input),
            });
            const raw = await response.json();
            if (JSON.stringify(raw).includes(options.apiKey))
                return unavailable();
            const body = quoteResponseSchema.parse(raw);
            if (response.ok !== body.ok)
                return unavailable();
            return body;
        }
        catch {
            return unavailable();
        }
    };
}
