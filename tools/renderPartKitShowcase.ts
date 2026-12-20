/**
 * Part-Kit Character Studio + 2.5D Scene Angles Showcase Renderer
 *
 * Usage (from repo root, after `pnpm install`):
 *   npx tsx tools/renderPartKitShowcase.ts
 *
 * Optional environment variables:
 *   ANIMATIC_FONT_DIR   Folder containing NotoSansBengali.ttf and/or Inter.ttf for Bengali glyph shaping.
 *   ANIMATIC_SHOWCASE_OUT Output directory (default: examples/out_partkit).
 *   ANIMATIC_SKIP_MP4   Set to "1" to render PNG sheets only (fast preview).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Canvas, FontLibrary } from "skia-canvas";
import { SceneBuilder, renderFrame, discreteTrack } from "@animatic/core";
import { renderFrameToCanvas, renderVideo, contactSheet } from "@animatic/render";
import {
  CHARACTER_TEMPLATES, buildCharacterFromTemplate, buildPartCharacter,
  NOSE_STYLES, MOUTH_STYLES, HAND_POSE_NAMES, PART_HEAD_SHAPES,
} from "@animatic/character";
import { SCENE_ANGLE_PRESETS, headTurnTracks, applySceneAngle } from "@animatic/motion";
import { buildScene25D, SCENE_25D_BACKDROPS, type Scene25DInput } from "@animatic/templates";

function loadShowcaseFonts(): void {
  const dirs = [
    process.env["ANIMATIC_FONT_DIR"],
    "/usr/share/fonts/truetype/animatic",
    join(process.cwd(), "fonts"),
  ].filter(Boolean) as string[];
  for (const dir of dirs) {
    const bn = join(dir, "NotoSansBengali.ttf");
    const inter = join(dir, "Inter.ttf");
    if (existsSync(bn)) {
      const map: Record<string, string> = { "Noto Sans Bengali": bn };
      if (existsSync(inter)) map["Inter"] = inter;
      FontLibrary.use(map);
      return;
    }
  }
}
loadShowcaseFonts();

const OUT_DIR = resolve(process.env["ANIMATIC_SHOWCASE_OUT"] ?? join("examples", "out_partkit"));
mkdirSync(OUT_DIR, { recursive: true });

interface BoardCtx {
  drawImage(img: unknown, x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  fillStyle: string; font: string; textAlign: string;
}
function getCtx(c: Canvas): BoardCtx { return c.getContext("2d") as unknown as BoardCtx; }

function makeSheet(cols: number, rows: number, cw: number, ch: number, bg = "#e2e8f0"): { sheet: Canvas; ctx: BoardCtx } {
  const sheet = new Canvas(cols * cw, rows * ch);
  const ctx = getCtx(sheet);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, cols * cw, rows * ch);
  return { sheet, ctx };
}

function drawLabeled(ctx: BoardCtx, cx: number, cy: number, cw: number, ch: number, title: string, sub: string, renderIt: () => Canvas, bg = "#ffffff") {
  const card = new Canvas(cw, ch);
  const cctx = getCtx(card);
  cctx.fillStyle = bg; cctx.fillRect(0, 0, cw, ch);
  const img = renderIt();
  cctx.drawImage(img, 0, 0, cw, ch);
  cctx.fillStyle = "#0f172a";
  cctx.font = "bold 16px Inter, sans-serif";
  cctx.textAlign = "center";
  cctx.fillText(title, cw / 2, 32);
  cctx.fillStyle = "#475569";
  cctx.font = "12px Inter, sans-serif";
  cctx.fillText(sub, cw / 2, ch - 18);
  ctx.drawImage(card, cx, cy, cw, ch);
}

async function main() {
  // 01 — 12 Part-Kit Character Templates
  {
    const cw = 400, ch = 470;
    const { sheet, ctx } = makeSheet(4, 3, cw, ch);
    CHARACTER_TEMPLATES.forEach((ct, i) => {
      const def = buildCharacterFromTemplate(ct.id);
      drawLabeled(ctx, (i % 4) * cw, Math.floor(i / 4) * ch, cw, ch, ct.name, `${def.params["partHeadShape"]} · ${def.params["footStyle"]} · hands:${def.params["handVariant"]}`, () => {
        const sc = SceneBuilder.create({ width: cw, height: ch, fps: 30, background: "#f8fafc", backgroundTo: "#cbd5e1", duration: 2 })
          .shape("card", { kind: "rect", points: [[10, 10], [cw - 10, 10], [cw - 10, ch - 10], [10, ch - 10]], fill: "#eef4f8" })
          .character("hero", def, { x: cw / 2 - 14, y: ch - 58 }).build();
        return renderFrameToCanvas(renderFrame(sc, 0.3));
      });
    });
    writeFileSync(join(OUT_DIR, "01-character-templates-12.png"), sheet.toBufferSync("png"));
  }

  // 02 — Hand Poses & Mitten Variant (hands raised to chest height via arm channels)
  {
    const poses = [...HAND_POSE_NAMES, "mitten"];
    const cw = 300, ch = 350;
    const { sheet, ctx } = makeSheet(5, 2, cw, ch, "#cbd5e1");
    poses.forEach((p, i) => {
      const isMitten = p === "mitten";
      const def = buildPartCharacter({
        base: "rafi", height: 235, outfit: "shirt",
        head: { shape: "round", hairStyle: "tuft", nose: "small" },
        hand: { variant: isMitten ? "mitten" : "five", pose: (isMitten ? "open" : p) as never, cuff: "buttoned", sleeve: "threeQuarter", palmWidth: 1.05 },
        leg: { footStyle: "sneaker", trouserFit: "slim" },
        palette: { shirt: "#2563eb", pants: "#1e293b", skin: "#c58a60", hair: "#1f2937", shoe: "#f8fafc" },
      });
      drawLabeled(ctx, (i % 5) * cw, Math.floor(i / 5) * ch, cw, ch, isMitten ? "mitten (variant)" : p, isMitten ? "rounded mitten + thumb" : `5-finger · ${p}`, () => {
        const sc = SceneBuilder.create({ width: cw, height: ch, fps: 30, background: "#ffffff", duration: 2 })
          .shape("card", { kind: "rect", points: [[8, 8], [cw - 8, 8], [cw - 8, ch - 8], [8, ch - 8]], fill: "#ffffff" })
          .character("hero", def, { x: cw * 0.28, y: ch - 32 }).build();
        sc.tracks.push(
          { target: "hero.upperArm_R.rot", kind: "scalar", keys: [{ t: 0, v: -1.32 }] } as never,
          { target: "hero.forearm_R.rot", kind: "scalar", keys: [{ t: 0, v: -0.32 }] } as never,
        );
        return renderFrameToCanvas(renderFrame(sc, 0.5));
      });
    });
    writeFileSync(join(OUT_DIR, "02-hand-poses-and-mittens.png"), sheet.toBufferSync("png"));
  }

  // 03 — 7 Head Shapes + 6 Nose Styles + Preset Accent
  {
    const cw = 270, ch = 350;
    const { sheet, ctx } = makeSheet(7, 2, cw, ch);
    PART_HEAD_SHAPES.forEach((hs, i) => {
      const def = buildPartCharacter({ base: "humanoid", height: 230, head: { shape: hs, hairStyle: "side", nose: "soft" } });
      drawLabeled(ctx, i * cw, 0, cw, ch, `head: ${hs}`, `jaw & silhouette`, () => {
        const sc = SceneBuilder.create({ width: cw, height: ch, fps: 30, background: "#f8fafc", duration: 2 })
          .character("hero", def, { x: cw / 2, y: ch - 46 }).build();
        return renderFrameToCanvas(renderFrame(sc, 0.2));
      });
    });
    NOSE_STYLES.forEach((ns, i) => {
      const def = buildPartCharacter({ base: "humanoid", height: 230, head: { shape: "oval", hairStyle: "curtain", nose: ns } });
      drawLabeled(ctx, i * cw, ch, cw, ch, `nose: ${ns}`, `3/4-ready nose`, () => {
        const sc = SceneBuilder.create({ width: cw, height: ch, fps: 30, background: "#ffffff", duration: 2 })
          .character("hero", def, { x: cw / 2, y: ch - 46 }).build();
        return renderFrameToCanvas(renderFrame(sc, 0.2));
      });
    });
    drawLabeled(ctx, 6 * cw, ch, cw, ch, "preset preview", "haripada-babu-pro", () => {
      const def = buildCharacterFromTemplate("haripada-babu-pro");
      const sc = SceneBuilder.create({ width: cw, height: ch, fps: 30, background: "#ecfccb", duration: 2 })
        .character("hero", def, { x: cw / 2, y: ch - 46 }).build();
      return renderFrameToCanvas(renderFrame(sc, 0.2));
    });
    writeFileSync(join(OUT_DIR, "03-head-shapes-and-nose-styles.png"), sheet.toBufferSync("png"));
  }

  // 04 — Mouth Styles & vis15 Lip-Sync Visemes
  {
    const cw = 270, ch = 350;
    const { sheet, ctx } = makeSheet(6, 2, cw, ch, "#fde68a");
    MOUTH_STYLES.forEach((ms, i) => {
      const def = buildPartCharacter({ base: "humanoid", height: 230, mouth: { set: "vis15", style: ms, width: 1.12, corner: "smile", lipColor: ms === "bold" ? "#3a1522" : "#a83848" }, head: { shape: "oval", hairStyle: "bald", nose: "small" } });
      drawLabeled(ctx, i * cw, 0, cw, ch, `mouth: ${ms}`, `vis15 · corner smile`, () => {
        const sc = SceneBuilder.create({ width: cw, height: ch, fps: 30, background: "#fffbeb", duration: 2 })
          .character("hero", def, { x: cw / 2, y: ch - 46 }).build();
        return renderFrameToCanvas(renderFrame(sc, 0.2));
      });
    });
    const visKeys: string[] = ["AI", "O", "OU", "W", "TH", "MBP"];
    visKeys.forEach((vk, i) => {
      const def = buildPartCharacter({ base: "humanoid", height: 230, mouth: { set: "vis15", style: "soft", width: 1.1 }, head: { shape: "oval", hairStyle: "bald", nose: "small" } });
      drawLabeled(ctx, i * cw, ch, cw, ch, `vis15: ${vk}`, `viseme = "${vk}" track`, () => {
        const sc = SceneBuilder.create({ width: cw, height: ch, fps: 30, background: "#e0f2fe", duration: 2 })
          .character("hero", def, { x: cw / 2, y: ch - 46 })
          .addTracks([discreteTrack("hero.mouth", [{ t: 0, v: vk }]) as never]).build();
        return renderFrameToCanvas(renderFrame(sc, 0.2));
      });
    });
    writeFileSync(join(OUT_DIR, "04-mouth-styles-and-vis15-visemes.png"), sheet.toBufferSync("png"));
  }

  // 05 — 12 Scene / Camera Angle Presets on one real 2.5D Multiplane Scene
  {
    const { scene: baseScene } = await buildScene25D({
      name: "angle-showcase", backdrop: "dhaka-riverfront", aspect: "16:9",
      angle: "eye-level", title: "", subtitle: "", fps: 30, depthWalk: false, captions: false,
      cast: [
        { id: "h", template: "haripada-babu-pro", x: 420, depth: 40, headYaw: -0.25 },
        { id: "a", template: "ayesha-sari-pro", x: 640, depth: 0, headYaw: 0 },
        { id: "r", template: "rafi-street-student", x: 860, depth: -60, headYaw: 0.3 },
      ],
    });
    const cw = 480, ch = 320;
    const { sheet, ctx } = makeSheet(4, 3, cw, ch, "#0f172a");
    SCENE_ANGLE_PRESETS.forEach((p, i) => {
      const s = applySceneAngle(baseScene, p.id, { turnHeads: true });
      const cx = (i % 4) * cw, cy = Math.floor(i / 4) * ch;
      ctx.drawImage(renderFrameToCanvas(renderFrame(s, 0.6), { width: cw - 12, height: ch - 48 }), cx + 6, cy + 6, cw - 12, ch - 48);
      ctx.fillStyle = "#ffd166";
      ctx.font = "bold 14px Inter, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`${i + 1}. ${p.label} (${p.id})`, cx + 12, cy + ch - 17);
    });
    writeFileSync(join(OUT_DIR, "05-scene-angles-12-presets.png"), sheet.toBufferSync("png"));

    // 06 — Head Yaw Turns (2.5D head angles with open mouth viseme)
    const cwH = 300, chH = 360;
    const h = makeSheet(5, 1, cwH, chH);
    [-1, -0.55, 0, 0.55, 1].forEach((yv, i) => {
      const def = buildCharacterFromTemplate("nusrat-artist-coral");
      drawLabeled(h.ctx, i * cwH, 0, cwH, chH, `headYaw ${yv > 0 ? "+" : ""}${yv}`, yv === 0 ? "front (0)" : Math.abs(yv) === 1 ? "profile (±1)" : "three-quarter turn", () => {
        const sc = SceneBuilder.create({ width: cwH, height: chH, fps: 30, background: "#f8fafc", duration: 2 })
          .character("hero", def, { x: cwH / 2, y: chH - 42 }).build();
        sc.tracks.push(...(headTurnTracks("hero", { yaw: yv, at: 0, duration: 0.1 }) as never[]));
        sc.tracks.push(discreteTrack("hero.mouth", [{ t: 0, v: "AI" }]) as never);
        return renderFrameToCanvas(renderFrame(sc, 0.2));
      });
    });
    writeFileSync(join(OUT_DIR, "06-head-yaw-turns-25d.png"), h.sheet.toBufferSync("png"));
  }

  // 07 — Full MP4 rendered from the main repo with real lip-sync audio, 2.5D depth & angle shots
  const audioDir = join(OUT_DIR, "audio");
  const spec: Scene25DInput = {
    name: "partkit-25d-demo",
    backdrop: "dhaka-riverfront",
    angle: "eye-level",
    aspect: "16:9", width: 960, height: 540, fps: 24, duration: 9.5, seed: 21,
    title: "অ্যানিমেটিক Part-Kit স্টুডিও", subtitle: "2.5D Depth · 5-Finger Hands · Lip-Sync",
    captions: true,
    cast: [
      { id: "haripada", template: "haripada-babu-pro", x: 240, y: 440, depth: 90, actions: [{ action: "wave", at: 1.2, duration: 2.0 }] },
      { id: "ayesha", template: "ayesha-sari-pro", x: 480, y: 442, depth: 0, headYaw: -0.2, actions: [{ action: "wave", at: 3.4, duration: 1.8 }] },
      { id: "rafi", template: "rafi-street-student", x: 720, y: 445, depth: -90, actions: [{ action: "dance", at: 6.0, duration: 2.4 }] },
    ],
    angleShots: [
      { at: 2.6, angle: "three-quarter-left", duration: 1.1 },
      { at: 5.0, angle: "high-angle", duration: 1.0 },
      { at: 7.0, angle: "low-angle", duration: 1.0 },
    ],
    lines: [
      { who: "haripada", text: "সুপ্রভাত, ঢাকা! আমাদের নতুন কোড অ্যানিমেশন!" },
      { who: "ayesha", text: "চলো, একসাথে শিখি!" },
    ],
  };
  const { scene: demoScene } = await buildScene25D(spec, { audioDir, lang: "bn" });
  writeFileSync(join(OUT_DIR, "demo-scene.json"), JSON.stringify(demoScene, null, 2));
  await contactSheet(demoScene, [0.4, 2.0, 3.2, 4.4, 5.8, 8.2], { path: join(OUT_DIR, "08-mp4-storyboard-sheet.png"), cols: 3, cellWidth: 440 });

  const mp4Rel = "09-partkit-25d-showcase.mp4";
  if (process.env["ANIMATIC_SKIP_MP4"] !== "1") {
    const res = await renderVideo(demoScene, {
      outputPath: join(OUT_DIR, mp4Rel), width: 960, height: 540, fps: 24,
      workers: 1, gpu: false, encoder: "software", loudnorm: false, crf: 21, encoderPreset: "veryfast",
      baseDir: process.cwd(),
    });
    console.log("RENDERED MP4:", res.outputPath, "frames:", res.frames, "duration:", res.duration);
  }

  writeFileSync(join(OUT_DIR, "showcase-summary.json"), JSON.stringify({
    templates: CHARACTER_TEMPLATES.map((t) => t.id),
    backdrops: SCENE_25D_BACKDROPS,
    angles: SCENE_ANGLE_PRESETS.map((a) => a.id),
    files: [
      "01-character-templates-12.png", "02-hand-poses-and-mittens.png", "03-head-shapes-and-nose-styles.png",
      "04-mouth-styles-and-vis15-visemes.png", "05-scene-angles-12-presets.png", "06-head-yaw-turns-25d.png",
      "08-mp4-storyboard-sheet.png", mp4Rel,
    ],
  }, null, 2));
  console.log("SHOWCASE COMPLETE ->", OUT_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
