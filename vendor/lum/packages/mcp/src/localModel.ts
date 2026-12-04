import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { CallToolResultSchema } from "@modelcontextprotocol/core";

export async function callLocalModelTool(name: string, args: Record<string, unknown>,
  execute: (values: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const [clientPort, serverPort] = InMemoryTransport.createLinkedPair();
  const server = new McpServer({ name: "lum-client-subscriptions", version: "1" });
  const client = new Client({ name: "lum-canvas", version: "1" });
  server.registerTool(name, { inputSchema: z.record(z.string(), z.unknown()) }, async (input, context) => {
    const localSignal = signal ? AbortSignal.any([signal, context.mcpReq.signal]) : context.mcpReq.signal;
    return CallToolResultSchema.parse(await execute(input, localSignal));
  });
  try {
    await server.connect(serverPort);
    await client.connect(clientPort);
    const result = await client.callTool({ name, arguments: args }, { signal, timeout: 30 * 60_000 });
    if (result.isError) throw new Error(result.content.flatMap(item => item.type === "text" ? [item.text] : []).join(" ") || "客户端订阅调用失败");
    return result;
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}
