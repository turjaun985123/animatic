import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { ToolExecutor } from "./tools.js";

export interface ApiJob { id: string; tool: string; status: "queued" | "running" | "done" | "error" | "cancelled"; result?: unknown; error?: string; createdAt: number }
export interface ApiServerHandle { port: number; url: string; close: () => Promise<void>; jobs: Map<string, ApiJob> }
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
 * REST/JSON-RPC-style API over the tool executor with an async job queue.
 * Auth: if a token is configured (opts.token or ANIMATIC_API_TOKEN), every
 * route except GET /health requires `Authorization: Bearer <token>` or
 * `x-api-key: <token>`. Job cancellation applies to queued jobs; running
 * jobs (e.g. renders) are not mid-flight cancellable (documented).
 */
export function createApiServer(executor: ToolExecutor, opts: { token?: string; port?: number } = {}): Promise<ApiServerHandle> {
  const token = opts.token ?? process.env["ANIMATIC_API_TOKEN"] ?? "";
  const jobs = new Map<string, ApiJob>();
  const cancelled = new Set<string>();
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (job: ApiJob, input: unknown) => {
    queue = queue.then(async () => {
      if (cancelled.has(job.id)) { job.status = "cancelled"; return; }
      job.status = "running";
      try {
        const result = await executor.execute(job.tool, input);
        job.result = result;
        job.status = result.ok ? "done" : "error";
        if (!result.ok) job.error = result.error.message;
      } catch (e) {
        job.status = "error";
        job.error = e instanceof Error ? e.message : String(e);
      }
    });
  };
  const authorized = (req: IncomingMessage): boolean => {
    if (!token) return true;
    const auth = req.headers["authorization"] ?? "";
    const key = req.headers["x-api-key"];
    return auth === `Bearer ${token}` || key === token;
  };
  const server: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/health") { sendJson(res, 200, { ok: true, service: "animatic-api", jobs: jobs.size }); return; }
      if (!authorized(req)) { sendJson(res, 401, { error: "unauthorized", hint: "Pass Authorization: Bearer <ANIMATIC_API_TOKEN>" }); return; }
      if (url.pathname === "/tools" && req.method === "GET") {
        sendJson(res, 200, { tools: executor.listTools() });
        return;
      }
      const toolMatch = url.pathname.match(/^\/tools\/(.+)$/);
      if (toolMatch && req.method === "POST") {
        const name = decodeURIComponent(toolMatch[1]!);
        const input = JSON.parse(await readBody(req) || "{}") as unknown;
        const result = await executor.execute(name, input);
        sendJson(res, 200, result);
        return;
      }
      if (url.pathname === "/jobs" && req.method === "POST") {
        const body = JSON.parse(await readBody(req) || "{}") as { tool?: string; input?: unknown };
        if (!body.tool) { sendJson(res, 400, { error: "missing tool" }); return; }
        const job: ApiJob = { id: randomUUID().slice(0, 12), tool: body.tool, status: "queued", createdAt: Date.now() };
        jobs.set(job.id, job);
        enqueue(job, body.input ?? {});
        sendJson(res, 202, { jobId: job.id, status: job.status });
        return;
      }
      if (url.pathname === "/jobs" && req.method === "GET") {
        sendJson(res, 200, { jobs: [...jobs.values()] });
        return;
      }
      const jobMatch = url.pathname.match(/^\/jobs\/([^/]+)$/);
      if (jobMatch && req.method === "GET") {
        const job = jobs.get(jobMatch[1]!);
        if (!job) { sendJson(res, 404, { error: "job not found" }); return; }
        sendJson(res, 200, job);
        return;
      }
      if (jobMatch && req.method === "DELETE") {
        const job = jobs.get(jobMatch[1]!);
        if (!job) { sendJson(res, 404, { error: "job not found" }); return; }
        if (job.status === "running") {
          sendJson(res, 409, { error: "job already running (mid-flight render cancel unsupported)", job });
          return;
        }
        cancelled.add(job.id);
        job.status = "cancelled";
        sendJson(res, 200, job);
        return;
      }
      sendJson(res, 404, { error: "not found" });
    } catch (e) {
      sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });
  return new Promise((resolvePromise) => {
    server.listen(opts.port ?? 0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : (opts.port ?? 0);
      resolvePromise({
        port,
        url: `http://127.0.0.1:${port}`,
        jobs,
        close: async () => { await new Promise<void>((r) => server.close(() => r())); },
      });
    });
  });
}
