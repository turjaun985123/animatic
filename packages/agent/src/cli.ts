#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createExecutor, executorFromScene } from "./tools.js";
import { PlannerLoop, MockLLMClient, HeuristicLLMClient } from "./planner.js";
import { parseScene } from "@animatic/core";

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function hasFlag(args: string[], name: string): boolean { return args.includes(name); }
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
