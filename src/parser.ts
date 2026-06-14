import { JsonRpcMessage } from "./types.js";

/**
 * MCP stdio frames messages as newline-delimited JSON: one complete JSON
 * object per line, terminated by "\n". Stream chunks, however, can split a
 * line anywhere. LineParser buffers partial data and only emits a message
 * once a full line has arrived.
 *
 * Non-JSON lines (e.g. a server accidentally printing debug text to stdout)
 * are skipped silently — they are not protocol messages and shouldn't crash us.
 */
export class LineParser {
  private buffer = "";

  push(chunk: Buffer | string): JsonRpcMessage[] {
    this.buffer += chunk.toString("utf8");
    const out: JsonRpcMessage[] = [];

    let newlineIndex: number;
    while ((newlineIndex = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (!line) continue;
      try {
        out.push(JSON.parse(line) as JsonRpcMessage);
      } catch {
        // Not valid JSON — likely a stray log line. Ignore for analysis.
      }
    }
    return out;
  }
}
