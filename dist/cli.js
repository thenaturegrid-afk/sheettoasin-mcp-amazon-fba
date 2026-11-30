#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createQuoteMcpServer, createRestExecutor } from "./server.js";
try {
    const execute = createRestExecutor({
        apiKey: process.env.SHEETTOASIN_API_KEY ?? "",
        baseUrl: process.env.SHEETTOASIN_BASE_URL ?? "https://sheettoasin.com",
    });
    const handle = serveStdio(() => createQuoteMcpServer(execute));
    const close = () => { void handle.close(); };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
    console.error("SheetToASIN MCP ready on stdio.");
}
catch {
    console.error("SheetToASIN MCP could not start. Set a valid SHEETTOASIN_API_KEY and trusted SHEETTOASIN_BASE_URL (HTTPS, or HTTP loopback).");
    process.exitCode = 1;
}
