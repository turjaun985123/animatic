import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { watch, type FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import { renderFrame } from "@animatic/core";
import { renderFrameToCanvas, canvasToPng } from "@animatic/render";
import { lintScene } from "./qa.js";
import { executorFromScene } from "./tools.js";
import { parseScene, type SceneDocument } from "@animatic/core";
import type { ToolExecutor } from "./tools.js";

export interface PreviewServerHandle { port: number; url: string; close: () => Promise<void> }
const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>Animatic Preview</title>
<style>body{background:#0f172a;color:#e2e8f0;font-family:sans-serif;margin:16px}img{max-width:100%;background:#000}
button{background:#334155;color:#fff;border:0;padding:6px 12px;border-radius:6px;cursor:pointer}input[type=range]{width:60%}
pre{background:#020617;padding:12px;border-radius:8px;overflow:auto;max-height:240px}</style></head>
<body><h2>Animatic Live Preview</h2>
<img id="frame" alt="frame">
<div><button id="play">▶ Play</button> <input id="scrub" type="range" min="0" max="100" value="0" step="0.1"> <span id="t">0.0s</span></div>
<h3>QA</h3><pre id="qa">loading…</pre>
<h3>Tool console</h3><input id="tool" placeholder='{"tool":"lint_scene","input":{}}' size="70"><button id="run">Run</button><pre id="out"></pre>
<script>
let playing=false, t=0, dur=10, last=performance.now();
async function loadMeta(){const r=await fetch('/api/scene');const s=await r.json();dur=s.duration||s.settings?.duration||10;document.getElementById('scrub').max=dur;}
async function draw(){const img=document.getElementById('frame');img.src='/api/frame?t='+t.toFixed(2);document.getElementById('t').textContent=t.toFixed(1)+'s';document.getElementById('scrub').value=t;}
async function qa(){const r=await fetch('/api/qa');document.getElementById('qa').textContent=JSON.stringify(await r.json(),null,1);}
document.getElementById('play').onclick=()=>{playing=!playing;document.getElementById('play').textContent=playing?'❚❚ Pause':'▶ Play';last=performance.now();};
document.getElementById('scrub').oninput=e=>{t=parseFloat(e.target.value);draw();};
document.getElementById('run').onclick=async()=>{try{const req=JSON.parse(document.getElementById('tool').value);const r=await fetch('/api/tool',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(req)});document.getElementById('out').textContent=JSON.stringify(await r.json(),null,1);draw();qa();}catch(e){document.getElementById('out').textContent=String(e)}};
function loop(now){if(playing){t+=(now-last)/1000;if(t>dur)t=0;draw();}last=now;requestAnimationFrame(loop);}
loadMeta().then(draw);qa();requestAnimationFrame(loop);
setInterval(draw, 4000);
</script></body></html>`;
async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}
function sendJson(res: ServerResponse, status: number, obj: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
}
/**
 * Live preview server: scrubbable PNG preview + QA panel + tool console.
 * Scene source: a live ToolExecutor, or a scene.json path with hot reload.
 */
export async function createPreviewServer(opts: { executor?: ToolExecutor; scenePath?: string; workDir?: string; port?: number }): Promise<PreviewServerHandle> {
  let executor = opts.executor;
  let watcher: FSWatcher | null = null;
  if (!executor) {
    if (!opts.scenePath) throw new Error("createPreviewServer needs executor or scenePath");
    const load = async () => parseScene(JSON.parse(await readFile(opts.scenePath!, "utf8")) as unknown);
    executor = executorFromScene(await load(), opts.workDir);
    watcher = watch(opts.scenePath, async () => {
      try { executor!.project.scene = await load(); } catch { /* keep last good scene */ }
    });
  }
  const exec = executor;
  const server: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(PAGE);
        return;
      }
      if (url.pathname === "/api/scene") { sendJson(res, 200, exec.project.scene); return; }
      if (url.pathname === "/api/qa") {
        const issues = lintScene(exec.project.scene);
        sendJson(res, 200, { issues, errors: issues.filter((i) => i.severity === "error").length });
        return;
      }
      if (url.pathname === "/api/frame") {
        const t = Number(url.searchParams.get("t") ?? 0);
        const w = Number(url.searchParams.get("w") ?? 640);
        const h = Number(url.searchParams.get("h") ?? 360);
        const fs = renderFrame(exec.project.scene, Math.max(0, t));
        const png = canvasToPng(renderFrameToCanvas(fs, { width: Math.min(1280, Math.max(16, w || 640)), height: Math.min(1280, Math.max(16, h || 360)) }));
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        res.end(png);
        return;
      }
      if (url.pathname === "/api/tool" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { tool?: string; input?: unknown };
        if (!body.tool) { sendJson(res, 400, { ok: false, error: { code: "VALIDATION", message: "Missing tool name", hint: "POST {tool, input}" } }); return; }
        const result = await exec.execute(body.tool, body.input ?? {});
        sendJson(res, 200, result);
        return;
      }
      sendJson(res, 404, { error: "not found" });
    } catch (e) {
      sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });
  await new Promise<void>((resolvePromise) => server.listen(opts.port ?? 0, "127.0.0.1", resolvePromise));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : (opts.port ?? 0);
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      watcher?.close();
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
    },
  };
}
