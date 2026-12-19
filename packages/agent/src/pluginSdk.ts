import { Worker } from "node:worker_threads";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { registerSkill, type SkillManifest } from "./skills.js";

export const PluginManifestSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  engineRange: z.string().default(">=1.0.0"),
  description: z.string().optional(),
  capabilities: z.object({
    actions: z.array(z.string()).default([]),
    characters: z.array(z.string()).default([]),
    visemeSets: z.array(z.string()).default([]),
    g2pLanguages: z.array(z.string()).default([]),
    aligners: z.array(z.string()).default([]),
    ttsAdapters: z.array(z.string()).default([]),
    soundPacks: z.array(z.string()).default([]),
    stylePacks: z.array(z.string()).default([]),
    importers: z.array(z.string()).default([]),
    exporters: z.array(z.string()).default([]),
    critics: z.array(z.string()).default([]),
  }).prefault({}),
  permissions: z.array(z.enum(["fs-read", "fs-write", "network", "exec"])).default([]),
});
export type PluginManifest = z.infer<typeof PluginManifestSchema>;
export function validateManifest(data: unknown): PluginManifest {
  return PluginManifestSchema.parse(data);
}
export interface SandboxResult { ok: boolean; result?: unknown; error?: string }
/**
 * Run untrusted plugin code in a worker thread with declared-permission
 * enforcement: `fetch` throws unless `network` is granted, `child_process`
 * requires load normally throws unless `exec` is granted (Module._load hook),
 * and a hard timeout terminates the worker. Plugins expose
 * `globalThis.__plugin = { handle(input) }` (sync or async).
 */
export function runPluginSandbox(code: string, permissions: string[], input: unknown, opts: { timeoutMs?: number } = {}): Promise<SandboxResult> {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const workerCode = `
const { parentPort, workerData } = require("worker_threads");
if (!workerData.permissions.includes("network")) {
  globalThis.fetch = () => { throw new Error("Network permission denied (plugin sandbox)"); };
}
if (!workerData.permissions.includes("exec")) {
  const Module = require("module");
  const origLoad = Module._load;
  Module._load = function (request, ...args) {
    if (request === "child_process") throw new Error("Exec permission denied (plugin sandbox)");
    return origLoad.call(this, request, ...args);
  };
}
(async () => {
  try {
    eval(workerData.code);
    const plugin = globalThis.__plugin;
    const handler = plugin && (plugin.handle || plugin);
    if (typeof handler !== "function") throw new Error("Plugin must set globalThis.__plugin.handle(input)");
    const result = await handler(workerData.input);
    parentPort.postMessage({ ok: true, result: result === undefined ? null : result });
  } catch (e) {
    parentPort.postMessage({ ok: false, error: String((e && e.message) || e) });
  }
})();
`;
  return new Promise((resolvePromise) => {
    const worker = new Worker(workerCode, { eval: true, workerData: { code, permissions, input } });
    const timer = setTimeout(() => {
      void worker.terminate();
      resolvePromise({ ok: false, error: `Plugin sandbox timeout after ${timeoutMs}ms` });
    }, timeoutMs);
    worker.on("message", (msg: { ok: boolean; result?: unknown; error?: string }) => {
      clearTimeout(timer);
      void worker.terminate();
      resolvePromise(msg.ok ? { ok: true, result: msg.result } : { ok: false, error: msg.error ?? "plugin error" });
    });
    worker.on("error", (e) => {
      clearTimeout(timer);
      resolvePromise({ ok: false, error: e instanceof Error ? e.message : String(e) });
    });
  });
}
const pathToFileUrl = (p: string) => new URL(`file://${p}`).href;
/**
 * Load a TRUSTED local plugin (in-process): reads plugin.json, imports
 * index.mjs, and registers declared action/character skills.
 * Untrusted code must go through runPluginSandbox instead.
 */
export async function loadPluginTrusted(dir: string): Promise<{ manifest: PluginManifest; registered: string[] }> {
  const manifest = validateManifest(JSON.parse(await readFile(join(dir, "plugin.json"), "utf8")) as unknown);
  const mod = await import(pathToFileUrl(join(dir, "index.mjs"))) as Record<string, unknown>;
  const registered: string[] = [];
  for (const actionName of manifest.capabilities.actions) {
    const fn = mod[actionName] as ((charId: string, rig: unknown, opts: unknown) => unknown) | undefined;
    if (typeof fn !== "function") throw new Error(`Plugin ${manifest.name}: declared action "${actionName}" not exported from index.mjs`);
    const skillManifest: SkillManifest = { name: actionName, description: `${manifest.name} action`, kind: "action", version: manifest.version };
    registerSkill(skillManifest, { action: fn as never });
    registered.push(actionName);
  }
  for (const charName of manifest.capabilities.characters) {
    const fn = mod[charName] as ((opts: Record<string, unknown>) => unknown) | undefined;
    if (typeof fn !== "function") throw new Error(`Plugin ${manifest.name}: declared character "${charName}" not exported`);
    registerSkill({ name: charName, description: `${manifest.name} character`, kind: "character", version: manifest.version }, { character: fn as never });
    registered.push(charName);
  }
  return { manifest, registered };
}
export interface PluginPack { manifest: PluginManifest; files: Record<string, string> }
export async function packPlugin(dir: string): Promise<PluginPack> {
  const manifest = validateManifest(JSON.parse(await readFile(join(dir, "plugin.json"), "utf8")) as unknown);
  const files: Record<string, string> = {};
  const indexCode = await readFile(join(dir, "index.mjs"), "utf8").catch(() => "");
  if (indexCode) files["index.mjs"] = indexCode;
  return { manifest, files };
}
export async function installPluginPack(pack: PluginPack, pluginsDir: string): Promise<string> {
  const dest = join(pluginsDir, pack.manifest.name);
  await mkdir(dest, { recursive: true });
  await writeFile(join(dest, "plugin.json"), JSON.stringify(pack.manifest, null, 2) + "\n");
  for (const [name, content] of Object.entries(pack.files)) {
    await mkdir(dirname(join(dest, name)), { recursive: true });
    await writeFile(join(dest, name), content);
  }
  return dest;
}
export function pluginScaffold(name: string): { manifest: PluginManifest; indexCode: string; readme: string } {
  const manifest: PluginManifest = {
    name, version: "0.1.0", engineRange: ">=1.0.0",
    description: `${name} — Animatic plugin`,
    capabilities: { actions: ["greet"], characters: [], visemeSets: [], g2pLanguages: [], aligners: [], ttsAdapters: [], soundPacks: [], stylePacks: [], importers: [], exporters: [], critics: [] },
    permissions: [],
  };
  const indexCode = [
    "// Animatic plugin entry (trusted local load) / sandbox handler.",
    "export function greet(charId, rig, opts) {",
    "  return { duration: 0.6, tracks: [], events: [] };",
    "}",
    "// Sandbox entry (when run via runPluginSandbox):",
    "globalThis.__plugin = { handle: async (input) => ({ echo: input }) };",
    "",
  ].join("\n");
  return { manifest, indexCode, readme: `# ${name}\n\nAnimatic plugin. Test: animatic plugin test .  Pack: animatic plugin pack .  Install: animatic plugin install <pack>\n` };
}
