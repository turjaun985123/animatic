/**
 * Animatic Studio server (spec 3.5): a JSON-Patch client surface over the
 * engine. The server owns NO scene state beyond the transaction log —
 * UI edits arrive as patches with base versions, agent edits arrive via
 * tool calls, and both are appended to the same log with version vectors.
 * Conflicting patches (same path touched since baseVersion) get a
 * structured 409 unless forced (rebased, recorded). Preview frames are
 * cached per (version, t, size). Fully offline: the page is inline HTML.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { applyPatch, parseScene, renderFrame, type PatchOp, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToPng } from "@animatic/render";
import { executorFromScene, lintScene, snapshot, cloneScene, type ToolExecutor } from "@animatic/agent";

export interface StudioHandle { port: number; url: string; close: () => Promise<void>; version: () => number }
export interface LogEntry { version: number; ops: PatchOp[]; source: string; rebased?: boolean }

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>Animatic Studio</title>
<style>body{background:#0f172a;color:#e2e8f0;font-family:sans-serif;margin:16px}img{max-width:520px;background:#000}
button{background:#334155;color:#fff;border:0;padding:6px 12px;border-radius:6px;cursor:pointer}input[type=range]{width:55%}
pre{background:#020617;padding:10px;border-radius:8px;overflow:auto;max-height:260px;font-size:12px}textarea{width:96%;height:90px;background:#020617;color:#e2e8f0}
.col{display:inline-block;vertical-align:top;width:48%}</style></head>
<body><h2>Animatic Studio</h2>
<img id="frame" alt="frame">
<div><button id="play">▶ Play</button> <input id="scrub" type="range" min="0" max="100" value="0" step="0.1"> <span id="t">0.0s</span> <span id="ver"></span></div>
<div class="col"><h3>Timeline</h3><pre id="timeline">loading…</pre><h3>Nodes</h3><pre id="nodes"></pre></div>
<div class="col"><h3>Properties (selected node JSON → Apply patch)</h3><textarea id="props">{}</textarea><button id="applyProps">Apply patch</button>
<h3>QA</h3><pre id="qa">loading…</pre></div>
<div><h3>Ask agent / tool console</h3><input id="tool" placeholder='{"tool":"lint_scene","input":{}}' size="80"><button id="run">Run</button><pre id="out"></pre></div>
<h3>Transaction log</h3><pre id="log"></pre>
<script>
let playing=false,t=0,dur=6,last=performance.now(),ver=0,sel=null;
async function j(u,o){const r=await fetch(u,o);return r.json();}
async function meta(){const s=await j('/api/scene');ver=s.version;dur=s.scene.duration||6;document.getElementById('scrub').max=dur;document.getElementById('ver').textContent='v'+ver;
 document.getElementById('timeline').textContent=JSON.stringify(await j('/api/timeline'),null,1);
 const nodes=await j('/api/nodes');document.getElementById('nodes').textContent=nodes.map(n=>n.path+'  '+n.type+'  '+n.id).join('\\n');
 if(!sel&&nodes.length)sel=nodes.find(n=>n.type==='character')||nodes[0];
 if(sel){const sc=s.scene;let cur=sc;for(const p of sel.path.split('/').slice(1))cur=cur[Array.isArray(cur)?+p:p];document.getElementById('props').value=JSON.stringify({path:sel.path,node:cur},null,1);}}
async function draw(){document.getElementById('frame').src='/api/frame?t='+t.toFixed(2)+'&w=640&h=360';document.getElementById('t').textContent=t.toFixed(1)+'s';document.getElementById('scrub').value=t;}
async function qa(){const q=await j('/api/qa');document.getElementById('qa').textContent=q.issues.map((i,ix)=>i.code+' '+i.message).join('\\n')||'(clean)';}
async function log(){const l=await j('/api/log');document.getElementById('log').textContent=l.entries.slice(-12).map(e=>'v'+e.version+' ['+e.source+'] '+e.ops.map(o=>o.op+' '+o.path).join('; ')).join('\\n');}
async function refresh(){await meta();draw();qa();log();}
document.getElementById('play').onclick=()=>{playing=!playing;document.getElementById('play').textContent=playing?'❚❚ Pause':'▶ Play';last=performance.now();};
document.getElementById('scrub').oninput=e=>{t=parseFloat(e.target.value);draw();};
document.getElementById('applyProps').onclick=async()=>{try{const o=JSON.parse(document.getElementById('props').value);const r=await j('/api/patch',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ops:[{op:'replace',path:o.path,value:o.node}],baseVersion:ver,source:'ui-props',force:true})});document.getElementById('out').textContent=JSON.stringify(r,null,1);refresh();}catch(e){document.getElementById('out').textContent=String(e)}};
document.getElementById('run').onclick=async()=>{try{const req=JSON.parse(document.getElementById('tool').value);const r=await j('/api/tool',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(req)});document.getElementById('out').textContent=JSON.stringify(r,null,1);refresh();}catch(e){document.getElementById('out').textContent=String(e)}};
function loop(now){if(playing){t+=(now-last)/1000;if(t>dur)t=0;draw();}last=now;requestAnimationFrame(loop);}
const es=new EventSource('/api/events');es.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==='patch'||m.type==='tool')refresh();};
refresh();requestAnimationFrame(loop);setInterval(draw,4000);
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
function pathsOverlap(a: string, b: string): boolean {
  return a === b || a.startsWith(b + "/") || b.startsWith(a + "/") || a === "" || b === "";
}
function diffValues(a: unknown, b: unknown, path: string, ops: PatchOp[]): void {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) {
    ops.push({ op: "replace", path, value: b });
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) diffValues(a[i], b[i], `${path}/${i}`, ops);
    for (let i = n; i < b.length; i++) ops.push({ op: "add", path: `${path}/${i}`, value: b[i] });
    for (let i = a.length - 1; i >= n; i--) ops.push({ op: "remove", path: `${path}/${i}` });
    return;
  }
  const ao = a as Record<string, unknown>, bo = b as Record<string, unknown>;
  for (const k of Object.keys(bo)) if (!(k in ao)) ops.push({ op: "add", path: `${path}/${k}`, value: bo[k] });
  for (const k of Object.keys(ao)) {
    if (!(k in bo)) ops.push({ op: "remove", path: `${path}/${k}` });
    else diffValues(ao[k], bo[k], `${path}/${k}`, ops);
  }
}

const FIELD_DESCRIPTORS: Record<string, string[]> = {
  character: ["id", "type", "character", "transform", "opacity", "z"],
  text: ["id", "type", "text", "transform", "fontSize", "fill", "align", "fontFamily", "weight", "screenSpace", "z"],
  shape: ["id", "type", "shape", "transform", "opacity", "z"],
  group: ["id", "type", "children", "transform", "opacity", "z"],
  camera: ["id", "type", "transform", "zoom", "z"],
  scene: ["version", "name", "seed", "settings", "duration", "nodes", "tracks", "clips", "markers", "dialogue", "audioTracks", "style"],
};

export async function createStudioServer(opts: { executor?: ToolExecutor; scene?: SceneDocument; workDir?: string; port?: number }): Promise<StudioHandle> {
  let executor = opts.executor;
  if (!executor) {
    if (!opts.scene) throw new Error("createStudioServer needs executor or scene");
    executor = executorFromScene(opts.scene, opts.workDir);
  }
  const exec = executor;
  const log: LogEntry[] = [];
  const snapshots = new Map<number, SceneDocument>();
  snapshots.set(0, cloneScene(exec.project.scene));
  let version = 0;
  const listeners = new Set<ServerResponse>();
  const notify = (entry: LogEntry) => {
    const payload = `data: ${JSON.stringify({ type: "patch", version: entry.version, source: entry.source, ops: entry.ops.map((o) => ({ op: o.op, path: o.path })) })}\n\n`;
    for (const res of listeners) { try { res.write(payload); } catch { listeners.delete(res); } }
  };
  const commit = (ops: PatchOp[], source: string, rebased = false) => {
    version++;
    const entry: LogEntry = { version, ops, source, ...(rebased ? { rebased: true } : {}) };
    log.push(entry);
    snapshots.set(version, cloneScene(exec.project.scene));
    if (snapshots.size > 512) {
      const oldest = Math.min(...snapshots.keys());
      if (oldest !== version) snapshots.delete(oldest);
    }
    notify(entry);
    return entry;
  };
  const frameCache = new Map<string, Buffer>();

  const server: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const p = url.pathname;
      if (p === "/") { res.writeHead(200, { "content-type": "text/html" }); res.end(PAGE); return; }
      if (p === "/api/scene") { sendJson(res, 200, { scene: exec.project.scene, version }); return; }
      if (p === "/api/log") { sendJson(res, 200, { version, entries: log }); return; }
      if (p === "/api/qa") {
        const issues = lintScene(exec.project.scene);
        sendJson(res, 200, { issues, errors: issues.filter((i) => i.severity === "error").length, version });
        return;
      }
      if (p === "/api/frame") {
        const t = Math.max(0, Number(url.searchParams.get("t") ?? 0));
        const w = Math.min(1920, Math.max(16, Number(url.searchParams.get("w") ?? 640) || 640));
        const h = Math.min(1920, Math.max(16, Number(url.searchParams.get("h") ?? 360) || 360));
        const key = `${version}|${t.toFixed(3)}|${w}x${h}`;
        let png = frameCache.get(key);
        if (!png) {
          png = canvasToPng(renderFrameToCanvas(renderFrame(exec.project.scene, t), { width: w, height: h }));
          frameCache.set(key, png);
          if (frameCache.size > 256) { const first = frameCache.keys().next().value; if (first) frameCache.delete(first); }
        }
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        res.end(png);
        return;
      }
      if (p === "/api/timeline") {
        const scene = exec.project.scene;
        const ranges: Record<string, { start: number; end: number; keys: number }> = {};
        for (const tr of scene.tracks) {
          const keys = tr.keys as Array<{ t: number }>;
          if (!keys.length) continue;
          const r = ranges[tr.target] ?? { start: Infinity, end: -Infinity, keys: 0 };
          r.start = Math.min(r.start, keys[0]!.t); r.end = Math.max(r.end, keys[keys.length - 1]!.t); r.keys += keys.length;
          ranges[tr.target] = r;
        }
        sendJson(res, 200, { duration: scene.duration, markers: scene.markers, dialogue: scene.dialogue, tracks: ranges, version });
        return;
      }
      if (p === "/api/nodes") {
        const out: Array<{ id: string; type: string; path: string }> = [];
        const walk = (nodes: SceneDocument["nodes"], prefix: string) => nodes.forEach((n, i) => {
          const path = `${prefix}/${i}`;
          out.push({ id: n.id, type: n.type, path });
          if (n.type === "group") walk(n.children, `${path}/children`);
        });
        walk(exec.project.scene.nodes, "/nodes");
        sendJson(res, 200, out);
        return;
      }
      if (p === "/api/schema") {
        const type = url.searchParams.get("type") ?? "scene";
        const fields: string[] = [...(FIELD_DESCRIPTORS[type] ?? [])];
        // Union with keys actually present on nodes of this type in the scene.
        const collect = (nodes: SceneDocument["nodes"]) => {
          for (const n of nodes) {
            if (n.type === type) for (const k of Object.keys(n)) if (!fields.includes(k)) fields.push(k);
            if (n.type === "group") collect(n.children);
          }
        };
        if (type !== "scene") collect(exec.project.scene.nodes);
        else for (const k of Object.keys(exec.project.scene)) if (!fields.includes(k)) fields.push(k);
        sendJson(res, 200, { type, fields, version });
        return;
      }
      if (p === "/api/diff") {
        const from = Number(url.searchParams.get("from") ?? 0);
        const to = Number(url.searchParams.get("to") ?? version);
        const a = snapshots.get(from), b = snapshots.get(to);
        if (!a || !b) { sendJson(res, 404, { error: { code: "VERSION_NOT_FOUND", what: `Snapshot v${!a ? from : to} not found`, why: "Version aged out of the retained window or never existed.", fix: "Request diffs within the retained version range (see /api/log)." } }); return; }
        const ops: PatchOp[] = [];
        diffValues(a, b, "", ops);
        sendJson(res, 200, { from, to, ops });
        return;
      }
      if (p === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        res.write(`data: ${JSON.stringify({ type: "hello", version })}\n\n`);
        listeners.add(res);
        req.on("close", () => listeners.delete(res));
        return;
      }
      if (p === "/api/patch" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { ops?: PatchOp[]; baseVersion?: number; source?: string; force?: boolean };
        if (!Array.isArray(body.ops)) { sendJson(res, 400, { ok: false, error: { code: "VALIDATION", what: "Missing ops array", why: "POST /api/patch requires {ops, baseVersion}.", fix: "Send {ops: PatchOp[], baseVersion: number}." } }); return; }
        const base = body.baseVersion ?? version;
        if (base > version || base < 0) { sendJson(res, 409, { ok: false, error: { code: "VERSION_AHEAD", what: `baseVersion ${base} is not in the log (current v${version})`, why: "Client is ahead of the server log.", fix: "Refresh via GET /api/scene and rebase onto the returned version." } }); return; }
        const touchedSince = new Set<string>();
        for (const e of log) if (e.version > base) for (const o of e.ops) touchedSince.add(o.path);
        const conflicts = [...new Set(body.ops.map((o) => o.path).filter((path) => [...touchedSince].some((t) => pathsOverlap(path, t))))];
        if (conflicts.length && !body.force) {
          sendJson(res, 409, { ok: false, error: { code: "PATCH_CONFLICT", what: `Patch conflicts on ${conflicts.join(", ")}`, why: `Paths changed since v${base} (current v${version}).`, fix: "Refresh and rebase, or retry with force:true to accept last-writer-wins (recorded as rebased)." }, conflicts });
          return;
        }
        snapshot(exec.project);
        let applied: SceneDocument;
        try { applied = parseScene(applyPatch(exec.project.scene, body.ops)); }
        catch (e) { sendJson(res, 422, { ok: false, error: { code: "PATCH_INVALID", what: "Patch failed to apply", why: e instanceof Error ? e.message : String(e), fix: "Fix the op path/value against GET /api/scene, then retry." } }); return; }
        exec.project.scene = applied;
        const entry = commit(body.ops, body.source ?? "ui", conflicts.length > 0);
        sendJson(res, 200, { ok: true, version: entry.version, rebased: conflicts.length > 0 });
        return;
      }
      if (p === "/api/tool" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { tool?: string; input?: unknown };
        if (!body.tool) { sendJson(res, 400, { ok: false, error: { code: "VALIDATION", what: "Missing tool name", why: "POST /api/tool requires {tool, input}.", fix: "Send a tool name from list_capabilities." } }); return; }
        const before = JSON.stringify(exec.project.scene);
        const result = await exec.execute(body.tool, body.input ?? {});
        const after = JSON.stringify(exec.project.scene);
        if (result.ok && after !== before) {
          const entry = commit([{ op: "replace", path: "", value: JSON.parse(after) as unknown }], `agent:${body.tool}`);
          sendJson(res, 200, { ...result, studioVersion: entry.version });
          return;
        }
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
    version: () => version,
    close: async () => {
      for (const res of listeners) { try { res.end(); } catch { /* noop */ } }
      listeners.clear();
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
    },
  };
}
