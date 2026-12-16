import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createExecutor, type ToolExecutor } from "./tools.js";
import { registerPlannerTools } from "./planner.js";
import { registerV2Tools } from "./toolsV2.js";
import { registerAudioTools } from "./audioTools.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const EMBEDDED_GUIDE = [
  "# Animatic agent guide (embedded fallback)",
  "Workflow: create_project -> add_character/add_prop/set_background -> add_action/add_dialogue at markers -> lint_scene -> apply suggested patches -> describe_frame/contact_sheet to verify -> render_final.",
  "Key tools: list_capabilities (discover everything), build_from_brief (brief -> finished scene in one call), doctor (environment check).",
  "Locomotion never slides (distance-phased IK). Dialogue: text synthesizes locally (EN/Bangla) or pass an audio file; ElevenLabs supported via ELEVENLABS_API_KEY + voice IDs.",
  "Verify with describe_frame(t)/describe_timeline (text-native), fix with apply_patch from lint_scene suggestedPatch entries.",
].join("\n");
export function buildMcpServer(executor: ToolExecutor): McpServer {
  registerPlannerTools(executor);
  registerV2Tools(executor);
  registerAudioTools(executor);
  const server = new McpServer({ name: "animatic", version: "1.0.0" });
  server.resource("agent-guide", "animatic://guide", async (uri) => {
    let text = EMBEDDED_GUIDE;
    try { text = readFileSync(join(process.cwd(), "docs", "AGENT_GUIDE.md"), "utf8"); } catch { /* embedded fallback */ }
    return { contents: [{ uri: uri.href, mimeType: "text/markdown", text }] };
  });
  server.resource("capabilities", "animatic://capabilities", async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify({ tools: executor.listTools() }, null, 2) }],
  }));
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
