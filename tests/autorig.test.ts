import { describe, expect, it } from "vitest";
import { CharacterDefSchema, type CharacterDef } from "@animatic/core";
import { autoRigSvg, characterDnaFingerprint, createCharacterDNA, doctorRig, parseCharacterDNA, serializeCharacterDNA } from "@animatic/autorig";

const completeSvg = `<svg xmlns="http://www.w3.org/2000/svg">
  <g id="root" data-role="root" data-length="0" transform="translate(100 200)"/>
  <g id="hips" data-role="hips" data-parent="root" data-length="18" transform="translate(100 150)"/>
  <g id="torso" data-role="torso" data-parent="hips" data-length="40" transform="translate(100 110)"/>
  <g id="head" data-role="head" data-parent="torso" data-length="24" transform="translate(100 70)"/>
  <g id="upperArm_L" data-role="upperArm_L" data-parent="torso" data-length="18" transform="translate(90 115)"/>
  <g id="forearm_L" data-role="forearm_L" data-parent="upperArm_L" data-length="16" transform="translate(75 115)"/>
  <g id="hand_L" data-role="hand_L" data-parent="forearm_L" data-length="8" transform="translate(60 115)"/>
  <g id="upperArm_R" data-role="upperArm_R" data-parent="torso" data-length="18" transform="translate(110 115)"/>
  <g id="forearm_R" data-role="forearm_R" data-parent="upperArm_R" data-length="16" transform="translate(125 115)"/>
  <g id="hand_R" data-role="hand_R" data-parent="forearm_R" data-length="8" transform="translate(140 115)"/>
  <g id="thigh_L" data-role="thigh_L" data-parent="hips" data-length="35" transform="translate(95 155)"/>
  <g id="shin_L" data-role="shin_L" data-parent="thigh_L" data-length="32" transform="translate(95 185)"/>
  <g id="foot_L" data-role="foot_L" data-parent="shin_L" data-length="8" transform="translate(95 210)"/>
  <g id="thigh_R" data-role="thigh_R" data-parent="hips" data-length="35" transform="translate(105 155)"/>
  <g id="shin_R" data-role="shin_R" data-parent="thigh_R" data-length="32" transform="translate(105 185)"/>
  <g id="foot_R" data-role="foot_R" data-parent="shin_R" data-length="8" transform="translate(105 210)"/>
</svg>`;

describe("v3 auto-rig foundations", () => {
  it("turns named SVG bone groups into a valid deterministic character rig", () => {
    const a = autoRigSvg(completeSvg).character;
    const b = autoRigSvg(completeSvg).character;
    expect(CharacterDefSchema.safeParse(a).success).toBe(true);
    expect(a).toEqual(b);
    expect(a.roles.head).toBe("head");
    expect(a.rig.bones.find((bone) => bone.name === "forearm_L")?.parent).toBe("upperArm_L");
    expect(doctorRig(a).ok).toBe(true);
  });

  it("reports missing roles and broken hierarchy with fixable issue codes", () => {
    const valid = autoRigSvg(completeSvg).character;
    const partial: CharacterDef = {
      ...valid,
      roles: Object.fromEntries(Object.entries(valid.roles).filter(([role]) => role !== "head")),
      rig: { bones: valid.rig.bones.map((bone) => bone.name === "forearm_L" ? { ...bone, parent: "ghost" } : bone) },
    };
    const report = doctorRig(partial);
    expect(report.ok).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toContain("RIG_PARENT_MISSING");
    expect(report.issues.map((issue) => issue.code)).toContain("RIG_ROLE_MISSING");
    expect(report.issues.every((issue) => issue.fix.length > 0)).toBe(true);
  });

  it("round-trips DNA with stable serialization and fingerprint", () => {
    const dna = createCharacterDNA(autoRigSvg(completeSvg).character, {
      personality: ["curious"], voiceProfile: { language: "bn", style: "warm" },
    });
    const encoded = serializeCharacterDNA(dna);
    expect(serializeCharacterDNA(parseCharacterDNA(encoded))).toBe(encoded);
    expect(characterDnaFingerprint(dna)).toBe(characterDnaFingerprint(parseCharacterDNA(encoded)));
  });

  it("rejects malformed SVG input with an explicit actionable error", () => {
    expect(() => autoRigSvg("<svg><rect/></svg>")).toThrow(/no bone groups/i);
  });
});
