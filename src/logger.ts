import { appendFileSync, writeFileSync } from "node:fs";
import { Observation } from "./analyzer.js";

const C = {
  reset: "\x1b[0m", dim: "\x1b[2m", bold: "\x1b[1m",
  red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m",
  magenta: "\x1b[35m", cyan: "\x1b[36m",
};

/**
 * Logger writes each observation two ways:
 *   1. A coloured one-line summary to stderr (live view).
 *   2. A durable plain-text line to a .log file AND a machine-readable .jsonl.
 *
 * We use *synchronous* appends on purpose: a debug tool sees low message
 * volume, and sync writes guarantee nothing is lost if the proxied process
 * exits abruptly (the exact moment you most want the logs).
 *
 * Critically, mcp-xray never writes its own output to stdout — stdout is
 * reserved for the real MCP protocol bytes passing through the proxy.
 */
export class Logger {
  constructor(private logPath: string, private jsonlPath: string) {
    const header = `=== mcp-xray session started ${new Date().toISOString()} ===\n`;
    writeFileSync(this.logPath, header);
    writeFileSync(this.jsonlPath, "");
  }

  log(o: Observation): void {
    process.stderr.write(this.render(o, true) + "\n");
    appendFileSync(this.logPath, this.render(o, false) + "\n");
    appendFileSync(this.jsonlPath, JSON.stringify({ ...o, raw: undefined }) + "\n");
  }

  private render(o: Observation, color: boolean): string {
    const time = new Date(o.ts).toISOString().slice(11, 23);
    const arrow = o.direction === "client->server" ? "->" : "<-";
    const latency = o.latencyMs !== undefined ? ` (${o.latencyMs}ms)` : "";
    const label = o.toolName ? `${o.method} [${o.toolName}]` : o.method || "";

    let tag = "";
    let body = `${label}${latency}`;
    switch (o.kind) {
      case "request":        tag = "REQ"; break;
      case "response":       tag = "RES"; break;
      case "notification":   tag = "NOTE"; break;
      case "error":          tag = "ERROR";       body = `${label}${latency}  x ${o.detail}`; break;
      case "silent_failure": tag = "SILENT-FAIL"; body = `${label}${latency}  ! ${o.detail}`; break;
      case "slow":           tag = "SLOW";        body = `${label}  ~ ${o.detail}`; break;
      case "retry_storm":    tag = "RETRY-STORM"; body = `${o.detail}`; break;
    }

    const plain = `[${time}] ${arrow} ${tag.padEnd(11)} ${body}`;
    if (!color) return plain;

    const colorFor: Record<Observation["kind"], string> = {
      request: C.cyan, response: C.green, notification: C.dim,
      error: C.red, silent_failure: C.yellow, slow: C.magenta,
      retry_storm: C.red + C.bold,
    };
    return `${C.dim}[${time}]${C.reset} ${arrow} ${colorFor[o.kind]}${tag.padEnd(11)}${C.reset} ${body}`;
  }
}
