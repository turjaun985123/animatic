import { describe, it, expect } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mulberry32 } from "@animatic/core";
import { lintScene, createExecutor, registerV2Tools } from "@animatic/agent";
import { hashFrameAt } from "@animatic/render";
import { TEMPLATES, fillTemplate, getTemplate, GOLDEN_HASHES, TemplateFillError, PRESETS, applyPreset, validateSlotData } from "@animatic/templates";

const WORDS = ["today", "for everyone", "in the city", "with care", "once again", "at dawn", "together", "for you"];
function variantData(templateId: string, seed: number): Record<string, unknown> {
  const t = getTemplate(templateId)!;
  const data = structuredClone(t.sampleData) as Record<string, unknown>;
  const rnd = new Mulberry32(seed);
  const suffix = () => ` ${WORDS[Math.floor(rnd.next() * WORDS.length)]!}`;
  for (const slot of t.slots) {
    const v = data[slot.name];
    if (slot.type === "text" && typeof v === "string") data[slot.name] = v + suffix();
    else if (slot.type === "list" && Array.isArray(v)) {
      data[slot.name] = v.map((item) => typeof item === "string" ? item + suffix() : (item && typeof item === "object" ? { ...(item as object), text: `${(item as { text: string }).text}${suffix()}` } : item));
    } else if (slot.type === "character" && v && typeof v === "object") {
      const palette = ["#ef4444", "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6"];
      (v as { colors?: Record<string, string> }).colors = { shirt: palette[Math.floor(rnd.next() * palette.length)]! };
    } else if (slot.type === "duration") data[slot.name] = 4;
  }
  return data;
}

describe("templates (spec 3.6)", () => {
  it("registers 13 templates with slots and sample data", () => {
    expect(TEMPLATES.length).toBe(13);
    for (const t of TEMPLATES) {
      expect(t.slots.length).toBeGreaterThan(0);
      const { errors } = validateSlotData(t, structuredClone(t.sampleData));
      expect(errors, t.id).toEqual([]);
    }
    expect(PRESETS.length).toBeGreaterThanOrEqual(3);
  });
  it("slot validation and unknown template produce structured errors", async () => {
    await expect(fillTemplate("nope", {})).rejects.toBeInstanceOf(TemplateFillError);
    const t = getTemplate("explainer")!;
    const { errors } = validateSlotData(t, {});
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(" ")).toContain("title");
  });
  it("list/character slot validation rejects bad presets, dialogue lines and speakers with TEMPLATE_FILL_INVALID", async () => {
    const t = getTemplate("bangladesh-starter")!;
    const badPreset = structuredClone(t.sampleData) as Record<string, unknown>;
    badPreset["cast"] = [{ id: "x", preset: "bogus" }];
    await expect(fillTemplate("bangladesh-starter", badPreset)).rejects.toMatchObject({ name: "TemplateFillError", code: "TEMPLATE_FILL_INVALID", errors: [expect.stringContaining("bogus")] });
    const badLine = structuredClone(t.sampleData) as Record<string, unknown>;
    badLine["lines"] = [{}];
    await expect(fillTemplate("bangladesh-starter", badLine)).rejects.toMatchObject({ code: "TEMPLATE_FILL_INVALID", errors: [expect.stringContaining("text")] });
    const badSpeaker = structuredClone(t.sampleData) as Record<string, unknown>;
    badSpeaker["lines"] = [{ who: "nobody", text: "hi" }];
    await expect(fillTemplate("bangladesh-starter", badSpeaker)).rejects.toMatchObject({ code: "TEMPLATE_FILL_INVALID", errors: [expect.stringContaining("nobody")] });
    const dupCast = structuredClone(t.sampleData) as Record<string, unknown>;
    dupCast["cast"] = [{ id: "same", preset: "ayesha" }, { id: "same", preset: "rafi" }];
    await expect(fillTemplate("bangladesh-starter", dupCast)).rejects.toMatchObject({ code: "TEMPLATE_FILL_INVALID", errors: [expect.stringContaining("repeats character id")] });
    const badKind = structuredClone(t.sampleData) as Record<string, unknown>;
    badKind["cast"] = [{ id: "x", kind: "robot" }];
    await expect(fillTemplate("bangladesh-starter", badKind)).rejects.toMatchObject({ code: "TEMPLATE_FILL_INVALID", errors: [expect.stringContaining("kind")] });
    const badDuration = structuredClone(getTemplate("explainer")!.sampleData) as Record<string, unknown>;
    badDuration["duration"] = -2;
    await expect(fillTemplate("explainer", badDuration)).rejects.toMatchObject({ code: "TEMPLATE_FILL_INVALID" });
    // dialogue list items accept strings and {who?, text} for story/comedy templates
    expect(validateSlotData(getTemplate("story-short")!, { ...structuredClone(getTemplate("story-short")!.sampleData), lines: ["narration", { who: "hero", text: "line" }] }).errors).toEqual([]);
    expect(validateSlotData(getTemplate("story-short")!, { ...structuredClone(getTemplate("story-short")!.sampleData), lines: [42] }).errors.length).toBeGreaterThan(0);
  });
  it("buildBangladeshiCharacter rejects unknown presets with a clear error", async () => {
    const { buildBangladeshiCharacter, CharacterPresetError } = await import("@animatic/assets");
    expect(() => buildBangladeshiCharacter("bogus" as never)).toThrow(CharacterPresetError);
    expect(() => buildBangladeshiCharacter("bogus" as never)).toThrow(/Unknown Bangladeshi character preset/);
  });
  it("sample fills: lint zero errors + golden hash match (all 13)", { timeout: 900000 }, async () => {
    const audioDir = await mkdtemp(join(tmpdir(), "animatic-tpl-"));
    for (const t of TEMPLATES) {
      const { scene, adjustments } = await fillTemplate(t.id, structuredClone(t.sampleData), { seed: 7, fps: 30, audioDir });
      expect(scene.duration).toBeGreaterThan(1);
      const errors = lintScene(scene).filter((i) => i.severity === "error");
      expect(errors.map((e) => `${e.code}:${e.message}`), t.id).toEqual([]);
      expect(adjustments).toBeInstanceOf(Array);
      const hash = hashFrameAt(scene, scene.duration * 0.5, { width: 320, height: 180 });
      // audioDir presence does not affect frames; hash must match stored golden (no-audio ctx)
      expect(hash, `${t.id} golden`).toBe(GOLDEN_HASHES[t.id]);
    }
  });
  it("randomized fill-tests: 5 seeded variants per template, zero QA errors", { timeout: 1200000 }, async () => {
    const audioDir = await mkdtemp(join(tmpdir(), "animatic-tpl-var-"));
    let total = 0;
    let clean = 0;
    for (const t of TEMPLATES) {
      for (let k = 0; k < 5; k++) {
        total++;
        const data = variantData(t.id, 4000 + k * 131 + t.id.length);
        const { scene } = await fillTemplate(t.id, data, { seed: 7 + k, fps: 30, audioDir });
        const errors = lintScene(scene).filter((i) => i.severity === "error");
        if (!errors.length) clean++;
        else console.log(`variant fail ${t.id}#${k}: ${errors.map((e) => e.code).join(",")}`);
      }
    }
    console.log(`template randomized fills clean: ${clean}/${total}`);
    expect(clean).toBe(total);
  });
  it("auto-fit: short duration request is extended with recorded adjustment", async () => {
    const audioDir = await mkdtemp(join(tmpdir(), "animatic-tpl-fit-"));
    const data = { ...structuredClone(getTemplate("explainer")!.sampleData), duration: 3 };
    const { scene, adjustments } = await fillTemplate("explainer", data, { seed: 7, fps: 30, audioDir });
    expect(scene.duration).toBeGreaterThan(3);
    expect(adjustments.join(" ")).toContain("auto-fit");
  });
  it("presets apply style pack + camera grammar", async () => {
    const { scene } = await fillTemplate("explainer", structuredClone(getTemplate("explainer")!.sampleData), { seed: 7, fps: 30 });
    const punchy = applyPreset(scene, "punchy-comedy-short");
    const style = punchy.style as Record<string, unknown>;
    expect(style["stylePack"]).toBe("sketchy");
    expect(style["presetId"]).toBe("punchy-comedy-short");
    const findCam = (nodes: typeof punchy.nodes): number | undefined => {
      for (const n of nodes) {
        if (n.type === "camera") return (n as unknown as { zoom: number }).zoom;
        if (n.type === "group") { const z = findCam(n.children); if (z !== undefined) return z; }
      }
      return undefined;
    };
    expect(findCam(punchy.nodes)).toBe(1.5);
    expect(() => applyPreset(scene, "nope-preset")).toThrow(/Unknown preset/);
  });
  it("agent tool fill_template applies a lint-clean scene; bad template is structured error", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-tpl-tool-"));
    const exec = registerV2Tools(createExecutor(workDir));
    await exec.execute("create_project", { name: "tpl", width: 1280, height: 720, fps: 30, background: "#111827" });
    const r = await exec.execute("fill_template", { template: "news-bite", data: structuredClone(getTemplate("news-bite")!.sampleData), apply: true });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("unreachable");
    const result = r.result as { lintErrors: unknown[]; applied: boolean };
    expect(result.lintErrors).toEqual([]);
    expect(result.applied).toBe(true);
    expect(exec.project.scene.name).toBe("news-bite");
    const bad = await exec.execute("fill_template", { template: "nope" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("TEMPLATE_FILL_INVALID");
  });
});
