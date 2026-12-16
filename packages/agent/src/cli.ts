#!/usr/bin/env node
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createExecutor, executorFromScene } from "./tools.js";
import { PlannerLoop, MockLLMClient, HeuristicLLMClient } from "./planner.js";
import { summarizeRunLog, formatTraceReport } from "./trace.js";
import { createPreviewServer } from "./serve.js";
import { validateManifest, runPluginSandbox, packPlugin, installPluginPack, pluginScaffold } from "./pluginSdk.js";
import { createApiServer } from "./api.js";
import { createInterface } from "node:readline";
import { parseScene } from "@animatic/core";

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function hasFlag(args: string[], name: string): boolean { return args.includes(name); }

export function replCompleter(line: string, toolNames: string[]): [string[], string] {
  const commands = ["help", "quit", "doctor", ...toolNames];
  const matches = commands.filter((c) => c.startsWith(line.trim()));
  return [matches.length ? matches : commands, line];
}
async function runRepl(executor: ReturnType<typeof createExecutor>): Promise<number> {
  const toolNames = [...executor.tools.keys()];
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "animatic> ",
    completer: (line: string) => replCompleter(line, toolNames),
  });
  rl.prompt();
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) { rl.prompt(); continue; }
    if (trimmed === "quit" || trimmed === "exit") break;
    if (trimmed === "help") {
      console.log("Commands: <tool> {json} | {\"tool\":\"...\",\"input\":{...}} | doctor | help | quit");
      console.log("Tools:", toolNames.join(", "));
      rl.prompt();
      continue;
    }
    try {
      let tool = "";
      let input: unknown = {};
      if (trimmed.startsWith("{")) {
        const parsed = JSON.parse(trimmed) as { tool?: string; input?: unknown };
        tool = parsed.tool ?? "";
        input = parsed.input ?? {};
      } else {
        const sp = trimmed.indexOf(" ");
        tool = sp >= 0 ? trimmed.slice(0, sp) : trimmed;
        input = sp >= 0 ? JSON.parse(trimmed.slice(sp + 1)) : {};
      }
      const result = await executor.execute(tool, input);
      console.log(JSON.stringify(result).slice(0, 4000));
    } catch (e) {
      console.log(JSON.stringify({ ok: false, error: { code: "REPL", message: e instanceof Error ? e.message : String(e), hint: "Type: toolName {json} or {\"tool\":\"name\",\"input\":{...}}" } }));
    }
    rl.prompt();
  }
  return 0;
}
async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const workDir = resolve(arg(rest, "--workdir") ?? process.cwd());
  switch (command) {
    case "run": {
      const briefPath = rest.find((a) => !a.startsWith("--") && a !== arg(rest, "--out") && a !== arg(rest, "--mock") && a !== arg(rest, "--iterations"));
      if (!briefPath) { console.error("Usage: animatic run <brief.md> [--out out.mp4] [--mock run.jsonl] [--iterations N]"); return 2; }
      const brief = await readFile(resolve(briefPath), "utf8");
      const mockPath = arg(rest, "--mock");
      const outPath = arg(rest, "--out");
      const llm = mockPath ? await MockLLMClient.fromRunLogFile(resolve(mockPath)) : new HeuristicLLMClient();
      const executor = createExecutor(workDir);
      const planner = new PlannerLoop(llm, executor);
      const result = await planner.run(brief, {
        workDir,
        maxIterations: Number(arg(rest, "--iterations") ?? 3),
        renderFinal: true,
        outputPath: outPath ? resolve(outPath) : undefined,
        logPath: join2(workDir, "run.jsonl"),
      });
      console.log(JSON.stringify({ ok: true, output: result.outputPath, duration: result.scene.duration, lint: result.lint.summary, contactSheet: result.contactSheetPath, log: join2(workDir, "run.jsonl") }, null, 2));
      return result.lint.summary.errors === 0 ? 0 : 1;
    }
    case "render": {
      const scenePath = rest.find((a) => !a.startsWith("--") && a !== arg(rest, "--out") && a !== arg(rest, "--preset"));
      if (!scenePath) { console.error("Usage: animatic render <scene.json> [--out out.mp4] [--preset shorts]"); return 2; }
      const scene = parseScene(JSON.parse(await readFile(resolve(scenePath), "utf8")) as unknown);
      const executor = executorFromScene(scene, workDir);
      const res = await executor.execute("render_final", { output: arg(rest, "--out"), preset: arg(rest, "--preset") });
      console.log(JSON.stringify(res, null, 2));
      return res.ok ? 0 : 1;
    }
    case "qa": {
      const scenePath = rest.find((a) => !a.startsWith("--"));
      if (!scenePath) { console.error("Usage: animatic qa <scene.json>"); return 2; }
      const scene = parseScene(JSON.parse(await readFile(resolve(scenePath), "utf8")) as unknown);
      const executor = executorFromScene(scene, workDir);
      const res = await executor.execute("lint_scene", {});
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) return 1;
      return (res.result as { summary: { errors: number } }).summary.errors === 0 ? 0 : 1;
    }
    case "describe": {
      const scenePath = rest.find((a) => !a.startsWith("--") && a !== arg(rest, "--t"));
      if (!scenePath) { console.error("Usage: animatic describe <scene.json> [--t seconds]"); return 2; }
      const scene = parseScene(JSON.parse(await readFile(resolve(scenePath), "utf8")) as unknown);
      const executor = executorFromScene(scene, workDir);
      const tArg = arg(rest, "--t");
      const res = tArg !== undefined
        ? await executor.execute("describe_frame", { t: Number(tArg) })
        : await executor.execute("describe_timeline", {});
      console.log(JSON.stringify(res, null, 2));
      return res.ok ? 0 : 1;
    }
    case "tools": {
      const executor = createExecutor(workDir);
      const res = await executor.execute("list_capabilities", {});
      console.log(JSON.stringify(res, null, 2));
      return 0;
    }
    case "trace": {
      const logPath = rest[0] && !rest[0].startsWith("--") ? rest[0] : join2(workDir, "run.jsonl");
      const summary = await summarizeRunLog(resolve(logPath));
      console.log(formatTraceReport(summary));
      return 0;
    }
    case "serve": {
      const scenePath = rest.find((a) => !a.startsWith("--") && a !== arg(rest, "--port"));
      if (!scenePath) { console.error("Usage: animatic serve <scene.json> [--port N]"); return 2; }
      const port = Number(arg(rest, "--port") ?? 8765);
      const handle = await createPreviewServer({ scenePath: resolve(scenePath), workDir, port });
      console.log(`Animatic preview: ${handle.url} (Ctrl+C to stop)`);
      await new Promise<void>((resolvePromise) => {
        const stop = () => { void handle.close().then(() => resolvePromise()); };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
      return 0;
    }
    case "repl": {
      const executor = createExecutor(workDir);
      return await runRepl(executor);
    }
    case "plugin": {
      const sub = rest[0];
      const target = rest[1] && !rest[1].startsWith("--") ? rest[1] : "";
      if (sub === "init") {
        if (!target) { console.error("Usage: animatic plugin init <name>"); return 2; }
        const dir = resolve(workDir, "plugins", target);
        const scaf = pluginScaffold(target);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, "plugin.json"), JSON.stringify(scaf.manifest, null, 2) + "\n");
        await writeFile(join(dir, "index.mjs"), scaf.indexCode);
        await writeFile(join(dir, "README.md"), scaf.readme);
        console.log(JSON.stringify({ ok: true, created: dir }));
        return 0;
      }
      if (sub === "test") {
        if (!target) { console.error("Usage: animatic plugin test <dir>"); return 2; }
        const dir = resolve(target);
        const manifest = validateManifest(JSON.parse(await readFile(join(dir, "plugin.json"), "utf8")) as unknown);
        const code = await readFile(join(dir, "index.mjs"), "utf8");
        const result = await runPluginSandbox(code, manifest.permissions, { ping: true });
        console.log(JSON.stringify({ manifest: manifest.name, sandbox: result }, null, 2));
        return result.ok ? 0 : 1;
      }
      if (sub === "pack") {
        if (!target) { console.error("Usage: animatic plugin pack <dir>"); return 2; }
        const dir = resolve(target);
        const pack = await packPlugin(dir);
        const out = resolve(`${dir}.animatic-plugin.json`);
        await writeFile(out, JSON.stringify(pack, null, 2));
        console.log(JSON.stringify({ ok: true, pack: out, name: pack.manifest.name }));
        return 0;
      }
      if (sub === "install") {
        if (!target) { console.error("Usage: animatic plugin install <pack.json>"); return 2; }
        const pack = JSON.parse(await readFile(resolve(target), "utf8")) as Awaited<ReturnType<typeof packPlugin>>;
        const dest = await installPluginPack(pack, join(workDir, ".animatic-plugins"));
        console.log(JSON.stringify({ ok: true, installed: dest }));
        return 0;
      }
      console.error("Usage: animatic plugin init|test|pack|install ...");
      return 2;
    }
    case "api": {
      const port = Number(arg(rest, "--port") ?? 8787);
      const executor = createExecutor(workDir);
      const { registerPlannerTools } = await import("./planner.js");
      const { registerV2Tools } = await import("./toolsV2.js");
      const { registerAudioTools } = await import("./audioTools.js");
      registerAudioTools(registerV2Tools(registerPlannerTools(executor)));
      const handle = await createApiServer(executor, { port });
      console.log(`Animatic API: ${handle.url} (token ${process.env["ANIMATIC_API_TOKEN"] ? "required" : "open"})`);
      await new Promise<void>((resolvePromise) => {
        const stop = () => { void handle.close().then(() => resolvePromise()); };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
      return 0;
    }
    case "doctor": {
      const executor = createExecutor(workDir);
      const res = await executor.execute("doctor", {});
      console.log(JSON.stringify(res, null, 2));
      return res.ok ? 0 : 1;
    }
    case "init": {
      const name = rest.find((a) => !a.startsWith("--"));
      if (!name) { console.error("Usage: animatic init <project-name>"); return 2; }
      const dir = resolve(workDir, name);
      await mkdir(join(dir, "src"), { recursive: true });
      await mkdir(join(dir, "out"), { recursive: true });
      await writeFile(join(dir, "brief.md"), [
        `# ${name} — brief`,
        "",
        "Conventions the heuristic planner understands:",
        '- `Mia walks in.` / `Mia waves.` — action beats',
        '- `Mia says: "Hello world!"` — dialogue (synthesized locally, EN/Bangla)',
        '- Aspect: write 9:16 for a vertical Short, 16:9 otherwise.',
        "",
        "Replace this brief with your story, then run:",
        "  npx tsx ../../packages/agent/src/cli.ts run brief.md --out out/final.mp4",
        "",
      ].join("\n"));
      await writeFile(join(dir, "voices.json"), JSON.stringify({
        provider: "elevenlabs",
        note: "Set ELEVENLABS_API_KEY env (never commit keys). Fill voice IDs from your ElevenLabs library, or leave empty for local synth fallback.",
        modelId: "eleven_multilingual_v2",
        characters: { hero: { voiceId: "", env: "ELEVENLABS_VOICE_HERO" } },
      }, null, 2) + "\n");
      await writeFile(join(dir, ".env.example"), "ELEVENLABS_API_KEY=\nELEVENLABS_VOICE_HERO=\n# ANIMATIC_GPU=0  # uncomment to force software encode\n");
      await writeFile(join(dir, "src", "build.ts"), [
        "// Minimal Animatic project build — adapt freely.",
        "import { createExecutor } from \"@animatic/agent\";",
        "const exec = createExecutor(new URL(\"..\", import.meta.url).pathname);",
        "await exec.execute(\"create_project\", { width: 1080, height: 1920, fps: 30, aspect: \"9:16\" });",
        "await exec.execute(\"add_character\", { id: \"hero\", kind: \"stickman\", x: 300, y: 1500 });",
        "await exec.execute(\"add_action\", { character: \"hero\", action: \"wave\", at: 0.5 });",
        "await exec.execute(\"add_dialogue\", { character: \"hero\", text: \"Hello from my new Animatic project!\", at: 2 });",
        "const lint = await exec.execute(\"lint_scene\", {});",
        "console.log(JSON.stringify(lint, null, 2));",
        "await exec.execute(\"render_final\", { output: \"out/final.mp4\", preset: \"shorts\" });",
        "",
      ].join("\n"));
      await writeFile(join(dir, "README.md"), `# ${name}\n\nBuilt with Animatic. See ../../docs/AGENT_GUIDE.md.\n\n- Brief: brief.md\n- Voices: voices.json (ElevenLabs optional)\n- Build: npx tsx src/build.ts\n`);
      console.log(JSON.stringify({ ok: true, created: dir, next: ["edit brief.md", "npx tsx ../../packages/agent/src/cli.ts run brief.md --out out/final.mp4"] }, null, 2));
      return 0;
    }
    case "mcp": {
      const { startMcpServer } = await import("./mcp.js");
      await startMcpServer(workDir);
      return 0;
    }
    case "--help": case "-h": case undefined: {
      console.log([
        "Animatic CLI (run via tsx):",
        "  animatic run <brief.md> [--out out.mp4] [--mock run.jsonl] [--iterations N]",
        "  animatic render <scene.json> [--out out.mp4] [--preset shorts]",
        "  animatic qa <scene.json>",
        "  animatic describe <scene.json> [--t seconds]",
        "  animatic tools",
        "  animatic mcp [--workdir DIR]",
        "  animatic doctor",
        "  animatic init <project-name>",
        "  animatic trace report <run.jsonl>",
        "  animatic serve <scene.json> [--port N]",
        "  animatic repl",
        "  animatic plugin init|test|pack|install ...",
        "  animatic api [--port N]",
      ].join("\n"));
      return command === undefined ? 2 : 0;
    }
    default:
      console.error(`Unknown command "${command}". Try: run | render | qa | describe | tools | mcp`);
      return 2;
  }
}
function join2(a: string, b: string): string { return `${a.replace(/\/$/, "")}/${b}`; }
if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((code) => process.exit(code)).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
export { main as cliMain };
