import { JsonRpcMessage, Direction } from "./types.js";

/** A single thing worth surfacing to the developer. */
export interface Observation {
  kind:
    | "request"
    | "response"
    | "notification"
    | "error"          // JSON-RPC protocol error
    | "silent_failure" // tools/call returned result with isError=true (the "200 OK but broken" case)
    | "slow"           // response took longer than the slow threshold
    | "retry_storm";   // same tool failed repeatedly in a short window
  ts: number;
  direction: Direction;
  method?: string;
  toolName?: string;
  id?: string | number | null;
  latencyMs?: number;
  detail?: string;
  raw: JsonRpcMessage;
}

interface Pending {
  method?: string;
  toolName?: string;
  ts: number;
}

/**
 * Analyzer is pure, DOM-free correlation logic — the heart of mcp-xray and the
 * part worth testing in isolation. It pairs each request with its later
 * response (by id), measures latency, and classifies failures that the
 * official Inspector cannot see because it doesn't sit in the real data path:
 *
 *  - JSON-RPC errors            → obvious failures
 *  - "silent" tool failures     → result.isError === true (looks like success
 *                                 at the protocol level, but the tool failed)
 *  - retry storms               → the agent hammering a failing tool, burning tokens
 *  - slow calls                 → latency over a configurable threshold
 */
export class Analyzer {
  private pending = new Map<string, Pending>();
  private recentToolFailures: { tool: string; ts: number }[] = [];

  private readonly slowThresholdMs: number;
  private readonly retryWindowMs = 10_000;
  private readonly retryThreshold = 3;

  constructor(slowThresholdMs?: number) {
    // Configurable via env so the demo can use a tiny threshold.
    const fromEnv = Number(process.env.MCP_XRAY_SLOW_MS);
    this.slowThresholdMs = slowThresholdMs ?? (Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 5000);
  }

  observe(msg: JsonRpcMessage, direction: Direction): Observation[] {
    const ts = Date.now();
    const out: Observation[] = [];
    const key = msg.id != null ? String(msg.id) : undefined;

    // --- REQUEST: has a method AND an id (expects a response) ---
    if (msg.method && msg.id != null && key) {
      const toolName = msg.method === "tools/call" ? msg.params?.name : undefined;
      this.pending.set(key, { method: msg.method, toolName, ts });
      out.push({ kind: "request", ts, direction, method: msg.method, toolName, id: msg.id, raw: msg });
      return out;
    }

    // --- NOTIFICATION: has a method but no id (fire-and-forget) ---
    if (msg.method && msg.id == null) {
      out.push({ kind: "notification", ts, direction, method: msg.method, raw: msg });
      return out;
    }

    // --- RESPONSE: has an id and either a result or an error ---
    if (msg.id != null && (msg.result !== undefined || msg.error !== undefined)) {
      const pending = key ? this.pending.get(key) : undefined;
      if (key) this.pending.delete(key);

      const latencyMs = pending ? ts - pending.ts : undefined;
      const method = pending?.method;
      const toolName = pending?.toolName;

      if (msg.error) {
        // Protocol-level error.
        if (toolName) this.recordToolFailure(toolName, ts, out, direction);
        out.push({
          kind: "error", ts, direction, method, toolName, id: msg.id, latencyMs,
          detail: `${msg.error.code}: ${msg.error.message}`, raw: msg,
        });
      } else if (method === "tools/call" && msg.result && msg.result.isError === true) {
        // Silent failure — the case that breaks agents quietly in production.
        if (toolName) this.recordToolFailure(toolName, ts, out, direction);
        out.push({
          kind: "silent_failure", ts, direction, method, toolName, id: msg.id, latencyMs,
          detail: extractText(msg.result) || "tool returned isError=true", raw: msg,
        });
      } else {
        out.push({ kind: "response", ts, direction, method, toolName, id: msg.id, latencyMs, raw: msg });
      }

      if (latencyMs !== undefined && latencyMs >= this.slowThresholdMs) {
        out.push({
          kind: "slow", ts, direction, method, toolName, id: msg.id, latencyMs,
          detail: `${latencyMs}ms (threshold ${this.slowThresholdMs}ms)`, raw: msg,
        });
      }
      return out;
    }

    return out;
  }

  /**
   * Track failures per tool inside a sliding time window. When the same tool
   * crosses the threshold, emit a single retry-storm observation (only once,
   * exactly at the threshold, to avoid spamming).
   */
  private recordToolFailure(tool: string, now: number, out: Observation[], direction: Direction) {
    this.recentToolFailures.push({ tool, ts: now });
    this.recentToolFailures = this.recentToolFailures.filter((f) => now - f.ts <= this.retryWindowMs);

    const failuresForTool = this.recentToolFailures.filter((f) => f.tool === tool).length;
    if (failuresForTool === this.retryThreshold) {
      out.push({
        kind: "retry_storm", ts: now, direction, toolName: tool,
        detail: `"${tool}" failed ${this.retryThreshold}x within ${this.retryWindowMs / 1000}s — likely a retry storm burning tokens`,
        raw: {},
      });
    }
  }
}

/** Pull a short human-readable snippet out of a tools/call result payload. */
function extractText(result: any): string {
  try {
    if (Array.isArray(result?.content)) {
      return result.content
        .map((c: any) => c?.text)
        .filter(Boolean)
        .join(" ")
        .slice(0, 200);
    }
  } catch {
    /* ignore malformed payloads */
  }
  return "";
}
