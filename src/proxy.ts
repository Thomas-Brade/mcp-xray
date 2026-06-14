import { spawn, ChildProcess } from "node:child_process";
import { LineParser } from "./parser.js";
import { Analyzer } from "./analyzer.js";
import { Logger } from "./logger.js";

/**
 * StdioProxy sits between the AI client and the real MCP server.
 *
 * The MCP client is configured to launch THIS process instead of the server.
 * We then spawn the real server as a child and wire the streams so the
 * protocol is forwarded byte-for-byte (the client never knows we're here),
 * while we tee a copy of every message into the analyzer + logger.
 *
 *   client.stdout  ->  our stdin   -> [tee] ->  child.stdin
 *   child.stdout   ->  [tee]       ->          our stdout  -> client.stdin
 *   child.stderr   ->  our stderr  (server's own logs stay visible)
 */
export class StdioProxy {
  private child!: ChildProcess;
  private readonly clientParser = new LineParser();
  private readonly serverParser = new LineParser();

  constructor(
    private command: string,
    private args: string[],
    private analyzer: Analyzer,
    private logger: Logger,
  ) {}

  start(): void {
    this.child = spawn(this.command, this.args, { stdio: ["pipe", "pipe", "pipe"] });

    this.child.on("error", (err) => {
      process.stderr.write(`mcp-xray: failed to start server: ${err.message}\n`);
      process.exit(1);
    });

    // client -> server
    process.stdin.on("data", (chunk: Buffer) => {
      this.child.stdin?.write(chunk); // forward raw bytes first (protocol intact)
      for (const msg of this.clientParser.push(chunk)) {
        for (const obs of this.analyzer.observe(msg, "client->server")) this.logger.log(obs);
      }
    });

    // server -> client
    this.child.stdout?.on("data", (chunk: Buffer) => {
      process.stdout.write(chunk); // forward raw bytes first
      for (const msg of this.serverParser.push(chunk)) {
        for (const obs of this.analyzer.observe(msg, "server->client")) this.logger.log(obs);
      }
    });

    // server's own diagnostics pass through to our stderr
    this.child.stderr?.on("data", (chunk: Buffer) => process.stderr.write(chunk));

    // lifecycle
    process.stdin.on("end", () => this.child.stdin?.end());
    this.child.on("exit", (code) => process.exit(code ?? 0));

    const shutdown = () => { try { this.child.kill(); } catch { /* already gone */ } };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
}
