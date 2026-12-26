/** Mouth shape from text: how far it opens and how wide it is, for English and Bangla. */
const SHAPES = { ah: { open: 0.7, wide: 1 }, ee: { open: 0.3, wide: 1.3 }, oh: { open: 0.55, wide: 0.65 }, oo: { open: 0.3, wide: 0.5 }, mid: { open: 0.25, wide: 0.95 }, shut: { open: 0, wide: 0.9 } };
const segmenter = new Intl.Segmenter("bn", { granularity: "grapheme" });
const cache = new Map();

function shapeOf(cluster) {
  if (!/[\p{L}\p{N}]/u.test(cluster)) return { ...SHAPES.shut, lips: false };
  const lips = /^[mbpপফবভম]/i.test(cluster);
  if (/[\u0980-\u09ff]/.test(cluster)) {
    const name = /[আা]/.test(cluster) ? "ah" : /[ইঈএঐিীেৈ]/.test(cluster) ? "ee" : /[উঊুূ]/.test(cluster) ? "oo" : /্$/.test(cluster) ? "mid" : "oh"; // bare consonants carry an "o" sound
    return { ...SHAPES[name], lips };
  }
  const c = cluster.toLowerCase();
  const name = c === "a" ? "ah" : "ei".includes(c) ? "ee" : c === "o" ? "oh" : "uw".includes(c) ? "oo" : "mbp".includes(c) ? "shut" : "mid";
  return { ...SHAPES[name], lips };
}
function clusters(text) {
  let list = cache.get(text);
  if (!list) {
    list = [...segmenter.segment(text)].map((s) => shapeOf(s.segment));
    if (cache.size > 500) cache.clear();
    cache.set(text, list);
  }
  return list;
}
/** Shape at progress u (0..1) through a line. Lips close briefly at the start of m, b and p sounds. */
export function visemeAt(text, u) {
  const list = clusters(text), pos = u * list.length, i = Math.floor(pos);
  if (i < 0 || i >= list.length) return { open: 0, wide: 1 };
  const now = list[i], next = list[i + 1] ?? SHAPES.shut, k = Math.max(0, (pos - i - 0.6) / 0.4);
  const closed = now.lips && pos - i < 0.3;
  return { open: closed ? 0 : now.open + (next.open - now.open) * k, wide: now.wide + (next.wide - now.wide) * k };
}
