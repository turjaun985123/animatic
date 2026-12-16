import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createExecutor, type ToolExecutor } from "./tools.js";

export function buildMcpServer(executor: ToolExecutor): McpServer {
  const server = new McpServer({ name: "animatic", version: "1.0.0" });
  for (const def of executor.tools.values()) {
    const schema = def.inputSchema as z.ZodObject<Record<string, z.ZodTypeAny>>;
    const shape = (schema as unknown as { shape?: Record<string, z.ZodTypeAny> }).shape ?? {};
    server.tool(def.name, def.description, shape, async (args: Record<string, unknown>) => {
      const result = await executor.execute(def.name, args ?? {});
      const text = JSON.stringify(result);
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: result as unknown as Record<string, unknown>,
        isError: !result.ok,
      };
    });
  }
  return server;
}
export async function startMcpServer(workDir?: string): Promise<void> {
  const executor = createExecutor(workDir);
  const server = buildMcpServer(executor);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const workDir = process.argv[2];
  startMcpServer(workDir).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
