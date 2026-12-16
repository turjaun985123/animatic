import { describe, it, expect } from "vitest";
import { mkdtemp, writeFile, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createExecutor, createApiServer, validateManifest, runPluginSandbox, packPlugin, installPluginPack, pluginScaffold } from "@animatic/agent";

const execAsync = promisify(execFile);
async function tmpWork(): Promise<string> { return mkdtemp(join(tmpdir(), "animatic-plat-")); }

describe("plugin SDK v2", () => {
  it("manifest validation + scaffold", () => {
    const m = validateManifest({ name: "x", version: "1.0.0", capabilities: { actions: ["a"] }, permissions: ["network"] });
    expect(m.name).toBe("x");
    expect(() => validateManifest({ name: 3 })).toThrow();
    expect(() => validateManifest({ name: "x", version: "1", permissions: ["root"] })).toThrow();
    const scaf = pluginScaffold("demoplug");
    expect(scaf.manifest.name).toBe("demoplug");
    expect(scaf.indexCode).toContain("__plugin");
  });
  it("sandbox: pure compute works; network denied without permission; exec denied", async () => {
    const pure = await runPluginSandbox(`globalThis.__plugin = { handle: async (input) => ({ doubled: input.n * 2 }) };`, [], { n: 21 });
    expect(pure.ok).toBe(true);
    expect((pure.result as { doubled: number }).doubled).toBe(42);
    const net = await runPluginSandbox(`globalThis.__plugin = { handle: async () => { await fetch("https://example.com"); return 1; } };`, [], {});
    expect(net.ok).toBe(false);
    expect(net.error).toContain("Network permission denied");
    const execDenied = await runPluginSandbox(`globalThis.__plugin = { handle: async () => { require("child_process"); return 1; } };`, [], {});
    expect(execDenied.ok).toBe(false);
    expect(execDenied.error).toContain("Exec permission denied");
  }, 60000);
  it("sandbox timeout terminates runaway plugin", async () => {
    const r = await runPluginSandbox(`globalThis.__plugin = { handle: async () => { await new Promise(() => {}); } };`, [], {}, { timeoutMs: 800 });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("timeout");
  }, 60000);
  it("pack + install roundtrip", async () => {
    const work = await tmpWork();
    const dir = join(work, "myplug");
    const { mkdir } = await import("node:fs/promises");
    await mkdir(dir, { recursive: true });
    const scaf = pluginScaffold("myplug");
    await writeFile(join(dir, "plugin.json"), JSON.stringify(scaf.manifest));
    await writeFile(join(dir, "index.mjs"), scaf.indexCode);
    const pack = await packPlugin(dir);
    expect(pack.files["index.mjs"]).toContain("__plugin");
    const dest = await installPluginPack(pack, join(work, ".animatic-plugins"));
    expect((await stat(join(dest, "plugin.json"))).size).toBeGreaterThan(20);
    const installed = JSON.parse(await readFile(join(dest, "plugin.json"), "utf8")) as { name: string };
    expect(installed.name).toBe("myplug");
  });
});

describe("REST API + python client", () => {
  it("health/tools/call/jobs + auth", async () => {
    const exec = createExecutor(await tmpWork());
    const api = await createApiServer(exec, { token: "secret-test-token" });
    try {
      const health = await (await fetch(`${api.url}/health`)).json() as { ok: boolean };
      expect(health.ok).toBe(true);
      const unauth = await fetch(`${api.url}/tools`);
      expect(unauth.status).toBe(401);
      const tools = await (await fetch(`${api.url}/tools`, { headers: { authorization: "Bearer secret-test-token" } })).json() as { tools: Array<{ name: string }> };
      expect(tools.tools.some((t) => t.name === "doctor")).toBe(true);
      const doctor = await (await fetch(`${api.url}/tools/doctor`, { method: "POST", headers: { authorization: "Bearer secret-test-token", "content-type": "application/json" }, body: "{}" })).json() as { ok: boolean };
      expect(doctor.ok).toBe(true);
      const jobRes = await (await fetch(`${api.url}/jobs`, { method: "POST", headers: { authorization: "Bearer secret-test-token", "content-type": "application/json" }, body: JSON.stringify({ tool: "describe_scene", input: {} }) })).json() as { jobId: string };
      expect(jobRes.jobId).toBeTruthy();
      // poll until done
      let status = "";
      for (let i = 0; i < 40; i++) {
        const job = await (await fetch(`${api.url}/jobs/${jobRes.jobId}`, { headers: { authorization: "Bearer secret-test-token" } })).json() as { status: string };
        status = job.status;
        if (status === "done" || status === "error") break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(status).toBe("done");
    } finally {
      await api.close();
    }
  }, 120000);
  it("python client compiles and talks to the API", async () => {
    const exec = createExecutor(await tmpWork());
    const api = await createApiServer(exec, {});
    try {
      await execAsync("python3", ["-m", "py_compile", "python/animatic/__init__.py"]);
      const script = [
        "import sys, json",
        `sys.path.insert(0, ${JSON.stringify(join(process.cwd(), "python"))})`,
        "from animatic import AnimaticClient",
        `c = AnimaticClient(${JSON.stringify(api.url)})`,
        "print(json.dumps(c.health()))",
        "print(json.dumps(c.call_tool('doctor', {}).get('ok')))",
      ].join("\n");
      const { stdout } = await execAsync("python3", ["-c", script], { timeout: 60000 });
      expect(stdout).toContain('"ok": true');
      expect(stdout).toContain("true");
    } finally {
      await api.close();
    }
  }, 180000);
});
