#!/usr/bin/env node
/**
 * `npm run demo` — runs mcp-xray against the bundled mock server and feeds it a
 * realistic sequence of messages so you immediately SEE the analysis on screen,
 * without configuring Claude or Cursor.
 *
 * Sequence: initialize -> tools/list -> echo (ok) -> slow (slow) -> flaky x3
 * (silent failures + a retry storm). Watch stderr for the coloured summary.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const proxyPath = join(here, "index.js");
const mockPath = join(here, "mock-server.js");

// A small slow threshold so the 150ms "slow" tool is flagged.
const env = { ...process.env, MCP_XRAY_SLOW_MS: "100" };

// Launch: node dist/index.js -- node dist/mock-server.js
const proxy = spawn("node", [proxyPath, "--", "node", mockPath], {
  stdio: ["pipe", "pipe", "inherit"], // inherit stderr so we see the live analysis
  env,
});

// We don't care about the protocol bytes coming back to the "client" here.
proxy.stdout.on("data", () => {});

const messages = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { msg: "hi" } } },
  { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "slow", arguments: {} } },
  { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "flaky", arguments: {} } },
  { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "flaky", arguments: {} } },
  { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "flaky", arguments: {} } },
];

// Send each message with a small gap so requests and responses interleave
// the way they would with a real client.
let i = 0;
const timer = setInterval(() => {
  if (i >= messages.length) {
    clearInterval(timer);
    setTimeout(() => proxy.stdin.end(), 400); // let the slow call finish
    return;
  }
  proxy.stdin.write(JSON.stringify(messages[i]) + "\n");
  i++;
}, 120);
