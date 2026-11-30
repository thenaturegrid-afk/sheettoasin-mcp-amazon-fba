import { McpServer } from "@modelcontextprotocol/server";
import { type QuoteInput, type QuoteResponse } from "./contract.js";
export type QuoteExecutor = (input: QuoteInput, requestId: string) => Promise<QuoteResponse>;
/** Pure factory: no environment access and no ambient operator credential. */
export declare function createQuoteMcpServer(execute: QuoteExecutor): McpServer;
export declare function createRestExecutor(options: {
    baseUrl: string;
    apiKey: string;
    fetch?: typeof fetch;
}): QuoteExecutor;
