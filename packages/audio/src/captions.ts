import type { Alignment } from "@animatic/lipsync";

export interface CaptionCue { index: number; start: number; end: number; speaker?: string; text: string }
export function cuesFromAlignment(alignment: Alignment, opts: { speakerName?: string; maxLineChars?: number } = {}): CaptionCue[] {
  const cues: CaptionCue[] = [];
  const parts = alignment.words.length ? alignment.words.map((w) => ({ start: w.start, end: w.end, text: w.word })) : alignment.phonemes.filter((p) => p.ph !== "PAU").map((p) => ({ start: p.start, end: p.end, text: p.ph }));
  let cur: CaptionCue | null = null;
  const maxChars = opts.maxLineChars ?? 42;
  const flush = () => { if (cur) cues.push(cur); cur = null; };
  for (const w of parts) {
    const text = w.text.trim();
    if (!text) continue;
    if (!cur) { cur = { index: cues.length + 1, start: w.start, end: w.end, speaker: opts.speakerName, text: (opts.speakerName ? `${opts.speakerName}: ` : "") + text }; continue; }
    const gap = w.start - cur.end;
    const joined = `${cur.text} ${text}`;
    if (gap > 0.45 || joined.length > maxChars + (opts.speakerName ? opts.speakerName.length + 2 : 0)) {
      flush();
      cur = { index: cues.length + 1, start: w.start, end: w.end, speaker: opts.speakerName, text: (opts.speakerName ? `${opts.speakerName}: ` : "") + text };
    } else {
      cur.text = joined;
      cur.end = w.end;
    }
  }
  flush();
  return cues;
}
export function srtTimestamp(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const hh = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const mm = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
  const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
  return `${hh}:${mm}:${ss},${String(ms % 1000).padStart(3, "0")}`;
}
export function vttTimestamp(t: number): string {
  return srtTimestamp(t).replace(",", ".");
}
export function toSrt(cues: CaptionCue[]): string {
  return cues.map((c) => `${c.index}\n${srtTimestamp(c.start)} --> ${srtTimestamp(c.end)}\n${c.text}\n`).join("\n");
}
export function toVtt(cues: CaptionCue[]): string {
  return `WEBVTT\n\n${cues.map((c) => `${c.index}\n${vttTimestamp(c.start)} --> ${vttTimestamp(c.end)}\n${c.text}\n`).join("\n")}`;
}
/** ASS with per-word karaoke highlight timings (\\kf centiseconds per word). */
export function toAss(cues: CaptionCue[], alignment?: Alignment, opts: { title?: string; fontName?: string; fontSize?: number } = {}): string {
  const font = opts.fontName ?? "Noto Sans Bengali";
  const size = opts.fontSize ?? 48;
  const assTime = (t: number): string => {
    const cs = Math.max(0, Math.round(t * 100));
    const h = String(Math.floor(cs / 360000)).padStart(1, "0");
    const m = String(Math.floor((cs % 360000) / 6000)).padStart(2, "0");
    const s = String(Math.floor((cs % 6000) / 100)).padStart(2, "0");
    return `${h}:${m}:${s}.${String(cs % 100).padStart(2, "0")}`;
  };
  const wordsByCue = (cue: CaptionCue) => {
    if (!alignment?.words.length) return null;
    const ws = alignment.words.filter((w) => w.start >= cue.start - 0.05 && w.end <= cue.end + 0.05);
    return ws.length ? ws : null;
  };
  const lines = cues.map((cue) => {
    const ws = wordsByCue(cue);
    let text = cue.text.replace(/\{/g, "(").replace(/\}/g, ")");
    if (ws) {
      const spoken = ws.map((w) => w.word.trim()).join(" ");
      const prefix = cue.speaker ? `${cue.speaker}: ` : "";
      const body = spoken || cue.text.slice(prefix.length);
      let karaoke = "";
      let prevEnd = cue.start;
      const words = body.split(/\s+/).filter(Boolean);
      // distribute word durations proportionally to word lengths when exact words unavailable
      const totalLen = words.reduce((a, w) => a + w.length + 1, 0) || 1;
      let cursor = cue.start;
      const span = Math.max(0.05, cue.end - cue.start);
      for (const w of words) {
        const dcs = Math.max(1, Math.round((span * ((w.length + 1) / totalLen)) * 100));
        karaoke += `{\\kf${dcs}}${w} `;
        cursor += dcs / 100;
      }
      void prevEnd;
      text = prefix + karaoke.trim();
    }
    return `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${text}`;
  });
  return [
    "[Script Info]",
    `Title: ${opts.title ?? "Animatic Captions"}`,
    "ScriptType: v4.00+",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${font},${size},&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,40,40,60,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...lines,
    "",
  ].join("\n");
}
export function captionsFromAlignment(alignment: Alignment, opts: { speakerName?: string } = {}): { cues: CaptionCue[]; srt: string; vtt: string; ass: string } {
  const cues = cuesFromAlignment(alignment, opts);
  return { cues, srt: toSrt(cues), vtt: toVtt(cues), ass: toAss(cues, alignment) };
}
