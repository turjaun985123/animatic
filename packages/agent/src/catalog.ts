/**
 * Machine-readable tool catalog for AI agents.
 * Generated from the same executor that serves the CLI, MCP server and HTTP API,
 * so `docs/tools.json`, `animatic tools --json` and the live tool surface agree.
 */
import { z } from "zod";
import type { ToolExecutor } from "./tools.js";

export interface ToolCatalogInput {
  type: string;
  required: boolean;
  enum?: unknown[];
  description?: string;
}
export interface ToolCatalogEntry {
  name: string;
  description: string;
  inputs: Record<string, ToolCatalogInput>;
}
export interface ToolCatalog {
  count: number;
  tools: ToolCatalogEntry[];
}

function typeLabel(v: unknown): string {
  if (!v || typeof v !== "object") return "any";
  const s = v as { type?: unknown; enum?: unknown[]; const?: unknown; anyOf?: unknown[]; oneOf?: unknown[]; items?: unknown };
  if (Array.isArray(s.enum)) return s.enum.map((e) => JSON.stringify(e)).join(" | ");
  if (s.const !== undefined) return `const ${JSON.stringify(s.const)}`;
  if (Array.isArray(s.anyOf) || Array.isArray(s.oneOf)) {
    const parts = ((s.anyOf ?? s.oneOf) as unknown[]).map(typeLabel);
    return [...new Set(parts)].join(" | ");
  }
  if (s.type === "array") return `${typeLabel(s.items)}[]`;
  if (Array.isArray(s.type)) return s.type.map(String).join(" | ");
  if (typeof s.type === "string") return s.type;
  return "any";
}

/** Build a compact, deterministic catalog (name, description, typed inputs) from any executor. */
export function buildToolCatalog(executor: ToolExecutor): ToolCatalog {
  const tools = [...executor.tools.values()].map((t): ToolCatalogEntry => {
    const js = z.toJSONSchema(t.inputSchema as z.ZodTypeAny, { unrepresentable: "any", io: "input" }) as {
      properties?: Record<string, unknown>;
      required?: string[];
    };
    const props = js.properties ?? {};
    const required = new Set(js.required ?? []);
    const inputs: Record<string, ToolCatalogInput> = {};
    for (const [k, v] of Object.entries(props)) {
      const vv = (v ?? {}) as { enum?: unknown[]; description?: string };
      const entry: ToolCatalogInput = { type: typeLabel(v), required: required.has(k) };
      if (Array.isArray(vv.enum)) entry.enum = vv.enum;
      if (typeof vv.description === "string") entry.description = vv.description;
      inputs[k] = entry;
    }
    return { name: t.name, description: t.description, inputs };
  });
  return { count: tools.length, tools };
}
