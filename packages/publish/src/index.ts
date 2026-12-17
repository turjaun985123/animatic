/**
 * Publishing (spec 3.7): export profiles, metadata generation, thumbnail
 * picker (composition/expression scoring), dry-run-first upload adapters
 * (credentials supplied at runtime, never persisted — I8), A/B variants.
 */
import { renderFrame, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw, canvasToPng } from "@animatic/render";

export interface ExportProfile { id: string; name: string; width: number; height: number; fps: number; container: string; notes: string }
export const EXPORT_PROFILES: Record<string, ExportProfile> = {
  shorts: { id: "shorts", name: "YouTube Shorts", width: 1080, height: 1920, fps: 30, container: "mp4", notes: "Vertical; custom thumbnails limited by platform — poster PNG still useful for community posts." },
  tiktok: { id: "tiktok", name: "TikTok", width: 1080, height: 1920, fps: 30, container: "mp4", notes: "Vertical 9:16, loudness about -14 LUFS." },
  reels: { id: "reels", name: "Instagram Reels", width: 1080, height: 1920, fps: 30, container: "mp4", notes: "Vertical 9:16." },
  x: { id: "x", name: "X (Twitter)", width: 1280, height: 720, fps: 30, container: "mp4", notes: "Landscape or vertical both accepted; 720p floor." },
  linkedin: { id: "linkedin", name: "LinkedIn", width: 1920, height: 1080, fps: 30, container: "mp4", notes: "Landscape 16:9 recommended." },
  youtube: { id: "youtube", name: "YouTube long-form", width: 1920, height: 1080, fps: 30, container: "mp4", notes: "16:9; custom thumbnail 1280x720 supported." },
  podcastVideo: { id: "podcastVideo", name: "Podcast video", width: 1920, height: 1080, fps: 30, container: "mp4", notes: "Static-friendly; loudness -16 LUFS typical." },
  gif: { id: "gif", name: "GIF", width: 480, height: 270, fps: 15, container: "gif", notes: "Short loops only." },
  webEmbed: { id: "webEmbed", name: "Web embed (alpha)", width: 854, height: 480, fps: 30, container: "webm", notes: "VP9 with alpha for web overlays." },
};
export function getProfile(id: string): ExportProfile {
  const p = EXPORT_PROFILES[id];
  if (!p) throw new Error(`Unknown export profile "${id}". Available: ${Object.keys(EXPORT_PROFILES).join(", ")}`);
  return p;
}

export interface VideoMetadata {
  title: string;
  description: string;
  hashtags: string[];
  chapters: Array<{ time: number; label: string }>;
  altText: string;
}
function formatChapterTime(t: number): string {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
export function generateMetadata(scene: SceneDocument, opts: { title?: string; description?: string; hashtags?: string[]; lang?: string } = {}): VideoMetadata {
  const title = opts.title ?? scene.name ?? "Untitled";
  const firstLines = scene.dialogue.slice(0, 3).map((d) => `${d.character}: ${d.text ?? ""}`).join("\n");
  const chapters = scene.markers.map((m) => ({ time: m.t, label: m.name }));
  const chapterLines = chapters.map((c) => `${formatChapterTime(c.time)} ${c.label}`).join("\n");
  const hashtags = [...new Set([...(opts.hashtags ?? []), "#shorts", "#animation", ...(opts.lang === "bn" ? ["#বাংলাশর্টস", "#বাংলা"] : [])])];
  const description = [opts.description ?? firstLines, chapterLines ? `\nChapters:\n${chapterLines}` : "", `\nMade with Animatic (code-driven animation).`, hashtags.join(" ")].filter(Boolean).join("\n");
  const charIds = [...new Set(scene.dialogue.map((d) => d.character))];
  const altText = `Animated scene "${title}" featuring ${charIds.join(", ") || "characters"}; ${scene.dialogue.length} spoken lines over ${Math.round(scene.duration)} seconds.`;
  return { title, description, hashtags, chapters, altText };
}

export interface ThumbnailCandidate { t: number; score: number; png: Buffer; breakdown: { edge: number; subject: number; contrast: number } }
function frameStats(raw: Buffer, w: number, h: number): { edge: number; subject: number; contrast: number } {
  const lum = (i: number) => (raw[i * 4]! * 0.299 + raw[i * 4 + 1]! * 0.587 + raw[i * 4 + 2]! * 0.114) / 255;
  let edgeSum = 0, edgeN = 0, mean = 0;
  const n = w * h;
  for (let i = 0; i < n; i++) mean += lum(i);
  mean /= n;
  let varSum = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const l = lum(i);
    varSum += (l - mean) * (l - mean);
    if (x + 1 < w) { edgeSum += Math.abs(lum(i + 1) - l); edgeN++; }
    if (y + 1 < h) { edgeSum += Math.abs(lum(i + w) - l); edgeN++; }
  }
  const corner = [0, w - 1, (h - 1) * w, n - 1].map((i) => lum(i));
  const bg = corner.reduce((a, b) => a + b, 0) / corner.length;
  let subject = 0;
  for (let i = 0; i < n; i++) if (Math.abs(lum(i) - bg) > 0.12) subject++;
  return {
    edge: Math.min(1, (edgeSum / Math.max(1, edgeN)) / 0.18),
    subject: Math.min(1, (subject / n) / 0.45),
    contrast: Math.min(1, Math.sqrt(varSum / n) / 0.32),
  };
}
/** Score candidate frames by edge energy + subject coverage + contrast; return ranked PNGs. */
export function pickThumbnails(scene: SceneDocument, times: number[], opts: { width?: number; height?: number; count?: number } = {}): ThumbnailCandidate[] {
  const w = opts.width ?? 540;
  const h = opts.height ?? Math.round((w * scene.settings.height) / Math.max(1, scene.settings.width));
  const ranked = times.map((t) => {
    const fs = renderFrame(scene, t);
    const canvas = renderFrameToCanvas(fs, { width: w, height: h });
    const raw = canvasToRaw(canvas);
    const s = frameStats(raw, w, h);
    const score = Math.round((0.45 * s.edge + 0.35 * s.subject + 0.2 * s.contrast) * 1000) / 10;
    return { t, score, png: canvasToPng(canvas), breakdown: s };
  });
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, opts.count ?? 3);
}

export interface UploadIntent { profileId: string; filePath: string; title: string; description: string; tags: string[] }
export interface UploadAdapter { name: string; dryRun(intent: UploadIntent): Promise<{ dryRun: true; manifest: UploadIntent & { uploadUrl: string } }>; upload(intent: UploadIntent, creds?: { token?: string; fetchFn?: typeof fetch }): Promise<{ uploaded: true; responseStatus: number }> }
export const DryRunUploadAdapter: UploadAdapter = {
  name: "dry-run",
  async dryRun(intent) {
    const profile = getProfile(intent.profileId);
    return { dryRun: true, manifest: { ...intent, uploadUrl: `https://${profile.id}.example.invalid/upload` } };
  },
  async upload(intent, creds) {
    const profile = getProfile(intent.profileId);
    if (!creds?.token) throw new Error(`Upload to ${profile.name} requires user-supplied runtime credentials (never stored by the engine). Use dryRun() manifest with your own uploader, or pass {token} at call time.`);
    const fetchFn = creds.fetchFn ?? fetch;
    const res = await fetchFn(`https://${profile.id}.example.invalid/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${creds.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: intent.title, description: intent.description, tags: intent.tags }),
    });
    return { uploaded: true, responseStatus: res.status };
  },
};

export interface ABVariant { id: string; label: string; title: string; thumbnailTime: number; tags: string[] }
export function generateVariants(scene: SceneDocument, hooks: string[], thumbnailTimes: number[]): ABVariant[] {
  const base = generateMetadata(scene);
  return hooks.map((hook, i) => ({
    id: String.fromCharCode(65 + i),
    label: hook,
    title: hook,
    thumbnailTime: thumbnailTimes[i % thumbnailTimes.length] ?? 0,
    tags: [...base.hashtags, `variant${String.fromCharCode(97 + i)}`],
  }));
}
