#!/usr/bin/env node
/**
 * A tiny, fake MCP server used ONLY by `npm run demo`.
 * It speaks just enough of the protocol to show mcp-xray working:
 *   - initialize
 *   - tools/list
 *   - tools/call for three tools:
 *       echo  -> succeeds
 *       slow  -> succeeds, but after a delay (to trigger SLOW)
 *       flaky -> returns isError=true (to trigger SILENT-FAIL + retry storm)
 *
 * This is NOT a real MCP server; it is a stand-in for the demo.
 */
import { JsonRpcMessage } from "./types.js";

let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk.toString("utf8");
  let nl: number;
  while ((nl = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (line) handle(JSON.parse(line) as JsonRpcMessage);
  }
});

function reply(id: JsonRpcMessage["id"], result: any): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function handle(msg: JsonRpcMessage): void {
  switch (msg.method) {
    case "initialize":
      return reply(msg.id, { protocolVersion: "demo", serverInfo: { name: "demo-server", version: "0.0.1" } });

    case "tools/list":
      return reply(msg.id, {
        tools: [
          { name: "echo", description: "echoes input" },
          { name: "slow", description: "responds slowly" },
          { name: "flaky", description: "always fails" },
        ],
      });

    case "tools/call": {
      const name = msg.params?.name;
      if (name === "echo") {
        return reply(msg.id, { content: [{ type: "text", text: `echo: ${JSON.stringify(msg.params?.arguments)}` }] });
      }
      if (name === "slow") {
        // Delay to exceed the demo's tiny slow threshold.
        return void setTimeout(
          () => reply(msg.id, { content: [{ type: "text", text: "done slowly" }] }),
          150,
        );
      }
      if (name === "flaky") {
        // The crucial case: a "successful" JSON-RPC response that is actually
        // a tool failure (isError=true). Inspector shows 200 OK; mcp-xray flags it.
        return reply(msg.id, { content: [{ type: "text", text: "upstream timed out" }], isError: true });
      }
      return reply(msg.id, { content: [{ type: "text", text: "unknown tool" }], isError: true });
    }

    default:
      if (msg.id != null) reply(msg.id, {});
  }
}
