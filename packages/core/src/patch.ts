// RFC 6902 JSON Patch support (add/remove/replace/move/copy/test).
export interface PatchOp { op: "add" | "remove" | "replace" | "move" | "copy" | "test"; path: string; value?: unknown; from?: string }
export class PatchError extends Error { constructor(message: string, public opIndex?: number) { super(message); this.name = "PatchError"; } }
function clone<T>(v: T): T { return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T); }
function parsePointer(pointer: string): string[] {
  if (pointer === "") return [];
  if (!pointer.startsWith("/")) throw new PatchError(`Invalid JSON pointer "${pointer}"`);
  return pointer.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}
function getAt(doc: unknown, parts: string[]): unknown {
  let cur: unknown = doc;
  for (const p of parts) {
    if (Array.isArray(cur)) { const i = p === "-" ? cur.length : Number(p); if (!Number.isInteger(i) || i < 0 || i >= cur.length) throw new PatchError(`Index out of bounds at "${p}"`); cur = cur[i]; }
    else if (cur && typeof cur === "object") { if (!(p in (cur as Record<string, unknown>))) throw new PatchError(`Path segment "${p}" does not exist`); cur = (cur as Record<string, unknown>)[p]; }
    else throw new PatchError(`Cannot traverse into "${p}"`);
  }
  return cur;
}
function parentAt(doc: unknown, parts: string[]): { parent: unknown; key: string } {
  return { parent: getAt(doc, parts.slice(0, -1)), key: parts[parts.length - 1]! };
}
function deepEqual(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }
export function applyPatch<T>(doc: T, ops: readonly PatchOp[]): T {
  const root = clone(doc) as Record<string, unknown>;
  ops.forEach((op, idx) => {
    try {
      const parts = parsePointer(op.path);
      if (parts.length === 0) {
        if (op.op === "replace" || op.op === "add") { Object.keys(root).forEach((k) => delete root[k]); Object.assign(root, clone(op.value) as object); return; }
        if (op.op === "test") { if (!deepEqual(root, op.value)) throw new PatchError("Test failed at root"); return; }
        throw new PatchError(`Cannot ${op.op} the document root`);
      }
      const { parent, key } = parentAt(root, parts);
      if (Array.isArray(parent)) {
        const insert = (value: unknown) => { const i = key === "-" ? parent.length : Number(key); if (!Number.isInteger(i) || i < 0 || i > parent.length) throw new PatchError(`Array index "${key}" out of bounds`); parent.splice(i, 0, clone(value)); };
        const at = () => { const i = key === "-" ? parent.length - 1 : Number(key); if (!Number.isInteger(i) || i < 0 || i >= parent.length) throw new PatchError(`Array index "${key}" out of bounds`); return i; };
        switch (op.op) {
          case "add": insert(op.value); break;
          case "replace": parent[at()] = clone(op.value); break;
          case "remove": parent.splice(at(), 1); break;
          case "test": if (!deepEqual(parent[at()], op.value)) throw new PatchError(`Test failed at ${op.path}`); break;
          case "copy": case "move": {
            const val = getAt(root, parsePointer(op.from ?? ""));
            if (op.op === "move") { const fp = parsePointer(op.from ?? ""); const { parent: fp2, key: fk } = parentAt(root, fp); if (Array.isArray(fp2)) fp2.splice(Number(fk), 1); else delete (fp2 as Record<string, unknown>)[fk]; }
            insert(val); break;
          }
        }
      } else if (parent && typeof parent === "object") {
        const rec = parent as Record<string, unknown>;
        switch (op.op) {
          case "add": case "replace": rec[key] = clone(op.value); break;
          case "remove": if (!(key in rec)) throw new PatchError(`"${key}" does not exist`); delete rec[key]; break;
          case "test": if (!deepEqual(rec[key], op.value)) throw new PatchError(`Test failed at ${op.path}`); break;
          case "copy": case "move": {
            const val = getAt(root, parsePointer(op.from ?? ""));
            if (op.op === "move") { const fp = parsePointer(op.from ?? ""); const { parent: fp2, key: fk } = parentAt(root, fp); if (Array.isArray(fp2)) fp2.splice(Number(fk), 1); else delete (fp2 as Record<string, unknown>)[fk]; }
            rec[key] = clone(val); break;
          }
        }
      } else throw new PatchError(`Parent of "${op.path}" is not a container`);
    } catch (e) { if (e instanceof PatchError && e.opIndex === undefined) e.opIndex = idx; throw e; }
  });
  return root as T;
}
export function makePatch(ops: PatchOp[]): PatchOp[] { return ops; }
