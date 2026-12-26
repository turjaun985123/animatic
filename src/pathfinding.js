/** Deterministic visibility-graph path planning for headless character navigation. */
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const EPS = 1e-7;

const smooth = (value) => {
  const u = Math.max(0, Math.min(1, value));
  return u * u * (3 - 2 * u);
};

/** Evaluate a moving rectangular obstacle at an absolute scene timestamp. */
export function obstacleAt(obstacle, time = 0) {
  if (!finite(time) || time < 0) throw new Error("obstacle time must be a non-negative finite number");
  let x = obstacle.x, y = obstacle.y;
  for (const move of [...(obstacle.moves ?? [])].sort((a, b) => a.at - b.at)) {
    if (time < move.at) break;
    const u = smooth((time - move.at) / move.duration);
    x += ((move.x ?? x) - x) * u;
    y += ((move.y ?? y) - y) * u;
  }
  const { moves, ...rest } = obstacle;
  return { ...rest, x, y };
}

/** Evaluate all moving obstacles at one timestamp for deterministic route replanning. */
export function obstaclesAt(obstacles = [], time = 0) {
  if (!Array.isArray(obstacles)) throw new Error("obstacles must be a list");
  return obstacles.map((obstacle) => obstacleAt(obstacle, time));
}

function point(value, label) {
  if (!value || !finite(value.x) || !finite(value.y)) throw new Error(`${label} must contain finite x and y coordinates`);
  return { x: value.x, y: value.y };
}

function rectangles(obstacles, clearance) {
  if (!Array.isArray(obstacles)) throw new Error("obstacles must be a list");
  if (!finite(clearance) || clearance < 0 || clearance > 1000) throw new Error("clearance must be between 0 and 1000");
  if (obstacles.length > 64) throw new Error("path planning supports at most 64 obstacles per route");
  return obstacles.map((obstacle, index) => {
    if (!obstacle || typeof obstacle !== "object" || Array.isArray(obstacle)) throw new Error(`obstacle ${index + 1} must be an object`);
    const id = obstacle.id ?? `obstacle-${index + 1}`;
    if (![obstacle?.x, obstacle?.y, obstacle?.width, obstacle?.height].every(finite)
      || obstacle.width <= 0 || obstacle.height <= 0) throw new Error(`${id}: obstacle needs finite x, y and positive width/height`);
    const padding = obstacle.padding ?? 0;
    if (!finite(padding) || padding < 0 || padding > 1000) throw new Error(`${id}: padding must be between 0 and 1000`);
    const margin = clearance + padding;
    return { id, minX: obstacle.x - margin, minY: obstacle.y - margin,
      maxX: obstacle.x + obstacle.width + margin, maxY: obstacle.y + obstacle.height + margin };
  });
}

const inside = (p, r) => p.x > r.minX + EPS && p.x < r.maxX - EPS && p.y > r.minY + EPS && p.y < r.maxY - EPS;
function segmentHitsInterior(a, b, r) {
  const dx = b.x - a.x, dy = b.y - a.y;
  let lo = 0, hi = 1;
  const clip = (origin, delta, min, max) => {
    if (Math.abs(delta) < EPS) return origin > min + EPS && origin < max - EPS;
    let t0 = (min - origin) / delta, t1 = (max - origin) / delta;
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0); hi = Math.min(hi, t1);
    return hi - lo > EPS;
  };
  if (!clip(a.x, dx, r.minX, r.maxX) || !clip(a.y, dy, r.minY, r.maxY) || hi - lo <= EPS) return false;
  const mid = (lo + hi) / 2;
  return inside({ x: a.x + dx * mid, y: a.y + dy * mid }, r);
}
const clearSegment = (a, b, rects) => rects.every((r) => !segmentHitsInterior(a, b, r));
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/** Total length of a polyline. */
export function pathDistance(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  return total;
}

/**
 * Shortest deterministic route around inflated axis-aligned obstacles.
 * The returned points include the requested start/end and can be sampled at any time.
 */
export function planPath(from, to, obstacles = [], { clearance = 0 } = {}) {
  const start = point(from, "from"), goal = point(to, "to"), rects = rectangles(obstacles, clearance);
  for (const r of rects) {
    if (inside(start, r)) throw new Error(`path start is inside obstacle "${r.id}" (including clearance)`);
    if (inside(goal, r)) throw new Error(`path destination is inside obstacle "${r.id}" (including clearance)`);
  }
  if (clearSegment(start, goal, rects)) return { points: [start, goal], distance: distance(start, goal) };

  const nodes = [start, goal], offset = 1e-4;
  for (const r of rects) {
    const corners = [
      { x: r.minX - offset, y: r.minY - offset },
      { x: r.maxX + offset, y: r.minY - offset },
      { x: r.maxX + offset, y: r.maxY + offset },
      { x: r.minX - offset, y: r.maxY + offset },
    ];
    for (const corner of corners) {
      if (rects.some((other) => inside(corner, other))) continue;
      if (!nodes.some((existing) => distance(existing, corner) < EPS)) nodes.push(corner);
    }
  }

  // Dense, deterministic visibility graph. The obstacle cap bounds this to 258 nodes.
  const count = nodes.length, costs = Array(count).fill(Infinity), previous = Array(count).fill(-1), visited = new Uint8Array(count);
  costs[0] = 0;
  for (let iteration = 0; iteration < count; iteration++) {
    let current = -1, best = Infinity;
    for (let i = 0; i < count; i++) if (!visited[i] && costs[i] < best) { best = costs[i]; current = i; }
    if (current < 0 || current === 1) break;
    visited[current] = 1;
    for (let next = 0; next < count; next++) {
      if (visited[next] || next === current || !clearSegment(nodes[current], nodes[next], rects)) continue;
      const candidate = best + distance(nodes[current], nodes[next]);
      if (candidate + EPS < costs[next]) { costs[next] = candidate; previous[next] = current; }
    }
  }
  if (!Number.isFinite(costs[1])) throw new Error("no clear path exists around the supplied obstacles");
  const indices = [];
  for (let cursor = 1; cursor !== -1; cursor = previous[cursor]) indices.push(cursor);
  indices.reverse();
  const raw = indices.map((index) => nodes[index]);
  // Greedy line-of-sight simplification removes redundant visibility vertices.
  const points = [raw[0]];
  let anchor = 0;
  while (anchor < raw.length - 1) {
    let farthest = anchor + 1;
    for (let candidate = raw.length - 1; candidate > anchor + 1; candidate--) {
      if (clearSegment(raw[anchor], raw[candidate], rects)) { farthest = candidate; break; }
    }
    points.push(raw[farthest]);
    anchor = farthest;
  }
  return { points, distance: pathDistance(points) };
}

/** Sample a polyline by normalized distance, not by waypoint index. */
export function samplePath(points, progress) {
  if (!Array.isArray(points) || points.length === 0) throw new Error("points must contain at least one waypoint");
  if (!finite(progress)) throw new Error("progress must be a finite number");
  if (points.length === 1) return { x: points[0].x, y: points[0].y };
  const total = pathDistance(points);
  if (total <= EPS) return { x: points.at(-1).x, y: points.at(-1).y };
  let remaining = Math.max(0, Math.min(1, progress)) * total;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], segment = distance(a, b);
    if (remaining <= segment || i === points.length - 1) {
      const u = segment <= EPS ? 1 : Math.max(0, Math.min(1, remaining / segment));
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
    remaining -= segment;
  }
  return { x: points.at(-1).x, y: points.at(-1).y };
}
