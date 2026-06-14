/**
 * Minimal JSON-RPC 2.0 shape used by the Model Context Protocol over stdio.
 * Every MCP message on the wire is a single line of JSON matching this.
 */
export interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: any;
  result?: any;
  error?: { code: number; message: string; data?: any };
}

/** Which way a message was travelling when we observed it. */
export type Direction = "client->server" | "server->client";
