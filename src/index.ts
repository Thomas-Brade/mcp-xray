#!/usr/bin/env node
import { join } from "node:path";
import { StdioProxy } from "./proxy.js";
import { Analyzer } from "./analyzer.js";
import { Logger } from "./logger.js";

function main(): void {
  const argv = process.argv.slice(2);

  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    return printHelp();
  }

  // Everything after "--" is the real server command. If there's no "--",
  // treat all arguments as the command (lenient).
  const sepIndex = argv.indexOf("--");
  const serverArgs = sepIndex >= 0 ? argv.slice(sepIndex + 1) : argv;
  if (serverArgs.length === 0) return printHelp();

  const [command, ...args] = serverArgs;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = join(process.cwd(), `mcp-xray-${stamp}.log`);
  const jsonlPath = join(process.cwd(), `mcp-xray-${stamp}.jsonl`);

  const logger = new Logger(logPath, jsonlPath);
  const analyzer = new Analyzer();

  process.stderr.write(
    `mcp-xray: proxying "${serverArgs.join(" ")}"\n` +
    `  readable log: ${logPath}\n` +
    `  jsonl log:    ${jsonlPath}\n\n`,
  );

  new StdioProxy(command, args, analyzer, logger).start();
}

function printHelp(): void {
  process.stderr.write(`
mcp-xray - see what your MCP server actually does in production.

A debugging proxy that sits between your AI client (Claude, Cursor, ...) and
your MCP server, and records every request, response, JSON-RPC error, silent
tool failure (isError=true), slow call, and retry storm.

USAGE:
  mcp-xray -- <your server command and args>

IN YOUR MCP CLIENT CONFIG, replace this:
  "command": "node",
  "args": ["server.js"]

with this:
  "command": "npx",
  "args": ["mcp-xray", "--", "node", "server.js"]

Two log files are written to the current directory:
  - mcp-xray-<time>.log    human readable
  - mcp-xray-<time>.jsonl  one JSON object per event (for tooling)

OPTIONS:
  -h, --help   show this help

ENV:
  MCP_XRAY_SLOW_MS   latency (ms) above which a call is flagged SLOW (default 5000)

Try it now with a built-in demo server:
  npm run demo
`);
}

main();
